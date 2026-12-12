/* 🔗 «مشاركة رابط النظام» — زر بأيقونة بس في الشريط العلوي وشاشة الدخول.
   على الجوال: نافذة المشاركة حقت الجهاز (واتساب، رسائل، إيميل…).
   على الكمبيوتر: قائمة صغيرة — نسخ الرابط، واتساب، إيميل، ورمز QR.
   window.nxShare({ url, title, text }) — كل الخيارات اختيارية:
   الرابط الافتراضي = الصفحة الرئيسية للموقع، والاسم = عنوان الصفحة. */
(function () {
  'use strict';
  var AR = function () { return (document.documentElement.lang || 'ar').slice(0, 2) === 'ar'; };
  var tx = function (a, e) { return AR() ? a : e; };
  function siteName() {
    var t = (document.title || '').split(/[—|·–-]/)[0].trim();
    return t || location.hostname;
  }
  function toast(msg) {
    var d = document.createElement('div');
    d.className = 'nxs-toast'; d.textContent = msg; d.setAttribute('role', 'status');
    document.body.appendChild(d);
    setTimeout(function () { d.classList.add('on'); }, 10);
    setTimeout(function () { d.classList.remove('on'); setTimeout(function () { d.remove(); }, 300); }, 2200);
  }
  function copy(s) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(s);
    return new Promise(function (ok, no) {
      var ta = document.createElement('textarea'); ta.value = s; ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;opacity:0;top:0'; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy') ? ok() : no(); } catch (e) { no(e); } ta.remove();
    });
  }
  function css() {
    if (document.getElementById('nxs-css')) return;
    var s = document.createElement('style'); s.id = 'nxs-css';
    s.textContent =
      '.nxs-back{position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:16px}' +
      '.nxs-box{background:var(--surface,var(--card,#fff));color:var(--text,#111);border:1px solid var(--line,rgba(127,127,127,.25));border-radius:18px;width:min(380px,100%);padding:18px;box-shadow:0 20px 60px rgba(0,0,0,.35);font:inherit}' +
      '.nxs-h{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:12px}.nxs-h b{font-size:16px}' +
      '.nxs-x{background:none;border:0;color:inherit;font-size:22px;line-height:1;cursor:pointer;opacity:.7;padding:4px 8px}' +
      '.nxs-url{display:flex;gap:8px;margin-bottom:12px}.nxs-url input{flex:1;min-width:0;direction:ltr;text-align:left;padding:10px 12px;border-radius:12px;border:1px solid var(--line,rgba(127,127,127,.3));background:transparent;color:inherit;font:inherit;font-size:13px}' +
      '.nxs-g{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}' +
      '.nxs-b{display:flex;flex-direction:column;align-items:center;gap:6px;padding:12px 6px;border-radius:14px;border:1px solid var(--line,rgba(127,127,127,.25));background:transparent;color:inherit;font:inherit;font-size:13px;cursor:pointer;text-decoration:none}' +
      '.nxs-b:hover,.nxs-b:focus-visible{border-color:var(--accent,var(--gold,#c9a24a));outline:none}.nxs-b svg{width:24px;height:24px}' +
      '.nxs-wa svg{color:#25D366}.nxs-cp{padding:10px 14px;border-radius:12px;border:0;background:var(--accent,var(--gold,#c9a24a));color:var(--on-accent,#111);font:inherit;font-weight:700;cursor:pointer;white-space:nowrap}' +
      '.nxs-qr{display:none;margin-top:12px;text-align:center}.nxs-qr.on{display:block}.nxs-qr img{width:200px;height:200px;background:#fff;padding:8px;border-radius:12px}' +
      '.nxs-toast{position:fixed;left:50%;bottom:24px;transform:translate(-50%,20px);opacity:0;transition:.25s;z-index:2147483001;background:#111;color:#fff;padding:10px 16px;border-radius:12px;font-size:14px}.nxs-toast.on{opacity:1;transform:translate(-50%,0)}';
    document.head.appendChild(s);
  }
  var I = {
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    wa: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.3 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.3-.7-2.8-1.1-4.6-4-4.7-4.2-.1-.2-1.1-1.5-1.1-2.9s.7-2.1 1-2.4c.3-.3.6-.3.7-.3h.6c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .5l-.3.5-.4.5c-.1.1-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1c.2-.3.4-.2.6-.1l2 .9c.3.1.5.2.5.3.1.2.1.7-.1 1.3z"/></svg>',
    mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 6-10 7L2 6"/></svg>',
    qr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3"/></svg>'
  };
  window.NX_SHARE_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/></svg>';
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function menu(url, title, text) {
    css();
    var b = document.createElement('div'); b.className = 'nxs-back'; b.setAttribute('role', 'dialog'); b.setAttribute('aria-modal', 'true');
    b.dir = AR() ? 'rtl' : 'ltr';
    var msg = text + '\n' + url;
    b.innerHTML = '<div class="nxs-box"><div class="nxs-h"><b>' + esc(tx('مشاركة رابط النظام', 'Share the system link')) + '</b><button type="button" class="nxs-x" aria-label="' + esc(tx('إغلاق', 'Close')) + '">×</button></div>' +
      '<div class="nxs-url"><input readonly value="' + esc(url) + '" aria-label="URL"><button type="button" class="nxs-cp">' + esc(tx('نسخ', 'Copy')) + '</button></div>' +
      '<div class="nxs-g">' +
      '<a class="nxs-b nxs-wa" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(msg) + '">' + I.wa + esc(tx('واتساب', 'WhatsApp')) + '</a>' +
      '<a class="nxs-b" href="mailto:?subject=' + encodeURIComponent(title) + '&body=' + encodeURIComponent(msg) + '">' + I.mail + esc(tx('إيميل', 'Email')) + '</a>' +
      '<button type="button" class="nxs-b nxs-qrb">' + I.qr + esc(tx('رمز QR', 'QR code')) + '</button></div>' +
      '<div class="nxs-qr"><img alt="QR" loading="lazy"></div></div>';
    document.body.appendChild(b);
    var close = function () { b.remove(); document.removeEventListener('keydown', key); };
    var key = function (e) { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', key);
    b.addEventListener('click', function (e) { if (e.target === b) close(); });
    b.querySelector('.nxs-x').onclick = close;
    b.querySelector('.nxs-cp').onclick = function () { copy(url).then(function () { toast(tx('تم نسخ الرابط ✓', 'Link copied ✓')); }, function () { b.querySelector('input').select(); }); };
    b.querySelector('.nxs-qrb').onclick = function () {
      var q = b.querySelector('.nxs-qr'), im = q.querySelector('img');
      var draw = function () { try { var qr = window.qrcode(0, 'M'); qr.addData(url); qr.make(); im.src = qr.createDataURL(8, 2); q.classList.add('on'); } catch (e) { toast(tx('ما قدرت أطلع الرمز', 'Could not make the QR code')); } };
      if (q.classList.contains('on')) { q.classList.remove('on'); return; }
      if (window.qrcode) return draw();
      var sc = document.createElement('script'); sc.src = window.NX_QR_SRC || '/js/vendor/qrcode.js'; sc.onload = draw;
      sc.onerror = function () { toast(tx('ما قدرت أطلع الرمز', 'Could not make the QR code')); }; document.head.appendChild(sc);
    };
    b.querySelector('.nxs-cp').focus();
  }
  window.nxShare = function (o) {
    o = o || {};
    var url = o.url || (location.origin + '/');
    var title = o.title || siteName();
    var text = o.text || tx('رابط نظام ' + title + ':', title + ' — system link:');
    var isTouch = matchMedia('(pointer:coarse)').matches;
    if (navigator.share && isTouch) {
      navigator.share({ title: title, text: text, url: url }).catch(function (e) { if (e && e.name !== 'AbortError') menu(url, title, text); });
      return;
    }
    menu(url, title, text);
  };
  // any element with data-nx-share (optional data-url / data-title / data-text) opens it
  document.addEventListener('click', function (e) {
    var el = e.target.closest && e.target.closest('[data-nx-share]'); if (!el) return;
    e.preventDefault();
    window.nxShare({ url: el.getAttribute('data-url') || undefined, title: el.getAttribute('data-title') || undefined, text: el.getAttribute('data-text') || undefined });
  });
})();
