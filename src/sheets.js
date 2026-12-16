import { JWT } from 'google-auth-library';
import { cfg } from './config.js';

const API = 'https://sheets.googleapis.com/v4/spreadsheets';
let client = null;

function creds() {
  let raw = (cfg.saJson || '').trim();
  if (!raw) throw new Error('GOOGLE_SA_JSON ўзгарувчиси йўқ');
  if (!raw.startsWith('{')) raw = Buffer.from(raw, 'base64').toString('utf8');
  const j = JSON.parse(raw);
  if (!j.client_email || !j.private_key) {
    throw new Error('GOOGLE_SA_JSON нотўғри: client_email ёки private_key йўқ');
  }
  return { email: j.client_email, key: j.private_key.replace(/\\n/g, '\n') };
}

function auth() {
  if (!client) {
    const c = creds();
    client = new JWT({
      email: c.email,
      key: c.key,
      scopes: ['https://www.googleapis.com/auth/spreadsheets']
    });
  }
  return client;
}

export function serviceAccountEmail() {
  try { return creds().email; } catch { return '(номаълум)'; }
}

async function call(path, init = {}) {
  const t = await auth().getAccessToken();
  const token = typeof t === 'string' ? t : t?.token;
  const res = await fetch(`${API}/${cfg.sheetId}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init.headers || {})
    }
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Sheets ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}

const enc = (s) => encodeURIComponent(s);

/* --------- ҳақиқий амаллар --------- */
const live = {
  async getValues(range) {
    const r = await call(
      `/values/${enc(range)}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`
    );
    return r.values || [];
  },
  async batchGet(ranges) {
    const q = ranges.map((r) => `ranges=${enc(r)}`).join('&');
    const r = await call(
      `/values:batchGet?${q}&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`
    );
    return (r.valueRanges || []).map((v) => v.values || []);
  },
  async updateValues(range, values) {
    return call(`/values/${enc(range)}?valueInputOption=USER_ENTERED`, {
      method: 'PUT',
      body: JSON.stringify({ values })
    });
  },
  async batchUpdate(data) {
    return call('/values:batchUpdate', {
      method: 'POST',
      body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data })
    });
  }
};

let backend = live;
/** тест учун: жадвал қатламини алмаштириш */
export function setBackend(b) { backend = b ? { ...live, ...b } : live; }

export const getValues = (range) => backend.getValues(range);
export const batchGet = (ranges) => backend.batchGet(ranges);
export const updateValues = (range, values) => backend.updateValues(range, values);
export const batchUpdate = (data) => backend.batchUpdate(data);

/* --------- ёрдамчилар --------- */
export function col(n) {
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = (n - m - 1) / 26;
  }
  return s;
}

export const a1 = (sheet, c1, r1, c2, r2) => `'${sheet}'!${col(c1)}${r1}:${col(c2)}${r2}`;

/** Google Sheets сана рақами (1899-12-30 дан кунлар) */
export function toSerial(d) {
  const utc = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((utc - Date.UTC(1899, 11, 30)) / 86400000);
}

export function today() {
  const n = new Date();
  return new Date(n.getFullYear(), n.getMonth(), n.getDate());
}
