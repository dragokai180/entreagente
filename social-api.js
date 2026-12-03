const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { readJson } = require('./http-json');
const { fail, manages, communityForMember } = require('./communities');
const { types } = require('./image-format');
const social = require('./social-model');

function createSocial({ state, updateState, imageDir }) {
  // O subdiretório só é servido pela rota privada da publicação.
  const folder = path.join(imageDir, 'feed');
  function photoPath(post) {
    return path.join(folder, post.id + '.' + types[post.photoType]);
  }
  function discardPhotos(posts) {
    for (const p of posts) if (p.photoType) fs.rmSync(photoPath(p), { force: true });
  }
  function prune(now = Date.now()) {
    const removed = state.posts.filter(p => social.expired(p, now));
    if (!removed.length) return;
    const ids = new Set(removed.map(p => p.id));
    updateState({ posts: state.posts.filter(p => !ids.has(p.id)), feedReports: state.feedReports.filter(r => !ids.has(r.postId)),
      feedNotifications: state.feedNotifications.filter(n => !ids.has(n.postId)) });
    discardPhotos(removed);
  }
  function savePost(post, extra = {}) {
    updateState({ posts: state.posts.map(p => p.id === post.id ? post : p), ...extra });
  }
  function notify(group, post, actorId, topic, commentId) {
    const newItems = social.notificationsFor(state, group, post, actorId, topic, commentId);
    return [...newItems, ...state.feedNotifications];
  }
  function reportView(report) {
    const post = state.posts.find(p => p.id === report.postId);
    if (!social.visible(post, Date.now())) return null;
    const target = report.commentId ? post.comments?.find(c => c.id === report.commentId && !c.hidden) : post;
    if (!target) return null;
    return { id: report.id, postId: post.id, commentId: report.commentId, reason: report.reason,
      text: target.text, author: state.users.find(u => u.id === target.authorId)?.name || 'Participante',
      createdAt: report.createdAt, photoUrl: !report.commentId && post.photoType ? '/api/communities/' + post.communityId + '/posts/' + post.id + '/photo' : null };
  }
  function reports(group, actor, id, body, method) {
    if (!manages(group, actor.id)) fail(403, 'A fila pertence à moderação desta comunidade.');
    const queue = state.feedReports.filter(r => r.communityId === group.id && r.status === 'pending');
    if (method === 'GET' && !id) return { reports: queue.map(reportView).filter(Boolean) };
    if (method !== 'POST' || !id) fail(405, 'Método não permitido.');
    const report = state.feedReports.find(r => r.id === id && r.communityId === group.id);
    if (!report) fail(404, 'Denúncia indisponível.');
    if (!['hide', 'dismiss'].includes(body.decision)) fail(400, 'Escolha uma decisão.');
    if (report.status !== 'pending') {
      if (report.status !== body.decision) fail(409, 'Esta denúncia já foi analisada.');
      return { ok: true };
    }
    const post = state.posts.find(p => p.id === report.postId);
    if (!social.visible(post, Date.now())) fail(404, 'A publicação está indisponível.');
    const resolved = state.feedReports.map(r => {
      const affected = r.id === id || (body.decision === 'hide' && r.postId === post.id && (!report.commentId || r.commentId === report.commentId));
      return affected && r.status === 'pending' ? { ...r, status: body.decision, moderatorId: actor.id, decidedAt: new Date().toISOString() } : r;
    });
    if (body.decision === 'dismiss') updateState({ feedReports: resolved });
    else {
      const changed = report.commentId ? { ...post, comments: post.comments.map(c => c.id === report.commentId ? { ...c, hidden: true } : c) } : { ...post, hidden: true };
      savePost(changed, { feedReports: resolved });
    }
    return { ok: true };
  }
  function personal(route, actor, method, body) {
    if (route === '/api/feed-activity' && method === 'GET') return social.activity(state, actor.id);
    if (route === '/api/feed-preferences' && method === 'PUT') {
      const preferences = {};
      for (const key of Object.keys(social.defaultPrefs)) {
        if (typeof body[key] !== 'boolean') fail(400, 'Preferência inválida.');
        preferences[key] = body[key];
      }
      updateState({ feedPreferences: { ...state.feedPreferences, [actor.id]: preferences } });
      return social.activity(state, actor.id);
    }
    if (route === '/api/feed-activity/read' && method === 'POST') {
      if (body.id !== undefined && typeof body.id !== 'string') fail(400, 'Notificação inválida.');
      const ids = new Set(social.activity(state, actor.id).items.filter(n => !body.id || n.id === body.id).map(n => n.id));
      updateState({ feedNotifications: state.feedNotifications.map(n => ids.has(n.id) ? { ...n, read: true } : n) });
      return social.activity(state, actor.id);
    }
    fail(405, 'Método não permitido.');
  }
  async function handle(req, res, url, auth, send) {
    const route = url.pathname;
    const own = ['/api/feed-activity', '/api/feed-preferences', '/api/feed-activity/read'].includes(route);
    const match = /^\/api\/communities\/([A-Za-z0-9_-]+)\/(posts|reports)(?:\/([A-Za-z0-9_-]+)(?:\/(photo|like|comments|rsvp|status|report|readers|ack))?)?$/.exec(route);
    if (!own && !match) return false;
    const method = req.method;
    const creation = match && match[2] === 'posts' && !match[3] && method === 'POST';
    const body = ['POST', 'PUT'].includes(method) ? await readJson(req, creation ? 2_690_000 : 32_000) : {};
    const actor = auth.current(req)?.account;
    if (!actor) fail(401, 'Entre na sua conta.');
    if (own) { send(res, 200, personal(route, actor, method, body)); return true; }
    const [, groupId, category, id, action] = match;
    const group = communityForMember(state.communities, groupId, actor.id);
    const now = Date.now();
    if (category === 'reports') { send(res, 200, reports(group, actor, id, body, method)); return true; }
    if (!id && method === 'GET') { send(res, 200, social.readFeed(state, group, actor.id, now)); return true; }
    if (creation) {
      const { post, photo, repeated } = social.createPost(state, group, actor, body, now);
      if (!repeated) {
        const topic = { notice: 'notices', service: 'services' }[post.kind];
        const fields = { posts: [post, ...state.posts] };
        if (topic) fields.feedNotifications = notify(group, post, actor.id, topic);
        if (photo) {
          fs.mkdirSync(folder, { recursive: true });
          fs.writeFileSync(photoPath(post), photo.buffer, { flag: 'wx' });
        }
        try { updateState(fields); } catch (error) { discardPhotos([post]); throw error; }
      }
      send(res, repeated ? 200 : 201, social.present(state, post, actor.id, now)); return true;
    }
    const post = state.posts.find(p => p.communityId === groupId && p.id === id);
    if (!social.visible(post, now)) fail(404, 'Publicação indisponível.');
    if (action === 'photo' && method === 'GET') {
      if (!post.photoType || !fs.existsSync(photoPath(post))) fail(404, 'Foto indisponível.');
      send(res, 200, fs.readFileSync(photoPath(post)), post.photoType); return true;
    }
    if (!action && method === 'GET') { send(res, 200, social.present(state, post, actor.id, now)); return true; }
    if (action === 'readers' && method === 'GET') {
      if (!manages(group,actor.id)) fail(403, 'A lista pertence à moderação.');
      if (!post.readRequired) fail(400, 'Este comunicado dispensa confirmação.');
      const members = group.members.map(id => ({name:state.users.find(u => u.id === id)?.name || 'Participante', read:!!post.readBy?.includes(id)}));
      send(res,200,{members}); return true;
    }
    const changed = { ...post };
    let extra = {}, code = 200;
    if (action === 'like' && method === 'PUT') changed.likes = social.setParticipant(post.likes, actor.id, body.active);
    else if (action === 'ack' && method === 'PUT') {
      if (!post.readRequired) fail(400, 'Este comunicado dispensa confirmação.');
      changed.readBy = social.setParticipant(post.readBy, actor.id, true);
    } else if (action === 'rsvp' && method === 'PUT') {
      if (post.kind !== 'event' || Date.parse(post.startsAt) <= now) fail(409, 'As confirmações deste evento estão encerradas.');
      changed.attendees = social.setParticipant(post.attendees, actor.id, body.active);
    } else if (action === 'status' && method === 'PUT') {
      if (post.authorId !== actor.id) fail(403, 'Apenas o autor altera a situação.');
      if (!social.statuses[post.kind]?.includes(body.status)) fail(400, 'Situação inválida.');
      changed.status = body.status;
    } else if (action === 'comments' && method === 'POST') {
      const { comment, repeated } = social.addComment(state, post, actor, body, now);
      if (!repeated) {
        changed.comments = [...(post.comments || []), comment];
        extra.feedNotifications = notify(group, post, actor.id, 'replies', comment.id);
        code = 201;
      }
    } else if (action === 'report' && method === 'POST') {
      const commentId = body.commentId || null;
      const target = commentId ? post.comments?.find(c => c.id === commentId && !c.hidden) : post;
      if (!target) fail(404, 'Conteúdo indisponível.');
      if (target.authorId === actor.id) fail(400, 'Escolha uma publicação ou comentário de outro participante.');
      const reason = social.trimmed(body.reason, 300);
      const duplicate = state.feedReports.some(r => r.postId === id && r.commentId === commentId && r.reporter === actor.id && r.status === 'pending');
      if (!duplicate) updateState({ feedReports: [{ id: randomUUID(), communityId: groupId, postId: id, commentId, reason, reporter: actor.id, status: 'pending', createdAt: new Date(now).toISOString() }, ...state.feedReports] });
      send(res, duplicate ? 200 : 201, { ok: true }); return true;
    } else fail(405, 'Método não permitido.');
    savePost(changed, extra);
    send(res, code, social.present(state, changed, actor.id, now)); return true;
  }
  return { handle, prune, discardPhotos };
}
module.exports = { createSocial };
