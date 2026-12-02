import {test} from 'node:test';import assert from 'node:assert/strict';import {randomBytes} from 'node:crypto';
import {Sessions,digest} from '../lib/security.mjs';
test('passive metrics do not extend the idle deadline',()=>{
 let time=0;const sessions=new Sessions({idle:100,now:()=>time});
 const {raw}=sessions.create(randomBytes(32),'owner');
 time=99;assert.ok(sessions.get(raw,false));time=100;assert.equal(sessions.get(raw,false),null);
});
test('session tokens are random, hashed on server, and rotated on new login',()=>{
 const sessions=new Sessions(),key=randomBytes(32),a=sessions.create(key,'owner');
 assert.equal(a.raw.length,43);assert.ok(sessions.items.has(digest(a.raw)));assert.ok(!sessions.items.has(a.raw));
 const b=sessions.create(key,'owner');assert.notEqual(a.raw,b.raw);assert.equal(sessions.get(a.raw),null);assert.ok(a.session.key.every(b=>b===0));assert.ok(sessions.get(b.raw));sessions.clear();
});
test('idle expiration wipes decrypted key material',()=>{
 let time=0;const sessions=new Sessions({idle:100,lifetime:1000,now:()=>time});const a=sessions.create(randomBytes(32),'owner');
 time=99;assert.ok(sessions.get(a.raw));time=199;assert.equal(sessions.get(a.raw),null);assert.ok(a.session.key.every(b=>b===0));
});
test('absolute expiration cannot be extended by activity',()=>{
 let time=0;const sessions=new Sessions({idle:100,lifetime:150,now:()=>time});const a=sessions.create(randomBytes(32),'owner');
 time=90;assert.ok(sessions.get(a.raw));time=150;assert.equal(sessions.get(a.raw),null);
});
