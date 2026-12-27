// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearOutboxRegistry, installSignOutGuard, resetSignOutGuard } from '../../js/shared/outbox.js';

const settle = () => new Promise((r) => setTimeout(r, 0));
let button;
let asked;
let answer;
let signedOut;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  clearOutboxRegistry();
  resetSignOutGuard();
  asked = [];
  answer = false;
  signedOut = 0;
  document.body.innerHTML = '<div id="root"><button data-action="signout">Sign out</button></div>';
  button = document.querySelector('button');
  document.getElementById('root').onclick = () => (signedOut += 1);
  installSignOutGuard(document, (m) => (asked.push(m), answer));
});
afterEach(resetSignOutGuard);

describe('signing out with unsaved drafts on the device', () => {
  it.each([
    ['closing', () => localStorage.setItem('dua.closing.draft.k1', '{}')],
    ['check list', () => localStorage.setItem('dua.checklist.draft.2026-12-27', '{}')],
    ['note', () => sessionStorage.setItem('dua.workspace.draft.d1', '{}')],
  ])('asks first when there is a %s draft, and Cancel keeps the person signed in', async (_name, seed) => {
    seed();
    button.click();
    await settle();
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain('1 unsaved draft');
    expect(signedOut).toBe(0);
  });

  it('counts them all, and OK goes on to sign out', async () => {
    localStorage.setItem('dua.closing.draft.k1', '{}');
    sessionStorage.setItem('dua.workspace.draft.d1', '{}');
    answer = true;
    button.click();
    await settle();
    expect(asked[0]).toContain('2 unsaved drafts');
    expect(signedOut).toBe(1);
  });

  it('does not ask about the spare copy left after a closing conflict was settled', async () => {
    localStorage.setItem('dua.closing.draft.k1.mine', '{}');
    button.click();
    await settle();
    expect(asked).toHaveLength(0);
  });

  it('does not ask for other things kept on the device', async () => {
    localStorage.setItem('dua.theme', 'dark');
    localStorage.setItem('dua.closing.billsheet.v1', '{}');
    button.click();
    await settle();
    expect(asked).toHaveLength(0);
    expect(signedOut).toBe(1);
  });
});
