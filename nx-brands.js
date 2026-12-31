/* شريط شركات NEXORA — نفس الملف في كل المواقع (قرار غفران 27 ديسمبر 2026).
   الأسماء والشعارات كلها على nexora-sa.net (ما فيه أسماء شركات داخل هذا الملف). القائمة الحية: https://nexora-sa.net/brands/brands.json — أي شركة جديدة تنضاف هناك بس وتطلع في كل المواقع.
   يطلع في صفحة الدخول والصفحة التعريفية بس. على الـ <script> نفسه:
   data-show="css selector"  → يطلع بس لما هالعنصر ظاهر (شاشة الدخول في المواقع اللي الدخول والنظام فيها صفحة وحدة)
   مكان مخصص: <div data-nx-brands></div> وإلا يكون شريط نحيف ثابت تحت الشاشة. */
(function () {
  if (window.__nxBrands) return; window.__nxBrands = 1;
  var BASE = 'https://nexora-sa.net/brands/', KEY = 'nx-brands-v1', TTL = 6 * 3600e3;
    var me = document.currentScript, show = me && me.getAttribute('data-show');
  var host = location.hostname.replace(/^www\./, '');
  function list(raw) {
    return raw.map(function (x) { return Array.isArray(x) ? { id: x[0], ar: x[1], en: x[2], url: x[3], logo: x[4], host: x[5] } : x; })
      .filter(function (x) { return x && SAFE_URL.test(String(x.url || '')) && SAFE_LOGO.test(String(x.logo || '')) && String(x.logo).indexOf('..') < 0; })
      .filter(function (x) { return (Array.isArray(x.host) ? x.host : []).map(function (h) { return String(h).replace(/^www\./, ''); }).indexOf(host) < 0; });
  }
  /* القائمة جاية من موقع ثاني (nexora-sa.net) وتنحط في صفحة الدخول: كل نص يتنظّف، والرابط https بس، والشعار اسم ملف بس */
  var SAFE_URL = /^https:\/\/[^\s"'<>]+$/i, SAFE_LOGO = /^[A-Za-z0-9._-]+$/;
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function lang() { var l = (document.documentElement.lang || 'ar').slice(0, 2); return l === 'ar' ? 'ar' : 'en'; }
  var css = '.nxb-wrap{direction:ltr;overflow-x:auto;overflow-y:hidden;position:relative;height:42px;display:flex;align-items:center;'
    + 'scrollbar-width:none;-ms-overflow-style:none;-webkit-overflow-scrolling:touch;overscroll-behavior-x:contain;touch-action:pan-x pan-y;cursor:grab;'
    + 'background:rgba(8,14,40,.72);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);border-top:1px solid rgba(231,195,107,.28);'
    + '-webkit-mask-image:linear-gradient(90deg,transparent,#000 6%,#000 94%,transparent);mask-image:linear-gradient(90deg,transparent,#000 6%,#000 94%,transparent)}'
    + '.nxb-wrap{-webkit-user-select:none;user-select:none;scroll-behavior:auto!important;scroll-snap-type:none!important}.nxb-wrap::-webkit-scrollbar{display:none}.nxb-wrap.nxb-drag{cursor:grabbing}.nxb-wrap.nxb-drag .nxb-i{pointer-events:none}'
    + '.nxb-fixed{position:fixed;left:0;right:0;bottom:0;z-index:40}'
    + '.nxb-track{display:flex;gap:10px;width:max-content;padding:0 5px}'
    + '.nxb-i{flex:none;display:flex;align-items:center;justify-content:center;height:30px;min-width:30px;padding:3px 10px;border-radius:10px;-webkit-user-drag:none;user-select:none;'
    + 'background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);opacity:.82;transition:opacity .2s,transform .2s,border-color .2s;text-decoration:none}'
    + '.nxb-i:focus-visible{opacity:1;border-color:rgba(231,195,107,.6)}'
    + '@media (hover:hover){.nxb-i:hover{opacity:1;transform:scale(1.12);border-color:rgba(231,195,107,.6)}}'
    + '.nxb-tip{position:fixed;z-index:45;pointer-events:none;padding:4px 10px;border-radius:8px;font:600 12px/1.4 system-ui,"Segoe UI",Tahoma,sans-serif;white-space:nowrap;'
    + 'color:#f3e3b3;background:rgba(8,14,40,.92);border:1px solid rgba(231,195,107,.45);box-shadow:0 4px 14px rgba(0,0,0,.35);opacity:0;transform:translate(-50%,4px);transition:opacity .15s,transform .15s}'
    + '.nxb-tip.on{opacity:1;transform:translate(-50%,0)}'
    + '.nxb-i img{display:block;max-height:22px;max-width:92px;width:auto;height:auto;pointer-events:none;-webkit-user-drag:none}'
    + 'html.nxb-on body{padding-bottom:42px}'
    + '@media print{.nxb-wrap{display:none!important}}';
  var el, items;
  /* حركة الشريط (قرار غفران 29 ديسمبر 2026): يمشي بنفس السرعة دايمًا، ويوقف بس والماوس فوقه،
     وأول ما يطلع الماوس يكمل من نفس مكانه فورًا بدون انتظار. اللمس والعجلة يسحبونه ويرجع يمشي بعد ثانيتين.
     الدوران بلا نهاية: القائمة مكررة مرتين ونرجع نص المسافة. */
  function motion() {
    var SPEED = 28, pos = el.scrollLeft, last = 0, hold = 0, hover = false, drag = null, moved = false;
    var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    var finePtr = window.matchMedia && matchMedia('(hover: hover) and (pointer: fine)').matches;
    function half() { return el.scrollWidth / 2; }
    function wrap() {
      var h = half(); if (h <= el.clientWidth) return;
      if (el.scrollLeft >= h) { el.scrollLeft -= h; pos = el.scrollLeft; }
      else if (el.scrollLeft <= 0) { el.scrollLeft += h; pos = el.scrollLeft; }
    }
    function busy() { hold = Date.now() + 2000; }
    function frame(t) {
      var dt = last ? Math.min(250, t - last) : 0; last = t;
      if (!still && !drag && !hover && Date.now() > hold && el.style.display !== 'none' && !document.hidden) {
        if (Math.abs(el.scrollLeft - pos) > 2) pos = el.scrollLeft; /* المستخدم حرّكه: نكمل من مكانه */
        pos += SPEED * dt / 1000; el.scrollLeft = pos; wrap();
      } else pos = el.scrollLeft;
      requestAnimationFrame(frame);
    }
    el.addEventListener('scroll', function () { if (drag || Date.now() < hold) wrap(); }, { passive: true });
    ['touchstart', 'touchmove', 'wheel'].forEach(function (e) { el.addEventListener(e, busy, { passive: true }); });
    el.addEventListener('touchend', busy, { passive: true });
    if (finePtr) {
      el.addEventListener('mouseenter', function () { hover = true; });
      el.addEventListener('mouseleave', function () { hover = false; hold = 0; last = 0; pos = el.scrollLeft; });
    }
    /* سحب بالماوس (اللمس يسحب لحاله من المتصفح) */
    /* بدونها المتصفح يسحب الرابط نفسه بدل الشريط، فالسحب بالماوس ما يتحرك */
    el.addEventListener('dragstart', function (e) { e.preventDefault(); });
    el.addEventListener('pointerdown', function (e) {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      drag = { x: e.clientX, s: el.scrollLeft }; moved = false;
    });
    window.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var dx = e.clientX - drag.x;
      if (!moved && Math.abs(dx) > 5) { moved = true; el.classList.add('nxb-drag'); }
      if (moved) { el.scrollLeft = drag.s - dx; wrap(); drag.s = el.scrollLeft + dx; }
    });
    window.addEventListener('pointerup', function () {
      if (!drag) return; drag = null; if (!finePtr) busy();
      setTimeout(function () { el.classList.remove('nxb-drag'); }, 0);
    });
    el.addEventListener('click', function (e) { if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; } }, true);
    /* الرجوع للصفحة من زر الرجوع (bfcache) أو من تبويب ثاني: يكمل الحركة */
    window.addEventListener('pageshow', function () { hover = false; drag = null; last = 0; busy(); hold = Date.now() + 600; });
    document.addEventListener('visibilitychange', function () { last = 0; hover = false; });
    window.addEventListener('blur', function () { hover = false; });
    requestAnimationFrame(function () { el.scrollLeft = pos = 1; requestAnimationFrame(frame); });
  }
  function build() {
    if (el || !items || !items.length) return;
    var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    var slot = document.querySelector('[data-nx-brands]');
    el = document.createElement('div'); el.className = 'nxb-wrap' + (slot ? '' : ' nxb-fixed');
    el.setAttribute('role', 'navigation'); el.setAttribute('aria-label', lang() === 'ar' ? 'شركات NEXORA' : 'NEXORA companies');
    var one = items.map(function (x) {
      var n = esc(lang() === 'ar' ? x.ar : x.en);
      return '<a class="nxb-i" href="' + esc(x.url) + '" target="_blank" rel="noopener" draggable="false" title="' + n + '"><img src="' + esc(BASE + x.logo) + '" alt="' + n + '" decoding="async" draggable="false"></a>';
    }).join('');
    el.innerHTML = '<div class="nxb-track">' + one + one.replace(/<a /g, '<a aria-hidden="true" tabindex="-1" ') + '</div>';
    (slot || document.body).appendChild(el);
    tip();
    tick();
    motion();
  }
  /* اسم الشركة يطلع تحت الشعار لما الماوس عليه (وفوقه لو الشريط تحت الشاشة وما فيه مكان) */
  function tip() {
    if (!(window.matchMedia && matchMedia('(hover: hover) and (pointer: fine)').matches)) return;
    var t = document.createElement('div'); t.className = 'nxb-tip'; t.setAttribute('aria-hidden', 'true'); document.body.appendChild(t);
    function hide() { t.classList.remove('on'); }
    el.addEventListener('mouseover', function (e) {
      var a = e.target.closest && e.target.closest('.nxb-i'); if (!a || el.classList.contains('nxb-drag')) return hide();
      t.textContent = a.getAttribute('title') || '';
      var r = a.getBoundingClientRect(), h = t.offsetHeight || 24, below = r.bottom + 6 + h <= innerHeight;
      t.style.left = Math.max(60, Math.min(innerWidth - 60, r.left + r.width / 2)) + 'px';
      t.style.top = (below ? r.bottom + 6 : r.top - h - 6) + 'px';
      t.classList.add('on');
    });
    el.addEventListener('mouseleave', hide);
    window.addEventListener('pointerdown', hide, true);
    window.addEventListener('scroll', hide, { passive: true });
  }
  function visible() {
    if (!show) return true;
    var a = document.querySelectorAll(show);
    for (var i = 0; i < a.length; i++) if (a[i].offsetWidth || a[i].offsetHeight || a[i].getClientRects().length) return true;
    return false;
  }
  function tick() {
    if (!el) return;
    var v = visible();
    el.style.display = v ? '' : 'none'; if (!v) { var tp = document.querySelector('.nxb-tip'); if (tp) tp.classList.remove('on'); }
    document.documentElement.classList.toggle('nxb-on', v && el.classList.contains('nxb-fixed'));
  }
  function start(raw) { items = list(raw); if (document.body) build(); else document.addEventListener('DOMContentLoaded', build); }
  var cached = null; try { cached = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) {}
  if (cached && cached.b) start(cached.b);
  if (!cached || Date.now() - cached.t > TTL) {
    try {
      fetch(BASE + 'brands.json', { mode: 'cors', credentials: 'omit' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
        if (!j || !Array.isArray(j.brands)) return;
        try { localStorage.setItem(KEY, JSON.stringify({ t: Date.now(), b: j.brands })); } catch (e) {}
        if (!items) start(j.brands);
      }).catch(function () {});
    } catch (e) {}
  }
  if (show) { var q = 0; new MutationObserver(function () { if (q) return; q = 1; setTimeout(function () { q = 0; tick(); }, 250); }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'style'] }); }
})();
