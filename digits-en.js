/* Arabic/Persian digits → English, in every field of the page, as they are typed or pasted.
   Number fields (type=number or inputmode=decimal) also keep numbers only, so "50 SAR" becomes 50.
   Passwords are converted too (sign-in accepts the English digits). Add data-keep-digits to a field to opt out. */
(function () {
  if (typeof document === 'undefined' || window.__nxDigitsEn) return;
  window.__nxDigitsEn = true;
  var AR = /[\u0660-\u0669\u06F0-\u06F9]/, ARG = /[\u0660-\u0669\u06F0-\u06F9]/g;
  var en = function (s) { return String(s == null ? '' : s).replace(ARG, function (d) { return String(d.charCodeAt(0) & 0xF); }); };
  var SKIP = /^(checkbox|radio|file|button|submit|reset|range|color|hidden|image)$/i;
  var ok = function (el) { return el && el.nodeType === 1 && !el.readOnly && !el.disabled && !(el.closest && el.closest('[data-keep-digits]')) && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !SKIP.test(el.type || 'text'))); };
  var money = function (el) { return el.type !== 'number' && String(el.getAttribute('inputmode') || '').toLowerCase() === 'decimal'; };
  function fix(el) {
    if (!ok(el)) return;
    var v = el.value; if (!v) return;
    var n = en(v);
    if (money(el)) n = n.replace(/[\u066B\u060C]/g, '.').replace(/\u066C/g, '').replace(/[^0-9.,-]/g, '');
    if (n === v) return;
    var a = null; try { a = el.selectionStart; } catch (e) { a = null; }
    var cut = v.length - n.length; el.value = n;
    if (a !== null) { try { var p = Math.max(0, a - cut); el.setSelectionRange(p, p); } catch (e) { /* no cursor */ } }
  }
  document.addEventListener('input', function (e) { fix(e.target); }, true);
  document.addEventListener('change', function (e) { fix(e.target); }, true);
  document.addEventListener('paste', function (e) { var el = e.target; setTimeout(function () { fix(el); if (ok(el)) el.dispatchEvent(new Event('input', { bubbles: true })); }, 0); }, true);
  // number inputs refuse Arabic digits outright, so swap them before they land
  document.addEventListener('beforeinput', function (e) {
    var el = e.target; if (!e.data || !AR.test(e.data) || !ok(el) || el.type !== 'number' || !e.cancelable) return;
    e.preventDefault(); try { document.execCommand('insertText', false, en(e.data)); } catch (x) { el.value = String(el.value || '') + en(e.data); el.dispatchEvent(new Event('input', { bubbles: true })); }
  }, true);
})();
