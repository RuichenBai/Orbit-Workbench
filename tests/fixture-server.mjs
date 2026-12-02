import http from 'node:http';
http.createServer(async(req,res)=>{
 res.setHeader('Access-Control-Allow-Origin','http://127.0.0.1:4173');
 res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');
 res.setHeader('Access-Control-Allow-Headers','Content-Type');
 if(req.method==='OPTIONS'){res.writeHead(204);return res.end();}
 let body='';for await(const chunk of req)body+=chunk;
 res.setHeader('Content-Type','application/json');
 if(req.url==='/fail'){res.writeHead(422);return res.end(JSON.stringify({error:'测试失败响应'}));}
 try{res.end(JSON.stringify({ok:true,method:req.method,received:JSON.parse(body)}));}catch{res.writeHead(400);res.end(JSON.stringify({error:'invalid JSON'}));}
}).listen(4174,'127.0.0.1',()=>console.log('Test fixture: http://127.0.0.1:4174'));
