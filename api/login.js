const { make, check, cookie, sameOrigin } = require('./_auth');
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false });
  if (!sameOrigin(req)) return res.status(403).json({ ok: false });
  const { u, p, r } = req.body || {};
  const x = await check(u, p);
  if (!x) { await new Promise(ok => setTimeout(ok, 900)); return res.status(401).json({ ok: false }); }
  if (x.must) {
    res.setHeader('Set-Cookie', cookie(make(x.u, 15, true), 900));
    return res.status(200).json({ ok: true, must: true, u: x.u, n: x.n, r: x.r || 'admin' });
  }
  const days = r ? 30 : 1;
  res.setHeader('Set-Cookie', cookie(make(x.u, days * 1440), r ? days * 86400 : null));
  return res.status(200).json({ ok: true, u: x.u, n: x.n, r: x.r || 'admin' });
};
