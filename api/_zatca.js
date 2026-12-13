// ZATCA e-invoicing (Fatoora) phase 2: CSR, UBL 2.1 XML, XAdES signing, QR, Fatoora API client
const crypto = require('crypto');

const ENVS = {
  sandbox: { url: 'https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal', template: 'TSTZATCA-Code-Signing' },
  simulation: { url: 'https://gw-fatoora.zatca.gov.sa/e-invoicing/simulation', template: 'PREZATCA-Code-Signing' },
  production: { url: 'https://gw-fatoora.zatca.gov.sa/e-invoicing/core', template: 'ZATCA-Code-Signing' },
};
// hash ZATCA expects as "previous invoice hash" for the very first invoice
const FIRST_PIH = 'NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==';

/* ---------------- minimal DER ---------------- */
const len = n => (n < 128 ? Buffer.from([n]) : (() => { const b = []; while (n) { b.unshift(n & 255); n >>= 8; } return Buffer.from([0x80 | b.length, ...b]); })());
const tlv = (tag, body) => Buffer.concat([Buffer.from([tag]), len(body.length), body]);
const seq = (...x) => tlv(0x30, Buffer.concat(x));
const set = (...x) => tlv(0x31, Buffer.concat(x));
const int = n => tlv(0x02, Buffer.from([n]));
const oid = s => { const p = s.split('.').map(Number); const out = [p[0] * 40 + p[1]]; for (const v of p.slice(2)) { const b = [v & 127]; let x = v >> 7; while (x) { b.unshift((x & 127) | 128); x >>= 7; } out.push(...b); } return tlv(0x06, Buffer.from(out)); };
const utf8 = s => tlv(0x0c, Buffer.from(String(s), 'utf8'));
const printable = s => tlv(0x13, Buffer.from(String(s), 'ascii'));
const octet = b => tlv(0x04, b);
const bitstr = b => tlv(0x03, Buffer.concat([Buffer.from([0]), b]));
const ctx = (n, b, constructed = true) => tlv((constructed ? 0xa0 : 0x80) | n, b);
const rdn = (o, v) => set(seq(oid(o), v));
// read one TLV; returns { tag, start(body), end }
function rd(buf, pos) {
  const tag = buf[pos]; let l = buf[pos + 1], p = pos + 2;
  if (l & 0x80) { const k = l & 127; l = 0; for (let i = 0; i < k; i++) l = l * 256 + buf[p + i]; p += k; }
  return { tag, start: p, end: p + l };
}

/* ---------------- keys & CSR ---------------- */
function newKey() {
  const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'secp256k1' });
  return privateKey.export({ type: 'sec1', format: 'pem' });
}
const san = s => String(s || '').replace(/[|=]/g, ' ').trim();
function makeCsr(key, o) {
  const pub = crypto.createPublicKey(key).export({ type: 'spki', format: 'der' });
  const subject = seq(rdn('2.5.4.6', printable('SA')), rdn('2.5.4.11', utf8(o.branch || o.org)), rdn('2.5.4.10', utf8(o.org)), rdn('2.5.4.3', utf8(o.cn)));
  const dir = seq(rdn('2.5.4.4', utf8(`1-PLATINUM|2-1.0|3-${o.serial}`)), rdn('0.9.2342.19200300.100.1.1', utf8(o.vat)), rdn('2.5.4.12', utf8(o.types || '1100')),
    rdn('2.5.4.26', utf8(o.address)), rdn('2.5.4.15', utf8(o.industry || 'Elevator maintenance')));
  const exts = seq(
    seq(oid('1.3.6.1.4.1.311.20.2'), octet(printable(o.template))),
    seq(oid('2.5.29.17'), octet(seq(ctx(4, dir)))),
  );
  const attrs = ctx(0, seq(oid('1.2.840.113549.1.9.14'), set(exts)));
  const info = seq(int(0), subject, pub, attrs);
  const sig = crypto.createSign('sha256').update(info).sign(key);
  const der = seq(info, seq(oid('1.2.840.10045.4.3.2')), bitstr(sig));
  const pem = `-----BEGIN CERTIFICATE REQUEST-----\n${der.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE REQUEST-----\n`;
  return Buffer.from(pem).toString('base64');
}

/* ---------------- certificate helpers ---------------- */
// binarySecurityToken from ZATCA = base64(base64 DER)
const certB64 = token => Buffer.from(token, 'base64').toString('utf8');
function certInfo(cB64) {
  const der = Buffer.from(cB64, 'base64');
  const x = new crypto.X509Certificate(der);
  const top = rd(der, 0), tbs = rd(der, top.start), alg = rd(der, tbs.end), sv = rd(der, alg.end);
  return {
    issuer: x.issuer.split('\n').reverse().join(', '),
    serial: BigInt('0x' + x.serialNumber).toString(),
    sigValue: der.subarray(sv.start + 1, sv.end), // drop unused-bits byte
    publicKey: x.publicKey.export({ type: 'spki', format: 'der' }),
    validTo: x.validTo,
  };
}

/* ---------------- XML ---------------- */
// canonical (C14N) escaping: text and attribute values differ
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#xD;');
const escA = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;').replace(/\t/g, '&#x9;').replace(/\n/g, '&#xA;').replace(/\r/g, '&#xD;');
// element builder producing canonical-form XML (explicit end tags, attributes in canonical order, no whitespace)
const el = (name, attrs, ...kids) => {
  const a = attrs ? Object.entries(attrs).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => ` ${k}="${escA(v)}"`).join('') : '';
  return `<${name}${a}>${kids.flat().filter(k => k !== null && k !== undefined && k !== false).join('')}</${name}>`;
};
const t = (name, v, attrs) => (v === undefined || v === null || v === '' ? '' : el(name, attrs, esc(v)));
const amt = v => (Math.round((Number(v) || 0) * 100) / 100).toFixed(2);
const SAR = { currencyID: 'SAR' };

function address(a) {
  return el('cac:PostalAddress', null, t('cbc:StreetName', a.street), t('cbc:AdditionalStreetName', a.street2), t('cbc:BuildingNumber', a.building),
    t('cbc:PlotIdentification', a.plot), t('cbc:CitySubdivisionName', a.district), t('cbc:CityName', a.city), t('cbc:PostalZone', a.postal),
    el('cac:Country', null, t('cbc:IdentificationCode', a.country || 'SA')));
}
/*
 doc = { kind:'invoice'|'credit'|'debit', simplified:bool, no, uuid, date, time, icv, pih,
   seller:{ name, vat, crn, street, building, district, city, postal },
   buyer:{ name, vat, crn?, street, building, district, city, postal } | null,
   lines:[{ name, qty, price, rate, cat:'S'|'Z'|'E'|'O', reason_code, reason }],
   ref (original invoice no for notes), note_reason, supply_date, pay_code }
*/
function buildXml(doc) {
  const typeCode = { invoice: '388', debit: '383', credit: '381' }[doc.kind || 'invoice'];
  const lines = doc.lines.map((l, i) => {
    const net = Math.round(Number(l.qty) * Number(l.price) * 100) / 100, vat = Math.round(net * Number(l.rate) / 100 * 100) / 100;
    return { ...l, i: i + 1, net, vat, cat: l.cat || (Number(l.rate) > 0 ? 'S' : 'Z') };
  });
  const groups = {};
  for (const l of lines) { const k = `${l.cat}|${Number(l.rate)}|${l.reason_code || ''}`; const g = (groups[k] = groups[k] || { cat: l.cat, rate: Number(l.rate), reason_code: l.reason_code, reason: l.reason, net: 0, vat: 0 }); g.net += l.net; }
  for (const g of Object.values(groups)) { g.net = Math.round(g.net * 100) / 100; g.vat = Math.round(g.net * g.rate) / 100; }
  const net = lines.reduce((s, l) => s + l.net, 0), vat = Object.values(groups).reduce((s, g) => s + g.vat, 0), total = net + vat;
  const taxScheme = el('cac:TaxScheme', null, el('cbc:ID', { schemeAgencyID: '6', schemeID: 'UN/ECE 5153' }, 'VAT'));
  const s = doc.seller, b = doc.buyer;
  const body = [
    t('cbc:ProfileID', 'reporting:1.0'), t('cbc:ID', doc.no), t('cbc:UUID', doc.uuid), t('cbc:IssueDate', doc.date), t('cbc:IssueTime', doc.time),
    t('cbc:InvoiceTypeCode', typeCode, { name: doc.simplified ? '0200000' : '0100000' }),
    t('cbc:DocumentCurrencyCode', 'SAR'), t('cbc:TaxCurrencyCode', 'SAR'),
    doc.kind !== 'invoice' ? el('cac:BillingReference', null, el('cac:InvoiceDocumentReference', null, t('cbc:ID', doc.ref))) : '',
    el('cac:AdditionalDocumentReference', null, t('cbc:ID', 'ICV'), t('cbc:UUID', String(doc.icv))),
    el('cac:AdditionalDocumentReference', null, t('cbc:ID', 'PIH'), el('cac:Attachment', null, t('cbc:EmbeddedDocumentBinaryObject', doc.pih, { mimeCode: 'text/plain' }))),
    '<!--QR-->',
    el('cac:Signature', null, t('cbc:ID', 'urn:oasis:names:specification:ubl:signature:Invoice'), t('cbc:SignatureMethod', 'urn:oasis:names:specification:ubl:dsig:enveloped:xades')),
    el('cac:AccountingSupplierParty', null, el('cac:Party', null,
      s.crn ? el('cac:PartyIdentification', null, t('cbc:ID', s.crn, { schemeID: 'CRN' })) : '', address(s),
      el('cac:PartyTaxScheme', null, t('cbc:CompanyID', s.vat), el('cac:TaxScheme', null, t('cbc:ID', 'VAT'))),
      el('cac:PartyLegalEntity', null, t('cbc:RegistrationName', s.name)))),
    el('cac:AccountingCustomerParty', null, b ? el('cac:Party', null,
      b.crn && !b.vat ? el('cac:PartyIdentification', null, t('cbc:ID', b.crn, { schemeID: 'CRN' })) : '',
      b.street || b.city ? address(b) : '',
      b.vat ? el('cac:PartyTaxScheme', null, t('cbc:CompanyID', b.vat), el('cac:TaxScheme', null, t('cbc:ID', 'VAT'))) : '',
      el('cac:PartyLegalEntity', null, t('cbc:RegistrationName', b.name))) : ''),
    doc.supply_date ? el('cac:Delivery', null, t('cbc:ActualDeliveryDate', doc.supply_date)) : '',
    el('cac:PaymentMeans', null, t('cbc:PaymentMeansCode', doc.pay_code || '10'), doc.kind !== 'invoice' ? t('cbc:InstructionNote', doc.note_reason || 'Correction') : ''),
    el('cac:TaxTotal', null, t('cbc:TaxAmount', amt(vat), SAR)),
    el('cac:TaxTotal', null, t('cbc:TaxAmount', amt(vat), SAR), Object.values(groups).map(g => el('cac:TaxSubtotal', null,
      t('cbc:TaxableAmount', amt(g.net), SAR), t('cbc:TaxAmount', amt(g.vat), SAR),
      el('cac:TaxCategory', null, el('cbc:ID', { schemeAgencyID: '6', schemeID: 'UN/ECE 5305' }, g.cat), t('cbc:Percent', amt(g.rate)),
        g.cat !== 'S' ? t('cbc:TaxExemptionReasonCode', g.reason_code) : '', g.cat !== 'S' ? t('cbc:TaxExemptionReason', g.reason) : '', taxScheme)))),
    el('cac:LegalMonetaryTotal', null, t('cbc:LineExtensionAmount', amt(net), SAR), t('cbc:TaxExclusiveAmount', amt(net), SAR), t('cbc:TaxInclusiveAmount', amt(total), SAR),
      t('cbc:AllowanceTotalAmount', '0.00', SAR), t('cbc:PrepaidAmount', '0.00', SAR), t('cbc:PayableAmount', amt(total), SAR)),
    lines.map(l => el('cac:InvoiceLine', null, t('cbc:ID', String(l.i)), t('cbc:InvoicedQuantity', String(Number(l.qty)), { unitCode: 'PCE' }), t('cbc:LineExtensionAmount', amt(l.net), SAR),
      el('cac:TaxTotal', null, t('cbc:TaxAmount', amt(l.vat), SAR), t('cbc:RoundingAmount', amt(l.net + l.vat), SAR)),
      el('cac:Item', null, t('cbc:Name', l.name || '-'), el('cac:ClassifiedTaxCategory', null, t('cbc:ID', l.cat), t('cbc:Percent', amt(l.rate)), el('cac:TaxScheme', null, t('cbc:ID', 'VAT')))),
      el('cac:Price', null, t('cbc:PriceAmount', String(Number(l.price)), SAR)))),
  ];
  const xml = '<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2">'
    + '<!--EXT-->' + body.flat().join('') + '</Invoice>';
  return { xml, totals: { net: Math.round(net * 100) / 100, vat: Math.round(vat * 100) / 100, total: Math.round(total * 100) / 100 } };
}

/* ---------------- signing ---------------- */
// the XML is generated in canonical form, so hashing = drop the excluded parts (UBLExtensions, QR reference, cac:Signature)
function invoiceHash(xml) {
  const pure = xml.replace('<!--EXT-->', '').replace('<!--QR-->', '').replace(/<cac:Signature>.*?<\/cac:Signature>/, '');
  return crypto.createHash('sha256').update(pure, 'utf8').digest('base64');
}
const hexB64 = s => Buffer.from(crypto.createHash('sha256').update(s, 'utf8').digest('hex')).toString('base64');
function tlvQr(fields) {
  const parts = [];
  fields.forEach((v, i) => { if (v === undefined) return; const b = Buffer.isBuffer(v) ? v : Buffer.from(String(v), 'utf8'); parts.push(Buffer.from([i + 1, b.length]), b); });
  return Buffer.concat(parts).toString('base64');
}
const DS = 'http://www.w3.org/2000/09/xmldsig#', XADES = 'http://uri.etsi.org/01903/v1.3.2#';
function signXml(built, doc, key, cB64, signingTime) {
  const { xml, totals } = built;
  const hash = invoiceHash(xml);
  const sig = crypto.createSign('sha256').update(Buffer.from(hash, 'base64')).sign(key, 'base64');
  const ci = certInfo(cB64);
  const certHash = hexB64(cB64);
  const time = signingTime || new Date().toISOString().slice(0, 19);
  const props = `<xades:SignedProperties xmlns:xades="${XADES}" Id="xadesSignedProperties"><xades:SignedSignatureProperties><xades:SigningTime>${time}</xades:SigningTime><xades:SigningCertificate><xades:Cert><xades:CertDigest><ds:DigestMethod xmlns:ds="${DS}" Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"></ds:DigestMethod><ds:DigestValue xmlns:ds="${DS}">${certHash}</ds:DigestValue></xades:CertDigest><xades:IssuerSerial><ds:X509IssuerName xmlns:ds="${DS}">${esc(ci.issuer)}</ds:X509IssuerName><ds:X509SerialNumber xmlns:ds="${DS}">${ci.serial}</ds:X509SerialNumber></xades:IssuerSerial></xades:Cert></xades:SigningCertificate></xades:SignedSignatureProperties></xades:SignedProperties>`;
  const propsHash = hexB64(props);
  const propsInDoc = props.replace(` xmlns:xades="${XADES}"`, '').replace(new RegExp(` xmlns:ds="${DS.replace(/[.#/]/g, '\\$&')}"`, 'g'), '');
  const ext = `<ext:UBLExtensions><ext:UBLExtension><ext:ExtensionURI>urn:oasis:names:specification:ubl:dsig:enveloped:xades</ext:ExtensionURI><ext:ExtensionContent><sig:UBLDocumentSignatures xmlns:sig="urn:oasis:names:specification:ubl:schema:xsd:CommonSignatureComponents-2" xmlns:sac="urn:oasis:names:specification:ubl:schema:xsd:SignatureAggregateComponents-2" xmlns:sbc="urn:oasis:names:specification:ubl:schema:xsd:SignatureBasicComponents-2"><sac:SignatureInformation><cbc:ID>urn:oasis:names:specification:ubl:signature:1</cbc:ID><sbc:ReferencedSignatureID>urn:oasis:names:specification:ubl:signature:Invoice</sbc:ReferencedSignatureID><ds:Signature xmlns:ds="${DS}" Id="signature"><ds:SignedInfo><ds:CanonicalizationMethod Algorithm="http://www.w3.org/2006/12/xml-c14n11"></ds:CanonicalizationMethod><ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256"></ds:SignatureMethod><ds:Reference Id="invoiceSignedData" URI=""><ds:Transforms><ds:Transform Algorithm="http://www.w3.org/TR/1999/REC-xpath-19991116"><ds:XPath>not(//ancestor-or-self::ext:UBLExtensions)</ds:XPath></ds:Transform><ds:Transform Algorithm="http://www.w3.org/TR/1999/REC-xpath-19991116"><ds:XPath>not(//ancestor-or-self::cac:Signature)</ds:XPath></ds:Transform><ds:Transform Algorithm="http://www.w3.org/TR/1999/REC-xpath-19991116"><ds:XPath>not(//ancestor-or-self::cac:AdditionalDocumentReference[cbc:ID='QR'])</ds:XPath></ds:Transform><ds:Transform Algorithm="http://www.w3.org/2006/12/xml-c14n11"></ds:Transform></ds:Transforms><ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"></ds:DigestMethod><ds:DigestValue>${hash}</ds:DigestValue></ds:Reference><ds:Reference Type="http://www.w3.org/2000/09/xmldsig#SignatureProperties" URI="#xadesSignedProperties"><ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"></ds:DigestMethod><ds:DigestValue>${propsHash}</ds:DigestValue></ds:Reference></ds:SignedInfo><ds:SignatureValue>${sig}</ds:SignatureValue><ds:KeyInfo><ds:X509Data><ds:X509Certificate>${cB64}</ds:X509Certificate></ds:X509Data></ds:KeyInfo><ds:Object><xades:QualifyingProperties xmlns:xades="${XADES}" Target="signature">${propsInDoc}</xades:QualifyingProperties></ds:Object></ds:Signature></sac:SignatureInformation></sig:UBLDocumentSignatures></ext:ExtensionContent></ext:UBLExtension></ext:UBLExtensions>`;
  const pub = crypto.createPublicKey(key).export({ type: 'spki', format: 'der' });
  const qr = tlvQr([doc.seller.name, doc.seller.vat, `${doc.date}T${doc.time}`, totals.total.toFixed(2), totals.vat.toFixed(2), hash, sig, pub, doc.simplified ? ci.sigValue : undefined]);
  const qrRef = `<cac:AdditionalDocumentReference><cbc:ID>QR</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${qr}</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>`;
  const signed = '<?xml version="1.0" encoding="UTF-8"?>' + xml.replace('<!--EXT-->', ext).replace('<!--QR-->', qrRef);
  return { xml: signed, hash, qr, totals };
}
// QR from an XML ZATCA returns (cleared standard invoices)
const qrFromXml = xml => { const m = /<cbc:ID>QR<\/cbc:ID>.*?<cbc:EmbeddedDocumentBinaryObject[^>]*>([^<]+)</s.exec(xml); return m ? m[1] : null; };

/* ---------------- API ---------------- */
async function zatcaApi(env, path, { body, auth, otp, clearance } = {}) {
  const h = { 'Content-Type': 'application/json', Accept: 'application/json', 'Accept-Language': 'en', 'Accept-Version': 'V2' };
  if (otp) h.OTP = String(otp);
  if (auth) h.Authorization = 'Basic ' + Buffer.from(`${auth.token}:${auth.secret}`).toString('base64');
  if (clearance !== undefined) h['Clearance-Status'] = clearance ? '1' : '0';
  const r = await fetch(ENVS[env].url + path, { method: 'POST', headers: h, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(25000) });
  const text = await r.text();
  let data; try { data = JSON.parse(text); } catch { data = { raw: text }; }
  return { status: r.status, data };
}
module.exports = { ENVS, FIRST_PIH, newKey, makeCsr, certB64, certInfo, buildXml, invoiceHash, tlvQr, signXml, qrFromXml, zatcaApi };
