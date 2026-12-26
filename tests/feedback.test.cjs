'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {create} = require('../feedback.js');

class El {
  constructor(tag) {
    this.tagName = tag; this.children = []; this.dataset = {};
    this.attributes = {}; this.textContent = ''; this.hidden = false;
  }
  setAttribute(k, v) { this.attributes[k] = v; }
  append(...nodes) { nodes.forEach(n => { this.children.push(n); n.parent = this; }); }
  replaceChildren() { this.children = []; }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(n => n !== this); }
}
function setup(opts = {}, systemReduced = false) {
  const body = new El('body');
  const doc = {body, createElement: tag => new El(tag),
    defaultView: {matchMedia: () => ({matches: systemReduced})}};
  const api = create({document: doc, ...opts});
  return {api, body, layer: body.children[0], live: body.children[1]};
}
function clock(run) {
  const previous = [Date.now, global.setTimeout, global.clearTimeout];
  let now = 0, id = 0;
  const jobs = new Map();
  Date.now = () => now;
  global.setTimeout = (fn, ms) => { jobs.set(++id, {fn, ms}); return id; };
  global.clearTimeout = id => jobs.delete(id);
  try { run({jobs, tick: ms => { now += ms; }}); }
  finally { [Date.now, global.setTimeout, global.clearTimeout] = previous; }
}
test('never needs engine state; server/no-document calls do not crash', () => {
  const f = create(); assert.equal(f.show({title:'Test'}), false); f.clear(); f.destroy();
});
test('filters input and writes only text; live content includes the same public changes', () => {
  const {api,layer,live} = setup();
  assert.equal(api.show({title:'  '}),false);
  assert.equal(api.show({title:'<img onerror=x>', detail:'  literal  ',tone:'bogus',changes:[
    {label:'skip',before:1,after:1},{label:'skip',before:NaN,after:1},
    ...[1,2,3,4].map(x=>({label:'m'+x,before:0,after:x}))
  ]}), true);
  assert.equal(layer.dataset.tone,'neutral'); assert.equal(layer.hidden,false);
  const [title,detail,chips]=layer.children[0].children;
  assert.equal(title.textContent,'<img onerror=x>'); assert.equal(detail.textContent,'literal');
  assert.equal(chips.children.length,3); assert.equal(chips.children[2].children[1].textContent,'0 → 3');
  assert.equal(layer.attributes['aria-hidden'],'true'); assert.equal(live.attributes.role,'status');
  assert.equal(live.attributes['aria-live'],'polite');
  assert.match(live.textContent,/m3 0 → 3/); assert.doesNotMatch(live.textContent,/m4|skip/); api.destroy();
});
test('duplicate, burst and stale timeout never erase or delay the newest major beat', () => clock(({jobs,tick}) => {
  const {api,layer,live}=setup();
  const a={title:'a',major:true}, b={title:'b',major:true};
  assert(api.show(a)); const [{fn:stale,ms}]=jobs.values();
  assert.equal(ms,4400);assert(!api.show(a));assert(!api.show({title:'ordinary'}));
  assert(api.show(b));assert.equal(jobs.size,1);
  stale();assert.equal(live.textContent,'b');assert.equal(layer.hidden,false);
  tick(1200);assert(api.show({title:'ordinary'}));assert.equal(jobs.size,1);
  const [current]=jobs.values();assert.equal(current.ms,3000);current.fn();
  assert.equal(jobs.size,0);assert.equal(layer.hidden,true);assert.equal(live.textContent,'');
  assert(api.show({title:'ordinary'}));api.clear();assert.equal(jobs.size,0);
  assert(api.show(a));api.destroy();assert.equal(jobs.size,0);assert(!api.show({title:'after destroy'}));
}));
test('either motion setting wins; updates pull the game preference at each show', () => {
  let enabled = false;
  for (const system of [false,true]) {
    enabled=false;const {api,layer,body}=setup({motion:()=>enabled},system);
    api.show({title:'a'});assert.equal(layer.dataset.motion,'false');
    enabled=true;api.show({title:'b'});assert.equal(layer.dataset.motion,String(!system));
    api.destroy();assert.equal(body.children.length,0);
  }
  const {api,layer}=setup({motion:false});api.show({title:'x'});
  assert.equal(layer.dataset.motion,'false');api.destroy();
});
