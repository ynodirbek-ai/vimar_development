import {
  getValues, batchGet, updateValues, batchUpdate, a1, toSerial, today
} from './sheets.js';
import { SHEET, NR1, NRN, QB1, QBN, BU1, BUN, KRD1, KRDN, IT1, ITN, KR1, KRN, TTL, SUB_STATYA }
  from './config.js';

/* ---------------------------------------------- кэш */
const cache = new Map();
async function cached(key, ttl, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < ttl) return hit.v;
  const v = await fn();
  cache.set(key, { t: Date.now(), v });
  return v;
}
export function invalidate(...keys) {
  if (!keys.length) cache.clear();
  for (const k of keys) cache.delete(k);
}

/* ---------------------------------------------- ёзув навбати */
let chain = Promise.resolve();
export function serialize(fn) {
  const run = chain.then(fn, fn);
  chain = run.then(() => {}, () => {});
  return run;
}

const str = (x) => (x === null || x === undefined ? '' : String(x)).trim();
const num = (x) => (typeof x === 'number' ? x : Number(String(x ?? '').replace(',', '.')) || 0);

/* ---------------------------------------------- иш турлари */
export const works = () =>
  cached('works', TTL.works, async () => {
    const rows = await getValues(a1(SHEET.IT, 1, IT1, 5, ITN));
    const groups = [], seen = new Set(), types = [];
    for (const r of rows) {
      const code = str(r[0]);
      if (!code) continue;
      const g = str(r[1]);
      const gname = str(r[2]);
      if (!seen.has(g)) { seen.add(g); groups.push({ g, name: gname }); }
      types.push({ code, g, name: str(r[3]), full: str(r[4]) || `${code} ${str(r[3])}` });
    }
    return { groups, types };
  });

export async function findType(code) {
  const w = await works();
  return w.types.find((t) => t.code === code) || null;
}
export async function groupName(g) {
  const w = await works();
  return (w.groups.find((x) => x.g === g) || {}).name || '';
}

/* ---------------------------------------------- объектлар */
export const objects = () =>
  cached('objects', TTL.objects, async () => {
    const rows = await getValues(a1(SHEET.SET, 9, 8, 10, 19));
    return rows
      .map((r) => ({ code: str(r[0]), name: str(r[1]) }))
      .filter((o) => o.code && o.code !== 'PER' && o.code !== 'FA');
  });

/* ---------------------------------------------- фойдаланувчилар */
export const users = () =>
  cached('users', TTL.users, async () => {
    const rows = await getValues(a1(SHEET.BU, 1, BU1, 5, BUN));
    const m = new Map();
    rows.forEach((r, i) => {
      const id = str(r[0]);
      if (id && str(r[3]) === 'Ҳа') {
        m.set(id, { row: BU1 + i, name: str(r[1]), role: str(r[2]) || 'Прораб', objects: str(r[4]) });
      }
    });
    return m;
  });

export async function findUser(chatId) {
  return (await users()).get(String(chatId)) || null;
}

const touched = new Map();
export async function touch(user) {
  const now = Date.now();
  if (touched.get(user.row) > now - 10 * 60 * 1000) return;
  touched.set(user.row, now);
  const d = new Date();
  const serial = toSerial(d) + (d.getHours() * 3600 + d.getMinutes() * 60) / 86400;
  updateValues(a1(SHEET.BU, 7, user.row, 7, user.row), [[serial]]).catch(() => {});
}

/* ---------------------------------------------- курслар */
const rates = () =>
  cached('rates', TTL.rates, async () => {
    const rows = await getValues(a1(SHEET.KR, 1, KR1, 4, KRN));
    return rows
      .map((r) => ({ d: num(r[0]), rate: num(r[3]) }))
      .filter((x) => x.d > 0);
  });

/** берилган санага (serial) мос охирги курс */
export async function rateFor(serial) {
  const list = await rates();
  let best = 0;
  for (const r of list) {
    if (r.d > serial) break;
    if (r.rate > 0) best = r.rate;
  }
  return best;
}

/* ---------------------------------------------- ёрдамчи ўқишлар */
async function idColumn(sheet, from, to) {
  return (await getValues(a1(sheet, 1, from, 1, to))).map((r) => str(r[0]));
}

function freeRowFrom(ids, from) {
  for (let i = 0; i < ids.length; i++) if (!ids[i]) return from + i;
  return from + ids.length;
}

function nextIdFrom(ids, prefix, width) {
  let mx = 0;
  const re = new RegExp(`^${prefix}(\\d+)$`);
  for (const v of ids) {
    const m = re.exec(v);
    if (m) mx = Math.max(mx, Number(m[1]));
  }
  return prefix + String(mx + 1).padStart(width, '0');
}

/* ---------------------------------------------- усталар рўйхати */
export async function recentMasters(limit = 6) {
  const ids = await idColumn(SHEET.NR, NR1, NRN);
  if (!ids.length) return [];
  const last = NR1 + ids.length - 1;
  const rows = await getValues(a1(SHEET.NR, 7, NR1, 8, last));
  const seen = new Set(), out = [];
  for (let i = rows.length - 1; i >= 0; i--) {
    const name = str(rows[i][0]);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push({ name, phone: str(rows[i][1]) });
    if (out.length >= limit) break;
  }
  return out;
}

/* ---------------------------------------------- очиқ нарядлар */
export async function openNaryads(limit = 0) {
  const ids = await idColumn(SHEET.NR, NR1, NRN);
  if (!ids.length) return [];
  const last = NR1 + ids.length - 1;
  const rows = await getValues(a1(SHEET.NR, 1, NR1, 23, last));
  const out = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const id = str(r[0]);
    if (!id) continue;
    if (str(r[22]) === 'Бажарилган') continue;
    out.push({
      id,
      row: NR1 + i,
      obj: str(r[2]),
      type: str(r[5]),
      master: str(r[6]),
      vol: num(r[8]),
      unit: str(r[9]),
      cur: str(r[12]) || 'USD',
      total: num(r[14]),
      unitPrice: num(r[15]),
      totalUsd: num(r[16]),
      remain: num(r[20])
    });
    if (limit && out.length >= limit) break;
  }
  return out;
}

/* ---------------------------------------------- наряд сақлаш */
export async function saveNaryad(d, user, chatId) {
  return serialize(async () => {
    const ids = await idColumn(SHEET.NR, NR1, NRN);
    const row = freeRowFrom(ids, NR1);
    if (row > NRN) throw new Error('«Нарядлар» да бўш қатор қолмади');
    const id = nextIdFrom(ids, 'N-', 4);
    const now = new Date();
    const stamp = toSerial(now) + (now.getHours() * 3600 + now.getMinutes() * 60) / 86400;

    await batchUpdate([
      {
        range: a1(SHEET.NR, 1, row, 13, row),
        values: [[
          id, toSerial(today()), d.obj, d.house || '', d.grpName || '', d.typeFull,
          d.master, d.phone || '', d.vol, d.unit, d.ptype, d.price, d.cur
        ]]
      },
      { range: a1(SHEET.NR, 18, row, 18, row), values: [[d.due ? toSerial(d.due) : '']] },
      {
        range: a1(SHEET.NR, 25, row, 28, row),
        values: [[d.note || '', user.name || '', String(chatId), stamp]]
      }
    ]);
    addContragent(d.master).catch(() => {});
    return { id, row };
  });
}

/* ---------------------------------------------- қабул сақлаш */
export async function saveQabul(d, user, chatId) {
  return serialize(async () => {
    const [qIds, kIds] = await Promise.all([
      idColumn(SHEET.QB, QB1, QBN),
      idColumn(SHEET.KRD, KRD1, KRDN)
    ]);
    const qRow = freeRowFrom(qIds, QB1);
    if (qRow > QBN) throw new Error('«Қабуллар» да бўш қатор қолмади');
    const qid = nextIdFrom(qIds, 'Q-', 4);

    const kRow = freeRowFrom(kIds, KRD1);
    const kid = kRow <= KRDN ? nextIdFrom(kIds, 'K-', 4) : '';

    const serialToday = toSerial(today());
    let rate = 1;
    if (d.cur !== 'USD') {
      rate = await rateFor(serialToday);
      if (!rate) throw new Error('Бугунги курс «Курслар» варағида йўқ');
    }
    const usd = Math.round((d.cur === 'USD' ? d.qsum : d.qsum / rate) * 100) / 100;
    const now = new Date();
    const stamp = toSerial(now) + (now.getHours() * 3600 + now.getMinutes() * 60) / 86400;

    const data = [
      {
        range: a1(SHEET.QB, 1, qRow, 11, qRow),
        values: [[qid, serialToday, d.nid, d.master, d.type, d.obj, d.qvol, d.unit, d.qsum, d.cur, usd]]
      },
      { range: a1(SHEET.QB, 12, qRow, 13, qRow), values: [[kid, d.qdue ? toSerial(d.qdue) : '']] },
      {
        range: a1(SHEET.QB, 14, qRow, 18, qRow),
        values: [[d.qnote || '', d.photo || '', user.name || '', String(chatId), stamp]]
      }
    ];
    if (kid) {
      data.push({
        range: a1(SHEET.KRD, 1, kRow, 10, kRow),
        values: [[
          kid, serialToday, d.master, qid,
          'Қабул: ' + d.type + (d.qnote ? ' — ' + d.qnote : ''),
          SUB_STATYA, d.type, d.obj, d.cur, d.qsum
        ]]
      });
      if (d.qdue) data.push({ range: a1(SHEET.KRD, 13, kRow, 13, kRow), values: [[toSerial(d.qdue)]] });
    }
    await batchUpdate(data);
    return { qid, kid, usd };
  });
}

/** наряддаги огоҳлантириш устунини ўқийди (формула ҳисоблангач) */
export async function naryadWarning(row) {
  const v = await getValues(a1(SHEET.NR, 24, row, 24, row));
  return str(v?.[0]?.[0]);
}

/* ---------------------------------------------- контрагент қўшиш */
export async function addContragent(name) {
  if (!name) return;
  const rows = await getValues(a1(SHEET.SET, 20, 8, 20, 207));
  for (let i = 0; i < rows.length; i++) {
    if (str(rows[i][0]) === name) return;
  }
  const row = 8 + rows.length;
  if (row > 207) return;
  await updateValues(a1(SHEET.SET, 20, row, 21, row), [[name, 'Пудратчи']]);
}
