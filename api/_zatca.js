// ZATCA e-invoicing Phase 2 (Fatoora) — EGS onboarding, UBL 2.1 invoice signing (XAdES), reporting/clearance.
const crypto = require('crypto');
const ENV = {
  sandbox: { url: 'https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal', tpl: 'TSTZATCA-Code-Signing' },
  simulation: { url: 'https://gw-fatoora.zatca.gov.sa/e-invoicing/simulation', tpl: 'PREZATCA-Code-Signing' },
  production: { url: 'https://gw-fatoora.zatca.gov.sa/e-invoicing/core', tpl: 'ZATCA-Code-Signing' }
};
/* ---------- tiny DER encoder (for the CSR) ---------- */
const dlen = n => { if (n < 128) return Buffer.from([n]); const b = []; while (n) { b.unshift(n & 255); n >>= 8; } return Buffer.from([0x80 | b.length, ...b]); };
const tlv = (t, b) => Buffer.concat([Buffer.from([t]), dlen(b.length), b]);
const seq = (...a) => tlv(0x30, Buffer.concat(a)), set = (...a) => tlv(0x31, Buffer.concat(a));
const oid = s => { const p = s.split('.').map(Number), o = [40 * p[0] + p[1]]; for (const n of p.slice(2)) { const st = [n & 127]; let v = Math.floor(n / 128); while (v) { st.unshift((v & 127) | 128); v = Math.floor(v / 128); } o.push(...st); } return tlv(6, Buffer.from(o)); };
const utf8 = s => tlv(0x0c, Buffer.from(String(s), 'utf8')), prn = s => tlv(0x13, Buffer.from(String(s)));
const rdn = (o, v, p) => set(seq(oid(o), p ? prn(v) : utf8(v)));
function makeCSR(cfg, env, privateKey, publicKey) {
  const subject = seq(rdn('2.5.4.6', 'SA', true), rdn('2.5.4.11', cfg.branch), rdn('2.5.4.10', cfg.name), rdn('2.5.4.3', cfg.cn));
  const dir = seq(rdn('2.5.4.4', `1-Platinumlift|2-NEXORA|3-${cfg.egs}`), rdn('0.9.2342.19200300.100.1.1', cfg.vat), rdn('2.5.4.12', '1100'), rdn('2.5.4.26', cfg.addr), rdn('2.5.4.15', cfg.cat));
  const exts = seq(
    seq(oid('1.3.6.1.4.1.311.20.2'), tlv(4, prn(ENV[env].tpl))),
    seq(oid('2.5.29.17'), tlv(4, seq(tlv(0xa4, dir))))
  );
  const attrs = tlv(0xa0, seq(oid('1.2.840.113549.1.9.14'), set(exts)));
  const info = seq(tlv(2, Buffer.from([0])), subject, publicKey.export({ type: 'spki', format: 'der' }), attrs);
  const sig = crypto.sign('sha256', info, privateKey);
  const der = seq(info, seq(oid('1.2.840.10045.4.3.2')), tlv(3, Buffer.concat([Buffer.from([0]), sig])));
  return '-----BEGIN CERTIFICATE REQUEST-----\n' + der.toString('base64').match(/.{1,64}/g).join('\n') + '\n-----END CERTIFICATE REQUEST-----';
}
async function zfetch(env, path, body, { otp, auth, clearance } = {}) {
  const h = { 'Accept-Version': 'V2', 'Content-Type': 'application/json', Accept: 'application/json', 'Accept-Language': 'en' };
  if (otp) h.OTP = otp;
  if (auth) h.Authorization = 'Basic ' + Buffer.from(auth.token + ':' + auth.secret).toString('base64');
  if (clearance !== undefined) h['Clearance-Status'] = clearance ? '1' : '0';
  const r = await fetch(ENV[env].url + path, { method: 'POST', headers: h, body: JSON.stringify(body) });
  const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch (e) { }
  return { status: r.status, ok: r.ok, j, txt: j ? null : txt.slice(0, 500) };
}
module.exports = { ENV, makeCSR, zfetch };
/* ---------- UBL 2.1 invoice ---------- */
const x = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const m2 = n => (Math.round(n * 100) / 100).toFixed(2);
const NS = 'xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2"';
const party = p => `<cac:Party>${p.crn ? `<cac:PartyIdentification><cbc:ID schemeID="${p.idType || 'CRN'}">${x(p.crn)}</cbc:ID></cac:PartyIdentification>` : ''}<cac:PostalAddress>${p.street ? `<cbc:StreetName>${x(p.street)}</cbc:StreetName>` : ''}${p.bno ? `<cbc:BuildingNumber>${x(p.bno)}</cbc:BuildingNumber>` : ''}${p.district ? `<cbc:CitySubdivisionName>${x(p.district)}</cbc:CitySubdivisionName>` : ''}${p.city ? `<cbc:CityName>${x(p.city)}</cbc:CityName>` : ''}${p.zip ? `<cbc:PostalZone>${x(p.zip)}</cbc:PostalZone>` : ''}<cac:Country><cbc:IdentificationCode>SA</cbc:IdentificationCode></cac:Country></cac:PostalAddress>${p.vat ? `<cac:PartyTaxScheme><cbc:CompanyID>${x(p.vat)}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>` : `<cac:PartyTaxScheme><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>`}<cac:PartyLegalEntity><cbc:RegistrationName>${x(p.name)}</cbc:RegistrationName></cac:PartyLegalEntity></cac:Party>`;
// d: {id, uuid, date:'YYYY-MM-DD', time:'HH:mm:ss', simplified, kind:'388'|'381'|'383', ref, reason, icv, pih, seller, buyer, lines:[{name, qty, price}]}
function buildXML(d, ublExt = '', qr = '') {
  const L = d.lines.map((l, i) => { const net = +m2(l.qty * l.price), vat = net * 0.15; return { ...l, i: i + 1, net, vat }; });
  const net = L.reduce((s, l) => s + l.net, 0), vat = L.reduce((s, l) => s + +m2(l.vat), 0), tot = +m2(net) + +m2(vat);
  const note = d.kind !== '388';
  return `<Invoice ${NS}>${ublExt}<cbc:ProfileID>reporting:1.0</cbc:ProfileID><cbc:ID>${x(d.id)}</cbc:ID><cbc:UUID>${d.uuid}</cbc:UUID><cbc:IssueDate>${d.date}</cbc:IssueDate><cbc:IssueTime>${d.time}</cbc:IssueTime><cbc:InvoiceTypeCode name="${d.simplified ? '0200000' : '0100000'}">${d.kind}</cbc:InvoiceTypeCode><cbc:DocumentCurrencyCode>SAR</cbc:DocumentCurrencyCode><cbc:TaxCurrencyCode>SAR</cbc:TaxCurrencyCode>`
    + (note ? `<cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>${x(d.ref)}</cbc:ID></cac:InvoiceDocumentReference></cac:BillingReference>` : '')
    + `<cac:AdditionalDocumentReference><cbc:ID>ICV</cbc:ID><cbc:UUID>${d.icv}</cbc:UUID></cac:AdditionalDocumentReference><cac:AdditionalDocumentReference><cbc:ID>PIH</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${d.pih}</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>`
    + (qr ? `<cac:AdditionalDocumentReference><cbc:ID>QR</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${qr}</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference><cac:Signature><cbc:ID>urn:oasis:names:specification:ubl:signature:Invoice</cbc:ID><cbc:SignatureMethod>urn:oasis:names:specification:ubl:dsig:enveloped:xades</cbc:SignatureMethod></cac:Signature>` : '')
    + `<cac:AccountingSupplierParty>${party(d.seller)}</cac:AccountingSupplierParty><cac:AccountingCustomerParty>${d.buyer ? party(d.buyer) : ''}</cac:AccountingCustomerParty>`
    + `<cac:Delivery><cbc:ActualDeliveryDate>${d.supply || d.date}</cbc:ActualDeliveryDate></cac:Delivery>`
    + `<cac:PaymentMeans><cbc:PaymentMeansCode>${d.pay || '30'}</cbc:PaymentMeansCode>${note ? `<cbc:InstructionNote>${x(d.reason || 'Adjustment')}</cbc:InstructionNote>` : ''}</cac:PaymentMeans>`
    + `<cac:TaxTotal><cbc:TaxAmount currencyID="SAR">${m2(vat)}</cbc:TaxAmount></cac:TaxTotal><cac:TaxTotal><cbc:TaxAmount currencyID="SAR">${m2(vat)}</cbc:TaxAmount><cac:TaxSubtotal><cbc:TaxableAmount currencyID="SAR">${m2(net)}</cbc:TaxableAmount><cbc:TaxAmount currencyID="SAR">${m2(vat)}</cbc:TaxAmount><cac:TaxCategory><cbc:ID schemeAgencyID="6" schemeID="UN/ECE 5305">S</cbc:ID><cbc:Percent>15.00</cbc:Percent><cac:TaxScheme><cbc:ID schemeAgencyID="6" schemeID="UN/ECE 5153">VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal></cac:TaxTotal>`
    + `<cac:LegalMonetaryTotal><cbc:LineExtensionAmount currencyID="SAR">${m2(net)}</cbc:LineExtensionAmount><cbc:TaxExclusiveAmount currencyID="SAR">${m2(net)}</cbc:TaxExclusiveAmount><cbc:TaxInclusiveAmount currencyID="SAR">${m2(tot)}</cbc:TaxInclusiveAmount><cbc:AllowanceTotalAmount currencyID="SAR">0.00</cbc:AllowanceTotalAmount><cbc:PrepaidAmount currencyID="SAR">0.00</cbc:PrepaidAmount><cbc:PayableAmount currencyID="SAR">${m2(tot)}</cbc:PayableAmount></cac:LegalMonetaryTotal>`
    + L.map(l => `<cac:InvoiceLine><cbc:ID>${l.i}</cbc:ID><cbc:InvoicedQuantity unitCode="PCE">${m2(l.qty)}</cbc:InvoicedQuantity><cbc:LineExtensionAmount currencyID="SAR">${m2(l.net)}</cbc:LineExtensionAmount><cac:TaxTotal><cbc:TaxAmount currencyID="SAR">${m2(l.vat)}</cbc:TaxAmount><cbc:RoundingAmount currencyID="SAR">${m2(+m2(l.net) + +m2(l.vat))}</cbc:RoundingAmount></cac:TaxTotal><cac:Item><cbc:Name>${x(l.name)}</cbc:Name><cac:ClassifiedTaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>15.00</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:ClassifiedTaxCategory></cac:Item><cac:Price><cbc:PriceAmount currencyID="SAR">${m2(l.price)}</cbc:PriceAmount></cac:Price></cac:InvoiceLine>`).join('')
    + `</Invoice>`;
}
/* ---------- signing ---------- */
const sha = b => crypto.createHash('sha256').update(b).digest();
const derRead = (b, o = 0) => { const t = b[o]; let l = b[o + 1], h = 2; if (l & 0x80) { const n = l & 127; l = 0; for (let i = 0; i < n; i++) l = l * 256 + b[o + 2 + i]; h = 2 + n; } return { t, s: o + h, e: o + h + l }; };
function certInfo(certB64) {
  const der = Buffer.from(certB64, 'base64'), c = new crypto.X509Certificate(der);
  const top = derRead(der), tbs = derRead(der, top.s), alg = derRead(der, tbs.e), sig = derRead(der, alg.e);
  return { der, issuer: c.issuer.split('\n').reverse().join(', '), serial: BigInt('0x' + c.serialNumber).toString(), spki: c.publicKey.export({ type: 'spki', format: 'der' }), certSig: der.slice(sig.s + 1, sig.e) };
}
const qrTLV = arr => Buffer.concat(arr.map((v, i) => { const b = Buffer.isBuffer(v) ? v : Buffer.from(String(v), 'utf8'); return Buffer.concat([Buffer.from([i + 1]), dlen(b.length), b]); })).toString('base64'); // above 127 bytes the length takes the long form
const DSNS = 'xmlns:ds="http://www.w3.org/2000/09/xmldsig#"';
// SignedProperties must be byte-identical to the form ZATCA re-hashes (indented, ds namespace on each ds element when hashing)
const signedProps = (time, certHash, ci, forHash) => {
  const dn = forHash ? ' xmlns:ds="http://www.w3.org/2000/09/xmldsig#"' : '', I = n => '\n' + ' '.repeat(n);
  return `<xades:SignedProperties${forHash ? ' xmlns:xades="http://uri.etsi.org/01903/v1.3.2#"' : ''} Id="xadesSignedProperties">`
    + `${I(36)}<xades:SignedSignatureProperties>${I(40)}<xades:SigningTime>${time}</xades:SigningTime>${I(40)}<xades:SigningCertificate>${I(44)}<xades:Cert>${I(48)}<xades:CertDigest>`
    + `${I(52)}<ds:DigestMethod${dn} Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>${I(52)}<ds:DigestValue${dn}>${certHash}</ds:DigestValue>${I(48)}</xades:CertDigest>`
    + `${I(48)}<xades:IssuerSerial>${I(52)}<ds:X509IssuerName${dn}>${x(ci.issuer)}</ds:X509IssuerName>${I(52)}<ds:X509SerialNumber${dn}>${ci.serial}</ds:X509SerialNumber>${I(48)}</xades:IssuerSerial>`
    + `${I(44)}</xades:Cert>${I(40)}</xades:SigningCertificate>${I(36)}</xades:SignedSignatureProperties>${I(32)}</xades:SignedProperties>`;
};
// returns {xml, hash, qr}
function signInvoice(d, keyPem, certB64) {
  const ci = certInfo(certB64), key = crypto.createPrivateKey(keyPem);
  const hash = sha(Buffer.from(buildXML(d), 'utf8')).toString('base64');
  const sig = crypto.sign('sha256', Buffer.from(hash, 'base64'), key).toString('base64');
  const certHash = Buffer.from(sha(Buffer.from(certB64, 'utf8')).toString('hex')).toString('base64');
  const now = new Date(), time = now.toISOString().slice(0, 19);
  const spHash = Buffer.from(sha(Buffer.from(signedProps(time, certHash, ci, true), 'utf8')).toString('hex')).toString('base64');
  const L = d.lines.reduce((s, l) => s + +m2(l.qty * l.price), 0), vat = d.lines.reduce((s, l) => s + +m2(+m2(l.qty * l.price) * 0.15), 0);
  const qa = [d.seller.name, d.seller.vat, `${d.date}T${d.time}`, m2(+m2(L) + vat), m2(vat), hash, sig, ci.spki];
  if (d.simplified) qa.push(ci.certSig);
  const qr = qrTLV(qa);
  const ext = `<ext:UBLExtensions><ext:UBLExtension><ext:ExtensionURI>urn:oasis:names:specification:ubl:dsig:enveloped:xades</ext:ExtensionURI><ext:ExtensionContent><sig:UBLDocumentSignatures xmlns:sac="urn:oasis:names:specification:ubl:schema:xsd:SignatureAggregateComponents-2" xmlns:sbc="urn:oasis:names:specification:ubl:schema:xsd:SignatureBasicComponents-2" xmlns:sig="urn:oasis:names:specification:ubl:schema:xsd:CommonSignatureComponents-2"><sac:SignatureInformation><cbc:ID>urn:oasis:names:specification:ubl:signature:1</cbc:ID><sbc:ReferencedSignatureID>urn:oasis:names:specification:ubl:signature:Invoice</sbc:ReferencedSignatureID><ds:Signature ${DSNS} Id="signature"><ds:SignedInfo><ds:CanonicalizationMethod Algorithm="http://www.w3.org/2006/12/xml-c14n11"></ds:CanonicalizationMethod><ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256"></ds:SignatureMethod><ds:Reference Id="invoiceSignedData" URI=""><ds:Transforms><ds:Transform Algorithm="http://www.w3.org/TR/1999/REC-xpath-19991116"><ds:XPath>not(//ancestor-or-self::ext:UBLExtensions)</ds:XPath></ds:Transform><ds:Transform Algorithm="http://www.w3.org/TR/1999/REC-xpath-19991116"><ds:XPath>not(//ancestor-or-self::cac:Signature)</ds:XPath></ds:Transform><ds:Transform Algorithm="http://www.w3.org/TR/1999/REC-xpath-19991116"><ds:XPath>not(//ancestor-or-self::cac:AdditionalDocumentReference[cbc:ID='QR'])</ds:XPath></ds:Transform><ds:Transform Algorithm="http://www.w3.org/2006/12/xml-c14n11"></ds:Transform></ds:Transforms><ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"></ds:DigestMethod><ds:DigestValue>${hash}</ds:DigestValue></ds:Reference><ds:Reference Type="http://www.w3.org/2000/09/xmldsig#SignatureProperties" URI="#xadesSignedProperties"><ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"></ds:DigestMethod><ds:DigestValue>${spHash}</ds:DigestValue></ds:Reference></ds:SignedInfo><ds:SignatureValue>${sig}</ds:SignatureValue><ds:KeyInfo><ds:X509Data><ds:X509Certificate>${certB64}</ds:X509Certificate></ds:X509Data></ds:KeyInfo><ds:Object><xades:QualifyingProperties xmlns:xades="http://uri.etsi.org/01903/v1.3.2#" Target="signature">${signedProps(time, certHash, ci, false)}</xades:QualifyingProperties></ds:Object></ds:Signature></sac:SignatureInformation></sig:UBLDocumentSignatures></ext:ExtensionContent></ext:UBLExtension></ext:UBLExtensions>`;
  const xml = '<?xml version="1.0" encoding="UTF-8"?>' + buildXML(d, ext, qr);
  return { xml, hash, qr };
}
const PIH0 = 'NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==';
module.exports.buildXML = buildXML; module.exports.signInvoice = signInvoice; module.exports.PIH0 = PIH0; module.exports.certInfo = certInfo;
/* ---------- storage (private blob, private key encrypted) ---------- */
const { put, list, get, del } = require('@vercel/blob');
const ZP = 'zatca/state-';
const ekey = () => sha(Buffer.from((process.env.SESSION_SECRET || '') + '|zatca'));
const enc = s => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', ekey(), iv), b = Buffer.concat([c.update(s, 'utf8'), c.final()]); return [iv, c.getAuthTag(), b].map(v => v.toString('base64')).join('.'); };
const dec = s => { const [iv, tg, b] = s.split('.').map(v => Buffer.from(v, 'base64')), d = crypto.createDecipheriv('aes-256-gcm', ekey(), iv); d.setAuthTag(tg); return Buffer.concat([d.update(b), d.final()]).toString('utf8'); };
async function loadZ() {
  try { const r = await list({ prefix: ZP, limit: 1000 }); if (r.blobs.length) { const all = r.blobs.sort((a, b) => a.pathname < b.pathname ? 1 : -1); const g = await get(all[0].pathname, { access: 'private' }); if (g && g.statusCode === 200) { const z = JSON.parse(await new Response(g.stream).text()); z._old = all.slice(20).map(x => x.url); return z; } } } catch (e) { }
  return { cfg: {}, env: 'sandbox', icv: 0, pih: PIH0, log: [] };
}
async function saveZ(z) { const old = z._old || []; delete z._old; await put(ZP + String(Date.now()).padStart(15, '0') + '.json', JSON.stringify(z), { access: 'private', addRandomSuffix: false, contentType: 'application/json', cacheControlMaxAge: 60 }); if (old.length) { try { await del(old); } catch (e) { } } }
const pub = z => ({ cfg: z.cfg || {}, env: z.env || 'sandbox', ready: !!z.prod, onboardedAt: z.onboardedAt || null, icv: z.icv || 0, steps: z.steps || null, certTill: z.certTill || null });
const seller = c => ({ name: c.name, vat: c.vat, crn: c.crn, street: c.street, bno: c.bno, district: c.district, city: c.city, zip: c.zip });
const msgs = j => { const v = j && j.validationResults; return v ? [...(v.errorMessages || []), ...(v.warningMessages || [])].map(m => `${m.type === 'ERROR' ? '⛔' : '⚠'} ${m.code}: ${m.message}`) : []; };
// full onboarding: CSR -> compliance CSID -> 6 compliance documents -> production CSID
async function onboard(z, otp) {
  const env = z.env || 'sandbox', c = z.cfg, steps = [];
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'secp256k1' });
  const egs = crypto.randomUUID();
  const csr = makeCSR({ vat: c.vat, name: c.name, branch: c.branch || c.city || 'Main', cn: 'PE-EGS-' + egs.slice(0, 8), egs, addr: c.short || `${c.bno} ${c.street}`, cat: c.cat || 'Elevators maintenance' }, env, privateKey, publicKey);
  steps.push({ k: 'csr', ok: true });
  const r1 = await zfetch(env, '/compliance', { csr: Buffer.from(csr).toString('base64') }, { otp });
  if (!r1.ok) { steps.push({ k: 'ccsid', ok: false, m: (r1.j && (r1.j.errors || r1.j.message || r1.j.dispositionMessage)) || r1.txt || r1.status }); return { ok: false, steps }; }
  steps.push({ k: 'ccsid', ok: true });
  const ccert = Buffer.from(r1.j.binarySecurityToken, 'base64').toString(), auth = { token: r1.j.binarySecurityToken, secret: r1.j.secret }, keyPem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const buyer = { name: 'شركة اختبار التوافق', vat: '300000000000003', street: 'شارع التحلية', bno: '1234', district: 'الأندلس', city: 'جدة', zip: '23326' };
  let pih = PIH0, icv = 1; const now = new Date(Date.now() + 3 * 36e5), date = now.toISOString().slice(0, 10), time = now.toISOString().slice(11, 19);
  for (const [simp, k] of [[false, '388'], [false, '381'], [false, '383'], [true, '388'], [true, '381'], [true, '383']]) {
    const d = { id: 'CMP-' + icv, uuid: crypto.randomUUID(), date, time, simplified: simp, kind: k, ref: 'CMP-1', reason: 'تعديل سعر', icv, pih, seller: seller(c), buyer: simp ? null : buyer, lines: [{ name: 'عقد صيانة مصاعد', qty: 1, price: 100 }] };
    const s = signInvoice(d, keyPem, ccert);
    const r = await zfetch(env, '/compliance/invoices', { invoiceHash: s.hash, uuid: d.uuid, invoice: Buffer.from(s.xml).toString('base64') }, { auth });
    const st = r.j && (r.j.clearanceStatus || r.j.reportingStatus), ok = r.ok && (st === 'CLEARED' || st === 'REPORTED');
    steps.push({ k: 'chk', t: (simp ? 'S' : 'B') + k, ok, m: ok ? null : (msgs(r.j).join(' | ') || r.txt || r.status) });
    if (!ok) return { ok: false, steps };
    pih = s.hash; icv++;
  }
  const r3 = await zfetch(env, '/production/csids', { compliance_request_id: String(r1.j.requestID) }, { auth });
  if (!r3.ok) { steps.push({ k: 'pcsid', ok: false, m: (r3.j && (r3.j.errors || r3.j.message)) || r3.txt || r3.status }); return { ok: false, steps }; }
  steps.push({ k: 'pcsid', ok: true });
  const pcert = Buffer.from(r3.j.binarySecurityToken, 'base64').toString();
  let till = null; try { till = new crypto.X509Certificate(Buffer.from(pcert, 'base64')).validTo; } catch (e) { }
  Object.assign(z, { key: enc(keyPem), prod: { token: r3.j.binarySecurityToken, secret: enc(r3.j.secret) }, egs, icv: z.icv || 0, pih: z.pih || PIH0, onboardedAt: new Date().toISOString(), certTill: till, steps });
  return { ok: true, steps };
}
// each environment keeps its own counter: going to the trial and back never restarts the official one
function switchEnv(z, env, vat) {
  const key = (e, v) => e + ':' + v, was = z.env || 'sandbox', had = z.cfg && z.cfg.vat;
  if (was === env && (!had || had === vat)) return;
  z.chains = z.chains || {}; if (had) z.chains[key(was, had)] = { icv: z.icv || 0, pih: z.pih || PIH0 };
  const c = z.chains[key(env, vat)] || { icv: 0, pih: PIH0 };
  delete z.key; delete z.prod; z.icv = c.icv; z.pih = c.pih; z.onboardedAt = null; z.steps = null; z.certTill = null;
}
// what ZATCA's answer means. pending = it never judged the document (network, its outage, sign-in): the same signed
// document is sent again. Anything else that is not accepted = rejected: its correction is a new document
const outcome = (http, resend) => (http === 200 || http === 202 || (http === 409 && resend) ? 'ok' : !http || http >= 500 || [401, 403, 408, 429].includes(http) ? 'pending' : 'rejected');
async function post(z, { hash, uuid, xml, simp }) {
  try { return await zfetch(z.env || 'sandbox', simp ? '/invoices/reporting/single' : '/invoices/clearance/single', { invoiceHash: hash, uuid, invoice: Buffer.from(xml).toString('base64') }, { auth: { token: z.prod.token, secret: dec(z.prod.secret) }, clearance: !simp }); }
  catch (e) { return { status: 0, ok: false, j: null, txt: 'network: ' + e.message }; }
}
const settle = (r, d, resend) => {
  const o = outcome(r.status, resend), st = r.j && (r.j.clearanceStatus || r.j.reportingStatus), m = msgs(r.j);
  if (o !== 'ok' && !m.length) m.push(String(r.txt || 'HTTP ' + r.status).slice(0, 300));
  return { ok: o === 'ok', pend: o === 'pending', st: o === 'pending' ? 'PENDING' : st || ('HTTP ' + r.status), simp: d.simp, uuid: d.uuid, hash: d.hash, icv: d.icv, msgs: m, xml: r.j && r.j.clearedInvoice ? Buffer.from(r.j.clearedInvoice, 'base64').toString('utf8') : d.xml, qr: d.qr, at: new Date().toISOString() };
};
// send one invoice: standard (a business buyer: VAT number or commercial registration) -> clearance, otherwise simplified -> reporting.
// The signed document takes its place in the chain and is stored by keep() BEFORE it is sent: ZATCA counts a rejected one too,
// and a counter is never used twice
async function sendInvoice(z, inv, keep) {
  const keyPem = dec(z.key), cert = Buffer.from(z.prod.token, 'base64').toString();
  const now = new Date(Date.now() + 3 * 36e5), simp = !inv.buyer || !(inv.buyer.vat || inv.buyer.crn);
  const d = { id: inv.no, uuid: crypto.randomUUID(), date: now.toISOString().slice(0, 10), time: now.toISOString().slice(11, 19), supply: inv.supply, simplified: simp, kind: inv.kind || '388', ref: inv.ref, reason: inv.reason, icv: (z.icv || 0) + 1, pih: z.pih || PIH0, seller: seller(z.cfg), buyer: inv.buyer || null, lines: inv.lines };
  const s = signInvoice(d, keyPem, cert), doc = { ...s, uuid: d.uuid, icv: d.icv, simp };
  z.icv = d.icv; z.pih = s.hash;
  await keep(doc);
  return settle(await post(z, doc), doc, false);
}
// a document ZATCA has not received: exactly the same one again
const resendInvoice = async (z, doc) => settle(await post(z, doc), doc, true);
Object.assign(module.exports, { loadZ, saveZ, pub, onboard, sendInvoice, resendInvoice, switchEnv, outcome });
