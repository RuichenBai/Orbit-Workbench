import {test} from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,rm} from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import https from 'node:https';
import {ensureTLS} from '../lib/tls.mjs';import {createWorkbenchServer} from '../lib/server.mjs';
test('fresh deployment has no default account and no web initialization endpoint',async t=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'orbit-empty-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const tls=await ensureTLS(path.join(dir,'tls')),server=await createWorkbenchServer({dataDir:dir,tls,port:0});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const port=server.address().port;
 async function request(route,method='GET',data){return new Promise((resolve,reject)=>{const req=https.request({hostname:'127.0.0.1',servername:'orbit.localhost',port,path:route,method,ca:tls.cert,headers:{Host:`orbit.localhost:${port}`,Origin:`https://orbit.localhost:${port}`,'X-Orbit-Client':'1','Content-Type':'application/json'}},res=>{let text='';res.on('data',c=>text+=c);res.on('end',()=>resolve({status:res.statusCode,text}));});req.on('error',reject);req.end(data?JSON.stringify(data):undefined);});}
 assert.equal(JSON.parse((await request('/api/status')).text).initialized,false);
 assert.equal((await request('/api/auth/login','POST',{username:'admin',password:'admin'})).status,503);
 assert.equal((await request('/api/auth/setup','POST',{username:'admin',password:'guess'})).status,401);
 const login=await request('/login');assert.equal(login.status,200);assert.match(login.text,/本机创建账号/);
 await assert.rejects(()=>createWorkbenchServer({dataDir:dir}),/TLS/);
});
