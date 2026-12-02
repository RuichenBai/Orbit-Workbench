import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {lstat} from 'node:fs/promises';
import {createOwner,seal,unseal,digest} from './security.mjs';
import {privateDirectory,atomicWrite,createPrivate,readJSON} from './files.mjs';
import {initialState,normalizeState} from '../dist/core.js';
export async function initializeOwner(dataDir,username,password){
 const dir=await privateDirectory(dataDir),key=randomBytes(32);
 try{
  try{await lstat(path.join(dir,'workspace.enc.json'));throw new Error('目录中已有加密数据，请恢复对应账号或使用新空目录；不会覆盖原数据。');}catch(e){if(e.code!=='ENOENT')throw e;}
  // Exclusive owner creation prevents a second initialization from replacing credentials.
  const owner=await createOwner(username,password,key);
  await createPrivate(path.join(dir,'owner.json'),owner);
  try{await createPrivate(path.join(dir,'workspace.enc.json'),seal(key,initialState(),'workspace'));}
  catch(e){throw new Error('账号已创建但初始化数据失败，请保留 owner.json，检查目录后重新启动服务。',{cause:e});}
 }finally{key.fill(0);}
}
export class Vault{
 constructor(dataDir){this.file=path.join(dataDir,'workspace.enc.json');this.queue=Promise.resolve();}
 async read(key){const envelope=await readJSON(this.file);return {state:normalizeState(unseal(key,envelope,'workspace')),revision:digest(JSON.stringify(envelope))};}
 write(key,state,revision){
  const requestKey=Buffer.from(key);
  const next=this.queue.then(async()=>{try{const current=await this.read(requestKey);if(current.revision!==revision){const error=new Error('配置已在其他页面更新，请重新载入再修改');error.status=409;throw error;}let normalized;try{normalized=normalizeState(state);}catch(e){e.status=400;throw e;}const envelope=seal(requestKey,normalized,'workspace');await atomicWrite(this.file,envelope);return {revision:digest(JSON.stringify(envelope))};}finally{requestKey.fill(0);}});
  this.queue=next.catch(()=>{});return next;
 }
}
