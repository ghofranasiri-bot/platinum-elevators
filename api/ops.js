const { read, loadUsers, sameOrigin } = require('./_auth');
const { put } = require('@vercel/blob');
const { day, loadState, saveState, ensureToday, pushTo, PARTS, SUPS, TECH_NAMES, loadBiz, saveBiz, tok } = require('./_ops');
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
    if (a === 'fin') { if (!admin) return res.status(403).json({ ok: false }); const F = require('./_fin'); return res.json({ ok: true, ...F.view(await F.loadFin()) }); }
    if (a === 'fxml') {
      if (!admin) return res.status(403).json({ ok: false });
      const no = String(req.query.no || '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 30);
      const xml = no ? await require('./_fin').readXml(no) : null;
      if (!xml) return res.status(404).json({ ok: false });
      res.setHeader('Content-Type', 'application/xml; charset=utf-8'); res.setHeader('Content-Disposition', `attachment; filename="${no}.xml"`);
      return res.send(xml);
    }
    if (a === 'biz') { if (!admin) return res.status(403).json({ ok: false }); const bz = await loadBiz(); return res.json({ ok: true, ver: bz.ver || 0, doc: bz.doc || null }); }
    if (dirty) await saveState(st);
    const d = day();
    const jobs = admin ? st.jobs.filter(j => j.date >= day(-7)) : st.jobs.filter(j => j.tech === me && j.date >= d);
    const parts = admin ? st.parts.slice(-200) : st.parts.filter(p => p.by === me).slice(-50);
    const techs = Object.keys(TECH_NAMES).concat(users.filter(x => x.r === 'tech' && !x.off).map(x => x.u)).filter((v, i, a) => a.indexOf(v) === i).map(u => ({ u, n: nm(users, u), acct: users.some(x => x.u === u) }));
    const bz = admin ? await loadBiz() : null;
    return res.json({ ok: true, me, role, day: d, jobs, parts, catalog: PARTS, sups: SUPS, techs, push: !!(st.subs[me] || []).length, tickets: admin ? (st.tickets || []).slice(-200) : [], leads: admin ? (st.leads || []).slice(-200) : [], ratings: admin ? (st.ratings || []).slice(-500) : [], bizVer: bz ? bz.ver || 0 : 0 });
  }
  if (req.method !== 'POST' || !sameOrigin(req)) return res.status(405).json({ ok: false });
  const b = req.body || {};
  const job = b.id ? st.jobs.find(j => j.id === b.id) : null;
  const mine = job && (admin || job.tech === me);
  const who = nm(users, me);
  const bld = j => j.c.ar;
  switch (b.a) {
    case 'bizSave': {
      if (!admin) return res.status(403).json({ ok: false });
      const txt = JSON.stringify(b.doc || null);
      if (!b.doc || txt.length > 2e6) return res.status(413).json({ ok: false });
      const bz = await loadBiz();
      if ((bz.ver || 0) !== (+b.ver || 0)) return res.status(409).json({ ok: false, e: 'ver', ver: bz.ver || 0, doc: bz.doc });
      bz.doc = b.doc; bz.by = me;
      const ver = await saveBiz(bz);
      return res.json({ ok: true, ver });
    }
    case 'finCfg': case 'zOnboard': case 'zSend': case 'zCredit': {
      if (!admin) return res.status(403).json({ ok: false });
      const F = require('./_fin'), f = await F.loadFin();
      let r;
      if (b.a === 'finCfg') r = F.saveCfg(f, b.cfg || {});
      else if (b.a === 'zOnboard') r = await F.onboard(f, { env: String(b.env || ''), otp: b.otp });
      else {
        const no = String(b.no || '').slice(0, 30);
        r = b.a === 'zCredit' ? await F.send(f, no, 'credit', b.reason) : (f.docs[no] && f.docs[no].status === 'pending' && f.docs[no].xml ? await F.resend(f, no) : await F.send(f, no, 'invoice'));
      }
      if (!r.e || b.a === 'zOnboard') await F.saveFin(f);
      if (r.e && b.a !== 'zOnboard') return res.status(400).json({ ok: false, e: r.e, miss: r.miss });
      return res.json({ ok: !!(r.ok !== false), ...F.view(f), steps: r.steps, doc: r.doc && F.view({ docs: { x: r.doc } }).docs.x });
    }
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
      if (b.a === 'finish') { job.status = 'done'; job.rt = job.rt || tok(16); if (b.sn) ev.sn = String(b.sn).slice(0, 80); }
      job.ev.push(ev);
      await saveState(st);
      const msg = { checkin: `وصل ${who.ar} إلى ${bld(job)}`, start: `${who.ar} بدأ العمل في ${bld(job)}`, note: `ملاحظة من ${who.ar} — ${bld(job)}`, finish: `${who.ar} أنهى زيارة ${bld(job)}` }[b.a];
      if (b.a !== 'note' || !admin) await pushTo(st, admins.filter(u => u !== me), { title: 'Platinumlift', body: msg, url: '/admin#ops' });
      await saveState(st);
      return res.json({ ok: true, job });
    }
    case 'photo': {
      if (!mine) return res.status(403).json({ ok: false });
      const kind = ['after', 'sign'].includes(b.kind) ? b.kind : 'before';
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
    case 'tkAssign': {
      if (!admin) return res.status(403).json({ ok: false });
      const tk = (st.tickets || []).find(t => t.id === b.id);
      if (!tk || !b.tech) return res.status(400).json({ ok: false });
      const TY = { trap: 'شخص محتجز', stop: 'المصعد متوقف', door: 'عطل في الباب', noise: 'صوت أو اهتزاز', btn: 'أزرار أو شاشة' };
      const label = (tk.bld || tk.code || tk.id) + ' — ' + (TY[tk.type] || '');
      const j = { id: 'J' + day().replace(/-/g, '') + '-T' + tk.id.slice(2), date: day(), c: { ar: label, en: label }, addr: { ar: tk.bld || '', en: tk.bld || '' }, q: tk.bld || '', kind: 'fault', tech: String(b.tech), time: String(b.time || '').slice(0, 5) || new Date(Date.now() + 3 * 3600e3).toISOString().slice(11, 16), elev: tk.code ? [tk.code] : [], status: 'pending', ev: [], photos: tk.photo ? [{ k: 'before', p: tk.photo, at: tk.at, by: 'client' }] : [], tk: tk.id, client: { name: tk.name, phone: tk.phone } };
      if (tk.job) st.jobs = st.jobs.filter(x => x.id !== tk.job);
      st.jobs.push(j); tk.job = j.id; tk.techN = nm(users, j.tech);
      await pushTo(st, [j.tech], { title: tk.type === 'trap' ? '🚨 بلاغ طارئ' : 'بلاغ عطل مُسند لك', body: `${label} · ${j.time}`, url: '/admin' });
      await saveState(st);
      return res.json({ ok: true, job: j });
    }
    case 'tkClose': {
      if (!admin) return res.status(403).json({ ok: false });
      const tk = (st.tickets || []).find(t => t.id === b.id);
      if (!tk) return res.status(400).json({ ok: false });
      tk.closed = !tk.closed; await saveState(st); return res.json({ ok: true });
    }
    case 'leadSet': {
      if (!admin) return res.status(403).json({ ok: false });
      const ld = (st.leads || []).find(l => l.id === b.id);
      if (!ld) return res.status(400).json({ ok: false });
      ld.st = ['new', 'contact', 'won', 'lost'].includes(b.st) ? b.st : ld.st; ld.note = String(b.note ?? ld.note ?? '').slice(0, 500);
      await saveState(st); return res.json({ ok: true });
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
