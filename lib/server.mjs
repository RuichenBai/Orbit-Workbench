import https from 'node:https';
import path from 'node:path';
import {readFile} from 'node:fs/promises';
import {Sessions,unlockOwner,createOwner,seal,unseal,equal} from './security.mjs';
import {privateDirectory,readJSON,atomicWrite} from './files.mjs';
import {Vault} from './vault.mjs';
import {metricsReader} from './metrics.mjs';
import {normalizeState,loopbackTarget} from '../dist/core.js';
import {portReachable} from './service-status.mjs';
import {lanName} from './lan.mjs';
const PUBLIC=new Set(['/login','/login.js','/login.css','/favicon.svg']);
const ASSETS=new Map([['/','index.html'],['/index.html','index.html'],['/login','login.html'],...['login.js','login.css','favicon.svg','app.js','core.js','style.css','refinements.css','session.js','desktop-tools.js','desktop-tools.css'].map(f=>['/'+f,f])]);
const TYPES={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml'};
const MAX_BODY=8*1024*1024;
const MAX_BACKUP_BODY=12*1024*1024;
function failure(message,status=400){const error=new Error(message);error.status=status;return error;}
function json(res,status,value){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value));}
function securityHeaders(res,remote){
 res.setHeader('Cache-Control','no-store, max-age=0');res.setHeader('Pragma','no-cache');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');res.setHeader('Cross-Origin-Opener-Policy','same-origin');res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(), payment=(), usb=()');
 const targets=remote?'https:':'https: http://127.0.0.1:* http://localhost:*';
 res.setHeader('Content-Security-Policy',`default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' ${targets}; frame-src ${targets}; base-uri 'none'; object-src 'none'; form-action 'self'; frame-ancestors 'none'`);
}
function cookie(raw,maxAge=8*3600){return `__Host-orbit=${raw}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;}
function requestCookie(req){const match=(req.headers.cookie||'').match(/(?:^|;\s*)__Host-orbit=([A-Za-z0-9_-]{43})(?:;|$)/);return match?.[1]||'';}
async function body(req,limit=MAX_BODY){
 if(req.headers['content-type']?.split(';')[0].trim()!=='application/json')throw failure('仅接受 JSON 请求',415);
 if(Number(req.headers['content-length'])>limit)throw failure('请求过大',413);
 const chunks=[];let bytes=0;for await(const chunk of req){bytes+=chunk.length;if(bytes>limit)throw failure('请求过大',413);chunks.push(chunk);}
 try{const parsed=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw Error();return parsed;}catch{throw failure('JSON 请求格式无效');}
}
export async function createWorkbenchServer({dataDir,tls,lan=null,port=4173,assetsDir=path.resolve(import.meta.dirname,'../dist'),now=Date.now,rateLimit=5,rateWindow=5*60*1000}={}){
 if(!tls?.key||!tls?.cert)throw new Error('必须配置 TLS，禁止回退到 HTTP');
 const dir=await privateDirectory(dataDir),vault=new Vault(dir),sessions=new Sessions({now});const ownerPath=path.join(dir,'owner.json');
 const readMetrics=metricsReader(dir);
 const attempts=new Map();
 let authenticating=false;
 const server=https.createServer({...tls,minVersion:'TLSv1.2'},(req,res)=>handle(req,res,false));
 const lanServer=lan ? https.createServer({key:lan.key,cert:lan.cert,ca:lan.ca,
  minVersion:'TLSv1.3',requestCert:true,rejectUnauthorized:true,handshakeTimeout:5000},
  (req,res)=>handle(req,res,true)) : null;
 if(lanServer)lanServer.prependListener('connection',socket=>{if(!lan.allows(socket.remoteAddress))socket.destroy();});
 async function handle(req,res,remote){
  securityHeaders(res,remote);
  try{
   const device=remote ? req.socket.getPeerCertificate().fingerprint256 : 'local';
   if(remote&&(!req.socket.authorized||!lan.devices.has(device)))throw failure('设备未获授权',403);
   const origin=`https://${remote?lanName:'orbit.localhost'}:${req.socket.localPort||port}`;
   if(req.headers.host!==new URL(origin).host)throw failure('请求主机无效，请使用 '+origin,421);
   const pathname=new URL(req.url,origin).pathname;
   if(pathname.startsWith('/api/')&&req.headers['sec-fetch-site']==='cross-site')throw failure('拒绝跨站请求',403);
   const mutation=!['GET','HEAD'].includes(req.method);
   if(mutation&&(req.headers.origin!==origin||req.headers['x-orbit-client']!=='1'))throw failure('请求来源无效',403);
   if(req.method==='GET'&&pathname==='/api/status'){
    let initialized=false;try{await readJSON(ownerPath);initialized=true;}catch(e){if(e.code!=='ENOENT')throw e;}return json(res,200,{initialized,localOnly:!lan});
   }
   if(!attempts.has(device))attempts.set(device,{failures:0,blockedUntil:0});
   const limit=attempts.get(device);
   if(req.method==='POST'&&pathname==='/api/auth/login'){
    if(now()<limit.blockedUntil){res.setHeader('Retry-After',Math.ceil((limit.blockedUntil-now())/1000));throw failure('尝试过多，请稍后重试',429);}
    if(authenticating)throw failure('正在处理登录，请稍后重试',429);
    const credentials=await body(req,8192);
    if(authenticating||now()<limit.blockedUntil)throw failure('正在处理登录或尝试过多，请稍后重试',429);
    authenticating=true;let key;
    try{
     let owner;try{owner=await readJSON(ownerPath);}catch(e){if(e.code==='ENOENT')throw failure('请先在部署主机终端初始化账号',503);throw e;}
     try{key=await unlockOwner(owner,credentials.username,credentials.password);}
     catch{limit.failures++;if(limit.failures>=rateLimit){limit.blockedUntil=now()+rateWindow;limit.failures=0;}throw failure('用户名或密码不正确',401);}
     const {raw,session}=sessions.create(key,owner.username);session.device=device;limit.failures=0;limit.blockedUntil=0;res.setHeader('Set-Cookie',cookie(raw));return json(res,200,{csrf:session.csrf,username:session.username});
    }finally{authenticating=false;key?.fill(0);}
   }
   if(['GET','HEAD'].includes(req.method)&&PUBLIC.has(pathname))return await serve(pathname,req,res);
   const raw=requestCookie(req),candidate=sessions.get(raw,false);
   const session=candidate?.device===device?sessions.get(raw,pathname!=='/api/system/metrics'):null;
   if(!session){if(req.method==='GET'&&pathname==='/'){res.writeHead(302,{Location:'/login'});return res.end();}throw failure('请先登录',401);}
   if(mutation&&!equal(req.headers['x-csrf-token']||'',session.csrf))throw failure('安全令牌无效，请重新登录',403);
   if(req.method==='GET'&&pathname==='/api/system/metrics')return json(res,200,await readMetrics());
   if(req.method==='POST'&&pathname==='/api/services/check'){
    const {id}=await body(req,2048);
    const {state}=await vault.read(session.key);
    const app=state.apps.find(entry=>entry.id===id);
    if(!app)throw failure('未找到已保存的入口',404);
    const target=loopbackTarget(app.url);
    if(!target)throw failure('只能检查已登记的本机回环服务');
    return json(res,200,{reachable:await portReachable(target)});
   }
   if(req.method==='GET'&&pathname==='/api/auth/session')return json(res,200,{csrf:session.csrf,username:session.username,idleMinutes:15,lanEnabled:Boolean(lan),remote});
   if(req.method==='POST'&&pathname==='/api/auth/logout'){await body(req);sessions.remove(raw);res.setHeader('Set-Cookie',cookie('',0));res.setHeader('Clear-Site-Data','"cache", "storage"');return json(res,200,{ok:true});}
   if(req.method==='GET'&&pathname==='/api/workspace')return json(res,200,await vault.read(session.key));
   if(req.method==='PUT'&&pathname==='/api/workspace'){
    const input=await body(req);const key=Buffer.from(session.key);try{return json(res,200,await vault.write(key,input.state,input.revision));}finally{key.fill(0);}
   }
   if(req.method==='GET'&&pathname==='/api/backup'){
    const key=Buffer.from(session.key);try{const {state}=await vault.read(key);const owner=await readJSON(ownerPath);res.setHeader('Content-Disposition','attachment; filename="orbit-encrypted-backup.json"');return json(res,200,{format:'orbit-encrypted-backup',version:1,owner,workspace:seal(key,state,'backup')});}finally{key.fill(0);}
   }
   if(req.method==='POST'&&pathname==='/api/backup/restore'){
    const input=await body(req,MAX_BACKUP_BODY);if(input.backup?.format!=='orbit-encrypted-backup'||input.backup?.version!==1)throw failure('只能恢复 Orbit 加密备份');
    if(authenticating||now()<limit.blockedUntil)throw failure('尝试过多，请稍后重试',429);
    authenticating=true;let oldKey;
    try{oldKey=await unlockOwner(input.backup.owner,input.backup.owner?.username,input.password);const restored=normalizeState(unseal(oldKey,input.backup.workspace,'backup'));return json(res,200,await vault.write(session.key,restored,input.revision));}
    catch(e){if(e.status===409)throw e;limit.failures++;if(limit.failures>=rateLimit){limit.blockedUntil=now()+rateWindow;limit.failures=0;}throw failure('备份密码不正确或文件已损坏');}
    finally{oldKey?.fill(0);authenticating=false;}
   }
   if(req.method==='POST'&&pathname==='/api/auth/password'){
    const input=await body(req,8192);if(authenticating||now()<limit.blockedUntil)throw failure('尝试过多，请稍后重试',429);authenticating=true;let key;
    try{const owner=await readJSON(ownerPath);try{key=await unlockOwner(owner,owner.username,input.currentPassword);}catch{limit.failures++;if(limit.failures>=rateLimit){limit.blockedUntil=now()+rateWindow;limit.failures=0;}throw failure('当前密码不正确',401);}const next=await createOwner(owner.username,input.newPassword,key);await atomicWrite(ownerPath,next);const {raw:nextRaw,session:nextSession}=sessions.create(key,owner.username);nextSession.device=device;res.setHeader('Set-Cookie',cookie(nextRaw));return json(res,200,{csrf:nextSession.csrf,username:owner.username});}
    finally{key?.fill(0);authenticating=false;}
   }
   if(req.method==='GET'&&pathname==='/api/integrations'){
    const catalog=JSON.parse(await readFile(path.resolve(import.meta.dirname,'../config/integrations.json'),'utf8'));return json(res,200,catalog);
   }
   if(['GET','HEAD'].includes(req.method))return await serve(pathname,req,res);
   throw failure('接口不存在',404);
  }catch(e){if(res.headersSent){res.destroy();return;}const status=e.status||((e.code==='ENOENT')?404:500);json(res,status,{error:status>=500?'本地服务无法完成请求，请检查服务终端和数据文件权限。':e.message});}
 }
 async function serve(pathname,req,res){const name=ASSETS.get(pathname);if(!name)throw failure('文件不存在',404);const content=await readFile(path.join(assetsDir,name));res.writeHead(200,{'Content-Type':TYPES[path.extname(name)]||'application/octet-stream'});res.end(req.method==='HEAD'?undefined:content);}
 for(const listener of [server,lanServer].filter(Boolean)){
  listener.requestTimeout=15000;listener.headersTimeout=10000;listener.keepAliveTimeout=5000;listener.maxHeadersCount=40;
  listener.maxConnections=128;
 }
 server.lanServer=lanServer;
 const sweep=setInterval(()=>sessions.sweep(),60000);sweep.unref();server.on('close',()=>{clearInterval(sweep);sessions.clear();});
 return server;
}
