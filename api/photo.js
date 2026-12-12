const { read } = require('./_auth');
const { get } = require('@vercel/blob');
const { loadBiz, loadState } = require('./_ops');
const RE = /^photos\/[A-Za-z0-9-]+\/(before|after|sign)-\d+\.jpg$/;
// Staff see any job photo; a client with a portal link (k) sees only photos of his own buildings' visits.
module.exports = async (req, res) => {
  const p = String(req.query.p || '');
  if (!RE.test(p)) return res.status(400).end();
  const s = await read(req);
  if (!s || s.c) {
    const k = String(req.query.k || '');
    if (k.length < 16) return res.status(401).end();
    const bz = await loadBiz();
    const c = bz.doc && (bz.doc.clients || []).find(x => x.tok === k);
    if (!c) return res.status(401).end();
    const st = await loadState();
    const ids = new Set((bz.doc.elevators || []).filter(e => e.c === c.id).map(e => e.id));
    const ok = st.jobs.some(j => (j.c && j.c.ar === c.ar || (j.elev || []).some(x => ids.has(x))) && j.photos.some(ph => ph.p === p));
    if (!ok) return res.status(403).end();
  }
  const g = await get(p, { access: 'private' });
  if (!g || g.statusCode !== 200) return res.status(404).end();
  res.setHeader('Content-Type', 'image/jpeg');
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(Buffer.from(await new Response(g.stream).arrayBuffer()));
};
