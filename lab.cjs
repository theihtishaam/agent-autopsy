'use strict';
// Private browser workstation. Only the listed assets are exposed on loopback.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const port=41793;
const files={'/':'lab.html','/inference.js':'inference.js','/engine.js':'engine.js','/tracing.js':'tracing.js','/lab.js':'lab.js','/style.css':'style.css'};
const server=http.createServer((req,res)=>{
 if(req.headers.host!=='127.0.0.1:'+port||req.method!=='GET'||!Object.hasOwn(files,req.url)){
  res.writeHead(404);res.end();return;
 }
 const file=files[req.url];
 res.writeHead(200,{'Cache-Control':'no-store','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer',
 'Content-Type':({'js':'text/javascript','css':'text/css','html':'text/html'})[file.split('.')[1]]+'; charset=utf-8'});
 res.end(fs.readFileSync(path.join(__dirname,file)));
});
if(require.main===module)server.listen(port,'127.0.0.1',()=>console.log('Private tracing lab at http://127.0.0.1:'+port+'/'));
module.exports=server;
