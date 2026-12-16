import { send, edit, show, ack } from './telegram.js';
import * as D from './data.js';
import { UNITS, SESSION_TTL, cfg } from './config.js';
import { toSerial, today } from './sheets.js';

/* ---------------------------------------------- сессия (хотирада) */
const S = new Map();
const get = (c) => {
  const s = S.get(c);
  if (!s) return null;
  if (Date.now() - s.t > SESSION_TTL) { S.delete(c); return null; }
  s.t = Date.now();
  return s;
};
const set = (c, s) => S.set(c, { ...s, t: Date.now() });
const clear = (c) => S.delete(c);

/* ---------------------------------------------- форматлаш */
export function money(x) {
  const n = Math.round((Number(x) || 0) * 100) / 100;
  const p = n.toFixed(2).split('.');
  return p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ',' + p[1];
}
export function parseNum(t) {
  const s = String(t).replace(/\s/g, '').replace(/,/g, '.').replace(/[^0-9.]/g, '');
  if (!s) return null;
  const n = parseFloat(s);
  return isNaN(n) ? null : n;
}
export function parseDate(t) {
  const p = String(t).trim().split(/[.\-/]/);
  if (p.length !== 3) return null;
  let y = Number(p[2]);
  if (y < 100) y += 2000;
  const d = new Date(y, Number(p[1]) - 1, Number(p[0]));
  return isNaN(d.getTime()) ? null : d;
}
export const fmtDate = (d) =>
  `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;

const CANCEL = [{ text: '❌ Бекор', callback_data: 'cancel' }];
const SKIP = [{ text: '⏭ Ўтказиш', callback_data: 'sk' }];

function head(s) {
  const d = s.data;
  let t = '🧾 <b>Янги наряд</b>';
  if (d.obj) t += `\n🏠 Объект: <b>${d.obj}</b>`;
  if (d.typeFull) t += `\n🔧 ${d.typeFull}`;
  if (d.master) t += `\n👷 ${d.master}`;
  if (d.vol) t += `\n📏 ${d.vol} ${d.unit || ''}`;
  return t;
}

/* ---------------------------------------------- асосий меню */
export function mainMenu(chat, user, mid) {
  const kb = [];
  if (cfg.publicUrl) {
    kb.push([{ text: '📝 Форма орқали (тез)', web_app: { url: cfg.publicUrl.replace(/\/+$/, '') + '/app' } }]);
  }
  kb.push(
    [{ text: '🧾 Янги наряд', callback_data: 'm:new' }],
    [{ text: '✅ Иш қабул қилиш', callback_data: 'm:acc' }],
    [{ text: '📋 Очиқ нарядлар', callback_data: 'm:list' }]
  );
  return show(chat, mid, `🏗 <b>${user.name || 'Прораб'}</b>, нима қиламиз?`, kb);
}

/* ---------------------------------------------- экранлар */
async function askObject(chat, mid) {
  const o = await D.objects();
  const kb = [];
  for (let i = 0; i < o.length; i += 2) {
    const row = [{ text: o[i].code, callback_data: 'o:' + o[i].code }];
    if (o[i + 1]) row.push({ text: o[i + 1].code, callback_data: 'o:' + o[i + 1].code });
    kb.push(row);
  }
  kb.push(CANCEL);
  const legend = o.map((x) => `<b>${x.code}</b> — ${x.name}`).join('\n');
  return show(chat, mid, `🧾 <b>Янги наряд</b>\n\n🏠 Қайси объект?\n\n${legend}`, kb);
}

async function askGroup(chat, mid, page) {
  const { groups } = await D.works();
  const per = 8;
  const pages = Math.max(1, Math.ceil(groups.length / per));
  page = Math.max(0, Math.min(page, pages - 1));
  const kb = [];
  for (let i = page * per; i < Math.min((page + 1) * per, groups.length); i++) {
    const nm = groups[i].name.length > 48 ? groups[i].name.slice(0, 45) + '…' : groups[i].name;
    kb.push([{ text: nm, callback_data: 'g:' + groups[i].g }]);
  }
  const nav = [];
  if (page > 0) nav.push({ text: '⬅️', callback_data: 'gp:' + (page - 1) });
  nav.push({ text: `${page + 1}/${pages}`, callback_data: 'gp:' + page });
  if (page < pages - 1) nav.push({ text: '➡️', callback_data: 'gp:' + (page + 1) });
  kb.push(nav, CANCEL);
  return show(chat, mid, '🧾 <b>Янги наряд</b>\n\n🗂 Иш гуруҳини танланг:', kb);
}

async function askType(chat, mid, grp, page) {
  const { types } = await D.works();
  const list = types.filter((t) => t.g === grp);
  const per = 8;
  const pages = Math.max(1, Math.ceil(list.length / per));
  page = Math.max(0, Math.min(page, pages - 1));
  const kb = [];
  for (let i = page * per; i < Math.min((page + 1) * per, list.length); i++) {
    const nm = list[i].name.length > 48 ? list[i].name.slice(0, 45) + '…' : list[i].name;
    kb.push([{ text: nm, callback_data: 't:' + list[i].code }]);
  }
  const nav = [];
  if (page > 0) nav.push({ text: '⬅️', callback_data: `tp:${grp}:${page - 1}` });
  nav.push({ text: `${page + 1}/${pages}`, callback_data: `tp:${grp}:${page}` });
  if (page < pages - 1) nav.push({ text: '➡️', callback_data: `tp:${grp}:${page + 1}` });
  kb.push(nav, [{ text: '🔙 Гуруҳлар', callback_data: 'gp:0' }, CANCEL[0]]);
  return show(chat, mid, '🧾 <b>Янги наряд</b>\n\n🔧 Иш турини танланг:', kb);
}

async function askMaster(chat, mid) {
  const rm = await D.recentMasters(6);
  const kb = rm.map((m, i) => [{ text: '👷 ' + m.name, callback_data: 'ms:' + i }]);
  kb.push(CANCEL);
  return show(chat, mid,
    `🧾 <b>Янги наряд</b>\n\n👷 <b>Уста исми</b>ни ёзинг${rm.length ? ' ёки рўйхатдан танланг:' : ':'}`, kb);
}

function askUnit(chat, mid, s) {
  const kb = [];
  for (let i = 0; i < UNITS.length; i += 3) {
    kb.push(UNITS.slice(i, i + 3).map((u, j) => ({ text: u, callback_data: 'u:' + (i + j) })));
  }
  kb.push(CANCEL);
  return show(chat, mid, head(s) + '\n\n📐 <b>Ўлчов бирлиги</b>?', kb);
}

const askPriceType = (chat, mid, s) =>
  show(chat, mid, head(s) + '\n\n💰 Нарх қандай келишилган?', [
    [{ text: 'Жами сумма', callback_data: 'pt:j' }],
    [{ text: `1 ${s.data.unit || 'бирлик'} нархи`, callback_data: 'pt:b' }],
    CANCEL
  ]);

const askCur = (chat, mid, s) =>
  show(chat, mid, head(s) + '\n\n💱 Валюта?', [
    [{ text: 'USD', callback_data: 'cu:USD' }, { text: 'UZS', callback_data: 'cu:UZS' }],
    CANCEL
  ]);

const askDue = (chat, mid, s) =>
  show(chat, mid,
    head(s) + '\n\n📅 <b>Муддат</b> (тугатиш санаси)?\nСанани кун.ой.йил кўринишида ёзинг ёки танланг:', [
    [{ text: '+7 кун', callback_data: 'dl:7' }, { text: '+14 кун', callback_data: 'dl:14' },
     { text: '+30 кун', callback_data: 'dl:30' }],
    CANCEL
  ]);

const askNote = (chat, mid, s) =>
  show(chat, mid, head(s) + '\n\n📝 Изоҳ ёзинг ёки «Ўтказиш».', [SKIP, CANCEL]);

function confirmNaryad(chat, mid, s) {
  const d = s.data;
  const total = d.ptype === 'Бирлик нархи' ? d.price * d.vol : d.price;
  const t =
    '🧾 <b>НАРЯД — текширинг</b>\n\n' +
    `🏠 Объект: <b>${d.obj}</b>\n` +
    `🗂 ${d.grpName || ''}\n` +
    `🔧 ${d.typeFull}\n` +
    `👷 Уста: <b>${d.master}</b>${d.phone ? ` (${d.phone})` : ''}\n` +
    `📏 Ҳажм: <b>${d.vol} ${d.unit}</b>\n` +
    `💰 ${d.ptype}: <b>${money(d.price)} ${d.cur}</b>\n` +
    `🧮 Жами: <b>${money(total)} ${d.cur}</b>\n` +
    `📅 Муддат: <b>${d.due ? fmtDate(d.due) : '—'}</b>` +
    (d.note ? `\n📝 ${d.note}` : '');
  s.step = 'n_confirm';
  set(chat, s);
  return show(chat, mid, t, [[{ text: '✅ Сақлаш', callback_data: 'ok' }], CANCEL]);
}

/* ---------------------------------------------- қабул экранлари */
async function askNaryadList(chat, mid) {
  const list = await D.openNaryads(10);
  if (!list.length) return show(chat, mid, 'Очиқ наряд йўқ. Аввал наряд ёзинг.');
  const kb = list.map((n) => {
    let l = `${n.id} · ${n.master} · ${n.remain} ${n.unit}`;
    if (l.length > 60) l = l.slice(0, 57) + '…';
    return [{ text: l, callback_data: 'n:' + n.id }];
  });
  kb.push(CANCEL);
  return show(chat, mid, '✅ <b>Иш қабул қилиш</b>\n\nҚайси наряд бўйича?', kb);
}

function askQSum(chat, mid, s) {
  const d = s.data;
  const auto = Math.round(d.qvol * d.unitPrice * 100) / 100;
  d.auto = auto;
  set(chat, s);
  return show(chat, mid,
    `✅ <b>${d.nid}</b>\n📏 Қабул: <b>${d.qvol} ${d.unit}</b>\n\n` +
    `Сумма: наряд нархи бўйича <b>${money(auto)} ${d.cur}</b>.\n` +
    'Шуни олайми ёки бошқа сумма ёзасизми?',
    [[{ text: `✔️ ${money(auto)} ${d.cur}`, callback_data: 'autosum' }], CANCEL]);
}

const askQDue = (chat, mid) =>
  show(chat, mid, '📅 Устага қачон тўланади? Санани ёзинг ёки «Ўтказиш».', [SKIP, CANCEL]);

const askQNote = (chat, mid) =>
  show(chat, mid, '📝 Изоҳ ёзинг, расм юборинг ёки «Ўтказиш».', [SKIP, CANCEL]);

async function finishQabul(chat, mid, s, user) {
  const d = s.data;
  const r = await D.saveQabul(d, user, chat);
  clear(chat);
  let t =
    `✅ <b>Қабул сақланди: ${r.qid}</b>\n\n` +
    `📋 Наряд: ${d.nid}\n👷 ${d.master}\n` +
    `📏 ${d.qvol} ${d.unit}\n💰 <b>${money(d.qsum)} ${d.cur}</b>` +
    (d.cur !== 'USD' ? ` (${money(r.usd)} $)` : '') +
    (r.kid ? `\n🧾 Кредиторлик: <b>${r.kid}</b>` : '') +
    (d.qdue ? `\n📅 Тўлов муддати: ${fmtDate(d.qdue)}` : '');
  await show(chat, mid, t);
  D.naryadWarning(d.nrow)
    .then((w) => { if (w) send(chat, `⚠️ <b>Диққат:</b> ${w}`); })
    .catch(() => {});
  return mainMenu(chat, user);
}

/* ================================================================
   МАТНЛИ ХАБАРЛАР
   ================================================================ */
export async function onMessage(m, user) {
  const chat = m.chat.id;
  const text = String(m.text || '').trim();

  if (text === '/start' || text === '/menu') { clear(chat); return mainMenu(chat, user); }
  if (text === '/bekor' || text === '/cancel') {
    clear(chat);
    await send(chat, '❌ Бекор қилинди.');
    return mainMenu(chat, user);
  }

  const s = get(chat);
  if (!s) return mainMenu(chat, user);

  if (m.photo && s.step === 'q_note') {
    s.data.photo = m.photo[m.photo.length - 1].file_id;
    set(chat, s);
    return finishQabul(chat, null, s, user);
  }

  const d = s.data;
  switch (s.step) {
    case 'n_master':
      d.master = text; s.step = 'n_phone'; set(chat, s);
      return send(chat, head(s) + '\n\n📞 <b>Тел. рақам</b>ни ёзинг ёки «Ўтказиш».',
        [[{ text: '⏭ Ўтказиш', callback_data: 'sk2' }], CANCEL]);
    case 'n_phone':
      d.phone = text; s.step = 'n_vol'; set(chat, s);
      return send(chat, head(s) + '\n\n📏 <b>Иш ҳажми</b> қанча? (фақат рақам)');
    case 'n_vol': {
      const v = parseNum(text);
      if (!v || v <= 0) return send(chat, '⚠️ Рақам киритинг. Масалан: 120 ёки 85.5');
      d.vol = v; s.step = 'n_unit'; set(chat, s);
      return askUnit(chat, null, s);
    }
    case 'n_price': {
      const p = parseNum(text);
      if (!p || p <= 0) return send(chat, '⚠️ Рақам киритинг.');
      d.price = p; s.step = 'n_cur'; set(chat, s);
      return askCur(chat, null, s);
    }
    case 'n_due': {
      const dd = parseDate(text);
      if (!dd) return send(chat, '⚠️ Санани кун.ой.йил кўринишида ёзинг. Масалан: 31.12.2026');
      d.due = dd; s.step = 'n_note'; set(chat, s);
      return askNote(chat, null, s);
    }
    case 'n_note':
      d.note = text; set(chat, s);
      return confirmNaryad(chat, null, s);
    case 'q_vol': {
      const v = parseNum(text);
      if (!v || v <= 0) return send(chat, '⚠️ Рақам киритинг.');
      d.qvol = v; s.step = 'q_sum'; set(chat, s);
      return askQSum(chat, null, s);
    }
    case 'q_sum': {
      const v = parseNum(text);
      if (!v || v <= 0) return send(chat, '⚠️ Рақам киритинг.');
      d.qsum = v; s.step = 'q_due'; set(chat, s);
      return askQDue(chat, null);
    }
    case 'q_due': {
      const dd = parseDate(text);
      if (!dd) return send(chat, '⚠️ Санани кун.ой.йил кўринишида ёзинг.');
      d.qdue = dd; s.step = 'q_note'; set(chat, s);
      return askQNote(chat, null);
    }
    case 'q_note':
      d.qnote = text; set(chat, s);
      return finishQabul(chat, null, s, user);
  }
  return send(chat, 'Тушунмадим. /start ёзинг.');
}

/* ================================================================
   ТУГМАЛАР
   ================================================================ */
export async function onCallback(cq, user) {
  const chat = cq.message.chat.id;
  const mid = cq.message.message_id;
  const data = String(cq.data || '');

  if (data === 'm:new') { set(chat, { step: 'n_obj', data: {} }); return askObject(chat, mid); }
  if (data === 'm:acc') { set(chat, { step: 'q_pick', data: {} }); return askNaryadList(chat, mid); }
  if (data === 'm:list') return showOpen(chat, mid);
  if (data === 'm:back') { clear(chat); return mainMenu(chat, user, mid); }
  if (data === 'cancel') { clear(chat); return edit(chat, mid, '❌ Бекор қилинди.'); }

  const s = get(chat);
  if (!s) return edit(chat, mid, 'Сессия тугади. /start ёзинг.');
  const d = s.data;

  if (data === 'sk2' && s.step === 'n_phone') {
    d.phone = ''; s.step = 'n_vol'; set(chat, s);
    return edit(chat, mid, head(s) + '\n\n📏 <b>Иш ҳажми</b> қанча? (фақат рақам)');
  }

  const p = data.split(':');
  switch (p[0]) {
    case 'o':
      d.obj = p[1]; s.step = 'n_grp'; set(chat, s);
      return askGroup(chat, mid, 0);
    case 'gp':
      return askGroup(chat, mid, Number(p[1]));
    case 'g':
      d.grp = p[1]; set(chat, s);
      return askType(chat, mid, p[1], 0);
    case 'tp':
      return askType(chat, mid, p[1], Number(p[2]));
    case 't': {
      const w = await D.findType(p[1]);
      d.typeCode = p[1];
      d.typeFull = w ? w.full : p[1];
      d.grpName = w ? await D.groupName(w.g) : '';
      s.step = 'n_master'; set(chat, s);
      return askMaster(chat, mid);
    }
    case 'ms': {
      const rm = await D.recentMasters(6);
      const m = rm[Number(p[1])];
      if (m) { d.master = m.name; d.phone = m.phone; }
      s.step = 'n_vol'; set(chat, s);
      return edit(chat, mid, head(s) + '\n\n📏 <b>Иш ҳажми</b> қанча? (фақат рақам)');
    }
    case 'u':
      d.unit = UNITS[Number(p[1])]; s.step = 'n_ptype'; set(chat, s);
      return askPriceType(chat, mid, s);
    case 'pt':
      d.ptype = p[1] === 'b' ? 'Бирлик нархи' : 'Жами сумма';
      s.step = 'n_price'; set(chat, s);
      return edit(chat, mid, head(s) + `\n\n💰 <b>${d.ptype}</b> қанча? (фақат рақам)`);
    case 'cu':
      d.cur = p[1]; s.step = 'n_due'; set(chat, s);
      return askDue(chat, mid, s);
    case 'dl': {
      const dd = today();
      dd.setDate(dd.getDate() + Number(p[1]));
      d.due = dd; s.step = 'n_note'; set(chat, s);
      return askNote(chat, mid, s);
    }
    case 'sk':
      if (s.step === 'n_note') { d.note = ''; set(chat, s); return confirmNaryad(chat, mid, s); }
      if (s.step === 'q_due') { d.qdue = null; s.step = 'q_note'; set(chat, s); return askQNote(chat, mid); }
      if (s.step === 'q_note') { d.qnote = ''; set(chat, s); return finishQabul(chat, mid, s, user); }
      return;
    case 'ok':
      if (s.step === 'n_confirm') return saveNaryadStep(chat, mid, s, user);
      return;
    case 'n': {
      const list = await D.openNaryads();
      const n = list.find((x) => x.id === p[1]);
      if (!n) return edit(chat, mid, 'Наряд топилмади.');
      s.data = {
        nid: n.id, nrow: n.row, master: n.master, type: n.type, obj: n.obj, unit: n.unit,
        cur: n.cur, remain: n.remain, unitPrice: n.unitPrice, total: n.total, vol: n.vol
      };
      s.step = 'q_vol'; set(chat, s);
      return edit(chat, mid,
        `✅ <b>${n.id}</b>\n👷 ${n.master}\n🔧 ${n.type}\n` +
        `📏 Наряд: ${n.vol} ${n.unit}, қолган: <b>${n.remain} ${n.unit}</b>\n\n` +
        'Қанча ҳажм қабул қилинди?',
        [[{ text: `✔️ Тўлиқ (${n.remain} ${n.unit})`, callback_data: 'full' }], CANCEL]);
    }
    case 'full':
      d.qvol = d.remain; s.step = 'q_sum'; set(chat, s);
      return askQSum(chat, mid, s);
    case 'autosum':
      d.qsum = d.auto; s.step = 'q_due'; set(chat, s);
      return askQDue(chat, mid);
  }
}

async function saveNaryadStep(chat, mid, s, user) {
  const d = s.data;
  const r = await D.saveNaryad(d, user, chat);
  clear(chat);
  const total = d.ptype === 'Бирлик нархи' ? d.price * d.vol : d.price;
  await edit(chat, mid,
    `✅ <b>Наряд сақланди: ${r.id}</b>\n\n` +
    `👷 ${d.master}\n🔧 ${d.typeFull}\n` +
    `📏 ${d.vol} ${d.unit} × ${money(total / (d.vol || 1))} = <b>${money(total)} ${d.cur}</b>\n` +
    `📅 ${d.due ? fmtDate(d.due) : '—'}`);
  return mainMenu(chat, user);
}

async function showOpen(chat, mid) {
  const list = await D.openNaryads(12);
  if (!list.length) return edit(chat, mid, '📋 Очиқ наряд йўқ.', [[{ text: '🔙 Меню', callback_data: 'm:back' }]]);
  let t = '📋 <b>Очиқ нарядлар</b>\n';
  for (const n of list) {
    t += `\n<b>${n.id}</b> · ${n.obj}\n👷 ${n.master}\n🔧 ${n.type.length > 50 ? n.type.slice(0, 47) + '…' : n.type}\n` +
      `📏 қолган ${n.remain} ${n.unit} / ${n.vol}\n`;
  }
  return edit(chat, mid, t, [[{ text: '🔙 Меню', callback_data: 'm:back' }]]);
}

export { ack, get as getSession, clear as clearSession };
