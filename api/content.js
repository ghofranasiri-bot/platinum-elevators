const { get, put, list, del } = require('@vercel/blob');
const { read, sameOrigin } = require('./_auth');
const PREFIX = 'site/content-';
async function latest() {
  let cursor, all = [];
  do { const r = await list({ prefix: PREFIX, cursor, limit: 1000 }); all = all.concat(r.blobs); cursor = r.hasMore ? r.cursor : null; } while (cursor);
  if (!all.length) return { data: null, old: [] };
  all.sort((a, b) => a.pathname < b.pathname ? 1 : -1);
  const g = await get(all[0].pathname, { access: 'private' });
  const data = g && g.statusCode === 200 ? JSON.parse(await new Response(g.stream).text()) : null;
  return { data, old: all.slice(20).map(b => b.url) };
}
module.exports = async (req, res) => {
  if (req.method === 'GET') {
    try { const { data } = await latest(); res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=20, stale-while-revalidate=60'); return res.json({ ok: true, content: data }); }
    catch (e) { return res.json({ ok: true, content: null }); }
  }
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST' || !sameOrigin(req)) return res.status(405).json({ ok: false });
  const s = await read(req);
  if (!s || s.c || (s.user.r || 'admin') !== 'admin') return res.status(401).json({ ok: false });
  const b = req.body || {};
  if (b.a === 'img') {
    const m = String(b.data || '').match(/^data:image\/jpeg;base64,(.+)$/);
    if (!m) return res.status(400).json({ ok: false });
    const buf = Buffer.from(m[1], 'base64');
    if (buf.length > 3e6) return res.status(413).json({ ok: false });
    const p = `site/img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
    await put(p, buf, { access: 'private', addRandomSuffix: false, contentType: 'image/jpeg' });
    return res.json({ ok: true, p });
  }
  if (b.a === 'save') {
    const txt = JSON.stringify(b.content || {});
    if (txt.length > 300000) return res.status(413).json({ ok: false });
    const { old } = await latest();
    await put(PREFIX + String(Date.now()).padStart(15, '0') + '.json', txt, { access: 'private', addRandomSuffix: false, contentType: 'application/json', cacheControlMaxAge: 60 });
    if (old.length) { try { await del(old); } catch (e) { } }
    return res.json({ ok: true });
  }
  return res.status(400).json({ ok: false });
};
