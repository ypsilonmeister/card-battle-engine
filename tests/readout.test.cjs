'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {render,formatChange,preload}=require('../readout.js');
const {create}=require('../feedback.js');
function setup() {
  const doc={createElement:tag=>new El(tag,doc)};
  class El {
    constructor(tag,d) { this.tagName=tag;this.ownerDocument=d;this.children=[];this.dataset={};this.hidden=false;this.textContent='';this.classList={add:c=>this.cls=c}; }
    append(...nodes){this.children.push(...nodes);nodes.forEach(n=>n.parent=this);}
    replaceChildren(...nodes){this.children=[];this.append(...nodes);}
    setAttribute(k,v){this[k]=v;}
    remove(){this.parent.children=this.parent.children.filter(c=>c!==this);}
  }
  doc.body=doc.createElement('body');return {doc,host:doc.createElement('div')};
}
test('public literal rendering: invalid and equal changes are ignored; no markup; empty state cleared',()=>{
  const {host}=setup();
  assert(render(host,{effects:[{label:'<img src=x>',detail:'next turn',tone:'warning'},{label:''}],changes:[{label:'HP',before:10,after:7},{label:'equal',before:0,after:0},{label:'bad',before:NaN,after:0}],notes:['note']})); 
  assert(!host.hidden);
  assert.equal(host.children.length,2);
  const [effect,change]=host.children[0].children;
  assert.equal(effect.children[0].textContent,'<img src=x>');
  assert.equal(effect.dataset.tone,'warning');
  assert.equal(change.children[1].textContent,'10 → 7');
  assert.equal(host.children[1].textContent,'note');
  assert(render(host,{}));assert(host.hidden);assert.equal(host.children.length,0);
  assert.equal(render(null,{}),false);
});
test('public change reason handles zero, text and omitted explanation without invented reasons',()=>{
  assert.equal(formatChange({reason:'手番開始',label:'HP',before:1,after:0}),'手番開始：HP 1 → 0');
  assert.equal(formatChange({reason:'',label:'状態',before:'待ち',after:'済'}),'状態 待ち → 済');
  assert.equal(formatChange({reason:'a',label:'HP',before:1,after:1}),'');
  assert.equal(formatChange({reason:'a',label:'HP',before:null,after:1}),'');
});
test('inline feedback mounts to designated host; accessible status remains independent, cleanup works',()=>{
  const {doc,host}=setup();doc.body.append(host);
  const api=create({document:doc,host,motion:false});
  assert.equal(host.children[0].className,'cb-feedback cb-feedback--inline');
  assert.equal(doc.body.children[1].role,'status');api.show({title:'test'});assert(!host.children[0].hidden);
  api.destroy();assert.equal(host.children.length,0);assert.equal(doc.body.children.length,1);
});
test('non-browser preloader safely resolves and never fetches',async()=>{assert.deepEqual(await preload(['a.svg']),[]);});
