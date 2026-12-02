import {access,chmod,lstat,readFile,rename,mkdtemp,rm} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {X509Certificate,createPrivateKey} from 'node:crypto';
import path from 'node:path';
import {privateDirectory,readPrivate} from './files.mjs';
export async function opensslPath(){
 if(process.env.ORBIT_OPENSSL_BIN)return process.env.ORBIT_OPENSSL_BIN;
 if(process.platform==='win32')for(const p of ['C:\\Program Files\\Git\\usr\\bin\\openssl.exe','C:\\Program Files\\Git\\mingw64\\bin\\openssl.exe']){try{await access(p);return p;}catch{}}
 return 'openssl';
}
export async function ensureTLS(dir){
 await privateDirectory(dir);const keyFile=path.join(dir,'server-key.pem'),certFile=path.join(dir,'server-cert.pem');
 const present=await Promise.all([keyFile,certFile].map(p=>access(p).then(()=>true,()=>false)));
 if(present.some(Boolean)&&!present.every(Boolean))throw new Error('TLS 证书文件不完整，请修复，不会自动覆盖现有证书。');
 if(!present[0]){
  const stage=await mkdtemp(path.join(dir,'.tls-'));
  try{
   const executable=await opensslPath();
   await new Promise((resolve,reject)=>{const child=spawn(executable,['req','-x509','-newkey','rsa:3072','-sha256','-nodes','-days','397','-subj','/CN=Orbit local workbench','-addext','subjectAltName=DNS:orbit.localhost,DNS:localhost,IP:127.0.0.1','-addext','basicConstraints=critical,CA:FALSE','-addext','keyUsage=critical,digitalSignature,keyEncipherment','-addext','extendedKeyUsage=serverAuth','-keyout',path.join(stage,'key.pem'),'-out',path.join(stage,'cert.pem')],{stdio:'ignore',windowsHide:true});child.on('error',()=>reject(new Error('需要 OpenSSL。请安装系统 OpenSSL 或设置 ORBIT_OPENSSL_BIN。')));child.on('close',code=>code===0?resolve():reject(new Error('生成 TLS 证书失败')));});
   if(process.platform!=='win32'){await chmod(path.join(stage,'key.pem'),0o600);await chmod(path.join(stage,'cert.pem'),0o600);}
   await rename(path.join(stage,'key.pem'),keyFile);await rename(path.join(stage,'cert.pem'),certFile);
  }finally{await rm(stage,{recursive:true,force:true});}
 }
 return checkedTLS(await readPrivate(keyFile),await readPrivate(certFile));
}

// The Linux installer keeps the signing key outside this read-only service directory.
export async function deploymentTLS(dataDir){
 if(!process.env.ORBIT_TLS_DIR)return ensureTLS(path.join(dataDir,'tls'));
 const dir=process.env.ORBIT_TLS_DIR,keyFile=path.join(dir,'server-key.pem'),certFile=path.join(dir,'server-cert.pem');
 const stat=await lstat(keyFile);
 if(process.platform!=='linux'||!stat.isFile()||stat.uid!==0||(stat.mode&0o137)!==0)throw new Error('部署私钥必须为 root 所有，权限为 600 或 640');
 return checkedTLS(await readFile(keyFile,'utf8'),await readFile(certFile,'utf8'));
}

function checkedTLS(key,cert){
 const x509=new X509Certificate(cert);
 if(!x509.checkPrivateKey(createPrivateKey(key))||!x509.checkHost('orbit.localhost')||!x509.checkIP('127.0.0.1'))throw new Error('TLS 证书必须与私钥匹配且包含 orbit.localhost 和 127.0.0.1');
 if(Date.parse(x509.validTo)<=Date.now()||Date.parse(x509.validFrom)>Date.now())throw new Error('TLS 证书未生效或已过期');
 return {key,cert,minVersion:'TLSv1.2',fingerprint:x509.fingerprint256};
}
