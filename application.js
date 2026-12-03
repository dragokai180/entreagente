const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { createAuth } = require('./auth');
const { readJson } = require('./http-json');
const { addCommunity, changes, communityForMember, fail, manages, reconcileGroups, stateFor } = require('./communities');
const { createRecommendation } = require('./community-referrals');
const { publicProfile } = require('./public-profile');
const { types: imageTypes, validImage } = require('./image-format');
const { createCondoStore } = require('./condo-data');
const { createSocial } = require('./social-api');

const {demoGroup,examplePack,sharedExamples}=require('./sample-data');

function send(res, status, data, options = {}, type = 'application/json; charset=utf-8') {
  const contentType = typeof options === 'string' ? options : type;
  const headers = typeof options === 'string' ? {} : options;
  res.writeHead(status, { 'Content-Type': contentType, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(contentType.startsWith('application/json') ? JSON.stringify(data) : data);
}
function createApplication({file,demo=false,DatabaseSync}) {
  const authFile = path.join(path.dirname(file), 'entreagente-auth.json');
  const imageDir = path.join(path.dirname(file), 'entreagente-images');
  const page = path.join(__dirname, 'entreagente_mockup.html');
  const empty = () => ({ users: [], communities: [], invitations: [], professionals: [], recommendations: [], posts: [], feedReports: [], feedNotifications: [], feedPreferences: {}, savedByUser: {} });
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
    condo.syncPeople(snapshot);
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
        if ((after.localProfessionalId || stored?.localProfessionalId) && JSON.stringify(stored) !== JSON.stringify(after)) {
          fail(409, 'Envie a indicação pelo formulário da comunidade.');
        }
      } else if (stored.authorId !== account.id && !manages(community, account.id)) fail(403, 'Você não pode remover esta experiência.');
    }
    const previous = state.recommendations;
    const recommendations = mergeList(previous, base.recommendations, next.recommendations, 'id');
    const id = account.id;
    const saved = mergeMembers(state.savedByUser[id], base.savedByUser?.[id], next.savedByUser?.[id]);
    updateState({ ...updated, recommendations, savedByUser: { ...state.savedByUser, [id]: saved } });
    cleanupImages(previous);
  }
  const imageName = name => /^[0-9a-f-]{36}\.(?:jpg|png|webp)$/.test(name);
  const condo = createCondoStore(path.join(path.dirname(file),'entreagente-condominio.sqlite'),state,DatabaseSync);
  const social = createSocial({ state, updateState, imageDir });
  social.prune();
  const expiryTimer = setInterval(() => {
    try { social.prune(); } catch (error) { console.error('Falha ao limpar stories vencidos', error.message); }
  }, 60_000);
  expiryTimer.unref();
  const auth = createAuth({ file: authFile, state, persistState, cleanupImages, discardFeedPhotos: social.discardPhotos, demo });
  const assets = new Map([['/community-feed.js', 'text/javascript'], ['/social-dialogs.js', 'text/javascript'], ['/feed.css', 'text/css'], ['/condo.css','text/css'], ['/condo-ui.js','text/javascript'], ['/activity-ui.js','text/javascript'], ['/chat-ui.js','text/javascript'], ['/booking-ui.js','text/javascript'], ['/pool-ui.js','text/javascript'], ['/desk-ui.js','text/javascript'], ['/environment.js','text/javascript'], ['/environment.css','text/css']]);
  async function handle(req,res,url) {
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/entreagente_mockup.html')) {
      return send(res, 200, fs.readFileSync(page), 'text/html; charset=utf-8');
    }
    if (req.method === 'GET' && assets.has(url.pathname)) {
      return send(res, 200, fs.readFileSync(path.join(__dirname, url.pathname.slice(1))), assets.get(url.pathname) + '; charset=utf-8');
    }
    if (req.method === 'GET' && url.pathname.startsWith('/p/')) {
      const id = url.pathname.slice(3);
      const profile = state.professionals.find(item => item.id === id);
      return send(res, profile ? 200 : 404, publicProfile(profile,demo ? '/demo/' : '/'), 'text/html; charset=utf-8');
    }
    if (demo && req.method==='POST' && url.pathname==='/api/demo-session') {
      const {profile}=await readJson(req);
      const pack=examplePack(demoGroup,new Date().toISOString());
      if(!['sindica','moradora','prestador','portaria'].includes(profile))fail(400,'Selecione um perfil.');
      return auth.enterDemo(req,res,send,pack.people[profile].id);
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
    try {
      const sampleRoute=/^\/api\/communities\/([\w-]+)\/examples$/.exec(url.pathname);
      if(req.method==='POST' && sampleRoute) {
        await readJson(req);
        const who=auth.current(req)?.account;
        if(!who)fail(401,'Entre na sua conta.');
        const group=communityForMember(state.communities,sampleRoute[1],who.id);
        if(!manages(group,who.id))fail(403,'Apenas a administração deste condomínio pode preencher exemplos.');
        return send(res,200,populate(group,who.id));
      }
      if (await condo.handle(req, res, url, auth, send)) return;
      if (await social.handle(req, res, url, auth, send)) return;
      if (req.method === 'POST' && url.pathname === '/api/communities') {
        const body = await readJson(req);
        const actor = auth.current(req)?.account;
        if (!actor) fail(401, 'Entre na sua conta.');
        const communities = [...state.communities];
        const community = addCommunity(communities, actor, body.name);
        updateState({ communities });
        return send(res, 201, community);
      }
      if (req.method === 'POST' && url.pathname === '/api/recommendations') {
        const body = await readJson(req);
        const actor = auth.current(req)?.account;
        if (!actor) fail(401, 'Entre na sua conta.');
        const { row, created } = createRecommendation(state, actor, body,
          id => imageName(id) && fs.existsSync(path.join(imageDir, id)));
        if (created) updateState({ recommendations: [row, ...state.recommendations] });
        return send(res, created ? 201 : 200, row);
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
  }
  function populate(group,presenter) {
    const prior=state.samplePacks?.[group.id];
    if(prior?.complete)return {community:group.name,id:group.id,created:false};
    const stamp=prior?.createdAt || new Date().toISOString();
    const pack=examplePack(group.id,stamp);
    const setMark=complete=>({...state.samplePacks,[group.id]:{createdAt:stamp,complete}});
    updateState({...sharedExamples(state,group,pack,demo),samplePacks:setMark(false)});
    condo.populate(pack,presenter,demo);
    updateState({samplePacks:setMark(true)});
    return {community:group.name,id:group.id,created:true};
  }
  if(demo){
    const pack=examplePack(demoGroup,new Date().toISOString());
    auth.prepareDemoAccounts(pack.people);
    let group=state.communities.find(g=>g.id===demoGroup);
    if(!group){
      const communities=[...state.communities];
      group=addCommunity(communities,pack.people.sindica,'Residencial Ipê Amarelo',demoGroup);
      updateState({communities});
    }
    populate(group,pack.people.sindica.id);
  }
  return {handle,close(){clearInterval(expiryTimer);condo.close();}};
}
module.exports={createApplication,send};
