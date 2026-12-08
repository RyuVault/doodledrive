import crypto from 'node:crypto';
import path from 'node:path';
import { put } from '@vercel/blob';

/**
 * POST /api/upload
 * multipart/form-data dengan field "file" (atau raw body + header X-Filename).
 * Hanya admin. Maksimal 4.5 MB per file (limit Vercel Functions).
 * Disimpan sebagai Blob publik dengan pathname: "<uploader>__<filename>"
 */

const MAX_FILE_BYTES = Math.floor(4.5 * 1024 * 1024); // 4.5 MB
const MAX_BODY_BYTES = MAX_FILE_BYTES + 512 * 1024; // sisa buat header multipart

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

/** Nama file dibersihkan: buang path, karakter aneh, dan batasi panjangnya. */
function sanitizeFilename(raw) {
  let name = String(raw == null ? '' : raw).split('\\').pop().split('/').pop();
  name = name.normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, '');
  name = name.replace(/[^A-Za-z0-9._ \-()+=@#&]/g, '_');
  name = name.replace(/\s+/g, ' ').trim();
  name = name.replace(/^\.+/, '');
  if (!name) name = 'file';
  if (name.length > 120) {
    const ext = path.extname(name).slice(0, 12);
    name = name.slice(0, 120 - ext.length) + ext;
  }
  return name;
}

/** Uploader dipakai sebagai prefix pathname, jadi harus aman juga. */
function sanitizeUploader(raw) {
  const name = String(raw == null ? '' : raw)
    .replace(/[^A-Za-z0-9._\-]/g, '')
    .slice(0, 40);
  return name || 'anon';
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    if (Buffer.isBuffer(req.body)) {
      if (req.body.length > limit) {
        reject(Object.assign(new Error('too_large'), { code: 'TOO_LARGE' }));
        return;
      }
      resolve(req.body);
      return;
    }
    const chunks = [];
    let size = 0;
    let done = false;
    req.on('data', (chunk) => {
      if (done) return;
      size += chunk.length;
      if (size > limit) {
        done = true;
        reject(Object.assign(new Error('too_large'), { code: 'TOO_LARGE' }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      resolve(Buffer.concat(chunks));
    });
    req.on('error', (err) => {
      if (done) return;
      done = true;
      reject(err);
    });
  });
}

function parseMultipart(buffer, boundary) {
  const delim = Buffer.from('--' + boundary);
  const marks = [];
  let found = buffer.indexOf(delim);
  while (found !== -1) {
    marks.push(found);
    found = buffer.indexOf(delim, found + delim.length);
  }
  const parts = [];
  for (let i = 0; i < marks.length - 1; i += 1) {
    let start = marks[i] + delim.length;
    if (buffer.slice(start, start + 2).toString('latin1') === '--') continue;
    if (buffer[start] === 13 && buffer[start + 1] === 10) start += 2;
    let body = buffer.slice(start, marks[i + 1]);
    if (body.length >= 2 && body[body.length - 2] === 13 && body[body.length - 1] === 10) {
      body = body.slice(0, body.length - 2);
    }
    const headerEnd = body.indexOf('\r\n\r\n');
    if (headerEnd === -1) continue;
    const headerText = body.slice(0, headerEnd).toString('utf8');
    const data = body.slice(headerEnd + 4);
    const nameMatch = /name="([^"]*)"/i.exec(headerText);
    const fileMatch = /filename="([^"]*)"/i.exec(headerText);
    const typeMatch = /content-type:\s*([^\r\n]+)/i.exec(headerText);
    parts.push({
      name: nameMatch ? nameMatch[1] : '',
      filename: fileMatch ? fileMatch[1] : null,
      contentType: typeMatch ? typeMatch[1].trim() : null,
      data: data,
    });
  }
  return parts;
}

function pickFile(req, contentType, body) {
  const type = String(contentType || '');
  if (type.indexOf('multipart/form-data') !== -1) {
    const boundaryMatch = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(type);
    const boundary = boundaryMatch ? (boundaryMatch[1] || boundaryMatch[2] || '').trim() : '';
    if (!boundary) return null;
    const parts = parseMultipart(body, boundary);
    const filePart = parts.find((part) => part.filename !== null) || parts.find((part) => part.name === 'file');
    if (!filePart) return null;
    return {
      data: filePart.data,
      filename: filePart.filename || 'file',
      contentType: filePart.contentType || 'application/octet-stream',
    };
  }
  if (type.indexOf('application/octet-stream') !== -1 || type === '') {
    const headerName = req.headers['x-filename'] || req.headers['x-file-name'];
    let filename = headerName ? String(headerName) : 'file';
    try {
      filename = decodeURIComponent(filename);
    } catch (err) {
      /* biarkan apa adanya */
    }
    return { data: body, filename: filename, contentType: type || 'application/octet-stream' };
  }
  return null;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    send(res, 405, { error: 'Metode tidak didukung. Pakai POST ya.' });
    return;
  }

  const session = verifySession(readCookie(req, 'dd_session'));
  if (!session) {
    send(res, 401, { error: 'Upload cuma buat admin. Login dulu ya.' });
    return;
  }

  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    send(res, 500, { error: 'Blob store belum tersambung (BLOB_READ_WRITE_TOKEN kosong).' });
    return;
  }

  let body;
  try {
    body = await readBody(req, MAX_BODY_BYTES);
  } catch (err) {
    if (err && err.code === 'TOO_LARGE') {
      send(res, 413, { error: 'Filenya kegedean. Maksimal 4.5 MB per file ya.' });
      return;
    }
    send(res, 400, { error: 'Gagal baca data upload.' });
    return;
  }

  const picked = pickFile(req, req.headers['content-type'], body);
  if (!picked || !picked.data || !picked.data.length) {
    send(res, 400, { error: 'Tidak ada file yang terbaca. Pilih file dulu ya.' });
    return;
  }

  if (picked.data.length > MAX_FILE_BYTES) {
    send(res, 413, {
      error: 'Filenya ' + (picked.data.length / 1024 / 1024).toFixed(2) + ' MB, lewat batas 4.5 MB.',
    });
    return;
  }

  const uploader = sanitizeUploader(session.u);
  const filename = sanitizeFilename(picked.filename);
  const pathname = uploader + '__' + filename;

  try {
    const blob = await put(pathname, picked.data, {
      access: 'public',
      addRandomSuffix: false,
      contentType: picked.contentType || 'application/octet-stream',
      token: process.env.BLOB_READ_WRITE_TOKEN,
    });
    send(res, 200, {
      ok: true,
      file: {
        pathname: blob.pathname,
        filename: filename,
        uploader: uploader,
        size: picked.data.length,
        uploadedAt: new Date().toISOString(),
        url: blob.url,
        downloadUrl: blob.downloadUrl || (blob.url ? blob.url + '?download=1' : ''),
      },
    });
  } catch (err) {
    send(res, 500, {
      error: 'Gagal simpan ke Blob: ' + (err && err.message ? err.message : 'error tak dikenal'),
    });
  }
}
