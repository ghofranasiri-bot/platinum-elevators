const crypto = require('crypto');
const { read, hash, saveUsers, sameOrigin } = require('./_auth');
const pub = x => ({ u: x.u, n: x.n, r: x.r || 'admin', must: !!x.must, off: !!x.off });
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const s = await read(req);
  if (!s || s.c) return res.status(401).json({ ok: false });
  if ((s.user.r || 'admin') !== 'admin') return res.status(403).json({ ok: false });
  let users = s.users;
  if (req.method === 'GET') return res.json({ ok: true, users: users.map(pub) });
  if (req.method !== 'POST' || !sameOrigin(req)) return res.status(405).json({ ok: false });
  const b = req.body || {};
  const u = String(b.u || '').trim().toLowerCase();
  const x = users.find(y => y.u === u);
  const setPw = (o, pw) => { const salt = crypto.randomBytes(16).toString('hex'); o.s = salt; o.h = hash(pw, salt); o.must = true; };
  const nm = () => ({ ar: String(b.nar || '').trim().slice(0, 60), en: String(b.nen || b.nar || '').trim().slice(0, 60) });
  const role = b.r === 'admin' ? 'admin' : 'tech';
  if (b.a === 'create') {
    if (!/^[a-z][a-z0-9._-]{2,30}$/.test(u)) return res.status(400).json({ ok: false, e: 'user' });
    if (x && !x.off) return res.status(409).json({ ok: false, e: 'exists' });
    if (String(b.pw || '').length < 4) return res.status(400).json({ ok: false, e: 'pw' });
    if (!nm().ar) return res.status(400).json({ ok: false, e: 'name' });
    const o = { u, n: nm(), r: role, rev: x ? x.rev : 0 };
    setPw(o, String(b.pw));
    users = users.filter(y => y.u !== u).concat([o]);
  } else {
    if (!x) return res.status(404).json({ ok: false });
    if (b.a === 'reset') { if (String(b.pw || '').length < 4) return res.status(400).json({ ok: false, e: 'pw' }); setPw(x, String(b.pw)); x.off = false; }
    else if (b.a === 'toggle') { if (u === s.user.u) return res.status(400).json({ ok: false, e: 'self' }); x.off = !x.off; }
    else if (b.a === 'edit') { if (nm().ar) x.n = nm(); if (u !== s.user.u) x.r = role; }
    else return res.status(400).json({ ok: false });
  }
  await saveUsers(users);
  return res.json({ ok: true, users: users.map(pub) });
};
