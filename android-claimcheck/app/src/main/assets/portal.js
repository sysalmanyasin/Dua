/* global window, document, location, URL, Request, XMLHttpRequest, XPathResult, HTMLInputElement, Event */
// Helpers run inside the AGICO portal page. The portal is only read: sign in, search, sign out.
(function () {
  if (window.__cc) return;
  const hits = [];
  const keep = (url, status, body) => {
    const u = new URL(url, location.href);
    if (!u.pathname.endsWith('/api/claims')) return;
    let items = null;
    try {
      items = (typeof body === 'string' ? JSON.parse(body) : body).items;
    } catch {
      /* not a claim list */
    }
    hits.push({ query: Array.from(u.searchParams.values()), status, items });
  };

  // Watch the portal's own search requests, so nothing about them has to be guessed.
  const realFetch = window.fetch;
  window.fetch = async function (input, init) {
    const response = await realFetch.call(this, input, init);
    const url = input instanceof Request ? input.url : String(input);
    response
      .clone()
      .text()
      .then((text) => keep(url, response.status, text))
      .catch(() => {});
    return response;
  };
  const realOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.addEventListener('load', () => keep(String(url), this.status, this.responseType === 'json' ? this.response : this.responseText));
    return realOpen.apply(this, arguments);
  };

  const button = (name) =>
    Array.from(document.querySelectorAll('button, [role=button], input[type=submit]')).find((b) =>
      (b.innerText || b.value || '').trim().toLowerCase().includes(name),
    );
  const type = (box, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, value);
    box.dispatchEvent(new Event('input', { bubbles: true }));
    box.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const click = (name) => {
    const b = button(name);
    if (!b || b.disabled) return false;
    b.click();
    return true;
  };
  const claimBox = () => {
    const label = "//*[normalize-space(text())='Claim reference']";
    const path = `(${label}/descendant::input | ${label}/following::input)[1]`;
    return document.evaluate(path, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
  };

  window.__cc = {
    formReady: () => !!document.querySelector('input[type=password]'),
    fill(user, password) {
      const userBox = document.querySelector('input:not([type=password]):not([type=hidden]):not([type=checkbox]):not([type=radio])');
      const passwordBox = document.querySelector('input[type=password]');
      if (!userBox || !passwordBox) return false;
      type(userBox, user);
      type(passwordBox, password);
      return true;
    },
    signIn: () => click('sign in'),
    signedIn: () => !!button('sign out'),
    signOut: () => click('sign out'),
    open(route) {
      location.hash = route;
      return true;
    },
    typeClaim(route, claim) {
      const box = claimBox();
      if (!location.hash.startsWith(route) || !box) return false;
      type(box, claim);
      return true;
    },
    search() {
      hits.length = 0;
      return click('apply filters');
    },
    result(claim) {
      const hit = hits.find((h) => h.query.includes(claim));
      if (!hit) return null;
      if (!hit.items) return { error: `search answered HTTP ${hit.status}` };
      const found = hit.items.filter((i) => String(i.reference || '').startsWith(claim));
      const dates = hit.query.filter((v) => /^(\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4})/.test(v));
      const item = found[found.length - 1];
      return {
        found: found.length > 0,
        status: item ? String(item.status || item.billStatusLabel || 'no status') : '',
        dates,
      };
    },
  };
})();
