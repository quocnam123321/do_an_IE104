const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const load = () => import('../server/src/registration-identity.js');
test('registration identity validates names and role-specific codes without inventing identities', async () => {
  const { registrationIdentity: parse } = await load();
  assert.deepEqual(parse({ fullName: '  Nguyễn An  ', institutionCode: '24521174' }, 'student'), {name:'Nguyễn An',code:'24521174'});
  assert.deepEqual(parse({ fullName: 'Lê Bình', institutionCode:' gv-01 '},'lecturer'),{name:'Lê Bình',code:'GV-01'});
  for (const fullName of ['', '  ', null, 'x'.repeat(101), 'A\0B', 'A\nB']) assert.ok(parse({fullName,institutionCode:'24521174'},'student').error);
  for (const institutionCode of ['',null,'1234567','123456789','GV001']) assert.ok(parse({fullName:'An',institutionCode},'student').error);
  for (const institutionCode of ['',null,'A B','A\0B','a'.repeat(33)]) assert.ok(parse({fullName:'An',institutionCode},'lecturer').error);
});
test('registration creates initial profile using submitted name and optional email', async () => {
  const {insertRegisteredAccount: insert} = await load();
  const calls=[]; const client={query:async(sql,params)=>{calls.push({sql,params});return {rowCount:1,rows:[{id:'new-account',display_name:'An',institution_code:'24521174'}]};}};
  const account=await insert(client,{username:'student1',passwordHash:'hashed',email:null,role:'student',name:'An',code:'24521174'});
  assert.equal(account.institution_code,'24521174');
  assert.deepEqual(calls[0].params,['student1','hashed',null,'student','An','24521174']);
  assert.deepEqual(calls[1].params,['new-account','An','']);
});
test('duplicate username does not create an orphan profile; persistence errors propagate for rollback',async()=>{
  const {insertRegisteredAccount:insert}=await load();let count=0;
  assert.equal(await insert({query:async()=>{count++;return {rowCount:0,rows:[]};}},{}),null);assert.equal(count,1);
  const failure=new Error('profile write failed');count=0;
  await assert.rejects(insert({query:async()=>{if(++count===2)throw failure;return {rowCount:1,rows:[{id:'test'}]};}},{}),error=>error===failure);
});
test('signup changes ID label and validation per role, and submits both identity fields without Google signup',async()=>{
  const source=fs.readFileSync('web/assets/js/auth-pages.js','utf8');
  const block=source.slice(source.indexOf('function signup()'),source.indexOf('async function reset()'));
  const code={},role={value:'',addEventListener(_,fn){this.change=fn;}};
  const nodes={'register-code-label':{},'register-code-hint':{},'database-signin-link':{},'database-register-status':{}};
  const form={elements:{role,institutionCode:code}};let submit;
  const context={byId:id=>id==='database-register-form'?form:(nodes[id]||{}),preserveInvitation(){},bindForm:(_,__,fn)=>submit=fn,authRequest:async(route,options)=>{context.request={route,...options};return {account:{username:'student'}};}};
  vm.createContext(context);vm.runInContext(block+'\nsignup();',context);
  role.value='student';role.change();assert.equal(code.pattern,'[0-9]{8}');assert.equal(code.inputMode,'numeric');assert.equal(nodes['register-code-label'].textContent,'Mã số sinh viên');
  role.value='lecturer';role.change();assert.equal(code.maxLength,32);assert.equal(nodes['register-code-label'].textContent,'Mã giảng viên');
  nodes['database-signin-link'].focus=()=>{};
  await submit({fullName:'An',institutionCode:'GV001',password:'example',confirmPassword:'example'});
  assert.equal(context.request.body.fullName,'An');assert.equal(context.request.body.institutionCode,'GV001');assert.equal('confirmPassword' in context.request.body,false);
  const html=fs.readFileSync('web/pages/chung/dang-ky.html','utf8');assert.ok(!html.includes('database-google'));assert.ok(!block.includes('showGoogle'));
  assert.match(html,/name="fullName"[^>]*required/);assert.match(html,/name="institutionCode"[^>]*required/);
});

test('real identities stay distinct from demo names and retain their code after profile saves',()=>{
  const security=fs.readFileSync('server/src/auth-security.js','utf8');
  const fn=security.slice(security.indexOf('export function publicAccount('),security.indexOf('function roleCookie(')).replace('export function','function');
  const context={demoDisplayName:()=> 'Demo name'};vm.createContext(context);vm.runInContext(fn+'\nthis.read=publicAccount;',context);
  const real=context.read({role:'lecturer',display_name:'Real name',institution_code:'GV-NEW',is_demo:false});assert.equal(real.displayName,'Real name');assert.equal(real.code,'GV-NEW');
  assert.equal(context.read({role:'lecturer',is_demo:true}).displayName,'Demo name');
  const profile=fs.readFileSync('server/src/profile-routes.js','utf8');assert.match(profile,/revision: 0, \.\.\.profile, \.\.\.identityFields\(account\)/);assert.match(profile,/profile: \{ \.\.\.result.rows\[0\], \.\.\.identityFields\(account\)/);
});
