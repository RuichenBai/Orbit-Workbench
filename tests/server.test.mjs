import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import os from 'node:os';import path from 'node:path';import https from 'node:https';
import {initializeOwner} from '../lib/vault.mjs';
import {initialState} from '../dist/core.js';
import {unlockOwner,unseal} from '../lib/security.mjs';
import {Vault} from '../lib/vault.mjs';
test('HTTPS enforces real authentication, CSRF, encryption, revisions and revocation',async t=>{
 let app;try{app=await import('../lib/server.mjs');}catch{}
 assert.ok(app,'必须实现受认证的 HTTPS 服务');
 const {ensureTLS}=await import('../lib/tls.mjs');
 const dir=await mkdtemp(path.join(os.tmpdir(),'orbit-security-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const tls=await ensureTLS(path.join(dir,'tls'));
 await initializeOwner(dir,'owner','correct horse orbit battery');
 await assert.rejects(()=>initializeOwner(dir,'attacker','another password long enough'));
 let clock=Date.now();
 const server=await app.createWorkbenchServer({dataDir:dir,tls,port:0,now:()=>clock,rateLimit:2,rateWindow:1000});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const port=server.address().port,origin=`https://orbit.localhost:${port}`;
 const request=(pathname,{method='GET',body,headers={}}={})=>new Promise((resolve,reject)=>{
  const req=https.request({hostname:'127.0.0.1',servername:'orbit.localhost',port,path:pathname,method,ca:tls.cert,headers:{Host:`orbit.localhost:${port}`,...(body!==undefined?{'Content-Type':'application/json',Origin:origin,'X-Orbit-Client':'1'}:{}),...headers}},res=>{let text='';res.on('data',c=>text+=c);res.on('end',()=>{let json;try{json=JSON.parse(text);}catch{}resolve({status:res.statusCode,headers:res.headers,text,json});});});req.on('error',reject);req.end(body===undefined?undefined:JSON.stringify(body));
 });
 assert.equal((await request('/api/workspace')).status,401);
 assert.equal((await request('/api/system/metrics')).status,401);
 assert.equal((await request('/desktop-tools.js')).status,401);
 assert.equal((await request('/')).status,302);
 const loginPage=await request('/login');
 assert.match(loginPage.text,/<form id="login-form" method="post"/);
 assert.match(loginPage.text,/id="login-submit" disabled/);
 assert.equal((await request('/app.js')).status,401);
 assert.equal((await request('/.runtime/owner.json')).status,401);
 assert.equal((await request('/api/status',{headers:{Host:'evil.example'}})).status,421);
 assert.equal((await request('/api/auth/login',{method:'POST',body:{},headers:{Origin:'https://evil.example'}})).status,403);
 assert.equal((await request('/api/auth/login',{method:'POST',body:{username:'owner',password:'bad'}})).status,401);
 const login=await request('/api/auth/login',{method:'POST',body:{username:'owner',password:'correct horse orbit battery'}});
 assert.equal(login.status,200);const cookie=login.headers['set-cookie'][0];
 assert.match(cookie,/HttpOnly/);assert.match(cookie,/Secure/);assert.match(cookie,/SameSite=Strict/);assert.match(cookie,/^__Host-orbit=/);
 let auth={Cookie:cookie.split(';')[0]},csrf=login.json.csrf;
 await t.test('missing Origin, missing client header and cross-site reads are rejected',async()=>{
  assert.equal((await request('/api/auth/logout',{method:'POST',body:{},headers:{...auth,Origin:''}})).status,403);
  assert.equal((await request('/api/auth/logout',{method:'POST',body:{},headers:{...auth,'X-Orbit-Client':''}})).status,403);
  assert.equal((await request('/api/workspace',{headers:{...auth,'Sec-Fetch-Site':'cross-site'}})).status,403);
 });
 assert.equal((await request('/api/workspace',{method:'PUT',body:{},headers:auth})).status,403);
 const data=await request('/api/workspace',{headers:auth});assert.equal(data.status,200);
 await t.test('desktop shortcuts are served after login and return real host metrics',async()=>{
  const desktop=await request('/',{headers:auth});
  for(const action of ['system-monitor','codex-agent','service-manager'])assert.ok(desktop.text.includes('data-action="'+action+'"'));
  assert.equal((await request('/desktop-tools.css',{headers:auth})).status,200);
  assert.equal((await request('/desktop-tools.js',{headers:auth})).status,200);
  const metrics=await request('/api/system/metrics',{headers:auth});
  assert.equal(metrics.status,200);assert.ok(metrics.json.cores>0);
  assert.ok(metrics.json.cpu>=0&&metrics.json.cpu<=100);assert.ok(metrics.json.memory.total>0);assert.ok(metrics.json.uptime>=0);
 });
 const state=initialState();state.note='private workspace test';
 state.apps.push({id:'local',name:'测试服务',url:'https://127.0.0.1:'+port,mode:'tab',favorite:false,icon:'orbit',description:''});
 const saved=await request('/api/workspace',{method:'PUT',body:{state,revision:data.json.revision},headers:{...auth,'X-CSRF-Token':csrf}});assert.equal(saved.status,200);
 await t.test('only saved local service ports can be checked by an authenticated owner',async()=>{
  const probe=(id,headers)=>request('/api/services/check',{method:'POST',body:{id},headers});
  assert.equal((await probe('local',{})).status,401);
  assert.equal((await probe('local',auth)).status,403);
  const headers={...auth,'X-CSRF-Token':csrf};
  assert.equal((await probe('notion',headers)).status,400);
  assert.equal((await probe('missing',headers)).status,404);
  assert.equal((await probe('local',headers)).json.reachable,true);
 });
 assert.ok(!(await readFile(path.join(dir,'workspace.enc.json'),'utf8')).includes('private workspace test'));
 assert.equal((await request('/api/workspace',{method:'PUT',body:{state,revision:data.json.revision},headers:{...auth,'X-CSRF-Token':csrf}})).status,409);
 assert.equal((await request('/api/workspace',{headers:auth})).json.state.note,'private workspace test');
 assert.equal((await request('/workspace/agents/secret.txt',{headers:auth})).status,404);
 assert.equal((await request('/.runtime/owner.json',{headers:auth})).status,404);
 assert.match((await request('/',{headers:auth})).headers['content-security-policy'],/frame-ancestors 'none'/);
 const backup=await request('/api/backup',{headers:auth});assert.equal(backup.status,200);assert.ok(!backup.text.includes('private workspace test'));
 await t.test('encrypted backup restores with the export-time password',async()=>{
  const current=await request('/api/workspace',{headers:auth});
  const restored=await request('/api/backup/restore',{method:'POST',body:{backup:backup.json,password:'correct horse orbit battery',revision:current.json.revision},headers:{...auth,'X-CSRF-Token':csrf}});
  assert.equal(restored.status,200);assert.equal((await request('/api/workspace',{headers:auth})).json.state.note,'private workspace test');
 });
 await t.test('valid near-limit workspace backups remain restorable after base64 overhead',async()=>{
  const current=await request('/api/workspace',{headers:auth});const large=initialState();
  large.workflows=Array.from({length:100},(_,i)=>({id:'large-'+i,name:'large',description:'',icon:'workflow',color:'',provider:'custom',type:'webhook',url:'',body:JSON.stringify({text:'x'.repeat(65000)}),enabled:true,template:false}));
  assert.equal((await request('/api/workspace',{method:'PUT',body:{state:large,revision:current.json.revision},headers:{...auth,'X-CSRF-Token':csrf}})).status,200);
  const exported=await request('/api/backup',{headers:auth});assert.ok(exported.text.length>8*1024*1024);
  const latest=await request('/api/workspace',{headers:auth});
  const restored=await request('/api/backup/restore',{method:'POST',body:{backup:exported.json,password:'correct horse orbit battery',revision:latest.json.revision},headers:{...auth,'X-CSRF-Token':csrf}});assert.equal(restored.status,200);
  const after=await request('/api/workspace',{headers:auth});assert.equal(after.json.state.workflows.length,100);
  assert.equal((await request('/api/workspace',{method:'PUT',body:{state,revision:after.json.revision},headers:{...auth,'X-CSRF-Token':csrf}})).status,200);
 });
 await t.test('password rotation revokes previous cookies and rejects the old password',async()=>{
  const changed=await request('/api/auth/password',{method:'POST',body:{currentPassword:'correct horse orbit battery',newPassword:'a new independent orbit password'},headers:{...auth,'X-CSRF-Token':csrf}});assert.equal(changed.status,200);
  assert.equal((await request('/api/workspace',{headers:auth})).status,401);
  assert.equal((await request('/api/auth/login',{method:'POST',body:{username:'owner',password:'correct horse orbit battery'}})).status,401);
  const next=await request('/api/auth/login',{method:'POST',body:{username:'owner',password:'a new independent orbit password'}});assert.equal(next.status,200);auth={Cookie:next.headers['set-cookie'][0].split(';')[0]};csrf=next.json.csrf;
  assert.equal((await request('/api/workspace',{headers:auth})).json.state.note,'private workspace test');
 });
 await t.test('backup key is stable even if the session is revoked after decryption',async()=>{
  const original=Vault.prototype.read;let release,ready;const barrier=new Promise(r=>ready=r),continueRead=new Promise(r=>release=r);
  Vault.prototype.read=async function(key){const result=await original.call(this,key);ready();await continueRead;return result;};
  try{const downloading=request('/api/backup',{headers:auth});await barrier;
   assert.equal((await request('/api/auth/logout',{method:'POST',body:{},headers:{...auth,'X-CSRF-Token':csrf}})).status,200);release();
   const result=await downloading;assert.equal(result.status,200);const key=await unlockOwner(result.json.owner,'owner','a new independent orbit password');
   assert.equal(unseal(key,result.json.workspace,'backup').note,'private workspace test');assert.throws(()=>unseal(Buffer.alloc(32),result.json.workspace,'backup'));key.fill(0);
  }finally{release();Vault.prototype.read=original;}
 });
 assert.equal((await request('/api/workspace',{headers:auth})).status,401);
 await t.test('parallel password validation is serialized and rate windows recover',async()=>{
  const parallel=await Promise.all(Array.from({length:3},()=>request('/api/auth/login',{method:'POST',body:{username:'owner',password:'bad'}})));
  assert.equal(parallel.filter(r=>r.status===401).length,1);assert.equal(parallel.filter(r=>r.status===429).length,2);
  assert.equal((await request('/api/auth/login',{method:'POST',body:{username:'owner',password:'bad'}})).status,401);
  assert.equal((await request('/api/auth/login',{method:'POST',body:{username:'owner',password:'a new independent orbit password'}})).status,429);
  clock+=1001;
  assert.equal((await request('/api/auth/login',{method:'POST',body:{username:'owner',password:'a new independent orbit password'}})).status,200);
 });
});
