const fs=require('node:fs');
const path=require('node:path');
const files=new Map([
  ['/manifest.webmanifest',['manifest.webmanifest','application/manifest+json']],
  ['/sw.js',['service-worker.js','text/javascript; charset=utf-8']],
  ['/mobile/install.js',['install.js','text/javascript; charset=utf-8']],
  ['/mobile/offline.html',['offline.html','text/html; charset=utf-8']],
  ...[180,192,512].map(s=>['/mobile/icon-'+s+'.png',['icon-'+s+'.png','image/png']])
]);
function serveMobile(req,res,url,send){
  const file=files.get(url.pathname);
  if(!file||req.method!=='GET')return false;
  send(res,200,fs.readFileSync(path.join(__dirname,file[0])),file[1]);return true;
}
module.exports={serveMobile};
