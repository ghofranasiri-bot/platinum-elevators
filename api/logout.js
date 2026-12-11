const { cookie } = require('./_auth');
module.exports = (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Set-Cookie', cookie('', 0));
  return res.status(200).json({ ok: true });
};
