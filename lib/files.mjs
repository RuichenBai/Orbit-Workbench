import {mkdir,readFile,writeFile,rename,unlink,lstat,chmod,realpath,open} from 'node:fs/promises';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
export async function privateDirectory(dir){
 await mkdir(dir,{recursive:true,mode:0o700});const stat=await lstat(dir);
 if(stat.isSymbolicLink()||!stat.isDirectory())throw new Error('私有数据目录不能是符号链接');
 if(process.platform!=='win32'){
  if(stat.uid!==process.getuid())throw new Error('数据目录必须属于当前服务用户');
  await chmod(dir,0o700);
 }
 return realpath(dir);
}
export async function readPrivate(file){
 const stat=await lstat(file);if(stat.isSymbolicLink()||!stat.isFile())throw new Error('拒绝非普通数据文件');
 if(process.platform!=='win32'&&(stat.uid!==process.getuid()||(stat.mode&0o077)))throw new Error('私有文件必须属于服务用户且权限为 600');
 return readFile(file,'utf8');
}
export async function atomicWrite(file,value){
 const temp=path.join(path.dirname(file),`.write-${randomBytes(12).toString('hex')}`);
 const handle=await open(temp,'wx',0o600);
 try{await handle.writeFile(typeof value==='string'?value:JSON.stringify(value));await handle.sync();}finally{await handle.close();}
 try{await rename(temp,file);}catch(e){await unlink(temp).catch(()=>{});throw e;}
}
export async function createPrivate(file,value){await writeFile(file,JSON.stringify(value),{flag:'wx',mode:0o600});}
export async function readJSON(file){return JSON.parse(await readPrivate(file));}
