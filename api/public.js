const crypto = require('crypto');
const { put } = require('@vercel/blob');
const { loadUsers } = require('./_auth');
const { day, loadState, saveState, pushTo, loadBiz, saveBiz, TECH_NAMES } = require('./_ops');
const MY = 'https://api.moyasar.com/v1';
const myAuth = () => 'Basic ' + Buffer.from(process.env.MOYASAR_SECRET + ':').toString('base64');
const gross = i => Math.round(i.a * 1.15 * 100) / 100;
const admList = async () => (await loadUsers()).filter(x => (x.r || 'admin') === 'admin' && !x.off).map(x => x.u);
const first = n => n ? { ar: String(n.ar || '').split(' ')[0], en: String(n.en || '').split(' ')[0] } : null;
// portal: everything a client may see about his own contract (looked up by his private link token)
function clientOf(bz, k) { return k && k.length >= 16 && bz.doc ? (bz.doc.clients || []).find(c => c.tok === k) : null; }
function jobsOf(bz, st, c) {
  const ids = new Set((bz.doc.elevators || []).filter(e => e.c === c.id).map(e => e.id));
  return st.jobs.filter(j => (j.c && j.c.ar === c.ar) || (j.elev || []).some(x => ids.has(x)));
}
async function myCheck(bz, inv) {
  if (!process.env.MOYASAR_SECRET || !inv.my) return false;
  const r = await fetch(MY + '/invoices/' + encodeURIComponent(inv.my), { headers: { Authorization: myAuth() } });
  if (!r.ok) return false;
  const m = await r.json();
  if (m.status === 'paid' && Math.round(gross(inv) * 100) === +m.amount && inv.st !== 'paid') { inv.st = 'paid'; inv.paidAt = new Date().toISOString(); inv.payBy = 'online'; return true; }
  return false;
}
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
  if (req.method === 'GET' && req.query.a === 'qr') {
    const bz = await loadBiz(), k = String(req.query.k || '');
    const e = bz.doc && k.length >= 6 && (bz.doc.elevators || []).find(x => x.qr === k);
    if (!e) return res.status(404).json({ ok: false });
    const c = (bz.doc.clients || []).find(x => x.id === e.c) || {};
    return res.json({ ok: true, code: e.id, bld: { ar: c.ar || '', en: c.en || '' } });
  }
  if (req.method === 'GET' && req.query.a === 'rinfo') {
    const k = String(req.query.k || ''), j = k.length >= 12 && st.jobs.find(x => x.rt === k);
    if (!j) return res.status(404).json({ ok: false });
    const us = (await loadUsers()).find(y => y.u === j.tech);
    return res.json({ ok: true, bld: j.c, date: j.date, tech: first(us ? us.n : TECH_NAMES[j.tech]), rated: !!j.rating, rating: j.rating || null });
  }
  if (req.method === 'GET' && req.query.a === 'portal') {
    const bz = await loadBiz(), k = String(req.query.k || ''), c = clientOf(bz, k);
    if (!c) return res.status(404).json({ ok: false });
    const users = await loadUsers();
    const tn = u => { const x = users.find(y => y.u === u); return first(x ? x.n : TECH_NAMES[u]) || { ar: '', en: '' }; };
    const J = jobsOf(bz, st, c).slice(-60).reverse().map(j => ({ id: j.id, date: j.date, time: j.time, kind: j.kind, status: j.status, elev: j.elev, tech: tn(j.tech), ev: j.ev.filter(e => e.t !== 'note' || e.text).map(e => ({ t: e.t, at: e.at, text: e.text || '', sn: e.sn || '' })), photos: j.photos.map(p => ({ k: p.k, p: p.p })), rt: j.status === 'done' ? j.rt || null : null, rating: j.rating || null }));
    const inv = (bz.doc.invoices || []).filter(i => i.c === c.id).slice(-24).reverse().map(i => ({ no: i.no, m: i.m, a: i.a, st: i.st, claim: i.claim || null }));
    const el = (bz.doc.elevators || []).filter(e => e.c === c.id).map(e => ({ id: e.id, brand: e.brand, floors: e.floors, cert: e.cert, st: e.st, qr: e.qr || null }));
    // parts waiting for the client's approval (and the ones he already answered), with the technician's photo when there is one
    const ids = new Set(el.map(e => e.id));
    const Q = (st.parts || []).filter(p => p.q && ((p.b && p.b.ar === c.ar) || (p.elev || []).some(x => ids.has(x)))).slice(-30).reverse().map(p => {
      const j = st.jobs.find(x => x.id === p.job), ph = j && (j.photos || []).filter(x => x.k === 'before').slice(-1)[0];
      return { id: p.id, part: p.part, qty: p.qty, unit: p.q.unit, net: p.q.net, note: p.q.note || '', st: p.q.st, at: p.q.at, dec: p.q.dec || null, elev: p.elev || [], photo: ph ? ph.p : null, tech: j ? tn(j.tech) : null, inv: p.q.inv || null };
    });
    return res.json({ ok: true, client: { ar: c.ar, en: c.en, ct: c.ct, n: c.n, start: c.start, end: c.end, fee: c.fee || null }, fees: bz.doc.fee || null, elevators: el, jobs: J, invoices: inv, quotes: Q, pay: !!process.env.MOYASAR_SECRET, bank: bz.doc.bank || null });
  }
  if (req.method !== 'POST') return res.status(405).json({ ok: false });
  if (req.query.a === 'paycb') { // Moyasar callback: never trusted, the invoice is re-read from Moyasar with the secret key
    const bz = await loadBiz(); let n = 0;
    if (bz.doc) for (const i of (bz.doc.invoices || []).filter(x => x.my && x.st !== 'paid')) if (await myCheck(bz, i)) n++;
    if (n) { await saveBiz(bz); await pushTo(st, await admList(), { title: 'دفع إلكتروني ✔', body: `تم سداد ${n} فاتورة أونلاين`, url: '/admin#finance' }); await saveState(st); }
    return res.json({ ok: true });
  }
  const o = req.headers.origin; try { if (o && new URL(o).host !== req.headers.host) return res.status(403).json({ ok: false }); } catch { return res.status(403).json({ ok: false }); }
  const b = req.body || {};
  if (b.website) return res.json({ ok: true, id: 'T-0000' }); // honeypot: silently drop bots
  const ip = crypto.createHash('sha256').update(String(req.headers['x-forwarded-for'] || '').split(',')[0] + (process.env.SESSION_SECRET || '')).digest('hex').slice(0, 16);
  const nowMs = Date.now();
  for (const k in st.rl) { st.rl[k] = st.rl[k].filter(t => nowMs - t < 3600e3); if (!st.rl[k].length) delete st.rl[k]; }
  if ((st.rl[ip] || []).length >= 8) return res.status(429).json({ ok: false, e: 'rate' });
  if (b.a === 'pq') { // the client approves or declines a part from his portal
    st.rl[ip] = (st.rl[ip] || []).concat([nowMs]);
    const bz = await loadBiz(), c = clientOf(bz, String(b.k || ''));
    if (!c) return res.status(404).json({ ok: false });
    const ids = new Set((bz.doc.elevators || []).filter(e => e.c === c.id).map(e => e.id));
    const pr = (st.parts || []).find(p => p.id === b.id && p.q && ((p.b && p.b.ar === c.ar) || (p.elev || []).some(x => ids.has(x))));
    if (!pr) return res.status(404).json({ ok: false });
    if (pr.q.st !== 'pending') return res.status(409).json({ ok: false, e: 'done', st: pr.q.st });
    const ok = b.ok === true, at = new Date().toISOString();
    pr.q.st = ok ? 'approved' : 'declined'; pr.q.dec = at; pr.q.why = clean(b.note, 300);
    if (ok && pr.status === 'requested') { pr.status = 'approved'; }
    pr.log.push({ s: ok ? 'client_ok' : 'client_no', at, by: 'client' });
    const body = `${c.ar}: ${ok ? 'وافق على' : 'رفض'} ${pr.part.ar} × ${pr.qty} (${pr.q.net} ر.س + الضريبة)${pr.q.why ? ' — ' + pr.q.why : ''}`;
    await pushTo(st, (await admList()).concat(pr.by ? [pr.by] : []), { title: ok ? 'العميل وافق على القطعة ✔' : 'العميل رفض القطعة', body, url: '/admin#ops' });
    await saveState(st);
    return res.json({ ok: true, st: pr.q.st });
  }
  if (['rate', 'pay', 'paid', 'paycheck'].includes(b.a)) {
    st.rl[ip] = (st.rl[ip] || []).concat([nowMs]);
    if (b.a === 'rate') {
      const k = String(b.k || ''), j = k.length >= 12 && st.jobs.find(x => x.rt === k);
      if (!j) return res.status(404).json({ ok: false });
      if (j.rating) return res.status(409).json({ ok: false, e: 'done' });
      const s5 = Math.max(1, Math.min(5, Math.round(+b.s || 0)));
      j.rating = { s: s5, text: clean(b.text, 400), at: new Date().toISOString() };
      st.ratings = (st.ratings || []).concat([{ u: j.tech, s: s5, job: j.id, bld: j.c.ar, text: j.rating.text, at: j.rating.at }]).slice(-1000);
      await pushTo(st, await admList(), { title: s5 >= 4 ? 'تقييم جديد ⭐' : 'تقييم منخفض ⚠', body: `${'⭐'.repeat(s5)} — ${j.c.ar}${j.rating.text ? ': ' + j.rating.text.slice(0, 60) : ''}`, url: '/admin#ops' });
      await saveState(st);
      return res.json({ ok: true });
    }
    const bz = await loadBiz(), c = clientOf(bz, String(b.k || ''));
    if (!c) return res.status(404).json({ ok: false });
    const inv = (bz.doc.invoices || []).find(i => i.no === b.no && i.c === c.id);
    if (!inv) return res.status(404).json({ ok: false });
    await saveState(st);
    if (b.a === 'paycheck') { const ok = await myCheck(bz, inv); if (ok) { await saveBiz(bz); await pushTo(st, await admList(), { title: 'دفع إلكتروني ✔', body: `${c.ar} — ${inv.no} · ${gross(inv)} ر.س`, url: '/admin#finance' }); await saveState(st); } return res.json({ ok: true, st: inv.st }); }
    if (inv.st === 'paid') return res.json({ ok: true, st: 'paid' });
    if (b.a === 'paid') { // client says he transferred by bank — management confirms manually
      inv.claim = new Date().toISOString(); await saveBiz(bz);
      await pushTo(st, await admList(), { title: 'إشعار تحويل بنكي', body: `${c.ar} يقول إنه حوّل ${inv.no} — ${gross(inv)} ر.س`, url: '/admin#finance' }); await saveState(st);
      return res.json({ ok: true });
    }
    if (!process.env.MOYASAR_SECRET) return res.status(400).json({ ok: false, e: 'nopay' });
    const origin = 'https://' + req.headers.host;
    const r = await fetch(MY + '/invoices', { method: 'POST', headers: { Authorization: myAuth(), 'Content-Type': 'application/json' }, body: JSON.stringify({ amount: Math.round(gross(inv) * 100), currency: 'SAR', description: `فاتورة ${inv.no} — المصاعد البلاتينية`, callback_url: origin + '/api/public?a=paycb', success_url: origin + '/p/' + c.tok + '?paid=' + inv.no, back_url: origin + '/p/' + c.tok }) });
    const m = await r.json().catch(() => ({}));
    if (!r.ok || !m.url) return res.status(502).json({ ok: false, e: 'gw' });
    inv.my = m.id; await saveBiz(bz);
    return res.json({ ok: true, url: m.url });
  }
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
    const ld = { id: 'L-' + String(st.lseq).padStart(4, '0'), name, phone, btype: clean(b.btype, 40), svc: clean(b.svc, 40), n: Math.min(999, Math.max(1, +toEn(b.n) || 1)), date: clean(b.date, 12), det: clean(b.det, 300), at: new Date().toISOString(), st: 'new' };
    st.leads.push(ld);
    st.leads = st.leads.slice(-500);
    await pushTo(st, admins, { title: 'طلب عرض سعر جديد', body: `${name} — ${ld.svc} · ${ld.n} مصاعد`, url: '/admin#leads' });
    await saveState(st);
    return res.json({ ok: true, id: ld.id });
  }
  return res.status(400).json({ ok: false });
};
