import crypto from 'node:crypto';
import fs from 'node:fs';
import { cfg, UNITS } from './config.js';
import * as D from './data.js';

/* ---------------------------------------------- initData текшируви
   Telegram Mini App ҳар сўровда имзоланган initData юборади.
   Имзо: secret = HMAC_SHA256("WebAppData" калити билан bot_token)
         hash   = HMAC_SHA256(secret калити билан data_check_string)          */
const MAX_AGE = 24 * 60 * 60;                      // 24 соат

export function verifyInitData(initData, token = cfg.token) {
  if (!initData || !token) return null;
  let p;
  try { p = new URLSearchParams(initData); } catch { return null; }

  const hash = p.get('hash');
  if (!hash) return null;
  p.delete('hash');

  const dcs = [...p.entries()]
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join('\n');

  const secret = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
  const calc = crypto.createHmac('sha256', secret).update(dcs).digest('hex');

  const a = Buffer.from(calc, 'hex');
  const b = Buffer.from(hash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  const authDate = Number(p.get('auth_date') || 0);
  if (!authDate || Date.now() / 1000 - authDate > MAX_AGE) return null;

  try {
    return JSON.parse(p.get('user') || 'null');
  } catch {
    return null;
  }
}

/* ---------------------------------------------- саҳифа */
let PAGE = null;
function page() {
  if (PAGE === null) {
    PAGE = fs.readFileSync(new URL('./app.html', import.meta.url), 'utf8');
  }
  return PAGE;
}

/* ---------------------------------------------- ёрдамчилар */
const num = (x) => {
  const n = Number(String(x ?? '').replace(/\s/g, '').replace(',', '.'));
  return isFinite(n) ? n : NaN;
};

function parseISO(s) {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s).trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return isNaN(d.getTime()) ? null : d;
}

class Bad extends Error {}
const need = (v, msg) => { if (!v) throw new Bad(msg); return v; };

/* ---------------------------------------------- API */
async function apiInit(user) {
  const [w, objs, masters, naryads] = await Promise.all([
    D.works(), D.objects(), D.recentMasters(10), D.openNaryads()
  ]);
  return {
    user: { name: user.name, role: user.role },
    objects: objs,
    groups: w.groups,
    types: w.types,
    units: UNITS,
    masters,
    naryads
  };
}

async function apiNaryad(b, user, chatId) {
  const type = need(await D.findType(String(b.typeCode || '')), 'Иш тури танланмаган');
  const obj = need(String(b.obj || '').trim(), 'Объект танланмаган');
  const master = need(String(b.master || '').trim(), 'Уста исми киритилмаган');

  const vol = num(b.vol);
  if (!(vol > 0)) throw new Bad('Иш ҳажми нотўғри');
  const price = num(b.price);
  if (!(price > 0)) throw new Bad('Нарх нотўғри');

  const unit = UNITS.includes(b.unit) ? b.unit : UNITS[0];
  const ptype = b.ptype === 'Жами сумма' ? 'Жами сумма' : 'Бирлик нархи';
  const cur = b.cur === 'UZS' ? 'UZS' : 'USD';

  const r = await D.saveNaryad({
    obj,
    house: String(b.house || '').trim(),
    grpName: await D.groupName(type.g),
    typeFull: type.full,
    master,
    phone: String(b.phone || '').trim(),
    vol, unit, ptype, price, cur,
    due: parseISO(b.due),
    note: String(b.note || '').trim()
  }, user, chatId);

  D.invalidate();
  let warning = '';
  try { warning = await D.naryadWarning(r.row); } catch { /* формула ҳали ҳисобланмаган */ }
  return { id: r.id, warning };
}

async function apiQabul(b, user, chatId) {
  const nid = need(String(b.nid || '').trim(), 'Наряд танланмаган');
  const list = await D.openNaryads();
  const n = need(list.find((x) => x.id === nid), 'Наряд топилмади ёки у ёпилган');

  const qvol = num(b.qvol);
  if (!(qvol > 0)) throw new Bad('Қабул ҳажми нотўғри');
  const qsum = num(b.qsum);
  if (!(qsum > 0)) throw new Bad('Сумма нотўғри');

  const r = await D.saveQabul({
    nid: n.id,
    master: n.master,
    type: n.type,
    obj: n.obj,
    unit: n.unit,
    qvol, qsum,
    cur: b.cur === 'UZS' ? 'UZS' : 'USD',
    qdue: parseISO(b.qdue),
    qnote: String(b.qnote || '').trim(),
    photo: ''
  }, user, chatId);

  D.invalidate();
  let warning = '';
  try { warning = await D.naryadWarning(n.row); } catch { /* ignore */ }
  return { qid: r.qid, kid: r.kid, usd: r.usd, warning };
}

/* ---------------------------------------------- роутер */
export function isWebRoute(method, path) {
  if (method === 'GET') return path === '/app' || path === '/app/';
  return method === 'POST' && path.startsWith('/api/');
}

export async function handleWeb(req, res, path, body) {
  if (req.method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    });
    res.end(page());
    return;
  }

  const json = (code, obj) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(obj));
  };

  let b;
  try { b = JSON.parse(body || '{}'); } catch { return json(400, { error: 'Нотўғри сўров' }); }

  const tgUser = verifyInitData(b.initData);
  if (!tgUser || !tgUser.id) return json(401, { error: 'Имзо текширувидан ўтмади. Ботни қайта очинг.' });

  const chatId = String(tgUser.id);
  const user = await D.findUser(chatId);
  if (!user) {
    return json(403, {
      error: `Сиз рўйхатда йўқсиз. Telegram ID: ${chatId} — шу рақамни раҳбарингизга беринг.`
    });
  }
  D.touch(user);

  try {
    if (path === '/api/init')   return json(200, await apiInit(user));
    if (path === '/api/naryad') return json(200, await apiNaryad(b, user, chatId));
    if (path === '/api/qabul')  return json(200, await apiQabul(b, user, chatId));
    return json(404, { error: 'Топилмади' });
  } catch (e) {
    if (e instanceof Bad) return json(400, { error: e.message });
    console.error('API ERROR', path, e?.stack || e);
    return json(500, { error: 'Хатолик: ' + (e?.message || 'номаълум') });
  }
}
