const roleNames = { resident: 'Morador', professional: 'Prestador de serviços', moderator: 'Moderador de condomínio' };
const roleLabel = role => roleNames[role] || 'Participante';
const feedDate = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
let feedKey;
let feedGroup = null;
let loadVersion = 0;
let lastFeed = '';
let submission = null;

function feedError(message = '') {
  $('#feed-error').textContent = message;
  $('#feed-error').classList.toggle('hidden', !message);
}

function selectFeed(group) {
  const key = (account?.id || '') + '/' + (group?.id || '');
  if (key === feedKey) return;
  feedKey = key;
  feedGroup = group?.id || null;
  loadVersion++;
  lastFeed = '';
  submission = null;
  $('#feed-text').value = '';
  $('#feed-form button').disabled = false;
  $('#feed-form').classList.toggle('hidden', !group);
  $('#feed-list').replaceChildren();
  $('#feed-community').textContent = group?.name || '';
  $('#feed-status').textContent = group ? 'Carregando publicações…' :
    (account?.role === 'moderator' ? 'Crie uma comunidade ou aceite um convite para abrir o feed.' : 'Aceite um convite para acompanhar o feed da sua comunidade.');
  feedError();
  if (group) void loadFeed();
}

function renderPosts(posts) {
  const signature = JSON.stringify(posts);
  if (signature === lastFeed) return;
  lastFeed = signature;
  const fragment = document.createDocumentFragment();
  for (const post of posts) {
    const row = document.createElement('article');
    row.className = 'feed-post';
    const author = document.createElement('strong');
    author.textContent = post.authorName;
    const details = document.createElement('small');
    details.textContent = roleLabel(post.authorRole) + ' · ' + feedDate.format(new Date(post.createdAt));
    const text = document.createElement('p');
    text.textContent = post.text;
    row.append(author, details, text);
    fragment.append(row);
  }
  $('#feed-list').replaceChildren(fragment);
  $('#feed-status').textContent = posts.length ? '' : 'Ainda não há publicações nesta comunidade.';
}

async function loadFeed() {
  if (!feedGroup) return;
  const version = ++loadVersion;
  try {
    const response = await fetch('/api/communities/' + encodeURIComponent(feedGroup) + '/posts', { cache: 'no-store' });
    const result = await response.json();
    if (version !== loadVersion) return;
    if (!response.ok) {
      if (response.status === 401) { endSession(); return; }
      if (response.status === 403) { $('#feed-list').replaceChildren(); lastFeed = ''; }
      throw new Error(result.error || 'Falha ao carregar o feed.');
    }
    renderPosts(result.posts);
  } catch (error) {
    if (version !== loadVersion) return;
    $('#feed-status').textContent = error.message || 'Falha ao carregar o feed.';
    lastFeed = '';
  }
}

$('#feed-form').addEventListener('submit', async event => {
  event.preventDefault();
  const key = feedKey;
  const text = $('#feed-text').value.trim();
  if (!feedGroup || !text) { feedError('Escreva o texto da publicação.'); return; }
  if (!submission || submission.text !== text) submission = { text, requestId: uid() };
  const button = event.currentTarget.querySelector('button');
  button.disabled = true;
  feedError();
  try {
    await authRequest('/api/communities/' + encodeURIComponent(feedGroup) + '/posts', 'POST', submission);
    if (key !== feedKey) return;
    if ($('#feed-text').value.trim() === text) $('#feed-text').value = '';
    submission = null;
    await loadFeed();
    toast('Publicação enviada.');
  } catch (error) {
    if (key === feedKey) feedError(error.message);
  } finally {
    if (key === feedKey) button.disabled = false;
  }
});

async function copyProfileLink(id) {
  if (!id) return;
  const link = new URL('/p/' + encodeURIComponent(id), location.origin).href;
  try {
    await navigator.clipboard.writeText(link);
    toast('Link do perfil copiado.');
  } catch {
    modal('Compartilhar perfil', '<div class="field"><label for="share-url">Copie o link do perfil</label><input id="share-url" readonly></div>');
    const input = $('#share-url');
    input.value = link;
    input.focus();
    input.select();
  }
}

$('#share-provider').addEventListener('click', () => { void copyProfileLink(account?.professionalId); });
$('#modal').addEventListener('click', event => {
  const button = event.target.closest('[data-share-profile]');
  if (button) void copyProfileLink(button.dataset.shareProfile);
});
$('#home-members').addEventListener('click', showResidents);
$('#home-invite').addEventListener('click', () => $('#invite-button').click());

void initServer();
