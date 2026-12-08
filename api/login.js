import crypto from 'node:crypto';

/**
 * POST /api/login
 * Body JSON: { "username": "Ryu", "password": "..." }
 * Sumber kebenaran login: env var ADMIN_USER + ADMIN_PASSWORD (server only).
 * Batas percobaan: 5 kali / menit / IP.
 */

const MAX_ATTEMPTS = 5;
const WINDOW_MS = 60 * 1000;
const SESSION_MAX_AGE = 7 * 24 * 60 * 60; // 7 hari (detik)
const buckets = new Map();

function nowMs() {
  return Date.now();
}

function rateLimit(ip) {
  const now = nowMs();
  if (buckets.size > 500) {
    for (const [key, value] of buckets) {
      if (value.reset <= now) buckets.delete(key);
    }
  }
  let bucket = buckets.get(ip);
  if (!bucket || bucket.reset <= now) {
    bucket = { count: 0, reset: now + WINDOW_MS };
    buckets.set(ip, bucket);
  }
  bucket.count += 1;
  return {
    ok: bucket.count <= MAX_ATTEMPTS,
    remaining: Math.max(0, MAX_ATTEMPTS - bucket.count),
    retryAfter: Math.max(1, Math.ceil((bucket.reset - now) / 1000)),
  };
}

function sessionSecret() {
  return process.env.SESSION_SECRET || process.env.ADMIN_PASSWORD || 'doodledrive-dev-only-secret';
}

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function signSession(user) {
  const payload = Buffer.from(
    JSON.stringify({ u: user, exp: nowMs() + SESSION_MAX_AGE * 1000 })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', sessionSecret()).update(payload).digest('base64url');
  return payload + '.' + sig;
}

function isSecure(req) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  return proto === 'https';
}

function sessionCookie(token, secure) {
  const parts = [
    'dd_session=' + token,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=' + SESSION_MAX_AGE,
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

function send(res, status, payload, headers) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  if (headers) {
    for (const key of Object.keys(headers)) res.setHeader(key, headers[key]);
  }
  res.end(JSON.stringify(payload));
}

function getIp(req) {
  const forwarded = String(req.headers['x-forwarded-for'] || '');
  const first = forwarded.split(',')[0].trim();
  return first || (req.socket && req.socket.remoteAddress) || 'unknown';
}

function readJson(req) {
  return new Promise((resolve) => {
    if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
      resolve(req.body);
      return;
    }
    if (typeof req.body === 'string' && req.body.length) {
      try {
        resolve(JSON.parse(req.body));
      } catch (err) {
        resolve({});
      }
      return;
    }
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 10000) raw = raw.slice(0, 10000);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(raw || '{}'));
      } catch (err) {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    send(res, 405, { error: 'Metode tidak didukung. Pakai POST ya.' });
    return;
  }

  const limit = rateLimit(getIp(req));
  res.setHeader('X-RateLimit-Limit', String(MAX_ATTEMPTS));
  res.setHeader('X-RateLimit-Remaining', String(limit.remaining));
  if (!limit.ok) {
    res.setHeader('Retry-After', String(limit.retryAfter));
    send(res, 429, {
      error: 'Kebanyakan coba login. Tunggu ' + limit.retryAfter + ' detik lagi ya.',
    });
    return;
  }

  const expectedUser = process.env.ADMIN_USER || 'Ryu';
  const expectedPass = process.env.ADMIN_PASSWORD;

  if (!expectedPass) {
    send(res, 500, {
      error: 'Server belum diatur: env ADMIN_PASSWORD kosong. Isi dulu di Vercel, ya.',
    });
    return;
  }

  const body = await readJson(req);
  const username = String(body.username == null ? '' : body.username).trim();
  const password = String(body.password == null ? '' : body.password);

  if (!username || !password) {
    send(res, 400, { error: 'Nama dan password harus diisi.' });
    return;
  }

  const userOk = safeEqual(username.toLowerCase(), String(expectedUser).toLowerCase());
  const passOk = safeEqual(password, expectedPass);
  if (!userOk || !passOk) {
    send(res, 401, { error: 'Nama atau password salah. Coba ingat-ingat lagi.' });
    return;
  }

  const token = signSession(expectedUser);
  send(
    res,
    200,
    { ok: true, user: expectedUser },
    { 'Set-Cookie': sessionCookie(token, isSecure(req)) }
  );
}
