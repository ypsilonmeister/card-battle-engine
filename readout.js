/* Optional display-only components: callers supply public information.
 * No rules, hidden zones, or state references are read by this module. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.CardBattleReadout = factory(root);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';
  const text = value => typeof value === 'string' ? value.trim() : '';
  const tones = new Set(['neutral','good','bad','warning']);
  const value = x => typeof x === 'number' && Number.isFinite(x) ? String(x) : text(x);
  function normalizeChange(c) {
    if (!c || !text(c.label)) return null;
    const before = value(c.before), after = value(c.after);
    return before !== '' && after !== '' && before !== after
      ? {label:text(c.label), before, after} : null;
  }
  function formatChange(c) {
    const change = normalizeChange(c);
    if (!change) return '';
    return (text(c.reason) ? text(c.reason) + '：' : '') +
      change.label + ' ' + change.before + ' → ' + change.after;
  }
  function render(host, data = {}) {
    if (!host || !host.ownerDocument || typeof host.replaceChildren !== 'function') return false;
    const doc = host.ownerDocument;
    const el = (tag, classname, str) => {
      const node = doc.createElement(tag);
      node.className = classname;
      if (str !== undefined) node.textContent = str;
      return node;
    };
    const children = [];
    const row = el('div','cb-readout__row');
    for (const e of Array.isArray(data.effects) ? data.effects : []) {
      if (!e || !text(e.label)) continue;
      const chip = el('span','cb-readout__effect');
      chip.dataset.tone = tones.has(e.tone) ? e.tone : 'neutral';
      chip.append(el('b','cb-readout__label',text(e.label)));
      if (text(e.detail)) chip.append(el('span','cb-readout__detail',text(e.detail)));
      row.append(chip);
    }
    for (const c of Array.isArray(data.changes) ? data.changes : []) {
      const change = normalizeChange(c);
      if (!change) continue;
      const chip = el('span','cb-readout__change');
      chip.append(el('span','cb-readout__label',change.label), el('b','cb-readout__values',change.before+' → '+change.after));
      row.append(chip);
    }
    if (row.children.length) children.push(row);
    for (const n of Array.isArray(data.notes) ? data.notes : []) {
      if (text(n)) children.push(el('div','cb-readout__note',text(n)));
    }
    host.classList.add('cb-readout');
    host.replaceChildren(...children);
    host.hidden = children.length === 0;
    return true;
  }

  // Keep a small cache of already-requested, same-origin public assets.
  // Queue at most 4 image requests at once; error or timeout never prevents play.
  const cache = new Map(), queue = [];
  let active = 0;
  function pump() {
    while (active < 4 && queue.length) {
      const task = queue.shift();
      active++;
      let done = false, timer, image;
      const finish = ok => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (image) { image.onload = null; image.onerror = null; }
        if (!ok) cache.delete(task.url);
        task.resolve(ok);
        active--;
        pump();
      };
      try {
        image = new root.Image();
        image.onload = () => finish(true);
        image.onerror = () => finish(false);
        timer = setTimeout(() => finish(false), 12000);
        image.src = task.url;
      } catch (_) { finish(false); }
    }
  }
  function preload(urls) {
    if (!Array.isArray(urls) || !root.location || !root.Image) return Promise.resolve([]);
    const selected = new Set();
    for (const u of urls) {
      if (!text(u)) continue;
      try {
        const url = new URL(u, root.document && root.document.baseURI || root.location.href);
        if (!['http:','https:'].includes(url.protocol) || url.origin !== root.location.origin) continue;
        selected.add(url.href);
        if (selected.size >= 128) break;
      } catch (_) { /* ignore malformed inputs */ }
    }
    const promises = [];
    for (const url of selected) {
      let p = cache.get(url);
      if (!p) {
        if (cache.size >= 128) break;
        p = new Promise(resolve => queue.push({url,resolve}));
        cache.set(url,p);
      }
      promises.push(p);
    }
    pump();
    return Promise.all(promises);
  }
  return {render, formatChange, preload};
});
