// A formatted Excel workbook, written by hand (no library), for every report the site exports.
//
// Every export used to hand plain rows to a library that writes no styling at all, so a report opened
// in Excel as bare text: no header colour, no column widths, numbers stored as text, the title squeezed
// into the first cell. This writer gives every sheet the same professional layout:
//
//   • a title block: the report name large and bold across the sheet, then the company / period /
//     printed-by lines in grey, and a gold rule under it
//   • a dark header row (white bold text, wrapped, centred) that stays frozen and carries a filter
//   • thin borders, light zebra rows, right-to-left sheets in Arabic
//   • real numbers (thousands separators; percentages as %), real dates and date-times
//   • totals rows ("الإجمالي", "Total", …) in bold on a tinted band
//   • column widths fitted to the content, and print setup: landscape, fit to one page wide,
//     header row repeated on every page, page numbers in the footer
//
// Input is what every screen already builds: [{ name, rows: [[...], ...] }]. The rows before the
// header (title, company, period, printed by) are recognised as the title block, the first full row
// of labels as the header. A sheet may instead be given explicitly as
// { name, title, meta: [..], columns: [{ header, type, width }], rows, rtl }.
// Works in the browser and in Node (pure JS; the zip uses the "stored" method, so no compression API).

const NAVY = 'FF1B2A4A', GOLD = 'FF9A6F1F', ZEBRA = 'FFF7F5F0', TOTAL = 'FFF3E9D2', LINE = 'FFD9D4C7', MUTED = 'FF6B7280';

/* ---------------- zip (stored) ---------------- */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const enc = new TextEncoder();
export function zipStore(files) {
  const parts = [], central = []; let off = 0;
  for (const f of files) {
    const name = enc.encode(f.name), data = typeof f.data === 'string' ? enc.encode(f.data) : f.data, crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
    lh.setUint16(10, 0, true); lh.setUint16(12, 0x21, true); lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true);
    lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    parts.push(new Uint8Array(lh.buffer), name, data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
    ch.setUint16(12, 0, true); ch.setUint16(14, 0x21, true); ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true);
    ch.setUint16(28, name.length, true); ch.setUint32(42, off, true);
    central.push(new Uint8Array(ch.buffer), name);
    off += 30 + name.length + data.length;
  }
  const cdLen = central.reduce((n, p) => n + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, cdLen, true); end.setUint32(16, off, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)], out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let p = 0; for (const a of all) { out.set(a, p); p += a.length; }
  return out;
}

/* ---------------- values ---------------- */
const xesc = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const col = i => { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
const blank = v => v === null || v === undefined || v === '';
const AR_DIGITS = /[٠-٩]/g, toLatin = s => s.replace(AR_DIGITS, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
const serial = (y, m, d, hh = 0, mm = 0) => { const t = Date.UTC(y, m - 1, d, hh, mm); return isNaN(t) ? null : t / 86400000 + 25569; };
// what a cell really is: a number, a percentage, a date or date-time, or text. A string of digits with a
// leading zero (an ID, an IBAN, a phone) or longer than 15 digits stays text so nothing is lost.
export function typed(v) {
  if (blank(v)) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? { k: 'n', v, dec: !Number.isInteger(v) } : { k: 's', v: String(v) };
  if (typeof v === 'boolean') return { k: 's', v: v ? '✓' : '✗' };
  if (v instanceof Date) return isNaN(v) ? null : { k: 'dt', v: v.getTime() / 86400000 + 25569 };
  if (typeof v === 'object') return { k: 's', v: JSON.stringify(v) };
  const s = String(v).trim(), l = toLatin(s);
  let m = l.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s،,]+(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z)?)?$/);
  if (m) { const n = serial(+m[1], +m[2], +m[3], +(m[4] || 0), +(m[5] || 0)); if (n !== null) return { k: m[4] ? 'dt' : 'd', v: n }; }
  m = l.match(/^(\d{1,2}):(\d{2})[\s،,]+(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/); // "07:29 ،2026/11/14"
  if (m) { const n = serial(+m[3], +m[4], +m[5], +m[1], +m[2]); if (n !== null) return { k: 'dt', v: n }; }
  m = l.match(/^(-?)(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*%$/);
  if (m) return { k: 'p', v: Number(m[1] + m[2].replace(/,/g, '') + (m[3] || '')) / 100 };
  m = l.match(/^(-|−)?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?$/);
  if (m && !(m[2].length > 1 && m[2][0] === '0' && !m[2].includes(',')) && m[2].replace(/,/g, '').length <= 15) {
    const n = Number((m[1] ? '-' : '') + m[2].replace(/,/g, '') + (m[3] || ''));
    if (Number.isFinite(n)) return { k: 'n', v: n, dec: !!m[3] };
  }
  return { k: 's', v: s };
}
const shown = v => { const t = typed(v); if (!t) return ''; if (t.k === 'n') return t.v.toLocaleString('en-US', { maximumFractionDigits: 2 }); if (t.k === 'p') return '100.0%'; if (t.k === 'd') return '2026-01-01'; if (t.k === 'dt') return '2026-01-01 00:00'; return t.v; };
const width = s => { s = String(s); let w = 0; for (const ch of s) w += /[؀-ۿ]/.test(ch) ? 1.15 : ch.charCodeAt(0) > 0x2000 ? 1.6 : 1; return w; };
const TOTAL_RE = /^(الإجمالي|إجمالي|الاجمالي|اجمالي|المجموع|مجموع|الصافي|total|grand total|subtotal|sum|net)(?=$|[\s:：(（-])/i;
const isTotal = row => row.slice(0, 3).some(v => typeof v === 'string' && TOTAL_RE.test(v.trim()));

/* ---------------- reading a plain sheet ---------------- */
// Finds the header among the plain rows: the first row of labels (no numbers, no dates) that fills most
// of the sheet's width and has rows under it. What comes before it is the title block.
export function shape(s) {
  if (s.columns) return { name: s.name, rtl: s.rtl, title: s.title || '', meta: s.meta || [], header: s.columns.map(c => c.header), types: s.columns.map(c => c.type), widths: s.columns.map(c => c.width), body: s.rows || [], group: s.group, bodyMerges: s.bodyMerges, foot: s.foot };
  const rows = (s.rows || []).map(r => { const a = (r || []).slice(); while (a.length && blank(a[a.length - 1])) a.pop(); return a; });
  const ncol = Math.max(1, ...rows.map(r => r.length));
  const filled = r => r.filter(v => !blank(v)).length;
  const labels = r => r.every(v => blank(v) || ((typeof v === 'string') && typed(v).k === 's'));
  let h = rows.findIndex((r, i) => filled(r) >= Math.max(2, Math.ceil(ncol * 0.6)) && labels(r) && i < rows.length - 1);
  if (h < 0) h = rows.length && labels(rows[0]) && filled(rows[0]) > 1 ? 0 : -1;
  const pre = h > 0 ? rows.slice(0, h).filter(r => filled(r)) : [];
  // a sheet that starts straight at its header gets the report's own title and lines (defaultTitle/defaultMeta)
  const title = s.title || (pre.length ? String(pre[0].find(v => !blank(v))) : s.defaultTitle || '');
  const meta = !s.title && !pre.length ? (s.defaultMeta || []) : (s.title ? pre : pre.slice(1)).map(r => { const v = r.filter(x => !blank(x)).map(x => /^[\x20-\x7E]+$/.test(String(x)) ? '\u200E' + String(x) + '\u200E' : String(x)); return v.length > 1 && typeof r[0] === 'string' && /[^\d\s]/.test(r[0]) ? `${v[0]}: ${v.slice(1).join('  —  ')}` : v.join('  ·  '); });
  return { name: s.name, rtl: s.rtl, title, meta, header: h >= 0 ? rows[h] : null, body: rows.slice(h + 1), ncol };
}

/* ---------------- styles ---------------- */
// cellXfs index → meaning (kept in step with STYLES below)
const X = { def: 0, title: 1, meta: 2, head: 3, txt: 4, int: 5, dec: 6, pct: 7, date: 8, dtm: 9, txtZ: 10, intZ: 11, decZ: 12, pctZ: 13, dateZ: 14, dtmZ: 15, totTxt: 16, totInt: 17, totDec: 18, totPct: 19, rule: 20 };
const stylesFor = rtl => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="4"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/><numFmt numFmtId="165" formatCode="yyyy-mm-dd hh:mm"/><numFmt numFmtId="166" formatCode="#,##0.00"/><numFmt numFmtId="167" formatCode="0.0%"/></numFmts>
<fonts count="5">
<font><sz val="11"/><color rgb="FF1F2937"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="16"/><color rgb="${NAVY}"/><name val="Calibri"/><family val="2"/></font>
<font><sz val="10"/><color rgb="${MUTED}"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="11"/><color rgb="${NAVY}"/><name val="Calibri"/><family val="2"/></font>
</fonts>
<fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="${NAVY}"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="${ZEBRA}"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="${TOTAL}"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="4"><border><left/><right/><top/><bottom/><diagonal/></border>
<border><left style="thin"><color rgb="${LINE}"/></left><right style="thin"><color rgb="${LINE}"/></right><top style="thin"><color rgb="${LINE}"/></top><bottom style="thin"><color rgb="${LINE}"/></bottom><diagonal/></border>
<border><left style="thin"><color rgb="${LINE}"/></left><right style="thin"><color rgb="${LINE}"/></right><top style="medium"><color rgb="${GOLD}"/></top><bottom style="medium"><color rgb="${GOLD}"/></bottom><diagonal/></border>
<border><left/><right/><top/><bottom style="medium"><color rgb="${GOLD}"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="21">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center" readingOrder="0"/></xf>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="${rtl ? 'right' : 'left'}" vertical="center" indent="1"/></xf>
<xf numFmtId="3" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="166" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="167" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${rtl ? 'right' : 'left'}" vertical="center" indent="1"/></xf>
<xf numFmtId="3" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="166" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="167" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="164" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="165" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="4" fillId="4" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${rtl ? 'right' : 'left'}" vertical="center" indent="1"/></xf>
<xf numFmtId="3" fontId="4" fillId="4" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="166" fontId="4" fillId="4" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="167" fontId="4" fillId="4" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="3" xfId="0" applyBorder="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

/* ---------------- one sheet ---------------- */
const MAX_ROWS = 200000;
function sheetXml(sh, rtlDefault, brand = null) {
  const rtl = sh.rtl ?? rtlDefault;
  const header = sh.header || [];
  const body = sh.body.slice(0, MAX_ROWS);
  const ncol = Math.max(1, header.length, sh.ncol || 0, ...body.slice(0, 2000).map(r => (r || []).length));
  const out = [], merges = [];
  let r = 0;
  // the logo band (the picture itself is anchored to it, see brandDrawing)
  if (brand) { r++; out.push(`<row r="${r}" ht="${BAND_PT}" customHeight="1"/>`); }
  const textCell = (c, row, v, s) => `<c r="${col(c)}${row}" t="inlineStr" s="${s}"><is><t xml:space="preserve">${xesc(String(v).slice(0, 32000))}</t></is></c>`;
  // title block
  if (sh.title) { r++; out.push(`<row r="${r}" ht="28" customHeight="1">${textCell(0, r, sh.title, X.title)}</row>`); if (ncol > 1) merges.push(`A${r}:${col(ncol - 1)}${r}`); }
  for (const m of sh.meta || []) { r++; out.push(`<row r="${r}" ht="17" customHeight="1">${textCell(0, r, m, X.meta)}</row>`); if (ncol > 1) merges.push(`A${r}:${col(ncol - 1)}${r}`); }
  if (sh.title || (sh.meta || []).length) { r++; out.push(`<row r="${r}" ht="6" customHeight="1">${Array.from({ length: ncol }, (_, c) => `<c r="${col(c)}${r}" s="${X.rule}"/>`).join('')}</row>`); r++; out.push(`<row r="${r}" ht="8" customHeight="1"/>`); }
  // header — optionally under a row of column groups ({ label, from, span }), like a payroll sheet's
  // «الاستحقاقات / الاستقطاعات»: a grouped column's label sits under its group, an ungrouped one spans both rows
  let headRow = 0, headTop = 0;
  const group = header.length && Array.isArray(sh.group) && sh.group.length ? sh.group : null;
  if (group) {
    r++; headTop = r;
    const inG = c => group.find(g => c >= g.from && c < g.from + g.span);
    out.push(`<row r="${r}" ht="24" customHeight="1">${Array.from({ length: ncol }, (_, c) => { const g = inG(c); return textCell(c, r, g ? (c === g.from ? g.label : '') : blank(header[c]) ? '' : header[c], X.head); }).join('')}</row>`);
    for (const g of group) if (g.span > 1) merges.push(`${col(g.from)}${r}:${col(g.from + g.span - 1)}${r}`);
    for (let c = 0; c < ncol; c++) if (!inG(c)) merges.push(`${col(c)}${r}:${col(c)}${r + 1}`);
    r++; headRow = r;
    out.push(`<row r="${r}" ht="30" customHeight="1">${Array.from({ length: ncol }, (_, c) => textCell(c, r, inG(c) && !blank(header[c]) ? header[c] : '', X.head)).join('')}</row>`);
  } else if (header.length) {
    r++; headRow = headTop = r;
    out.push(`<row r="${r}" ht="30" customHeight="1">${Array.from({ length: ncol }, (_, c) => textCell(c, r, blank(header[c]) ? '' : header[c], X.head)).join('')}</row>`);
  }
  const bodyStart = r + 1;
  // body
  const types = sh.types || [];
  let z = 0;
  for (const row0 of body) {
    const row = row0 || [];
    r++;
    if (!row.some(v => !blank(v))) { out.push(`<row r="${r}"/>`); z = 0; continue; }
    const tot = isTotal(row), zebra = !tot && (z++ % 2 === 1);
    const cells = [];
    for (let c = 0; c < ncol; c++) {
      const v = row[c], forced = types[c];
      let tv = blank(v) ? null : forced === 'text' ? { k: 's', v: String(v) } : typed(v);
      if (tv && forced === 'money' && tv.k === 'n') tv.dec = true; // amounts always show 2 decimals
      if (tv && forced === 'number' && tv.k === 's' && Number.isFinite(Number(v))) tv = { k: 'n', v: Number(v), dec: !Number.isInteger(Number(v)) };
      const st = !tv ? (tot ? X.totTxt : zebra ? X.txtZ : X.txt)
        : tv.k === 'n' ? (tot ? (tv.dec ? X.totDec : X.totInt) : zebra ? (tv.dec ? X.decZ : X.intZ) : (tv.dec ? X.dec : X.int))
        : tv.k === 'p' ? (tot ? X.totPct : zebra ? X.pctZ : X.pct)
        : tv.k === 'd' ? (zebra ? X.dateZ : X.date)
        : tv.k === 'dt' ? (zebra ? X.dtmZ : X.dtm)
        : (tot ? X.totTxt : zebra ? X.txtZ : X.txt);
      if (!tv) cells.push(`<c r="${col(c)}${r}" s="${st}"/>`);
      else if (tv.k === 's') cells.push(textCell(c, r, tv.v, st));
      else cells.push(`<c r="${col(c)}${r}" s="${st}"><v>${tv.v}</v></c>`);
    }
    out.push(`<row r="${r}" ht="${tot ? 22 : 19}" customHeight="1">${cells.join('')}</row>`);
  }
  // cells merged down the body (e.g. the department beside its employees), rows counted from the first body row
  for (const m of sh.bodyMerges || []) if (m.r1 > m.r0) merges.push(`${col(m.c)}${bodyStart + m.r0}:${col(m.c)}${bodyStart + m.r1}`);
  const bodyEnd = Math.max(r, 1);
  // lines under the table (e.g. signatures): [[colIndex, text], …] per line, after a blank row
  if (Array.isArray(sh.foot) && sh.foot.length) {
    r++; out.push(`<row r="${r}"/>`); r++; out.push(`<row r="${r}"/>`);
    for (const line of sh.foot) { r++; out.push(`<row r="${r}" ht="22" customHeight="1">${line.map(([c, v]) => textCell(c, r, v, X.meta)).join('')}</row>`); }
  }
  // widths fitted to the header and the first rows of data
  const widths = Array.from({ length: ncol }, (_, c) => {
    if (sh.widths && sh.widths[c]) return sh.widths[c];
    let w = header.length ? width(blank(header[c]) ? '' : header[c]) * 0.95 : 0;
    for (const row of body.slice(0, 1500)) { const v = (row || [])[c]; if (!blank(v)) w = Math.max(w, width(shown(v))); }
    return Math.max(9, Math.min(60, Math.ceil(w + 3)));
  });
  const lastRow = Math.max(r, 1), lastCol = col(ncol - 1);
  const filter = !!(headRow && body.length && !group && !(sh.bodyMerges || []).length);
  const pane = headRow ? `<pane ySplit="${headRow}" topLeftCell="A${headRow + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${headRow + 1}" sqref="A${headRow + 1}"/>` : '';
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<dimension ref="A1:${lastCol}${lastRow}"/>
<sheetViews><sheetView workbookViewId="0" showGridLines="0"${rtl ? ' rightToLeft="1"' : ''}>${pane}</sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="19" customHeight="1"/>
<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>
<sheetData>${out.join('')}</sheetData>
${filter ? `<autoFilter ref="A${headRow}:${lastCol}${bodyEnd}"/>` : ''}
${merges.length ? `<mergeCells count="${merges.length}">${merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}
<printOptions horizontalCentered="1"/>
<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.6" header="0.3" footer="0.3"/>
<pageSetup paperSize="9" orientation="${ncol > 6 ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/>
${brand ? `<headerFooter><oddHeader>&amp;C






&amp;G</oddHeader><oddFooter>&amp;C&amp;8&amp;P / &amp;N</oddFooter></headerFooter><drawing r:id="rId1"/><legacyDrawingHF r:id="rId2"/><picture r:id="rId3"/>` : '<headerFooter><oddFooter>&amp;C&amp;8&amp;P / &amp;N</oddFooter></headerFooter>'}
</worksheet>`;
  return { xml, headRow, headTop: headTop || headRow, lastCol, lastRow: bodyEnd, hasFilter: filter, brand: !!brand };
}

/* ---------------- the company's mark on every sheet ----------------
   Every workbook carries the company it belongs to, so a sheet that is printed or sent on still says whose it is:
     • a logo band at the top of each sheet (the company logo, sharp, above the title block)
     • a faint logo behind the data on screen (the sheet background — Excel shows it, it does not print)
     • a faint logo in the middle of every printed page (a header picture, the classic Excel watermark)
   The pictures are drawn once in the browser from the logo the site shows (light logos are darkened so they
   show on white paper; a plain white backdrop becomes transparent) and kept for the next export.
   Node (server-side workbooks) has no canvas: those stay as they are. */
let BRAND = null, brandP = null, brandKey = '';
const BAND_PT = 56;
export function brandReady() {
  if (typeof document === 'undefined') return Promise.resolve(null);
  let src = null;
  try { src = globalThis.__nxBrand && globalThis.__nxBrand(); } catch { /* */ }
  if (!src || !src.logo) return Promise.resolve(BRAND = null);
  const key = src.logo + '|' + (src.name || '');
  if (brandKey === key && brandP) return brandP;
  brandKey = key;
  brandP = makeBrand(src).then(b => (BRAND = b), () => (BRAND = null));
  return brandP;
}
if (typeof document !== 'undefined') setTimeout(() => brandReady(), 0); // warm up as soon as the writer loads
const loadImg = url => new Promise((ok, no) => {
  const i = new Image(); i.crossOrigin = 'anonymous'; i.decoding = 'async';
  const t = setTimeout(() => no(new Error('logo_timeout')), 7000);
  i.onload = () => { clearTimeout(t); ok(i); }; i.onerror = e => { clearTimeout(t); no(e); };
  i.src = url;
});
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const pngOf = c => new Promise(ok => c.toBlob(b => b ? b.arrayBuffer().then(a => ok(new Uint8Array(a))) : ok(null), 'image/png'));
const fit = (w, h, mw, mh) => { const s = Math.min(mw / w, mh / h); return [w * s, h * s]; };
async function makeBrand({ logo, name }) {
  const img = await loadImg(logo);
  const W0 = img.naturalWidth || img.width, H0 = img.naturalHeight || img.height;
  if (!W0 || !H0) return null;
  const k = Math.min(1, 900 / Math.max(W0, H0));
  const c0 = canvas(W0 * k, H0 * k), x0 = c0.getContext('2d', { willReadFrequently: true });
  x0.drawImage(img, 0, 0, c0.width, c0.height);
  const id = x0.getImageData(0, 0, c0.width, c0.height), d = id.data;
  let opaque = true; for (let i = 3; i < d.length; i += 4) if (d[i] < 250) { opaque = false; break; }
  // a logo on a plain white (or near-white) backdrop: the backdrop becomes transparent
  if (opaque) for (let i = 0; i < d.length; i += 4) { const m = Math.min(d[i], d[i + 1], d[i + 2]); if (m > 238) d[i + 3] = 0; else if (m > 215) d[i + 3] = Math.round(255 * (238 - m) / 23); }
  // the visible part only (no empty margins), and how light it is
  let x1 = c0.width, y1 = c0.height, x2 = -1, y2 = -1, lum = 0, n = 0;
  for (let y = 0; y < c0.height; y++) for (let x = 0; x < c0.width; x++) {
    const i = (y * c0.width + x) * 4; if (d[i + 3] < 24) continue;
    if (x < x1) x1 = x; if (x > x2) x2 = x; if (y < y1) y1 = y; if (y > y2) y2 = y;
    lum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; n++;
  }
  if (x2 < x1 || y2 < y1) return null;
  // a white/light logo (made for dark screens) would vanish on paper: it takes the report's navy
  if (n && lum / n > 200) for (let i = 0; i < d.length; i += 4) { d[i] = 0x1B; d[i + 1] = 0x2A; d[i + 2] = 0x4A; }
  x0.putImageData(id, 0, 0);
  const cw = x2 - x1 + 1, ch = y2 - y1 + 1;
  const src = canvas(cw, ch); src.getContext('2d').drawImage(c0, x1, y1, cw, ch, 0, 0, cw, ch);
  // 1) the band logo (drawn at 2× for a sharp print)
  const [hw, hh] = fit(cw, ch, 520, 128), head = canvas(hw, hh);
  { const g = head.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, hw, hh); }
  // 2) the printed watermark: the logo, large and faint
  const [mw, mh] = fit(cw, ch, 900, 900), mark = canvas(mw, mh);
  { const g = mark.getContext('2d'); g.globalAlpha = 0.09; g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, mw, mh); }
  // 3) the on-screen background: one faint logo with the company name under it, per tile
  const TW = 1500, TH = 1050, tile = canvas(TW, TH);
  { const g = tile.getContext('2d'); const [lw, lh] = fit(cw, ch, 460, 300);
    g.globalAlpha = 0.07; g.imageSmoothingQuality = 'high'; g.drawImage(src, (TW - lw) / 2, (TH - lh) / 2 - 30, lw, lh);
    if (name) { g.globalAlpha = 0.08; g.fillStyle = '#1B2A4A'; g.textAlign = 'center'; g.direction = 'rtl'; g.font = '600 30px Tahoma, Arial, sans-serif'; g.fillText(String(name).slice(0, 60), TW / 2, (TH + lh) / 2 + 20); } }
  const [hp, mp, tp] = await Promise.all([pngOf(head), pngOf(mark), pngOf(tile)]);
  if (!hp || !mp || !tp) return null;
  const pxH = 64, pxW = Math.round(pxH * hw / hh); // the band logo as shown: 64px high (narrower when very wide)
  const showW = Math.min(pxW, 300), showH = Math.round(showW * hh / hw);
  const [ptW, ptH] = fit(mw, mh, 360, 360); // the watermark on paper, in points
  return { name: name || '', head: { png: hp, w: showW, h: showH }, mark: { png: mp, w: Math.round(ptW), h: Math.round(ptH) }, tile: { png: tp } };
}
const EMU = 9525; // per pixel
const brandDrawing = (b, name) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>${8 * EMU}</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>${Math.max(2, Math.round((BAND_PT * 4 / 3 - b.head.h) / 2)) * EMU}</xdr:rowOff></xdr:from><xdr:ext cx="${b.head.w * EMU}" cy="${b.head.h * EMU}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Logo" descr="${xesc(name || 'Logo')}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${b.head.w * EMU}" cy="${b.head.h * EMU}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`;
const brandVml = (b, i) => `<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><o:shapelayout v:ext="edit"><o:idmap v:ext="edit" data="${i + 1}"/></o:shapelayout><v:shapetype id="_x0000_t75" coordsize="21600,21600" o:spt="75" o:preferrelative="t" path="m@4@5l@4@11@9@11@9@5xe" filled="f" stroked="f"><v:stroke joinstyle="miter"/><v:formulas><v:f eqn="if lineDrawn pixelLineWidth 0"/><v:f eqn="sum @0 1 0"/><v:f eqn="sum 0 0 @1"/><v:f eqn="prod @2 1 2"/><v:f eqn="prod @3 21600 pixelWidth"/><v:f eqn="prod @3 21600 pixelHeight"/><v:f eqn="sum @0 0 1"/><v:f eqn="prod @6 1 2"/><v:f eqn="prod @7 21600 pixelWidth"/><v:f eqn="sum @8 21600 0"/><v:f eqn="prod @7 21600 pixelHeight"/><v:f eqn="sum @10 21600 0"/></v:formulas><v:path o:extrusionok="f" gradientshapeok="t" o:connecttype="rect"/><o:lock v:ext="edit" aspectratio="t"/></v:shapetype><v:shape id="CH" o:spid="_x0000_s${(i + 1) * 1024 + 1}" type="#_x0000_t75" style="position:absolute;margin-left:0;margin-top:0;width:${b.mark.w}pt;height:${b.mark.h}pt;z-index:1"><v:imagedata o:relid="rId1" o:title="watermark"/><o:lock v:ext="edit" rotation="t"/></v:shape></xml>`;
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = list => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`).join('')}</Relationships>`;

/* ---------------- the workbook ---------------- */
// sheets: [{ name, rows }] or explicit sheets (see top). Returns the .xlsx bytes (Uint8Array).
export function buildWorkbook(sheets, { rtl = true, files: wantFiles = false, brand: useBrand = true } = {}) {
  const brand = useBrand && BRAND ? BRAND : null;
  const used = new Set();
  const names = sheets.map((s, i) => {
    let base = String(s.name || `Sheet${i + 1}`).replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || `Sheet${i + 1}`, n = base, k = 2;
    while (used.has(n.toLowerCase())) { const suf = ` (${k++})`; n = base.slice(0, 31 - suf.length) + suf; }
    used.add(n.toLowerCase()); return n;
  });
  const built = sheets.map(s => sheetXml(shape(s), rtl, brand));
  const q = n => `'${xesc(n).replace(/'/g, "''")}'`;
  const defined = built.map((b, i) => [
    b.hasFilter ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${q(names[i])}!$A$${b.headRow}:$${b.lastCol}$${b.lastRow}</definedName>` : '',
    b.headRow ? `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">${q(names[i])}!$${b.headTop}:$${b.headRow}</definedName>` : '',
  ].join('')).join('');
  const files = [
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${brand ? '<Default Extension="png" ContentType="image/png"/><Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/>' : ''}
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
${built.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>${brand ? `<Override PartName="/xl/drawings/drawing${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>` : ''}`).join('')}</Types>` },
    { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>` },
    { name: 'docProps/core.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xesc(shape(sheets[0] || { rows: [] }).title || names[0] || '')}</dc:title><dc:creator>NEXORA</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>` },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView activeTab="0"/></bookViews>
<sheets>${names.map((n, i) => `<sheet name="${xesc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${defined ? `<definedNames>${defined}</definedNames>` : ''}</workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${names.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', data: stylesFor(rtl) },
    ...built.map((b, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: b.xml })),
    ...(brand ? [
      { name: 'xl/media/brand-logo.png', data: brand.head.png },
      { name: 'xl/media/brand-watermark.png', data: brand.mark.png },
      { name: 'xl/media/brand-background.png', data: brand.tile.png },
      ...built.flatMap((b, i) => [
        { name: `xl/worksheets/_rels/sheet${i + 1}.xml.rels`, data: rels([['rId1', 'drawing', `../drawings/drawing${i + 1}.xml`], ['rId2', 'vmlDrawing', `../drawings/vmlDrawing${i + 1}.vml`], ['rId3', 'image', '../media/brand-background.png']]) },
        { name: `xl/drawings/drawing${i + 1}.xml`, data: brandDrawing(brand, brand.name) },
        { name: `xl/drawings/_rels/drawing${i + 1}.xml.rels`, data: rels([['rId1', 'image', '../media/brand-logo.png']]) },
        { name: `xl/drawings/vmlDrawing${i + 1}.vml`, data: brandVml(brand, i) },
        { name: `xl/drawings/_rels/vmlDrawing${i + 1}.vml.rels`, data: rels([['rId1', 'image', '../media/brand-watermark.png']]) },
      ]),
    ] : []),
  ];
  return wantFiles ? files : zipStore(files);
}
export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
