const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');

const freePort = () => new Promise((resolve, reject) => {
  const socket = net.createServer();
  socket.listen(0, '127.0.0.1', () => { const port = socket.address().port; socket.close(() => resolve(port)); });
  socket.on('error', reject);
});

async function startServer(folder) {
  const port = await freePort();
  const child = spawn(process.execPath, ['server.js'], {
    cwd: __dirname,
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), DATA_FILE: path.join(folder, 'data.json') },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { output += chunk; });
  const stopped = new Promise(resolve => child.once('close', resolve));
  const close = async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await stopped;
  };
  const url = 'http://127.0.0.1:' + port;
  const json = async (route, method, body, cookie = '') => fetch(url + route, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  for (let i = 0; i < 60; i++) {
    try {
      const response = await fetch(url + '/');
      await response.text();
      if (response.ok) return { url, json, close };
    } catch { /* O servidor pode ainda estar iniciando. */ }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  await close();
  throw new Error('O servidor não iniciou. ' + output);
}

test('contas, profissionais, convites, imagens e exclusão sincronizam no servidor', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'entreagente-test-'));
  const { url, json, close } = await startServer(folder);
  const state = async cookie => (await (await json('/api/state', 'GET', undefined, cookie)).json());
  const sync = async (cookie, base, next) => {
    const response = await json('/api/sync', 'POST', { base, next }, cookie);
    assert.equal(response.status, 200);
    return response.json();
  };
  const register = async body => {
    const response = await json('/api/register', 'POST', body);
    assert.equal(response.status, 200);
    return { user: await response.json(), cookie: response.headers.get('set-cookie').split(';')[0] };
  };
  try {
    assert.equal((await json('/api/state', 'GET')).status, 401);

    const ana = await register({ role: 'moderator', phone: '21900000001', name: 'Ana', email: 'ana@example.com', password: 'senha-ana-123' });
    assert.equal((await json('/api/login', 'POST', { email: 'ana@example.com', password: 'errada' })).status, 401);
    assert.equal((await json('/api/register', 'POST', { role: 'resident', phone: '21900000002', name: 'Outra', email: 'ANA@example.com', password: 'outra-senha' })).status, 409);
    const bia = await register({ role: 'resident', phone: '21900000003', name: 'Bia', email: 'bia@example.com', password: 'senha-bia-123' });
    const jose = await register({ role: 'professional', name: 'José Wilson', email: 'jose@example.com', password: 'senha-jose-123',
      category: 'Reparos', phone: '21900000004', about: 'Pequenos reparos em casa' });
    assert.equal(jose.user.role, 'professional');
    const catalog = await state(ana.cookie);
    assert.equal(catalog.professionals[0].name, 'José Wilson');
    assert.equal(catalog.users.length, 3);
    assert.doesNotMatch(JSON.stringify(catalog), /senha-ana-123|passwordHash|salt/);
    const professionalEdit = await json('/api/me', 'PATCH', { name: 'José Wilson', email: 'jose@example.com', currentPassword: 'senha-jose-123', category: 'Reparos', phone: '21900000005', about: 'Reparos e manutenção residencial' }, jose.cookie);
    assert.equal(professionalEdit.status, 200);
    assert.equal((await state(ana.cookie)).professionals[0].phone, '21900000005');
    const authFile = fs.readFileSync(path.join(folder, 'entreagente-auth.json'), 'utf8');
    assert.doesNotMatch(authFile, /senha-ana-123|senha-bia-123|senha-jose-123/);

    const base = await state(ana.cookie), next = structuredClone(base);
    next.users.push({ id: 'forged', name: 'Falso' });
    next.communities.push({ id: 'c1', name: 'Edifício', creatorId: ana.user.id, members: [ana.user.id], moderators: [] });
    next.invitations.push({ id: 'i1', communityId: 'c1', email: 'bia@example.com', sender: 'Ana', senderId: ana.user.id, status: 'pending' });
    await sync(ana.cookie, base, next);
    assert.equal((await state(bia.cookie)).users.some(item => item.id === 'forged'), false);
    assert.equal((await state(bia.cookie)).invitations[0].email, 'bia@example.com');
    assert.equal((await state(jose.cookie)).invitations.length, 0, 'convite privado ao destinatário e remetente');
    const acceptedBase = await state(bia.cookie), accepted = structuredClone(acceptedBase);
    accepted.invitations[0].status = 'accepted';
    accepted.communities[0].members.push(bia.user.id);
    await sync(bia.cookie, acceptedBase, accepted);
    assert.deepEqual((await state(ana.cookie)).communities[0].members, [ana.user.id, bia.user.id]);

    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9N9QAAAABJRU5ErkJggg==', 'base64');
    const upload = await fetch(url + '/api/images', { method: 'POST', headers: { 'Content-Type': 'image/png', Cookie: bia.cookie }, body: png });
    assert.equal(upload.status, 201);
    const { id: imageId } = await upload.json();
    assert.equal((await fetch(url + '/api/images/' + imageId, { headers: { Cookie: bia.cookie } })).status, 200);
    const reviewBase = await state(bia.cookie), reviewed = structuredClone(reviewBase);
    reviewed.recommendations.push({ id: 'r1', professionalId: reviewBase.professionals[0].id, communityId: 'c1', name: 'José Wilson',
      category: 'Reparos', author: 'Bia', authorId: bia.user.id, service: 'Conserto', description: 'Fez um bom serviço', rating: 5, recommend: true, imageId });
    await sync(bia.cookie, reviewBase, reviewed);
    assert.equal((await state(ana.cookie)).recommendations.length, 1);

    assert.equal((await json('/api/me', 'PATCH', { name: 'Ana Maria', email: 'ana.nova@example.com', currentPassword: 'errada' }, ana.cookie)).status, 403);
    const changed = await json('/api/me', 'PATCH', { name: 'Ana Maria', email: 'ana.nova@example.com', currentPassword: 'senha-ana-123', newPassword: 'senha-nova-123' }, ana.cookie);
    assert.equal(changed.status, 200);
    assert.equal((await changed.json()).email, 'ana.nova@example.com');
    assert.equal((await json('/api/login', 'POST', { email: 'ana@example.com', password: 'senha-ana-123' })).status, 401);
    assert.equal((await json('/api/login', 'POST', { email: 'ana.nova@example.com', password: 'senha-nova-123' })).status, 200);
    assert.equal((await state(ana.cookie)).users.find(item => item.id === ana.user.id).name, 'Ana Maria');

    assert.equal((await json('/api/me', 'DELETE', { password: 'errada' }, bia.cookie)).status, 403);
    assert.equal((await json('/api/me', 'DELETE', { password: 'senha-bia-123' }, bia.cookie)).status, 200);
    assert.equal((await json('/api/me', 'GET', undefined, bia.cookie)).status, 401);
    for (const identifier of [bia.user.id, 'bia@example.com']) {
      assert.equal((await json('/api/login', 'POST', { identifier, password: 'senha-bia-123' })).status, 401);
    }
    assert.equal((await state(ana.cookie)).recommendations.length, 0);
    assert.equal((await fetch(url + '/api/images/' + imageId, { headers: { Cookie: ana.cookie } })).status, 404);
    assert.equal((await state(ana.cookie)).communities[0].members.length, 1);
    assert.equal((await json('/api/me', 'DELETE', { password: 'senha-nova-123' }, ana.cookie)).status, 200);
    assert.equal((await state(jose.cookie)).communities.length, 0);
    const newBia = await register({ role: 'resident', phone: '21900000006', name: 'Beatriz', email: 'bia@example.com', password: 'outra-senha-bia' });
    assert.notEqual(newBia.user.id, bia.user.id);
  } finally {
    await close();
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('e-mail e ID identificam o mesmo prestador após editar a conta e reiniciar o servidor', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'entreagente-test-'));
  let server = await startServer(folder);
  try {
    const password = 'senha-de-teste';
    const original = { name: 'José', email: ' Jose@Example.com ', password, role: 'professional',
      category: 'Reparos', phone: '(21) 90000-0007', about: 'Manutenção residencial' };
    const signup = await server.json('/api/register', 'POST', original);
    assert.equal(signup.status, 200);
    const account = await signup.json();
    const sessionCookie = signup.headers.get('set-cookie').split(';')[0];
    const catalog = async () => (await (await server.json('/api/state', 'GET', undefined, sessionCookie)).json()).professionals;
    const [profile] = await catalog();
    assert.equal(profile.ownerId, account.id);
    assert.notEqual(profile.id, account.id);
    const login = identifier => server.json('/api/login', 'POST', { identifier, password });
    assert.equal((await (await login(account.id)).json()).id, account.id);
    assert.equal((await server.json('/api/login', 'POST', { identifier: account.id, password: 'incorreta' })).status, 401);

    const changes = { name: 'José Silva', email: 'agenda@example.com', currentPassword: password,
      category: 'Elétrica', phone: '21900000008', about: 'Instalação de luminárias' };
    const another = await server.json('/api/register', 'POST', { role: 'resident', phone: '21900000009', name: 'José', email: 'vizinho@example.com', password });
    assert.equal(another.status, 200);
    assert.equal((await server.json('/api/me', 'PATCH', { ...changes, email: 'VIZINHO@example.com' }, sessionCookie)).status, 409);
    const edited = await server.json('/api/me', 'PATCH', changes, sessionCookie);
    assert.equal(edited.status, 200);
    assert.equal((await edited.json()).id, account.id);
    assert.equal((await login(original.email)).status, 401);
    await server.close();
    server = await startServer(folder);

    for (const identifier of [' AGENDA@example.com ', account.id.toUpperCase()]) {
      const response = await login(identifier);
      assert.equal(response.status, 200);
      const me = await response.json();
      assert.equal(me.id, account.id);
      assert.equal(me.role, 'professional');
      assert.equal(me.email, changes.email);
      assert.equal(me.about, changes.about);
    }
    assert.equal((await login(original.email)).status, 401);
    assert.deepEqual(await catalog(), [{ id: profile.id, ownerId: account.id, name: changes.name,
      category: changes.category, email: changes.email, phone: changes.phone, contact: changes.phone, about: changes.about }]);
  } finally {
    await server.close();
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('morador pode criar seu perfil profissional com a conta existente uma única vez', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'entreagente-test-'));
  const { json, close } = await startServer(folder);
  try {
    const password = 'senha-de-teste';
    const signup = await json('/api/register', 'POST', { role: 'resident', phone: '21900000010', name: 'Rita', email: 'rita@example.com', password });
    assert.equal(signup.status, 200);
    const original = await signup.json();
    assert.equal(original.role, 'resident');
    const cookie = signup.headers.get('set-cookie').split(';')[0];
    const form = { name: original.name, email: original.email, professional: true,
      currentPassword: password, category: 'Pintura', phone: '21900000011', about: 'Pintura de interiores' };
    assert.equal((await json('/api/me', 'PATCH', { ...form, currentPassword: 'incorreta' }, cookie)).status, 403);
    assert.equal((await json('/api/me', 'PATCH', { ...form, category: '' }, cookie)).status, 400);
    assert.equal((await (await json('/api/me', 'GET', undefined, cookie)).json()).role, 'resident');
    for (let i = 0; i < 2; i++) {
      const saved = await json('/api/me', 'PATCH', form, cookie);
      assert.equal(saved.status, 200);
      const me = await saved.json();
      assert.equal(me.id, original.id);
      assert.equal(me.role, 'professional');
      assert.equal(me.about, form.about);
    }
    const state = await (await json('/api/state', 'GET', undefined, cookie)).json();
    assert.equal(state.professionals.length, 1);
    assert.equal(state.professionals[0].ownerId, original.id);
    assert.equal(state.users[0].role, 'professional');
  } finally {
    await close();
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

async function setupProfiles(t) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'entreagente-perfis-'));
  const server = await startServer(folder);
  t.after(async () => { await server.close(); fs.rmSync(folder, { recursive: true, force: true }); });
  const password = 'Senha-local-123';
  async function register(role, name) {
    const email = name.toLowerCase() + '@example.test';
    const body = { role, name, email, password, phone: '+55 (21) 90000-0012' };
    if (role === 'professional') Object.assign(body, { category: 'Pintura', about: 'Pintura residencial por agendamento' });
    const res = await server.json('/api/register', 'POST', body);
    assert.equal(res.status, 200);
    const me = await res.json();
    assert.equal(me.role, role);
    assert.equal(me.phone, '+5521900000012');
    return { me, cookie: res.headers.get('set-cookie').split(';')[0] };
  }
  const state = async user => (await (await server.json('/api/state', 'GET', undefined, user.cookie)).json());
  async function change(user, edit) {
    const base = await state(user), next = structuredClone(base);
    edit(next);
    return server.json('/api/sync', 'POST', { base, next }, user.cookie);
  }
  async function join(manager, guest, groupId) {
    const id = 'convite-' + guest.me.id + '-' + groupId;
    assert.equal((await change(manager, data => data.invitations.push({ id, email: guest.me.email, communityId: groupId, status: 'pending' }))).status, 200);
    assert.equal((await change(guest, data => { data.invitations.find(i => i.id === id).status = 'accepted'; })).status, 200);
  }
  return { ...server, folder, register, state, change, join, password };
}

test('cadastro exige papel e celular e só moderadores criam comunidades', async t => {
  const { json, register, change, state } = await setupProfiles(t);
  const fields = { name: 'Pessoa', password: 'Senha-local-123', email: 'pessoa@example.test', phone: '21900000000' };
  for (const invalid of [{ role: 'outro' }, { role: 'resident', phone: '1234' }, { role: 'moderator', phone: 'do portão' }, { role: 'professional', phone: '' }]) {
    assert.equal((await json('/api/register', 'POST', { ...fields, ...invalid })).status, 400);
  }
  const mod = await register('moderator', 'Marina');
  const resident = await register('resident', 'Bruno');
  const pro = await register('professional', 'Paulo');
  for (const person of [resident, pro]) {
    assert.equal((await json('/api/communities', 'POST', { name: 'Condomínio' }, person.cookie)).status, 403);
    const res = await change(person, data => data.communities.push({ id: 'cond1', name: 'Condomínio', creatorId: person.me.id, members: [person.me.id] }));
    assert.equal(res.status, 403);
  }
  const created = await json('/api/communities', 'POST', { name: 'Condomínio Bela Vista' }, mod.cookie);
  assert.equal(created.status, 201);
  assert.equal((await created.json()).creatorId, mod.me.id);
  assert.deepEqual((await state(pro)).communities, []);
  const publicUsers = (await state(mod)).users;
  assert.ok(publicUsers.every(u => !('email' in u) && !('phone' in u)));
});

test('feed respeita participação e recebe publicações dos três perfis em ordem', async t => {
  const { json, register, join, change, state, password } = await setupProfiles(t);
  const mod = await register('moderator', 'Marina');
  const resident = await register('resident', 'Bruno');
  const pro = await register('professional', 'Paulo');
  const other = await register('moderator', 'Aline');
  const created = await json('/api/communities', 'POST', { name: 'Jardins' }, mod.cookie);
  const group = await created.json();
  const route = '/api/communities/' + group.id + '/posts';
  const post = (user, requestId, text) => json(route, 'POST', { requestId, text }, user.cookie);
  assert.equal((await json(route, 'GET')).status, 401);
  assert.equal((await json(route, 'GET', undefined, other.cookie)).status, 403);
  assert.equal((await post(pro, 'antes-do-convite', 'Mensagem')).status, 403);
  await join(mod, resident, group.id);
  await join(mod, pro, group.id);
  for (const [i, user] of [mod, resident, pro].entries()) {
    const req = 'publicacao-' + i, text = 'Mensagem de ' + user.me.name;
    const response = await post(user, req, text);
    assert.equal(response.status, 201);
    const sent = await response.json();
    assert.equal(sent.authorRole, user.me.role);
    assert.equal((await (await post(user, req, text)).json()).id, sent.id);
  }
  assert.equal((await post(pro, 'publicacao-com-erro', '   ')).status, 400);
  const posts = (await (await json(route, 'GET', undefined, resident.cookie)).json()).posts;
  assert.deepEqual(posts.map(p => p.authorRole), ['professional', 'resident', 'moderator']);
  assert.deepEqual(posts.map(p => p.text), ['Mensagem de Paulo', 'Mensagem de Bruno', 'Mensagem de Marina']);
  assert.equal((await state(other)).posts, undefined);
  const remove = await change(mod, data => { const c = data.communities.find(c => c.id === group.id); c.members = c.members.filter(id => id !== pro.me.id); });
  assert.equal(remove.status, 200);
  assert.equal((await json(route, 'GET', undefined, pro.cookie)).status, 403);
  assert.equal((await post(pro, 'depois-de-sair', 'Mensagem')).status, 403);
  assert.equal((await json('/api/me', 'DELETE', { password }, resident.cookie)).status, 200);
  const remaining = (await (await json(route, 'GET', undefined, mod.cookie)).json()).posts;
  assert.deepEqual(remaining.map(p => p.authorRole), ['professional', 'moderator']);
});

test('morador indica alguém sem conta, reutiliza a indicação e escolhe um perfil cadastrado', async t => {
  const { json, register, join, change, state } = await setupProfiles(t);
  const manager = await register('moderator', 'Lia'), resident = await register('resident', 'Bia');
  const outsider = await register('moderator', 'Nina'), professional = await register('professional', 'Rui');
  const group = await (await json('/api/communities', 'POST', { name: 'Jardins' }, manager.cookie)).json();
  const other = await (await json('/api/communities', 'POST', { name: 'Alameda' }, outsider.cookie)).json();
  await join(manager, resident, group.id);
  const manual = { id: 'experiencia-001', communityId: group.id, localProfessionalId: 'local-eletricista-001',
    name: 'Luz do Bairro', category: 'Elétrica', referralPhone: '(21) 98888-0001', referralEmail: 'contato@example.test',
    service: 'Troca de disjuntor', description: 'Chegou no horário e resolveu o problema.', rating: 5, indication: true, recommend: true };
  const publish = (user, payload) => json('/api/recommendations', 'POST', payload, user?.cookie);
  assert.equal((await publish(null, manual)).status, 401);
  assert.equal((await publish(outsider, manual)).status, 403);
  for (const invalid of [{ name: ' ' }, { category: '' }, { description: 'Curto' }, { referralEmail: 'incompleto' },
    { referralPhone: '123' }, { rating: 6 }]) {
    assert.equal((await publish(resident, { ...manual, ...invalid })).status, 400);
  }
  const created = await publish(resident, manual);
  assert.equal(created.status, 201);
  const row = await created.json();
  assert.equal(row.authorId, resident.me.id);
  assert.equal(row.professionalId, null);
  assert.equal(row.referralPhone, '21988880001');
  assert.equal((await publish(resident, manual)).status, 200);
  const fromManager = await state(manager);
  assert.equal(fromManager.recommendations.length, 1);
  assert.equal(fromManager.professionals.some(person => person.name === row.name), false);
  assert.equal(fromManager.users.some(person => person.name === row.name), false);
  assert.equal((await state(outsider)).recommendations.length, 0);
  const second = { ...manual, id: 'experiencia-002', sourceReviewId: row.id, name: 'Rótulo ignorado' };
  assert.equal((await publish(outsider, { ...second, communityId: other.id })).status, 404);
  const follow = await (await publish(manager, second)).json();
  assert.equal(follow.localProfessionalId, row.localProfessionalId);
  assert.equal(follow.name, row.name); assert.equal(follow.referralEmail, row.referralEmail);
  const sameName = await (await publish(resident, { ...manual, id: 'experiencia-003', localProfessionalId: 'local-eletricista-002',
    referralEmail: '', referralPhone: '' })).json();
  assert.notEqual(sameName.localProfessionalId, row.localProfessionalId);
  const registered = await (await publish(resident, { ...manual, id: 'experiencia-004', professionalId: professional.me.professionalId })).json();
  assert.equal(registered.professionalId, professional.me.professionalId);
  assert.equal(registered.name, professional.me.name); assert.equal(registered.localProfessionalId, undefined);
  assert.equal((await change(resident, snapshot => {
    snapshot.recommendations = snapshot.recommendations.filter(r => r.id !== row.id);
  })).status, 200);
  const retained = (await state(manager)).recommendations.find(r => r.id === follow.id);
  assert.equal(retained.localProfessionalId, row.localProfessionalId);
});

test('link público usa a ficha profissional e exibe somente os dados de apresentação', async t => {
  const { url, json, register, password } = await setupProfiles(t);
  const pro = await register('professional', 'Paulo');
  const link = url + '/p/' + pro.me.professionalId;
  const lookup = await fetch(link);
  assert.equal(lookup.status, 200);
  const html = await lookup.text();
  for (const value of [pro.me.name, pro.me.category, pro.me.about]) assert.ok(html.includes(value));
  for (const value of [pro.me.email, pro.me.phone, pro.me.id, password]) assert.equal(html.includes(value), false);
  const changed = await json('/api/me', 'PATCH', { ...pro.me, email: 'agenda@example.test', phone: '21900000013', about: 'Novos serviços de pintura', currentPassword: password }, pro.cookie);
  assert.equal(changed.status, 200);
  assert.ok((await (await fetch(link)).text()).includes('Novos serviços de pintura'));
  assert.equal((await fetch(url + '/p/' + pro.me.id)).status, 404);
  assert.equal((await json('/api/me', 'DELETE', { password }, pro.cookie)).status, 200);
  assert.equal((await fetch(link)).status, 404);
});

test('migração reconhece a moderação anterior e preserva o login e o contato do prestador', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'entreagente-migracao-'));
  const { randomUUID, scryptSync } = require('node:crypto');
  const password = 'Senha-anterior-123';
  const make = (name, role) => ({ id: randomUUID(), name, email: name.toLowerCase() + '@example.test',
    role, salt: 'teste-de-migracao', passwordHash: scryptSync(password, 'teste-de-migracao', 64).toString('hex') });
  const owner = make('Ana', 'resident'), delegate = make('Rita', 'resident'), resident = make('Bia', 'resident'), pro = make('Paulo', 'professional');
  const accounts = [owner, delegate, resident, pro];
  const profileId = randomUUID();
  fs.writeFileSync(path.join(folder, 'entreagente-auth.json'), JSON.stringify({ accounts, sessions: [] }));
  fs.writeFileSync(path.join(folder, 'data.json'), JSON.stringify({
    users: accounts.map(({ id, name, role }) => ({ id, name, role })),
    communities: [{ id: 'c1', name: 'Antiga', creatorId: owner.id, members: [owner.id, delegate.id, resident.id], moderators: [delegate.id] }],
    professionals: [{ id: profileId, ownerId: pro.id, name: pro.name, category: 'Limpeza', contact: '(21) 90000-0000', about: 'Limpeza de apartamentos' }]
  }));
  const { json, close } = await startServer(folder);
  try {
    for (const [person, role] of [[owner, 'moderator'], [delegate, 'moderator'], [resident, 'resident'], [pro, 'professional']]) {
      const res = await json('/api/login', 'POST', { identifier: person.id, password });
      assert.equal(res.status, 200);
      const me = await res.json();
      assert.equal(me.id, person.id);
      assert.equal(me.role, role);
      if (person === pro) {
        assert.equal(me.phone, '21900000000');
        assert.equal(me.professionalId, profileId);
        const cookie = res.headers.get('set-cookie').split(';')[0];
        const state = await (await json('/api/state', 'GET', undefined, cookie)).json();
        assert.equal(state.professionals[0].phone, me.phone);
        assert.equal(state.professionals[0].email, undefined);
      }
    }
  } finally {
    await close();
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

const testPhoto = { type: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9N9QAAAABJRU5ErkJggg==' };
async function socialFixture(t) {
  const api = await setupProfiles(t);
  const mod = await api.register('moderator', 'Marina'), resident = await api.register('resident', 'Bruno');
  const pro = await api.register('professional', 'Paulo'), outside = await api.register('moderator', 'Clara');
  const group = await (await api.json('/api/communities', 'POST', { name:'Jardins' }, mod.cookie)).json();
  await api.join(mod, resident, group.id); await api.join(mod, pro, group.id);
  const prefix = '/api/communities/' + group.id;
  const call = (user, route, method='GET', body) => api.json(route, method, body, user?.cookie);
  const create = (user, kind, text, extra={}) => call(user, prefix+'/posts','POST',{ requestId:require('node:crypto').randomUUID(), kind, text, ...extra });
  const posts = async user => (await (await call(user,prefix+'/posts')).json()).posts;
  return { ...api, mod, resident, pro, outside, group, prefix, call, create, posts };
}

test('foto e oferta de serviço usam a ficha do autor e o acesso da comunidade', async t => {
  const { pro,resident,outside,prefix,create,call }=await socialFixture(t);
  const requestId='oferta-com-foto';
  const first=await create(pro,'service','Pintura para apartamentos',{photo:testPhoto,alt:'Parede pintada',requestId});
  assert.equal(first.status,201);
  const post=await first.json();
  assert.equal(post.professional.id,pro.me.professionalId);
  assert.equal(post.alt,'Parede pintada');
  const retry=await create(pro,'service',post.text,{photo:testPhoto,alt:post.alt,requestId});
  assert.equal(retry.status,200);assert.equal((await retry.json()).id,post.id);
  assert.equal((await create(pro,'service','Outra oferta',{photo:testPhoto,requestId})).status,409);
  assert.equal((await create(resident,'service','Oferta')).status,403);
  const media=await call(resident,post.photoUrl);
  assert.equal(media.headers.get('content-type'),'image/png');
  assert.deepEqual(Buffer.from(await media.arrayBuffer()),Buffer.from(testPhoto.data,'base64'));
  assert.equal((await call(outside,post.photoUrl)).status,403);
  assert.equal((await call(null,post.photoUrl)).status,401);
  assert.equal((await call(pro,prefix+'/posts','POST',{ requestId:'foto-ruim',photo:{type:'image/png',data:'AAAA'} })).status,400);
});

test('curtidas, comentários e indicações são persistentes, idempotentes e vinculados ao catálogo', async t => {
  const { mod,resident,pro,create,call,prefix }=await socialFixture(t);
  const p=await (await create(resident,'request','Alguém indica um pintor?')).json(), url=prefix+'/posts/'+p.id;
  for(let i=0;i<2;i++) { const liked=await (await call(pro,url+'/like','PUT',{active:true})).json();assert.equal(liked.liked,true);assert.equal(liked.likeCount,1); }
  const unliked=await (await call(pro,url+'/like','PUT',{active:false})).json();assert.equal(unliked.likeCount,0);
  const reply={requestId:'indicacao-catalogo',text:'Recomendo este profissional',professionalId:pro.me.professionalId};
  for(const code of [201,200]) { const res=await call(mod,url+'/comments','POST',reply);assert.equal(res.status,code);const body=await res.json();assert.equal(body.comments.length,1);assert.equal(body.comments[0].professional.name,pro.me.name); }
  assert.equal((await call(pro,url+'/comments','POST',{...reply,professionalId:'ausente'})).status,400);
  const plain=await (await create(pro,'post','Olá')).json();
  assert.equal((await call(mod,prefix+'/posts/'+plain.id+'/comments','POST',reply)).status,400);
  const activity=await (await call(resident,'/api/feed-activity')).json();assert.equal(activity.items.filter(n=>n.postId===p.id&&n.topic==='replies').length,1);
});

test('aviso oficial exige moderação local, eventos registram e cancelam presença, situações pertencem ao autor', async t => {
  const { mod,resident,pro,outside,join,group,prefix,call,create,posts }=await socialFixture(t);
  await join(mod,outside,group.id);
  const date=new Date(Date.now()+3600_000).toISOString();
  for (const u of [resident,outside]) assert.equal((await create(u,'notice','Aviso',{expiresAt:date})).status,403);
  assert.equal((await create(mod,'notice','Antigo',{expiresAt:'2000-01-01T00:00:00Z'})).status,400);
  const notice=await (await create(mod,'notice','Manutenção',{expiresAt:date})).json();
  const event=await (await create(resident,'event','Feira de domingo',{startsAt:date,place:'Salão'})).json();
  const sequence=await posts(resident);assert.equal(sequence[0].id,notice.id);assert.equal(sequence[0].pinned,true);assert.equal(event.place,'Salão');
  for(const active of [true,true,false]) {
    const p=await (await call(pro,prefix+'/posts/'+event.id+'/rsvp','PUT',{active})).json();
    assert.equal(p.attending,active);assert.equal(p.attendeeCount,Number(active));
  }
  for(const [kind,value] of [['found','returned'],['trade','reserved'],['donation','delivered']]) {
    const p=await (await create(resident,kind,'Um item')).json(), status=prefix+'/posts/'+p.id+'/status';
    assert.equal(p.status,'open');
    assert.equal((await call(mod,status,'PUT',{status:value})).status,403);
    assert.equal((await call(resident,status,'PUT',{status:'inexistente'})).status,400);
    assert.equal((await (await call(resident,status,'PUT',{status:value})).json()).status,value);
  }
});

test('notificações seguem preferências, leitura e participação atual', async t=>{
  const { mod,resident,pro,create,call,change,group }=await socialFixture(t);
  const settings={notices:true,replies:true,services:true};
  assert.equal((await call(resident,'/api/feed-preferences','PUT',settings)).status,200);
  const service=await (await create(pro,'service','Horários disponíveis')).json();
  await create(mod,'notice','Aviso da tarde',{expiresAt:new Date(Date.now()+86400000).toISOString()});
  const list=async u=>await (await call(u,'/api/feed-activity')).json();
  const mine=await list(resident);assert.deepEqual(mine.items.map(n=>n.topic),['notices','services']);
  assert.equal((await list(mod)).items.some(n=>n.postId===service.id),false);
  const read=await (await call(resident,'/api/feed-activity/read','POST',{id:mine.items[0].id})).json();
  assert.deepEqual(read.items.map(n=>n.read),[true,false]);
  await call(resident,'/api/feed-preferences','PUT',{...settings,notices:false});
  assert.deepEqual((await list(resident)).items.map(n=>n.topic),['services']);
  await change(mod,data=>{const c=data.communities.find(c=>c.id===group.id);c.members=c.members.filter(id=>id!==resident.me.id);});
  assert.deepEqual((await list(resident)).items,[]);
});

test('moderação analisa denúncias de comentário e post e protege a foto de conteúdo oculto',async t=>{
  const { mod,resident,pro,outside,create,call,prefix }=await socialFixture(t);
  const p=await (await create(pro,'post','Foto do jardim',{photo:testPhoto})).json(),route=prefix+'/posts/'+p.id;
  const reply=await (await call(resident,route+'/comments','POST',{requestId:'resposta-moderada',text:'Comentário de teste'})).json();
  const commentId=reply.comments[0].id;
  assert.equal((await call(pro,route+'/report','POST',{commentId,reason:'Revisar comentário'})).status,201);
  assert.equal((await call(resident,prefix+'/reports')).status,403);
  assert.equal((await call(outside,prefix+'/reports')).status,403);
  const queue=async()=> (await (await call(mod,prefix+'/reports')).json()).reports;
  let [r]=await queue();assert.equal(r.commentId,commentId);
  await call(mod,prefix+'/reports/'+r.id,'POST',{decision:'hide'});
  assert.equal((await (await call(mod,route)).json()).comments.length,0);
  assert.equal((await call(resident,route+'/report','POST',{reason:'Revisar foto'})).status,201);
  assert.equal((await call(resident,route+'/report','POST',{reason:'Repetida'})).status,200);
  [r]=await queue();await call(mod,prefix+'/reports/'+r.id,'POST',{decision:'dismiss'});
  assert.equal((await call(resident,route)).status,200);
  await call(resident,route+'/report','POST',{reason:'Novo motivo'});
  [r]=await queue();await call(mod,prefix+'/reports/'+r.id,'POST',{decision:'hide'});
  assert.deepEqual(await queue(),[]);
  assert.equal((await call(pro,route)).status,404);
  assert.equal((await call(mod,p.photoUrl)).status,404);
});

test('story vence em exatamente 24 horas, aviso perde destaque e o post legado continua no feed', () => {
  const { createPost,readFeed,day }=require('./social-model');
  const { createSocial }=require('./social-api');
  const now=Date.parse('2026-12-01T12:00:00Z'), user={id:'u',name:'Ana',role:'moderator'},group={id:'c',creatorId:'u',members:['u']};
  const state={users:[user],communities:[group],professionals:[],posts:[],feedPreferences:{},feedNotifications:[],feedReports:[]};
  const story=createPost(state,group,user,{kind:'story',text:'Hoje!',requestId:'story-ontem'},now).post;
  const notice=createPost(state,group,user,{kind:'notice',text:'Manutenção',expiresAt:new Date(now+1000).toISOString(),requestId:'aviso-antigo'},now).post;
  state.posts=[story,notice,{id:'legado',communityId:'c',authorId:'u',text:'Primeiro mural',createdAt:new Date(now+500).toISOString()}];
  assert.equal(readFeed(state,group,'u',now+999).posts[0].id,notice.id);
  assert.equal(readFeed(state,group,'u',now+1000).posts[0].kind,'post');
  assert.equal(readFeed(state,group,'u',now+day-1).stories.length,1);
  assert.equal(readFeed(state,group,'u',now+day).stories.length,0);
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'entreagente-expira-'));
  try {
    fs.mkdirSync(path.join(dir,'feed'));story.photoType='image/png';
    const file=path.join(dir,'feed',story.id+'.png');fs.writeFileSync(file,Buffer.from(testPhoto.data,'base64'));
    createSocial({state,updateState:fields=>Object.assign(state,fields),imageDir:dir}).prune(now+day);
    assert.equal(fs.existsSync(file),false);assert.deepEqual(state.posts.map(p=>p.id),[notice.id,'legado']);
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});
test('evento oficial usa a moderação do condomínio e mantém o evento dos moradores', async t => {
  const {mod,resident,create} = await socialFixture(t);
  const event = {startsAt:new Date(Date.now()+3600000).toISOString(),place:'Pátio',official:true};
  assert.equal((await create(resident,'event','Feira',event)).status,403);
  assert.equal((await (await create(mod,'event','Assembleia',event)).json()).official,true);
  assert.equal((await (await create(resident,'event','Feira',{...event,official:false})).json()).official,false);
});
test('leitura é idempotente e a lista nominal pertence à moderação local', async t => {
  const {mod,resident,outside,prefix,create,call} = await socialFixture(t);
  const post = await (await create(mod,'notice','Fechamento',{readRequired:true,expiresAt:new Date(Date.now()+3600000).toISOString()})).json();
  const path = prefix+'/posts/'+post.id;
  for(let i=0;i<2;i++) assert.equal((await (await call(resident,path+'/ack','PUT',{})).json()).acknowledged,true);
  assert.equal((await call(resident,path+'/readers')).status,403);
  assert.equal((await call(outside,path+'/ack','PUT',{})).status,403);
  const {members}=await (await call(mod,path+'/readers')).json();
  assert.equal(members.filter(m=>m.read).length,1);
});
async function condoFixture(t) {
  const f=await socialFixture(t);
  const endpoint='/api/condominiums/'+f.group.id+'/';
  const get=(u,path)=>f.call(u,endpoint+path);
  const post=(u,path,body)=>f.call(u,endpoint+path,'POST',body);
  const ok=async response=>{const r=await response,b=await r.json();assert.equal(r.status,200,JSON.stringify(b));return b;};
  const future=hours=>new Date(Date.now()+3600000*hours).toISOString();
  return {...f,get,post,ok,future};
}
test('grupos, membros e encontros respeitam o condomínio e permitem nova entrada',async t=>{
  const {mod,resident,pro,outside,get,post,ok,future,change,group}=await condoFixture(t);
  const body={name:'Futebol',category:'Esportes',description:'Jogos aos domingos',requestId:'criar-futebol'};
  const {id}=await ok(post(resident,'activities',body));
  assert.equal((await ok(post(resident,'activities',body))).id,id);
  assert.equal((await post(pro,'activities',{...body,name:'Clube'})).status,403);
  assert.equal((await get(outside,'activities')).status,403);
  assert.equal((await get(mod,'activity?id='+id)).status,403);
  await ok(post(mod,'membership',{id,join:true}));
  await ok(post(resident,'meetings',{id,title:'Treino',place:'Quadra',starts:future(2),ends:future(3)}));
  assert.equal((await ok(get(mod,'activity?id='+id))).meetings.length,1);
  await ok(post(mod,'membership',{id,join:false}));
  assert.equal((await get(mod,'activity?id='+id)).status,403);
  await change(mod,s=>{const g=s.communities.find(g=>g.id===group.id);g.members=g.members.filter(i=>i!==resident.me.id);});
  assert.equal((await get(resident,'activities')).status,403);
  assert.equal((await ok(get(mod,'activities'))).groups[0].total,0);
});
test('chat entrega uma única mensagem, protege o atendimento e verifica participação a cada acesso',async t=>{
 const {resident,mod,pro,post,get,ok}=await condoFixture(t);
 const {id}=await ok(post(resident,'activities',{name:'Xadrez',category:'Cultura',description:'Partidas'}));
 await ok(post(mod,'membership',{id,join:true}));
 const msg={type:'group',id,message:'Hoje às oito',requestId:'enviar-mensagem'};
 const results=await Promise.all([ok(post(resident,'messages',msg)),ok(post(resident,'messages',msg))]);
 assert.equal(results[0].seq,results[1].seq);
 const thread='messages?type=group&id='+id;
 assert.equal((await ok(get(mod,thread))).messages.length,1);
 assert.equal((await get(pro,thread)).status,403);
 await ok(post(mod,'membership',{id,join:false}));assert.equal((await get(mod,thread)).status,403);
 await ok(post(resident,'messages',{type:'admin',id:resident.me.id,message:'Solicitação particular'}));
 assert.equal((await ok(get(mod,'chats'))).privateChats[0].id,resident.me.id);
 const personal='messages?type=admin&id='+resident.me.id;
 assert.equal((await ok(get(mod,personal))).messages[0].message,'Solicitação particular');
 assert.equal((await get(pro,personal)).status,403);
 await ok(post(mod,'messages',{type:'admin',id:resident.me.id,message:'Recebido'}));
 assert.equal((await ok(get(resident,personal))).messages.length,2);
});
test('agenda serializa pedidos concorrentes, exige unidade, permite aprovação, bloqueio e vínculo a encontro',async t=>{
  const {mod,resident,outside,post,get,ok,future}=await condoFixture(t);
  const make={name:'Salão',approval:true};assert.equal((await post(resident,'spaces',make)).status,403);
  const {id:space}=await ok(post(mod,'spaces',make));
  const starts=future(5),ends=future(7), b={space,starts,ends};
  assert.equal((await post(resident,'bookings',b)).status,400);
  await ok(post(mod,'units',{uid:resident.me.id,unit:'a-102'}));
  assert.equal((await post(resident,'bookings',{...b,unit:'B-101'})).status,403);
  const {id:aid}=await ok(post(resident,'activities',{name:'Corrida',description:'Corrida semanal',category:'Esportes'}));
  const {id:meeting}=await ok(post(resident,'meetings',{id:aid,title:'Treino',place:'Clube',starts,ends}));
  assert.equal((await ok(get(resident,'agenda'))).meetings[0].reservation,null);
  const responses=await Promise.all([post(resident,'bookings',{...b,meeting}),post(resident,'bookings',{...b,meeting})]);
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);const held=await responses.find(r=>r.status===200).json();
  assert.equal(held.status,'pending');
  assert.equal((await post(resident,'booking-action',{id:held.id,action:'approve'})).status,403);
  await ok(post(mod,'booking-action',{id:held.id,action:'approve'}));
  assert.equal((await ok(get(resident,'agenda'))).meetings[0].reservation.status,'approved');
  await ok(post(resident,'booking-action',{id:held.id,action:'cancel'}));
  const block=await ok(post(mod,'bookings',{...b,block:true}));
  assert.equal((await post(resident,'bookings',b)).status,409);
  await ok(post(mod,'booking-action',{id:block.id,action:'cancel'}));
  assert.equal((await ok(post(mod,'bookings',{...b,unit:'A-102'}))).status,'approved');
  assert.equal((await get(outside,'agenda')).status,403);
});
test('fila por espaço promove em ordem inclusive após recusa e cancelamento',async t=>{
  const {mod,resident,register,join,group,post,get,ok,future}=await condoFixture(t);
  const second=await register('resident','Beto');await join(mod,second,group.id);
  for(const [u,unit] of [[mod,'100'],[resident,'101'],[second,'102']])await ok(post(mod,'units',{uid:u.me.id,unit}));
  const {id:space}=await ok(post(mod,'spaces',{name:'Churrasqueira',approval:true}));
  const slot={space,starts:future(10),ends:future(12)};
  const hold=await ok(post(mod,'bookings',slot));
  const a=await ok(post(resident,'bookings',{...slot,wait:true}));
  const b=await ok(post(second,'bookings',{...slot,wait:true}));
  assert.equal(a.status,'waiting');assert.equal(b.status,'waiting');
  assert.equal((await ok(get(second,'agenda'))).bookings.find(r=>r.id===b.id).position,2);
  assert.equal((await post(second,'bookings',{...slot,wait:true})).status,409);
  await ok(post(mod,'booking-action',{id:hold.id,action:'cancel'}));
  assert.equal((await ok(get(resident,'agenda'))).bookings.find(r=>r.id===a.id).status,'pending');
  await ok(post(mod,'booking-action',{id:a.id,action:'deny'}));
  assert.equal((await ok(get(second,'agenda'))).bookings.find(r=>r.id===b.id).status,'pending');
});
test('convites da piscina respeitam período, unidade, lotação, revogação e entrada única',async t=>{
  const {mod,resident,pro,outside,post,get,ok,future}=await condoFixture(t);
  await ok(post(mod,'units',{uid:mod.me.id,unit:'101'}));await ok(post(mod,'units',{uid:resident.me.id,unit:'201'}));
  const s={name:'Manhã',starts:future(-1),ends:future(1),capacity:2,quota:1};
  const {id:slot}=await ok(post(mod,'pool-slots',s));
  assert.equal((await post(mod,'pool-slots',s)).status,409);
  const p={visitor:'Visitante A',slot,requestId:'convite-1'};
  const pass=await ok(post(resident,'pool-passes',p));
  assert.equal((await ok(post(resident,'pool-passes',p))).code,pass.code);
  assert.equal((await post(resident,'pool-passes',{visitor:'Extra',slot})).status,409);
  assert.equal((await get(outside,'pool')).status,403);
  assert.equal((await ok(get(pro,'pool'))).passes.length,0);
  const scan={code:pass.code};assert.equal((await post(resident,'pool-lookup',scan)).status,403);
  assert.equal((await ok(post(mod,'pool-lookup',scan))).status,'valid');
  const uses=await Promise.all([post(mod,'pool-admit',scan),post(mod,'pool-admit',scan)]);
  assert.deepEqual(uses.map(r=>r.status).sort(),[200,409]);
  const revoked=await ok(post(mod,'pool-passes',{visitor:'Convidada B',unit:'101',slot}));
  await ok(post(mod,'pool-revoke',{id:revoked.id}));
  assert.equal((await post(mod,'pool-admit',{code:revoked.code})).status,409);
  const next=await ok(post(mod,'pool-slots',{...s,name:'Amanhã',starts:future(23),ends:future(25),quota:1,capacity:1}));
  const early=await ok(post(resident,'pool-passes',{visitor:'Agendado',slot:next.id}));
  assert.equal((await ok(post(mod,'pool-lookup',{code:early.code}))).status,'scheduled');
  assert.equal((await post(mod,'pool-admit',{code:early.code})).status,409);
  assert.equal((await post(mod,'pool-passes',{visitor:'Excedente',slot:next.id,unit:'101'})).status,409);
  await ok(post(mod,'units',{uid:resident.me.id,unit:'301'}));
  assert.equal((await ok(post(mod,'pool-lookup',{code:early.code}))).status,'revoked');
});
test('portaria delegada por condomínio permite conferência sem acesso ao feed, à agenda ou à lista nominal',async t=>{
  const {mod,resident,outside,group,post,get,ok,future,call}=await condoFixture(t);
  await ok(post(mod,'units',{uid:resident.me.id,unit:'A-11'}));
  const {id:slot}=await ok(post(mod,'pool-slots',{name:'Tarde',starts:future(-1),ends:future(1),capacity:5,quota:2}));
  const {code}=await ok(post(resident,'pool-passes',{visitor:'Ana',slot}));
  const permit={identifier:outside.me.email,action:'grant'};
  assert.equal((await post(resident,'porters',permit)).status,403);
  await ok(post(mod,'porters',permit));
  assert.deepEqual((await ok(call(outside,'/api/portaria'))).communities.map(g=>g.id),[group.id]);
  for(const path of ['pool','agenda','activities','porters','chats'])assert.equal((await get(outside,path)).status,403);
  assert.equal((await call(outside,'/api/communities/'+group.id+'/posts')).status,403);
  assert.equal((await ok(post(outside,'pool-lookup',{code}))).visitor,'Ana');
  assert.equal((await ok(post(outside,'pool-admit',{code}))).status,'used');
  await ok(post(mod,'porters',{identifier:outside.me.id,action:'revoke'}));
  assert.equal((await post(outside,'pool-lookup',{code})).status,403);
  assert.equal((await ok(call(outside,'/api/portaria'))).communities.length,0);
});
test('reiniciar preserva o chat, a aprovação da reserva, a delegação e a entrada já registrada',async t=>{
  const f=await condoFixture(t),{mod,resident,outside,post,ok,future,group}=f;
  await ok(post(mod,'units',{uid:resident.me.id,unit:'301'}));
  const {id:space}=await ok(post(mod,'spaces',{name:'Terraço',approval:false}));
  const reservation=await ok(post(resident,'bookings',{space,starts:future(2),ends:future(3)}));
  await ok(post(resident,'messages',{type:'admin',id:resident.me.id,message:'Confirmar o horário'}));
  await ok(post(mod,'porters',{action:'grant',identifier:outside.me.id}));
  const {id:slot}=await ok(post(mod,'pool-slots',{name:'Piscina',starts:future(-1),ends:future(1),capacity:2,quota:2}));
  const pass=await ok(post(resident,'pool-passes',{visitor:'Joana',slot}));
  const unused=await ok(post(resident,'pool-passes',{visitor:'Carlos',slot}));
  await ok(post(outside,'pool-admit',{code:pass.code}));
  await f.close();
  // Simula a reabertura no dia seguinte sem depender da velocidade da máquina.
  const {DatabaseSync}=require('node:sqlite');
  const stored=new DatabaseSync(path.join(f.folder,'entreagente-condominio.sqlite'));
  try{stored.prepare('UPDATE pool_slots SET starts=?,ends=? WHERE id=?').run(future(-24),future(-23),slot);}finally{stored.close();}
  const restarted=await startServer(f.folder);
  try{
    const api=(u,p,m='GET',v)=>restarted.json('/api/condominiums/'+group.id+'/'+p,m,v,u.cookie);
    assert.equal((await ok(api(resident,'agenda'))).bookings.find(b=>b.id===reservation.id).status,'approved');
    assert.equal((await ok(api(mod,'messages?type=admin&id='+resident.me.id))).messages[0].message,'Confirmar o horário');
    assert.equal((await ok(api(outside,'pool-lookup','POST',{code:pass.code}))).status,'used');
    assert.equal((await ok(api(outside,'pool-lookup','POST',{code:unused.code}))).status,'expired');
    assert.equal((await api(outside,'pool-admit','POST',{code:unused.code})).status,409);
  }finally{await restarted.close();}
});
test('a fila avança quando a unidade anterior perde o vínculo e os períodos só se sobrepõem em parte',async t=>{
  const {mod,resident,post,get,ok,future,register,join,group}=await condoFixture(t);
  const second=await register('resident','Luana');await join(mod,second,group.id);
  for(const [u,unit] of [[mod,'1'],[resident,'2'],[second,'3']]) await ok(post(mod,'units',{uid:u.me.id,unit}));
  const {id:space}=await ok(post(mod,'spaces',{name:'Quadra',approval:false}));
  const times=Array.from({length:6},(_,i)=>future(10+i));
  await ok(post(mod,'bookings',{space,starts:times[0],ends:times[1]}));
  const hold=await ok(post(mod,'bookings',{space,starts:times[4],ends:times[5]}));
  await ok(post(resident,'bookings',{space,starts:times[0],ends:times[3],wait:true}));
  const next=await ok(post(second,'bookings',{space,starts:times[2],ends:times[5],wait:true}));
  await ok(post(mod,'booking-action',{id:hold.id,action:'cancel'}));
  assert.equal((await ok(get(second,'agenda'))).bookings.find(b=>b.id===next.id).status,'waiting');
  await ok(post(mod,'units',{uid:resident.me.id,unit:'4'}));
  assert.equal((await ok(get(second,'agenda'))).bookings.find(b=>b.id===next.id).status,'approved');
});

test('script preenche apenas o condomínio escolhido, mantém os dados e funciona por nome e ID',async t=>{
  const {json,register,url}=await setupProfiles(t);
  const manager=await register('moderator','Paula'), outsider=await register('moderator','Eva');
  const group=await (await json('/api/communities','POST',{name:'Casa Nova'},manager.cookie)).json();
  const other=await (await json('/api/communities','POST',{name:'Outro'},outsider.cookie)).json();
  const posts='/api/communities/'+group.id+'/posts';
  await json(posts,'POST',{kind:'post',text:'Publicação já existente',requestId:'anterior-123'},manager.cookie);
  const endpoint='/api/communities/'+group.id+'/examples';
  assert.equal((await json(endpoint,'POST',{},outsider.cookie)).status,403);
  const runCli=(args)=>require('node:util').promisify(require('node:child_process').execFile)(process.execPath,
    ['scripts/preencher-condominio.js','--servidor',url,'--email',manager.me.email,...args],{cwd:__dirname,env:{...process.env,ENTREAGENTE_SENHA:'Senha-local-123'}});
  assert.match((await runCli(['--condominio','Casa Nova'])).stdout,/adicionados/);
  assert.match((await runCli(['--id',group.id])).stdout,/já havia/);
  const feed=await (await json(posts,'GET',undefined,manager.cookie)).json();
  assert.equal(feed.posts.length,7);assert.ok(feed.posts.some(x=>x.text==='Publicação já existente'));assert.ok(feed.posts.every(x=>!x.photoUrl));
  const state=await (await json('/api/state','GET',undefined,outsider.cookie)).json();
  assert.equal(state.recommendations.length,0);assert.ok(!state.users.some(p=>p.sampleCommunityId));assert.equal(state.professionals.length,0);
  const otherFeed=await (await json('/api/communities/'+other.id+'/posts','GET',undefined,outsider.cookie)).json();assert.equal(otherFeed.posts.length,0);
});

test('demonstração e cadastro normal têm sessões, conteúdo e dados independentes',async t=>{
  const {json,url,register}=await setupProfiles(t);const real=await register('resident','Julia');
  assert.equal((await json('/demo/api/me','GET',undefined,real.cookie)).status,401);
  assert.equal((await json('/api/demo-session','POST',{profile:'sindica'})).status,401);
  const result=await json('/demo/api/demo-session','POST',{profile:'sindica'});
  assert.equal(result.status,200);assert.match(result.headers.get('set-cookie'),/Path=\/demo\//);
  const fake=result.headers.get('set-cookie').split(';')[0];
  assert.equal((await json('/api/me','GET',undefined,fake)).status,401);
  const both=real.cookie+'; '+fake;
  assert.equal((await (await json('/api/me','GET',undefined,both)).json()).name,'Julia');
  const demo=await (await json('/demo/api/state','GET',undefined,both)).json();
  assert.equal(demo.communities[0].name,'Residencial Ipê Amarelo');
  const gid=demo.communities[0].id;
  assert.equal(demo.recommendations.length,7);
  assert.equal(new Set(demo.recommendations.map(r=>r.professionalId || r.localProfessionalId)).size,6);
  assert.deepEqual(new Set(demo.recommendations.map(r=>r.category)),
    new Set(['Elétrica','Hidráulica','Limpeza','Pintura','Reparos','Climatização']));
  assert.ok(demo.recommendations.every(r=>r.communityId===gid && !r.imageId));
  const agenda=await (await json('/demo/api/condominiums/'+gid+'/agenda','GET',undefined,both)).json();
  assert.equal(agenda.bookings.length,3);assert.equal(agenda.meetings.length,2);
  const clean=await (await json('/api/state','GET',undefined,both)).json();assert.equal(clean.communities.length,0);
  assert.match(await (await fetch(url+'/ambientes')).text(),/Explorar demonstração/);
});

test('entrada instalável entrega manifesto, ícones e página de reconexão',async t=>{
  const {url}=await setupProfiles(t);
  const entry=await (await fetch(url+'/ambientes')).text();
  assert.match(entry,/href="\/manifest.webmanifest"/);
  const manifest=await (await fetch(url+'/manifest.webmanifest')).json();
  assert.equal(manifest.start_url,'/ambientes');assert.equal(manifest.display,'standalone');
  for(const icon of manifest.icons){
    const response=await fetch(url+icon.src),bytes=Buffer.from(await response.arrayBuffer());
    assert.equal(response.headers.get('Content-Type'),'image/png');
    assert.equal(bytes.subarray(1,4).toString(),'PNG');
    assert.equal(bytes.readUInt32BE(16),parseInt(icon.sizes,10));
  }
  assert.equal((await fetch(url+'/sw.js')).status,200);
  assert.match(await (await fetch(url+'/mobile/offline.html')).text(),/Sem conexão/);
});
