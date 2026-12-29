// CRM Cars24 — public login loader. The CRM itself is not on this page: after the Telegram code it is loaded from the private server.
(function () {
  'use strict';
  const API = 'https://pmjachoteyeviwwzotks.supabase.co/functions/v1/cars24-crm-app';
  const KEY = 'c24crm.session';
  const get = () => { try { const t = localStorage.getItem(KEY); return t && /^[0-9a-f]{64}$/.test(t) ? t : null; } catch { return null; } };
  const set = t => { try { localStorage.setItem(KEY, t); } catch { /* private mode */ } };
  const del = () => { try { localStorage.removeItem(KEY); } catch { /* private mode */ } };
  const box = document.getElementById('crm-login');
  const el = (tag, text, cls) => { const n = document.createElement(tag); if (text != null) n.textContent = text; if (cls) n.className = cls; return n; };
  window.crmReload = () => location.reload();
  const ERR = { too_soon: 'Код уже отправлен. Новый можно запросить через минуту.', too_many: 'Слишком много запросов кода. Попробуйте через час.',
    send_failed: 'Telegram не принял сообщение. Откройте @cars24club_bot, нажмите «Старт» и запросите код снова.', no_code: 'Код устарел или не запрошен. Запросите новый.',
    locked: 'Слишком много неверных попыток. Запросите новый код.', bad_code: 'Код не подходит.', not_configured: 'Вход ещё не настроен на сервере.' };
  async function post(path, body, auth) {
    const h = { 'content-type': 'application/json', 'x-crm-action': '1' };
    if (auth) h.authorization = 'Bearer ' + auth;
    return fetch(API + path, { method: 'POST', credentials: 'omit', headers: h, body: JSON.stringify(body || {}) });
  }
  function card(...kids) { const c = el('section', null, 'lg-card'); const b = el('div', null, 'lg-brand'); b.append(el('i'), el('span', 'CRM Cars24')); c.append(b, ...kids.filter(Boolean)); box.replaceChildren(c); return c; }
  function showMsg(text, err) { card(el('p', text, err ? 'lg-err' : 'lg-note')); }
  function showLogin(note) {
    const msg = el('p', null, 'lg-note');
    const code = el('input'); code.type = 'text'; code.placeholder = '6 цифр из Telegram'; code.setAttribute('inputmode', 'numeric'); code.setAttribute('autocomplete', 'one-time-code'); code.maxLength = 6;
    const send = el('button', 'Получить код в Telegram'); send.type = 'button';
    send.onclick = async () => {
      send.disabled = true; msg.className = 'lg-note'; msg.textContent = 'Отправляю код…';
      try {
        const r = await post('/login/start'); const o = await r.json().catch(() => ({}));
        if (o.ok) { msg.textContent = 'Код отправлен в Telegram. Введите его ниже.'; send.textContent = 'Отправить код ещё раз'; code.focus(); }
        else { msg.className = 'lg-err'; msg.textContent = ERR[o.error && o.error.code] || 'Не удалось отправить код.'; }
      } catch { msg.className = 'lg-err'; msg.textContent = 'Нет связи с сервером CRM. Проверьте интернет.'; }
      setTimeout(() => { send.disabled = false; }, 3000);
    };
    const form = el('form'); const lab = el('label'); lab.append(el('span', 'Код'), code);
    const go = el('button', 'Войти'); go.type = 'submit'; form.append(lab, go); form.style.cssText = 'display:flex;flex-direction:column;gap:10px';
    form.onsubmit = async ev => {
      ev.preventDefault(); go.disabled = true; msg.className = 'lg-note'; msg.textContent = '';
      try {
        const r = await post('/login/verify', { code: String(code.value || '').replace(/\D/g, '') }); const o = await r.json().catch(() => ({}));
        if (o.ok && /^[0-9a-f]{64}$/.test(o.token || '')) { set(o.token); location.hash = '#/'; return loadApp(); }
        msg.className = 'lg-err';
        msg.textContent = (ERR[o.error && o.error.code] || 'Не удалось войти.') + (o.error && o.error.code === 'bad_code' && o.left != null ? ' Осталось попыток: ' + Math.max(0, o.left) + '.' : '');
      } catch { msg.className = 'lg-err'; msg.textContent = 'Нет связи с сервером CRM. Проверьте интернет.'; }
      go.disabled = false;
    };
    card(el('h1', 'Вход'), el('p', 'Код для входа придёт вам в Telegram от бота @cars24club_bot. Он действует 10 минут.', 'lg-note'),
      note ? el('p', note, 'lg-err') : null, send, form, msg,
      el('p', 'Доступ только у Егора. Вход на этом устройстве держится 30 дней, потом код нужно запросить снова.', 'lg-note'));
  }
  async function loadApp() {
    const t = get(); if (!t) return showLogin();
    showMsg('Загрузка CRM…');
    let js, css;
    try {
      const [a, b] = await Promise.all([post('/app/js', {}, t), post('/app/css', {}, t)]);
      if (a.status === 401 || b.status === 401) { del(); return showLogin('Сессия закончилась, войдите снова.'); }
      if (!a.ok || !b.ok) throw new Error('load');
      [js, css] = await Promise.all([a.text(), b.text()]);
    } catch { return showMsg('Не удалось загрузить CRM. Проверьте интернет и обновите страницу.', true); }
    const l = el('link'); l.rel = 'stylesheet'; l.href = URL.createObjectURL(new Blob([css], { type: 'text/css' })); document.head.append(l);
    const s = el('script'); s.src = URL.createObjectURL(new Blob([js], { type: 'application/javascript' }));
    s.onload = () => { box.replaceChildren(); if (typeof window.crmStandalone === 'function') window.crmStandalone(); else showMsg('CRM не запустилась. Обновите страницу.', true); };
    s.onerror = () => showMsg('CRM не запустилась. Обновите страницу.', true);
    document.body.append(s);
  }
  loadApp();
})();
