import crypto from 'node:crypto';
import { del } from '@vercel/blob';

/**
 * POST /api/delete
 * Body JSON: { "url": "https://....blob.vercel-storage.com/Ryu__foto.png", "pathname": "Ryu__foto.png" }
 * Hanya admin (cookie sesi valid) yang boleh menghapus.
 */

function sessionSecret() {
  return process.env.SESSION_SECRET || process.env.ADMIN_PASSWORD || 'doodledrive-dev-only-secret';
}

function send(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.end(JSON.stringify(payload));
}

function readCookie(req, name) {
  const header = req.headers && req.headers.cookie;
  if (!header) return null;
  for (const part of String(header).split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

function verifySession(token) {
  if (!token || typeof token !== 'string') return null;
  const dot = token.lastIndexOf('.');
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = crypto.createHmac('sha256', sessionSecret()).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data || !data.exp || Date.now() > data.exp) return null;
    return data;
  } catch (err) {
    return null;
  }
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
      if (raw.length > 20000) raw = raw.slice(0, 20000);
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

function blobUrlOrNull(value) {
  const url = String(value || '').trim();
  if (!/^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.blob\.vercel-storage\.com\//i.test(url)) return null;
  return url;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    send(res, 405, { error: 'Metode tidak didukung. Pakai POST ya.' });
    return;
  }

  const session = verifySession(readCookie(req, 'dd_session'));
  if (!session) {
    send(res, 401, { error: 'Cuma admin yang boleh hapus. Login dulu ya.' });
    return;
  }

  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    send(res, 500, { error: 'Blob store belum tersambung (BLOB_READ_WRITE_TOKEN kosong).' });
    return;
  }

  const body = await readJson(req);
  const url = blobUrlOrNull(body.url) || blobUrlOrNull(body.downloadUrl && String(body.downloadUrl).split('?')[0]);
  if (!url) {
    send(res, 400, { error: 'Alamat file tidak valid, jadi tidak dihapus.' });
    return;
  }

  try {
    await del(url, { token: process.env.BLOB_READ_WRITE_TOKEN });
    send(res, 200, { ok: true, deleted: url });
  } catch (err) {
    send(res, 500, {
      error: 'Gagal hapus file: ' + (err && err.message ? err.message : 'error tak dikenal'),
    });
  }
}
