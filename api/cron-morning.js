const { loadUsers } = require('./_auth');
const { day, loadState, saveState, ensureToday, pushTo, loadBiz } = require('./_ops');
const left = iso => Math.round((new Date(iso) - new Date(day() + 'T00:00:00')) / 864e5);
module.exports = async (req, res) => {
  if (!process.env.CRON_SECRET || req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).end();
  const st = await loadState();
  ensureToday(st);
  const d = day();
  const techs = [...new Set(st.jobs.filter(j => j.date === d).map(j => j.tech))];
  for (const u of techs) {
    const n = st.jobs.filter(j => j.date === d && j.tech === u).length;
    await pushTo(st, [u], { title: 'صباح الخير ☀', body: `عندك ${n} زيارات اليوم — اضغط لعرض الجدول`, url: '/admin' });
  }
  // renewals: contracts ending and inspection certificates expiring within 30 days
  let ren = { c: 0, e: 0 };
  try {
    const bz = await loadBiz();
    if (bz.doc && !bz.doc.demo) {
      const C = (bz.doc.clients || []).filter(c => { const l = left(c.end); return l >= -7 && l <= 30; });
      const E = (bz.doc.elevators || []).filter(e => { const l = left(e.cert); return l >= -7 && l <= 30; });
      ren = { c: C.length, e: E.length };
      if (C.length || E.length) {
        const admins = (await loadUsers()).filter(x => (x.r || 'admin') === 'admin' && !x.off).map(x => x.u);
        const parts = [];
        if (C.length) parts.push(`${C.length} عقد ينتهي خلال 30 يوم (${C.slice(0, 2).map(c => c.ar).join('، ')}${C.length > 2 ? '…' : ''})`);
        if (E.length) parts.push(`${E.length} شهادة فحص تنتهي قريباً`);
        await pushTo(st, admins, { title: 'تجديدات قادمة 🔔', body: parts.join(' · '), url: '/admin#renew' });
      }
    }
  } catch (e) { }
  // the 1st of the month: the owners' monthly reports are ready to send, and the month can be closed in the books
  try {
    if (d.slice(8, 10) === '01') {
      const bz = await loadBiz();
      if (bz.doc && !bz.doc.demo) {
        const admins = (await loadUsers()).filter(x => (x.r || 'admin') === 'admin' && !x.off).map(x => x.u);
        const n = (bz.doc.clients || []).filter(c => c.ph).length;
        await pushTo(st, admins, { title: 'تقارير الشهر للملاك 📄', body: `${n} تقرير جاهز للإرسال · وسجّل مخصص الزكاة وأقفل الشهر الماضي`, url: '/admin#contracts' });
      }
    }
  } catch (e) { }
  await saveState(st);
  res.json({ ok: true, techs: techs.length, renew: ren });
};
