const form=document.querySelector('#login-form'),error=document.querySelector('#login-error'),button=document.querySelector('#login-submit');
try{const response=await fetch('/api/status',{cache:'no-store',credentials:'same-origin'});if(!response.ok)throw Error();const status=await response.json();if(!status.initialized){form.hidden=true;document.querySelector('#setup-guide').hidden=false;}else{button.disabled=false;}}catch{error.textContent='本地服务不可用，请检查服务终端。';button.disabled=true;}
form.addEventListener('submit',async event=>{
 event.preventDefault();error.textContent='';button.disabled=true;button.textContent='正在验证并解锁…';
 const data=new FormData(form);const password=data.get('password');
 try{const response=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json','X-Orbit-Client':'1'},body:JSON.stringify({username:data.get('username'),password}),credentials:'same-origin',cache:'no-store'});const result=await response.json();if(!response.ok)throw new Error(result.error||'登录失败');form.reset();location.replace('/');}
 catch(e){error.textContent=e.message;form.elements.password.value='';}
 finally{button.disabled=false;button.textContent='解锁工作空间';}
});
