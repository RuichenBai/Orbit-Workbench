import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';

test('security module provides authenticated encryption and password wrapping',async()=>{
 let module;try{module=await import('../lib/security.mjs');}catch{}
 assert.ok(module,'必须实现服务端认证与加密，静态网页不能保护本地数据');
 const {seal,unseal,createOwner,unlockOwner}=module;
 const key=randomBytes(32),value={secret:'local-only'};
 const a=seal(key,value,'workspace'),b=seal(key,value,'workspace');
 assert.notEqual(a.iv,b.iv);assert.ok(!JSON.stringify(a).includes('local-only'));
 assert.deepEqual(unseal(key,a,'workspace'),value);
 assert.throws(()=>unseal(key,a,'backup'));
 assert.throws(()=>unseal(randomBytes(32),a,'workspace'));
 assert.throws(()=>unseal(key,{...a,tag:randomBytes(16).toString('base64')},'workspace'));
 const owner=await createOwner('owner','correct horse orbit battery',key);
 assert.ok(!JSON.stringify(owner).includes('correct horse'));
 assert.deepEqual(await unlockOwner(owner,'owner','correct horse orbit battery'),key);
 await assert.rejects(()=>unlockOwner(owner,'owner','incorrect-password'));
 await assert.rejects(()=>unlockOwner(owner,'someone','correct horse orbit battery'));
 await assert.rejects(()=>createOwner('owner','short',key));
});
