'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict');
const {create}=require('../moment.js');
class El {
  constructor(){this.children=[];this.dataset={};this.hidden=false;this.attributes={};}
  append(...els){for(const e of els){e.parent=this;this.children.push(e);}}
  replaceChildren(){this.children=[];}
  remove(){this.parent.children=this.parent.children.filter(e=>e!==this);}
  setAttribute(k,v){this.attributes[k]=v;}
}
function setup(os=false,motion=true){
  const host=new El(), document={createElement:()=>new El(),defaultView:{matchMedia:()=>({matches:os})}};
  host.ownerDocument=document;
  const api=create({host,motion});return {host,api,panel:host.children[0],live:host.children[1]};
}
test('safe without host or document; rejects invalid kinds and empty title',()=>{
  const a=create();assert(!a.show({kind:'combo',title:'x'}));a.clear();a.destroy();
  const {api}=setup();for(const event of [null,{}, {kind:'constructor',title:'x'},{kind:'combo',title:' '}])assert(!api.show(event));api.destroy();
});
test('literal public event, nonrepeating cue, accessible copy and destroy',()=>{
  const {api,host,panel,live}=setup();
  assert(api.show({kind:'combo',title:'<img src=x>',detail:'公開結果'}));
  assert(!api.show({kind:'combo',title:'<img src=x>',detail:'公開結果'}));
  assert.equal(panel.children[1].children[0].textContent,'<img src=x>');
  assert.equal(live.attributes.role,'status');assert.match(live.textContent,/コンボ成立。<img src=x>。公開結果/);
  assert(api.show({kind:'comeback',title:'HP差'}));assert.equal(panel.children.length,2);
  api.clear();assert(panel.hidden);assert.equal(live.textContent,'');
  api.destroy();assert.equal(host.children.length,0);assert(!api.show({kind:'power',title:'x'}));
});
test('game setting and OS both disable motion; checks preference on each new cue',()=>{
  let game=false;const a=setup(false,()=>game);a.api.show({kind:'combo',title:'x'});
  assert.equal(a.panel.dataset.motion,'false');game=true;a.api.show({kind:'combo',title:'y'});
  assert.equal(a.panel.dataset.motion,'true');a.api.destroy();
  const b=setup(true,true);b.api.show({kind:'power',title:'z'});assert.equal(b.panel.dataset.motion,'false');b.api.destroy();
});
test('stale expiry cannot hide a different achieved moment; clear and destroy cancel clock',()=>{
  const old=[global.setTimeout,global.clearTimeout];let id=0;const callbacks=new Map();
  global.setTimeout=(fn,ms)=>{assert.equal(ms,3600);callbacks.set(++id,fn);return id;};
  global.clearTimeout=k=>callbacks.delete(k);
  try{
    const {api,panel}=setup();api.show({kind:'combo',title:'A'});const stale=callbacks.get(1);
    api.show({kind:'power',title:'B'});assert.equal(callbacks.size,1);stale();assert(!panel.hidden);
    callbacks.get(2)();assert(panel.hidden);assert.equal(callbacks.size,0);
    api.show({kind:'power',title:'C'});api.destroy();assert.equal(callbacks.size,0);
  }finally{[global.setTimeout,global.clearTimeout]=old;}
});
