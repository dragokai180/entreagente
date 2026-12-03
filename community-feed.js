const roleNames = { resident: 'Morador', professional: 'Prestador de serviços', moderator: 'Moderador de condomínio' };
const roleLabel = role => roleNames[role] || 'Participante';
const feedKinds = { post: 'Publicação', request: 'Pedido de indicação', notice: 'Comunicado oficial', service: 'Serviço', found: 'Achado', donation: 'Doação', trade: 'Troca', event: 'Evento', story: 'Story' };
const itemStates = { open: 'Em aberto', returned: 'Devolvido', reserved: 'Reservado', delivered: 'Entregue' };
const choicesFor = { found: ['open', 'returned'], donation: ['open', 'reserved', 'delivered'], trade: ['open', 'reserved', 'delivered'] };
const socialIcons = { home:'M3 11 12 3l9 8v10h-6v-7H9v7H3z', people:'M15 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2 M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M17 4a4 4 0 0 1 0 7 M18 15a4 4 0 0 1 3 4v2', plus:'M12 4v16 M4 12h16', bell:'M4 17h16c-2-2-2-4-2-8a6 6 0 0 0-12 0c0 4 0 6-2 8z M10 20a2 2 0 0 0 4 0', person:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M3 21a9 7 0 0 1 18 0', photo:'M3 6h4l2-3h6l2 3h4v14H3z M16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0', mail:'M3 5h18v14H3z M3 6l9 7 9-7', flag:'M5 21V3 M5 4c5-4 9 4 15 0v10c-6 4-10-4-15 0', heart:'M20 5a5 5 0 0 0-8 1 5 5 0 0 0-8-1c-3 4 0 7 8 14 8-7 11-10 8-14z', comment:'M21 11a8 8 0 0 1-8 8H8l-5 3 1-6a8 8 0 1 1 17-5z', calendar:'M3 6h18v15H3z M7 3v6 M17 3v6 M3 11h18', link:'M9 15l6-6 M8 17l-1 1a4 4 0 0 1-6-6l5-5a4 4 0 0 1 5 0 M16 7l1-1a4 4 0 0 1 6 6l-5 5a4 4 0 0 1-5 0' };
const glyph = name => '<span class="social-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="' + socialIcons[name] + '"/></svg></span>';
const formatWhen = value => new Intl.DateTimeFormat('pt-BR', { dateStyle:'short', timeStyle:'short' }).format(new Date(value));
const socialFeed = { group:null, key:null, posts:[], stories:[], canModerate:false, sequence:0, signature:null, timer:0 };
const alertsFeed = { user:null, sequence:0, items:[], preferences:{ notices:true, replies:true, services:false } };
const routeGroup = (group, suffix) => '/api/communities/' + encodeURIComponent(group) + '/' + suffix;
const postRoute = (group, id, action) => routeGroup(group, 'posts/' + encodeURIComponent(id) + (action ? '/' + action : ''));
const findPost = id => [...socialFeed.posts, ...socialFeed.stories].find(p => p.id === id);

async function socialRequest(url, method='GET', body) {
  const options = { method, cache:'no-store' };
  if (body !== undefined) { options.headers = { 'Content-Type':'application/json' }; options.body = JSON.stringify(body); }
  const res = await environmentFetch(url, options);
  const result = await res.json();
  if (!res.ok) throw Object.assign(new Error(result.error || 'A operação não foi concluída.'), { status:res.status });
  return result;
}

function updateSocialNavigation(group) {
  const actor = account?.id || null;
  if (alertsFeed.user !== actor) {
    alertsFeed.user = actor; alertsFeed.items = []; alertsFeed.sequence++;
    $('#activity-count').classList.add('hidden');
    if (actor) void loadActivity();
  }
  if (!actor) return;
  const select = $('#feed-switch');
  const html = joined().map(g => `<option value="${safe(g.id)}">${safe(g.name)}</option>`).join('') || '<option value="">Nenhuma comunidade</option>';
  if (select.dataset.options !== html) { select.innerHTML = html; select.dataset.options = html; }
  select.value = group?.id || ''; select.disabled = !group;
  const dest = screen === 'hub' ? 'hub' : ['recommendations','catalog'].includes(screen) ? 'professionals' : screen === 'pool' ? 'agenda' : screen;
  for (const button of $('#social-nav').querySelectorAll('[data-dest]')) button.setAttribute('aria-current', button.dataset.dest === dest ? 'page' : 'false');
  const manager = !!group && (isCreator(group) || isModerator(group));
  for (const shortcut of document.querySelectorAll('[data-official]')) shortcut.hidden = !manager;
  $('#direct-members').classList.toggle('hidden', !group);
  $('#direct-invite').classList.toggle('hidden', !manager);
  $('#direct-sample').classList.toggle('hidden',!manager || !!environmentPrefix);
  $('#direct-reports').classList.toggle('hidden', !manager);
  $('#direct-create').classList.toggle('hidden', account.role !== 'moderator');
  $('#feed-community').textContent = group?.name || 'Você ainda não participa de uma comunidade.';
  $('#compose-avatar').textContent = initials(account.name);
  $('#compose-avatar').className = 'member-avatar ' + account.role;
}
function selectFeed(group) {
  const key = (account?.id || '') + '/' + (group?.id || '');
  if (key === socialFeed.key) return;
  clearTimeout(socialFeed.timer);
  Object.assign(socialFeed, { key, group:group?.id || null, posts:[], stories:[], signature:null,
    canModerate:!!group && (isCreator(group) || isModerator(group)), sequence:socialFeed.sequence + 1 });
  $('#feed-filter').value = 'all';
  $('#feed-list').replaceChildren(); $('#story-list').replaceChildren();
  for (const id of ['#story-panel','#compose-bar','.stream-head']) $(id).classList.toggle('hidden', !group);
  $('#feed-status').textContent = group ? 'Carregando publicações…' : account?.role === 'moderator'
    ? 'Crie uma comunidade ou aceite um convite para abrir seu feed.' : 'Aceite um convite para acompanhar e publicar no seu condomínio.';
  if (group) void loadFeed();
}
function actionButton(action, id, label, iconName, attrs='') {
  return `<button type="button" class="post-action" data-social="${action}" data-id="${safe(id)}" ${attrs}>${iconName ? glyph(iconName) : ''}${safe(label)}</button>`;
}
function card(post) {
  const id = safe(post.id);
  const tag = post.official ? 'Evento oficial' : post.pinned ? 'Comunicado fixado' : feedKinds[post.kind] || 'Publicação';
  const status = post.status ? ` <span class="post-state">${safe(itemStates[post.status])}</span>` : '';
  const image = post.photoUrl ? `<img class="post-photo" src="${safe(environmentPrefix+post.photoUrl)}" alt="${safe(post.alt || 'Foto de ' + post.authorName)}" loading="lazy">` : '';
  const provider = post.professional ? actionButton('profile',post.professional.id,'Ver perfil','person') : '';
  const end = post.kind === 'notice' ? `<p class="muted-social">Destaque até ${safe(formatWhen(post.expiresAt))}</p>` : '';
  const when = post.kind === 'event' ? `<p><strong>${safe(formatWhen(post.startsAt))}</strong> · ${safe(post.place)}</p><small>${post.attendeeCount} presença(s) confirmada(s)</small>` : '';
  const rsvp = post.kind === 'event' && Date.parse(post.startsAt) > Date.now() ? actionButton('rsvp',post.id,post.attending?'Presença confirmada':'Vou participar','calendar','aria-pressed="'+post.attending+'"') : '';
  const stateButton = post.mine && post.status ? actionButton('status',post.id,'Alterar situação','') : '';
  const receipt = post.readRequired ? actionButton('ack',post.id,post.acknowledged?'Leitura confirmada':'Confirmar leitura','',post.acknowledged?'disabled':'') : '';
  const readers = post.readRequired && socialFeed.canModerate ? actionButton('readers',post.id,'Acompanhar leituras','people') : '';
  const flag = !post.mine ? actionButton('report',post.id,'Denunciar','flag') : '';
  return `<article class="social-post ${post.pinned?'is-pinned':''}" id="card-${id}">
    <header class="post-top"><span aria-hidden="true" class="member-avatar ${safe(post.authorRole)}">${safe(initials(post.authorName))}</span>
      <div class="post-identity"><strong>${safe(post.authorName)}</strong><small>${safe(roleLabel(post.authorRole))} · ${safe(formatWhen(post.createdAt))}</small></div></header>
    <div class="post-body"><span class="post-kind">${safe(tag)}</span>${status}${post.text?'<p>'+safe(post.text)+'</p>':''}${end}${when}</div>${image}
    <footer class="post-controls">${actionButton('like',post.id,(post.liked?'Curtido':'Curtir')+' · '+post.likeCount,'heart','aria-pressed="'+post.liked+'"')}
      ${actionButton('comments',post.id,'Comentários · '+post.comments.length,'comment')}${provider}${rsvp}${receipt}${readers}${stateButton}${flag}</footer></article>`;
}
function renderFeed() {
  const filter = $('#feed-filter').value;
  const rows = socialFeed.posts.filter(p => filter === 'all' || (filter === 'no-service' ? p.kind !== 'service' : p.kind === filter));
  $('#feed-list').innerHTML = rows.map(card).join('');
  $('#feed-status').textContent = rows.length ? '' : filter === 'all' ? 'Ainda não há publicações. Compartilhe a primeira com seus vizinhos.' : 'Nenhuma publicação neste filtro.';
  $('#story-list').innerHTML = socialFeed.stories.map(p => `<button type="button" class="story-item" data-story="${safe(p.id)}" aria-label="Ver story de ${safe(p.authorName)}"><span class="story-initial">${p.photoUrl?'<img alt="" src="'+safe(environmentPrefix+p.photoUrl)+'">':safe(initials(p.authorName))}</span><span class="story-name">${safe(p.authorName)}</span></button>`).join('');
}
function scheduleExpiry() {
  clearTimeout(socialFeed.timer);
  const now = Date.now();
  const deadlines = [...socialFeed.stories.map(s => s.expiresAt), ...socialFeed.posts.filter(p => p.pinned || p.kind === 'event').map(p => p.expiresAt || p.startsAt)]
    .map(Date.parse).filter(date => date > now);
  if (!deadlines.length) return;
  socialFeed.timer = setTimeout(() => {
    const time = Date.now();
    socialFeed.stories = socialFeed.stories.filter(p => Date.parse(p.expiresAt) > time);
    socialFeed.posts.forEach(p => { if (p.pinned && Date.parse(p.expiresAt) <= time) p.pinned = false; });
    socialFeed.posts.sort((a,b) => Number(b.pinned)-Number(a.pinned) || b.createdAt.localeCompare(a.createdAt));
    const viewer = $('#story-viewer');
    if (viewer && !findPost(viewer.dataset.id) && $('#modal').open) closeModal();
    renderFeed(); scheduleExpiry(); void loadFeed();
  }, Math.min(2_147_000_000, Math.max(30, Math.min(...deadlines) - now + 25)));
}
async function loadFeed() {
  if (!socialFeed.group) return;
  const version = ++socialFeed.sequence;
  try {
    const result = await socialRequest(routeGroup(socialFeed.group,'posts'));
    if (version !== socialFeed.sequence) return;
    const signature = JSON.stringify(result);
    if (signature !== socialFeed.signature) {
      Object.assign(socialFeed, { posts:result.posts, stories:result.stories || [], canModerate:result.canModerate, signature });
      renderFeed(); scheduleExpiry(); refreshOpenDiscussion();
      const viewer = $('#story-viewer');
      if (viewer && $('#modal').open && !findPost(viewer.dataset.id)) closeModal();
    }
  } catch (error) {
    if (version !== socialFeed.sequence) return;
    if (error.status === 401) { endSession(); return; }
    if (error.status === 403) { selectFeed(null); if ($('#modal').open) closeModal(); }
    $('#feed-status').textContent = error.message;
    socialFeed.signature = null;
  }
}
async function loadActivity() {
  if (!account) return;
  const version = ++alertsFeed.sequence, who = account.id;
  try {
    const result = await socialRequest('/api/feed-activity');
    if (version !== alertsFeed.sequence || account?.id !== who) return;
    updateAlerts(result);
  } catch { /* A próxima consulta ou a abertura da atividade permite repetir. */ }
}
function updateAlerts(result) {
  const changed = JSON.stringify(alertsFeed.items) !== JSON.stringify(result.items);
  Object.assign(alertsFeed,result);
  const activityBox = $('#activity-box');
  if (changed && activityBox && $('#modal').open) renderActivityBox(activityBox);
  const count = result.items.filter(n => !n.read).length;
  $('#activity-count').textContent = count > 99 ? '99+' : count;
  $('#activity-count').classList.toggle('hidden',!count);
}
function goSocial() { screen='home'; refresh(); window.scrollTo(0,0); }
function chooseGroup(id) {
  if (!joined().some(c => c.id === id)) return;
  data.selectedByUser[data.currentUserId] = id; saveLocal(); goSocial();
}
function membershipPrompt() {
  modal('Participar de uma comunidade','<p>Aceite um convite para publicar no condomínio.</p><div class="social-dialog-actions"><button class="button primary" data-feed-inbox>Ver convites</button>'+
    (account?.role==='moderator'?'<button class="button secondary" data-feed-create>Criar comunidade</button>':'')+'</div>');
}
async function toggleParticipation(button, post, action) {
  const key = socialFeed.key;
  button.disabled = true;
  try {
    await socialRequest(postRoute(socialFeed.group,post.id,action),'PUT',{active:action==='like'?!post.liked:!post.attending});
    if (key === socialFeed.key) await loadFeed();
  } catch (error) { if (key === socialFeed.key) toast(error.message); }
  finally { button.disabled = false; }
}
async function copyProfileLink(id) {
  if (!id) return;
  const link = new URL(environmentPrefix+'/p/' + encodeURIComponent(id), location.origin).href;
  try { await navigator.clipboard.writeText(link); toast('Link do perfil copiado.'); }
  catch {
    modal('Compartilhar perfil','<div class="field"><label for="share-url">Copie o link do perfil</label><input id="share-url" readonly></div>');
    $('#share-url').value=link; $('#share-url').focus(); $('#share-url').select();
  }
}
for (const el of document.querySelectorAll('[data-icon]')) el.innerHTML = glyph(el.dataset.icon);
$('#share-provider').addEventListener('click',()=>void copyProfileLink(account?.professionalId));
$('#home-members').addEventListener('click',showResidents);
$('#home-invite').addEventListener('click',()=>$('#invite-button').click());
for (const shortcut of document.querySelectorAll('[data-official]')) shortcut.addEventListener('click', () => {
  showComposer(shortcut.dataset.official);
  if ($('#composer-official')) $('#composer-official').checked = true;
});
$('#direct-members').addEventListener('click',showResidents);
$('#direct-invite').addEventListener('click',()=>$('#invite-button').click());
$('#direct-inbox').addEventListener('click',showInvitations);
$('#direct-create').addEventListener('click',()=>$('#create-button').click());
$('#direct-sample').addEventListener('click',()=>{
  const group=selected(), who=account?.id;if(!group)return;
  modal('Preencher '+group.name+' com exemplos','<p>Acrescentar moradores fictícios, publicações, atividades, conversas, reservas e indicações a este condomínio?</p><div class="social-dialog-actions"><button data-close class="button secondary">Cancelar</button><button id="apply-sample" class="button primary">Preencher condomínio</button></div>');
  $('#apply-sample').onclick=async e=>{
    const btn=e.currentTarget;btn.disabled=true;
    try{
      const result=await socialRequest(routeGroup(group.id,'examples'),'POST',{});
      if(account?.id!==who||selected()?.id!==group.id)return;
      closeModal();await pollServer();await loadFeed();toast(result.created?'Exemplos adicionados.':'Este condomínio já recebeu os exemplos.');
    }catch(error){toast(error.message);}finally{btn.disabled=false;}
  };
});
$('#direct-reports').addEventListener('click',()=>void showReports());
$('#hub-reports').addEventListener('click',()=>{goSocial();void showReports();});
$('#feed-switch').addEventListener('change',e=>chooseGroup(e.target.value));
$('#feed-filter').addEventListener('change',renderFeed);
$('#add-story').addEventListener('click',()=>showComposer('story'));
$('#open-composer').addEventListener('click',()=>showComposer());
$('#open-photo').addEventListener('click',()=>{ showComposer(); $('#composer-photo')?.click(); });
$('#account-actions').addEventListener('click',e=>{if(e.target.closest('[data-dest="activity"]'))void showActivity();if(e.target.closest('[data-dest="hub"]')){screen='hub';refresh();window.scrollTo(0,0);}});
$('#social-nav').addEventListener('click',e=>{
  const dest=e.target.closest('[data-dest]')?.dataset.dest;
  if (dest==='home') goSocial();
  if (dest==='hub') { screen='hub'; refresh(); window.scrollTo(0,0); }
  if (dest==='professionals') { if (!selected()) membershipPrompt(); else { $('#search-button').click(); window.scrollTo(0,0); } }
  if (dest==='publish') { if (!selected()) membershipPrompt(); else { goSocial(); showComposer(); } }
  if (dest==='activity') void showActivity();
});
$('#feed-list').addEventListener('click',e=>{
  const button=e.target.closest('[data-social]');
  if (!button) return;
  const action=button.dataset.social,id=button.dataset.id;
  if (action==='profile') return viewProvider(id);
  const post=findPost(id);if (!post) return;
  if (action==='like'||action==='rsvp') void toggleParticipation(button,post,action);
  if (action==='ack') void toggleParticipation(button,post,action);
  if (action==='readers') void showNoticeReaders(post);
  if (action==='comments') showComments(post);
  if (action==='status') showStatus(post);
  if (action==='report') showReport(post);
});
$('#story-list').addEventListener('click',e=>{const id=e.target.closest('[data-story]')?.dataset.story;if(id)showStory(id);});
async function showNoticeReaders(post) {
  const key = socialFeed.key;
  try {
    const {members} = await socialRequest(postRoute(socialFeed.group,post.id,'readers'));
    if (key !== socialFeed.key) return;
    socialDialog('Leituras do comunicado', '<p>'+members.filter(m=>m.read).length+' de '+members.length+' participantes confirmaram.</p><ul>'+members.map(m=>'<li>'+safe(m.name)+' · '+(m.read?'Leitura confirmada':'Pendente')+'</li>').join('')+'</ul>');
  } catch(error) { if(key===socialFeed.key) toast(error.message); }
}
