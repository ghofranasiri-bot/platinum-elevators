const { loadUsers } = require('./_auth');
const { day, loadState, saveState, ensureToday, pushTo } = require('./_ops');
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
  await saveState(st);
  res.json({ ok: true, techs: techs.length });
};
