const crypto = require('crypto');
const { read, hash, saveUsers, make, cookie, sameOrigin } = require('./_auth');
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false });
  if (!sameOrigin(req)) return res.status(403).json({ ok: false });
  const s = await read(req);
  if (!s) return res.status(401).json({ ok: false, e: 'auth' });
  const { np, r } = req.body || {};
  const pw = String(np || '');
  if (pw.length < 6) return res.status(400).json({ ok: false, e: 'short' });
  if (hash(pw, s.user.s) === s.user.h) return res.status(400).json({ ok: false, e: 'same' });
  const salt = crypto.randomBytes(16).toString('hex');
  const users = s.users.map(x => x.u === s.user.u ? { ...x, s: salt, h: hash(pw, salt), must: false } : x);
  try { await saveUsers(users); } catch (e) { return res.status(500).json({ ok: false, e: 'save' }); }
  const days = r ? 30 : 1;
  res.setHeader('Set-Cookie', cookie(make(s.user.u, days * 1440), r ? days * 86400 : null));
  return res.status(200).json({ ok: true, u: s.user.u, n: s.user.n, r: s.user.r || 'admin' });
};
