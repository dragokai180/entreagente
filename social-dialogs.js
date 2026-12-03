const formError = '<p class="form-error hidden" role="alert" data-social-error></p>';
const cancel = '<button type="button" class="button secondary" data-close>Cancelar</button>';
const submitActions = label => `${formError}<div class="social-dialog-actions">${cancel}<button class="button primary" type="submit">${safe(label)}</button></div>`;
const socialDialog = (title, body) => modal(title, '<div data-social-dialog>' + body + '</div>');
function messageIn(container, message) {
  const field = container.querySelector('[data-social-error]');
  if (!field) { toast(message); return; }
  field.textContent = message; field.classList.toggle('hidden', !message);
}
function showComposer(initial='post') {
  if (!socialFeed.group) { membershipPrompt(); return; }
  const kinds=Object.entries(feedKinds).filter(([k])=>(k!=='notice'||socialFeed.canModerate)&&(k!=='service'||account.role==='professional'));
  socialDialog(initial==='story'?'Criar story':'Nova publicação',`<form class="social-form" id="social-composer" data-group="${safe(socialFeed.group)}">
    <p class="muted-social">${safe(selected().name)}</p>
    <div class="field"><label for="composer-kind">Tipo de publicação</label><select id="composer-kind" name="kind">${kinds.map(([k,v])=>'<option value="'+k+'"'+(k===initial?' selected':'')+'>'+safe(v)+'</option>').join('')}</select></div>
    <div class="field"><label for="feed-text">Mensagem ou legenda</label><textarea id="feed-text" name="text" rows="3" maxlength="1000"></textarea></div>
    <div class="field"><label for="composer-photo">Foto (opcional)</label><input id="composer-photo" name="photo" type="file" accept="image/jpeg,image/png,image/webp"><small>JPG, PNG ou WebP, até 2 MB.</small></div>
    <div class="field hidden" id="composer-image-fields"><img id="composer-preview" class="photo-preview" alt="Prévia da foto"><label for="composer-alt">Descrição da foto (opcional)</label><input name="alt" id="composer-alt" maxlength="180"></div>
    <div id="composer-extra"></div>${submitActions(initial==='story'?'Publicar story':'Publicar')}</form>`);
  $('#social-composer').dataset.requestId=uid();
  renderComposerFields();
}
function renderComposerFields() {
  const kind=$('#composer-kind').value;
  const extra=$('#composer-extra');
  if (kind==='notice') extra.innerHTML='<div class="field"><label for="composer-expiry">Fixar aviso até</label><input type="datetime-local" name="expiresAt" id="composer-expiry" required></div><label class="check-row"><input type="checkbox" name="readRequired"> Solicitar confirmação de leitura</label>';
  else if (kind==='event') extra.innerHTML='<div class="field"><label for="composer-start">Data e hora do evento</label><input type="datetime-local" name="startsAt" id="composer-start" required></div><div class="field"><label for="composer-place">Local do evento</label><input id="composer-place" name="place" maxlength="100" required></div>' + (socialFeed.canModerate ? '<label><input type="checkbox" id="composer-official" name="official"> Evento oficial do condomínio</label>' : '');
  else extra.innerHTML=kind==='story'?'<p class="muted-social">O story fica disponível por 24 horas nesta comunidade.</p>':'';
  $('#social-composer button[type="submit"]').textContent=kind==='story'?'Publicar story':'Publicar';
}
function readPhoto(file) {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result)); reader.onerror=()=>reject(new Error('A foto não pôde ser lida.'));
    reader.readAsDataURL(file);
  });
}
function checkPhoto(file) {
  if (!['image/jpeg','image/png','image/webp'].includes(file.type)) throw new Error('Escolha uma foto JPG, PNG ou WebP.');
  if (file.size>2000000) throw new Error('Escolha uma foto de até 2 MB.');
}
function threadRows(post) {
  return post.comments.map(c=>`<article><strong>${safe(c.authorName)}</strong> <small class="muted-social">${safe(formatWhen(c.createdAt))}</small>
    ${c.text?'<p class="comment-text">'+safe(c.text)+'</p>':''}
    ${c.professional?'<button type="button" class="link-action" data-soc-act="profile" data-id="'+safe(c.professional.id)+'">'+glyph('person')+safe(c.professional.name)+' · Ver ficha e avaliações</button>':''}
    ${!c.mine?'<button type="button" class="link-action" data-soc-act="report-comment" data-id="'+safe(post.id)+'" data-comment="'+safe(c.id)+'">Denunciar comentário</button>':''}</article>`).join('');
}
function refreshOpenDiscussion() {
  const form=$('#social-comment'), list=$('#thread-list');
  if (!form || !list || !$('#modal').open) return;
  const post=findPost(form.dataset.id);
  if (!post) { closeModal(); toast('Publicação indisponível.'); return; }
  const rows=threadRows(post) || '<p class="muted-social">Esta publicação ainda não tem comentários.</p>';
  if (list.dataset.rows !== rows) { list.innerHTML=rows; list.dataset.rows=rows; }
}
function showComments(post) {
  const rows=threadRows(post);
  const options=post.kind==='request'?`<div class="field"><label for="comment-provider">Indicar profissional do catálogo (opcional)</label><select id="comment-provider" name="professionalId"><option value="">Selecionar profissional</option>${data.professionals.filter(p=>!p.sampleCommunityId||p.sampleCommunityId===socialFeed.group).map(p=>'<option value="'+safe(p.id)+'">'+safe(p.name)+' · '+safe(p.category)+'</option>').join('')}</select></div>`:'';
  socialDialog('Comentários',`<div class="social-list" id="thread-list">${rows||'<p class="muted-social">Esta publicação ainda não tem comentários.</p>'}</div>
    <form id="social-comment" class="social-form" data-group="${safe(socialFeed.group)}" data-id="${safe(post.id)}"><div class="field"><label for="comment-text">Seu comentário</label><textarea id="comment-text" name="text" rows="2" maxlength="600"></textarea></div>${options}${submitActions('Enviar comentário')}</form>`);
  $('#social-comment').dataset.requestId=uid();
  void loadFeed();
}
function showReport(post, commentId='') {
  socialDialog(commentId?'Denunciar comentário':'Denunciar publicação',`<form id="social-report" class="social-form" data-group="${safe(socialFeed.group)}" data-id="${safe(post.id)}" data-comment="${safe(commentId)}">
    <div class="field"><label for="report-text">Motivo da denúncia</label><textarea id="report-text" name="reason" required maxlength="300" rows="3"></textarea></div>${submitActions('Enviar à moderação')}</form>`);
}
function showStatus(post) {
  socialDialog('Alterar situação',`<form id="social-status" class="social-form" data-group="${safe(socialFeed.group)}" data-id="${safe(post.id)}"><div class="field"><label for="status-choice">Situação</label><select id="status-choice" name="status">${choicesFor[post.kind].map(v=>'<option value="'+v+'"'+(post.status===v?' selected':'')+'>'+itemStates[v]+'</option>').join('')}</select></div>${submitActions('Salvar situação')}</form>`);
}
function showStory(id) {
  const stories=socialFeed.stories.filter(p=>Date.parse(p.expiresAt)>Date.now());
  const i=stories.findIndex(p=>p.id===id);
  if (i<0) { toast('Este story expirou.'); return; }
  const p=stories[i];
  const move=(story,label)=>story?`<button class="button secondary" type="button" data-soc-act="story" data-id="${safe(story.id)}">${label}</button>`:'';
  socialDialog('Story de '+p.authorName,`<div id="story-viewer" data-id="${safe(p.id)}"><p class="muted-social">${safe(roleLabel(p.authorRole))} · Disponível até ${safe(formatWhen(p.expiresAt))}</p>
    <div class="story-content">${p.photoUrl?'<img class="story-photo" src="'+safe(environmentPrefix+p.photoUrl)+'" alt="'+safe(p.alt||'Foto de '+p.authorName)+'">':''}${p.text?'<p>'+safe(p.text)+'</p>':''}</div>
    <div class="social-dialog-actions">${!p.mine?'<button class="link-action" data-soc-act="report" data-id="'+safe(p.id)+'">Denunciar</button>':''}${move(stories[i-1],'Anterior')}${move(stories[i+1],'Próximo')}<button class="button secondary" type="button" data-close>Fechar</button></div></div>`);
}
function viewProvider(id) {
  const profile=data.professionals.find(p=>p.id===id);
  if (!profile) { toast('Ficha indisponível.'); return; }
  if (groupById(id)) { openProfile(id); return; }
  socialDialog(profile.name,`<p class="post-kind">${safe(profile.category)}</p><p>${safe(profile.about)}</p><p class="muted-social">Ainda não há avaliações nesta comunidade.</p>
    <dl class="provider-details"><div><dt>E-mail</dt><dd>${safe(profile.email||'Não informado')}</dd></div><div><dt>Celular</dt><dd>${safe(profile.phone||profile.contact||'Não informado')}</dd></div></dl>
    <button class="button secondary" type="button" data-share-profile="${safe(id)}">Copiar link do perfil</button>`);
}
async function showReports() {
  if (!socialFeed.group || !socialFeed.canModerate) return;
  const group=socialFeed.group;
  socialDialog('Denúncias do feed','<div id="reports-box" role="status">Carregando denúncias…</div>');
  const box=$('#reports-box');
  try {
    const result=await socialRequest(routeGroup(group,'reports'));
    if (!box.isConnected || !$('#modal').open || group!==socialFeed.group) return;
    box.innerHTML=result.reports.length?`<div class="social-list">${result.reports.map(r=>`<article><strong>${r.commentId?'Comentário':'Publicação'} de ${safe(r.author)}</strong><p class="moderation-text">${safe(r.text)}</p>${r.photoUrl?'<img class="photo-preview" alt="Foto denunciada" src="'+safe(environmentPrefix+r.photoUrl)+'">':''}
      <p class="moderation-text"><strong>Motivo</strong> · ${safe(r.reason)}</p><div class="activity-actions"><button class="button secondary" data-soc-act="resolve" data-group="${safe(group)}" data-id="${safe(r.id)}" data-decision="dismiss">Manter conteúdo</button><button class="button danger" data-soc-act="resolve" data-group="${safe(group)}" data-id="${safe(r.id)}" data-decision="hide">Ocultar ${r.commentId?'comentário':'publicação'}</button></div></article>`).join('')}</div>`:'Nenhuma denúncia pendente nesta comunidade.';
  } catch(error) { if(box.isConnected)box.textContent=error.message; }
}
const topics={ notices:'Avisos oficiais', replies:'Respostas às minhas publicações', services:'Ofertas de serviços' };
async function showActivity() {
  socialDialog('Notificações','<div id="activity-box" role="status">Carregando atividade…</div>');
  const box=$('#activity-box'),who=account.id;
  try {
    const result=await socialRequest('/api/feed-activity');
    if(!box.isConnected||!$('#modal').open||account?.id!==who)return;
    updateAlerts(result);renderActivityBox(box);
  } catch(error){if(box.isConnected)box.textContent=error.message;}
}
function renderActivityBox(box) {
  const unread=alertsFeed.items.some(n=>!n.read);
  const texts={notices:'publicou um aviso',replies:'respondeu à sua publicação',services:'publicou uma oferta de serviço'};
  box.innerHTML=`<div class="activity-actions"><button class="button secondary" data-soc-act="preferences">Preferências</button><button class="button secondary" data-feed-inbox>Convites</button>${unread?'<button class="link-action" data-soc-act="read-all">Marcar todas como lidas</button>':''}</div>
    <div class="social-list">${alertsFeed.items.map(n=>`<button class="activity-row ${n.read?'':'unread'}" data-soc-act="read" data-id="${safe(n.id)}"><strong>${safe(n.authorName)} ${texts[n.topic]}</strong>${safe(n.excerpt)}<small>${safe(n.community)} · ${safe(formatWhen(n.createdAt))}</small></button>`).join('')||'<p class="muted-social">Ainda não há notificações para os interesses selecionados.</p>'}</div>`;
}
function showPreferences(){
  socialDialog('Preferências de notificações',`<form class="social-form" id="social-preferences">${Object.entries(topics).map(([key,label])=>`<label class="check-row"><input type="checkbox" name="${key}" ${alertsFeed.preferences[key]?'checked':''}>${safe(label)}</label>`).join('')}${submitActions('Salvar preferências')}</form>`);
}
async function readActivity(id) {
  const n=alertsFeed.items.find(x=>x.id===id),who=account.id;
  const result=await socialRequest('/api/feed-activity/read','POST',id?{id}:{});
  if(account?.id!==who)return;
  updateAlerts(result);
  if(!id){if($('#activity-box'))renderActivityBox($('#activity-box'));return;}
  if(!n||!joined().some(c=>c.id===n.communityId)){toast('Comunidade indisponível.');return;}
  closeModal();chooseGroup(n.communityId);$('#feed-filter').value='all';
  await loadFeed();if(socialFeed.group!==n.communityId)return;
  renderFeed();
  const post=findPost(n.postId);
  if(!post){toast('Esta publicação está indisponível.');return;}
  document.getElementById('card-'+post.id)?.scrollIntoView({block:'center'});
  if(n.topic==='replies')showComments(post);
}
$('#modal').addEventListener('change',async e=>{
  if(e.target.id==='composer-kind'){renderComposerFields();return;}
  if(e.target.id!=='composer-photo')return;
  const input=e.target,form=input.form,file=input.files[0],fields=$('#composer-image-fields');
  fields.classList.add('hidden');
  messageIn(form,'');
  if(!file)return;
  try{checkPhoto(file);const uri=await readPhoto(file);if(input.isConnected&&input.files[0]===file){$('#composer-preview').src=uri; fields.classList.remove('hidden');}}
  catch(error){if(input.isConnected){input.value='';messageIn(form,error.message);}}
});
$('#modal').addEventListener('input',e=>{const form=e.target.closest('.social-form');if(form?.dataset.requestId)form.dataset.requestId=uid();});
$('#modal').addEventListener('click',async e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.shareProfile){void copyProfileLink(b.dataset.shareProfile);return;}
  if(b.hasAttribute('data-feed-inbox')){showInvitations();return;}
  if(b.hasAttribute('data-feed-create')){$('#create-button').click();return;}
  const action=b.dataset.socAct;if(!action)return;
  const post=findPost(b.dataset.id);
  try {
    if(action==='profile')viewProvider(b.dataset.id);
    if(action==='story')showStory(b.dataset.id);
    if((action==='report'||action==='report-comment')&&post)showReport(post,b.dataset.comment||'');
    if(action==='preferences')showPreferences();
    if(action==='read'||action==='read-all')await readActivity(action==='read'?b.dataset.id:null);
    if(action==='resolve'){
      const group=b.dataset.group;b.disabled=true;
      await socialRequest(routeGroup(group,'reports/'+b.dataset.id),'POST',{decision:b.dataset.decision});
      if(group===socialFeed.group){await loadFeed();if(b.isConnected && $('#modal').open)await showReports();}
    }
  } catch(error){toast(error.message);} finally{b.disabled=false;}
});
$('#modal').addEventListener('submit',async e=>{
  const form=e.target;if(!form.matches('.social-form'))return;
  e.preventDefault();
  const who=account?.id,group=form.dataset.group,id=form.dataset.id,fields=new FormData(form),button=form.querySelector('[type=submit]');
  if(group && group!==socialFeed.group){messageIn(form,'O condomínio selecionado mudou. Abra o formulário novamente.');return;}
  if(button.disabled)return;
  button.disabled=true;messageIn(form,'');
  try {
    if(form.id==='social-composer'){
      const kind=fields.get('kind'),file=form.elements.photo.files[0];
      const body={kind,text:fields.get('text'),requestId:form.dataset.requestId};
      if(!body.text.trim()&&!file)throw new Error('Escreva uma mensagem ou adicione uma foto.');
      if(kind==='event'){body.official=fields.has('official');body.place=fields.get('place');body.startsAt=new Date(fields.get('startsAt')).toISOString();}
      if(kind==='notice'){body.expiresAt=new Date(fields.get('expiresAt')).toISOString();body.readRequired=fields.has('readRequired');}
      if(file){checkPhoto(file);const uri=await readPhoto(file);body.photo={type:file.type,data:uri.split(',')[1]};body.alt=fields.get('alt');}
      if(account?.id!==who||group!==socialFeed.group||!form.isConnected)return;
      await socialRequest(routeGroup(group,'posts'),'POST',body);
    } else if(form.id==='social-comment'){
      await socialRequest(postRoute(group,id,'comments'),'POST',{requestId:form.dataset.requestId,text:fields.get('text'),professionalId:fields.get('professionalId')||null});
    } else if(form.id==='social-report'){
      await socialRequest(postRoute(group,id,'report'),'POST',{commentId:form.dataset.comment||null,reason:fields.get('reason')});
    } else if(form.id==='social-status'){
      await socialRequest(postRoute(group,id,'status'),'PUT',{status:fields.get('status')});
    } else if(form.id==='social-preferences'){
      const values=Object.fromEntries(Object.keys(topics).map(k=>[k,fields.has(k)]));
      const result=await socialRequest('/api/feed-preferences','PUT',values);
      if(account?.id===who){updateAlerts(result);if(form.isConnected&&$('#modal').open)await showActivity();}return;
    }
    if(account?.id!==who||socialFeed.group!==group)return;
    await loadFeed();
    if(!form.isConnected||!$('#modal').open)return;
    if(form.id==='social-comment'&&findPost(id)){showComments(findPost(id));return;}
    if(form.id==='social-composer') { $('#feed-filter').value='all'; renderFeed(); }
    closeModal();
    toast(form.id==='social-report'?'Denúncia enviada à moderação.':form.id==='social-status'?'Situação atualizada.':'Publicado na comunidade.');
  }catch(error){if(form.isConnected)messageIn(form,error.message);}finally{button.disabled=false;}
});
void initServer();
