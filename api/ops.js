const { read, loadUsers, sameOrigin } = require('./_auth');
const { put } = require('@vercel/blob');
const { day, loadState, saveState, ensureToday, pushTo, PARTS, SUPS, TECH_NAMES } = require('./_ops');
const now = () => new Date().toISOString();
const nm = (users, u) => { const x = users.find(y => y.u === u); return x ? x.n : (TECH_NAMES[u] || { ar: u, en: u }); };
module.exports = async (req, res) => {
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
    if (dirty) await saveState(st);
    const d = day();
    const jobs = admin ? st.jobs.filter(j => j.date >= day(-7)) : st.jobs.filter(j => j.tech === me && j.date >= d);
    const parts = admin ? st.parts.slice(-200) : st.parts.filter(p => p.by === me).slice(-50);
    const techs = Object.keys(TECH_NAMES).concat(users.filter(x => x.r === 'tech' && !x.off).map(x => x.u)).filter((v, i, a) => a.indexOf(v) === i).map(u => ({ u, n: nm(users, u), acct: users.some(x => x.u === u) }));
    return res.json({ ok: true, me, role, day: d, jobs, parts, catalog: PARTS, sups: SUPS, techs, push: !!(st.subs[me] || []).length });
  }
  if (req.method !== 'POST' || !sameOrigin(req)) return res.status(405).json({ ok: false });
  const b = req.body || {};
  const job = b.id ? st.jobs.find(j => j.id === b.id) : null;
  const mine = job && (admin || job.tech === me);
  const who = nm(users, me);
  const bld = j => j.c.ar;
  switch (b.a) {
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
      if (b.a === 'finish') job.status = 'done';
      job.ev.push(ev);
      await saveState(st);
      const msg = { checkin: `وصل ${who.ar} إلى ${bld(job)}`, start: `${who.ar} بدأ العمل في ${bld(job)}`, note: `ملاحظة من ${who.ar} — ${bld(job)}`, finish: `${who.ar} أنهى زيارة ${bld(job)}` }[b.a];
      if (b.a !== 'note' || !admin) await pushTo(st, admins.filter(u => u !== me), { title: 'Platinumlift', body: msg, url: '/admin#ops' });
      await saveState(st);
      return res.json({ ok: true, job });
    }
    case 'photo': {
      if (!mine) return res.status(403).json({ ok: false });
      const kind = b.kind === 'after' ? 'after' : 'before';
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
    case 'job': {
      if (!admin) return res.status(403).json({ ok: false });
      const d = /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : day();
      const j = { id: 'J' + d.replace(/-/g, '') + '-N' + st.seq++, date: d, c: { ar: String(b.c || '').slice(0, 120), en: String(b.c || '').slice(0, 120) }, addr: { ar: String(b.addr || ''), en: String(b.addr || '') }, q: String(b.addr || b.c || ''), kind: b.kind === 'fault' ? 'fault' : 'pm', tech: String(b.tech || ''), time: String(b.time || '').slice(0, 5), elev: String(b.elev || '').split(/[,،\s]+/).filter(Boolean).slice(0, 20), status: 'pending', ev: [], photos: [] };
      st.jobs.push(j);
      await pushTo(st, [j.tech], { title: 'زيارة جديدة', body: `${j.c.ar} — ${d === day() ? 'اليوم' : d} ${j.time}`, url: '/admin' });
      await saveState(st);
      return res.json({ ok: true, job: j });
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
