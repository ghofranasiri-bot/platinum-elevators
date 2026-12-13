// Real e-invoicing (ZATCA Fatoora phase 2) for Platinumlift: company data, onboarding, sending invoices / credit notes.
// State lives in a private Blob (fin/state-*), signed XML archived in fin/xml/. The invoices themselves come from the
// saved business doc (biz/state-*), never from the browser.
const crypto = require('crypto');
const { get, put, list, del } = require('@vercel/blob');
const Z = require('./_zatca');
const { loadBiz, saveBiz } = require('./_ops');

const PREFIX = 'fin/state-';
const CFG_KEYS = ['name', 'vat', 'crn', 'street', 'building', 'district', 'city', 'postal'];
const riyadh = () => { const d = new Date(Date.now() + 3 * 3600e3).toISOString(); return { date: d.slice(0, 10), time: d.slice(11, 19) }; };
const clean = (s, n = 120) => String(s ?? '').replace(/[٠-٩]/g, c => c.charCodeAt(0) - 0x660).replace(/[۰-۹]/g, c => c.charCodeAt(0) - 0x6F0).trim().slice(0, n);

async function loadFin() {
  try {
    let cursor, all = [];
    do { const r = await list({ prefix: PREFIX, cursor, limit: 1000 }); all = all.concat(r.blobs); cursor = r.hasMore ? r.cursor : null; } while (cursor);
    if (all.length) {
      all.sort((a, b) => a.pathname < b.pathname ? 1 : -1);
      const g = await get(all[0].pathname, { access: 'private' });
      if (g && g.statusCode === 200) { const f = JSON.parse(await new Response(g.stream).text()); f._old = all.slice(20).map(b => b.url); return f; }
    }
  } catch (e) { }
  return { ver: 0, cfg: {}, keys: null, chain: { icv: 0, pih: Z.FIRST_PIH }, docs: {} };
}
async function saveFin(f) {
  const old = f._old || []; delete f._old;
  f.ver = (f.ver || 0) + 1; f.at = new Date().toISOString();
  await put(PREFIX + String(Date.now()).padStart(15, '0') + '.json', JSON.stringify(f), { access: 'private', addRandomSuffix: false, contentType: 'application/json', cacheControlMaxAge: 60 });
  if (old.length) { try { await del(old); } catch (e) { } }
}
const archive = (name, xml) => put('fin/xml/' + name + '.xml', xml, { access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/xml' });
async function readXml(name) {
  try { const g = await get('fin/xml/' + name + '.xml', { access: 'private' }); return g && g.statusCode === 200 ? await new Response(g.stream).text() : null; } catch (e) { return null; }
}

function checklist(c) {
  return [
    ['name', !!(c.name && c.name.length >= 3)], ['vat', /^3\d{13}3$/.test(c.vat || '')], ['crn', /^\d{10}$/.test(c.crn || '')],
    ['street', !!c.street], ['building', /^\d{4}$/.test(c.building || '')], ['district', !!c.district], ['city', !!c.city], ['postal', /^\d{5}$/.test(c.postal || '')],
  ].map(([k, ok]) => ({ k, ok }));
}
const live = f => !!(f.keys && f.keys.pcsid && f.keys.key);
// what the browser may see: never the private key or the secrets
function view(f) {
  const docs = {};
  for (const [no, d] of Object.entries(f.docs || {})) docs[no] = { status: d.status, kind: d.kind, simplified: d.simplified, uuid: d.uuid, icv: d.icv, qr: d.qr, at: d.at, date: d.date, errors: d.errors, warnings: d.warnings, credit: d.credit ? { status: d.credit.status, no: d.credit.no, at: d.credit.at, errors: d.credit.errors, qr: d.credit.qr } : undefined };
  return { cfg: f.cfg || {}, checklist: checklist(f.cfg || {}), active: live(f), env: f.keys ? f.keys.env : null, since: f.keys ? f.keys.at : null, chain: f.chain ? f.chain.icv : 0, docs, steps: f.steps || null };
}

function saveCfg(f, b) {
  const c = {};
  for (const k of CFG_KEYS) c[k] = clean(b[k], k === 'name' ? 150 : 80);
  c.vat = c.vat.replace(/\D/g, ''); c.crn = c.crn.replace(/\D/g, ''); c.building = c.building.replace(/\D/g, ''); c.postal = c.postal.replace(/\D/g, '');
  if (live(f) && f.cfg && f.cfg.vat && f.cfg.vat !== c.vat) return { e: 'vat_locked' }; // the certificate belongs to that VAT number
  f.cfg = c;
  return { ok: true };
}

const msgs = r => { const v = (r && r.validationResults) || {}; const m = a => (a || []).map(x => `${x.code}: ${x.message}`); return { errors: m(v.errorMessages), warnings: m(v.warningMessages) }; };

async function onboard(f, { env, otp }) {
  if (!Z.ENVS[env]) return { ok: false, e: 'env' };
  const c = f.cfg || {};
  if (checklist(c).some(x => !x.ok)) return { ok: false, e: 'cfg' };
  if (env === 'sandbox') otp = '123345';
  otp = clean(otp, 10).replace(/\D/g, '');
  if (!/^\d{6}$/.test(otp)) return { ok: false, e: 'otp' };
  const steps = [], key = Z.newKey(), serial = crypto.randomUUID();
  const csr = Z.makeCsr(key, { org: c.name, branch: c.city, cn: `PLATINUM-${c.vat.slice(-5)}-${serial.slice(0, 8)}`, serial, vat: c.vat, address: `${c.building} ${c.street}, ${c.district}, ${c.city}`, template: Z.ENVS[env].template });
  const comp = await Z.zatcaApi(env, '/compliance', { otp, body: { csr } });
  if (comp.status !== 200 || !comp.data.binarySecurityToken) {
    const err = (comp.data && (comp.data.errors || []).map(e => e.message || e.code).join(' | ')) || comp.data.message || comp.data.raw || `HTTP ${comp.status}`;
    steps.push({ k: 'csid', ok: false, msg: String(err).slice(0, 400) }); f.steps = steps; return { ok: false, steps };
  }
  steps.push({ k: 'csid', ok: true });
  const auth = { token: comp.data.binarySecurityToken, secret: comp.data.secret }, cert = Z.certB64(auth.token);
  const seller = { name: c.name, vat: c.vat, crn: c.crn, street: c.street, building: c.building, district: c.district, city: c.city, postal: c.postal };
  const buyer = { name: 'Compliance Test Buyer', vat: '399999999800003', street: 'Test Street', building: '1234', district: 'Test District', city: 'Riyadh', postal: '12345' };
  let pih = Z.FIRST_PIH, icv = 1, allOk = true;
  const now = riyadh();
  for (const simplified of [false, true]) for (const kind of ['invoice', 'credit', 'debit']) {
    const doc = { kind, simplified, no: `TEST-${icv}`, uuid: crypto.randomUUID(), date: now.date, time: now.time, icv, pih, seller, buyer: simplified ? null : buyer,
      supply_date: simplified ? undefined : now.date, ref: 'TEST-1', note_reason: 'Compliance check', lines: [{ name: 'Elevator maintenance', qty: 1, price: 100, rate: 15 }] };
    const s = Z.signXml(Z.buildXml(doc), doc, key, cert);
    const r = await Z.zatcaApi(env, '/compliance/invoices', { auth, body: { invoiceHash: s.hash, uuid: doc.uuid, invoice: Buffer.from(s.xml).toString('base64') } });
    const m = msgs(r.data), ok = r.status === 200 || r.status === 202;
    steps.push({ k: `check_${simplified ? 's' : 'b'}_${kind}`, ok, msg: [...m.errors, ...m.warnings].join(' | ').slice(0, 400) });
    if (!ok) allOk = false; else { pih = s.hash; icv++; }
  }
  if (!allOk) { f.steps = steps; return { ok: false, steps }; }
  const prod = await Z.zatcaApi(env, '/production/csids', { auth, body: { compliance_request_id: comp.data.requestID } });
  if (prod.status !== 200 || !prod.data.binarySecurityToken) { steps.push({ k: 'pcsid', ok: false, msg: JSON.stringify(prod.data).slice(0, 400) }); f.steps = steps; return { ok: false, steps }; }
  steps.push({ k: 'pcsid', ok: true });
  const old = f.keys;
  f.keys = { env, key, serial, at: new Date().toISOString(), pcsid: { token: prod.data.binarySecurityToken, secret: prod.data.secret } };
  if (!old || old.env !== env) { f.chain = { icv: 0, pih: Z.FIRST_PIH }; f.docs = {}; }
  f.steps = steps;
  return { ok: true, steps };
}

const pad3 = s => { s = String(s || '').trim() || 'خدمة'; return s.length < 3 ? `${s} - خدمة` : s; };
const buyerOf = c => {
  const vat = String((c && c.vat) || '').replace(/\D/g, '');
  if (!/^3\d{13}3$/.test(vat)) return null; // no VAT number = simplified (B2C) invoice
  return { name: c.ar || c.en, vat, street: c.street, building: c.building, district: c.district, city: c.city, postal: c.postal };
};
const missingBuyer = b => b ? ['street', 'building', 'district', 'city', 'postal'].filter(k => !b[k]) : [];

// sign + send one invoice (kind 'invoice') or a full credit note for it (kind 'credit')
async function send(f, no, kind, reason) {
  if (!live(f)) return { ok: false, e: 'not_ready' };
  const bz = await loadBiz(), doc0 = bz.doc;
  if (!doc0 || doc0.demo) return { ok: false, e: 'demo' };
  const inv = (doc0.invoices || []).find(i => i.no === no);
  if (!inv) return { ok: false, e: 'no_invoice' };
  const cl = (doc0.clients || []).find(c => c.id === inv.c) || {};
  const cur = f.docs[no] || {};
  if (kind === 'invoice' && ['cleared', 'reported'].includes(cur.status)) return { ok: true, doc: cur };
  if (kind === 'credit' && !['cleared', 'reported'].includes(cur.status)) return { ok: false, e: 'not_sent' };
  if (kind === 'credit' && cur.credit && ['cleared', 'reported'].includes(cur.credit.status)) return { ok: true, doc: cur };
  const buyer = buyerOf(cl), simplified = !buyer, miss = missingBuyer(buyer);
  if (miss.length) return { ok: false, e: 'buyer', miss };
  const net = Math.round(Number(inv.a) * 100) / 100;
  if (!(net > 0)) return { ok: false, e: 'amount' };
  const m = String(inv.m || '').slice(0, 10), mm = m.slice(5, 7) + '/' + m.slice(0, 4);
  const prev = kind === 'credit' ? cur.credit || {} : cur;
  const uuid = (simplified && prev.status === 'failed') || !prev.uuid ? crypto.randomUUID() : prev.uuid;
  const now = riyadh();
  const docNo = kind === 'credit' ? 'CN-' + String(no).replace(/^INV-/, '') : no;
  const d = { kind, simplified, no: docNo, uuid, date: now.date, time: now.time, icv: (f.chain.icv || 0) + 1, pih: f.chain.pih || Z.FIRST_PIH,
    seller: { ...f.cfg }, buyer, ref: no, note_reason: kind === 'credit' ? clean(reason, 200) || 'إلغاء الفاتورة' : undefined,
    supply_date: simplified ? undefined : (m && m <= now.date ? m : now.date),
    lines: [{ name: pad3(`صيانة مصاعد — ${cl.ar || cl.en || ''} — ${mm}`), qty: 1, price: net, rate: 15 }] };
  const s = Z.signXml(Z.buildXml(d), d, f.keys.key, Z.certB64(f.keys.pcsid.token));
  // a simplified invoice is issued when signed: it takes its place in the chain even if ZATCA is unreachable
  if (simplified) f.chain = { icv: d.icv, pih: s.hash };
  let r, out;
  try {
    r = await Z.zatcaApi(f.keys.env, simplified ? '/invoices/reporting/single' : '/invoices/clearance/single',
      { auth: f.keys.pcsid, clearance: !simplified, body: { invoiceHash: s.hash, uuid, invoice: Buffer.from(s.xml).toString('base64') } });
  } catch (e) { r = null; out = { status: 'pending', errors: [`network: ${String(e.message).slice(0, 200)}`], warnings: [] }; }
  let xml = s.xml, qr = s.qr;
  if (r) {
    const ok = r.status === 200 || r.status === 202, ms = msgs(r.data);
    if (!ok && !ms.errors.length) ms.errors.push(`HTTP ${r.status}: ${JSON.stringify(r.data).slice(0, 300)}`);
    if (ok && r.data.clearedInvoice) { xml = Buffer.from(r.data.clearedInvoice, 'base64').toString('utf8'); qr = Z.qrFromXml(xml) || qr; }
    out = { status: ok ? (simplified ? 'reported' : 'cleared') : r.status >= 500 ? 'pending' : 'failed', ...ms };
    if (ok && !simplified) f.chain = { icv: d.icv, pih: s.hash };
  }
  const issued = simplified || out.status === 'cleared';
  const rec = { ...out, kind, no: docNo, uuid, simplified, date: d.date, at: new Date().toISOString(), icv: issued ? d.icv : undefined, hash: issued ? s.hash : undefined, qr: issued ? qr : undefined, env: f.keys.env, xml: simplified && out.status === 'pending' ? s.xml : undefined };
  if (issued) await archive(docNo, xml);
  if (kind === 'credit') f.docs[no] = { ...cur, credit: rec }; else f.docs[no] = { ...rec, credit: cur.credit };
  // mark the invoice in the business doc (issue date, void after a credit note) so the accounts follow
  if (issued) {
    const b2 = await loadBiz(), i2 = b2.doc && (b2.doc.invoices || []).find(i => i.no === no);
    if (i2) { if (kind === 'credit') { i2.void = d.date; i2.st = 'void'; } else i2.zd = i2.zd || d.date; await saveBiz(b2); }
  }
  return { ok: true, doc: f.docs[no] };
}
// a simplified invoice signed while ZATCA was unreachable: report the same signed XML again
async function resend(f, no) {
  const cur = f.docs[no];
  if (!cur || cur.status !== 'pending' || !cur.xml) return send(f, no, 'invoice');
  let r;
  try { r = await Z.zatcaApi(f.keys.env, '/invoices/reporting/single', { auth: f.keys.pcsid, body: { invoiceHash: cur.hash, uuid: cur.uuid, invoice: Buffer.from(cur.xml).toString('base64') } }); }
  catch (e) { cur.errors = [`network: ${String(e.message).slice(0, 200)}`]; return { ok: true, doc: cur }; }
  const ok = r.status === 200 || r.status === 202, ms = msgs(r.data);
  if (!ok && !ms.errors.length) ms.errors.push(`HTTP ${r.status}`);
  Object.assign(cur, ms, { status: ok ? 'reported' : r.status >= 500 ? 'pending' : 'failed', at: new Date().toISOString() });
  if (ok) delete cur.xml;
  return { ok: true, doc: cur };
}

module.exports = { loadFin, saveFin, view, saveCfg, onboard, send, resend, readXml, checklist };
