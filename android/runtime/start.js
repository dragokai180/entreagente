const fs=require('node:fs');
const path=require('node:path');
const [directory,readyFile,deviceKey]=process.argv.slice(2);
async function start(){
  const {createServer}=require('./server');
  const {databaseClass}=require('./sqlite-mobile');
  const initialize=require('./sql-asm');
  const server=createServer({file:path.join(directory,'estado.json'),DatabaseSync:databaseClass(await initialize()),deviceKey});
  server.listen(0,'127.0.0.1',()=>{
    fs.writeFileSync(readyFile+'.tmp',String(server.address().port));fs.renameSync(readyFile+'.tmp',readyFile);
  });
}
start().catch(error=>{fs.writeFileSync(readyFile+'.error',error.stack || error.message);process.exitCode=1;});
