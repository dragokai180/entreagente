const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { createAuth } = require('./auth');
const { readJson } = require('./http-json');
const { addCommunity, changes, communityForMember, fail, manages, reconcileGroups, stateFor } = require('./communities');
const { publicProfile } = require('./public-profile');

const host = process.env.HOST || '0.0.0.0';
const port = Number(process.env.PORT || 3000);
const root = __dirname;
const file = process.env.DATA_FILE ? path.resolve(process.env.DATA_FILE) : path.join(root, 'entreagente-data.json');
const authFile = path.join(path.dirname(file), 'entreagente-auth.json');
const imageDir = path.join(path.dirname(file), 'entreagente-images');
const page = path.join(root, 'entreagente_mockup.html');
const empty = () => ({ users: [], communities: [], invitations: [], professionals: [], recommendations: [], posts: [], savedByUser: {} });
let state;
try { state = { ...empty(), ...JSON.parse(fs.readFileSync(file, 'utf8')) }; }
catch (error) {
  if (error.code !== 'ENOENT') throw error;
  state = empty();
}

const byId = (items, key) => new Map((Array.isArray(items) ? items : []).map(item => [item[key], item]));
function mergeList(current, base, next, key) {
  const output = byId(current, key), old = byId(base, key), incoming = byId(next, key);
  for (const [id, item] of incoming) {
    if (!old.has(id) || JSON.stringify(old.get(id)) !== JSON.stringify(item)) output.set(id, item);
  }
  for (const id of old.keys()) if (!incoming.has(id)) output.delete(id);
  return [...output.values()];
}
function mergeMembers(current, base, next) {
  const result = new Set(current || []);
  for (const item of next || []) if (!(base || []).includes(item)) result.add(item);
  for (const item of base || []) if (!(next || []).includes(item)) result.delete(item);
  return [...result];
}
function persistState(snapshot = state) {
  const temporary = file + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(snapshot, null, 2));
  fs.renameSync(temporary, file);
}
function updateState(fields) {
  persistState({ ...state, ...fields });
  Object.assign(state, fields);
}
function cleanupImages(previousRows) {
  const previousImages = new Set(previousRows.map(item => item.imageId).filter(Boolean));
  const currentImages = new Set(state.recommendations.map(item => item.imageId).filter(Boolean));
  for (const id of previousImages) if (!currentImages.has(id) && imageName(id)) fs.rmSync(path.join(imageDir, id), { force: true });
}
function sync(base, next, account) {
  const updated = reconcileGroups(state, base, next, account);
  for (const { id, after } of changes(base.recommendations, next.recommendations)) {
    const stored = state.recommendations.find(row => row.id === id);
    if (!stored && !after) continue;
    const community = communityForMember(updated.communities, (stored || after).communityId, account.id);
    if (after) {
      if (after.authorId !== account.id || (stored && (stored.authorId !== account.id || stored.communityId !== after.communityId))) fail(403, 'A experiência pertence ao autor.');
    } else if (stored.authorId !== account.id && !manages(community, account.id)) fail(403, 'Você não pode remover esta experiência.');
  }
  const previous = state.recommendations;
  const recommendations = mergeList(previous, base.recommendations, next.recommendations, 'id');
  const id = account.id;
  const saved = mergeMembers(state.savedByUser[id], base.savedByUser?.[id], next.savedByUser?.[id]);
  updateState({ ...updated, recommendations, savedByUser: { ...state.savedByUser, [id]: saved } });
  cleanupImages(previous);
}
const imageTypes = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const imageName = name => /^[0-9a-f-]{36}\.(?:jpg|png|webp)$/.test(name);
function validImage(buffer, type) {
  if (type === 'image/png') return buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
  if (type === 'image/jpeg') return buffer.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'));
  if (type === 'image/webp') return buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
  return false;
}
function send(res, status, data, options = {}, type = 'application/json; charset=utf-8') {
  const contentType = typeof options === 'string' ? options : type;
  const headers = typeof options === 'string' ? {} : options;
  res.writeHead(status, { 'Content-Type': contentType, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(contentType.startsWith('application/json') ? JSON.stringify(data) : data);
}
const auth = createAuth({ file: authFile, state, persistState, cleanupImages });
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/entreagente_mockup.html')) {
    return send(res, 200, fs.readFileSync(page), 'text/html; charset=utf-8');
  }
  if (req.method === 'GET' && url.pathname === '/community-feed.js') {
    return send(res, 200, fs.readFileSync(path.join(root, 'community-feed.js')), 'text/javascript; charset=utf-8');
  }
  if (req.method === 'GET' && url.pathname.startsWith('/p/')) {
    const id = url.pathname.slice(3);
    const profile = state.professionals.find(item => item.id === id);
    return send(res, profile ? 200 : 404, publicProfile(profile), 'text/html; charset=utf-8');
  }
  if (await auth.handle(req, res, url, send)) return;
  const session = auth.current(req);
  if (!session) return send(res, 401, { error: 'Entre na sua conta.' });
  if (req.method === 'GET' && url.pathname === '/api/state') return send(res, 200, stateFor(state, session.account));
  if (req.method === 'GET' && url.pathname.startsWith('/api/images/')) {
    const id = url.pathname.slice('/api/images/'.length);
    if (!imageName(id)) return send(res, 404, { error: 'Imagem não encontrada' });
    try {
      const ext = id.slice(id.lastIndexOf('.') + 1);
      return send(res, 200, fs.readFileSync(path.join(imageDir, id)), { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[ext]);
    } catch (error) {
      if (error.code === 'ENOENT') return send(res, 404, { error: 'Imagem não encontrada' });
      return send(res, 500, { error: 'Falha ao ler imagem' });
    }
  }
  if (req.method === 'POST' && url.pathname === '/api/images') {
    const type = req.headers['content-type']?.split(';')[0];
    if (!imageTypes[type]) return send(res, 415, { error: 'Use uma imagem JPG, PNG ou WebP' });
    const chunks = [];
    let size = 0, tooLarge = false;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > 2_000_000) tooLarge = true;
      else if (!tooLarge) chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) return send(res, 413, { error: 'Imagem maior que 2 MB' });
      const image = Buffer.concat(chunks);
      if (!validImage(image, type)) return send(res, 400, { error: 'Arquivo de imagem inválido' });
      try {
        const id = randomUUID() + '.' + imageTypes[type];
        fs.mkdirSync(imageDir, { recursive: true });
        fs.writeFileSync(path.join(imageDir, id), image, { flag: 'wx' });
        send(res, 201, { id, url: '/api/images/' + id });
      } catch { send(res, 500, { error: 'Falha ao guardar imagem' }); }
    });
    return;
  }
  const postsRoute = /^\/api\/communities\/([A-Za-z0-9_-]+)\/posts$/.exec(url.pathname);
  try {
    if (req.method === 'POST' && url.pathname === '/api/communities') {
      const body = await readJson(req);
      const actor = auth.current(req)?.account;
      if (!actor) fail(401, 'Entre na sua conta.');
      const communities = [...state.communities];
      const community = addCommunity(communities, actor, body.name);
      updateState({ communities });
      return send(res, 201, community);
    }
    if (postsRoute && ['GET', 'POST'].includes(req.method)) {
      const body = req.method === 'POST' ? await readJson(req) : null;
      const actor = auth.current(req)?.account;
      if (!actor) fail(401, 'Entre na sua conta.');
      const group = communityForMember(state.communities, postsRoute[1], actor.id);
      const present = post => {
        const author = state.users.find(item => item.id === post.authorId);
        return { id: post.id, text: post.text, createdAt: post.createdAt, authorName: author?.name || 'Participante', authorRole: author?.role };
      };
      if (!body) return send(res, 200, { posts: state.posts.filter(post => post.communityId === group.id).map(present) });
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (!text || text.length > 1000) fail(400, 'Escreva uma publicação de até 1.000 caracteres.');
      if (typeof body.requestId !== 'string' || !/^[A-Za-z0-9_-]{8,80}$/.test(body.requestId)) fail(400, 'Identificador de publicação inválido.');
      const existing = state.posts.find(post => post.requestId === body.requestId && post.communityId === group.id && post.authorId === actor.id);
      if (existing) {
        if (existing.text !== text) fail(409, 'Este envio já foi usado para outra publicação.');
        return send(res, 200, present(existing));
      }
      const post = { id: randomUUID(), communityId: group.id, authorId: actor.id, requestId: body.requestId, text, createdAt: new Date().toISOString() };
      updateState({ posts: [post, ...state.posts] });
      return send(res, 201, present(post));
    }
    if (req.method === 'POST' && url.pathname === '/api/sync') {
      const payload = await readJson(req, 1_000_000);
      if (!payload.base || !payload.next || !Array.isArray(payload.next.communities) || !Array.isArray(payload.next.professionals) || !Array.isArray(payload.next.users)) fail(400, 'Cliente desatualizado ou dados inválidos.');
      const actor = auth.current(req)?.account;
      if (!actor) fail(401, 'Entre na sua conta.');
      sync(payload.base, payload.next, actor);
      return send(res, 200, stateFor(state, actor));
    }
  } catch (error) {
    return send(res, error.status || 500, { error: error.status ? error.message : 'Falha ao salvar ou consultar os dados.' });
  }
  send(res, 404, { error: 'Não encontrado' });
}).listen(port, host, () => console.log('entreagente disponível em http://' + host + ':' + port));
