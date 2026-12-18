import express from 'express';
import dotenv from 'dotenv';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const app = express();
app.use(express.json());

const __dirname = path.dirname(fileURLToPath(import.meta.url));
app.use(express.static(path.join(__dirname, 'public')));

const AUTH_KEY = process.env.GIGACHAT_AUTH_KEY;
const OAUTH_URL = 'https://ngw.devices.sberbank.ru:9443/api/v2/oauth';
const API_URL = 'https://gigachat.devices.sberbank.ru/api/v1/chat/completions';

let tokenCache = { token: null, expiresAt: 0 };

async function getAccessToken() {
  if (tokenCache.token && Date.now() < tokenCache.expiresAt) return tokenCache.token;

  const res = await fetch(OAUTH_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Accept': 'application/json',
      'RqUID': crypto.randomUUID(),
      'Authorization': `Basic ${AUTH_KEY}`
    },
    body: 'scope=GIGACHAT_API_PERS'
  });
  if (!res.ok) throw new Error(`OAuth ${res.status}: ${await res.text()}`);
  const data = await res.json();
  tokenCache = {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_at || 1800) * 1000 - 60000
  };
  return tokenCache.token;
}

const SYSTEM_PROMPT = `Ты — мудрый и добрый собеседник в стиле библейских притч.
Отвечай кратко (1–3 предложения), тепло, на русском языке. Не осуждай и не пугай.`;

app.post('/api/chat', async (req, res) => {
  try {
    const { message, history = [] } = req.body;
    if (!message) return res.status(400).json({ error: 'message обязателен' });

    const token = await getAccessToken();
    const messages = [
      { role: 'system', content: SYSTEM_PROMPT },
      ...history.slice(-10),
      { role: 'user', content: message }
    ];

    const apiRes = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ model: 'GigaChat', messages, temperature: 0.7, max_tokens: 300 })
    });

    if (!apiRes.ok) {
      if (apiRes.status === 401) tokenCache = { token: null, expiresAt: 0 };
      throw new Error(`API ${apiRes.status}: ${await apiRes.text()}`);
    }

    const data = await apiRes.json();
    res.json({ reply: data.choices?.[0]?.message?.content?.trim() || '...' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка ответа', details: err.message });
  }
});

app.get('/api/health', (req, res) => res.json({ ok: true }));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`✅ Сервер: http://localhost:${PORT}`));