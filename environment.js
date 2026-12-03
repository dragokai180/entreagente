const environmentPrefix=location.pathname.startsWith('/demo/')?'/demo':'';
const environmentFetch=(path,options)=>fetch(environmentPrefix+path,options);
if(environmentPrefix)document.documentElement.classList.add('demo-mode');
addEventListener('DOMContentLoaded',()=>{
  if(!environmentPrefix)return;
  const roles=[['sindica','Helena Duarte','Síndica'],['moradora','Ana Lima','Moradora'],['prestador','Rui Costa','Prestador de serviços'],['portaria','Lia Alves','Portaria']];
  const block=document.createElement('section');block.id='demo-profiles';
  block.innerHTML='<p class="eyebrow">Residencial Ipê Amarelo</p><h1>Explorar demonstração</h1><p>Escolha um perfil para abrir o condomínio com dados fictícios.</p><div class="demo-roles">'+roles.map(([id,name,label])=>'<button type="button" data-demo-role="'+id+'"><strong>'+label+'</strong><span>'+name+'</span></button>').join('')+'</div><p id="demo-error" role="alert"></p>';
  document.querySelector('#auth-screen .panel').prepend(block);
  document.querySelector('#environment-name').textContent='Demonstração · dados fictícios';
  const change=document.querySelector('#demo-change');change.hidden=false;
  change.addEventListener('click',async()=>{
    try{if(account){await authRequest('/api/logout','POST',{});endSession();}block.scrollIntoView();}
    catch(e){toast(e.message);}
  });
  block.addEventListener('click',async e=>{
    const btn=e.target.closest('[data-demo-role]');if(!btn || block.ariaBusy==='true')return;
    block.ariaBusy='true';document.querySelector('#demo-error').textContent='';
    try{
      await authRequest('/api/demo-session','POST',{profile:btn.dataset.demoRole});
      if(!await initServer())throw Error('Não foi possível carregar a demonstração.');
      if(btn.dataset.demoRole==='portaria')window.Condo?.openPage('desk');
    }catch(ex){document.querySelector('#demo-error').textContent=ex.message;}
    finally{block.ariaBusy='false';}
  });
});
