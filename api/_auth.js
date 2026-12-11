const crypto = require('crypto');
const SECRET = process.env.SESSION_SECRET || '';
const users = () => { try { return JSON.parse(process.env.ADMIN_USERS || '[]'); } catch { return []; } };
const sign = (data) => crypto.createHmac('sha256', SECRET).update(data).digest('base64url');
const make = (u, days) => {
  const p = Buffer.from(JSON.stringify({ u, exp: Date.now() + days * 864e5 })).toString('base64url');
  return p + '.' + sign(p);
};
const read = (req) => {
  const m = (req.headers.cookie || '').match(/(?:^|;\s*)pe_s=([^;]+)/);
  if (!m || !SECRET) return null;
  const [p, s] = m[1].split('.');
  if (!p || !s) return null;
  const a = Buffer.from(sign(p)), b = Buffer.from(s);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try { const d = JSON.parse(Buffer.from(p, 'base64url').toString()); if (d.exp < Date.now()) return null; return users().find(x => x.u === d.u) || null; } catch { return null; }
};
const check = (u, pw) => {
  const x = users().find(y => y.u === String(u || '').trim().toLowerCase());
  if (!x) return null;
  const h = crypto.scryptSync(String(pw || ''), x.s, 32);
  const t = Buffer.from(x.h, 'hex');
  return t.length === h.length && crypto.timingSafeEqual(t, h) ? x : null;
};
const cookie = (v, maxAge) => `pe_s=${v}; Path=/; HttpOnly; Secure; SameSite=Strict${maxAge != null ? '; Max-Age=' + maxAge : ''}`;
module.exports = { make, read, check, cookie };
