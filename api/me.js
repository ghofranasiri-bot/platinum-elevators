const { read } = require('./_auth');
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const s = await read(req);
  if (!s) return res.status(401).json({ ok: false });
  return res.status(200).json({ ok: true, must: s.c || !!s.user.must, u: s.user.u, n: s.user.n, r: s.user.r || 'admin' });
};
