(() => {
  const {button,input,select,card,empty,when,iso,form,esc} = Condo;
  const status={scheduled:'Agendado',valid:'Válido para entrada',revoked:'Revogado',expired:'Expirado',used:'Entrada registrada'};
  function lookup(c) {
    form(c,'Conferir convite',input('code','Código de entrada','text','required maxlength="32" autocomplete="off"'),'Consultar',async v=>{
      const pass=await c.api('pool-lookup','POST',v);
      if(!c.current())return;
      const body='<p><strong>'+esc(pass.visitor)+'</strong> · '+esc(pass.unit)+'</p><p>'+esc(pass.name)+' · '+when(pass.starts)+' até '+when(pass.ends)+'</p><p>'+esc(status[pass.status])+'</p>';
      form(c,'Conferência de entrada',body,pass.status==='valid'?'Confirmar entrada':'Concluir',async()=>{
        if(pass.status==='valid'){await c.api('pool-admit','POST',v);if(c.current())toast('Entrada registrada.');}
      });
    });
  }
  Condo.checkPoolPass=lookup;
  Condo.register('pool',{
    title:'Visitantes da piscina',read:async c=>{const d=await c.api('pool');return {...d,porters:d.admin?await c.api('porters'):[]};},
    render(c,el){
      const d=c.data;
      el.innerHTML='<div class="condo-tools">'+button('agenda','Voltar à agenda')+'<div class="condo-actions">'+
        (d.admin?button('slot','Abrir período da piscina','',true)+button('lookup','Conferir convite')+button('grant','Autorizar portaria'):'')+'</div></div>'+
        (d.porters.length?card('Portaria autorizada',d.porters.map(p=>'<p>'+esc(p.name)+' '+button('remove','Revogar acesso',p.id)+'</p>').join('')):'')+'<h2>Períodos disponíveis</h2><div class="condo-grid">'+(d.slots.map(s=>card(s.name,'<p>'+when(s.starts)+' até '+when(s.ends)+'</p><small>'+
          (s.capacity-s.taken)+' vaga(s) · Até '+s.quota+' convite(s) por unidade</small>',d.canIssue&&(d.own||d.units.length)&&s.taken<s.capacity?button('issue','Emitir convite',s.id,true):'')).join('')||empty('A administração ainda não abriu um período.'))+'</div>'+
        ((!d.own&&!d.admin)?empty('Para emitir um convite, peça à administração que vincule sua unidade na Agenda.'):'')+
        '<h2>'+(d.admin?'Convites do condomínio':'Convites da unidade')+'</h2><div class="condo-grid">'+(d.passes.map(p=>card(p.visitor,'<p>'+esc(p.unit)+' · '+esc(p.name)+'</p><small>'+when(p.starts)+' até '+when(p.ends)+'</small><p>'+esc(status[p.status])+'</p>'+
          (['scheduled','valid'].includes(p.status)?'<p>Código de entrada <strong class="pass-code">'+esc(p.code)+'</strong></p>':''),
          ['scheduled','valid'].includes(p.status)?button('copy','Copiar código',p.id)+button('revoke','Revogar convite',p.id):'')).join('')||empty('Nenhum convite emitido.'))+'</div>';
    },
    async act(c,op,id){
      const d=c.data;
      if(op==='grant')return form(c,'Autorizar portaria',input('identifier','E-mail ou ID da conta')+'<p>A pessoa poderá consultar convites por código e registrar a entrada neste condomínio.</p>','Autorizar',v=>c.api('porters','POST',{...v,action:'grant'}));
      if(op==='remove')return form(c,'Revogar acesso da portaria','<p>'+esc(d.porters.find(p=>p.id===id).name)+'</p>','Revogar acesso',()=>c.api('porters','POST',{identifier:id,action:'revoke'}));
      if(op==='agenda')return Condo.openPage('agenda');
      if(op==='lookup')return lookup(c);
      if(op==='slot')return form(c,'Abrir período da piscina',input('name','Nome do período')+input('starts','Início','datetime-local')+input('ends','Término','datetime-local')+
        input('capacity','Lotação de visitantes','number','required min="1" max="10000"')+input('quota','Limite por unidade','number','required min="1" max="10000"'),'Abrir período',
        (v,requestId)=>c.api('pool-slots','POST',{...v,starts:iso(v.starts),ends:iso(v.ends),capacity:Number(v.capacity),quota:Number(v.quota),requestId}));
      if(op==='issue')return form(c,'Emitir convite',input('visitor','Nome do visitante','text','required maxlength="100"')+
        (d.admin?select('unit','Unidade',d.units.map(u=>[u,u])):''),'Emitir convite',
        (v,requestId)=>c.api('pool-passes','POST',{...v,slot:id,requestId}));
      if(op==='revoke')return form(c,'Revogar convite','<p>'+esc(d.passes.find(p=>p.id===id).visitor)+'</p>','Revogar convite',()=>c.api('pool-revoke','POST',{id}));
      if(op==='copy'){
        const code=d.passes.find(p=>p.id===id).code;
        try{await navigator.clipboard.writeText(code);toast('Código copiado.');}catch{form(c,'Copiar código',input('code','Selecione e copie o código','text','readonly value="'+esc(code)+'"'),'Concluir',async()=>{});$('#cf-code').select();}
      }
    }
  });
})();
