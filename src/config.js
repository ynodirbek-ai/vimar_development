// Жадвалдаги варақлар, қаторлар ва устунлар — Apps Script версияси билан бир хил
export const SHEET = {
  NR: 'Нарядлар',
  QB: 'Қабуллар',
  BU: 'Бот фойдаланувчилари',
  KRD: 'Кредиторлик',
  IT: 'Иш турлари',
  SET: 'Созламалар',
  KR: 'Курслар'
};

// қатор чегаралари
export const NR1 = 6, NRN = 1005;      // Нарядлар
export const QB1 = 6, QBN = 2005;      // Қабуллар
export const BU1 = 6, BUN = 55;        // Бот фойдаланувчилари
export const KRD1 = 16, KRDN = 215;    // Кредиторлик
export const IT1 = 5, ITN = 304;       // Иш турлари
export const KR1 = 5, KRN = 1191;      // Курслар

export const SUB_STATYA = 'Хизмат ва субпудрат';

export const UNITS = ['м²', 'м³', 'п.м', 'дона', 'тонна', 'кг', 'комплект', 'иш', 'кун'];

// кэш муддати (мс)
export const TTL = {
  works: 30 * 60 * 1000,
  objects: 30 * 60 * 1000,
  users: 60 * 1000,
  rates: 30 * 60 * 1000
};

export const SESSION_TTL = 60 * 60 * 1000;   // 1 соат

export const cfg = {
  token: process.env.TG_TOKEN || '',
  sheetId: process.env.SPREADSHEET_ID || '',
  secret: process.env.WEBHOOK_SECRET || '',
  publicUrl:
    process.env.PUBLIC_URL ||
    (process.env.RAILWAY_PUBLIC_DOMAIN ? 'https://' + process.env.RAILWAY_PUBLIC_DOMAIN : ''),
  port: Number(process.env.PORT || 3000),
  saJson: process.env.GOOGLE_SA_JSON || ''
};
