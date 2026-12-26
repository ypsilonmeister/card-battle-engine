/* Optional presentation helper. It never reads engine state or changes the game. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CardBattleFeedback = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const tones = ['neutral', 'good', 'bad', 'warning'];
  const text = value => typeof value === 'string' ? value.trim() : '';

  function normalize(message) {
    if (!message || !text(message.title)) return null;
    const changes = [];
    for (const change of Array.isArray(message.changes) ? message.changes : []) {
      if (change && text(change.label) && Number.isFinite(change.before) &&
          Number.isFinite(change.after) && change.before !== change.after) {
        changes.push({label: text(change.label), before: change.before, after: change.after});
        if (changes.length === 3) break;
      }
    }
    return {title: text(message.title), detail: text(message.detail),
      tone: tones.includes(message.tone) ? message.tone : 'neutral', major: message.major === true, changes};
  }

  function create(options = {}) {
    const doc = options.document || (typeof document === 'undefined' ? null : document);
    const win = doc && doc.defaultView;
    let layer, live, timer, key = '', majorUntil = 0, revision = 0, disposed = false;

    function element(tag, cls, value) {
      const el = doc.createElement(tag);
      el.className = cls;
      if (value !== undefined) el.textContent = value;
      return el;
    }
    function mount() {
      if (!doc || !doc.body || disposed) return false;
      if (!layer) {
        const host = options.host;
        const inline = host && typeof host.append === 'function';
        layer = element('div', 'cb-feedback' + (inline ? ' cb-feedback--inline' : ''));
        layer.hidden = true;
        layer.setAttribute('aria-hidden', 'true');
        live = element('div', 'cb-feedback-live');
        live.setAttribute('role', 'status');
        live.setAttribute('aria-live', 'polite');
        live.setAttribute('aria-atomic', 'true');
        (inline ? host : doc.body).append(layer);
        doc.body.append(live);
      }
      return true;
    }
    function clear() {
      revision++;
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined; key = ''; majorUntil = 0;
      if (layer) { layer.hidden = true; layer.replaceChildren(); }
      if (live) live.textContent = '';
    }
    function show(message) {
      const m = normalize(message);
      if (!m || !mount()) return false;
      const nextKey = JSON.stringify(m);
      // CPUs may resolve several actions in one tick. Don't bury a major beat
      // under a routine number change, or play back obsolete queued messages.
      const now = Date.now();
      if (key === nextKey || (!m.major && now < majorUntil)) return false;
      clear();
      key = nextKey; majorUntil = m.major ? now + 1200 : 0;
      const reduce = win && win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const motion = typeof options.motion === 'function' ? options.motion() : options.motion;
      layer.dataset.tone = m.tone;
      layer.dataset.major = String(m.major);
      layer.dataset.motion = String(motion !== false && !reduce);
      const panel = element('div', 'cb-feedback__panel');
      panel.append(element('strong', 'cb-feedback__title', m.title));
      if (m.detail) panel.append(element('span', 'cb-feedback__detail', m.detail));
      if (m.changes.length) {
        const list = element('div', 'cb-feedback__changes');
        for (const c of m.changes) {
          const pill = element('span', 'cb-feedback__change');
          pill.append(element('span', 'cb-feedback__label', c.label),
            element('b', 'cb-feedback__values', c.before + ' → ' + c.after));
          list.append(pill);
        }
        panel.append(list);
      }
      layer.append(panel);
      layer.hidden = false;
      live.textContent = [m.title, m.detail, ...m.changes.map(c => c.label + ' ' + c.before + ' → ' + c.after)].filter(Boolean).join('。');
      const whenShown = revision;
      timer = setTimeout(() => { if (revision === whenShown) clear(); }, m.major ? 4400 : 3000);
      return true;
    }
    function destroy() {
      clear();
      if (layer) layer.remove();
      if (live) live.remove();
      layer = live = null; disposed = true;
    }
    mount(); // Register the live region before its first announcement.
    return {show, clear, destroy};
  }
  return {create};
});
