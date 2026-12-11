const crypto = require('crypto');
const { get, put, list } = require('@vercel/blob');
const SECRET = process.env.SESSION_SECRET || '';
const PREFIX = 'auth/users-';
const seed = () => { try { return JSON.parse(process.env.ADMIN_USERS || '[]'); } catch { return []; } };
// Each save is a new file (never served stale from cache); the newest file wins.
// A seed user with a higher "rev" than the stored one replaces it (admin reset).
async function loadUsers() {
  const sd = seed();
  let stored = [];
  try {
    let cursor, all = [];
    do { const r = await list({ prefix: PREFIX, cursor, limit: 1000 }); all = all.concat(r.blobs); cursor = r.hasMore ? r.cursor : null; } while (cursor);
    if (all.length) {
      const latest = all.sort((a, b) => a.pathname < b.pathname ? 1 : -1)[0];
      const g = await get(latest.pathname, { access: 'private' });
      if (g && g.statusCode === 200) stored = JSON.parse(await new Response(g.stream).text());
    }
  } catch (e) { stored = []; }
  const out = stored.slice();
  for (const s of sd) {
    const i = out.findIndex(x => x.u === s.u);
    if (i < 0) out.push(s); else if ((s.rev || 0) > (out[i].rev || 0)) out[i] = s;
  }
  return out;
}
async function saveUsers(users) {
  const name = PREFIX + String(Date.now()).padStart(15, '0') + '.json';
  await put(name, JSON.stringify(users), { access: 'private', addRandomSuffix: false, contentType: 'application/json', cacheControlMaxAge: 60 });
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
  return user && !user.off ? { user, c: !!d.c, users } : null;
}
const hash = (pw, salt) => crypto.scryptSync(String(pw), salt, 32).toString('hex');
async function check(u, pw) {
  const users = await loadUsers();
  const x = users.find(y => y.u === String(u || '').trim().toLowerCase());
  if (!x || x.off) return null;
  const h = Buffer.from(hash(pw || '', x.s), 'hex'), t = Buffer.from(x.h, 'hex');
  return t.length === h.length && crypto.timingSafeEqual(t, h) ? x : null;
}
const cookie = (v, maxAge) => `pe_s=${v}; Path=/; HttpOnly; Secure; SameSite=Strict${maxAge != null ? '; Max-Age=' + maxAge : ''}`;
const sameOrigin = (req) => { const o = req.headers.origin; try { return !o || new URL(o).host === req.headers.host; } catch { return false; } };
module.exports = { make, read, check, cookie, hash, saveUsers, sameOrigin, loadUsers };
