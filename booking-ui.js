(() => {
  const {button,input,select,card,empty,when,iso,form,esc} = Condo;
  const labels={waiting:'Na fila de espera',expired:'Espera encerrada',approved:'Confirmada',pending:'Aguardando aprovação',blocked:'Bloqueio de manutenção',cancelled:'Cancelada',denied:'Recusada'};
  function localInput(v){const d=new Date(v);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);}
  function bookingForm(c,id,block) {
    const d=c.data, space=d.spaces.find(s=>s.id===id);
    const units=!block && d.admin ? select('unit','Unidade',d.units.map(u=>[u,u])) : '';
    const wait=block?'':'<label class="check-row"><input name="wait" type="checkbox"> Entrar na fila de espera se o horário estiver ocupado</label>';
    const linked=!block&&d.meetings.length?select('meeting','Vincular a encontro',[['','Reserva avulsa'],...d.meetings.filter(m=>!m.reservation).map(m=>[m.id,m.title])]).replace('required',''):'';
    form(c,(block?'Bloquear ':'Reservar ')+space.name,units+linked+input('starts','Início','datetime-local')+input('ends','Término','datetime-local')+wait,
      block?'Bloquear período':'Solicitar reserva',async(v,requestId)=>{
        const m=d.meetings.find(m=>m.id===v.meeting);
        const result=await c.api('bookings','POST',{space:id,wait:v.wait==='on',unit:v.unit,meeting:v.meeting,starts:m?m.starts:iso(v.starts),ends:m?m.ends:iso(v.ends),block,requestId});
        if(c.current())toast(labels[result.status] || 'Reserva registrada.');
      });
    const picker=$('#cf-meeting');
    if(picker)picker.onchange=()=>{
      const m=d.meetings.find(x=>x.id===picker.value);
      for(const k of ['starts','ends']){const el=$('#cf-'+k);el.readOnly=!!m;if(m)el.value=localInput(m[k]);}
    };
  }
  function bookingCard(d,b) {
    const space=d.spaces.find(s=>s.id===b.space);
    let actions='';
    if(b.managed && ['pending','approved','blocked','waiting'].includes(b.status))actions+=button('cancel',b.status==='blocked'?'Liberar período':'Cancelar',b.id);
    if(d.admin&&b.status==='pending')actions+=button('approve','Aprovar',b.id,true)+button('deny','Recusar',b.id);
    const body='<p>'+when(b.starts)+' até '+when(b.ends)+'</p><small>'+esc(labels[b.status])+(b.position?' · Posição '+b.position:'')+(b.promoted?' · Vaga liberada pela fila':'')+(b.unit?' · '+esc(b.unit):'')+'</small>';
    return card(space.name,body,actions);
  }
  Condo.register('agenda',{
    title:'Agenda',read:c=>c.api('agenda'),
    render(c,el){
      const d=c.data;
      const manage=button('pool','Visitantes da piscina')+(d.admin?button('space','Cadastrar espaço','',true)+button('unit','Vincular unidade'):'');
      const dates=[...d.events.map(e=>({...e,type:e.official?'Evento oficial':'Evento da comunidade'})),...d.meetings.map(m=>({...m,type:'Encontro · '+m.activity}))].sort((a,b)=>a.starts.localeCompare(b.starts));
      el.innerHTML='<div class="condo-tools">'+(d.own?'<p>Sua unidade · <strong>'+esc(d.own)+'</strong></p>':'')+'<div class="condo-actions">'+manage+'</div></div>'+
        '<h2>Espaços para reservar</h2>'+(!d.own&&!d.admin&&d.canBook?empty('Peça à administração para vincular sua unidade antes da primeira reserva.'):'')+
        '<div class="condo-grid">'+(d.spaces.map(s=>card(s.name,'<small>'+(s.approval?'Aprovação do síndico':'Confirmação automática')+'</small>',
          (d.canBook&&(d.admin?d.units.length:d.own)?button('book','Reservar',s.id,true):'')+(d.admin?button('block','Bloquear período',s.id):''))).join('')||empty('Nenhum espaço cadastrado.'))+'</div>'+
        '<h2>Calendário de reservas</h2><div class="condo-grid">'+(d.bookings.map(b=>bookingCard(d,b)).join('')||empty('Nenhuma reserva ou bloqueio previsto.'))+'</div>'+
        '<h2>Eventos e encontros</h2><div class="condo-grid">'+(dates.map(e=>card(e.title,'<small>'+esc(e.type)+'</small><p>'+when(e.starts)+' · '+esc(e.place)+'</p>'+
          (e.activity?'<p>'+(e.reservation?'Reserva · '+esc(e.reservation.name)+' · '+esc(labels[e.reservation.status]):'Encontro sem reserva de espaço')+'</p>':''))).join('')||empty('Nenhum evento ou encontro previsto.'))+'</div>';
    },
    async act(c,op,id){
      const d=c.data;
      if(op==='pool')return Condo.openPage('pool');
      if(op==='book'||op==='block')return bookingForm(c,id,op==='block');
      if(op==='space')return form(c,'Cadastrar espaço',input('name','Nome do espaço','text','required maxlength="80"')+
        select('approval','Regra de reserva',[['auto','Confirmação automática'],['manual','Aprovação do síndico']]),'Cadastrar espaço',
        (v,requestId)=>c.api('spaces','POST',{name:v.name,approval:v.approval==='manual',requestId}));
      if(op==='unit')return form(c,'Vincular unidade',select('uid','Morador',d.people.map(u=>[u.id,u.name+(u.unit?' · '+u.unit:'')]))+
        input('unit','Bloco e apartamento','text','required maxlength="40" placeholder="Bloco A, 302"'),'Vincular',(v)=>c.api('units','POST',v));
      if(['approve','deny','cancel'].includes(op))return form(c,({approve:'Aprovar reserva',deny:'Recusar reserva',cancel:'Cancelar reserva ou bloqueio'})[op],
        '<p>'+esc(d.spaces.find(s=>s.id===d.bookings.find(b=>b.id===id).space).name)+' · '+when(d.bookings.find(b=>b.id===id).starts)+'</p>',
        'Confirmar',()=>c.api('booking-action','POST',{id,action:op}));
    }
  });
})();
