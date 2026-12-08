/**
 * POST /api/logout
 * Menghapus cookie sesi (token ikut hilang karena cookie dihapus).
 */
function isSecure(req) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  return proto === 'https';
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

export default function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    send(res, 405, { error: 'Metode tidak didukung. Pakai POST ya.' });
    return;
  }

  const parts = [
    'dd_session=',
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ];
  if (isSecure(req)) parts.push('Secure');

  send(res, 200, { ok: true }, { 'Set-Cookie': parts.join('; ') });
}
