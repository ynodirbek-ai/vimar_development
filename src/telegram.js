import { cfg } from './config.js';

const API = 'https://api.telegram.org/bot';

async function live(method, payload) {
  const res = await fetch(`${API}${cfg.token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const j = await res.json().catch(() => ({ ok: false, description: 'жавобни ўқиб бўлмади' }));
  if (!j.ok) console.error('TG', method, JSON.stringify(j).slice(0, 300));
  return j;
}

let transport = live;
/** тест учун: Telegram қатламини алмаштириш */
export function setTransport(fn) { transport = fn || live; }

export const tg = (method, payload) => transport(method, payload);

export const send = (chat, text, kb) =>
  tg('sendMessage', {
    chat_id: chat,
    text,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    ...(kb ? { reply_markup: { inline_keyboard: kb } } : {})
  });

export const edit = (chat, mid, text, kb) =>
  tg('editMessageText', {
    chat_id: chat,
    message_id: mid,
    text,
    parse_mode: 'HTML',
    ...(kb ? { reply_markup: { inline_keyboard: kb } } : {})
  });

export const ack = (id, text) =>
  tg('answerCallbackQuery', { callback_query_id: id, ...(text ? { text } : {}) });

/** mid бўлса таҳрирлайди, бўлмаса янги хабар юборади */
export const show = (chat, mid, text, kb) => (mid ? edit(chat, mid, text, kb) : send(chat, text, kb));
