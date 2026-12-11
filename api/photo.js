const { read } = require('./_auth');
const { get } = require('@vercel/blob');
module.exports = async (req, res) => {
  const s = await read(req);
  if (!s || s.c) return res.status(401).end();
  const p = String(req.query.p || '');
  if (!/^photos\/[A-Za-z0-9-]+\/(before|after)-\d+\.jpg$/.test(p)) return res.status(400).end();
  const g = await get(p, { access: 'private' });
  if (!g || g.statusCode !== 200) return res.status(404).end();
  res.setHeader('Content-Type', 'image/jpeg');
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(Buffer.from(await new Response(g.stream).arrayBuffer()));
};
