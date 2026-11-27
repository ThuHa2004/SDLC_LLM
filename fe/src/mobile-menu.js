/* mobile-menu.js — nút 3 gạch cho sidebar (trang chat) và menu quản trị (trang admin).
   Chèn trước </body>:  <script src="mobile-menu.js" defer></script> */
(function () {
  'use strict';
  var MQ = window.matchMedia('(max-width: 1000px)');
  var DRAWER = '.side, .sidebar, .adm-side';
  var ICON = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>';
  var backdrop = null, queued = false;

  function drawer() { return document.querySelector(DRAWER); }

  function setOpen(open) {
    var d = drawer();
    if (!d) return;
    d.classList.toggle('open', open);
    if (backdrop) backdrop.classList.toggle('show', open);
    document.body.classList.toggle('drawer-open', open);
    document.querySelectorAll('.burger').forEach(function (b) {
      b.setAttribute('aria-expanded', String(open));
      b.setAttribute('aria-label', open ? 'Đóng menu' : 'Mở menu');
    });
  }

  function makeBurger() {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'burger';
    b.innerHTML = ICON;
    b.setAttribute('aria-label', 'Mở menu');
    b.setAttribute('aria-expanded', 'false');
    b.addEventListener('click', function () {
      var d = drawer();
      setOpen(!(d && d.classList.contains('open')));
    });
    return b;
  }

  function ensure() {
    queued = false;
    var d = drawer();
    if (!d) return;

    if (!backdrop || !backdrop.isConnected) {
      backdrop = document.createElement('div');
      backdrop.className = 'drawer-backdrop';
      backdrop.addEventListener('click', function () { setOpen(false); });
      document.body.appendChild(backdrop);
    }

    if (!document.querySelector('.burger')) {
      var topbar = document.querySelector('.topbar');
      var adm = document.querySelector('.adm');
      if (topbar) {
        topbar.insertBefore(makeBurger(), topbar.firstChild);
      } else if (adm) {
        var bar = document.createElement('div');
        bar.className = 'mbar';
        bar.appendChild(makeBurger());
        var logo = d.querySelector('.logo');
        if (logo) bar.appendChild(logo.cloneNode(true));
        adm.insertBefore(bar, adm.firstChild);
      }
    }

    // Nút/link chỉ còn icon trên mobile → gắn nhãn cho trình đọc màn hình
    document.querySelectorAll('.topbar .btn, .navlink').forEach(function (el) {
      if (!el.getAttribute('aria-label')) {
        var t = el.textContent.trim();
        if (t) el.setAttribute('aria-label', t);
      }
    });
  }

  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(ensure);
  }

  // Chọn một mục trong ngăn kéo → tự đóng
  document.addEventListener('click', function (e) {
    var d = drawer();
    if (d && d.classList.contains('open') && e.target.closest('.side a, .sidebar a, .adm-side a, .adm-link')) {
      setOpen(false);
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') setOpen(false);
  });

  function onChange(e) { if (!e.matches) setOpen(false); }
  if (MQ.addEventListener) MQ.addEventListener('change', onChange); else MQ.addListener(onChange);

  function start() {
    ensure();
    // App render lại giao diện (SPA) → đảm bảo nút vẫn còn
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();