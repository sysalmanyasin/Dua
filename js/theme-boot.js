// Runs in <head> before the stylesheets paint, so a saved Light or Dark choice shows on the first frame (no flash). Plain script, no imports.
// Keep in step with js/shared/theme.js.
(function () {
  try {
    var mode = localStorage.getItem('dua.theme');
    if (mode === 'light' || mode === 'dark') document.documentElement.setAttribute('data-theme', mode);
    var dark = mode === 'dark' || (mode !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#122123' : '#ffffff');
  } catch {
    // storage blocked: the page follows the system setting
  }
})();
