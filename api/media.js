const { get } = require('@vercel/blob');
module.exports = async (req, res) => {
  const p = String(req.query.p || '');
  if (!/^site\/img-\d+-[a-z0-9]+\.jpg$/.test(p)) return res.status(400).end();
  const g = await get(p, { access: 'private' });
  if (!g || g.statusCode !== 200) return res.status(404).end();
  res.setHeader('Content-Type', 'image/jpeg');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(Buffer.from(await new Response(g.stream).arrayBuffer()));
};
