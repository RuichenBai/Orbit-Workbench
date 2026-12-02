import {randomBytes,scrypt,createCipheriv,createDecipheriv,timingSafeEqual,createHash} from 'node:crypto';
import {promisify} from 'node:util';
const derive=promisify(scrypt);
export const KDF=Object.freeze({N:131072,r:8,p:1});
export const token=()=>randomBytes(32).toString('base64url');
export const digest=value=>createHash('sha256').update(value).digest('hex');
export function equal(a,b){const x=Buffer.from(String(a)),y=Buffer.from(String(b));return x.length===y.length&&timingSafeEqual(x,y);}
export function seal(key,value,purpose){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
 cipher.setAAD(Buffer.from(`orbit:v1:${purpose}`));
 const ciphertext=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);
 return {version:1,algorithm:'aes-256-gcm',iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),ciphertext:ciphertext.toString('base64')};
}
export function unseal(key,envelope,purpose){
 if(!envelope||envelope.version!==1||envelope.algorithm!=='aes-256-gcm')throw new Error('密文格式无效');
 const iv=Buffer.from(envelope.iv,'base64'),tag=Buffer.from(envelope.tag,'base64');
 if(iv.length!==12||tag.length!==16)throw new Error('密文参数无效');
 const decipher=createDecipheriv('aes-256-gcm',key,iv);decipher.setAAD(Buffer.from(`orbit:v1:${purpose}`));decipher.setAuthTag(tag);
 return JSON.parse(Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext,'base64')),decipher.final()]).toString('utf8'));
}
export function passwordPolicy(password){
 if(typeof password!=='string'||[...password].length<14||Buffer.byteLength(password,'utf8')>1024)throw new Error('密码至少 14 个字符，最多 1024 字节；建议使用独有的长口令。');
}
async function derivePassword(password,salt){return derive(password,salt,64,{...KDF,maxmem:256*1024*1024});}
export async function createOwner(username,password,masterKey){
 passwordPolicy(password);if(typeof username!=='string'||!/^[-\p{L}\p{N}_.]{1,64}$/u.test(username))throw new Error('用户名请使用 1–64 个字母、汉字、数字或 -_.');
 const salt=randomBytes(32);const derived=await derivePassword(password,salt);
 try{return {version:1,username,kdf:{name:'scrypt',...KDF,salt:salt.toString('base64')},verifier:derived.subarray(0,32).toString('base64'),wrappedKey:seal(derived.subarray(32),{key:masterKey.toString('base64')},'master-key')};}finally{derived.fill(0);}
}
export async function unlockOwner(owner,username,password){
 if(typeof password!=='string'||Buffer.byteLength(password,'utf8')>1024||!owner||owner.version!==1||owner.kdf?.name!=='scrypt'||Object.entries(KDF).some(([k,v])=>owner.kdf[k]!==v))throw new Error('用户名或密码不正确');
 const derived=await derivePassword(password,Buffer.from(owner.kdf.salt,'base64'));
 try{if(!equal(username,owner.username)||!equal(derived.subarray(0,32).toString('base64'),owner.verifier))throw new Error('用户名或密码不正确');const key=Buffer.from(unseal(derived.subarray(32),owner.wrappedKey,'master-key').key,'base64');if(key.length!==32)throw new Error('密钥格式无效');return key;}finally{derived.fill(0);}
}
export class Sessions{
 constructor({idle=15*60*1000,lifetime=8*60*60*1000,now=Date.now}={}){this.items=new Map();this.idle=idle;this.lifetime=lifetime;this.now=now;}
 create(key,username){this.clear();const raw=token(),now=this.now();const session={key:Buffer.from(key),username,csrf:token(),created:now,last:now};this.items.set(digest(raw),session);return {raw,session};}
 get(raw,touch=true){if(typeof raw!=='string'||raw.length>100)return null;const id=digest(raw),s=this.items.get(id);if(!s)return null;const now=this.now();if(now-s.last>=this.idle||now-s.created>=this.lifetime){this.remove(raw);return null;}if(touch)s.last=now;return s;}
 remove(raw){const id=digest(raw||''),s=this.items.get(id);if(s)s.key.fill(0);this.items.delete(id);}
 clear(){for(const s of this.items.values())s.key.fill(0);this.items.clear();}
 sweep(){for(const [id,s]of this.items){if(this.now()-s.last>=this.idle||this.now()-s.created>=this.lifetime){s.key.fill(0);this.items.delete(id);}}}
}
