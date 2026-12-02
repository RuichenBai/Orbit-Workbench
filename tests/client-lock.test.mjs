import {test} from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFile} from 'node:fs/promises';
import {initialState} from '../dist/core.js';
test('a save conflict cannot prevent revocation and local page clearing',async()=>{
 const code=(await readFile(new URL('../dist/session.js',import.meta.url),'utf8')).replace('export async function workspaceSession','async function workspaceSession')+'\nworkspaceSession();';
 const calls=[];let cleared=0,redirect='';
 const context={fetch:async(url,options={})=>{calls.push(url);if(url==='/api/auth/session')return response(200,{csrf:'test',username:'owner'});if(url==='/api/workspace'&&options.method!=='PUT')return response(200,{state:initialState(),revision:'old'});if(url==='/api/workspace')return response(409,{error:'conflict'});return response(200,{ok:true});},document:{querySelector:()=>null,body:{replaceChildren:()=>cleared++},addEventListener:()=>{}},window:{addEventListener:()=>{}},localStorage:{removeItem:()=>{}},location:{replace:url=>redirect=url},setTimeout:()=>1,clearTimeout:()=>{},setInterval:()=>1,clearInterval:()=>{},AbortSignal,Date,JSON,Error};
 const api=await vm.runInNewContext(code,context);api.schedule(initialState());await api.logout();
 assert.ok(calls.includes('/api/auth/logout'));assert.ok(cleared>=1);assert.equal(redirect,'/login');
 function response(status,data){return {status,ok:status>=200&&status<300,json:async()=>data};}
});
