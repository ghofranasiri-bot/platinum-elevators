const { get, put, list, del } = require('@vercel/blob');
let webpush = null;
const PREFIX = 'ops/state-';
const day = (off = 0) => new Date(Date.now() + 3 * 3600e3 + off * 864e5).toISOString().slice(0, 10); // Riyadh date
const C = (ar, en, aar, aen, q, lat, lng) => ({ c: { ar, en }, addr: { ar: aar, en: aen }, q, lat, lng });
const SITES = [
  C('برج الياسمين السكني', 'Al Yasmin Residential Tower', 'حي الروضة، جدة', 'Al Rawdah, Jeddah', 'Al Rawdah Jeddah', 21.5601, 39.1536),
  C('مستشفى الشفاء الأهلي', 'Al Shifa Private Hospital', 'حي الزهراء، جدة', 'Al Zahra, Jeddah', 'Al Zahra Jeddah', 21.5882, 39.1349),
  C('مول الحمراء', 'Al Hamra Mall', 'حي الحمراء، جدة', 'Al Hamra, Jeddah', 'Al Hamra Jeddah', 21.5152, 39.1663),
  C('فندق لؤلؤة البحر', 'Pearl of the Sea Hotel', 'الكورنيش، جدة', 'Corniche, Jeddah', 'Corniche Jeddah', 21.6118, 39.1093),
  C('أبراج المرجان', 'Al Marjan Towers', 'حي الشاطئ، جدة', 'Al Shati, Jeddah', 'Al Shati Jeddah', 21.5908, 39.1101),
  C('مجمع النخبة التجاري', 'Al Nokhba Commercial Center', 'شارع التحلية، جدة', 'Tahlia St, Jeddah', 'Tahlia Street Jeddah', 21.5487, 39.1588)];
const TEMPLATE = [[0, 'pm', 'fahad', '08:30', ['E-001', 'E-002', 'E-003']], [1, 'fault', 'fahad', '10:30', ['E-012']], [2, 'pm', 'fahad', '13:00', ['E-041', 'E-042']],
  [3, 'pm', 'majed', '09:00', ['E-019', 'E-020']], [4, 'fault', 'majed', '11:30', ['E-027']], [5, 'pm', 'abdulrahman', '10:00', ['E-030', 'E-031', 'E-032']]];
const TECH_NAMES = { fahad: { ar: 'فهد العتيبي', en: 'Fahad Alotaibi' }, majed: { ar: 'ماجد الحربي', en: 'Majed Alharbi' }, abdulrahman: { ar: 'عبدالرحمن الزهراني', en: 'Abdulrahman Alzahrani' } };
const PARTS = [['حبال جرّ فولاذية (متر)', 'Steel hoist rope (m)'], ['موتور باب الكابينة', 'Cabin door motor'], ['حساس باب ضوئي', 'Door light curtain'], ['أزرار طلب (طقم)', 'Call buttons (set)'], ['لوحة تحكم رئيسية', 'Main controller board'], ['فحمات الفرامل', 'Brake pads'], ['أحذية توجيه', 'Guide shoes'], ['بطارية طوارئ', 'Emergency battery'], ['إضاءة كابينة LED', 'Cabin LED light'], ['جهاز اتصال داخلي', 'Intercom unit'], ['منظم السرعة', 'Overspeed governor'], ['بكرات الباب', 'Door rollers']].map(p => ({ ar: p[0], en: p[1] }));
const SUPS = [{ ar: 'مؤسسة قطع المصاعد الحديثة', en: 'Modern Lift Parts Est.' }, { ar: 'شركة الخليج للأنظمة الكهربائية', en: 'Gulf Electrical Systems Co.' }, { ar: 'المورد العالمي للمصاعد', en: 'Global Elevator Supply' }, { ar: 'مصنع جدة للمعادن', en: 'Jeddah Metal Works' }];

async function loadState() {
  try {
    let cursor, all = [];
    do { const r = await list({ prefix: PREFIX, cursor, limit: 1000 }); all = all.concat(r.blobs); cursor = r.hasMore ? r.cursor : null; } while (cursor);
    if (all.length) {
      all.sort((a, b) => a.pathname < b.pathname ? 1 : -1);
      const g = await get(all[0].pathname, { access: 'private' });
      if (g && g.statusCode === 200) { const st = JSON.parse(await new Response(g.stream).text()); st._old = all.slice(30).map(b => b.url); return st; }
    }
  } catch (e) { }
  return { seq: 1, jobs: [], parts: [], subs: {} };
}
function ensureToday(st) {
  const d = day();
  if (st.jobs.some(j => j.date === d)) return false;
  TEMPLATE.forEach((t, i) => {
    const s = SITES[t[0]];
    st.jobs.push({ id: 'J' + d.replace(/-/g, '') + '-' + (i + 1), date: d, ...s, kind: t[1], tech: t[2], time: t[3], elev: t[4], status: 'pending', ev: [], photos: [] });
  });
  st.jobs = st.jobs.filter(j => j.date >= day(-30));
  return true;
}
async function saveState(st) {
  const old = st._old || []; delete st._old;
  await put(PREFIX + String(Date.now()).padStart(15, '0') + '.json', JSON.stringify(st), { access: 'private', addRandomSuffix: false, contentType: 'application/json', cacheControlMaxAge: 60 });
  if (old.length) { try { await del(old); } catch (e) { } }
}
/* ---- business data (clients, elevators, contracts, invoices, stock) ---- */
const BPREFIX = 'biz/state-';
async function loadBiz() {
  try {
    let cursor, all = [];
    do { const r = await list({ prefix: BPREFIX, cursor, limit: 1000 }); all = all.concat(r.blobs); cursor = r.hasMore ? r.cursor : null; } while (cursor);
    if (all.length) {
      all.sort((a, b) => a.pathname < b.pathname ? 1 : -1);
      const g = await get(all[0].pathname, { access: 'private' });
      if (g && g.statusCode === 200) { const b = JSON.parse(await new Response(g.stream).text()); b._old = all.slice(30).map(x => x.url); return b; }
    }
  } catch (e) { }
  return { ver: 0, doc: null };
}
async function saveBiz(b) {
  const old = b._old || []; delete b._old;
  b.ver = (b.ver || 0) + 1; b.at = new Date().toISOString();
  await put(BPREFIX + String(Date.now()).padStart(15, '0') + '.json', JSON.stringify(b), { access: 'private', addRandomSuffix: false, contentType: 'application/json', cacheControlMaxAge: 60 });
  if (old.length) { try { await del(old); } catch (e) { } }
  return b.ver;
}
const tok = (n = 20) => require('crypto').randomBytes(n).toString('base64url').slice(0, n);
let vapidOk = false;
async function initPush() {
  if (vapidOk) return true;
  if (!process.env.VAPID_PUBLIC || !process.env.VAPID_PRIVATE) return false;
  if (!webpush) { const m = await import('web-push'); webpush = m.default || m; }
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:info@platinumlift.net', process.env.VAPID_PUBLIC, process.env.VAPID_PRIVATE);
  return (vapidOk = true);
}
async function pushTo(st, users, payload) {
  if (!(await initPush())) return;
  for (const u of users) {
    const subs = st.subs[u] || [];
    const keep = [];
    for (const sub of subs) {
      try { await webpush.sendNotification(sub, JSON.stringify(payload), { TTL: 3600 }); keep.push(sub); }
      catch (e) { if (e.statusCode !== 404 && e.statusCode !== 410) keep.push(sub); }
    }
    st.subs[u] = keep;
  }
}
module.exports = { day, loadState, saveState, ensureToday, pushTo, PARTS, SUPS, TECH_NAMES, loadBiz, saveBiz, tok };
