(() => {
  const {button,card,empty,esc,when} = Condo;
  function thread(c) { const index=c.sub.indexOf(':'); return {type:c.sub.slice(0,index),id:c.sub.slice(index+1)}; }
  const path=c=>'messages?'+new URLSearchParams(thread(c));
  function messageList(c,el,messages) {
    el.innerHTML=messages.map(m=>'<article class="chat-message '+(m.mine?'mine':'')+'"><header><strong>'+esc(m.name)+'</strong> <time>'+when(m.sent)+'</time></header><p>'+esc(m.message)+'</p></article>').join('')||empty('Envie a primeira mensagem.');
  }
  Condo.register('chats',{
    title:'Conversas', read:c=>c.api(c.sub?path(c):'chats'),
    render(c,el){
      const d=c.data;
      if(!c.sub){
        c.chatKey=null;c.history=null;
        el.innerHTML=card('Administração','<p>Conversa privada com a administração deste condomínio.</p>',
          button('thread','Falar com a administração','admin:'+d.actor,true))+
          (d.privateChats.length?'<h2>Atendimentos</h2><div class="condo-grid">'+d.privateChats.map(p=>card(p.name,'',button('thread','Abrir atendimento','admin:'+p.id))).join('')+'</div>':'')+
          '<h2>Conversas dos meus grupos</h2><div class="condo-grid">'+(d.groups.map(g=>card(g.name,'',button('thread','Abrir conversa','group:'+g.id))).join('')||empty('Entre em um grupo na aba Atividades para conversar.'))+'</div>';
        return;
      }
      if (c.chatKey!==c.sub || !el.querySelector('.chat-compose')) {
        c.chatKey=c.sub;c.history=new Map();c.more=d.more;c.messageKey=null;
        el.innerHTML='<div>'+button('back','Voltar às conversas')+'</div><section class="condo-card"><h2>'+esc(d.title)+'</h2><div id="chat-earlier"></div><div id="chat-log" role="log" aria-live="polite" aria-label="Mensagens"></div>'+
          '<form class="chat-compose"><label for="chat-text">Mensagem</label><textarea id="chat-text" required maxlength="2000" rows="2"></textarea><button class="button primary">Enviar</button><small id="chat-error" role="alert"></small></form></section>';
        el.querySelector('form').onsubmit=async e=>{
          e.preventDefault();
          const field=el.querySelector('#chat-text'),btn=e.target.querySelector('button'),error=el.querySelector('#chat-error');
          if(!field.value.trim() || btn.disabled)return;
          const msg=field.value, sub=c.sub;
          if(!c.messageKey||c.messageKey.text!==msg)c.messageKey={text:msg,id:uid()};
          btn.disabled=true; error.textContent='';
          try{
            await c.api('messages','POST',{...thread(c),message:msg,requestId:c.messageKey.id});
            if(!c.current()||sub!==c.sub)return;
            if(field.value===msg)field.value='';c.messageKey=null;await c.reload();
          }catch(ex){if(field.isConnected)error.textContent=ex.message;}finally{btn.disabled=false;}
        };
      }
      const latest=d.messages,previous=[...c.history.keys()];
      // Fetch a continuous page if more than one page arrived between polls.
      if(previous.length && latest.length && d.more && !latest.some(m=>c.history.has(m.seq))){c.history.clear();c.more=true;}
      for(const m of latest)c.history.set(m.seq,m);
      const log=el.querySelector('#chat-log'),nearEnd=log.scrollHeight-log.scrollTop-log.clientHeight<50;
      messageList(c,log,[...c.history.values()].sort((a,b)=>a.seq-b.seq));
      el.querySelector('#chat-earlier').innerHTML=c.more?button('older','Mensagens anteriores'):'';
      if(nearEnd)log.scrollTop=log.scrollHeight;
    },
    async act(c,op,id){
      if(op==='thread'||op==='back')return c.open(id);
      if(op==='older'){
        const sub=c.sub, before=Math.min(...c.history.keys());
        const d=await c.api(path(c)+'&before='+before);
        if(!c.current()||c.sub!==sub)return;
        const log=$('#chat-log'),oldHeight=log.scrollHeight,oldTop=log.scrollTop;
        for(const m of d.messages)c.history.set(m.seq,m);c.more=d.more;
        c.page.render(c,$('#condo-content'));log.scrollTop=oldTop+log.scrollHeight-oldHeight;
      }
    }
  });
})();
