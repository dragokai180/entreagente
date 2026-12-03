const { randomUUID, createHash } = require('node:crypto');
const { fail, manages } = require('./communities');
const { types, maxBytes, validImage } = require('./image-format');

const day = 24 * 60 * 60 * 1000;
const kinds = new Set(['post', 'request', 'notice', 'service', 'found', 'donation', 'trade', 'event', 'story']);
const statuses = { found: ['open', 'returned'], donation: ['open', 'reserved', 'delivered'], trade: ['open', 'reserved', 'delivered'] };
const defaultPrefs = { notices: true, replies: true, services: false };
const trimmed = (value, max, required = true) => {
  if (value == null && !required) return '';
  if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim())) fail(400, 'Confira o preenchimento dos campos.');
  return value.trim();
};
function requestId(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{8,80}$/.test(value)) fail(400, 'Identificador de envio inválido.');
  return value;
}
function future(value, now) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) fail(400, 'Informe uma data e hora válidas.');
  if (Date.parse(value) <= now) fail(400, 'Escolha uma data e hora no futuro.');
  return new Date(value).toISOString();
}
function photoData(input) {
  if (input == null) return null;
  if (typeof input !== 'object' || !Object.hasOwn(types, input.type)) fail(415, 'Escolha uma foto JPG, PNG ou WebP.');
  if (typeof input.data !== 'string' || input.data.length > 4 * Math.ceil(maxBytes / 3)) fail(413, 'O limite da foto é 2 MB.');
  const buffer = Buffer.from(input.data, 'base64');
  if (buffer.length > maxBytes) fail(413, 'O limite da foto é 2 MB.');
  if (buffer.toString('base64') !== input.data || !validImage(buffer, input.type)) fail(400, 'A foto não pôde ser lida.');
  return { type: input.type, buffer };
}
const expired = (post, now) => post.kind === 'story' && Date.parse(post.expiresAt) <= now;
const visible = (post, now) => !!post && !post.hidden && !expired(post, now);
const pinned = (post, now) => post.kind === 'notice' && Date.parse(post.expiresAt) > now;
const prefs = (state, id) => ({ ...defaultPrefs, ...state.feedPreferences[id] });

function createPost(state, group, actor, body, now = Date.now()) {
  const kind = body.kind ?? 'post';
  if (!kinds.has(kind)) fail(400, 'Tipo de publicação inválido.');
  if (kind === 'notice' && !manages(group, actor.id)) fail(403, 'Avisos oficiais são publicados pela moderação desta comunidade.');
  const readRequired = kind === 'notice' && body.readRequired === true;
  const official = kind === 'event' && body.official === true;
  if (official && !manages(group, actor.id)) fail(403, 'Apenas a moderação pode criar um evento oficial.');
  const profile = kind === 'service' && state.professionals.find(p => p.ownerId === actor.id);
  if (kind === 'service' && (!profile || actor.role !== 'professional')) fail(403, 'Esta publicação exige um perfil profissional.');
  const key = requestId(body.requestId);
  const text = trimmed(body.text, 1000, false);
  const photo = photoData(body.photo);
  if (!text && !photo) fail(400, 'Escreva uma mensagem ou adicione uma foto.');
  const alt = photo ? trimmed(body.alt, 180, false) : '';
  const place = kind === 'event' ? trimmed(body.place, 100) : '';
  // A data informada e o conteúdo identificam uma repetição mesmo se o evento já começou.
  const stamp = createHash('sha256').update(JSON.stringify([kind, text, alt, place, kind === 'notice' ? body.expiresAt : null, kind === 'event' ? body.startsAt : null, photo?.type, ...(official ? ['official'] : []), ...(readRequired ? ['ack'] : [])])).update(photo?.buffer || '').digest('hex');
  const previous = state.posts.find(p => p.authorId === actor.id && p.communityId === group.id && p.requestId === key);
  if (previous) {
    if (previous.fingerprint ? previous.fingerprint !== stamp : (kind !== 'post' || photo || text !== previous.text)) fail(409, 'Este envio já foi usado com outro conteúdo.');
    if (!visible(previous, now)) fail(410, 'A publicação já foi encerrada.');
    return { post: previous, repeated: true };
  }
  const post = { id: randomUUID(), communityId: group.id, authorId: actor.id, requestId: key, fingerprint: stamp,
    kind, text, createdAt: new Date(now).toISOString() };
  if (kind === 'story') post.expiresAt = new Date(now + day).toISOString();
  if (kind === 'notice') Object.assign(post, {expiresAt:future(body.expiresAt, now), readRequired});
  if (kind === 'event') Object.assign(post, { startsAt: future(body.startsAt, now), place, official });
  if (kind === 'service') post.professionalId = profile.id;
  if (Object.hasOwn(statuses, kind)) post.status = 'open';
  if (photo) Object.assign(post, { photoType: photo.type, alt });
  return { post, photo };
}

function author(state, id) {
  const user = state.users.find(u => u.id === id);
  return { authorName: user?.name || 'Participante', authorRole: user?.role || 'resident' };
}
function profileCard(state, id) {
  const p = id && state.professionals.find(item => item.id === id);
  return p ? { id: p.id, name: p.name, category: p.category } : null;
}
function present(state, post, who, now) {
  const likes = post.likes || [], attendees = post.attendees || [];
  return { id: post.id, kind: post.kind || 'post', text: post.text, createdAt: post.createdAt, ...author(state, post.authorId),
    readRequired: !!post.readRequired, acknowledged: !!post.readBy?.includes(who),
    mine: post.authorId === who, official: post.official === true, pinned: pinned(post, now), expiresAt: post.expiresAt, startsAt: post.startsAt, place: post.place, status: post.status,
    professional: profileCard(state, post.professionalId), liked: likes.includes(who), likeCount: likes.length,
    attending: attendees.includes(who), attendeeCount: attendees.length,
    photoUrl: post.photoType ? '/api/communities/' + encodeURIComponent(post.communityId) + '/posts/' + post.id + '/photo' : undefined, alt: post.alt,
    comments: (post.comments || []).filter(c => !c.hidden).map(c => ({ id: c.id, text: c.text, createdAt: c.createdAt,
      ...author(state, c.authorId), mine: c.authorId === who, professional: profileCard(state, c.professionalId) })) };
}
function readFeed(state, group, who, now = Date.now()) {
  const rows = state.posts.filter(p => p.communityId === group.id && visible(p, now)).map(p => present(state, p, who, now));
  return { posts: rows.filter(p => p.kind !== 'story').sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt.localeCompare(a.createdAt)),
    stories: rows.filter(p => p.kind === 'story').sort((a, b) => b.createdAt.localeCompare(a.createdAt)), canModerate: manages(group, who) };
}
function addComment(state, post, actor, body, now) {
  const key = requestId(body.requestId);
  const text = trimmed(body.text, 600, false);
  const professionalId = body.professionalId || null;
  if (professionalId && (post.kind !== 'request' || !state.professionals.some(p=>p.id===professionalId && (!p.sampleCommunityId || p.sampleCommunityId===post.communityId)))) fail(400, 'Selecione uma ficha do catálogo para responder ao pedido.');
  if (!text && !professionalId) fail(400, 'Escreva um comentário ou indique um profissional.');
  const previous = (post.comments || []).find(c => c.authorId === actor.id && c.requestId === key);
  if (previous) {
    if (previous.text !== text || previous.professionalId !== professionalId) fail(409, 'Este comentário já foi enviado com outro conteúdo.');
    return { comment: previous, repeated: true };
  }
  return { comment: { id: randomUUID(), requestId: key, authorId: actor.id, text, professionalId, createdAt: new Date(now).toISOString() } };
}
function setParticipant(ids = [], id, active) {
  if (typeof active !== 'boolean') fail(400, 'Informe a ação desejada.');
  const updated = new Set(ids);
  if (active) updated.add(id); else updated.delete(id);
  return [...updated];
}
function notificationsFor(state, group, post, actorId, topic, commentId) {
  const recipients = topic === 'replies' ? [post.authorId] : group.members;
  return recipients.filter(id => id !== actorId && group.members.includes(id) && prefs(state, id)[topic]).map(recipient => ({
    id: randomUUID(), recipient, actorId, topic, communityId: group.id, postId: post.id, commentId,
    createdAt: new Date().toISOString(), read: false
  }));
}
function activity(state, actorId, now = Date.now()) {
  const memberships = new Map(state.communities.filter(c => c.members.includes(actorId)).map(c => [c.id, c.name]));
  const preferences = prefs(state, actorId), items = [];
  for (const n of state.feedNotifications) {
    if (n.recipient !== actorId || !memberships.has(n.communityId) || !preferences[n.topic]) continue;
    const post = state.posts.find(p => p.id === n.postId && p.communityId === n.communityId);
    if (!visible(post, now)) continue;
    const comment = n.commentId && post.comments?.find(c => c.id === n.commentId && !c.hidden);
    if (n.commentId && !comment) continue;
    items.push({ id: n.id, topic: n.topic, communityId: n.communityId, community: memberships.get(n.communityId), postId: post.id,
      createdAt: n.createdAt, read: n.read, ...author(state, n.actorId), excerpt: (comment?.text || post.text || 'Foto').slice(0, 110) });
  }
  return { preferences, items };
}
function removeAccount(state, actorId, ownedGroups) {
  const removed = state.posts.filter(p => p.authorId === actorId || ownedGroups.has(p.communityId));
  const removedIds = new Set(removed.map(p => p.id));
  state.posts = state.posts.filter(p => !removedIds.has(p.id)).map(p => ({ ...p,
    readBy: (p.readBy || []).filter(id => id !== actorId), likes: (p.likes || []).filter(id => id !== actorId), attendees: (p.attendees || []).filter(id => id !== actorId),
    comments: (p.comments || []).filter(c => c.authorId !== actorId) }));
  const comments = new Set(state.posts.flatMap(p => p.comments.map(c => c.id)));
  state.feedReports = state.feedReports.filter(r => r.reporter !== actorId && !removedIds.has(r.postId) && (!r.commentId || comments.has(r.commentId)));
  state.feedNotifications = state.feedNotifications.filter(n => n.recipient !== actorId && n.actorId !== actorId && !removedIds.has(n.postId) && (!n.commentId || comments.has(n.commentId)));
  delete state.feedPreferences[actorId];
  return removed;
}

module.exports = { day, statuses, defaultPrefs, trimmed, visible, expired, createPost, present, readFeed, addComment, setParticipant, notificationsFor, activity, removeAccount };
