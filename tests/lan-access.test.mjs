import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {X509Certificate} from 'node:crypto';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import {ensureTLS,opensslPath} from '../lib/tls.mjs';
import {createWorkbenchServer} from '../lib/server.mjs';
import {initializeOwner} from '../lib/vault.mjs';

test('registered LAN identity and workspace password are separate access checks',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'orbit-lan-test-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const openssl=await opensslPath();
  async function identity(name,extension) {
    execFileSync(openssl,['req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:P-256','-nodes',
      '-days','1','-subj','/CN='+name,'-addext','basicConstraints=critical,CA:FALSE',
      '-addext',extension,'-out',name+'.crt','-keyout',name+'.key'],{cwd:dir,stdio:'ignore',windowsHide:true});
    const cert=await readFile(path.join(dir,name+'.crt')),key=await readFile(path.join(dir,name+'.key'));
    return {cert,key,fingerprint:new X509Certificate(cert).fingerprint256};
  }
  const local=await ensureTLS(path.join(dir,'tls'));
  const endpoint=await identity('orbit.home.arpa','subjectAltName=DNS:orbit.home.arpa');
  const first=await identity('first','extendedKeyUsage=clientAuth');
  const second=await identity('second','extendedKeyUsage=clientAuth');
  const devices=new Set([first.fingerprint,second.fingerprint]);
  const workbench=await createWorkbenchServer({dataDir:dir,tls:local,lan:{...endpoint,
    ca:[first.cert,second.cert],devices,allows:addr=>addr==='127.0.0.1'}});
  await initializeOwner(dir,'owner','a test password for LAN only');
  for(const listener of [workbench,workbench.lanServer]){
    await new Promise(r=>listener.listen(0,'127.0.0.1',r));
    t.after(()=>new Promise(r=>listener.close(r)));
  }
  const port=workbench.lanServer.address().port,host='orbit.home.arpa:'+port;
  function request(route,client,headers={},body) {
    return new Promise((resolve,reject)=>{
      const req=https.request({hostname:'127.0.0.1',port,servername:'orbit.home.arpa',ca:endpoint.cert,
        key:client?.key,cert:client?.cert,agent:false,path:route,method:body?'POST':'GET',
        headers:{Host:host,Origin:'https://'+host,'Content-Type':'application/json','X-Orbit-Client':'1',...headers}},
        res=>{res.resume();res.on('end',()=>resolve({status:res.statusCode,headers:res.headers}));});
      req.on('error',reject);req.end(body?JSON.stringify(body):undefined);
    });
  }
  await assert.rejects(request('/login'),e=>/CERTIFICATE_REQUIRED|ECONNRESET/.test(e.code||''));
  assert.equal((await request('/api/workspace',first)).status,401);
  const signedIn=await request('/api/auth/login',first,{}, {username:'owner',password:'a test password for LAN only'});
  assert.equal(signedIn.status,200);
  const headers={Cookie:signedIn.headers['set-cookie'][0].split(';')[0]};
  assert.equal((await request('/api/workspace',first,headers)).status,200);
  assert.equal((await request('/api/workspace',second,headers)).status,401);
  devices.delete(first.fingerprint);
  assert.equal((await request('/login',first)).status,403);
});
