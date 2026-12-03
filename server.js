const http=require('node:http');
const path=require('node:path');
const fs=require('node:fs');
const {serveMobile}=require('./mobile/assets');
const {createApplication,send}=require('./application');

function createServer({file=process.env.DATA_FILE || path.join(__dirname,'entreagente-data.json'), DatabaseSync, deviceKey}={}) {
  const normalFile=path.resolve(file);
  const demoDir=path.join(path.dirname(normalFile),'entreagente-demonstracao');
  fs.mkdirSync(path.dirname(normalFile),{recursive:true});
  const normal=createApplication({file:normalFile,DatabaseSync});
  let demo;
  const serve=async(req,res)=>{
    try {
      if(deviceKey && !(req.headers.cookie||'').split(';').some(c=>c.trim()==='ea_device='+deviceKey))return send(res,403,{error:'Abra o aplicativo neste aparelho.'});
      const url=new URL(req.url,'http://localhost');
      if(serveMobile(req,res,url,send))return;
      if(url.pathname==='/ambientes' && req.method==='GET')return send(res,200,fs.readFileSync(path.join(__dirname,'ambientes.html')),'text/html; charset=utf-8');
      if(url.pathname==='/demo'){res.writeHead(302,{Location:'/demo/'});return res.end();}
      if(url.pathname.startsWith('/demo/')){
        if(!demo){
          fs.mkdirSync(demoDir,{recursive:true});
          demo=createApplication({file:path.join(demoDir,'estado.json'),demo:true,DatabaseSync});
        }
        url.pathname=url.pathname.slice('/demo'.length);
        return await demo.handle(req,res,url);
      }
      return await normal.handle(req,res,url);
    } catch(error) {
      if(!error.status) console.error('Falha na requisição',error.message);
      if(!res.headersSent)send(res,error.status || 500,{error:error.status?error.message:'Não foi possível abrir o aplicativo.'});
    }
  };
  const cert=process.env.TLS_CERT_FILE,key=process.env.TLS_KEY_FILE;
  if(!!cert!==!!key)throw Error('Defina TLS_CERT_FILE e TLS_KEY_FILE juntos.');
  const server=cert?require('node:https').createServer({cert:fs.readFileSync(cert),key:fs.readFileSync(key)},serve):http.createServer(serve);
  server.on('close',()=>{normal.close();demo?.close();});
  return server;
}
if(require.main===module){
  const server=createServer();
  server.listen(Number(process.env.PORT||3000),process.env.HOST||'0.0.0.0',()=>console.log('EntreAgente disponível na porta '+server.address().port));
}
module.exports={createServer};
