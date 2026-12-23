// Apply theme before first paint to avoid a flash (kept external for a strict CSP).
(function () {
  var p = localStorage.getItem('markly.theme') || 'system';
  var dark = p === 'dark' || (p === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  if (/^Mac/.test(navigator.platform)) document.documentElement.classList.add('mac'); // its own light colours (style.css)
  var z = parseFloat(localStorage.getItem('markly.zoom') || '1');
  if (z && z !== 1) document.documentElement.style.setProperty('--zoom', z);
  if (localStorage.getItem('markly.toc') === '0') document.documentElement.classList.add('toc-hidden');
  var t = +localStorage.getItem('markly.tocWidth');
  if (t) document.documentElement.style.setProperty('--toc-w', t + 'px');
  var w = localStorage.getItem('markly.width');
  if (w === 'tables' || w === 'page') document.documentElement.dataset.width = w;
})();
