// The desktop widget page. It shows figures and nothing else: the token never reaches this page (it stays in Rust, in the Windows
// Credential Manager). The three commands are the only things this window may call (capabilities/widget.json).
// invoke is the same call @tauri-apps/api makes; there is no build step here, so it is used directly.
(() => {
  const invoke = (cmd, args) => window.__TAURI_INTERNALS__.invoke(cmd, args);
  const REFRESH_MS = 2 * 60 * 1000;
  const $ = (id) => document.getElementById(id);
  const money = (n) => (Number.isFinite(n) ? 'Rs ' + Math.round(n).toLocaleString('en-US') : '–');
  const signed = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(Math.round(n)).toLocaleString('en-US');
  const day = (iso) => new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  const monthName = (iso) => new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { month: 'long' });
  const clock = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

  const foot = (text, cls) => {
    $('foot').textContent = text || '';
    $('foot').className = 'foot' + (cls ? ' ' + cls : '');
  };

  function draw(view) {
    $('pair').hidden = view.paired;
    $('figures').hidden = !view.paired;
    $('unpair').hidden = !view.paired;
    if (!view.paired) {
      foot(view.error, view.error ? 'bad' : '');
      return;
    }
    const s = view.summary;
    if (s) {
      const c = s.closing;
      $('closing-title').textContent = c ? 'Closing · ' + day(c.date) : 'Last closed day';
      $('closing-total').textContent = c ? money(c.total) : '–';
      const bits = [];
      if (c && c.diff !== null && c.diff !== undefined) bits.push('difference ' + signed(c.diff));
      if (c && c.customers !== null && c.customers !== undefined) bits.push(c.customers + ' customers');
      $('closing-detail').textContent = c ? bits.join(' · ') : 'No closed day yet';
      $('lifetime-total').textContent = money(s.lifetime.total);
      $('month-title').textContent = monthName(s.month.month) + ' so far';
      $('month-total').textContent = money(s.month.total);
      const t = s.month.target;
      $('meter').hidden = !t;
      if (t) {
        const pct = Math.round((s.month.total / t) * 100);
        $('fill').style.width = Math.max(0, Math.min(100, pct)) + '%';
        $('fill').classList.toggle('over', pct >= 100);
        $('meter').setAttribute('aria-valuenow', String(Math.min(100, pct)));
        $('month-detail').textContent = pct + '% of ' + money(t);
      } else {
        $('month-detail').textContent = 'No target set for this month';
      }
    }
    if (view.error) foot(view.error, 'warn');
    else foot(s ? 'Updated ' + clock(s.as_of) : '', '');
  }

  let busy = false;
  async function run(cmd, args) {
    if (busy) return;
    busy = true;
    try {
      draw(await invoke(cmd, args));
    } catch (e) {
      foot('Something went wrong. Please try again.', 'bad');
    }
    busy = false;
  }

  $('refresh').addEventListener('click', () => run('widget_refresh'));
  $('unpair').addEventListener('click', () => {
    if (window.confirm('Unpair this PC from Dua? The widget will stop showing figures.')) run('widget_unpair');
  });
  $('pair-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const code = $('code').value;
    $('code').value = '';
    run('widget_pair', { code });
  });
  window.addEventListener('focus', () => run('widget_refresh'));
  setInterval(() => run('widget_refresh'), REFRESH_MS);
  run('widget_refresh');
})();
