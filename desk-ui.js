(() => {
  const {button,card,empty,esc} = Condo;
  const entry=$('#desk-access');
  let owner=null,latest=0,lastCheck=0;
  window.refreshDeskAccess=async who=>{
    if(owner!==who){owner=who;latest++;lastCheck=0;entry.classList.add('hidden');}
    if(!who || Date.now()-lastCheck<2500)return;
    lastCheck=Date.now();const seq=++latest;
    try {
      const {communities}=await socialRequest('/api/portaria');
      if(seq!==latest || account?.id!==who)return;
      entry.classList.toggle('hidden',!communities.length);
      if(screen==='desk'&&!communities.length){Condo.close();openDirectory();}
    }catch{if(seq===latest)entry.classList.add('hidden');}
  };
  entry.onclick=()=>Condo.openPage('desk');
  Condo.register('desk',{
    global:true,title:'Portaria',read:()=>socialRequest('/api/portaria'),
    render(c,el){
      const groups=c.data.communities;
      if(c.checking&&!groups.some(g=>g.id===c.checking)){Condo.close();c.checking=null;}
      el.innerHTML='<div class="condo-grid">'+(groups.map(g=>card(g.name,'',button('lookup','Conferir convite',g.id,true))).join('')||empty('Você não tem acesso à portaria de um condomínio.'))+'</div>';
    },
    act(c,op,id){
      if(op!=='lookup'||!c.data.communities.some(g=>g.id===id))return;
      c.checking=id;
      Condo.checkPoolPass({...c,current:()=>c.current()&&c.data.communities.some(g=>g.id===id),
        api:(route,method,body)=>socialRequest('/api/condominiums/'+encodeURIComponent(id)+'/'+route,method,body)});
    }
  });
  window.refreshDeskAccess(account?.id);
})();
