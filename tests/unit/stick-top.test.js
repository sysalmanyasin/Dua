// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { stickOffset, watchStickTop } from '../../js/core/stickTop.js';

describe('stickOffset', () => {
  it('sits under the page tabs: where the strip pins, plus its height, plus a gap', () => {
    expect(stickOffset({ headerHeight: 70, tabsTop: 70, tabsHeight: 46, tabsHidden: false })).toBe(124);
    expect(stickOffset({ headerHeight: 70, tabsTop: 70, tabsHeight: 90, tabsHidden: false })).toBe(168);
  });
  it('sits under the header when there are no page tabs', () => {
    expect(stickOffset({ headerHeight: 70, tabsTop: 70, tabsHeight: 46, tabsHidden: true })).toBe(78);
  });
  it('uses the strip own pin position, not the header height', () => {
    expect(stickOffset({ headerHeight: 60, tabsTop: 70, tabsHeight: 46, tabsHidden: false })).toBe(124);
  });
  it('honours a custom gap', () => {
    expect(stickOffset({ headerHeight: 70, tabsTop: 70, tabsHeight: 46, tabsHidden: false, gap: 0 })).toBe(116);
  });
});

function frame({ header = 70, tabs = 46, top = '70px', hidden = false } = {}) {
  document.documentElement.style.removeProperty('--stick-top');
  document.body.innerHTML = `<header class="app-header"></header><nav id="subtabs" style="top:${top}" ${hidden ? 'hidden' : ''}></nav>`;
  const h = document.querySelector('.app-header');
  const t = document.querySelector('#subtabs');
  Object.defineProperty(h, 'offsetHeight', { configurable: true, value: header });
  Object.defineProperty(t, 'offsetHeight', { configurable: true, value: tabs });
  return { h, t };
}
const value = () => document.documentElement.style.getPropertyValue('--stick-top');

describe('watchStickTop', () => {
  it('publishes the offset as --stick-top, and again when asked to refresh', () => {
    const { t } = frame();
    const w = watchStickTop(document, document.querySelector('.app-header'), t);
    expect(value()).toBe('124px');
    Object.defineProperty(t, 'offsetHeight', { configurable: true, value: 90 }); // the tabs wrapped onto a second row
    w.refresh();
    expect(value()).toBe('168px');
    w.stop();
  });
  it('drops under the header alone when the tabs are hidden', () => {
    const { t } = frame({ hidden: true });
    const w = watchStickTop(document, document.querySelector('.app-header'), t);
    expect(value()).toBe('78px');
    w.stop();
  });
  it('still works without ResizeObserver', () => {
    const { t } = frame();
    const had = globalThis.ResizeObserver;
    delete globalThis.ResizeObserver;
    const w = watchStickTop(document, document.querySelector('.app-header'), t);
    expect(value()).toBe('124px');
    w.stop();
    if (had) globalThis.ResizeObserver = had;
  });
});
