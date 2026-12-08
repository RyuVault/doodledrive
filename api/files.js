import { list } from '@vercel/blob';

/**
 * GET /api/files
 * Daftar file publik dari Vercel Blob.
 * Bentuk pathname yang disimpan: "<uploader>__<filename>"
 * Urutan: terbaru dulu.
 */

const MAX_LIST = 1000;

function send(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.end(JSON.stringify(payload));
}

function parsePathname(pathname) {
  const clean = String(pathname || '').split('/').pop() || '';
  const idx = clean.indexOf('__');
  if (idx > 0) {
    return { uploader: clean.slice(0, idx), filename: clean.slice(idx + 2) };
  }
  return { uploader: '', filename: clean };
}

function downloadUrl(blob) {
  if (blob && blob.downloadUrl) return blob.downloadUrl;
  const url = (blob && blob.url) || '';
  return url ? url + '?download=1' : '';
}

function toPublic(blob) {
  const info = parsePathname(blob && blob.pathname);
  return {
    pathname: (blob && blob.pathname) || '',
    filename: info.filename || 'file-tanpa-nama',
    uploader: info.uploader || '',
    size: Number((blob && blob.size) || 0),
    uploadedAt: (blob && blob.uploadedAt) || null,
    contentType: (blob && blob.contentType) || '',
    url: (blob && blob.url) || '',
    downloadUrl: downloadUrl(blob),
  };
}

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    send(res, 405, { error: 'Metode tidak didukung.' });
    return;
  }

  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    send(res, 500, {
      error: 'Blob store belum tersambung. Tambahkan env BLOB_READ_WRITE_TOKEN dulu ya.',
      files: [],
    });
    return;
  }

  try {
    const result = await list({ limit: MAX_LIST, token: process.env.BLOB_READ_WRITE_TOKEN });
    const blobs = (result && result.blobs) || [];
    const files = blobs
      .map(toPublic)
      .sort((a, b) => {
        const ta = a.uploadedAt ? Date.parse(a.uploadedAt) : 0;
        const tb = b.uploadedAt ? Date.parse(b.uploadedAt) : 0;
        return tb - ta;
      });
    send(res, 200, { files: files, count: files.length });
  } catch (err) {
    send(res, 500, {
      error: 'Gagal baca daftar file dari Blob: ' + (err && err.message ? err.message : 'error tak dikenal'),
      files: [],
    });
  }
}
