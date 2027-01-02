// The tax invoice as a PDF/A-3 file with ZATCA's XML inside it — the format the e-invoicing rules require when a business
// customer gets a PDF. Made in the browser (it draws Arabic properly) with no library: each page is one picture, plus the
// attached XML, the sRGB profile and the PDF/A-3b marking. Used by the invoice window (v-acc.js) and the shared link (inv.html).
const W = 1654, H = 2339, M = 110; // A4 at 200 dpi
const n2 = v => Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const iso = s => `\u2068${s}\u2069`; // a number or a Latin code keeps its own direction inside Arabic text

let assets;
async function load() {
  return (assets = assets || (async () => {
    const F = 'EinvAr', f = (n, w, r) => new FontFace(F, `url(/fonts/ibm-plex-sans-arabic-${n}-normal.woff2)`, { weight: w, unicodeRange: r });
    const AR = 'U+0600-06FF,U+0750-077F,U+0870-08FF,U+200C-200E,U+2010-2011,U+FB50-FDFF,U+FE70-FEFC', LA = 'U+0000-00FF,U+2000-200B,U+2013-2022';
    const fonts = [f('arabic-400', '400', AR), f('arabic-700', '700', AR), f('latin-400', '400', LA), f('latin-700', '700', LA)];
    for (const x of fonts) document.fonts.add(await x.load());
    if (!window.qrcode) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = '/js/vendor/qrcode.js'; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
    const r = await fetch('/js/vendor/srgb.icc'); if (!r.ok) throw new Error('icc');
    return { icc: new Uint8Array(await r.arrayBuffer()) };
  })().catch(e => { assets = null; throw e; }));
}

export function docTitle(i) { return i.doc_type === 'credit' ? 'إشعار دائن' : i.doc_type === 'debit' ? 'إشعار مدين' : i.simplified ? 'فاتورة ضريبية مبسطة' : 'فاتورة ضريبية'; }
const addr = a => (a && a.city ? [a.building, a.street, a.district, a.city, a.postal].filter(Boolean).map(iso).join('، ') : '');

function draw(d) {
  const s = d.seller, i = d.invoice, pages = [];
  let c, y;
  const font = (px, b) => { c.font = `${b ? 700 : 400} ${px}px EinvAr, Tahoma, sans-serif`; };
  const text = (v, x, yy, { size = 27, bold = false, color = '#1f1a14', align = 'right' } = {}) => { font(size, bold); c.fillStyle = color; c.textAlign = align; c.direction = 'rtl'; c.fillText(v, x, yy); };
  const wrap = (v, width, size, bold) => {
    font(size, bold); const out = [];
    for (const para of String(v || '').split('\n')) {
      let line = '';
      for (let w of para.split(' ')) {
        while (c.measureText(w).width > width) { let k = w.length - 1; while (k > 1 && c.measureText(w.slice(0, k)).width > width) k--; if (line) { out.push(line); line = ''; } out.push(w.slice(0, k)); w = w.slice(k); }
        const t = line ? line + ' ' + w : w;
        if (c.measureText(t).width > width) { out.push(line); line = w; } else line = t;
      }
      out.push(line);
    }
    return out;
  };
  const rule = (yy, color = '#d9ccb0', h = 2) => { c.fillStyle = color; c.fillRect(M, yy, W - 2 * M, h); };
  const page = () => { const cv = document.createElement('canvas'); cv.width = W; cv.height = H; c = cv.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, W, H); pages.push(cv); y = M; };
  const para = (v, x, width, o = {}) => { for (const l of wrap(v, width, o.size || 27, o.bold)) { text(l, x, y, o); y += (o.size || 27) * 1.55; } };
  const R = W - M, half = (W - 2 * M - 40) / 2, grey = '#6f614b';

  page(); y += 30;
  text(docTitle(i), M, y, { size: 44, bold: true, align: 'left' });
  const top = y;
  para(s.name, R, half + 60, { size: 38, bold: true });
  para(s.address, R, half, { size: 25, color: grey });
  text(`الرقم الضريبي: ${iso(s.vat)}`, R, y, { size: 25, color: grey }); y += 40;
  if (s.crn) { text(`السجل التجاري: ${iso(s.crn)}`, R, y, { size: 25, color: grey }); y += 40; }
  text(iso(i.no), M, top + 58, { size: 31, bold: true, align: 'left' });
  text(`تاريخ الإصدار: ${iso(`${i.issue_date || i.date} ${i.issue_time || i.time}`)}`, M, top + 102, { size: 25, color: grey, align: 'left' });
  text(`تاريخ التوريد: ${iso(i.date)}`, M, top + 142, { size: 25, color: grey, align: 'left' });
  y = Math.max(y, top + 170); rule(y, '#a8792a', 4); y += 56;

  const y0 = y; text('العميل', R, y, { size: 24, color: grey }); y += 42;
  para(i.party, R, half, { size: 29, bold: true });
  if (i.party_vat) { text(`الرقم الضريبي: ${iso(i.party_vat)}`, R, y, { size: 25 }); y += 40; }
  if (i.party_cr) { text(`السجل التجاري: ${iso(i.party_cr)}`, R, y, { size: 25 }); y += 40; }
  if (addr(i.party_addr)) para(addr(i.party_addr), R, half, { size: 25 });
  const yr = y; y = y0; const X2 = M + half;
  text('التفاصيل', X2, y, { size: 24, color: grey }); y += 42;
  if (i.orig_no) { text(`الفاتورة الأصلية: ${iso(i.orig_no)}`, X2, y, { size: 25 }); y += 40; }
  if (i.reason) para(`السبب: ${i.reason}`, X2, half, { size: 25 });
  if (i.due_date && i.doc_type === 'invoice') { text(`تاريخ الاستحقاق: ${iso(i.due_date)}`, X2, y, { size: 25 }); y += 40; }
  text('العملة: ريال سعودي', X2, y, { size: 25 }); y += 40;
  y = Math.max(y, yr) + 24;

  // right edge of each column, from the right
  const cols = [['البيان', R - 12, 440], ['الكمية', 1070], ['السعر', 940], ['الخاضع للضريبة', 790], ['النسبة', 580], ['الضريبة', 460], ['الإجمالي', 290]];
  const headRow = () => { c.fillStyle = '#f6efe0'; c.fillRect(M, y - 36, W - 2 * M, 56); for (const [h, x] of cols) text(h, x, y, { size: 23, bold: true }); y += 62; };
  headRow();
  for (const l of i.lines) {
    const ls = wrap(l.desc || '-', cols[0][2], 25);
    if (y + ls.length * 38 > H - 260) { page(); y += 40; headRow(); }
    [l.qty, n2(l.price), n2(l.net), `${Number(l.vat_rate)}%`, n2(l.vat), n2(l.total)].forEach((v, k) => text(iso(Number.isFinite(v) ? String(v) : v), cols[k + 1][1], y, { size: 25 }));
    for (const x of ls) { text(x, cols[0][1], y, { size: 25 }); y += 38; }
    rule(y - 18); y += 26;
  }
  if (y > H - 620) { page(); y += 40; }
  y += 24;
  const qy = y, q = window.qrcode(0, 'M'); q.addData(i.qr); q.make();
  const nq = q.getModuleCount(), px = Math.max(3, Math.floor(400 / nq)), qx = R - nq * px;
  c.fillStyle = '#000'; for (let a = 0; a < nq; a++) for (let b = 0; b < nq; b++) if (q.isDark(a, b)) c.fillRect(qx + b * px, qy + a * px, px, px);
  for (const [k, v, big] of [['الإجمالي قبل الضريبة', i.subtotal], ['ضريبة القيمة المضافة', i.vat], ['الإجمالي شامل الضريبة', i.total, true]]) {
    if (big) { c.fillStyle = '#1f1a14'; c.fillRect(M, y - 22, 700, 3); y += 26; }
    text(k, M + 700, y + 10, { size: big ? 30 : 27, bold: !!big }); text(`${iso(n2(v))} ر.س`, M, y + 10, { size: big ? 33 : 27, bold: true, align: 'left' }); y += 56;
  }
  y = Math.max(y, qy + nq * px) + 50;
  if (i.notes) { for (const l of wrap(i.notes, W - 2 * M, 24)) { if (y > H - M) { page(); y += 40; } text(l, R, y, { size: 24, color: grey }); y += 38; } }
  if (pages.length > 1) pages.forEach((p, k) => { c = p.getContext('2d'); text(iso(`${k + 1} / ${pages.length}`), W / 2, H - 50, { size: 22, color: grey, align: 'center' }); });
  return pages;
}

/* ---------------- the PDF/A-3b file ---------------- */
const enc = new TextEncoder();
const hex16 = s => { let h = 'FEFF'; for (let i = 0; i < s.length; i++) h += s.charCodeAt(i).toString(16).padStart(4, '0'); return `<${h.toUpperCase()}>`; };
const xesc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// images: [{ jpeg: Uint8Array, w, h }]; xml: string; id: 32 hex digits
export function pdfA3({ images, xml, xmlName, icc, title, id, now = new Date() }) {
  const parts = [], at = []; let size = 0;
  const put = b => { const u = typeof b === 'string' ? enc.encode(b) : b; parts.push(u); size += u.length; };
  const obj = (n, dict, stream) => { at[n] = size; put(`${n} 0 obj\n`); if (stream) { put(`<<${dict}/Length ${stream.length}>>\nstream\n`); put(stream); put('\nendstream'); } else put(dict); put('\nendobj\n'); };
  const t = now.toISOString().slice(0, 19), pd = `(D:${t.replace(/[-:T]/g, '')}Z)`, x = enc.encode(xml);
  put('%PDF-1.7\n'); put(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  const first = 7, kids = images.map((_, k) => `${first + k * 3} 0 R`).join(' ');
  obj(1, `<</Type/Catalog/Pages 2 0 R/Metadata 3 0 R/Lang(ar-SA)/OutputIntents[<</Type/OutputIntent/S/GTS_PDFA1/OutputConditionIdentifier(sRGB)/Info(sRGB IEC61966-2.1)/DestOutputProfile 4 0 R>>]/AF[5 0 R]/Names<</EmbeddedFiles<</Names[(${xmlName})5 0 R]>>>>>>`);
  obj(2, `<</Type/Pages/Count ${images.length}/Kids[${kids}]>>`);
  const xmp = `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>\n<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:xmp="http://ns.adobe.com/xap/1.0/"><pdfaid:part>3</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance><dc:format>application/pdf</dc:format><dc:title><rdf:Alt><rdf:li xml:lang="x-default">${xesc(title)}</rdf:li></rdf:Alt></dc:title><xmp:CreateDate>${t}Z</xmp:CreateDate><xmp:ModifyDate>${t}Z</xmp:ModifyDate></rdf:Description></rdf:RDF></x:xmpmeta>\n<?xpacket end="w"?>`;
  obj(3, '/Type/Metadata/Subtype/XML', enc.encode(xmp));
  obj(4, '/N 3', icc);
  obj(5, `<</Type/Filespec/F(${xmlName})/UF${hex16(xmlName)}/Desc${hex16('ZATCA e-invoice XML')}/AFRelationship/Alternative/EF<</F 6 0 R/UF 6 0 R>>>>`);
  obj(6, `/Type/EmbeddedFile/Subtype/text#2Fxml/Params<</Size ${x.length}/ModDate${pd}>>`, x);
  images.forEach((im, k) => {
    const n = first + k * 3;
    obj(n, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 595.28 841.89]/Resources<</XObject<</I ${n + 2} 0 R>>>>/Contents ${n + 1} 0 R>>`);
    obj(n + 1, '', enc.encode('q 595.28 0 0 841.89 0 0 cm /I Do Q'));
    obj(n + 2, `/Type/XObject/Subtype/Image/Width ${im.w}/Height ${im.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode`, im.jpeg);
  });
  const xref = size, total = at.length;
  put(`xref\n0 ${total}\n0000000000 65535 f \n` + at.slice(1).map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join(''));
  put(`trailer\n<</Size ${total}/Root 1 0 R/ID[<${id}><${id}>]>>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(size); let p = 0; for (const u of parts) { out.set(u, p); p += u.length; }
  return out;
}

// d = what the server returns for one invoice ({ seller, invoice, xml, file })
export async function invoicePdf(d) {
  const { icc } = await load(), images = [];
  for (const cv of draw(d)) { const b = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.9)); images.push({ jpeg: new Uint8Array(await b.arrayBuffer()), w: W, h: H }); }
  const id = [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, '0')).join('');
  return pdfA3({ images, xml: d.xml, xmlName: d.file + '.xml', icc, title: `${docTitle(d.invoice)} ${d.invoice.no}`, id });
}
export function saveFile(data, name, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000); }
export async function downloadInvoice(d, kind) {
  if (kind === 'xml') return saveFile(d.xml, d.file + '.xml', 'application/xml');
  saveFile(await invoicePdf(d), d.file + '.pdf', 'application/pdf');
}
