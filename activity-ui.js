(() => {
  const {button,input,select,area,card,empty,when,iso,form,esc} = Condo;
  Condo.register('activities',{
    title:'Atividades',
    read:c=>c.sub?c.api('activity?id='+encodeURIComponent(c.sub)):c.api('activities'),
    render(c,el) {
      const d=c.data;
      if (c.sub) {
        el.innerHTML='<div class="condo-actions">'+button('back','Voltar aos grupos')+'</div>'+
          card(d.name,'<p>'+d.members.length+' participante(s) · '+d.members.map(esc).join(', ')+'</p>',
            button('meeting','Marcar encontro','',true)+button('leave','Sair do grupo',c.sub))+
          '<h2>Próximos encontros</h2>'+ (d.meetings.map(m=>card(m.title,'<p>'+when(m.starts)+' até '+when(m.ends)+' · '+esc(m.place)+'</p>')).join('')||empty('Nenhum encontro marcado.'));
        return;
      }
      const filter=c.filter;
      const visible=d.groups.filter(g=>!filter||g.category===filter);
      el.innerHTML='<div class="condo-tools">'+select('category-filter','Categoria',[['','Todas as categorias'],...d.categories.map(x=>[x,x])])+
        (d.canCreate?button('create','Criar grupo','',true):'')+'</div><div class="condo-grid">'+
        (visible.map(g=>card(g.name,'<small>'+esc(g.category)+' · '+g.total+' participante(s)</small><p>'+esc(g.description)+'</p>',
         g.joined?button('open','Abrir grupo',g.id):button('join','Entrar no grupo',g.id,true))).join('')||empty('Nenhum grupo nesta categoria.'))+'</div>';
      const picker=el.querySelector('select');picker.value=filter;picker.onchange=()=>{c.filter=picker.value;c.page.render(c,el);};
    },
    async act(c,op,id) {
      if(op==='back'||op==='open')return c.open(id);
      if(op==='join'||op==='leave'){
        await c.api('membership','POST',{id,join:op==='join'}); return c.open(op==='join'?id:'');
      }
      if(op==='create')form(c,'Criar grupo',input('name','Nome','text','required maxlength="80"')+
        select('category','Categoria',c.data.categories.map(x=>[x,x]))+area('description','Descrição'),'Criar grupo',
        async(v,requestId)=>{await c.api('activities','POST',{...v,requestId});});
      if(op==='meeting')form(c,'Marcar encontro',input('title','Nome do encontro')+input('starts','Início','datetime-local')+
        input('ends','Término','datetime-local')+input('place','Local'),'Marcar encontro',
        async(v,requestId)=>{await c.api('meetings','POST',{...v,id:c.sub,starts:iso(v.starts),ends:iso(v.ends),requestId});});
    }
  });
})();
