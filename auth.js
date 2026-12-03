const { removeAccount } = require('./social-model');
const { readJson } = require('./http-json');
const fs = require('node:fs');
const { randomBytes, randomUUID, createHash, scryptSync, timingSafeEqual } = require('node:crypto');

const sessionAge = 30 * 24 * 60 * 60 * 1000;
const categories = ['Elétrica', 'Hidráulica', 'Limpeza', 'Pintura', 'Reparos', 'Climatização'];

const loginKey = value => typeof value === 'string' ? value.trim().toLowerCase() : '';

const roles = ['resident', 'moderator', 'professional'];

function cleanPhone(value) {
  if (typeof value !== 'string' || value.length > 25 || !/^\+?[0-9() .-]+$/.test(value.trim())) return '';
  const digits = value.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) return '';
  return (value.trim().startsWith('+') ? '+' : '') + digits;
}

function professionalDetails(body, email, phone, prior = {}) {
  const category = String(body.category || '');
  const contact = phone || prior.contact || '';
  const about = String(body.about || '').trim();
  if (!categories.includes(category) || about.length < 10 || about.length > 300) {
    throw Object.assign(new Error('Preencha os dados do profissional.'), { status: 400 });
  }
  return { category, contact, email, phone, about };
}

function indexAccounts(accounts) {
  const byId = new Map();
  const idByEmail = new Map();
  for (const account of accounts) {
    const email = loginKey(account.email);
    if (!account.id || !email || byId.has(account.id) || idByEmail.has(email)) {
      throw new Error('O arquivo de contas contém IDs ou e-mails ausentes ou duplicados.');
    }
    byId.set(account.id, account);
    idByEmail.set(email, account.id);
  }
  return { byId, idByEmail };
}

function createAuth({ file, state, persistState, cleanupImages, discardFeedPhotos, demo=false }) {
  const cookieName = demo ? 'entreagente_demo_session' : 'entreagente_session';
  const cookiePath = demo ? '/demo/' : '/';
  let auth;
  try { auth = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    auth = { accounts: [], sessions: [] };
  }
  if (!Array.isArray(auth.accounts) || !Array.isArray(auth.sessions)) throw new Error('Arquivo de contas inválido');

  let index = indexAccounts(auth.accounts);
  const save = (accounts, sessions) => {
    const updated = { ...auth, accounts, sessions };
    const nextIndex = accounts === auth.accounts ? index : indexAccounts(accounts);
    const temp = file + '.tmp';
    fs.writeFileSync(temp, JSON.stringify(updated, null, 2));
    fs.renameSync(temp, file);
    auth = updated;
    index = nextIndex;
  };
  // A versão anterior guardava moderação apenas dentro de cada comunidade.
  const legacy = auth.accounts.filter(item => !Object.hasOwn(item, 'phone'));
  if (legacy.length) {
    const managers = new Set(state.communities.flatMap(group => [group.creatorId, ...(group.moderators || [])]));
    const accounts = auth.accounts.map(item => {
      if (Object.hasOwn(item, 'phone')) return item;
      const profile = state.professionals.find(p => p.ownerId === item.id);
      const role = item.role === 'resident' && managers.has(item.id) ? 'moderator' : item.role;
      return { ...item, role, phone: cleanPhone(profile?.contact) };
    });
    save(accounts, auth.sessions);
  }
  let sharedChanged = false;
  for (const profile of state.professionals) {
    const prior = String(profile.contact || '').trim();
    const phone = cleanPhone(prior);
    if (!profile.phone && phone) { profile.phone = phone; sharedChanged = true; }
    if (!profile.email && prior.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(prior)) {
      profile.email = loginKey(prior);
      sharedChanged = true;
    }
  }
  for (const user of state.users) {
    const stored = index.byId.get(user.id);
    if (stored && user.role !== stored.role) { user.role = stored.role; sharedChanged = true; }
  }
  if (sharedChanged) persistState();
  const hashToken = token => createHash('sha256').update(token).digest('hex');
  const validEmail = email => email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  const validPassword = password => typeof password === 'string' && password.length >= 8 && password.length <= 128;
  const passwordHash = (password, salt) => scryptSync(password, salt, 64).toString('hex');
  const checkPassword = (account, password) => {
    if (typeof password !== 'string') return false;
    const actual = Buffer.from(passwordHash(password, account.salt), 'hex');
    const expected = Buffer.from(account.passwordHash, 'hex');
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  };
  const cookie = (req, token, maxAge) => `${cookieName}=${token}; Path=${cookiePath}; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${req.socket.encrypted ? '; Secure' : ''}`;
  const view = account => {
    const professional = state.professionals.find(item => item.ownerId === account.id);
    return { id: account.id, name: account.name, email: account.email, phone: account.phone, role: account.role,
      ...(professional ? { professionalId: professional.id, category: professional.category, contact: professional.contact, about: professional.about } : {}) };
  };
  function current(req) {
    const token = (req.headers.cookie || '').split(';').map(item=>item.trim()).find(item=>item.startsWith(cookieName+'='))?.slice(cookieName.length+1);
    if (!token) return null;
    const tokenHash = hashToken(token);
    const session = auth.sessions.find(item => item.tokenHash === tokenHash && item.expires > Date.now());
    const account = session && index.byId.get(session.accountId);
    return account ? { account, tokenHash } : null;
  }
  const issueSession = (req, res, account, send, accounts = auth.accounts) => {
    const token = randomBytes(32).toString('hex');
    const sessions = auth.sessions.filter(item => item.expires > Date.now());
    sessions.push({ tokenHash: hashToken(token), accountId: account.id, expires: Date.now() + sessionAge });
    save(accounts, sessions);
    send(res, 200, view(account), { 'Set-Cookie': cookie(req, token, Math.floor(sessionAge / 1000)) });
  };

  async function handle(req, res, url, send) {
    const route = url.pathname;
    if (!['/api/register', '/api/login', '/api/logout', '/api/me'].includes(route)) return false;
    try {
      if (req.method === 'POST' && route === '/api/register') {
        const body = await readJson(req);
        const name = String(body.name || '').trim(), email = loginKey(body.email), password = body.password;
        const role = body.role;
        const phone = cleanPhone(body.phone);
        if (!roles.includes(role)) return send(res, 400, { error: 'Escolha o tipo de conta.' }), true;
        if (!phone) return send(res, 400, { error: 'Informe um celular válido com DDD.' }), true;
        if (name.length < 2 || name.length > 80 || !validEmail(email) || !validPassword(password)) return send(res, 400, { error: 'Informe nome, email válido e senha de 8 a 128 caracteres.' }), true;
        if (index.idByEmail.has(email)) return send(res, 409, { error: 'Este email já está cadastrado.' }), true;
        const details = role === 'professional' ? professionalDetails(body, email, phone) : null;
        const salt = randomBytes(16).toString('hex');
        const account = { id: randomUUID(), name, email, phone, role, salt, passwordHash: passwordHash(password, salt) };
        state.users.push({ id: account.id, name, role });
        if (details) state.professionals.push({ id: randomUUID(), ownerId: account.id, name, ...details });
        persistState();
        issueSession(req, res, account, send, [...auth.accounts, account]);
        return true;
      }
      if (req.method === 'POST' && route === '/api/login') {
        const body = await readJson(req);
        const key = loginKey(body.identifier ?? body.email);
        const account = index.byId.get(key.includes('@') ? index.idByEmail.get(key) : key);
        if (!account || !checkPassword(account, body.password)) return send(res, 401, { error: 'Confira seu e-mail ou ID e a senha.' }), true;
        issueSession(req, res, account, send);
        return true;
      }
      const body = route === '/api/me' && ['PATCH', 'DELETE'].includes(req.method) ? await readJson(req) : null;
      const session = current(req);
      if (!session) return send(res, 401, { error: 'Entre na sua conta.' }), true;
      const { account, tokenHash } = session;
      if (req.method === 'GET' && route === '/api/me') return send(res, 200, view(account)), true;
      if (req.method === 'POST' && route === '/api/logout') {
        save(auth.accounts, auth.sessions.filter(item => item.tokenHash !== tokenHash));
        send(res, 200, { ok: true }, { 'Set-Cookie': cookie(req, '', 0) });
        return true;
      }
      if (req.method === 'PATCH' && route === '/api/me') {
        if (!checkPassword(account, body.currentPassword)) return send(res, 403, { error: 'Senha atual incorreta.' }), true;
        const name = String(body.name || '').trim(), email = loginKey(body.email);
        if (name.length < 2 || name.length > 80 || !validEmail(email)) return send(res, 400, { error: 'Informe nome e email válidos.' }), true;
        const ownerId = index.idByEmail.get(email);
        if (ownerId && ownerId !== account.id) return send(res, 409, { error: 'Este email já está cadastrado.' }), true;
        if (body.newPassword && !validPassword(body.newPassword)) return send(res, 400, { error: 'A nova senha deve ter de 8 a 128 caracteres.' }), true;
        const role = body.professional === true && account.role === 'resident' ? 'professional' : account.role;
        const phone = body.phone === undefined ? account.phone : cleanPhone(body.phone);
        if (!phone && (body.phone || account.phone || role !== account.role)) return send(res, 400, { error: 'Informe um celular válido com DDD.' }), true;
        if (role === 'professional') {
          const professional = state.professionals.find(item => item.ownerId === account.id);
          const details = professionalDetails(body, email, phone, professional);
          if (professional) {
            Object.assign(professional, { name, ...details });
            for (const row of state.recommendations.filter(item => item.professionalId === professional.id)) {
              Object.assign(row, { name, category: details.category, contact: details.contact });
            }
          } else {
            state.professionals.push({ id: randomUUID(), ownerId: account.id, name, ...details });
          }
        }
        const updated = { ...account, name, email, phone, role };
        let sessions = auth.sessions;
        if (body.newPassword) {
          updated.salt = randomBytes(16).toString('hex');
          updated.passwordHash = passwordHash(body.newPassword, updated.salt);
          sessions = sessions.filter(item => item.accountId !== account.id || item.tokenHash === tokenHash);
        }
        const user = state.users.find(item => item.id === account.id);
        if (user) Object.assign(user, { name, role });
        for (const invitation of state.invitations) {
          if (loginKey(invitation.email) === loginKey(account.email)) invitation.email = email;
          if (invitation.senderId === account.id) invitation.sender = name;
        }
        for (const row of state.recommendations.filter(item => item.authorId === account.id)) row.author = name;
        persistState();
        save(auth.accounts.map(item => item.id === account.id ? updated : item), sessions);
        send(res, 200, view(updated));
        return true;
      }
      if (req.method === 'DELETE' && route === '/api/me') {
        if (!checkPassword(account, body.password)) return send(res, 403, { error: 'Senha incorreta.' }), true;
        const previous = state.recommendations.slice();
        const ownedCommunities = new Set(state.communities.filter(item => item.creatorId === account.id).map(item => item.id));
        const ownedProfessionals = new Set(state.professionals.filter(item => item.ownerId === account.id).map(item => item.id));
        state.users = state.users.filter(item => item.id !== account.id);
        state.professionals = state.professionals.filter(item => item.ownerId !== account.id);
        state.communities = state.communities.filter(item => !ownedCommunities.has(item.id));
        for (const community of state.communities) {
          community.members = community.members.filter(id => id !== account.id);
          community.moderators = (community.moderators || []).filter(id => id !== account.id);
        }
        state.invitations = state.invitations.filter(item => item.email !== account.email && item.senderId !== account.id && !ownedCommunities.has(item.communityId));
        state.recommendations = state.recommendations.filter(item => item.authorId !== account.id && !ownedCommunities.has(item.communityId) && !ownedProfessionals.has(item.professionalId));
        const removedPosts = removeAccount(state, account.id, ownedCommunities);
        delete state.savedByUser[account.id];
        for (const [userId, keys] of Object.entries(state.savedByUser)) {
          state.savedByUser[userId] = keys.filter(key => ![...ownedCommunities].some(id => key.startsWith(id + ':')) && ![...ownedProfessionals].some(id => key.endsWith(':' + id)));
        }
        cleanupImages(previous);
        persistState();
        save(auth.accounts.filter(item => item.id !== account.id),
          auth.sessions.filter(item => item.accountId !== account.id));
        discardFeedPhotos(removedPosts);
        send(res, 200, { ok: true }, { 'Set-Cookie': cookie(req, '', 0) });
        return true;
      }
      send(res, 405, { error: 'Método não permitido' });
      return true;
    } catch (error) {
      send(res, error.status || 500, { error: error.message || 'Falha no servidor' });
      return true;
    }
  }
  const accountIdFor = identifier => index.byId.has(identifier) ? identifier : index.idByEmail.get(loginKey(identifier));
  function prepareDemoAccounts(people) {
    if(!demo)throw new Error('Ambiente inválido.');
    const missing=Object.entries(people).filter(([,p])=>!index.byId.has(p.id)).map(([tag,p])=>{
      const salt=randomBytes(16).toString('hex');
      return {id:p.id,name:p.name,role:p.role,email:tag+'@entreagente.example',phone:'',
        salt,passwordHash:passwordHash(randomBytes(32).toString('hex'),salt)};
    });
    if(missing.length)save([...auth.accounts,...missing],auth.sessions);
  }
  function enterDemo(req,res,send,id) {
    const actor=demo && index.byId.get(id);
    if(!actor)throw Object.assign(new Error('Perfil de demonstração indisponível.'),{status:404});
    issueSession(req,res,actor,send);
  }
  return { current, handle, view, accountIdFor, prepareDemoAccounts, enterDemo };
}

module.exports = { createAuth, categories, cleanPhone };
