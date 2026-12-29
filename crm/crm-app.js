// CRM Cars24 — standalone app v2.0 (screens of v1.4: design rules + Dot review 29.12; Lube sheet deals: lot/tracker links, source, fact vs plan).
// Hosted as a static page; data from the Supabase edge function cars24-crm-app (same crm_api.dispatch, same roles).
// Login: a one-time code that @cars24club_bot sends to the owner's Telegram; the session token lives in this browser only.
(function (global) {
  'use strict';
  const API_BASE = global.CRM_API_BASE || 'https://pmjachoteyeviwwzotks.supabase.co/functions/v1/cars24-crm-app';
  const API = API_BASE + '/v1';
  const APP_VERSION = '2.0.1';
  const TOKEN_KEY = 'c24crm.session';
  const STAGES = [['PURCHASE', 'Покупка'], ['PAYMENT', 'Оплата'], ['LOGISTICS', 'Логистика'], ['DOCUMENTS', 'Документы'], ['CUSTOMS', 'Растаможка'],
    ['DELIVERY', 'Выдача'], ['REPAIR', 'Ремонт'], ['REVIEW', 'Отзыв'], ['REFERRAL', 'Рекомендация'], ['done', 'Завершена'], ['cancelled', 'Отменена']];
  const STAGE = Object.fromEntries(STAGES);
  const LEAD_STATUS = { new: 'Новая', in_work: 'В работе', qualified: 'Квалифицирована', offer: 'Подбор', won: 'Сделка', lost: 'Потеряна', spam: 'Спам', test: 'Тест' };
  const CHANNELS = [['call', 'Звонок'], ['telegram', 'Telegram'], ['viber', 'Viber'], ['whatsapp', 'WhatsApp'], ['email', 'Почта'], ['sms', 'SMS'], ['meeting', 'Встреча'], ['other', 'Другое']];
  const TASK_KINDS = [['call', 'Позвонить'], ['message', 'Написать'], ['follow_up', 'Вернуться'], ['payment', 'Оплата'], ['document', 'Документы'], ['auction', 'Аукцион'], ['delivery', 'Доставка'], ['other', 'Другое']];
  // Path of a car, step by step. Old codes kept; new ones are plain event_type strings (logistics.add stores any type).
  const LOG_EVENTS = [['us_pickup', 'Вывоз с аукциона'], ['us_warehouse', 'Склад в США'], ['container_assigned', 'Контейнер назначен'], ['container_loaded', 'Погружен в контейнер'],
    ['vessel_departed', 'Судно вышло из США'], ['port_arrived', 'Прибыл в порт'], ['port_klaipeda', 'Клайпеда'], ['left_klaipeda', 'Выезд из Клайпеды'],
    ['arrived_lviv', 'Львов / склад в Украине'], ['customs_cleared', 'Растаможено'], ['ready', 'Готова к выдаче'], ['handover', 'Выдача клиенту'], ['other', 'Другое']];
  const MERGE_REASON = { same_contact_key: 'одинаковый контакт', viber_same_chat: 'один чат Viber', viber_same_first_name: 'одно имя в Viber', lube_sheet_possible_same: 'возможно один человек (лист Люба-Авто)' };
  const SOURCE = { lube_sheet: 'Лист Люба-Авто', viber_import: 'Viber' };
  const safeUrl = u => (typeof u === 'string' && /^https?:\/\/[^\s"'<>]+$/i.test(u.trim())) ? u.trim() : null; // only http(s) links, never javascript: etc.
  const extLink = (label, url) => { const h = safeUrl(url); if (!h) return null; const a = el('a', label, 'crm-btn'); a.href = h; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; };
  const PAY_KINDS = [['deposit', 'Первый платёж'], ['auction', 'Аукцион'], ['logistics', 'Логистика'], ['customs', 'Растаможка'], ['fee', 'Комиссия'], ['repair', 'Ремонт'], ['refund', 'Возврат'], ['other', 'Другое']];

  // Seven visible steps of a car (deal); ops stages map onto them.
  const STEPS = [['SELECTION', 'Подбор'], ['BIDDING', 'Ставка'], ['PURCHASE', 'Куплено'], ['PAYMENT', 'Оплата'], ['LOGISTICS', 'Доставка'], ['CUSTOMS', 'Растаможка'], ['DELIVERY', 'Выдача']];
  const STEP_OF = { LEAD: 0, BRIEF: 0, SELECTION: 0, LOTS: 0, BIDDING: 1, PURCHASE: 2, PAYMENT: 3, LOGISTICS: 4, DOCUMENTS: 5, CUSTOMS: 5, DELIVERY: 6, REPAIR: 7, REVIEW: 7, REFERRAL: 7, done: 7 };
  const BOARD = [['Подбор и ставка', ['LEAD', 'BRIEF', 'SELECTION', 'LOTS', 'BIDDING']], ['Куплено', ['PURCHASE']], ['Оплата', ['PAYMENT']], ['Доставка', ['LOGISTICS']],
    ['Документы и растаможка', ['DOCUMENTS', 'CUSTOMS']], ['Выдача', ['DELIVERY']], ['После выдачи', ['REPAIR', 'REVIEW', 'REFERRAL']], ['Этап не распознан', null]];
  const plural = (n, one, few, many) => { const a = Math.abs(n) % 100, b = a % 10; return (a > 10 && a < 20) ? many : b === 1 ? one : (b >= 2 && b <= 4) ? few : many; };
  const ago = s => { const t = new Date(s); if (!s || isNaN(t)) return ''; const d = Math.floor((Date.now() - t.getTime()) / 864e5);
    return d <= 0 ? 'сегодня' : d === 1 ? 'вчера' : d < 31 ? d + ' дн. назад' : d < 365 ? Math.floor(d / 30) + ' мес. назад' : Math.floor(d / 365) + ' г. назад'; };
  const initials = s => String(s || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  const store = { get: k => { try { return global.localStorage?.getItem(k); } catch { return null; } }, set: (k, v) => { try { global.localStorage?.setItem(k, v); } catch { /* private mode */ } },
    del: k => { try { global.localStorage?.removeItem(k); } catch { /* private mode */ } } };
  const token = () => { const t = store.get(TOKEN_KEY); return t && /^[0-9a-f]{64}$/.test(t) ? t : null; };
  class LoginNeeded extends Error { constructor(m) { super(m || 'Нужно войти'); this.login = true; } }
  // status of a client = dot + word (never colour alone)
  function custStatus(c) {
    const v = String(c.viber_status || '');
    if (Number(c.active_deals) > 0) return ['Машина в работе', 'work'];
    if (Number(c.cars_bought) > 0 || Number(c.deals_total) > 0 || /(^|,\s*)купил/.test(v)) return ['Купил', 'ok']; // «тёплый: не купил» is not a purchase
    if (/тёпл|тепл/.test(v)) return ['Тёплый', 'neutral'];
    if (/вышел|отказ/.test(v)) return ['Ушёл', 'bad'];
    if (/старый/.test(v)) return ['Старый запрос', 'neutral'];
    return ['Новый', 'neutral'];
  }
  const dot = (label, tone) => add(el('span', null, 'crm-status crm-' + tone), el('i'), el('span', label));
  // A stage we do not know is shown as unknown, never as step 0; cancelled is grey, not "selection".
  function stepBar(stage) {
    const bar = el('div', null, 'crm-steps'); bar.setAttribute('aria-hidden', 'true');
    const known = Object.prototype.hasOwnProperty.call(STEP_OF, stage);
    const n = known ? STEP_OF[stage] : -1;
    if (stage === 'cancelled' || !known) bar.className = 'crm-steps ' + (stage === 'cancelled' ? 'cancelled' : 'unknown');
    STEPS.forEach((_, i) => bar.append(el('span', null, (stage === 'cancelled' || !known) ? '' : i < n ? 'done' : i === n ? 'now' : '')));
    return bar;
  }
  const stepLabel = stage => !stage ? 'Этап не указан' : stage === 'done' ? 'Выдана' : stage === 'cancelled' ? 'Отменена'
    : Object.prototype.hasOwnProperty.call(STEP_OF, stage) ? (STAGE[stage] || STEPS[STEP_OF[stage]]?.[1] || stage) : 'Этап не распознан: ' + stage;
  // "from Viber, not checked": the cars count of imported clients comes from old chats, not from deals
  const viberUnchecked = c => c.first_source === 'viber_import' && !(Number(c.deals_total) > 0);
  const carsOf = c => Math.max(Number(c.cars_bought) || 0, Number(c.deals_total ?? c.active_deals) || 0, Number(c.active_deals) || 0);

  const st = { role: null, who: null, crmReady: false, legacy: false, includeTest: false, prefix: '#crm', root: null, embedded: false, h: null };

  // ---------- DOM helpers (textContent only, never innerHTML with data) ----------
  const el = (tag, text, cls) => { const n = document.createElement(tag); if (text != null) n.textContent = String(text); if (cls) n.className = cls; return n; };
  const add = (p, ...c) => { p.append(...c.filter(x => x != null && x !== false)); return p; };
  const button = (label, fn, cls) => { const b = el('button', label, cls || 'crm-btn'); b.type = 'button'; b.onclick = fn; return b; };
  const linkTo = (label, route) => { const a = el('a', label, 'crm-link'); a.href = st.prefix + (route ? '/' + route : ''); return a; };
  const dt = s => { const t = new Date(s); return s && !isNaN(t) ? t.toLocaleString('ru-UA', { timeZone: 'Europe/Kyiv', dateStyle: 'short', timeStyle: 'short' }) : '—'; };
  const day = s => { const t = new Date(s); return s && !isNaN(t) ? t.toLocaleDateString('ru-UA', { timeZone: 'Europe/Kyiv' }) : '—'; };
  const money = n => n == null ? '—' : new Intl.NumberFormat('ru-UA', { maximumFractionDigits: 0 }).format(n) + ' $';
  const vehicle = v => v ? [v.year, v.make, v.model].filter(Boolean).join(' ') || '—' : '—';
  const card = (title, ...c) => add(el('section', null, 'crm-card'), el('h2', title), ...c);
  function table(headers, rows) {
    if (!rows.length) return el('p', 'Пока пусто', 'crm-empty');
    const t = el('table', null, 'crm-table');
    add(t, add(el('thead'), add(el('tr'), ...headers.map(h => el('th', h)))));
    add(t, add(el('tbody'), ...rows.map(r => add(el('tr'), ...r.map(x => add(el('td'), x instanceof Node ? x : document.createTextNode(x ?? '—')))))));
    return add(el('div', null, 'crm-scroll'), t);
  }
  function select(options, value) { const s = el('select'); for (const [v, l] of options) { const o = el('option', l); o.value = v; if (v === value) o.selected = true; s.append(o); } return s; }
  function input(placeholder, type = 'text', value) { const i = el('input'); i.type = type; i.placeholder = placeholder; if (value != null) i.value = value; return i; }
  function field(label, control) { return add(el('label', null, 'crm-field'), el('span', label), control); }
  function form(title, fields, submitLabel, onSubmit) {
    const f = el('form', null, 'crm-form');
    const msg = el('p', null, 'crm-msg');
    add(f, title ? el('h3', title) : null, ...fields, add(el('div', null, 'crm-row'), (() => { const b = el('button', submitLabel, 'crm-btn crm-primary'); b.type = 'submit'; return b; })()), msg);
    f.onsubmit = async ev => {
      ev.preventDefault();
      const b = f.querySelector('button[type=submit]'); b.disabled = true; msg.textContent = '';
      try { await onSubmit(); } catch (e) { msg.textContent = e.message; msg.className = 'crm-msg crm-error'; } finally { b.disabled = false; }
    };
    return f;
  }
  const details = (summary, ...content) => add(el('details', null, 'crm-details'), el('summary', summary), ...content);

  // ---------- API ----------
  const ERR = { unauthorized: 'Сессия закончилась, войдите снова', forbidden: 'Нет прав на это действие', not_found: 'Не найдено', invalid_argument: 'Проверьте поля', conflict: 'Конфликт данных',
    idempotency_conflict: 'Повтор запроса с другим действием', internal_error: 'Ошибка сервера CRM' };
  async function api(op, args = {}, write = false) {
    const body = { op, args };
    if (write) body.idempotency_key = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2)).replace(/[^A-Za-z0-9_-]/g, '');
    const t = token(); if (!t) throw new LoginNeeded();
    let res;
    try { res = await fetch(API, { method: 'POST', credentials: 'omit', headers: { 'content-type': 'application/json', 'x-crm-action': '1', authorization: 'Bearer ' + t }, body: JSON.stringify(body) }); }
    catch { throw new Error('Нет связи с сервером CRM. Проверьте интернет и обновите страницу.'); }
    let out = null; try { out = await res.json(); } catch { /* not json */ }
    if (res.status === 401) { store.del(TOKEN_KEY); st.who = null; throw new LoginNeeded(ERR.unauthorized); }
    if (!out?.ok) { const c = out?.error?.code; const m = out?.error?.message; throw new Error((ERR[c] || 'Ошибка') + (m && m !== c ? ': ' + m : '')); }
    return out.data;
  }
  const withTest = a => (st.includeTest ? { ...a, include_test: true } : a);
  // Lists come in pages of 200 (server cap). Counts, chips and sorting need the whole list, so read every page.
  const PAGE = 200, MAX_ROWS = 5000;
  async function fetchAll(op, args = {}) {
    const out = [];
    for (let offset = 0; offset < MAX_ROWS; offset += PAGE) {
      const rows = await api(op, { ...args, limit: PAGE, offset });
      out.push(...(rows || []));
      if (!rows || rows.length < PAGE) break;
    }
    return out;
  }
  const narrow = () => { try { return Boolean(global.matchMedia?.('(max-width: 760px)').matches); } catch { return false; } };
  // "Сделано" with visible error and the button back on failure
  function doneBtn(t, after, holder) {
    return button('Сделано', async ev => {
      const b = ev.target; b.disabled = true;
      try { await api('tasks.update', { task_id: t.id, status: 'done' }, true); after(); }
      catch (e) { b.disabled = false; alertBox(holder || b.parentNode || st.root, 'Задача не закрыта: ' + e.message); }
    });
  }

  // ---------- shell ----------
  function routeParts() {
    const h = location.hash.slice(1).replace(/^\//, '').split('/');
    return st.embedded ? h.slice(1) : h; // embedded: #crm/<view>/<id>; standalone: #/<view>/<id>
  }
  async function post(path, body, auth) {
    const h = { 'content-type': 'application/json', 'x-crm-action': '1' };
    if (auth) { const t = token(); if (!t) throw new LoginNeeded(); h.authorization = 'Bearer ' + t; }
    let res; try { res = await fetch(API_BASE + path, { method: 'POST', credentials: 'omit', headers: h, body: JSON.stringify(body || {}) }); }
    catch { throw new Error('Нет связи с сервером CRM. Проверьте интернет и обновите страницу.'); }
    let out = null; try { out = await res.json(); } catch { /* not json */ }
    return { status: res.status, out: out || {} };
  }
  async function whoami() {
    if (!token()) throw new LoginNeeded();
    const { status, out: w } = await post('/whoami', {}, true);
    if (status === 401) { store.del(TOKEN_KEY); throw new LoginNeeded(ERR.unauthorized); }
    if (!w.ok) throw new Error('Не удалось проверить доступ к CRM');
    // role only from the server (the session key belongs to one CRM actor)
    return { role: w.role, name: w.name, mapping_configured: true, keys_configured: { [w.role]: true }, legacy_registry: false, shtab_url: w.shtab_url, expires_at: w.expires_at };
  }
  const LOGIN_ERR = { too_soon: 'Код уже отправлен. Новый можно запросить через минуту.', too_many: 'Слишком много запросов кода. Попробуйте через час.',
    send_failed: 'Telegram не принял сообщение. Откройте @cars24club_bot, нажмите «Старт» и запросите код снова.', no_code: 'Код устарел или не запрошен. Запросите новый.',
    locked: 'Слишком много неверных попыток. Запросите новый код.', bad_code: 'Код не подходит.', not_configured: 'Вход ещё не настроен на сервере.' };
  function vLogin(body, note) {
    const box = add(el('section', null, 'crm-card crm-login'), add(el('div', null, 'crm-brand crm-login-brand'), el('i'), el('span', 'CRM Cars24')), el('h1', 'Вход'),
      el('p', 'Код для входа придёт вам в Telegram от бота @cars24club_bot. Он действует 10 минут.', 'crm-note'));
    if (note) box.append(el('p', note, 'crm-error'));
    const msg = el('p', null, 'crm-msg');
    const code = input('6 цифр из Telegram', 'text'); code.setAttribute('inputmode', 'numeric'); code.setAttribute('autocomplete', 'one-time-code'); code.setAttribute('maxlength', '6');
    const send = button('Получить код в Telegram', async () => {
      send.disabled = true; msg.className = 'crm-msg'; msg.textContent = 'Отправляю код…';
      try {
        const { out } = await post('/login/start', {});
        if (out.ok) { msg.textContent = 'Код отправлен в Telegram. Введите его ниже.'; send.textContent = 'Отправить код ещё раз'; code.focus?.(); }
        else { msg.className = 'crm-msg crm-error'; msg.textContent = LOGIN_ERR[out.error?.code] || 'Не удалось отправить код.'; }
      } catch (e) { msg.className = 'crm-msg crm-error'; msg.textContent = e.message; }
      finally { setTimeout(() => { send.disabled = false; }, 3000); }
    }, 'crm-btn crm-primary');
    const f = el('form', null, 'crm-form crm-login-form');
    const go = el('button', 'Войти', 'crm-btn crm-primary'); go.type = 'submit';
    add(f, field('Код', code), add(el('div', null, 'crm-row'), go));
    f.onsubmit = async ev => {
      ev.preventDefault?.(); go.disabled = true; msg.className = 'crm-msg'; msg.textContent = '';
      try {
        const { out } = await post('/login/verify', { code: String(code.value || '').replace(/\D/g, '') });
        if (out.ok && /^[0-9a-f]{64}$/.test(out.token || '')) { store.set(TOKEN_KEY, out.token); st.who = null; location.hash = '#/'; draw(); return; }
        msg.className = 'crm-msg crm-error';
        msg.textContent = (LOGIN_ERR[out.error?.code] || 'Не удалось войти.') + (out.error?.code === 'bad_code' && out.left != null ? ' Осталось попыток: ' + Math.max(0, out.left) + '.' : '');
      } catch (e) { msg.className = 'crm-msg crm-error'; msg.textContent = e.message; }
      finally { go.disabled = false; }
    };
    add(box, add(el('div', null, 'crm-row'), send), f, msg, el('p', 'Доступ только у Егора. Вход на этом устройстве держится 30 дней, потом код нужно запросить снова.', 'crm-note'));
    body.replaceChildren(box);
  }
  async function logout() {
    try { await post('/logout', {}, true); } catch { /* offline: forget locally anyway */ }
    store.del(TOKEN_KEY); st.who = null; st.role = null; st.crmReady = false; location.hash = '#/'; draw();
  }
  function sidebar(active, badge) {
    const items = st.crmReady ? [['', 'Сегодня'], ['leads', 'Заявки'], ['customers', 'Клиенты'], ['deals', 'Машины в работе'], ['tasks', 'Задачи']] : [];
    const own = [];
    if (st.crmReady && st.role === 'owner') own.push(['merges', 'Спорные карточки']);
    if (st.legacy && global.renderPurchaseRegistry) own.push(['registry', 'Реестр купленных']);
    const nav = el('nav', null, 'crm-nav'); nav.setAttribute('aria-label', 'Разделы CRM');
    nav.append(add(el('div', null, 'crm-brand'), el('i'), el('span', 'CRM Cars24')));
    const hq = safeUrl(st.who?.shtab_url);
    if (hq && !st.embedded) { const a = el('a', '← В штаб', 'crm-nav-link crm-nav-hq'); a.href = hq; a.rel = 'noopener'; nav.append(a); }
    const link = ([r, l]) => { const a = linkTo(l, r); a.className = 'crm-nav-link'; if (r === active || (r === 'customers' && active === 'customer') || (r === 'deals' && active === 'deal')) a.setAttribute('aria-current', 'page');
      if (r === 'leads' && badge) a.append(el('b', badge)); return a; };
    items.forEach(i => nav.append(link(i)));
    if (own.length) { nav.append(el('div', 'Только Егор', 'crm-nav-sep')); own.forEach(i => nav.append(link(i))); }
    const tg = el('label', null, 'crm-toggle crm-nav-test'); const cb = input('', 'checkbox'); cb.checked = st.includeTest; cb.onchange = () => { st.includeTest = cb.checked; draw(); };
    add(tg, cb, el('span', 'Показывать тестовые'));
    if (st.crmReady) nav.append(tg);
    const who = add(el('div', null, 'crm-nav-who'), el('span', st.role === 'owner' ? 'Егор · владелец' : st.role === 'manager' ? 'Менеджер' : ''));
    if (!st.embedded) who.append(button('Выйти', logout, 'crm-nav-out'));
    who.append(el('small', 'версия ' + APP_VERSION, 'crm-nav-ver'));
    nav.append(who);
    return nav;
  }
  async function draw() {
    const root = st.root; if (!root) return;
    let [view = '', id] = routeParts();
    const body = el('div', null, 'crm-body');
    root.replaceChildren(body);
    body.append(el('p', 'Загрузка…', 'crm-empty'));
    try {
      if (!st.who) {
        st.who = await whoami();
        st.role = st.who.mapping_configured ? st.who.role : null; // role only from the server mapping
        st.crmReady = Boolean(st.role && st.who.keys_configured?.[st.role]);
        st.legacy = st.embedded && st.who.legacy_registry === true; // the manager never gets the historical registry
      }
    } catch (e) {
      if (e.login) { root.classList?.add('crm-app-login'); vLogin(body, e.message !== 'Нужно войти' ? e.message : null); return; }
      body.replaceChildren(add(el('div', null, 'crm-card'), el('p', e.message, 'crm-error')));
      return;
    }
    root.classList?.remove('crm-app-login');
    if (!st.crmReady && view !== 'registry') view = st.legacy ? 'registry' : 'notice';
    let badge = null;
    if (st.crmReady) { try { const s = await api('dashboard.summary', withTest({})); st.summary = s; badge = s.leads_unprocessed || null; } catch { st.summary = null; } }
    root.replaceChildren(sidebar(view, badge), body);
    if (!st.crmReady && st.legacy) body.replaceChildren(el('p', 'Новая CRM ещё не подключена на сервере Штаба. Пока работает прежний реестр купленных машин.', 'crm-note'));
    else body.replaceChildren();
    try {
      const views = { '': vToday, leads: vLeads, customers: vCustomers, customer: vCustomer, tasks: vTasks, deals: vDeals, deal: vDeal, merges: vMerges, registry: vRegistry, notice: vNotice };
      const fn = (!st.crmReady && view !== 'registry') ? vNotice : (views[view] || vToday);
      await fn(body, id);
    } catch (e) {
      if (e.login) { root.replaceChildren(body); vLogin(body, e.message); return; }
      body.append(add(el('div', null, 'crm-card'), el('p', e.message, 'crm-error'),
        st.legacy ? el('p', 'Прежний реестр купленных машин доступен в разделе «Реестр купленных».', 'crm-note') : null));
    }
  }
  async function vNotice(body) {
    body.append(add(el('div', null, 'crm-card'), el('p', 'CRM для этого входа ещё не подключена.', 'crm-error'),
      el('p', 'У этого входа нет роли в CRM.', 'crm-note')));
  }

  // ---------- views ----------
  const pageHead = (title, sub, ...actions) => add(el('header', null, 'crm-page-head'), add(el('div'), el('h1', title), sub ? el('p', sub, 'crm-note') : null), actions.length ? add(el('div', null, 'crm-row crm-actions'), ...actions) : null);
  const kpiTile = (label, value, route, sub) => { const a = add(el('a', null, 'crm-kpi'), el('span', label), el('strong', value ?? 0), sub ? el('small', sub) : null); a.href = st.prefix + (route ? '/' + route : ''); return a; };

  async function vToday(body) {
    const s = st.summary || await api('dashboard.summary', withTest({}));
    const today = new Date().toLocaleDateString('ru-UA', { timeZone: 'Europe/Kyiv', weekday: 'long', day: 'numeric', month: 'long' });
    body.append(pageHead('Сегодня', today + ' · то, что ждёт действия'));
    const grid = add(el('div', null, 'crm-kpis'),
      kpiTile('Новых заявок не разобрано', s.leads_unprocessed, 'leads'),
      kpiTile('Открытых задач', s.tasks_open, 'tasks', s.tasks_overdue ? 'просрочено: ' + s.tasks_overdue : null),
      kpiTile('Машин в работе', Object.entries(s.deals_by_stage || {}).filter(([k]) => !['done', 'cancelled'].includes(k)).reduce((n, [, v]) => n + Number(v || 0), 0), 'deals'));
    if (st.role === 'owner') grid.append(kpiTile('Спорных карточек', s.merge_candidates_open, 'merges'));
    if (st.role === 'owner' && s.payments_planned_usd != null) grid.append(kpiTile('Ожидаем платежей', money(s.payments_planned_usd), 'deals', 'видит только Егор'));
    body.append(grid);
    const cols = el('div', null, 'crm-cols');
    const leadsBox = card('Новые заявки'); const tasksBox = card('Задачи');
    cols.append(leadsBox, tasksBox); body.append(cols);
    const [leads, tasks] = await Promise.all([api('leads.list', withTest({ unprocessed: true, limit: 5 })), api('tasks.list', withTest({ status: 'open', limit: 8 }))]);
    if (!leads.length) leadsBox.append(el('p', 'Все заявки разобраны.', 'crm-empty'));
    for (const l of leads) leadsBox.append(add(el('div', null, 'crm-li'), add(el('div', null, 'crm-grow'), add(el('div'), el('strong', l.name || 'Без имени'), document.createTextNode(' · ' + vehicle(l.desired_vehicle))),
      el('div', [l.site || l.source_channel, ago(l.created_at)].filter(Boolean).join(' · '), 'crm-sub-t')), processBtn(l, leadsBox)));
    const now = Date.now();
    if (!tasks.length) tasksBox.append(el('p', 'Открытых задач нет.', 'crm-empty'));
    for (const t of tasks) tasksBox.append(add(el('div', null, 'crm-li'), add(el('div', null, 'crm-grow'), el('div', t.title),
      add(el('div', null, 'crm-sub-t'), t.customer_id ? linkTo(t.customer_name || 'Клиент', 'customer/' + t.customer_id) : null, el('span', t.due_at ? ' · ' + dt(t.due_at) : '', t.due_at && new Date(t.due_at).getTime() < now ? 'crm-error' : ''))),
      doneBtn(t, draw, tasksBox)));
    const stages = Object.entries(s.deals_by_stage || {});
    if (stages.length) body.append(card('Машины по этапам', add(el('div', null, 'crm-row'), ...stages.map(([k, v]) => { const a = linkTo(stepLabel(k) + ' · ' + v, 'deals'); a.className = 'crm-chip'; return a; }))));
    if (st.legacy) { const a = el('a', 'Демонстрация полной цепочки покупки (искусственные данные)', 'crm-link'); a.href = '/assets/crm-workflow-demo.html'; body.append(a); }
  }
  function processBtn(l, holder) {
    return button('Разобрать', async ev => {
      ev.target.disabled = true;
      try { const r = await api('leads.process', { lead_id: l.id }, true); location.hash = st.prefix + '/customer/' + r.customer_id; }
      catch (e) { ev.target.disabled = false; alertBox(holder, e.message); }
    }, 'crm-btn crm-primary');
  }

  async function vLeads(body) {
    let onlyNew = true;
    const holder = el('div');
    const toggle = add(el('label', null, 'crm-toggle'), (() => { const c = input('', 'checkbox'); c.checked = true; c.onchange = () => { onlyNew = c.checked; load(); }; return c; })(), el('span', 'Только неразобранные'));
    body.append(pageHead('Заявки', 'С сайтов, ботов и рекламы. «Разобрать» находит или создаёт клиента.', toggle), holder);
    async function load() {
      holder.replaceChildren(el('p', 'Загрузка…', 'crm-empty'));
      const rows = await api('leads.list', withTest(onlyNew ? { unprocessed: true, limit: 100 } : { limit: 100 }));
      holder.replaceChildren(table(['Когда', 'Откуда', 'Имя', 'Контакт', 'Машина', 'Статус', ''], rows.map(l => [
        dt(l.created_at), l.site || l.source_channel, l.name || '—', l.contact || '—', vehicle(l.desired_vehicle), LEAD_STATUS[l.status] || l.status,
        l.customer_id ? linkTo('Карточка', 'customer/' + l.customer_id) : processBtn(l, holder)])));
    }
    await load();
  }

  async function vCustomers(body) {
    const q = input('Имя, телефон, Telegram', 'search');
    q.setAttribute('aria-label', 'Поиск клиента');
    let view = store.get('crm.customers.view') === 'list' ? 'list' : 'grid';
    let set = 'all', sort = 'cars', rows = [];
    const SETS = [['all', 'Все', () => true], ['bought', 'Купили', c => carsOf(c) > 0], ['repeat', 'Повторные', c => carsOf(c) >= 2],
      ['work', 'Машина в работе', c => Number(c.active_deals) > 0], ['warm', 'Тёплые', c => custStatus(c)[0] === 'Тёплый'], ['gone', 'Ушли', c => custStatus(c)[0] === 'Ушёл']];
    const sub = el('p', null, 'crm-note');
    const formBox = el('div');
    const addBtn = button('+ Клиент', () => { formBox.hidden = !formBox.hidden; }, 'crm-btn crm-primary crm-big');
    const head = add(el('header', null, 'crm-page-head'), add(el('div'), el('h1', 'Клиенты'), sub), add(el('div', null, 'crm-row crm-actions'), add(el('label', null, 'crm-search'), q), addBtn));
    const chips = el('div', null, 'crm-row crm-chips');
    const sortSel = select([['cars', 'Больше машин'], ['last_contact', 'Недавний контакт'], ['new', 'Новые'], ['name', 'По имени']], sort);
    sortSel.onchange = () => { sort = sortSel.value; paint(); };
    const seg = el('div', null, 'crm-seg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Вид');
    const segBtn = (v, l) => { const b = button(l, () => { view = v; store.set('crm.customers.view', v); paint(); }); b.setAttribute('aria-pressed', String(view === v)); return b; };
    const tools = add(el('div', null, 'crm-toolbar'), chips, add(el('div', null, 'crm-row'), add(el('label', null, 'crm-toggle'), el('span', 'Порядок'), sortSel), seg));
    const holder = el('div');
    formBox.hidden = true;
    const name = input('Имя и фамилия'), contact = input('Телефон или @telegram'), notes = input('Заметка');
    formBox.append(card('Новый клиент', form(null, [field('Имя', name), field('Контакт', contact), field('Заметка', notes)], 'Создать', async () => {
      const r = await api('customers.create', { full_name: name.value, notes: notes.value || undefined, test: st.includeTest || undefined,
        contacts: contact.value.trim() ? [{ value: contact.value.trim(), is_primary: true }] : [] }, true);
      location.hash = st.prefix + '/customer/' + r.customer_id;
    })));
    body.append(head, formBox, tools, holder);

    function paint() {
      const total = rows.length, bought = rows.filter(c => carsOf(c) > 0).length, fromViber = rows.filter(viberUnchecked).length;
      sub.textContent = total + ' ' + plural(total, 'клиент', 'клиента', 'клиентов') + ', ' + bought + ' купили у нас' + (fromViber ? ' · у ' + fromViber + ' число машин из Viber, не сверено' : '');
      chips.replaceChildren(...SETS.map(([k, l, f]) => { const n = rows.filter(f).length; if (k !== 'all' && !n) return null;
        const b = button(l + ' ' + n, () => { set = k; paint(); }, 'crm-chip' + (set === k ? ' on' : '')); b.setAttribute('aria-pressed', String(set === k)); return b; }).filter(Boolean));
      seg.replaceChildren(segBtn('grid', 'Карточки'), segBtn('list', 'Список'));
      const f = (SETS.find(x => x[0] === set) || SETS[0])[2];
      const shown = rows.filter(f).slice().sort({
        cars: (a, b) => carsOf(b) - carsOf(a) || String(b.last_contact || '').localeCompare(String(a.last_contact || '')),
        last_contact: (a, b) => String(b.last_contact || '').localeCompare(String(a.last_contact || '')),
        new: (a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')),
        name: (a, b) => String(a.full_name || '').localeCompare(String(b.full_name || ''), 'ru') }[sort]);
      if (!shown.length) { holder.replaceChildren(el('p', q.value.trim() ? 'Никого не нашли. Попробуйте телефон или часть имени.' : 'В этой подборке пока никого.', 'crm-empty')); return; }
      if (view === 'grid') {
        holder.replaceChildren(add(el('div', null, 'crm-cgrid'), ...shown.map(c => {
          const a = el('a', null, 'crm-ccard'); a.href = st.prefix + '/customer/' + c.id;
          const n = carsOf(c); const models = Array.isArray(c.models) ? c.models : []; const [stText, tone] = custStatus(c);
          add(a, add(el('div', null, 'crm-ccard-top'), el('span', initials(c.full_name), 'crm-ava'),
            add(el('div', null, 'crm-grow crm-clip'), el('strong', c.full_name + (c.is_test ? ' (тест)' : '')), el('div', c.city || c.primary_contact || '', 'crm-sub-t')),
            add(el('div', null, 'crm-cars'), el('b', n), el('small', plural(n, 'машина', 'машины', 'машин')))),
            models.length ? add(el('div', null, 'crm-row crm-models'), ...models.slice(0, 3).map(m => el('span', m, 'crm-tag')), models.length > 3 ? el('span', '+' + (models.length - 3), 'crm-tag') : null) : null,
            viberUnchecked(c) ? el('span', 'Viber · не сверено', 'crm-tag crm-tag-warn') : null,
            add(el('div', null, 'crm-ccard-foot'), dot(stText, tone), el('span', ago(c.last_contact), 'crm-sub-t')));
          return a;
        })));
      } else {
        holder.replaceChildren(table(['Клиент', 'Машин', 'Машины', 'Статус', 'Контакт', 'Город'], shown.map(c => {
          const models = Array.isArray(c.models) ? c.models : []; const [stText, tone] = custStatus(c);
          return [linkTo(c.full_name + (c.is_test ? ' (тест)' : ''), 'customer/' + c.id), String(carsOf(c)) + (viberUnchecked(c) ? ' · Viber' : ''), models.slice(0, 2).join(', ') + (models.length > 2 ? ' +' + (models.length - 2) : '') || '—',
            dot(stText, tone), ago(c.last_contact) || '—', c.city || '—'];
        })));
      }
    }
    const run = async () => {
      const [list, allDeals] = await Promise.all([fetchAll('customers.list', withTest({ q: q.value.trim() || undefined, sort: 'cars' })), fetchAll('deals.list', withTest({}))]);
      const per = {}; for (const d of allDeals) if (d.customer_id && d.stage !== 'cancelled') per[d.customer_id] = (per[d.customer_id] || 0) + 1;
      rows = list.map(c => ({ ...c, deals_total: per[c.id] || 0 })); paint();
    };
    let timer; q.oninput = () => { clearTimeout(timer); timer = setTimeout(run, 300); };
    await run();
  }

  async function vCustomer(body, id) {
    if (!id) { location.hash = st.prefix + '/customers'; return; }
    const c = await api('customers.get', { customer_id: id });
    const reload = () => draw();
    const name = c.full_name || c.display_name || 'Клиент';
    const nCars = Math.max(Number(c.cars_bought) || 0, (c.deals || []).filter(d => d.stage !== 'cancelled').length);
    const lastLead = (c.leads || [])[0];
    const deals = c.deals || [];

    // breadcrumb + header: who, key facts, one main action
    const crumbs = add(el('div', null, 'crm-crumbs'), linkTo('Клиенты', 'customers'), el('span', ' › ' + name));
    const newDeal = el('details', null, 'crm-details');
    const mainBtn = button('+ Машина', () => { st.custTab = 'cars'; paintTab(); newDeal.open = true; }, 'crm-btn crm-primary crm-big');
    const badges = add(el('div', null, 'crm-row'),
      nCars ? el('span', nCars + ' ' + plural(nCars, 'машина', 'машины', 'машин'), 'crm-tag crm-tag-accent') : null,
      nCars >= 2 ? el('span', 'Повторный', 'crm-tag') : null, c.first_source === 'viber_import' && !(c.deals || []).length && nCars ? el('span', 'число из Viber, не сверено', 'crm-tag crm-tag-warn') : null, c.metadata?.is_test ? el('span', 'тест', 'crm-tag') : null);
    const meta = [c.city, c.first_source && ('источник: ' + (SOURCE[c.first_source] || c.first_source)), c.created_at && ('в CRM с ' + day(c.created_at))].filter(Boolean).join(' · ');
    const head = add(el('header', null, 'crm-page-head'), add(el('div', null, 'crm-row crm-who'), el('span', initials(name), 'crm-ava crm-ava-lg'),
      add(el('div'), el('h1', name), el('p', meta, 'crm-note'), badges)), add(el('div', null, 'crm-row crm-actions'), mainBtn));
    body.append(crumbs, head);
    if (c.merged_into_id) body.append(add(el('p', 'Карточка объединена с другой. ', 'crm-warn'), linkTo('Открыть основную', 'customer/' + c.merged_into_id)));
    if (c.merge_candidates?.length) body.append(el('p', 'Есть похожие карточки: решение принимает Егор в разделе «Спорные карточки».', 'crm-warn'));

    const layout = el('div', null, 'crm-split');
    const aside = el('aside', null, 'crm-aside');
    const main = el('section', null, 'crm-main');
    layout.append(aside, main); body.append(layout);

    // ---- left: data about the person ----
    const ckind = select([['', 'Определить'], ['phone', 'Телефон'], ['telegram', 'Telegram'], ['viber', 'Viber'], ['whatsapp', 'WhatsApp'], ['email', 'Почта'], ['instagram', 'Instagram'], ['other', 'Другое']], '');
    const cval = input('Значение');
    const KIND = { phone: 'Телефон', telegram: 'Telegram', viber: 'Viber', whatsapp: 'WhatsApp', email: 'Почта', instagram: 'Instagram', other: 'Другое' };
    const kv = pairs => { const dl = el('dl', null, 'crm-kv'); for (const [k, v] of pairs) if (v != null && v !== '') dl.append(el('dt', k), el('dd', v)); return dl.children.length ? dl : null; };
    aside.append(card('Контакты', (c.contacts || []).length ? kv(c.contacts.map(x => [KIND[x.kind] || x.kind, x.value + (x.is_primary ? ' · основной' : '')])) : el('p', 'Контактов нет', 'crm-empty'),
      details('Добавить контакт', form(null, [field('Тип', ckind), field('Контакт', cval)], 'Добавить', async () => { await api('contacts.add', { customer_id: id, kind: ckind.value || undefined, value: cval.value }, true); reload(); }))));
    const PASS = { have: 'копия есть', none: 'нет', requested: 'запросили' };
    const docs = kv([['Оформлять на', c.registered_to], ['Паспорт', c.passport_status ? (PASS[c.passport_status] || c.passport_status) : null], ['Примечание', c.passport_note], ['Платит', c.payer_name], ['Город оплаты', c.payment_city]]);
    if (docs) aside.append(card('Для документов', docs));
    const vib = c.profile?.viber || {};
    const vibModels = Array.isArray(vib.vins) ? vib.vins.map(v => String(v).replace(/^\S+\s+/, '')) : [];
    const about = kv([['Ник', c.nickname], ['Настоящее имя', c.real_name], ['Марки', Array.isArray(vib.brands) ? vib.brands.join(', ') : null], ['Бюджет', Array.isArray(vib.budgets_usd) && vib.budgets_usd.length ? vib.budgets_usd.map(money).join(', ') : null]]);
    if (about || c.notes) aside.append(add(card('О клиенте'), about, c.notes ? el('p', c.notes, 'crm-pre') : null));
    if (c.viber_history_url) { const a = el('a', 'Переписка Viber', 'crm-link'); a.href = c.viber_history_url; a.target = '_blank'; a.rel = 'noopener'; aside.append(a); }

    // ---- main: next step, then tabs ----
    const open = (c.tasks || []).filter(t => t.status === 'open').sort((a, b) => String(a.due_at || '9').localeCompare(String(b.due_at || '9')));
    if (open[0]) main.append(add(el('div', null, 'crm-next'), add(el('div', null, 'crm-grow'), el('strong', 'Следующий шаг: '), document.createTextNode(open[0].title + (open[0].due_at ? ' · ' + dt(open[0].due_at) : ''))),
      (() => { const b = doneBtn(open[0], reload, main); b.textContent = 'Готово'; return b; })()));
    const TABS = [['cars', 'Машины' + (deals.length ? ' ' + deals.length : '')], ['hist', 'История'], ['tasks', 'Задачи' + (open.length ? ' ' + open.length : '')], ['offer', 'Подбор и заявки']];
    if (st.role === 'owner') TABS.push(['pay', 'Оплаты · только Егор']);
    if (!TABS.some(t => t[0] === st.custTab)) st.custTab = 'cars';
    const tabbar = el('div', null, 'crm-tabbar'); tabbar.setAttribute('role', 'tablist');
    const panel = el('div', null, 'crm-panel');
    main.append(tabbar, panel);

    function paintTab() {
      tabbar.replaceChildren(...TABS.map(([k, l]) => { const b = button(l, () => { st.custTab = k; paintTab(); }, 'crm-tab'); b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(st.custTab === k)); return b; }));
      panel.replaceChildren();
      ({ cars: tabCars, hist: tabHist, tasks: tabTasks, offer: tabOffer, pay: tabPay }[st.custTab] || tabCars)();
    }

    function tabCars() {
      for (const d of deals) panel.append(dealBlock(d, c, reload, open.filter(t => t.deal_id === d.id)));
      if (!deals.length && vibModels.length) panel.append(add(el('div', null, 'crm-card'), el('h2', 'Машины из переписки Viber'), el('p', 'Пока не заведены сделками. Число и модели взяты из старых чатов, Егор их уточнит.', 'crm-note'),
        add(el('div', null, 'crm-row crm-models'), ...vibModels.map(m => el('span', m, 'crm-tag')))));
      if (!deals.length && !vibModels.length) panel.append(el('p', 'Машин пока нет. Когда лот куплен, нажмите «+ Машина».', 'crm-empty'));
      const dVin = input('VIN'), dMake = input('Марка'), dModel = input('Модель'), dLot = input('Лот'), dAuction = select([['copart', 'Copart'], ['iaai', 'IAAI'], ['other', 'Другой']], 'copart');
      newDeal.replaceChildren(el('summary', 'Новая машина (лот куплен)'), form(null, [field('VIN', dVin), field('Марка', dMake), field('Модель', dModel), field('Аукцион', dAuction), field('Лот', dLot)], 'Создать', async () => {
        await api('deals.create', { customer_id: id, lead_id: lastLead?.id, offer_id: (c.offers || [])[0]?.id, vin: dVin.value || undefined, make: dMake.value || undefined, model: dModel.value || undefined,
          auction: dAuction.value, lot_id: dLot.value || undefined }, true); reload();
      }));
      panel.append(newDeal);
    }

    function tabHist() {
      const iCh = select(CHANNELS, 'call'), iDir = select([['out', 'Исходящее'], ['in', 'Входящее'], ['internal', 'Заметка']], 'out'), iSum = el('textarea'), iOut = input('Итог (необязательно)');
      iSum.placeholder = 'О чём договорились';
      panel.append(details('Записать касание', form(null, [field('Канал', iCh), field('Направление', iDir), field('Суть', iSum), field('Итог', iOut)], 'Сохранить', async () => {
        await api('interactions.add', { customer_id: id, lead_id: lastLead?.id, channel: iCh.value, direction: iDir.value, summary: iSum.value, outcome: iOut.value || undefined }, true); reload();
      })));
      const items = (c.interactions || []);
      if (!items.length) { panel.append(el('p', 'Касаний пока нет.', 'crm-empty')); return; }
      const ol = el('ol', null, 'crm-feed');
      for (const x of items) ol.append(add(el('li'), el('span', dt(x.occurred_at), 'crm-sub-t'), el('span', (CHANNELS.find(k => k[0] === x.channel)?.[1] || x.channel) + (x.direction === 'in' ? ' ←' : x.direction === 'out' ? ' →' : ''), 'crm-tag'),
        add(el('span', null, 'crm-grow'), document.createTextNode(x.summary || ''), x.outcome ? el('span', ' · ' + x.outcome, 'crm-sub-t') : null, x.actor ? el('span', ' · ' + String(x.actor).replace('crm_api:', ''), 'crm-sub-t') : null)));
      panel.append(ol);
    }

    function tabTasks() {
      const tTitle = input('Что сделать'), tKind = select(TASK_KINDS, 'call'), tDue = input('', 'datetime-local');
      panel.append(table(['Задача', 'Машина', 'Срок', ''], open.map(t => [t.title, t.deal_id ? dealTitle(deals.find(d => d.id === t.deal_id)) : '—', dt(t.due_at), doneBtn(t, reload, panel)])),
        details('Новая задача', form(null, [field('Задача', tTitle), field('Тип', tKind), field('Срок', tDue)], 'Создать', async () => {
          await api('tasks.create', { title: tTitle.value, kind: tKind.value, customer_id: id, due_at: tDue.value ? new Date(tDue.value).toISOString() : undefined }, true); reload();
        })),
        (c.tasks || []).length > open.length ? details('Закрытые задачи (' + (c.tasks.length - open.length) + ')', table(['Задача', 'Закрыта'], c.tasks.filter(t => t.status !== 'open').map(t => [t.title, dt(t.done_at)]))) : null);
    }

    function tabOffer() {
      // what the client wants
      const rType = select([['car', 'Авто'], ['moto', 'Мото']], 'car'), rMake = input('Марка'), rModel = input('Модель'), rFrom = input('Год от', 'number'), rTo = input('Год до', 'number'), rBudget = input('Бюджет, $', 'number'), rNotes = input('Пожелания');
      panel.append(card('Что ищет клиент', table(['Тип', 'Машина', 'Годы', 'Бюджет', 'Пожелания', 'Статус'], (c.requirements || []).map(r => [r.vehicle_type === 'moto' ? 'Мото' : 'Авто', [r.make, r.model].filter(Boolean).join(' ') || '—',
        [r.year_from, r.year_to].filter(Boolean).join('–') || '—', money(r.budget_usd), r.notes, r.status === 'active' ? 'активно' : 'закрыто'])),
        details('Добавить потребность', form(null, [field('Тип', rType), field('Марка', rMake), field('Модель', rModel), field('Год от', rFrom), field('Год до', rTo), field('Бюджет', rBudget), field('Пожелания', rNotes)], 'Сохранить', async () => {
          await api('requirements.save', { customer_id: id, vehicle_type: rType.value, make: rMake.value || undefined, model: rModel.value || undefined, year_from: rFrom.value ? Number(rFrom.value) : undefined,
            year_to: rTo.value ? Number(rTo.value) : undefined, budget_usd: rBudget.value ? Number(rBudget.value) : undefined, notes: rNotes.value || undefined }, true); reload();
        }))));
      // lot offers
      const offersBox = card('Подборы лотов');
      for (const o of (c.offers || [])) {
        const st2 = select([['draft', 'Черновик'], ['sent', 'Отправлен клиенту'], ['accepted', 'Принят'], ['rejected', 'Отклонён'], ['expired', 'Устарел']], o.status);
        st2.onchange = async () => { await api('offers.set_status', { offer_id: o.id, status: st2.value }, true); reload(); };
        const lp = input('ID лота (parser_id)'), lv = input('VIN'), lt = input('Название'), lc = input('Под ключ, $', 'number');
        offersBox.append(add(el('div', null, 'crm-sub'), add(el('div', null, 'crm-row'), el('strong', o.title || 'Подбор'), st2, el('span', o.sent_at ? 'отправлен ' + day(o.sent_at) : '', 'crm-note')),
          table(['Лот', 'VIN', 'Под ключ', 'Реакция'], (o.lots || []).map(x => {
            const r = select([['', '—'], ['liked', 'Понравился'], ['rejected', 'Не подходит'], ['bid', 'Ставим'], ['won', 'Выигран'], ['lost', 'Проигран']], x.client_reaction || '');
            r.onchange = async () => { if (r.value) { await api('offers.lot_reaction', { offer_lot_id: x.id, reaction: r.value }, true); reload(); } };
            return [x.title || x.parser_id, x.vin, money(x.calc?.landed_usd), r];
          })),
          details('Добавить лот', form(null, [field('ID лота', lp), field('VIN', lv), field('Название', lt), field('Под ключ', lc)], 'Добавить', async () => {
            await api('offers.add_lot', { offer_id: o.id, parser_id: lp.value, vin: lv.value || undefined, title: lt.value || undefined, calc: lc.value ? { landed_usd: Number(lc.value) } : undefined }, true); reload();
          }))));
      }
      const oTitle = input('Например: X5 2019–2020 до 30k');
      offersBox.append(details('Новый подбор', form(null, [field('Название', oTitle)], 'Создать', async () => {
        await api('offers.create', { customer_id: id, lead_id: lastLead?.id, requirement_id: (c.requirements || [])[0]?.id, title: oTitle.value || undefined }, true); reload();
      })));
      panel.append(offersBox);
      // leads
      if ((c.leads || []).length) panel.append(card('Заявки', table(['Когда', 'Источник', 'Машина', 'Статус', ''], c.leads.map(l => {
        const s = select(Object.entries(LEAD_STATUS).filter(([k]) => k !== 'test'), l.status);
        s.onchange = async () => {
          let reason; if (s.value === 'lost') { reason = global.prompt('Причина потери заявки'); if (!reason) { s.value = l.status; return; } }
          try { await api('leads.set_status', { lead_id: l.id, status: s.value, lost_reason: reason }, true); reload(); } catch (e) { alertBox(panel, e.message); s.value = l.status; }
        };
        return [dt(l.created_at), l.source_channel, vehicle(l.desired_vehicle), l.status === 'test' ? 'Тест' : s, l.comment || ''];
      }))));
    }

    function tabPay() {
      if (st.role !== 'owner') return; // the server hides amounts from managers anyway
      const payBox = card('Платежи и договоры (учёт, деньги CRM не двигает)');
      payBox.append(table(['Тип', 'Сумма', 'Срок', 'Статус', ''], (c.payments || []).map(p => [PAY_KINDS.find(k => k[0] === p.kind)?.[1] || p.kind, p.amount != null ? p.amount + ' ' + p.currency : '—', day(p.due_at),
        p.status === 'paid' ? 'оплачен ' + day(p.paid_at) : p.status === 'cancelled' ? 'отменён' : 'ожидается',
        p.status === 'planned' ? button('Отметить оплату', async () => { await api('payments.update', { payment_id: p.id, status: 'paid' }, true); reload(); }) : ''])));
      const pKind = select(PAY_KINDS, 'deposit'), pAmount = input('Сумма', 'number'), pCur = select([['USD', 'USD'], ['EUR', 'EUR'], ['UAH', 'UAH']], 'USD'), pFx = input('Курс к USD (для EUR/UAH)', 'number'), pDue = input('', 'date');
      const pDeal = select(deals.map(d => [d.id, d.deal_code]), deals[0]?.id);
      payBox.append(details('Запланировать платёж', form(null, [field('Сделка', pDeal), field('Тип', pKind), field('Сумма', pAmount), field('Валюта', pCur), field('Курс', pFx), field('Срок', pDue)], 'Сохранить', async () => {
        await api('payments.create', { customer_id: id, deal_id: pDeal.value || undefined, kind: pKind.value, amount: Number(pAmount.value), currency: pCur.value, fx_rate_usd: pFx.value ? Number(pFx.value) : undefined, due_at: pDue.value || undefined }, true); reload();
      })));
      payBox.append(table(['Договор', 'Статус', 'Подписан', 'Комиссия', ''], (c.contracts || []).map(k => [k.contract_no || '—', k.status, day(k.signed_at), money(k.fee_usd),
        k.status === 'draft' ? button('Подписан', async () => { await api('contracts.update', { contract_id: k.id, status: 'signed', signed_at: new Date().toISOString().slice(0, 10) }, true); reload(); }) : ''])));
      const kNo = input('Номер договора'), kFee = input('Комиссия, $', 'number'), kDeal = select(deals.map(d => [d.id, d.deal_code]), deals[0]?.id);
      payBox.append(details('Новый договор', form(null, [field('Сделка', kDeal), field('Номер', kNo), field('Комиссия', kFee)], 'Создать', async () => {
        await api('contracts.create', { customer_id: id, deal_id: kDeal.value || undefined, contract_no: kNo.value || undefined, fee_usd: kFee.value ? Number(kFee.value) : undefined }, true); reload();
      })));
      panel.append(payBox);
    }
    paintTab();
  }

  const dealTitle = d => { if (!d) return 'Машина'; const m = d.metadata || {}; return [m.year, m.make, m.model].filter(Boolean).join(' ') || d.deal_code || 'Машина'; };

  // One car = one deal: title with its own link, step bar, next action with due/overdue, source-backed path (facts only), forms.
  function dealBlock(d, c, reload, tasks = [], opts = {}) {
    const box = el('div', null, 'crm-card crm-deal');
    const stg = select(STAGES, d.stage); stg.onchange = async () => { try { await api('deals.update', { deal_id: d.id, stage: stg.value }, true); reload(); } catch (e) { stg.value = d.stage; alertBox(box, e.message); } };
    stg.setAttribute('aria-label', 'Этап');
    const m = d.metadata || {};
    const title = opts.page ? el('strong', dealTitle(d)) : (() => { const a = linkTo(dealTitle(d), 'deal/' + d.id); a.className = 'crm-link crm-deal-title'; return a; })();
    add(box, add(el('div', null, 'crm-row'), add(el('div', null, 'crm-grow'), title,
      el('div', [m.auction && String(m.auction).toUpperCase().replace('COPART', 'Copart'), m.lot_id && ('лот ' + m.lot_id), m.vin && ('VIN ' + m.vin), d.deal_code].filter(Boolean).join(' · '), 'crm-sub-t'),
      add(el('div', null, 'crm-row crm-deal-meta'),
        m.source ? el('span', (SOURCE[m.source] || m.source) + (m.confirmed === true || m.confirmed === 'true' ? ' · подтверждено' : ' · не проверено'), 'crm-tag' + (m.confirmed === true || m.confirmed === 'true' ? '' : ' crm-tag-warn')) : null,
        d.purchased_at ? el('span', 'куплена ' + day(d.purchased_at), 'crm-sub-t') : null,
        d.delivered_at ? el('span', 'прибыла по листу ' + day(d.delivered_at), 'crm-sub-t') : null,
        extLink('Лот на аукционе', m.lot_url), extLink('Трекер Люба-Авто', m.tracker_url))), stg),
      add(el('div', null, 'crm-stepwrap'), stepBar(d.stage), el('span', stepLabel(d.stage) + (m.stage_basis ? ' · ' + m.stage_basis : ''), 'crm-sub-t')));
    // next action for this car
    const now = Date.now();
    const next = tasks.filter(t => t.status !== 'done' && t.status !== 'cancelled').sort((x, y) => String(x.due_at || '9').localeCompare(String(y.due_at || '9')))[0];
    if (next) {
      const late = next.due_at && new Date(next.due_at).getTime() < now;
      box.append(add(el('div', null, 'crm-next' + (late ? ' crm-late' : '')), add(el('div', null, 'crm-grow'), el('strong', late ? 'Просрочено: ' : 'Следующий шаг: '),
        document.createTextNode(next.title + (next.due_at ? ' · до ' + dt(next.due_at) : ' · без срока'))), doneBtn(next, reload, box)));
    } else if (!['done', 'cancelled'].includes(d.stage)) box.append(el('p', 'Следующий шаг по машине не назначен.', 'crm-warn'));
    // path of the car: only facts from logistics events; no fact = "нет данных", never "в пути"
    const logs = d.logistics || [];
    // same rule as Штаб v115 (Dot 29.12): cancelled/failed/unknown statuses are never shown as a fact; the latest event by time wins
    const isPlan = x => String(x.status || '').toLowerCase() === 'planned';
    const isOff = x => ['cancelled', 'canceled', 'failed', 'unknown', 'rejected'].includes(String(x.status || '').toLowerCase());
    const isFact = x => !isPlan(x) && !isOff(x);
    const latest = list => list.slice().sort((a, b) => (new Date(a.event_at).getTime() || 0) - (new Date(b.event_at).getTime() || 0)).slice(-1)[0];
    const byType = {}; for (const x of logs) (byType[x.event_type] = byType[x.event_type] || []).push(x);
    const path = el('ol', null, 'crm-path'); path.setAttribute('aria-label', 'Путь машины');
    const where = ev => (ev.metadata?.location ? ' · ' + ev.metadata.location : '') + (ev.tracking_ref ? ' · ' + ev.tracking_ref : '');
    for (const [code, label] of LOG_EVENTS.filter(e => e[0] !== 'other')) {
      const list = byType[code] || [];
      const fact = latest(list.filter(isFact));
      const plan = fact ? null : latest(list.filter(isPlan));
      if (!fact && !plan && !['us_pickup', 'container_loaded', 'port_klaipeda', 'arrived_lviv', 'customs_cleared', 'handover'].includes(code)) continue; // optional steps appear once they have data
      path.append(add(el('li', null, fact ? 'fact' : plan ? 'plan' : ''), el('i'), el('span', label),
        el('small', fact ? ('факт ' + dt(fact.event_at) + where(fact)) : plan ? ('план ' + day(plan.event_at) + where(plan) + ' · ещё не подтверждено') : 'нет данных', 'crm-sub-t')));
    }
    const known = new Set(LOG_EVENTS.map(e => e[0]));
    for (const x of logs.filter(x => (x.event_type === 'other' || !known.has(x.event_type)) && !isOff(x))) path.append(add(el('li', null, isPlan(x) ? 'plan' : 'fact'), el('i'),
      el('span', x.event_type === 'other' ? (x.metadata?.location || 'Другое событие') : 'Событие не распознано: ' + x.event_type),
      el('small', (isPlan(x) ? 'план ' + day(x.event_at) + ' · ещё не подтверждено' : 'отмечено ' + dt(x.event_at)), 'crm-sub-t')));
    box.append(details('Путь машины: ' + (logs.length ? logs.length + ' ' + plural(logs.length, 'событие', 'события', 'событий') : 'событий пока нет'), path,
      el('p', 'Факт — подтверждённое событие. План — ожидаемая дата (ETA), она не считается фактом, пока её не подтвердят.', 'crm-note')));
    if (opts.page || logs.length) box.append(table(['Когда', 'Событие', 'Факт или план', 'Где', 'Трек'], logs.map(x => [dt(x.event_at), LOG_EVENTS.find(k => k[0] === x.event_type)?.[1] || ('не распознано: ' + x.event_type), isPlan(x) ? 'план' : isOff(x) ? 'не считается (' + x.status + ')' : 'факт', x.metadata?.location, x.tracking_ref])));
    if (st.role === 'owner') {
      const pp = input('Покупка, $', 'number', d.purchase_price ?? ''), cp = input('Клиенту, $', 'number', d.client_price ?? ''), sf = input('Комиссия, $', 'number', d.service_fee ?? '');
      box.append(details('Финансы машины · только Егор', form(null, [field('Покупка', pp), field('Клиенту', cp), field('Комиссия', sf)], 'Сохранить', async () => {
        await api('deals.update', { deal_id: d.id, purchase_price: pp.value ? Number(pp.value) : undefined, client_price: cp.value ? Number(cp.value) : undefined, service_fee: sf.value ? Number(sf.value) : undefined }, true); reload();
      })));
    }
    const ev = select(LOG_EVENTS, 'us_pickup'), kind = select([['done', 'Факт: уже произошло'], ['planned', 'План: ожидаемая дата (ETA)']], 'done'), loc = input('Место'), trk = input('Трек / контейнер'), when = input('', 'datetime-local');
    box.append(details('Добавить событие пути', form(null, [field('Событие', ev), field('Факт или план', kind), field('Место', loc), field('Трек', trk), field('Дата', when)], 'Добавить', async () => {
      if (kind.value === 'planned' && !when.value) throw new Error('Для плана нужна ожидаемая дата');
      await api('logistics.add', { deal_id: d.id, event_type: ev.value, status: kind.value, location: loc.value || undefined, tracking_ref: trk.value || undefined, event_at: when.value ? new Date(when.value).toISOString() : undefined }, true); reload();
    })));
    const tTitle = input('Что сделать по машине'), tKind = select(TASK_KINDS, 'delivery'), tDue = input('', 'datetime-local');
    box.append(details('Задача по этой машине', form(null, [field('Задача', tTitle), field('Тип', tKind), field('Срок', tDue)], 'Создать', async () => {
      await api('tasks.create', { title: tTitle.value, kind: tKind.value, customer_id: d.customer_id || c?.id, deal_id: d.id, due_at: tDue.value ? new Date(tDue.value).toISOString() : undefined }, true); reload();
    })));
    return box;
  }

  // Own page of one car (deal): reached from the board and lists, so a client with many cars is never ambiguous.
  async function vDeal(body, id) {
    if (!id) { location.hash = st.prefix + '/deals'; return; }
    const d = await api('deals.get', { deal_id: id });
    const tasks = d.customer_id ? (await api('tasks.list', withTest({ status: 'open', customer_id: d.customer_id, limit: 200 }))).filter(t => t.deal_id === d.id) : [];
    body.append(add(el('div', null, 'crm-crumbs'), linkTo('Машины в работе', 'deals'), el('span', ' › ' + dealTitle(d))),
      pageHead(dealTitle(d), [d.customer_name && ('клиент: ' + d.customer_name), stepLabel(d.stage)].filter(Boolean).join(' · '),
        d.customer_id ? (() => { const a = linkTo('Карточка клиента', 'customer/' + d.customer_id); a.className = 'crm-btn'; return a; })() : null),
      dealBlock(d, null, () => draw(), tasks, { page: true }));
  }

  async function vTasks(body) {
    const rows = await fetchAll('tasks.list', withTest({ status: 'open' }));
    const now = Date.now();
    body.append(pageHead('Задачи', rows.length ? 'Открытых: ' + rows.length + ', сначала ближайшие по сроку' : null));
    if (!rows.length) { body.append(el('p', 'Открытых задач нет.', 'crm-empty')); return; }
    const box = el('div', null, 'crm-card');
    for (const t of rows) box.append(add(el('div', null, 'crm-li'), add(el('div', null, 'crm-grow'), el('div', t.title),
      add(el('div', null, 'crm-sub-t'), t.customer_id ? linkTo(t.customer_name || 'Клиент', 'customer/' + t.customer_id) : null, el('span', t.due_at ? ' · ' + dt(t.due_at) : ' · без срока', t.due_at && new Date(t.due_at).getTime() < now ? 'crm-error' : ''))),
      doneBtn(t, draw, box)));
    body.append(box);
  }

  async function vDeals(body) {
    const saved = store.get('crm.deals.view'); let view = saved === 'list' || saved === 'board' ? saved : (narrow() ? 'list' : 'board'); // phone: list by default
    const filter = select([['', 'Все этапы'], ...STAGES], '');
    const seg = el('div', null, 'crm-seg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Вид');
    const holder = el('div');
    body.append(pageHead('Машины в работе', 'Каждая машина = сделка. Этапы слева направо.', seg), holder);
    let rows = [];
    const paint = () => {
      seg.replaceChildren(...[['board', 'Этапы'], ['list', 'Список']].map(([v, l]) => { const b = button(l, () => { view = v; store.set('crm.deals.view', v); paint(); }); b.setAttribute('aria-pressed', String(view === v)); return b; }));
      if (view === 'board') {
        const active = rows.filter(d => !['done', 'cancelled'].includes(d.stage));
        if (!active.length) { holder.replaceChildren(el('p', 'Машин в работе нет.', 'crm-empty')); return; }
        holder.replaceChildren(add(el('div', null, 'crm-scroll'), add(el('div', null, 'crm-board'), ...BOARD.map(([title, codes]) => {
          const list = codes ? active.filter(d => codes.includes(d.stage)) : active.filter(d => !BOARD.some(b2 => b2[1] && b2[1].includes(d.stage)));
          if (!codes && !list.length) return null;
          return add(el('section', null, 'crm-col'), add(el('h2'), el('span', title), el('small', list.length)), ...list.map(d => {
            const a = el('a', null, 'crm-dcard'); a.href = st.prefix + '/deal/' + d.id;
            const m = d.metadata || {};
            return add(a, el('strong', dealTitle(d)), el('span', d.customer_name || 'Клиент'), el('small', stepLabel(d.stage)), el('small', 'обновлено ' + ago(d.updated_at), 'crm-sub-t'));
          }));
        }))));
      } else {
        const shown = rows.filter(d => !filter.value || d.stage === filter.value);
        holder.replaceChildren(add(el('div', null, 'crm-row'), filter), table(['Машина', 'Клиент', 'Этап', 'Обновлена'], shown.map(d => [linkTo(dealTitle(d) + (d.metadata?.vin ? ' · ' + d.metadata.vin : ''), 'deal/' + d.id),
          d.customer_id ? linkTo(d.customer_name || 'Клиент', 'customer/' + d.customer_id) : '—', stepLabel(d.stage), day(d.updated_at)])));
      }
    };
    filter.onchange = paint;
    rows = await fetchAll('deals.list', withTest({}));
    paint();
  }

  async function vMerges(body) {
    if (st.role !== 'owner') { body.append(el('p', 'Раздел только для Егора.', 'crm-note')); return; }
    const rows = await api('merges.list', {});
    const decide = (m, decision, keep) => async () => {
      if (decision === 'merged' && !global.confirm('Объединить карточки? Это изменит заявки, задачи и сделки второй карточки.')) return;
      await api('merges.decide', { candidate_id: m.id, decision, keep }, true); draw();
    };
    body.append(pageHead('Спорные карточки', 'Похожие и одинаковые клиенты. CRM сама не объединяет.'), card('Пары на решение', el('p', 'CRM сама не объединяет клиентов. Решение по каждой паре принимаете вы.', 'crm-note'),
      table(['Карточка A', 'Карточка B', 'Причина', ''], rows.map(m => [linkTo(m.a_name || 'A', 'customer/' + m.customer_a), linkTo(m.b_name || 'B', 'customer/' + m.customer_b),
        MERGE_REASON[m.reason] || m.reason,
        add(el('div', null, 'crm-row'), button('Оставить A', decide(m, 'merged', 'a')), button('Оставить B', decide(m, 'merged', 'b')), button('Разные люди', decide(m, 'rejected')))]))));
  }

  async function vRegistry(body) {
    if (!st.legacy || !global.renderPurchaseRegistry || !st.h) { body.append(el('p', 'Реестр недоступен.', 'crm-note')); return; }
    const a = el('a', 'Новый клиент — демонстрация полной цепочки покупки', 'crm-link'); a.href = '/assets/crm-workflow-demo.html';
    body.append(add(el('p', null, 'crm-note'), a));
    global.renderPurchaseRegistry(body, st.h);
  }

  function alertBox(parent, text) { const p = el('p', text, 'crm-error'); parent.prepend(p); setTimeout(() => p.remove(), 6000); }

  global.renderCRM = function (main, opts = {}) {
    st.embedded = Boolean(opts.embedded);
    st.who = null; st.role = null; st.crmReady = false; st.legacy = false; st.summary = null;
    st.prefix = st.embedded ? '#crm' : '#';
    st.h = opts.helpers || null;
    st.root = add(el('div', null, 'crm-app'));
    main.append(st.root);
    draw();
  };
  global.crmStandalone = function () {
    const main = document.getElementById('crm-main');
    global.renderCRM(main, { embedded: false });
    global.addEventListener('hashchange', draw);
  };
  // exported for tests
  global.__crm = { APP_VERSION, STAGES, LEAD_STATUS, vehicle, money, plural, custStatus, STEP_OF, stepLabel, carsOf, safeUrl };
})(typeof window !== 'undefined' ? window : globalThis);
