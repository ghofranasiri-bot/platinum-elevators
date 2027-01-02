const { loadUsers } = require('./_auth');
const { day, loadState, saveState, ensureToday, pushTo, loadBiz, saveBiz } = require('./_ops');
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
  // ZATCA: what has not reached it is sent again (a simplified invoice has 24 hours), and the certificate is renewed before it ends
  try {
    const ZT = require('./_zatca'), { zGo } = require('./ops'), z = await ZT.loadZ(), bz = await loadBiz();
    if (z.prod && bz.doc && !bz.doc.demo) {
      let n = 0;
      for (const i of bz.doc.invoices || []) {
        let down = false;
        if (i.z && i.z.pend && i.z.env === z.env && i.z.hash) { i.z = { ...(await zGo(z, i.z, i.no, () => { throw new Error('no document'); })), a: i.z.a }; n++; down = i.z.pend; }
        if (!down && i.cn && i.cn.pend && i.cn.env === z.env && i.cn.hash) {
          i.cn = { no: i.cn.no, reason: i.cn.reason, by: i.cn.by, ...(await zGo(z, i.cn, i.cn.no, () => { throw new Error('no document'); })) }; n++; down = i.cn.pend;
          if (i.cn.ok) { i.void = i.cn.at.slice(0, 10); if (i.st !== 'paid') i.st = 'void'; }
        }
        if (down || n >= 20) break; // still down: tomorrow, or the send button
      }
      if (n) await saveBiz(bz);
      const d = z.certTill && z.env === 'production' ? Math.ceil((Date.parse(z.certTill) - Date.now()) / 864e5) : 999;
      if ([60, 30, 7, 3, 1].includes(d)) await pushTo(st, (await loadUsers()).filter(x => (x.r || 'admin') === 'admin' && !x.off).map(x => x.u), { title: 'شهادة الربط مع الزكاة 🔔', body: `تنتهي بعد ${d} يوم — جدّدها برمز جديد من منصة فاتورة`, url: '/admin#finance' });
    }
  } catch (e) { console.error('zatca morning', e.message); }
  await saveState(st);
  res.json({ ok: true, techs: techs.length, renew: ren });
};
