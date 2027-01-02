const { read, loadUsers, sameOrigin } = require('./_auth');
const { put } = require('@vercel/blob');
const { day, loadState, saveState, ensureToday, pushTo, PARTS, SUPS, TECH_NAMES, loadBiz, saveBiz, tok } = require('./_ops');
const ZT = require('./_zatca');
const MNA = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const now = () => new Date().toISOString();
// the invoice line ZATCA receives: a parts invoice keeps its own text, a prepaid invoice names its months
const lineName = (inv, n, pre) => { if (inv.desc) return ((pre || '') + String(inv.desc)).slice(0, 200); const m = new Date(inv.m); return `${pre || ''}عقد صيانة مصاعد — ${+inv.pre > 1 ? `${+inv.pre} شهر من ${MNA[m.getMonth()]} ${m.getFullYear()}` : `${MNA[m.getMonth()]} ${m.getFullYear()}`} (${n} مصعد)`; };
// the buyer ZATCA gets: a business (VAT number, or a 10-digit commercial registration when it is not VAT-registered) has a full tax invoice
const buyerOf = c => { const cr = /^\d{10}$/.test(c.cr || '') ? c.cr : null; return c.vat || cr ? { name: c.legal || c.ar, vat: c.vat || null, crn: c.vat ? null : cr, street: c.street, bno: c.bno, district: c.district, city: c.city || 'جدة', zip: c.zip } : null; };
const badBuyer = b => b && !(b.street && /^\d{4}$/.test(b.bno || '') && /^\d{5}$/.test(b.zip || '') && b.district);
const xmlPath = (no, icv) => `zatca/inv/${no}-${String(icv).padStart(8, '0')}.xml`;
const putXml = (no, icv, xml) => put(xmlPath(no, icv), xml, { access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/xml' });
const readXml = async no => { const { list, get } = require('@vercel/blob'), l = await list({ prefix: 'zatca/inv/' + no + '-' }); if (!l.blobs.length) return null; const last = l.blobs.sort((x, y) => x.pathname < y.pathname ? 1 : -1)[0], g = await get(last.pathname, { access: 'private' }); return new Response(g.stream).text(); };
const qrOf = (xml, qr) => { const m = xml.match(/<cbc:ID>QR<\/cbc:ID>\s*<cac:Attachment>\s*<cbc:EmbeddedDocumentBinaryObject[^>]*>([^<]+)</); return m ? m[1] : qr; };
// signs and sends, or sends again what ZATCA has not received yet; the document is stored before it leaves
async function zGo(z, cur, no, make, mark) {
  let r;
  if (cur && cur.pend && cur.env === z.env && cur.hash) { const xml = await readXml(no); if (xml) r = await ZT.resendInvoice(z, { xml, hash: cur.hash, uuid: cur.uuid, icv: cur.icv, simp: cur.simp, qr: cur.qr }); }
  if (!r) r = await ZT.sendInvoice(z, make(), async d => {
    await ZT.saveZ(z); await putXml(no, d.icv, d.xml);
    await mark({ ok: false, pend: true, st: 'PENDING', simp: d.simp, uuid: d.uuid, icv: d.icv, hash: d.hash, at: new Date().toISOString(), env: z.env, qr: d.simp ? d.qr : undefined, msgs: [] }); // on the invoice before it leaves: a cut in the middle sends the same document again
  });
  if (r.ok) await putXml(no, r.icv, r.xml);
  // a simplified invoice may be printed with its signed QR while it waits; a full one needs ZATCA's stamp
  return { ok: r.ok, ...(r.pend ? { pend: true } : {}), st: r.st, simp: r.simp, uuid: r.uuid, icv: r.icv, hash: r.hash, at: r.at, env: z.env, qr: r.ok || (r.pend && r.simp) ? qrOf(r.xml, r.qr) : undefined, msgs: r.msgs.slice(0, 8) };
}
const nm = (users, u) => { const x = users.find(y => y.u === u); return x ? x.n : (TECH_NAMES[u] || { ar: u, en: u }); };
const handler = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const s = await read(req);
  if (!s) return res.status(401).json({ ok: false });
  if (s.c) return res.status(403).json({ ok: false, e: 'change' });
  const me = s.user.u, role = s.user.r || 'admin', admin = role === 'admin';
  const users = s.users;
  const admins = users.filter(x => (x.r || 'admin') === 'admin').map(x => x.u);
  const st = await loadState();
  let dirty = ensureToday(st);
  if (req.method === 'GET') {
    const a = req.query.a;
    if (a === 'vapid') return res.json({ ok: true, key: process.env.VAPID_PUBLIC || '' });
    if (a === 'zatca') { if (!admin) return res.status(403).json({ ok: false }); return res.json({ ok: true, z: ZT.pub(await ZT.loadZ()) }); }
    if (a === 'zxml') {
      if (!admin) return res.status(403).end();
      const no = String(req.query.no || ''); if (!/^[A-Za-z0-9-]{3,30}$/.test(no)) return res.status(400).end();
      const xml = await readXml(no); if (!xml) return res.status(404).end();
      res.setHeader('Content-Type', 'application/xml; charset=utf-8'); res.setHeader('Content-Disposition', `attachment; filename="${no}.xml"`);
      return res.send(Buffer.from(xml));
    }
    // one accepted invoice or credit note, to make the PDF/A-3 that carries ZATCA's XML (einv-pdf.js in the browser)
    if (a === 'zdoc') {
      if (!admin) return res.status(403).json({ ok: false });
      const no = String(req.query.no || ''), cn = no.startsWith('CN-'), bz = await loadBiz(), doc = bz.doc || {}, inv = (doc.invoices || []).find(i => i.no === (cn ? no.slice(3) : no)), m = inv && (cn ? inv.cn : inv.z);
      if (!(m && m.ok)) return res.status(404).json({ ok: false });
      const xml = await readXml(no); if (!xml) return res.status(404).json({ ok: false });
      const tag = (k, x = xml) => { const y = x.match(new RegExp(`<cbc:${k}(?: [^>]*)?>([^<]*)</cbc:${k}>`)); return y ? y[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&') : ''; };
      const part = n => (xml.match(new RegExp(`<cac:${n}>[\\s\\S]*?</cac:${n}>`)) || [''])[0], S = part('AccountingSupplierParty'), B = part('AccountingCustomerParty');
      const ad = x => ({ building: tag('BuildingNumber', x), street: tag('StreetName', x), district: tag('CitySubdivisionName', x), city: tag('CityName', x), postal: tag('PostalZone', x) });
      const c = (doc.clients || []).find(x => x.id === inv.c) || {}, sa = ad(S), vat = tag('CompanyID', S), date = tag('IssueDate'), time = tag('IssueTime').slice(0, 8);
      const lines = (xml.match(/<cac:InvoiceLine>[\s\S]*?<\/cac:InvoiceLine>/g) || []).map(l => ({ desc: tag('Name', l), qty: +tag('InvoicedQuantity', l), price: +tag('PriceAmount', l), vat_rate: +tag('Percent', l), net: +tag('LineExtensionAmount', l), vat: +tag('TaxAmount', l), total: +tag('RoundingAmount', l) }));
      return res.json({ ok: true, xml, file: `${vat}_${date.replace(/-/g, '')}T${time.replace(/:/g, '')}_${no}`, seller: { name: tag('RegistrationName', S), vat, crn: tag('ID', (S.match(/<cac:PartyIdentification>[\s\S]*?<\/cac:PartyIdentification>/) || [''])[0]), address: [sa.building, sa.street, sa.district, sa.city, sa.postal].filter(Boolean).join('، ') },
        invoice: { kind: 'sale', no, doc_type: cn ? 'credit' : 'invoice', simplified: !!m.simp, date: tag('ActualDeliveryDate') || date, time, issue_date: date, issue_time: time, lines, subtotal: +tag('TaxExclusiveAmount'), vat: +tag('TaxAmount'), total: +tag('TaxInclusiveAmount'), party: B.includes('RegistrationName') ? tag('RegistrationName', B) : c.legal || c.ar || '', party_vat: tag('CompanyID', B), party_cr: tag('ID', (B.match(/<cac:PartyIdentification>[\s\S]*?<\/cac:PartyIdentification>/) || [''])[0]), party_addr: B.includes('CityName') ? ad(B) : null, orig_no: cn ? inv.no : '', reason: cn ? m.reason : '', qr: m.qr || qrOf(xml, '') } });
    }
    // contract profitability: field time and parts per site over the last 12 months (jobs keep the whole history; the
    // regular feed only sends the last week)
    if (a === 'prof') {
      if (!admin) return res.status(403).json({ ok: false });
      const from = day(-365), by = {};
      const site = k => (by[k] = by[k] || { jobs: 0, mins: 0, pm: 0, fault: 0, parts: [] });
      for (const j of st.jobs) {
        if (j.date < from || !j.c) continue;
        const r = site(j.c.ar); r.jobs++; if (j.kind === 'fault') r.fault++; else r.pm++;
        const t0 = (j.ev || []).find(e => e.t === 'start' || e.t === 'checkin'), t1 = (j.ev || []).slice().reverse().find(e => e.t === 'finish');
        if (t0 && t1) { const m = (new Date(t1.at) - new Date(t0.at)) / 6e4; if (m > 0 && m < 720) r.mins += Math.round(m); }
      }
      for (const p of st.parts) if (p.at >= from && p.b && p.status !== 'rejected') site(p.b.ar).parts.push({ part: p.part, qty: p.qty, billed: !!(p.q && p.q.inv) });
      return res.json({ ok: true, by });
    }
    if (a === 'audit') { if (!admin) return res.status(403).json({ ok: false }); const bz = await loadBiz(); return res.json({ ok: true, audit: (bz.audit || []).slice(-400).reverse() }); }
    if (a === 'sched') { // monthly maintenance schedule grouped by district (techs + admins)
      const bz = await loadBiz(), d = bz.doc; if (!d) return res.json({ ok: true, ym: day().slice(0, 7), items: [] });
      const ym = /^\d{4}-\d{2}$/.test(req.query.ym || '') ? req.query.ym : day().slice(0, 7);
      const T = d.techs || [];
      const items = (d.elevators || []).map(e => {
        const c = (d.clients || []).find(x => x.id === e.c) || {}, v = (d.visits || []).find(x => x.e === e.id && String(x.d).startsWith(ym)) || {}, tk = T[v.tech != null ? v.tech : e.tech] || {};
        return { e: e.id, c: { ar: c.ar || '', en: c.en || '' }, dist: c.district || '', ph: c.ph || '', cp: c.cp || '', tech: { ar: tk.ar || '', en: tk.en || '', u: tk.u || '' }, d: v.d || '', st: v.st === 'done' ? 'done' : 'open', reason: v.reason || '', at: v.at || '', by: v.byN || '' };
      });
      return res.json({ ok: true, ym, items, ver: bz.ver || 0 });
    }
    if (a === 'biz') { if (!admin) return res.status(403).json({ ok: false }); const bz = await loadBiz(); return res.json({ ok: true, ver: bz.ver || 0, doc: bz.doc || null }); }
    if (dirty) await saveState(st);
    const d = day();
    const jobs = admin ? st.jobs.filter(j => j.date >= day(-7)) : st.jobs.filter(j => j.tech === me && j.date >= d);
    const parts = admin ? st.parts.slice(-200) : st.parts.filter(p => p.by === me).slice(-50);
    const techs = Object.keys(TECH_NAMES).concat(users.filter(x => x.r === 'tech' && !x.off).map(x => x.u)).filter((v, i, a) => a.indexOf(v) === i).map(u => ({ u, n: nm(users, u), acct: users.some(x => x.u === u) }));
    const bz = admin ? await loadBiz() : null;
    return res.json({ ok: true, me, role, day: d, jobs, parts, catalog: PARTS, sups: SUPS, techs, push: !!(st.subs[me] || []).length, tickets: admin ? (st.tickets || []).slice(-200) : [], leads: admin ? (st.leads || []).slice(-200) : [], ratings: admin ? (st.ratings || []).slice(-500) : [], bizVer: bz ? bz.ver || 0 : 0 });
  }
  if (req.method !== 'POST' || !sameOrigin(req)) return res.status(405).json({ ok: false });
  const b = req.body || {};
  const job = b.id ? st.jobs.find(j => j.id === b.id) : null;
  const mine = job && (admin || job.tech === me);
  const who = nm(users, me);
  const bld = j => j.c.ar;
  switch (b.a) {
    case 'zCfg': {
      if (!admin) return res.status(403).json({ ok: false });
      const c = b.cfg || {}, S = v => String(v || '').trim().slice(0, 120), d = v => String(v || '').replace(/[٠-٩]/g, x => '٠١٢٣٤٥٦٧٨٩'.indexOf(x)).replace(/\D/g, '');
      const cfg = { name: S(c.name), vat: d(c.vat), crn: d(c.crn), street: S(c.street), bno: d(c.bno), district: S(c.district), city: S(c.city), zip: d(c.zip), branch: S(c.branch), cat: S(c.cat) };
      const bad = [];
      if (cfg.name.length < 3) bad.push('name'); if (!/^3\d{13}3$/.test(cfg.vat)) bad.push('vat'); if (!/^\d{10}$/.test(cfg.crn)) bad.push('crn');
      if (!/^\d{4}$/.test(cfg.bno)) bad.push('bno'); if (!/^\d{5}$/.test(cfg.zip)) bad.push('zip'); if (!cfg.street) bad.push('street'); if (!cfg.district) bad.push('district'); if (!cfg.city) bad.push('city');
      if (bad.length) return res.status(400).json({ ok: false, e: 'bad', bad });
      const env = ['sandbox', 'simulation', 'production'].includes(b.env) ? b.env : 'sandbox';
      const z = await ZT.loadZ();
      ZT.switchEnv(z, env, cfg.vat);
      z.cfg = cfg; z.env = env; await ZT.saveZ(z);
      return res.json({ ok: true, z: ZT.pub(z) });
    }
    case 'zOnboard': {
      if (!admin) return res.status(403).json({ ok: false });
      const otp = String(b.otp || '').replace(/\D/g, '');
      if (!/^\d{6}$/.test(otp)) return res.status(400).json({ ok: false, e: 'otp' });
      const z = await ZT.loadZ();
      if (!z.cfg || !z.cfg.vat) return res.status(400).json({ ok: false, e: 'cfg' });
      const r = await ZT.onboard(z, otp);
      z.steps = r.steps; await ZT.saveZ(z);
      return res.json({ ok: r.ok, steps: r.steps, z: ZT.pub(z) });
    }
    case 'zSend': {
      if (!admin) return res.status(403).json({ ok: false });
      const z = await ZT.loadZ();
      if (!z.prod) return res.status(400).json({ ok: false, e: 'notready' });
      const bz = await loadBiz(), doc = bz.doc; const inv = doc && (doc.invoices || []).find(i => i.no === b.no);
      if (!inv) return res.status(404).json({ ok: false });
      if (inv.z && inv.z.ok && inv.z.env === z.env) return res.status(409).json({ ok: false, e: 'sent', z: inv.z });
      const c = (doc.clients || []).find(x => x.id === inv.c) || {}, n = (doc.elevators || []).filter(e => e.c === c.id).length || 1, m = new Date(inv.m);
      const buyer = buyerOf(c);
      if (badBuyer(buyer)) return res.status(400).json({ ok: false, e: 'buyer' });
      const r = await zGo(z, inv.z, inv.no, () => ({ no: inv.no, supply: String(inv.m).slice(0, 10), buyer, lines: [{ name: lineName(inv, n), qty: 1, price: +inv.a }] }), async m => { inv.z = { ...m, a: +inv.a }; await saveBiz(bz); });
      inv.z = { ...r, a: +inv.a };
      await saveBiz(bz); await ZT.saveZ(z);
      return res.json({ ok: r.ok, z: inv.z, ver: bz.ver });
    }
    case 'zCredit': {
      // credit note (إشعار دائن، 381) cancelling an invoice already cleared/reported at ZATCA — the only lawful way to undo it
      if (!admin) return res.status(403).json({ ok: false });
      const z = await ZT.loadZ();
      if (!z.prod) return res.status(400).json({ ok: false, e: 'notready' });
      const reason = String(b.reason || '').trim().slice(0, 200);
      if (reason.length < 3) return res.status(400).json({ ok: false, e: 'reason' });
      const bz = await loadBiz(), doc = bz.doc; const inv = doc && (doc.invoices || []).find(i => i.no === b.no);
      if (!inv) return res.status(404).json({ ok: false });
      if (!(inv.z && inv.z.ok)) return res.status(400).json({ ok: false, e: 'notsent' });
      if (inv.cn && inv.cn.ok) return res.status(409).json({ ok: false, e: 'credited', cn: inv.cn });
      const c = (doc.clients || []).find(x => x.id === inv.c) || {}, n = (doc.elevators || []).filter(e => e.c === c.id).length || 1, m = new Date(inv.m);
      // the buyer exactly as on the original: a B2B (cleared) invoice needs a B2B credit note
      const buyer = inv.z.simp ? null : buyerOf(c);
      if (!inv.z.simp && (!buyer || badBuyer(buyer))) return res.status(400).json({ ok: false, e: 'buyer' });
      const cno = 'CN-' + inv.no;
      const r = await zGo(z, inv.cn, cno, () => ({ no: cno, kind: '381', ref: inv.no, reason, supply: String(inv.m).slice(0, 10), buyer, lines: [{ name: lineName(inv, n, 'إشعار دائن — '), qty: 1, price: +inv.z.a || +inv.a }] }), async m => { inv.cn = { no: cno, ...m, reason, by: me }; await saveBiz(bz); });
      inv.cn = { no: cno, ...r, reason, by: me };
      // accepted by ZATCA = the invoice is cancelled: the ledger reverses revenue, VAT and the receivable on this date
      // an unpaid invoice leaves collections; a paid one keeps its receipt and the client is owed a refund
      if (r.ok) { inv.void = r.at.slice(0, 10); if (inv.st !== 'paid') inv.st = 'void'; }
      await saveBiz(bz); await ZT.saveZ(z);
      return res.json({ ok: r.ok, cn: inv.cn, void: inv.void || null, ver: bz.ver });
    }
    case 'ask': {
      if (!admin) return res.status(403).json({ ok: false });
      if (!process.env.ANTHROPIC_API_KEY) return res.status(400).json({ ok: false, e: 'nokey' });
      const q = String(b.q || '').slice(0, 600), ctx = JSON.stringify(b.ctx || {}).slice(0, 60000), ar = b.lang !== 'en';
      const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: process.env.AI_MODEL || 'claude-haiku-5-5', max_tokens: 900, system: `أنت محلل بيانات لشركة صيانة وتركيب مصاعد في جدة («المصاعد البلاتينية»). أجب ${ar ? 'بالعربية' : 'in English'} بإيجاز وبنقاط عملية، واعتمد فقط على البيانات المرفقة، وإذا البيانات ما تكفي قل ذلك بوضوح. المبالغ بالريال السعودي.`, messages: [{ role: 'user', content: `البيانات (JSON):\n${ctx}\n\nالسؤال: ${q}` }] }) });
      const m = await r.json().catch(() => ({}));
      if (!r.ok) return res.status(502).json({ ok: false, e: 'ai' });
      return res.json({ ok: true, text: (m.content || []).filter(x => x.type === 'text').map(x => x.text).join('\n') });
    }
    case 'ctDoc': { // archive a copy of an elevator's contract (PDF or photo) — admins only, private storage
      if (!admin) return res.status(403).json({ ok: false });
      const e = String(b.e || ''); if (!/^[A-Za-z0-9-]{1,20}$/.test(e)) return res.status(400).json({ ok: false });
      const m = String(b.data || '').match(/^data:(application\/pdf|image\/jpeg|image\/png);base64,(.+)$/);
      if (!m) return res.status(400).json({ ok: false, e: 'type' });
      const buf = Buffer.from(m[2], 'base64');
      if (buf.length > 3.2e6) return res.status(413).json({ ok: false, e: 'size' });
      const ext = m[1] === 'application/pdf' ? 'pdf' : m[1] === 'image/png' ? 'png' : 'jpg';
      const p = `contracts/${e}/${Date.now()}.${ext}`;
      await put(p, buf, { access: 'private', addRandomSuffix: false, contentType: m[1] });
      return res.json({ ok: true, p });
    }
    case 'visit': { // technician on site: mark an elevator's monthly visit done / not done (with reason)
      const e = String(b.e || ''), ym = /^\d{4}-\d{2}$/.test(b.ym || '') ? b.ym : day().slice(0, 7), st = b.st === 'done' ? 'done' : 'miss', reason = String(b.reason || '').trim().slice(0, 200);
      if (st === 'miss' && !reason) return res.status(400).json({ ok: false, e: 'reason' });
      const bz = await loadBiz(), d = bz.doc; if (!d || !(d.elevators || []).some(x => x.id === e)) return res.status(404).json({ ok: false });
      d.visits = d.visits || []; let v = d.visits.find(x => x.e === e && String(x.d).startsWith(ym));
      if (!v) { const el = d.elevators.find(x => x.id === e); v = { e, d: ym + '-' + day().slice(8, 10), tech: el.tech }; d.visits.push(v); }
      const users = await require('./_auth').loadUsers(), u = users.find(x => x.u === me);
      v.st = st === 'done' ? 'done' : (String(v.d) < day() ? 'overdue' : 'pending'); v.reason = st === 'done' ? '' : reason; v.at = new Date().toISOString(); v.by = me; v.byN = u && u.n ? u.n.ar : me;
      if (st === 'done' && ym === day().slice(0, 7)) v.d = day();
      const ver = await saveBiz(bz);
      return res.json({ ok: true, ver });
    }
    case 'bizSave': {
      if (!admin) return res.status(403).json({ ok: false });
      const txt = JSON.stringify(b.doc || null);
      if (!b.doc || txt.length > 2e6) return res.status(413).json({ ok: false });
      const bz = await loadBiz();
      if ((bz.ver || 0) !== (+b.ver || 0)) return res.status(409).json({ ok: false, e: 'ver', ver: bz.ver || 0, doc: bz.doc });
      // closed periods: nothing dated on or before the lock may change (amounts, dates, entries); only an explicit unlock with
      // a reason moves the lock back — and every change to the books is written to an audit trail the browser cannot rewrite
      const od = bz.doc || {}, nd = b.doc, d10 = v => String(v || '').slice(0, 10);
      const lockOf = d => (d && d.lk && /^\d{4}-\d{2}-\d{2}$/.test(d.lk.to || '') ? d.lk.to : '');
      const oldLock = lockOf(od), newLock = lockOf(nd), A = [];
      const sig = (d, L) => [
        (d.invoices || []).filter(i => d10(i.m) <= L).map(i => [i.no, i.c, +i.a, d10(i.m), +i.pre || 0, i.ra || ''].join('|')).sort().join(';'),
        (d.jr || []).filter(j => d10(j.d) <= L).map(j => JSON.stringify([j.id, d10(j.d), j.lines])).sort().join(';'),
        (d.purchases || []).filter(p => p.st !== 'draft' && d10(p.d) <= L).map(p => [p.no, +p.sub, d10(p.d)].join('|')).sort().join(';')].join('#');
      if (oldLock && newLock < oldLock) {
        const why = String(b.unlock || '').trim().slice(0, 200);
        if (why.length < 3) return res.status(409).json({ ok: false, e: 'locked', lock: oldLock, ver: bz.ver || 0, doc: bz.doc });
        A.push({ k: 'unlock', from: oldLock, to: newLock || null, why });
      } else if (oldLock && sig(od, oldLock) !== sig(nd, oldLock)) return res.status(409).json({ ok: false, e: 'locked', lock: oldLock, ver: bz.ver || 0, doc: bz.doc });
      if (newLock && newLock > oldLock) A.push({ k: 'lock', to: newLock });
      const byId = (arr, key) => new Map((arr || []).map(x => [String(x[key]), x]));
      const oj = byId(od.jr, 'id'), nj = byId(nd.jr, 'id');
      for (const [id, j] of nj) { const o = oj.get(id); if (!o) A.push({ k: 'jr+', id, d: d10(j.d), desc: String(j.desc || '').slice(0, 80) }); else if (JSON.stringify([o.d, o.lines, o.desc]) !== JSON.stringify([j.d, j.lines, j.desc])) A.push({ k: 'jr~', id, d: d10(j.d), desc: String(j.desc || '').slice(0, 80) }); }
      for (const [id, j] of oj) if (!nj.has(id)) A.push({ k: 'jr-', id, d: d10(j.d), desc: String(j.desc || '').slice(0, 80) });
      const oi = byId(od.invoices, 'no'), ni = byId(nd.invoices, 'no');
      for (const [no, i] of ni) { const o = oi.get(no); if (!o) A.push({ k: 'inv+', no, a: +i.a }); else if (+o.a !== +i.a || d10(o.m) !== d10(i.m)) A.push({ k: 'inv~', no, from: +o.a, a: +i.a }); else if (o.st !== i.st) A.push({ k: 'inv' + (i.st === 'paid' ? '$' : '?'), no, st: i.st }); }
      for (const [no] of oi) if (!ni.has(no)) A.push({ k: 'inv-', no });
      const op = byId(od.purchases, 'no'), np = byId(nd.purchases, 'no');
      for (const [no, p] of np) { const o = op.get(no); if (!o) A.push({ k: 'po+', no, a: +p.sub }); else if (+o.sub !== +p.sub || d10(o.d) !== d10(p.d)) A.push({ k: 'po~', no, a: +p.sub }); }
      for (const [no] of op) if (!np.has(no)) A.push({ k: 'po-', no });
      const at = now();
      if (A.length && !od.demo && !nd.demo) bz.audit = (bz.audit || []).concat(A.slice(0, 80).map(x => ({ ...x, at, by: me }))).slice(-800);
      bz.doc = b.doc; bz.by = me;
      const ver = await saveBiz(bz);
      return res.json({ ok: true, ver });
    }
    case 'sub': {
      if (!b.sub || !b.sub.endpoint) return res.status(400).json({ ok: false });
      st.subs[me] = (st.subs[me] || []).filter(x => x.endpoint !== b.sub.endpoint).concat([b.sub]).slice(-5);
      await saveState(st);
      await pushTo(st, [me], { title: 'Platinumlift', body: 'تم تفعيل الإشعارات ✔', url: '/admin' });
      return res.json({ ok: true });
    }
    case 'checkin': case 'start': case 'note': case 'finish': {
      if (!mine) return res.status(403).json({ ok: false });
      const ev = { t: b.a, at: now(), by: me };
      if (b.a === 'checkin') { ev.lat = +b.lat || null; ev.lng = +b.lng || null; ev.acc = +b.acc || null; job.status = 'arrived'; }
      if (b.a === 'start') job.status = 'working';
      if (b.text) ev.text = String(b.text).slice(0, 2000);
      if (b.a === 'finish') { job.status = 'done'; job.rt = job.rt || tok(16); if (b.sn) ev.sn = String(b.sn).slice(0, 80); }
      job.ev.push(ev);
      await saveState(st);
      const msg = { checkin: `وصل ${who.ar} إلى ${bld(job)}`, start: `${who.ar} بدأ العمل في ${bld(job)}`, note: `ملاحظة من ${who.ar} — ${bld(job)}`, finish: `${who.ar} أنهى زيارة ${bld(job)}` }[b.a];
      if (b.a !== 'note' || !admin) await pushTo(st, admins.filter(u => u !== me), { title: 'Platinumlift', body: msg, url: '/admin#ops' });
      await saveState(st);
      return res.json({ ok: true, job });
    }
    case 'photo': {
      if (!mine) return res.status(403).json({ ok: false });
      const kind = ['after', 'sign'].includes(b.kind) ? b.kind : 'before';
      const m = String(b.data || '').match(/^data:image\/jpeg;base64,(.+)$/);
      if (!m) return res.status(400).json({ ok: false });
      const buf = Buffer.from(m[1], 'base64');
      if (buf.length > 3e6) return res.status(413).json({ ok: false });
      const p = `photos/${job.id}/${kind}-${Date.now()}.jpg`;
      await put(p, buf, { access: 'private', addRandomSuffix: false, contentType: 'image/jpeg' });
      job.photos.push({ k: kind, p, at: now(), by: me });
      await saveState(st);
      return res.json({ ok: true, job });
    }
    case 'part': {
      if (!mine) return res.status(403).json({ ok: false });
      const pr = { id: 'PR-' + String(st.seq++).padStart(4, '0'), job: job.id, b: job.c, elev: job.elev, part: b.part, qty: Math.max(1, +b.qty || 1), note: String(b.note || '').slice(0, 500), by: me, at: now(), status: 'requested', log: [{ s: 'requested', at: now(), by: me }] };
      st.parts.push(pr);
      await pushTo(st, admins, { title: 'طلب قطعة غيار', body: `${who.ar}: ${pr.part.ar} × ${pr.qty} — ${bld(job)}`, url: '/admin#ops' });
      await saveState(st);
      return res.json({ ok: true, pr });
    }
    case 'partSet': {
      if (!admin) return res.status(403).json({ ok: false });
      const pr = st.parts.find(p => p.id === b.id);
      if (!pr || !['approved', 'ordered', 'received', 'rejected'].includes(b.status)) return res.status(400).json({ ok: false });
      pr.status = b.status;
      if (b.sup != null) pr.sup = +b.sup;
      if (b.status === 'ordered' && !pr.po) pr.po = 'PO-' + String(400 + st.seq++);
      pr.log.push({ s: b.status, at: now(), by: me });
      const t = { approved: 'تمت الموافقة على طلب', ordered: 'تم طلب', received: 'وصلت', rejected: 'تم رفض طلب' }[b.status];
      await pushTo(st, [pr.by], { title: 'قطع الغيار', body: `${t} ${pr.part.ar} × ${pr.qty}`, url: '/admin' });
      await saveState(st);
      return res.json({ ok: true, pr });
    }
    case 'partQuote': {
      // the client approves (or declines) a part from his portal before it is fitted
      if (!admin) return res.status(403).json({ ok: false });
      const pr = st.parts.find(p => p.id === b.id);
      if (!pr || pr.status === 'rejected') return res.status(400).json({ ok: false });
      const unit = Math.round(Math.max(0, +b.unit || 0) * 100) / 100;
      if (!unit) return res.status(400).json({ ok: false, e: 'price' });
      pr.q = { unit, qty: pr.qty, net: Math.round(unit * pr.qty * 100) / 100, note: String(b.note || '').slice(0, 300), at: now(), by: me, st: 'pending' };
      pr.log.push({ s: 'quote', at: now(), by: me });
      await saveState(st);
      return res.json({ ok: true, pr });
    }
    case 'partInv': {
      if (!admin) return res.status(403).json({ ok: false });
      const pr = st.parts.find(p => p.id === b.id);
      if (!pr || !pr.q || pr.q.st !== 'approved') return res.status(400).json({ ok: false });
      pr.q.inv = String(b.no || '').slice(0, 30); pr.log.push({ s: 'invoiced', at: now(), by: me });
      await saveState(st);
      return res.json({ ok: true, pr });
    }
    case 'job': {
      if (!admin) return res.status(403).json({ ok: false });
      const d = /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : day();
      const j = { id: 'J' + d.replace(/-/g, '') + '-N' + st.seq++, date: d, c: { ar: String(b.c || '').slice(0, 120), en: String(b.c || '').slice(0, 120) }, addr: { ar: String(b.addr || ''), en: String(b.addr || '') }, q: String(b.addr || b.c || ''), kind: b.kind === 'fault' ? 'fault' : 'pm', tech: String(b.tech || ''), time: String(b.time || '').slice(0, 5), elev: String(b.elev || '').split(/[,،\s]+/).filter(Boolean).slice(0, 20), status: 'pending', ev: [], photos: [] };
      st.jobs.push(j);
      await pushTo(st, [j.tech], { title: 'زيارة جديدة', body: `${j.c.ar} — ${d === day() ? 'اليوم' : d} ${j.time}`, url: '/admin' });
      await saveState(st);
      return res.json({ ok: true, job: j });
    }
    case 'tkAssign': {
      if (!admin) return res.status(403).json({ ok: false });
      const tk = (st.tickets || []).find(t => t.id === b.id);
      if (!tk || !b.tech) return res.status(400).json({ ok: false });
      const TY = { trap: 'شخص محتجز', stop: 'المصعد متوقف', door: 'عطل في الباب', noise: 'صوت أو اهتزاز', btn: 'أزرار أو شاشة' };
      const label = (tk.bld || tk.code || tk.id) + ' — ' + (TY[tk.type] || '');
      const j = { id: 'J' + day().replace(/-/g, '') + '-T' + tk.id.slice(2), date: day(), c: { ar: label, en: label }, addr: { ar: tk.bld || '', en: tk.bld || '' }, q: tk.bld || '', kind: 'fault', tech: String(b.tech), time: String(b.time || '').slice(0, 5) || new Date(Date.now() + 3 * 3600e3).toISOString().slice(11, 16), elev: tk.code ? [tk.code] : [], status: 'pending', ev: [], photos: tk.photo ? [{ k: 'before', p: tk.photo, at: tk.at, by: 'client' }] : [], tk: tk.id, client: { name: tk.name, phone: tk.phone } };
      if (tk.job) st.jobs = st.jobs.filter(x => x.id !== tk.job);
      st.jobs.push(j); tk.job = j.id; tk.techN = nm(users, j.tech);
      await pushTo(st, [j.tech], { title: tk.type === 'trap' ? '🚨 بلاغ طارئ' : 'بلاغ عطل مُسند لك', body: `${label} · ${j.time}`, url: '/admin' });
      await saveState(st);
      return res.json({ ok: true, job: j });
    }
    case 'tkClose': {
      if (!admin) return res.status(403).json({ ok: false });
      const tk = (st.tickets || []).find(t => t.id === b.id);
      if (!tk) return res.status(400).json({ ok: false });
      tk.closed = !tk.closed; await saveState(st); return res.json({ ok: true });
    }
    case 'leadSet': {
      if (!admin) return res.status(403).json({ ok: false });
      const ld = (st.leads || []).find(l => l.id === b.id);
      if (!ld) return res.status(400).json({ ok: false });
      ld.st = ['new', 'contact', 'won', 'lost'].includes(b.st) ? b.st : ld.st; ld.note = String(b.note ?? ld.note ?? '').slice(0, 500);
      await saveState(st); return res.json({ ok: true });
    }
    case 'jobDel': {
      if (!admin || !job) return res.status(403).json({ ok: false });
      st.jobs = st.jobs.filter(j => j.id !== job.id);
      await saveState(st);
      return res.json({ ok: true });
    }
    default: return res.status(400).json({ ok: false });
  }
};
module.exports = Object.assign(handler, { zGo });
