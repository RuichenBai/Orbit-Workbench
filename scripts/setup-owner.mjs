import path from 'node:path';
import {readJSON} from '../lib/files.mjs';
import {initializeOwner} from '../lib/vault.mjs';
import {deploymentTLS} from '../lib/tls.mjs';
import readline from 'node:readline';
import {mkdir} from 'node:fs/promises';
process.umask(0o077);
const dataDir=path.resolve(process.env.ORBIT_DATA_DIR||path.join(import.meta.dirname,'../.runtime'));
if(!process.stdin.isTTY||!process.stdout.isTTY)throw new Error('账号初始化只能在本机交互式终端运行，禁止通过命令参数或管道传入密码。');
try{await readJSON(path.join(dataDir,'owner.json'));console.error('账号已经存在。请通过登录后的设置修改密码；不会覆盖账号或加密数据。');process.exit(1);}catch(e){if(e.code!=='ENOENT')throw e;}
function prompt(label,{secret=false}={}){
 return new Promise((resolve,reject)=>{let value='';readline.emitKeypressEvents(process.stdin);process.stdin.setRawMode(true);process.stdin.resume();
  const cleanup=()=>{process.stdin.off('keypress',onKey);process.stdin.setRawMode(false);process.stdin.pause();process.stdout.write('\n');};
  function onKey(text,key){if(key?.ctrl&&key.name==='c'){cleanup();reject(new Error('已取消初始化'));return;}if(key?.name==='return'||key?.name==='enter'){cleanup();resolve(value);return;}if(key?.name==='backspace'){if(value){value=[...value].slice(0,-1).join('');if(!secret)process.stdout.write('\b \b');}return;}if(key?.ctrl||key?.meta||!text||/[\x00-\x1f\x7f]/.test(text))return;value+=text;if(!secret)process.stdout.write(text);}
  process.stdin.on('keypress',onKey);
  process.stdout.write(label);
 });
}
try{
 console.log('Orbit 本地账号初始化。没有默认账号或密码，密码不会显示、记录或上传。');
 const username=(await prompt('用户名：')).trim();
 const password=await prompt('密码（至少 14 个字符）：',{secret:true});
 const confirmation=await prompt('再次输入密码：',{secret:true});
 if(password!==confirmation)throw new Error('两次密码不一致');
 const tls=await deploymentTLS(dataDir);
 // This scaffolding grants no process privileges and may be created separately by an administrator.
 if(!process.env.ORBIT_DATA_DIR)for(const relative of ['agents/codex','agents/chatgpt','agents/deepseek','agents/claude-code','apps/comfyui','projects','shared'])await mkdir(path.join(import.meta.dirname,'../workspace',relative),{recursive:true,mode:0o700});
 await initializeOwner(dataDir,username,password);
 console.log('账号已创建。请保存好密码，遗忘后无法解密原有数据。');
 console.log('证书 SHA-256：'+tls.fingerprint);
 console.log('证书文件：'+path.join(process.env.ORBIT_TLS_DIR||path.join(dataDir,'tls'),'server-cert.pem'));
 if(!process.env.ORBIT_TLS_DIR)console.log('请核验并通过系统/浏览器的证书管理建立信任；随后运行 node server.mjs。');
}catch(e){console.error(e.message);process.exitCode=1;}
