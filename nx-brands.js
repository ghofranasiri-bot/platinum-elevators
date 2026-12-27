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
      .filter(function (x) { return (x.host || []).map(function (h) { return h.replace(/^www\./, ''); }).indexOf(host) < 0; });
  }
  function lang() { var l = (document.documentElement.lang || 'ar').slice(0, 2); return l === 'ar' ? 'ar' : 'en'; }
  var css = '.nxb-wrap{direction:ltr;overflow:hidden;position:relative;height:42px;display:flex;align-items:center;'
    + 'background:rgba(8,14,40,.72);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);border-top:1px solid rgba(231,195,107,.28);'
    + '-webkit-mask-image:linear-gradient(90deg,transparent,#000 6%,#000 94%,transparent);mask-image:linear-gradient(90deg,transparent,#000 6%,#000 94%,transparent)}'
    + '.nxb-fixed{position:fixed;left:0;right:0;bottom:0;z-index:40}'
    + '.nxb-track{display:flex;gap:10px;width:max-content;animation:nxb-run var(--nxb-d,60s) linear infinite;padding:0 5px}'
    + '.nxb-wrap:hover .nxb-track{animation-play-state:paused}'
    + '.nxb-i{flex:none;display:flex;align-items:center;justify-content:center;height:30px;min-width:30px;padding:3px 10px;border-radius:10px;'
    + 'background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);opacity:.82;transition:opacity .2s,transform .2s,border-color .2s;text-decoration:none}'
    + '.nxb-i:hover,.nxb-i:focus-visible{opacity:1;transform:translateY(-1px);border-color:rgba(231,195,107,.6)}'
    + '.nxb-i img{display:block;max-height:22px;max-width:92px;width:auto;height:auto}'
    + '@keyframes nxb-run{to{transform:translateX(-50%)}}'
    + '@media (prefers-reduced-motion:reduce){.nxb-track{animation:none}.nxb-wrap{overflow-x:auto}}'
    + 'html.nxb-on body{padding-bottom:42px}'
    + '@media print{.nxb-wrap{display:none!important}}';
  var el, items;
  function build() {
    if (el || !items || !items.length) return;
    var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    var slot = document.querySelector('[data-nx-brands]');
    el = document.createElement('div'); el.className = 'nxb-wrap' + (slot ? '' : ' nxb-fixed');
    el.setAttribute('role', 'navigation'); el.setAttribute('aria-label', lang() === 'ar' ? 'شركات NEXORA' : 'NEXORA companies');
    var one = items.map(function (x) {
      var n = lang() === 'ar' ? x.ar : x.en;
      return '<a class="nxb-i" href="' + x.url + '" target="_blank" rel="noopener" title="' + n + '"><img src="' + BASE + x.logo + '" alt="' + n + '" loading="lazy" decoding="async"></a>';
    }).join('');
    el.innerHTML = '<div class="nxb-track" style="--nxb-d:' + Math.max(30, items.length * 4.5) + 's">' + one + one.replace(/<a /g, '<a aria-hidden="true" tabindex="-1" ') + '</div>';
    (slot || document.body).appendChild(el);
    tick();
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
    el.style.display = v ? '' : 'none';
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
