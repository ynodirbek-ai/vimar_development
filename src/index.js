import http from 'node:http';
import crypto from 'node:crypto';
import { cfg } from './config.js';
import { tg, send, ack } from './telegram.js';
import * as D from './data.js';
import { onMessage, onCallback, mainMenu } from './flow.js';
import { serviceAccountEmail } from './sheets.js';
import { isWebRoute, handleWeb } from './webapp.js';

if (!cfg.token) { console.error('TG_TOKEN йўқ'); process.exit(1); }
if (!cfg.sheetId) { console.error('SPREADSHEET_ID йўқ'); process.exit(1); }

const secret = cfg.secret || crypto.createHash('sha256').update(cfg.token).digest('hex').slice(0, 32);
const PATH = '/tg';

/* ---------------------------------------------- хабарни қайта ишлаш */
async function handle(update) {
  const msg = update.message;
  const cq = update.callback_query;
  const chat = cq ? cq.message.chat.id : msg ? msg.chat.id : null;
  if (!chat) return;

  const user = await D.findUser(chat);

  if (!user) {
    if (cq) await ack(cq.id, 'Рўйхатда йўқсиз');
    const name = (cq ? cq.from : msg.from)?.first_name || '';
    return send(chat,
      `👋 Салом${name ? ', ' + name : ''}!\n\nСиз ҳали рўйхатдан ўтмагансиз.\n\n` +
      `Сизнинг Telegram ID: <code>${chat}</code>\n\nШу рақамни раҳбарингизга беринг — у жадвалга қўшади.`);
  }

  D.touch(user);

  if (cq) {
    await ack(cq.id);
    return onCallback(cq, user);
  }
  return onMessage(msg, user);
}

/* ---------------------------------------------- HTTP сервер */
function readBody(req, res, done) {
  let body = '';
  req.on('data', (c) => {
    body += c;
    if (body.length > 1e6) req.destroy();
  });
  req.on('end', () => done(body));
  req.on('error', () => { try { res.writeHead(400).end(); } catch { /* ignore */ } });
}

const server = http.createServer((req, res) => {
  const path = (req.url || '/').split('?')[0];

  // Mini App: саҳифа ва унинг API си
  if (isWebRoute(req.method, path)) {
    if (req.method === 'GET') {
      handleWeb(req, res, path, '').catch(() => { try { res.writeHead(500).end(); } catch {} });
      return;
    }
    readBody(req, res, (body) => {
      handleWeb(req, res, path, body).catch((e) => {
        console.error('WEB ERROR', e?.stack || e);
        try {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end('{"error":"Сервер хатоси"}');
        } catch { /* ignore */ }
      });
    });
    return;
  }

  if (req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(path === '/health' ? 'ok' : 'VIMAR прораб боти ишлаяпти');
    return;
  }
  if (req.method !== 'POST' || path !== PATH) {
    res.writeHead(404).end();
    return;
  }
  if (req.headers['x-telegram-bot-api-secret-token'] !== secret) {
    res.writeHead(401).end();
    return;
  }
  readBody(req, res, (body) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"ok":true}');                       // Телеграмга дарров жавоб
    let update;
    try { update = JSON.parse(body); } catch { return; }
    handle(update).catch((e) => {
      console.error('HANDLE ERROR', e?.stack || e);
      const chat = update.callback_query?.message?.chat?.id || update.message?.chat?.id;
      if (chat) send(chat, '⚠️ Хатолик юз берди. Яна уриниб кўринг ёки /start ёзинг.').catch(() => {});
    });
  });
});

server.listen(cfg.port, async () => {
  console.log(`Сервер ${cfg.port} портда. Service account: ${serviceAccountEmail()}`);
  if (!cfg.publicUrl) {
    console.warn('PUBLIC_URL / RAILWAY_PUBLIC_DOMAIN йўқ — webhook ўрнатилмади');
    return;
  }
  const url = cfg.publicUrl.replace(/\/+$/, '') + PATH;
  const r = await tg('setWebhook', {
    url,
    secret_token: secret,
    allowed_updates: ['message', 'callback_query'],
    drop_pending_updates: true
  });
  console.log('setWebhook:', JSON.stringify(r));
  const me = await tg('getMe', {});
  if (me.ok) console.log('Бот: @' + me.result.username);

  // Mini App — чат менюсидаги тугма
  const appUrl = cfg.publicUrl.replace(/\/+$/, '') + '/app';
  const mb = await tg('setChatMenuButton', {
    menu_button: { type: 'web_app', text: '📝 Форма', web_app: { url: appUrl } }
  });
  console.log('Mini App:', appUrl, JSON.stringify(mb));

  try {
    const u = await D.users();
    console.log('Фаол фойдаланувчилар:', u.size);
  } catch (e) {
    console.error('Жадвалга уланиб бўлмади:', e?.message);
  }
});

process.on('unhandledRejection', (e) => console.error('unhandledRejection', e?.stack || e));
