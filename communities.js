const { randomUUID } = require('node:crypto');

const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const manages = (community, id) => community.creatorId === id || (community.moderators || []).includes(id);
const emailKey = value => String(value || '').trim().toLowerCase();

function changes(before = [], after = []) {
  const old = new Map(before.map(row => [row.id, row]));
  const newer = new Map(after.map(row => [row.id, row]));
  const result = [];
  for (const id of new Set([...old.keys(), ...newer.keys()])) {
    if (JSON.stringify(old.get(id)) !== JSON.stringify(newer.get(id))) result.push({ id, before: old.get(id), after: newer.get(id) });
  }
  return result;
}

function addCommunity(communities, account, name, id = randomUUID()) {
  if (account.role !== 'moderator') fail(403, 'Somente moderadores de condomínio podem criar comunidades.');
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 80) fail(400, 'Informe um nome de até 80 caracteres.');
  if (typeof id !== 'string' || !id || id.length > 100) fail(400, 'Identificador de comunidade inválido.');
  const community = { id, name: name.trim(), creatorId: account.id, members: [account.id], moderators: [] };
  communities.push(community);
  return community;
}

function reconcileGroups(state, base, next, account) {
  const communities = structuredClone(state.communities);
  const invitations = structuredClone(state.invitations);
  const groups = changes(base.communities, next.communities);
  const actor = account.id;
  for (const { id, before, after } of groups) {
    if (before || !after) continue;
    const existing = communities.find(item => item.id === id);
    if (existing) {
      if (existing.creatorId !== actor) fail(409, 'A comunidade já existe.');
      continue;
    }
    if (after.creatorId !== actor || after.members?.length !== 1 || after.members[0] !== actor || after.moderators?.length) {
      fail(403, 'A comunidade começa apenas com seu criador.');
    }
    addCommunity(communities, account, after.name, id);
  }
  for (const { id, before, after } of changes(base.invitations, next.invitations)) {
    if (!after) fail(403, 'A exclusão de convites não está disponível.');
    const invite = invitations.find(item => item.id === id);
    const community = communities.find(item => item.id === (invite || after).communityId);
    if (!community) fail(404, 'Comunidade indisponível.');
    if (!before && !invite) {
      if (!manages(community, actor)) fail(403, 'Você não pode convidar para esta comunidade.');
      const email = emailKey(after.email);
      if (typeof id !== 'string' || !id || id.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || after.status !== 'pending') fail(400, 'Convite inválido.');
      if (invitations.some(item => item.communityId === community.id && item.email === email && item.status === 'pending')) fail(409, 'Já existe um convite pendente para este e-mail.');
      invitations.push({ id, communityId: community.id, email, sender: account.name, senderId: actor, status: 'pending' });
    } else {
      if (!invite) fail(409, 'O convite foi alterado.');
      if (!before && invite.senderId === actor && invite.email === emailKey(after.email)) continue;
      if (emailKey(invite.email) !== account.email || !['accepted', 'declined'].includes(after.status)) fail(403, 'Este convite pertence ao destinatário.');
      if (invite.status === after.status) continue;
      if (invite.status !== 'pending') fail(409, 'Este convite já foi respondido.');
      invite.status = after.status;
      if (invite.status === 'accepted' && !community.members.includes(actor)) community.members.push(actor);
    }
  }
  for (const { id, before, after } of groups) {
    if (!before) continue;
    const group = communities.find(item => item.id === id);
    if (!group || !after) fail(409, 'A comunidade foi alterada. Atualize a página.');
    if (after.creatorId !== group.creatorId) fail(403, 'O criador da comunidade é permanente.');
    if (before.name !== after.name) {
      if (group.creatorId !== actor) fail(403, 'Somente o criador pode renomear a comunidade.');
      if (typeof after.name !== 'string' || !after.name.trim() || after.name.trim().length > 80) fail(400, 'Nome de comunidade inválido.');
      group.name = after.name.trim();
    }
    const added = (after.members || []).filter(id => !(before.members || []).includes(id));
    if (added.some(id => !group.members.includes(id))) fail(403, 'A entrada exige um convite aceito.');
    for (const id of (before.members || []).filter(id => !(after.members || []).includes(id) && group.members.includes(id))) {
      if (!manages(group, actor) || id === group.creatorId || ((group.moderators || []).includes(id) && actor !== group.creatorId)) fail(403, 'Você não pode remover este participante.');
      group.members = group.members.filter(member => member !== id);
      group.moderators = (group.moderators || []).filter(member => member !== id);
    }
    const oldMods = before.moderators || [], newMods = after.moderators || [];
    const promoted = newMods.filter(id => !oldMods.includes(id) && !(group.moderators || []).includes(id));
    const demoted = oldMods.filter(id => !newMods.includes(id) && (group.moderators || []).includes(id));
    if (promoted.length || demoted.length) {
      if (group.creatorId !== actor || promoted.some(id => !group.members.includes(id) || id === group.creatorId)) fail(403, 'Somente o criador pode delegar moderação a um participante.');
      group.moderators = [...(group.moderators || []).filter(id => !demoted.includes(id)), ...promoted];
    }
  }
  return { communities, invitations };
}

function communityForMember(communities, id, actor) {
  const community = communities.find(item => item.id === id && item.members.includes(actor));
  if (!community) fail(403, 'O feed está disponível aos participantes desta comunidade.');
  return community;
}

function stateFor(state, account) {
  const invitations = state.invitations.filter(item => emailKey(item.email) === account.email || item.senderId === account.id);
  const joined = new Set(state.communities.filter(item => item.members.includes(account.id)).map(item => item.id));
  const invited = new Set(invitations.filter(item => item.status === 'pending').map(item => item.communityId));
  return {
    users: state.users.filter(u=>!u.sampleCommunityId || joined.has(u.sampleCommunityId) || u.id===account.id),
    communities: state.communities.filter(c => joined.has(c.id) || invited.has(c.id)).map(c =>
      joined.has(c.id) ? c : { id: c.id, name: c.name, creatorId: c.creatorId, members: [], moderators: [] }),
    invitations, professionals: state.professionals.filter(p=>!p.sampleCommunityId || joined.has(p.sampleCommunityId)),
    recommendations: state.recommendations.filter(row => joined.has(row.communityId)),
    savedByUser: { [account.id]: state.savedByUser[account.id] || [] }
  };
}

module.exports = { addCommunity, changes, communityForMember, fail, manages, reconcileGroups, stateFor };
