const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function setup(reduce=false) {
  class Node {
    constructor(text='') {
      this.textContent=text;this.isConnected=true;this.parentNode={};this.attrs={};this.children=[];
      this.classes=new Set();this.classList={add:n=>this.classes.add(n),remove:n=>this.classes.delete(n)};
      this.style={setProperty:(k,v)=>this.attrs[k]=v,removeProperty:k=>delete this.attrs[k]};
    }
    setAttribute(k,v){this.attrs[k]=v;} removeAttribute(k){delete this.attrs[k];}
    before(node){node.parentNode=this.parentNode;this.wrapper=node;}
    append(...nodes){this.children.push(...nodes);nodes.forEach(node=>node.parentNode=this);}
    replaceWith(node){node.parentNode=this.parentNode;this.parentNode=null;}
  }
  const counter=new Node('23'),label=new Node('53% hoàn thành'),meter=new Node();meter.value=53;meter.id='progress-1';
  meter.closest=()=>({querySelector:s=>s==='a'?{getAttribute:()=>'?project=one'}:label});
  let visibility,mutations,change;const queued=new Map();let id=0;const observed=new Set();
  const media={matches:reduce,addEventListener:(e,fn)=>change=fn};
  const ctx={window:{matchMedia:()=>media},getComputedStyle:()=>({font:'',fontFamily:'Inter',fontSize:'30px',fontWeight:'700',fontStyle:'normal',fontStretch:'100%',fontVariantNumeric:'tabular-nums',fontFeatureSettings:'normal',fontVariationSettings:'normal',lineHeight:'34.5px',letterSpacing:'normal'}),
    document:{querySelector:()=>({querySelectorAll:s=>s.includes('summary-card')?[counter]:[meter]}),createElement:()=>new Node()},
    IntersectionObserver:class{constructor(fn){visibility=fn;}observe(n){observed.add(n);}unobserve(n){observed.delete(n);}disconnect(){observed.clear();}},
    MutationObserver:class{constructor(fn){mutations=fn;}observe(){}disconnect(){}},
    requestAnimationFrame:fn=>{queued.set(++id,fn);return id;},cancelAnimationFrame:id=>queued.delete(id)};
  vm.createContext(ctx);vm.runInContext(fs.readFileSync('web/assets/js/overview-value-motion.js','utf8'),ctx);
  const step=now=>{const calls=[...queued.values()];queued.clear();calls.forEach(fn=>fn(now));};
  return {counter,label,meter,observed,queued,step,show:()=>visibility([...observed].map(target=>({target,isIntersecting:true}))),scan:()=>mutations(),reduce:()=>{media.matches=true;change();}};
}
test('counter and progress animations preserve canonical and accessible values throughout their frames',()=>{
  const ui=setup();ui.show();ui.step(0);ui.step(350);
  assert.equal(ui.counter.textContent,'23');assert.equal(ui.label.textContent,'53% hoàn thành');assert.equal(ui.meter.value,53);
  assert.equal(ui.counter.wrapper.children[1].attrs['aria-hidden'],'true');
  assert.equal(ui.counter.wrapper.children[1].style.fontWeight,'700');
  assert.equal(ui.counter.wrapper.children[1].style.fontSize,'30px');
  assert.equal(ui.counter.wrapper.children[1].style.fontVariantNumeric,'tabular-nums');
  assert.equal(ui.counter.wrapper.children[1].attrs['data-overview-frame'],'17');
  assert.equal(ui.meter.attrs['--overview-motion-scale'],'0.75');
  ui.step(700);assert.equal(ui.queued.size,0);assert.equal(ui.counter.classes.size,0);assert.equal(ui.meter.classes.size,0);
  assert.equal(ui.meter.attrs['--overview-motion-scale'],undefined);
  ui.scan();assert.equal(ui.observed.size,0);
});
test('new data or translations during a frame cannot be overwritten by an earlier animation',()=>{
  const ui=setup();ui.show();ui.step(0);ui.counter.textContent='29';ui.label.textContent='53% complete';ui.meter.value=60;
  ui.step(100);assert.equal(ui.counter.textContent,'29');assert.equal(ui.label.textContent,'53% complete');assert.equal(ui.meter.value,60);
  assert.equal(ui.counter.classes.size,0);assert.equal(ui.meter.classes.size,0);assert.equal(ui.queued.size,0);
});
test('reduced motion starts with real values and disabling motion mid-flight removes every decorative frame',()=>{
  const off=setup(true);assert.equal(off.observed.size,0);assert.equal(off.queued.size,0);assert.equal(off.counter.textContent,'23');
  const ui=setup();ui.show();ui.step(0);ui.reduce();
  assert.equal(ui.queued.size,0);assert.equal(ui.observed.size,0);assert.equal(ui.counter.classes.size,0);assert.equal(ui.meter.classes.size,0);
  assert.equal(ui.counter.textContent,'23');assert.equal(ui.meter.value,53);
});
test('loading placeholders and an initial zero do not prevent animation when real counts arrive later',()=>{
  const ui=setup();ui.counter.textContent='—';ui.show();
  assert.equal(ui.counter.wrapper,undefined);
  ui.counter.textContent='0';ui.scan();assert.equal(ui.observed.has(ui.counter),false);
  ui.counter.textContent='23';ui.scan();ui.show();
  assert.equal(ui.counter.textContent,'23');assert.equal(ui.counter.wrapper.children[1].attrs['data-overview-frame'],'0');
});
