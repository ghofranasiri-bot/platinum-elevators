const crypto = require('crypto');
const { get, put } = require('@vercel/blob');
const SECRET = process.env.SESSION_SECRET || '';
const PATH = 'auth/users.json';
const seed = () => { try { return JSON.parse(process.env.ADMIN_USERS || '[]'); } catch { return []; } };
async function loadUsers() {
  try {
    const r = await get(PATH, { access: 'private' });
    if (r && r.statusCode === 200) return JSON.parse(await new Response(r.stream).text());
  } catch (e) { /* fall back to seed */ }
  return seed();
}
async function saveUsers(list) {
  await put(PATH, JSON.stringify(list), { access: 'private', allowOverwrite: true, addRandomSuffix: false, contentType: 'application/json' });
}
const sign = (d) => crypto.createHmac('sha256', SECRET).update(d).digest('base64url');
const make = (u, mins, c) => {
  const p = Buffer.from(JSON.stringify({ u, exp: Date.now() + mins * 60000, c: c ? 1 : 0 })).toString('base64url');
  return p + '.' + sign(p);
};
async function read(req) {
  const m = (req.headers.cookie || '').match(/(?:^|;\s*)pe_s=([^;]+)/);
  if (!m || !SECRET) return null;
  const [p, s] = m[1].split('.');
  if (!p || !s) return null;
  const a = Buffer.from(sign(p)), b = Buffer.from(s);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let d; try { d = JSON.parse(Buffer.from(p, 'base64url').toString()); } catch { return null; }
  if (d.exp < Date.now()) return null;
  const users = await loadUsers();
  const user = users.find(x => x.u === d.u);
  return user ? { user, c: !!d.c, users } : null;
}
const hash = (pw, salt) => crypto.scryptSync(String(pw), salt, 32).toString('hex');
async function check(u, pw) {
  const users = await loadUsers();
  const x = users.find(y => y.u === String(u || '').trim().toLowerCase());
  if (!x) return null;
  const h = Buffer.from(hash(pw || '', x.s), 'hex'), t = Buffer.from(x.h, 'hex');
  return t.length === h.length && crypto.timingSafeEqual(t, h) ? x : null;
}
const cookie = (v, maxAge) => `pe_s=${v}; Path=/; HttpOnly; Secure; SameSite=Strict${maxAge != null ? '; Max-Age=' + maxAge : ''}`;
const sameOrigin = (req) => { const o = req.headers.origin; try { return !o || new URL(o).host === req.headers.host; } catch { return false; } };
module.exports = { make, read, check, cookie, hash, saveUsers, sameOrigin };
