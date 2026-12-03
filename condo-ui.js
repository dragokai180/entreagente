window.Condo = (() => {
  const pages = new Map(), view = $('#condo-view'), content = $('#condo-content'), dialog = $('#condo-dialog');
  let active = null, formTask = null;
  const esc = safe;
  const button = (op,label,id='',primary=false) => '<button type="button" class="button '+(primary?'primary':'secondary')+'" data-op="'+esc(op)+'" data-id="'+esc(id)+'">'+esc(label)+'</button>';
  const field = (label,name,control) => '<div class="field"><label for="cf-'+esc(name)+'">'+esc(label)+'</label>'+control+'</div>';
  const input = (name,label,type='text',attrs='required') => field(label,name,'<input id="cf-'+name+'" name="'+name+'" type="'+type+'" '+attrs+'>');
  const options = rows => rows.map(([id,name])=>'<option value="'+esc(id)+'">'+esc(name)+'</option>').join('');
  const select = (name,label,rows) => field(label,name,'<select id="cf-'+name+'" name="'+name+'" required>'+options(rows)+'</select>');
  const area = (name,label,max=400) => field(label,name,'<textarea id="cf-'+name+'" name="'+name+'" rows="3" maxlength="'+max+'" required></textarea>');
  const card = (title,body,actions='') => '<article class="condo-card"><h2>'+esc(title)+'</h2>'+body+(actions?'<div class="condo-actions">'+actions+'</div>':'')+'</article>';
  const empty = message => '<p class="condo-empty">'+esc(message)+'</p>';
  const when = value => esc(formatWhen(value));
  const iso = value => new Date(value).toISOString();
  function close() { if (dialog.open) dialog.close(); formTask=null; }
  function sync(group) {
    const page = pages.get(screen);
    if (page?.global) group={id:'portaria'};
    if (page && !page.global && account && !group) screen='home';
    view.classList.toggle('hidden',!page || !account || !group);
    const key = page && account && group ? [sessionVersion,account.id,group.id,screen].join('/') : null;
    if ((active?.key || null)===key) return;
    close(); active=null; content.replaceChildren();
    if (!key) return;
    const picker=$('#condo-switch'); picker.closest('.social-picker').classList.toggle('hidden',!!page.global); picker.innerHTML=options(joined().map(g=>[g.id,g.name])); picker.value=group.id;
    const c={key,gid:group.id,actor:account.id,page,sub:'',filter:'',data:null,signature:null,version:0,
      api:(route,method='GET',body)=>socialRequest('/api/condominiums/'+encodeURIComponent(group.id)+'/'+route,method,body),
      current:()=>active===c, reload:()=>load(c,true),
      open:id=>{if (!c.current()) return; c.sub=id; c.signature=null; c.data=null; content.textContent='Carregando…'; void load(c,true);}};
    active=c; $('#condo-title').textContent=page.title; content.textContent='Carregando…'; void load(c,true);
  }
  async function load(c,force=false) {
    if (!c?.current() || (c.busy && !force)) return;
    const seq=++c.version; c.busy=true;
    try {
      const data=await c.page.read(c);
      if (!c.current() || seq!==c.version) return;
      const signature=JSON.stringify([c.sub,c.filter,data]);
      c.data=data;
      if (signature!==c.signature) { c.signature=signature; c.page.render(c,content); }
    } catch(error) {
      if (!c.current() || seq!==c.version) return;
      if (error.status===403 || error.status===404) {
        close(); c.data=null; c.signature=null; content.replaceChildren();
        if(c.sub){c.open('');return;}
      }
      if (!c.data) content.textContent=error.message; else if(force) toast(error.message);
    } finally { if (seq===c.version) c.busy=false; }
  }
  function form(c,title,body,submit,task) {
    close(); if(!c.current()) return;
    $('#condo-dialog-title').textContent=title;
    $('#condo-fields').innerHTML=body;
    $('#condo-error').textContent=''; $('#condo-submit').textContent=submit; $('#condo-submit').disabled=false;
    formTask={c,task,requestId:uid()}; dialog.showModal();
  }
  $('#condo-form').addEventListener('submit',async e=>{
    e.preventDefault(); const current=formTask;
    if(!current || !current.c.current() || $('#condo-submit').disabled) return;
    const btn=$('#condo-submit'); btn.disabled=true; $('#condo-error').textContent='';
    try {
      await current.task(Object.fromEntries(new FormData(e.target)),current.requestId);
      if(formTask!==current || !current.c.current()) return;
      close(); await current.c.reload();
    } catch(error) { if(formTask===current) $('#condo-error').textContent=error.message; }
    finally { if(formTask===current) btn.disabled=false; }
  });
  $('#condo-close').onclick=close;
  dialog.addEventListener('close',()=>{if(!dialog.open)formTask=null;});
  $('#condo-switch').onchange=e=>{const id=e.target.value;if(joined().some(g=>g.id===id)){data.selectedByUser[data.currentUserId]=id;saveLocal();refresh();}};
  content.addEventListener('click',async e=>{
    const btn=e.target.closest('[data-op]'), c=active;
    if (!btn || !c?.data || btn.disabled) return;
    btn.disabled=true;
    try { await c.page.act(c,btn.dataset.op,btn.dataset.id,btn); }
    catch(error){if(c.current())toast(error.message);} finally{if(btn.isConnected)btn.disabled=false;}
  });
  function openPage(dest) {
    if (!pages.has(dest)) return;
    if (!selected() && !pages.get(dest).global) {membershipPrompt();return;}
    screen=dest; refresh(); window.scrollTo(0,0);
  }
  $('#social-nav').addEventListener('click',e=>openPage(e.target.closest('[data-dest]')?.dataset.dest));
  return {register:(name,page)=>pages.set(name,page),sync,openPage,poll:()=>load(active),
    button,field,input,select,area,options,card,empty,when,iso,form,esc,close};
})();
