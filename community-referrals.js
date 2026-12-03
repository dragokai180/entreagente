const { categories, cleanPhone } = require('./auth');
const { communityForMember, fail } = require('./communities');

function requiredText(value, min, max, message) {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) fail(400, message);
  return value.trim();
}

function localDetails(input) {
  if (typeof input.localProfessionalId !== 'string' || !/^local-[\w-]{8,80}$/.test(input.localProfessionalId)) {
    fail(400, 'Indicação sem identificação válida.');
  }
  const name = requiredText(input.name, 2, 80, 'Informe o nome do profissional.');
  if (!categories.includes(input.category)) fail(400, 'Selecione a categoria.');
  const email = input.referralEmail ?? '', phone = input.referralPhone ?? '';
  if (typeof email !== 'string' || email.length > 254 || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    fail(400, 'Confira o e-mail profissional.');
  }
  if (typeof phone !== 'string' || (phone && !cleanPhone(phone))) fail(400, 'Confira o celular profissional.');
  return { professionalId: null, localProfessionalId: input.localProfessionalId, name, category: input.category,
    referralEmail: email.trim(), referralPhone: cleanPhone(phone), contact: '' };
}

function professionalFor(state, body, community) {
  if (body.professionalId) {
    const profile = state.professionals.find(person => person.id === body.professionalId);
    if (!profile || (profile.sampleCommunityId && profile.sampleCommunityId !== community.id)) fail(404, 'Este perfil profissional está indisponível.');
    return { professionalId: profile.id, name: profile.name, category: profile.category, contact: profile.contact || '' };
  }
  if (body.sourceReviewId) {
    const source = state.recommendations.find(row => row.communityId === community.id && row.id === body.sourceReviewId);
    if (!source || source.professionalId) fail(404, 'Indicação indisponível nesta comunidade.');
    const target = { professionalId: null, name: source.name, category: source.category || source.service, contact: source.contact || '' };
    if (source.localProfessionalId) Object.assign(target, {
      localProfessionalId: source.localProfessionalId, referralPhone: source.referralPhone || '', referralEmail: source.referralEmail || ''
    });
    return target;
  }
  const details = localDetails(body);
  if (state.recommendations.some(row => row.communityId === community.id && row.localProfessionalId === details.localProfessionalId)) {
    fail(409, 'Esta indicação já existe. Escolha o profissional na lista.');
  }
  return details;
}

function createRecommendation(state, account, body, imageExists) {
  const community = communityForMember(state.communities, body.communityId, account.id);
  if (typeof body.id !== 'string' || !/^[\w-]{8,90}$/.test(body.id)) fail(400, 'Identificador de envio inválido.');
  const previous = state.recommendations.find(row => row.id === body.id);
  if (previous) {
    if (previous.authorId !== account.id || previous.communityId !== community.id) fail(409, 'Identificador de envio em uso.');
    return { row: previous, created: false };
  }
  const service = requiredText(body.service, 3, 80, 'Informe o serviço realizado.');
  const description = requiredText(body.description, 10, 600, 'Conte sua experiência em 10 a 600 caracteres.');
  if (!Number.isInteger(body.rating) || body.rating < 1 || body.rating > 5) fail(400, 'Escolha uma nota de 1 a 5 estrelas.');
  if (typeof body.recommend !== 'boolean' || typeof body.indication !== 'boolean') fail(400, 'Indicação inválida.');
  if (body.imageId != null && (typeof body.imageId !== 'string' || !imageExists(body.imageId))) fail(400, 'A imagem está indisponível.');
  const target = professionalFor(state, body, community);
  const row = { id: body.id, communityId: community.id, ...target, service, description, rating: body.rating,
    recommend: body.recommend, indication: body.indication, imageId: body.imageId || null, authorId: account.id, author: account.name };
  return { row, created: true };
}

module.exports = { createRecommendation };
