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
/* ---- catalogue: what the owner changed, product by product, laid over the built-in products ----
   it[id] holds only the fields he changed; a product is never removed from the file, only marked (del), so it can be
   brought back. Every change re-reads the newest file and touches one product: an old tab can never wipe the others. */
const CATP = 'site/cat-';
async function loadCat() { // throws when the store cannot be read, so nothing is ever written over data that was not seen
  let cursor, all = [];
  do { const r = await list({ prefix: CATP, cursor, limit: 1000 }); all = all.concat(r.blobs); cursor = r.hasMore ? r.cursor : null; } while (cursor);
  if (!all.length) return { doc: { ver: 0, kinds: {}, it: {} }, old: [] };
  all.sort((a, b) => a.pathname < b.pathname ? 1 : -1);
  const g = await get(all[0].pathname, { access: 'private' });
  if (!g || g.statusCode !== 200) throw new Error('cat');
  const doc = JSON.parse(await new Response(g.stream).text());
  doc.kinds = doc.kinds || {}; doc.it = doc.it || {};
  return { doc, old: all.slice(60).map(b => b.url) };
}
const SECT = ['mech', 'cab', 'doors', 'ddec', 'ceil', 'hand', 'floor', 'cop', 'spare']; // the built-in sections
const KIND = /^[a-z][a-z0-9]{1,15}$/, BUILTIN = /^[a-z]{2,8}:[A-Za-z]{1,4}-\d{2,3}$/, NEW = /^n[a-z0-9]{6,20}$/;
const IMG = p => /^site\/img-\d+-[a-z0-9]+\.jpg$/.test(p) || /^\/img\/[a-z]+\/[a-z0-9-]+\.jpg$/.test(p);
const MAX = { code: 24, ar: 120, en: 120, dar: 1500, den: 1500 };
function fields(f) { // only what was sent is changed
  const o = {};
  for (const k in MAX) if (typeof f[k] === 'string') o[k] = f[k].trim().slice(0, MAX[k]);
  if (typeof f.k === 'string') { if (!KIND.test(f.k)) return null; o.k = f.k; }
  if (typeof f.off === 'boolean') o.off = f.off;
  if (Array.isArray(f.imgs)) { if (f.imgs.length > 10 || !f.imgs.every(p => typeof p === 'string' && IMG(p))) return null; o.imgs = f.imgs; }
  return o;
}
async function catOp(b, by) {
  const { doc, old } = await loadCat(), at = new Date().toISOString(), rnd = () => require('crypto').randomBytes(6).toString('hex');
  let ids;
  if (b.op === 'set') {
    const id = String(b.id || ''), f = fields(b.f || {});
    if (!f || !(BUILTIN.test(id) || (NEW.test(id) && doc.it[id]))) return null;
    doc.it[id] = { ...(doc.it[id] || {}), ...f, at, by }; ids = [id];
  } else if (b.op === 'add') {
    const L = Array.isArray(b.items) ? b.items.slice(0, 30).map(x => fields(x || {})) : [];
    if (!L.length || L.some(f => !f || !f.k || !(f.ar || f.en || (f.imgs || []).length))) return null;
    ids = L.map((f, i) => { const id = 'n' + Date.now().toString(36) + String(i).padStart(2, '0') + rnd().slice(0, 4); doc.it[id] = { ...f, n: Date.now() + i, at, by }; return id; });
  } else if (b.op === 'del' || b.op === 'res') {
    const id = String(b.id || ''); if (!(BUILTIN.test(id) || doc.it[id])) return null;
    doc.it[id] = { ...(doc.it[id] || {}), at, by }; if (b.op === 'del') doc.it[id].del = at; else delete doc.it[id].del; ids = [id];
  } else if (b.op === 'kind') {
    const ar = String(b.ar || '').trim().slice(0, 50); if (ar.length < 2) return null;
    const had = Object.keys(doc.kinds).find(k => doc.kinds[k].ar === ar && !doc.kinds[k].del); if (had) return { cat: doc, ids: [had] };
    const id = 'x' + rnd().slice(0, 8); doc.kinds[id] = { ar, en: String(b.en || '').trim().slice(0, 50) || ar }; ids = [id];
  } else if (b.op === 'kset') { // a section: rename, delete (its products stay, hidden with it) or bring back
    const id = String(b.id || ''); if (!SECT.includes(id) && !(/^x[a-f0-9]{8}$/.test(id) && doc.kinds[id])) return null;
    const x = { ...(doc.kinds[id] || {}) };
    for (const l of ['ar', 'en']) if (typeof b[l] === 'string') { const v = b[l].trim().slice(0, 50); if (v.length < 2) return null; x[l] = v; }
    if (b.del === true) x.del = at; else if (b.del === false) delete x.del;
    doc.kinds[id] = x; ids = [id];
  } else if (b.op === 'ksort') {
    if (!Array.isArray(b.order) || b.order.length > 200 || !b.order.every(k => SECT.includes(k) || (/^x[a-f0-9]{8}$/.test(k) && doc.kinds[k]))) return null;
    doc.korder = [...new Set(b.order)]; ids = [];
  } else return null;
  doc.ver = (doc.ver || 0) + 1; doc.at = at;
  const txt = JSON.stringify(doc); if (txt.length > 1.5e6) return null;
  await put(CATP + String(Date.now()).padStart(15, '0') + '-' + rnd() + '.json', txt, { access: 'private', addRandomSuffix: false, contentType: 'application/json', cacheControlMaxAge: 60 });
  if (old.length) { try { await del(old); } catch (e) { } }
  return { cat: doc, ids };
}
// visitors get only what shows on the page: no deleted or hidden details, no names of staff
const publicCat = d => ({ kinds: d.kinds, korder: d.korder, it: Object.fromEntries(Object.entries(d.it).map(([id, x]) => { if (x.del || x.off) return [id, { off: true }]; const { at, by, ...o } = x; return [id, o]; }).filter(([id, x]) => !(x.off && id[0] === 'n'))) });
module.exports = async (req, res) => {
  if (req.method === 'GET') {
    if (req.query && req.query.a === 'cat') { // the admin's own view: always fresh, with the deleted ones
      res.setHeader('Cache-Control', 'no-store');
      const s = await read(req);
      if (!s || s.c || (s.user.r || 'admin') !== 'admin') return res.status(401).json({ ok: false });
      try { return res.json({ ok: true, cat: (await loadCat()).doc }); } catch (e) { return res.status(503).json({ ok: false }); }
    }
    const [c, k] = await Promise.allSettled([latest(), loadCat()]);
    if (c.status === 'fulfilled' && k.status === 'fulfilled') res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=20, stale-while-revalidate=60');
    else res.setHeader('Cache-Control', 'no-store');
    return res.json({ ok: true, content: c.status === 'fulfilled' ? c.value.data : null, cat: k.status === 'fulfilled' ? publicCat(k.value.doc) : null });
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
    if (buf.length < 100 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) return res.status(400).json({ ok: false }); // a real JPEG only
    const p = `site/img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
    await put(p, buf, { access: 'private', addRandomSuffix: false, contentType: 'image/jpeg' });
    return res.json({ ok: true, p });
  }
  if (b.a === 'cat') {
    try { const r = await catOp(b, s.user.u); return r ? res.json({ ok: true, ...r }) : res.status(400).json({ ok: false }); }
    catch (e) { return res.status(503).json({ ok: false }); }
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
