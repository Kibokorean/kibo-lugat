const crypto = require('crypto');
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const WEBHOOK_SECRET = process.env.TELEGRAM_WEBHOOK_SECRET;
const CHANNEL = process.env.TELEGRAM_CHANNEL_USERNAME || '@kibo_korean';
const redisUrl = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const redisToken = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
// Set TELEGRAM_ADMIN_IDS to comma-separated numeric Telegram user IDs.
const ADMIN_IDS = new Set(String(process.env.TELEGRAM_ADMIN_IDS || '').split(',').map(x => x.trim()).filter(x => /^\d+$/.test(x)));
const USER_SET = 'kibo:tg:broadcast:users';
const DRAFT_TTL = 30 * 60;

async function redis(...args) {
  if (!redisUrl || !redisToken) throw new Error('Redis not configured');
  const r = await fetch(redisUrl.replace(/\/$/, ''), {
    method: 'POST',
    headers: { Authorization: `Bearer ${redisToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args)
  });
  if (!r.ok) throw new Error('Redis request failed');
  const d = await r.json();
  if (d.error) throw new Error('Redis command failed');
  return d.result;
}
async function getJson(key) {
  const value = await redis('GET', key);
  if (!value) return null;
  try { return JSON.parse(value); } catch { return null; }
}
async function putJson(key, value, ttl = DRAFT_TTL) {
  return redis('SET', key, JSON.stringify(value), 'EX', ttl);
}
async function tg(method, body) {
  const r = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  const d = await r.json();
  if (!r.ok || !d.ok) {
    const error = new Error(d.description || `Telegram ${method} failed`);
    error.retryAfter = d.parameters && d.parameters.retry_after;
    throw error;
  }
  return d.result;
}
async function member(id) {
  const r = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/getChatMember?chat_id=${encodeURIComponent(CHANNEL)}&user_id=${encodeURIComponent(String(id))}`);
  const d = await r.json();
  if (!r.ok || !d.ok || !d.result) throw new Error('membership unavailable');
  const m = d.result;
  return ['creator', 'administrator', 'member'].includes(m.status) || (m.status === 'restricted' && m.is_member === true);
}
async function reply(chatId, text, keyboard) {
  const body = { chat_id: chatId, text, disable_web_page_preview: true };
  if (keyboard) body.reply_markup = keyboard;
  await tg('sendMessage', body);
}
function isAdmin(id) { return ADMIN_IDS.has(String(id)); }
function mainKeyboard(admin) {
  const keyboard = [[{ text: '🔑 Kod olish' }]];
  if (admin) keyboard.push([{ text: '📢 Xabar yuborish' }]);
  return { keyboard, resize_keyboard: true, one_time_keyboard: false };
}
async function issueCode(telegramId) {
  const userKey = `kibo:tg:usercode:${telegramId}`;
  let existing = await redis('GET', userKey);
  if (existing) return existing;
  const lock = await redis('SET', `kibo:tg:lock:${telegramId}`, '1', 'NX', 'EX', 15);
  if (lock !== 'OK') {
    await new Promise(r => setTimeout(r, 300));
    existing = await redis('GET', userKey);
    if (existing) return existing;
    throw new Error('Kod tayyorlanmoqda, birozdan keyin yana bosing.');
  }
  try {
    existing = await redis('GET', userKey);
    if (existing) return existing;
    const code = await redis('RPOP', 'kibo:codes:available');
    if (!code) throw new Error('Kodlar tugagan. Administratorga murojaat qiling.');
    const saved = await redis('SET', userKey, code, 'NX');
    if (saved !== 'OK') {
      const prior = await redis('GET', userKey);
      if (prior) return prior;
    }
    await redis('SET', `kibo:code:telegram:${code}`, String(telegramId));
    return code;
  } finally {
    await redis('DEL', `kibo:tg:lock:${telegramId}`);
  }
}
async function getBroadcastRecipients() {
  const ids = new Set((await redis('SMEMBERS', USER_SET) || []).map(String));
  // Include historic code recipients from the existing key namespace.
  let cursor = '0';
  do {
    const result = await redis('SCAN', cursor, 'MATCH', 'kibo:tg:usercode:*', 'COUNT', 500);
    cursor = String(result[0]);
    for (const key of (result[1] || [])) {
      const id = key.slice('kibo:tg:usercode:'.length);
      if (/^\d+$/.test(id)) ids.add(id);
    }
  } while (cursor !== '0');
  for (const id of ADMIN_IDS) ids.delete(id);
  return [...ids];
}
async function startBroadcast(adminId, chatId) {
  await putJson(`kibo:tg:broadcast:draft:${adminId}`, { step: 'content', chatId }, DRAFT_TTL);
  await reply(chatId, '📢 Broadcast tayyorlash boshlandi. Endi foydalanuvchilarga yuboriladigan matn, rasm, video yoki faylni yuboring.\n\nBekor qilish uchun /cancel yuboring.');
}
async function showBroadcastConfirmation(adminId, chatId, draft) {
  draft.step = 'confirm';
  await putJson(`kibo:tg:broadcast:draft:${adminId}`, draft, DRAFT_TTL);
  const recipients = await getBroadcastRecipients();
  draft.recipientCount = recipients.length;
  await putJson(`kibo:tg:broadcast:draft:${adminId}`, draft, DRAFT_TTL);
  const keyboard = { inline_keyboard: [[
    { text: '✅ Yuborish', callback_data: 'kibo_bc:send' },
    { text: '❌ Bekor qilish', callback_data: 'kibo_bc:cancel' }
  ]] };
  await reply(chatId, `📋 Xabar tayyor.\n\nQabul qiluvchilar: ${recipients.length} ta\nQo‘shimcha tugma: ${draft.button ? 'bor' : 'yo‘q'}\n\nBarcha foydalanuvchilarga yuborishni tasdiqlaysizmi?`, keyboard);
}
async function sendBroadcast(adminId, chatId, draft) {
  const recipients = await getBroadcastRecipients();
  let sent = 0, failed = 0, blocked = 0;
  await reply(chatId, `⏳ Yuborish boshlandi: ${recipients.length} ta foydalanuvchi.`);
  for (const recipient of recipients) {
    try {
      await tg('copyMessage', { chat_id: recipient, from_chat_id: draft.chatId, message_id: draft.messageId });
      if (draft.button) {
        await tg('sendMessage', {
          chat_id: recipient,
          text: '👇 Qo‘shimcha havola:',
          reply_markup: { inline_keyboard: [[{ text: draft.button.label, url: draft.button.url }]] }
        });
      }
      sent++;
    } catch (e) {
      failed++;
      if (/blocked|chat not found|deactivated|can't initiate conversation/i.test(e.message)) blocked++;
      if (e.retryAfter) await new Promise(r => setTimeout(r, (e.retryAfter + 1) * 1000));
    }
    await new Promise(r => setTimeout(r, 40));
  }
  await redis('DEL', `kibo:tg:broadcast:draft:${adminId}`);
  await reply(chatId, `✅ Broadcast yakunlandi.\n\nYuborildi: ${sent}\nXatolik: ${failed}\nBotni bloklagan yoki chat mavjud bo‘lmagan: ${blocked}\nJami: ${recipients.length}`);
}
module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).send('Method not allowed');
  if (!BOT_TOKEN || !WEBHOOK_SECRET || !redisUrl || !redisToken) return res.status(503).send('Webhook not configured');
  const supplied = req.headers['x-telegram-bot-api-secret-token'];
  if (typeof supplied !== 'string' || Buffer.byteLength(supplied) !== Buffer.byteLength(WEBHOOK_SECRET) || !crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(WEBHOOK_SECRET))) return res.status(401).send('Unauthorized');
  try {
    const update = req.body || {};
    if (update.update_id !== undefined) {
      const fresh = await redis('SET', `kibo:tg:update:${update.update_id}`, '1', 'EX', 86400, 'NX');
      if (fresh !== 'OK') return res.status(200).send('OK');
    }

    if (update.callback_query) {
      const q = update.callback_query;
      const adminId = q.from && String(q.from.id);
      if (!isAdmin(adminId)) {
        await tg('answerCallbackQuery', { callback_query_id: q.id, text: 'Ruxsat yo‘q.', show_alert: true });
        return res.status(200).send('OK');
      }
      await tg('answerCallbackQuery', { callback_query_id: q.id });
      const chatId = q.message && q.message.chat && q.message.chat.id;
      const key = `kibo:tg:broadcast:draft:${adminId}`;
      const draft = await getJson(key);
      if (q.data === 'kibo_bc:cancel') {
        await redis('DEL', key);
        if (chatId) await reply(chatId, '❌ Broadcast bekor qilindi.', mainKeyboard(true));
      } else if (q.data === 'kibo_bc:send' && draft && draft.step === 'confirm') {
        await sendBroadcast(adminId, chatId, draft);
      }
      return res.status(200).send('OK');
    }

    const msg = update.message;
    if (msg && msg.chat && msg.from && msg.chat.type === 'private' && String(msg.chat.id) === String(msg.from.id)) {
      const userId = String(msg.from.id);
      const chatId = msg.chat.id;
      const admin = isAdmin(userId);
      // Record users who have initiated a private chat with the bot.
      if (!admin) await redis('SADD', USER_SET, userId);
      const text = typeof msg.text === 'string' ? msg.text.trim() : '';

      if (admin && text === '/cancel') {
        await redis('DEL', `kibo:tg:broadcast:draft:${userId}`);
        await reply(chatId, '❌ Amal bekor qilindi.', mainKeyboard(true));
        return res.status(200).send('OK');
      }
      if (admin && (text === '📢 Xabar yuborish' || /^\/broadcast(?:@\w+)?$/.test(text))) {
        await startBroadcast(userId, chatId);
        return res.status(200).send('OK');
      }
      if (admin) {
        const draftKey = `kibo:tg:broadcast:draft:${userId}`;
        const draft = await getJson(draftKey);
        if (draft && draft.step === 'content' && msg.message_id) {
          draft.chatId = chatId;
          draft.messageId = msg.message_id;
          draft.step = 'button';
          await putJson(draftKey, draft, DRAFT_TTL);
          await reply(chatId, 'Xabarga havolali tugma qo‘shmoqchimisiz?\n\nQo‘shish formati: Tugma nomi | https://example.com\nTugmasiz davom etish uchun /skip yuboring.');
          return res.status(200).send('OK');
        }
        if (draft && draft.step === 'button') {
          if (text === '/skip') {
            await showBroadcastConfirmation(userId, chatId, draft);
          } else {
            const parts = text.split('|').map(x => x.trim());
            if (parts.length !== 2 || !parts[0] || !/^https:\/\//i.test(parts[1]) || parts[0].length > 64) {
              await reply(chatId, 'Format noto‘g‘ri. Masalan: Saytga kirish | https://kibo.uz\nYoki /skip yuboring.');
            } else {
              try {
                const url = new URL(parts[1]);
                if (!['https:', 'http:'].includes(url.protocol)) throw new Error('invalid URL');
                draft.button = { label: parts[0], url: url.toString() };
                await showBroadcastConfirmation(userId, chatId, draft);
              } catch {
                await reply(chatId, 'Havola noto‘g‘ri. https:// bilan boshlanadigan manzil yuboring yoki /skip yozing.');
              }
            }
          }
          return res.status(200).send('OK');
        }
      }

      if (typeof msg.text === 'string' && (/^\/start(?:@\w+)?(?:\s+.*)?$/.test(text) || text === '🔑 Kod olish')) {
        let subscribed = false;
        try { subscribed = await member(msg.from.id); }
        catch (e) {
          await reply(chatId, 'Kanal a’zoligini hozir tekshirib bo‘lmadi. Birozdan keyin qayta urinib ko‘ring.', mainKeyboard(admin));
          return res.status(200).send('OK');
        }
        if (!subscribed) {
          await reply(chatId, 'Kodni olish uchun avval @kibo_korean kanaliga a’zo bo‘ling. A’zo bo‘lgach, quyidagi “🔑 Kod olish” tugmasini bosing.', mainKeyboard(admin));
          return res.status(200).send('OK');
        }
        try {
          const code = await issueCode(msg.from.id);
          await reply(chatId, `Sizning KIBO KOREAN kodingiz:\n\n${code}\n\nBu kod faqat bitta Google hisobida ishlatiladi. Saytga qayting, “Kodni kiritish” maydoniga kodni yozing.`, mainKeyboard(admin));
        } catch (e) {
          await reply(chatId, e.message === 'Kodlar tugagan. Administratorga murojaat qiling.' ? e.message : 'Kod berishda vaqtinchalik xatolik yuz berdi. Qayta urinib ko‘ring.', mainKeyboard(admin));
        }
      }
    }
    return res.status(200).send('OK');
  } catch (e) {
    console.error('Telegram webhook error:', e.message);
    return res.status(500).send('Webhook error');
  }
};
