export async function workspaceSession(){
 let csrf='',revision='',snapshot='',pending=null,saving=false,failed=false,stopped=false;
 const updateStatus=(message,error=false)=>{const el=document.querySelector('.local-state');if(el){el.textContent=message;el.style.color=error?'#ae685d':'';}const note=document.querySelector('#note-saving');if(note)note.textContent=message;};
 const lock=()=>{if(stopped)return;stopped=true;snapshot='';pending=null;document.body.replaceChildren();location.replace('/login');};
 async function api(url,options={}){
  const response=await fetch(url,{...options,signal:AbortSignal.timeout(15000),credentials:'same-origin',cache:'no-store',headers:{...(options.body?{'Content-Type':'application/json','X-Orbit-Client':'1','X-CSRF-Token':csrf}:{}),...options.headers}});
  if(response.status===401){lock();throw new Error('会话已锁定，请重新登录');}
  const data=await response.json();if(!response.ok){const error=new Error(data.error||'本地请求失败');error.status=response.status;throw error;}return data;
 }
 const session=await api('/api/auth/session');csrf=session.csrf;
 const data=await api('/api/workspace');revision=data.revision;
 // Old prototype data is removed only after the server workspace has loaded successfully.
 try{localStorage.removeItem('orbit-workbench-v1');}catch{}
 async function flush(){
  clearTimeout(pending);pending=null;
  if(saving){await new Promise(resolve=>setTimeout(resolve,40));return flush();}
  if(!snapshot||stopped)return;
  const value=snapshot;snapshot='';saving=true;updateStatus('加密保存中');
  try{const result=await api('/api/workspace',{method:'PUT',body:JSON.stringify({state:JSON.parse(value),revision})});revision=result.revision;failed=false;updateStatus('已加密保存');}
  catch(e){if(!snapshot)snapshot=value;failed=true;updateStatus(e.status===409?'其他页面已更新，请刷新':'未保存，请重试',true);throw e;}
  finally{saving=false;}
  if(snapshot)return flush();
 }
 const schedule=state=>{if(stopped)return false;snapshot=JSON.stringify(state);updateStatus('待加密保存');clearTimeout(pending);pending=setTimeout(()=>flush().catch(()=>{}),350);return true;};
 async function downloadBackup(){await flush();const data=await api('/api/backup');const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`orbit-encrypted-${new Date().toISOString().slice(0,10)}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 async function restoreBackup(backup,password){await flush();const result=await api('/api/backup/restore',{method:'POST',body:JSON.stringify({backup,password,revision})});revision=result.revision;location.reload();}
 async function logout(){
  // Lock takes priority over pending edits; a save conflict must never cancel logout.
  document.body.replaceChildren();
  try{try{await flush();}catch{}await api('/api/auth/logout',{method:'POST',body:'{}'});}
  finally{lock();}
 }
 async function changePassword(currentPassword,newPassword){await flush();const result=await api('/api/auth/password',{method:'POST',body:JSON.stringify({currentPassword,newPassword})});csrf=result.csrf;}
 let lastActivity=Date.now();const started=Date.now();
 for(const name of ['pointerdown','keydown','input'])document.addEventListener(name,()=>lastActivity=Date.now(),{passive:true});
 const timer=setInterval(()=>{if(Date.now()-lastActivity>15*60000||Date.now()-started>8*3600000){clearInterval(timer);fetch('/api/auth/logout',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Orbit-Client':'1','X-CSRF-Token':csrf},body:'{}'}).catch(()=>{});lock();}},10000);
 window.addEventListener('beforeunload',e=>{if((snapshot||saving||failed)&&!stopped){e.preventDefault();e.returnValue='';}});
 window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
 return {state:data.state,username:session.username,remote:session.remote===true,lanEnabled:session.lanEnabled===true,schedule,flush,logout,downloadBackup,restoreBackup,changePassword,api};
}
