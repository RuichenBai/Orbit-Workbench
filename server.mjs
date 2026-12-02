import path from 'node:path';
import {deploymentTLS} from './lib/tls.mjs';
import {createWorkbenchServer} from './lib/server.mjs';
import {lanName,readLan} from './lib/lan.mjs';
process.umask(0o077);
const dataDir=path.resolve(process.env.ORBIT_DATA_DIR||path.join(import.meta.dirname,'.runtime'));
const port=Number(process.env.ORBIT_PORT||4173);
if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('端口必须为 1024–65535');
const tls=await deploymentTLS(dataDir);
const lan=await readLan(process.env.ORBIT_LAN_DIR);
const server=await createWorkbenchServer({dataDir,tls,port,lan});
const listeners=[server,server.lanServer].filter(Boolean);
function shutdown(code){
 for(const listener of listeners)listener.close();
 process.exitCode=code;
 setTimeout(()=>{for(const listener of listeners)listener.closeAllConnections();process.exit(code);},5000).unref();
}
for(const listener of listeners)listener.on('error',e=>{console.error('工作台监听失败：'+e.message);shutdown(1);});
server.listen(port,'127.0.0.1',()=>{
 console.log(`Orbit 本地工作台：https://orbit.localhost:${port}`);
 if(!lan)console.log('仅监听 127.0.0.1。');
 console.log('TLS 证书 SHA-256：'+tls.fingerprint);
 console.log('请核验证书并按系统流程建立信任，不要绕过浏览器证书警告。');
});
if(lan)server.lanServer.listen(port,lan.ip,()=>console.log(`局域网设备证书入口：https://${lanName}:${port}（${lan.ip}）`));
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>shutdown(0));
