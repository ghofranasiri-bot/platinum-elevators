const crypto = require('crypto');
const { put } = require('@vercel/blob');
const { loadUsers } = require('./_auth');
const { day, loadState, saveState, pushTo } = require('./_ops');
const TYPES = { trap: { ar: 'شخص محتجز', en: 'Person trapped' }, stop: { ar: 'المصعد متوقف', en: 'Elevator stopped' }, door: { ar: 'عطل في الباب', en: 'Door fault' }, noise: { ar: 'صوت أو اهتزاز', en: 'Noise or vibration' }, btn: { ar: 'أزرار أو شاشة', en: 'Buttons or display' } };
const toEn = s => String(s || '').replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/[۰-۹]/g, c => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c));
const phoneOk = p => { const d = toEn(p).replace(/\D/g, '').replace(/^966/, '0'); return /^05\d{8}$/.test(d) ? d : null; };
const clean = (s, n) => String(s || '').replace(/[<>]/g, '').trim().slice(0, n);
const STATUS = j => !j ? 'new' : ({ pending: 'assigned', arrived: 'work', working: 'work', done: 'closed' }[j.status] || 'assigned');
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const st = await loadState();
  st.tickets = st.tickets || []; st.leads = st.leads || []; st.rl = st.rl || {};
  if (req.method === 'GET' && req.query.a === 'track') {
    const id = toEn(req.query.id).trim().toUpperCase();
    const tk = st.tickets.find(t => t.id === id);
    if (!tk) return res.status(404).json({ ok: false });
    const j = tk.job ? st.jobs.find(x => x.id === tk.job) : null;
    return res.json({ ok: true, id: tk.id, type: tk.type, code: tk.code, bld: tk.bld, at: tk.at, status: tk.closed ? 'closed' : STATUS(j), tech: j && tk.techN ? tk.techN.ar.split(' ')[0] : null, techEn: j && tk.techN ? tk.techN.en.split(' ')[0] : null });
  }
  if (req.method !== 'POST') return res.status(405).json({ ok: false });
  const o = req.headers.origin; try { if (o && new URL(o).host !== req.headers.host) return res.status(403).json({ ok: false }); } catch { return res.status(403).json({ ok: false }); }
  const b = req.body || {};
  if (b.website) return res.json({ ok: true, id: 'T-0000' }); // honeypot: silently drop bots
  const ip = crypto.createHash('sha256').update(String(req.headers['x-forwarded-for'] || '').split(',')[0] + (process.env.SESSION_SECRET || '')).digest('hex').slice(0, 16);
  const nowMs = Date.now();
  for (const k in st.rl) { st.rl[k] = st.rl[k].filter(t => nowMs - t < 3600e3); if (!st.rl[k].length) delete st.rl[k]; }
  if ((st.rl[ip] || []).length >= 8) return res.status(429).json({ ok: false, e: 'rate' });
  const phone = phoneOk(b.phone), name = clean(b.name, 60);
  if (!phone) return res.status(400).json({ ok: false, e: 'phone' });
  if (name.length < 2) return res.status(400).json({ ok: false, e: 'name' });
  st.rl[ip] = (st.rl[ip] || []).concat([nowMs]);
  const users = await loadUsers();
  const admins = users.filter(x => (x.r || 'admin') === 'admin' && !x.off).map(x => x.u);
  if (b.a === 'report') {
    const type = TYPES[b.type] ? b.type : 'stop';
    st.tseq = (st.tseq || 1100) + 1;
    const tk = { id: 'T-' + st.tseq, type, code: clean(toEn(b.code).toUpperCase(), 20), bld: clean(b.bld, 120), name, phone, note: clean(b.note, 500), at: new Date().toISOString(), photo: null, job: null };
    const m = String(b.photo || '').match(/^data:image\/jpeg;base64,(.+)$/);
    if (m) { const buf = Buffer.from(m[1], 'base64'); if (buf.length < 3e6) { const p = `photos/${tk.id}/before-${nowMs}.jpg`; await put(p, buf, { access: 'private', addRandomSuffix: false, contentType: 'image/jpeg' }); tk.photo = p; } }
    st.tickets.push(tk);
    st.tickets = st.tickets.slice(-500);
    await pushTo(st, admins, { title: type === 'trap' ? '🚨 بلاغ طارئ — شخص محتجز' : 'بلاغ عطل جديد', body: `${TYPES[type].ar} — ${tk.code || ''} ${tk.bld || ''} · ${tk.id}`, url: '/admin#tickets' });
    await saveState(st);
    return res.json({ ok: true, id: tk.id });
  }
  if (b.a === 'quote') {
    st.lseq = (st.lseq || 0) + 1;
    const ld = { id: 'L-' + String(st.lseq).padStart(4, '0'), name, phone, btype: clean(b.btype, 40), svc: clean(b.svc, 40), n: Math.min(999, Math.max(1, +toEn(b.n) || 1)), date: clean(b.date, 12), at: new Date().toISOString(), st: 'new' };
    st.leads.push(ld);
    st.leads = st.leads.slice(-500);
    await pushTo(st, admins, { title: 'طلب عرض سعر جديد', body: `${name} — ${ld.svc} · ${ld.n} مصاعد`, url: '/admin#leads' });
    await saveState(st);
    return res.json({ ok: true, id: ld.id });
  }
  return res.status(400).json({ ok: false });
};
