/* Optional, event-driven presentation. The game alone decides what actually happened. */
(function(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CardBattleMoment = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  'use strict';
  const kinds = {combo: 'コンボ成立', comeback: '逆転', power: '大技発動'};
  const str = v => typeof v === 'string' ? v.trim() : '';
  function create(options = {}) {
    const host = options.host, doc = options.document || (host && host.ownerDocument);
    const win = doc && doc.defaultView;
    let panel, live, timer, revision = 0, key = '', disposed = false;
    const el = (tag, cls, value) => {
      const node = doc.createElement(tag); node.className = cls;
      if (value !== undefined) node.textContent = value;
      return node;
    };
    function mount() {
      if (disposed || !doc || !host || typeof host.append !== 'function') return false;
      if (!panel) {
        panel = el('div', 'cb-moment');
        panel.hidden = true;
        panel.setAttribute('aria-hidden', 'true');
        live = el('div', 'cb-moment-live');
        live.setAttribute('role', 'status');
        live.setAttribute('aria-live', 'polite');
        live.setAttribute('aria-atomic', 'true');
        host.append(panel, live);
      }
      return true;
    }
    function clear() {
      revision++;
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined; key = '';
      if (panel) { panel.hidden = true; panel.replaceChildren(); }
      if (live) live.textContent = '';
    }
    function show(event) {
      if (!event || !Object.hasOwn(kinds, event.kind) || !str(event.title) || !mount()) return false;
      const kind = event.kind, title = str(event.title), detail = str(event.detail);
      const nextKey = JSON.stringify([kind, title, detail]);
      if (key === nextKey) return false;
      clear(); key = nextKey;
      const osReduced = win && win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const motion = typeof options.motion === 'function' ? options.motion() : options.motion;
      panel.dataset.kind = kind;
      panel.dataset.motion = String(motion !== false && !osReduced);
      panel.append(el('span','cb-moment__kind', kinds[kind]));
      const copy = el('div','cb-moment__copy');
      copy.append(el('strong','cb-moment__title',title));
      if (detail) copy.append(el('span','cb-moment__detail',detail));
      panel.append(copy);
      panel.hidden = false;
      live.textContent = [kinds[kind], title, detail].filter(Boolean).join('。');
      const current = revision;
      timer = setTimeout(() => { if (current === revision) clear(); }, 3600);
      return true;
    }
    function destroy() {
      clear();
      if (panel) panel.remove();
      if (live) live.remove();
      panel = live = null; disposed = true;
    }
    mount();
    return {show,clear,destroy};
  }
  return {create};
});
