const { read } = require('./_auth');
module.exports = (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const x = read(req);
  if (!x) return res.status(401).json({ ok: false });
  return res.status(200).json({ ok: true, u: x.u, n: x.n });
};
