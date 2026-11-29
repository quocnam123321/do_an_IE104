const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
function setup() {
  const node = () => ({ children: [], attrs: {}, style: { setProperty(k,v) { this[k]=v; } }, classList: { add() {} },
    append(...items) { this.children.push(...items); }, replaceChildren(...items) { this.children=items; },
    setAttribute(k,v) { this.attrs[k]=v; } });
  const icon = { cloneNode: () => ({ logo: true }) };
  const host = node(); host.clientWidth=520;
  const calls=[];
  const context={document:{querySelector: s=>s.includes('svg') ? icon : {offsetHeight:48},getElementById:()=>({textContent:' Đăng nhập bằng Google '}),createElement:node},getComputedStyle:()=>({fontSize:'16px',borderRadius:'8px'})};
  vm.createContext(context);
  vm.runInContext(fs.readFileSync('web/assets/js/google-button-surface.js','utf8').replace('export function','function')+'\nglobalThis.render=renderGoogleSignInButton;',context);
  return { host,calls,render:options=>context.render({renderButton:(...args)=>calls.push(args)},host,options) };
}
test('login presentation matches input type and height while the Google widget remains the interactive control',()=>{
  const {host,calls,render}=setup();
  render({formButton:true,width:400,text:'signin_with',locale:'vi'});
  const [presentation,native]=host.children;
  assert.equal(presentation.attrs['aria-hidden'],'true');
  assert.equal(presentation.children[1].textContent,'Đăng nhập bằng Google');
  assert.equal(host.style['--google-control-font-size'],'16px');
  assert.equal(host.style['--google-control-height'],'48px');
  assert.equal(native.style.transform,'scale(1.3, 1.5)');
  assert.equal(calls.length,1);assert.equal(calls[0][0],native);
  assert.equal(calls[0][1].size,'medium');assert.equal(calls[0][1].width,'400');
});
test('Google controls outside the login form retain their existing native rendering',()=>{
  const {host,calls,render}=setup();
  render({formButton:false,width:320,text:'continue_with',locale:'en'});
  assert.equal(host.children.length,0);assert.equal(calls[0][0],host);
  assert.equal(calls[0][1].size,'large');assert.equal(calls[0][1].logo_alignment,'left');
});
