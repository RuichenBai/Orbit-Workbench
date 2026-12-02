export const uid=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2);
export const escapeHTML=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function safeURL(value){try{const u=new URL(String(value).trim());if(!['http:','https:'].includes(u.protocol)||u.username||u.password)return '';return u.href;}catch{return '';}}
export function loopbackTarget(value) {
 const address=safeURL(value);
 if(!address)return null;
 const {hostname,port,protocol}=new URL(address);
 if(!['127.0.0.1','localhost','[::1]'].includes(hostname))return null;
 return {hosts:hostname==='localhost'?['127.0.0.1','::1']:[hostname==='[::1]'?'::1':hostname],port:Number(port)||(protocol==='https:'?443:80)};
}
export const defaultApps=()=>[
 {id:'notion',name:'Notion',description:'让知识与灵感井井有条',url:'https://www.notion.so/',icon:'notion',favorite:true,mode:'tab'},
 {id:'feishu',name:'飞书',description:'团队协作，高效发生',url:'https://www.feishu.cn/',icon:'feishu',favorite:true,mode:'tab'},
 {id:'figma',name:'Figma',description:'让每一个好想法成形',url:'https://www.figma.com/',icon:'figma',favorite:true,mode:'tab'},
 {id:'github',name:'GitHub',description:'代码与项目的共同空间',url:'https://github.com/',icon:'github',favorite:true,mode:'tab'},
 {id:'n8n',name:'n8n',description:'连接工具，自动推进工作',url:'https://n8n.io/',icon:'n8n',favorite:true,mode:'tab'},
 {id:'dify',name:'Dify',description:'构建你的 AI 工作流',url:'https://dify.ai/',icon:'dify',favorite:true,mode:'tab'}
];
export const defaultWorkflows=()=>[
 {id:'morning',name:'开启我的工作日',description:'把每天的常用工具，放在一个入口',icon:'sun',color:'',provider:'日常效率',type:'url',url:'',body:'{}',template:true,enabled:true},
 {id:'ideas',name:'灵感收集站',description:'连接笔记工具，让灵感有处安放',icon:'sparkles',color:'peach',provider:'知识管理',type:'url',url:'',body:'{}',template:true,enabled:true},
 {id:'weekly',name:'每周工作回顾',description:'接入自动化服务，整理这一周的收获',icon:'chart',color:'blue',provider:'自动化',type:'webhook',url:'',body:'{}',template:true,enabled:true}
];
export function initialState(){return {version:1,name:'我的工作空间',theme:'sage',apps:defaultApps(),workflows:defaultWorkflows(),tasks:[],note:'给工作一点秩序，\n给灵感一点空间。\n\n从连接第一个工具开始 ☘',runs:[]};}
const string=(v,max=1000)=>typeof v==='string'?v.slice(0,max):'';
export function normalizeState(data){
 if(!data||typeof data!=='object'||Array.isArray(data)||data.version!==1||!Array.isArray(data.apps)||!Array.isArray(data.workflows))throw new Error('这不是有效的 Orbit 备份文件');
 const appIds=new Set(),flowIds=new Set();
 const apps=data.apps.slice(0,100).map(a=>{if(!a||!string(a.name,60).trim()||!safeURL(a.url))throw new Error('应用名称或网址无效');const id=string(a.id,80)||uid();if(appIds.has(id))throw new Error('应用标识重复');appIds.add(id);return {id,name:string(a.name,60),description:string(a.description,150),url:safeURL(a.url),icon:['notion','feishu','figma','github','n8n','dify','orbit'].includes(a.icon)?a.icon:'orbit',favorite:a.favorite===true,mode:a.mode==='embed'?'embed':'tab'};});
 const workflows=data.workflows.slice(0,100).map(w=>{if(!w||!string(w.name,80).trim()||(w.url&&!safeURL(w.url)))throw new Error('工作流名称或地址无效');const id=string(w.id,80)||uid();if(flowIds.has(id))throw new Error('工作流标识重复');flowIds.add(id);const type=w.type==='webhook'?'webhook':'url';const body=string(w.body,100000)||'{}';if(type==='webhook'){try{JSON.parse(body);}catch{throw new Error('Webhook 请求内容必须是 JSON');}}return {id,name:string(w.name,80),description:string(w.description,200),icon:['sun','sparkles','chart','workflow'].includes(w.icon)?w.icon:'workflow',color:['peach','blue'].includes(w.color)?w.color:'',provider:string(w.provider,40)||'自定义',type,url:w.url?safeURL(w.url):'',body,template:w.template===true&&!w.url,enabled:w.enabled!==false};});
 const taskIds=new Set();const tasks=(Array.isArray(data.tasks)?data.tasks:[]).filter(t=>t&&typeof t.text==='string'&&t.text.trim()).slice(0,500).map(t=>{let id=string(t.id,80)||uid();if(taskIds.has(id))id=uid();taskIds.add(id);return {id,text:string(t.text,500),done:t.done===true};});
 const runs=(Array.isArray(data.runs)?data.runs:[]).filter(r=>r&&['success','error','opened'].includes(r.status)&&Number.isFinite(r.time)).slice(0,100).map(r=>({id:string(r.id,80)||uid(),name:string(r.name,80),status:r.status,time:r.time,detail:string(r.detail,10000)}));
 return {version:1,name:string(data.name,40)||'我的工作空间',theme:data.theme==='dark'?'dark':'sage',apps,workflows,tasks,note:string(data.note,100000),runs};
}
