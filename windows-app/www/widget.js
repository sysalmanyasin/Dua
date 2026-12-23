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
      const c = s.closing_ops;
      const KINDS = { night: 'Night', morning: 'Morning', evening: 'Evening' };
      if (c) {
        const slot = c.kind === 'handover' ? 'Handover ' + Math.max(1, Math.round((Number(c.seq) - 20) / 10)) : KINDS[c.kind] || '';
        $('closing-title').textContent = 'Closing · ' + day(c.date) + (c.day_no ? ' · Closing ' + c.day_no : '') + (slot ? ' · ' + slot : '');
        $('c-cc').textContent = money(c.carried_cc);
        $('c-dep').textContent = money(c.deposits);
        $('c-book').textContent = money(c.book_bills);
        $('c-ret').textContent = money(c.manual_returns);
        $('closing-note').textContent = c.mode === 'final' ? 'Final closing' : 'Totals since the last Final closing';
      } else {
        $('closing-title').textContent = 'Closing summary';
        for (const id of ['c-cc', 'c-dep', 'c-book', 'c-ret']) $(id).textContent = '–';
        $('closing-note').textContent = 'No closing to show yet';
      }
      $('lifetime-total').textContent = money(s.lifetime.total);
      const m = s.month;
      $('month-title').textContent = monthName(m.month) + ' ' + m.month.slice(0, 4) + ' so far';
      $('month-total').textContent = money(m.total);
      $('month-days').textContent = m.elapsed && m.days_in_month ? m.elapsed + ' of ' + m.days_in_month + ' days' : '';
      const t = m.target;
      $('meter').hidden = !t;
      $('m-forecast').textContent = money(m.forecast);
      $('m-target').textContent = t ? money(t) : 'not set';
      if (t) {
        const pct = Math.round((m.total / t) * 100);
        $('fill').style.width = Math.max(0, Math.min(100, pct)) + '%';
        $('fill').classList.toggle('over', pct >= 100);
        $('meter').setAttribute('aria-valuenow', String(Math.min(100, pct)));
        const vs = Number.isFinite(m.forecast) ? (m.forecast / t - 1) * 100 : null;
        $('month-vs').textContent =
          vs === null ? pct + '% of target so far' : (vs >= 0 ? '+' : '−') + Math.abs(vs).toFixed(1) + '% of target · ' + (vs >= 0 ? 'on track' : 'behind');
        if (m.left_days > 0 && Number.isFinite(m.need_per_day)) {
          $('month-need').textContent =
            m.need_per_day > 0 ? 'Needs ' + money(m.need_per_day) + ' a day for the next ' + m.left_days + ' days' : 'Target reached';
        } else {
          $('month-need').textContent = m.left_days === 0 ? 'The month is over' : '';
        }
      } else {
        $('month-vs').textContent = 'No target set for this month';
        $('month-need').textContent = '';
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
