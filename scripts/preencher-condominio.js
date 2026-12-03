#!/usr/bin/env node
'use strict';
const {parseArgs}=require('node:util');
const readline=require('node:readline/promises');

async function ask(prompt) {
  const io=readline.createInterface({input:process.stdin,output:process.stdout});
  try{return (await io.question(prompt)).trim();}finally{io.close();}
}
async function password() {
  if(process.env.ENTREAGENTE_SENHA)return process.env.ENTREAGENTE_SENHA;
  if(!process.stdin.isTTY)throw Error('Use um terminal interativo ou defina ENTREAGENTE_SENHA.');
  process.stdout.write('Senha (digitação oculta): ');
  const input=process.stdin,wasRaw=input.isRaw;
  input.setRawMode(true);input.resume();
  try {
    return await new Promise((resolve,reject)=>{
      let result='';
      const finish=(fn,v)=>{input.off('data',onData);fn(v);};
      function onData(chunk){
        for(const ch of chunk.toString()){
          if(ch==='\u0003')return finish(reject,Error('Cancelado.'));
          if(ch==='\r'||ch==='\n')return finish(resolve,result);
          if(ch==='\u007f'||ch==='\b')result=Array.from(result).slice(0,-1).join('');
          else if(ch>=' ')result+=ch;
        }
      }
      input.on('data',onData);
    });
  }finally{input.setRawMode(!!wasRaw);input.pause();process.stdout.write('\n');}
}
async function main(){
  const {values:v}=parseArgs({options:{servidor:{type:'string',default:'http://localhost:3000'},email:{type:'string'},
    condominio:{type:'string'},id:{type:'string'},listar:{type:'boolean'},ajuda:{type:'boolean',short:'h'}}});
  if(v.ajuda){console.log('npm run preencher -- --condominio "Jardim das Flores"\nTambém aceita --id UUID, --listar, --email EMAIL e --servidor URL.');return;}
  if(v.id&&v.condominio)throw Error('Escolha o ID ou o nome do condomínio.');
  const server=new URL(v.servidor);
  if(!['http:','https:'].includes(server.protocol)||server.username||server.password||server.search||server.hash)throw Error('Endereço de servidor inválido.');
  const root=server.href.replace(/\/$/,'');
  let cookie;
  async function api(route,body){
    const response=await fetch(root+route,{method:body?'POST':'GET',redirect:'error',
      headers:{'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},...(body?{body:JSON.stringify(body)}:{})});
    const session=response.headers.get('set-cookie');if(session)cookie=session.split(';')[0];
    const result=await response.json();
    if(!response.ok)throw Error(result.error||'Falha na operação.');return result;
  }
  try{
    const identifier=v.email||await ask('E-mail ou ID de acesso do moderador: ');
    const me=await api('/api/login',{identifier,password:await password()});
    const state=await api('/api/state');
    const groups=state.communities.filter(g=>g.creatorId===me.id || g.moderators?.includes(me.id));
    if(v.listar||(!v.id&&!v.condominio))for(const g of groups)console.log(g.name+'  '+g.id);
    if(v.listar)return;
    if(!groups.length)throw Error('Esta conta ainda não administra um condomínio. Crie um pelo aplicativo.');
    const target=v.id||v.condominio||await ask('Nome ou ID do condomínio que deseja preencher: ');
    const matches=groups.filter(g=>v.id?g.id===target:(g.id===target || g.name.toLocaleLowerCase('pt-BR')===target.trim().toLocaleLowerCase('pt-BR')));
    if(!matches.length)throw Error('Condomínio não encontrado entre os administrados por esta conta. Use --listar.');
    if(matches.length!==1)throw Error('Há mais de um condomínio com esse nome. Use --listar e depois --id.');
    const result=await api('/api/communities/'+encodeURIComponent(matches[0].id)+'/examples',{});
    console.log(result.community+' ('+result.id+') — '+(result.created?'dados fictícios adicionados.':'já havia sido preenchido. Nenhum exemplo foi duplicado.'));
  }finally{if(cookie)await api('/api/logout',{}).catch(()=>{});}
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
