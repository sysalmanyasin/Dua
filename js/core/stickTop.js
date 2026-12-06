// Where a pinned bar (a running total, a selection bar) may sit so the sticky header and the sticky page tabs never cover it.
// The shell publishes the number as the CSS variable --stick-top; a page uses `top: var(--stick-top, 0)`.
export function stickOffset({ headerHeight, tabsTop, tabsHeight, tabsHidden, gap = 8 }) {
  return (tabsHidden ? headerHeight : tabsTop + tabsHeight) + gap;
}

// Keeps --stick-top current: now, whenever refresh() is called (a new page has drawn its tabs) and whenever either bar changes size
// (the tabs wrap onto a second row on a wide screen). Returns { refresh, stop }.
export function watchStickTop(doc, header, tabs) {
  const set = () => {
    const tabsHidden = tabs.hidden;
    const tabsTop = Number.parseFloat(doc.defaultView.getComputedStyle(tabs).top) || header.offsetHeight;
    const px = stickOffset({ headerHeight: header.offsetHeight, tabsTop, tabsHeight: tabs.offsetHeight, tabsHidden });
    doc.documentElement.style.setProperty('--stick-top', `${px}px`);
  };
  set();
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(set) : null;
  observer?.observe(header);
  observer?.observe(tabs);
  return {
    refresh: set,
    stop() {
      observer?.disconnect();
      doc.documentElement.style.removeProperty('--stick-top');
    },
  };
}
