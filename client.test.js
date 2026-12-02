const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, 'entreagente_mockup.html'), 'utf8');

test('sincronização mantém a sessão local sem alterar a versão recebida', () => {
  const start = html.indexOf('function applyShared(remote){');
  const end = html.indexOf('function endSession()', start);
  assert.ok(start >= 0 && end > start);
  const run = new Function('remote',
    'let data={currentUserId:"u1",selectedByUser:{u1:"c1"},users:[],communities:[]};' +
    'const sharedCopy=value=>JSON.parse(JSON.stringify(value));' +
    'const saveLocal=()=>{};const refresh=()=>{};' +
    html.slice(start, end) +
    'applyShared(remote);data.communities.push({id:"local"});return data;'
  );
  const remote = { users: [{ id: 'u1', name: 'Ana' }], communities: [{ id: 'c1' }] };
  const result = run(remote);
  assert.equal(result.currentUserId, 'u1');
  assert.equal(result.selectedByUser.u1, 'c1');
  assert.equal(result.users[0].name, 'Ana');
  assert.equal(remote.communities.length, 1, 'o estado remoto não foi alterado');
});

test('perfil mostra exclusão apenas na experiência do próprio morador', () => {
  const start = html.indexOf('function profileBody(group){');
  const end = html.indexOf('function openProfile(id)', start);
  assert.ok(start >= 0 && end > start);
  const render = new Function('id', 'group',
    'const data={currentUserId:id};const average=()=>5;const recommenders=()=>2;' +
    'const safe=String;const isSaved=()=>false;const initials=()=>"JW";' +
    'const selected=()=>({});const canDeleteProfessional=()=>false;' +
    html.slice(start, end) + 'return profileBody(group);'
  );
  const group = { id: 'pro1', name: 'José Wilson', category: 'Reparos', about: '', rows: [
    { id: 'r1', author: 'Ana', authorId: 'u1', service: 'Reparo', description: 'Tudo certo', rating: 5, recommend: true },
    { id: 'r2', author: 'Bia', authorId: 'u2', service: 'Reparo', description: 'Bom trabalho', rating: 5, recommend: true }
  ] };
  const ana = render('u1', group);
  assert.match(ana, /data-delete-experience="r1"/);
  assert.doesNotMatch(ana, /data-delete-experience="r2"/);
  const bia = render('u2', group);
  assert.match(bia, /data-delete-experience="r2"/);
  assert.doesNotMatch(bia, /data-delete-experience="r1"/);
});

test('botão Indicar abre o formulário e a lista reúne cadastrados e indicações do condomínio', () => {
  const start = html.indexOf('function groups(communityId)');
  const end = html.indexOf('function groupById(', start);
  const catalogStart = html.indexOf('function renderCatalog()'), catalogEnd = html.indexOf('function showCatalog(', catalogStart);
  const formStart = html.indexOf('function newReferralFields('), formEnd = html.indexOf('function showReviewForm(', formStart);
  const buttonLine = html.split('\n').find(line => line.startsWith("$('#recommend-button').addEventListener("));
  assert.ok(start >= 0 && end > start && catalogStart >= 0 && catalogEnd > catalogStart && formStart >= 0 && formEnd > formStart && buttonLine);
  const simulate = new Function('data', 'elements', 'modals',
    'const $=id=>elements[id]||(elements[id]={value:"",dataset:{},focus(){},addEventListener(event,fn){this[event]=fn;}});' +
    'const selected=()=>({id:"jardins",name:"Jardins"}), normalize=s=>String(s||"").toLowerCase(), initials=s=>s[0], safe=s=>String(s||"");' +
    'const categories=["Elétrica"], uid=()=>"id-de-teste", modal=(title,body)=>modals.push({title,body}), screen="recommendations";let formRating=0;' +
    html.slice(start,end) + html.slice(catalogStart,catalogEnd) + html.slice(formStart,formEnd) + buttonLine +
    '$("#recommend-button").click();renderCatalog();return groups("jardins");');
  const rows = [
    { id:'r1', communityId:'jardins', localProfessionalId:'local-1', name:'Luz', category:'Elétrica', service:'Instalação' },
    { id:'r2', communityId:'jardins', localProfessionalId:'local-1', name:'Luz', category:'Elétrica', service:'Reparo' },
    { id:'r3', communityId:'jardins', localProfessionalId:'local-2', name:'Luz', category:'Elétrica', service:'Manutenção' },
    { id:'r4', communityId:'outro', localProfessionalId:'local-3', name:'Empresa de outro condomínio', service:'Reparo' }
  ];
  const elements = {}, modals = [];
  const data = { currentUserId:'morador', recommendations:rows, professionals:[{id:'pro-rui',name:'Rui',category:'Elétrica',about:'Instalações'}] };
  const groups = simulate(data, elements, modals);
  assert.equal(modals[0].title, 'Indicar profissional');
  for (const field of ['referral-name','referral-category','review-service','review-description']) assert.ok(modals[0].body.includes('id="'+field+'"'));
  assert.match(modals[0].body, /data-pick-existing/);
  assert.match(elements['#catalog-list'].innerHTML, /Rui/);
  assert.match(elements['#catalog-list'].innerHTML, /Indicado nesta comunidade/);
  assert.doesNotMatch(elements['#catalog-list'].innerHTML, /Empresa de outro condomínio/);
  assert.equal(groups.length, 2);
  assert.equal(groups.find(g => g.localProfessionalId === 'local-1').rows.length, 2);
});

test('formulário envia a indicação e só abre a ficha após a confirmação do servidor', async () => {
  const start = html.indexOf("  if(form.id==='review-form'){"), end = html.indexOf("  if(form.id==='report-form')", start);
  assert.ok(start >= 0 && end > start);
  const handler = new Function('$','data','serverBase','authRequest','openProfile',
    'const selected=()=>({id:"condominio"}),categories=["Elétrica"],sharedCopy=row=>({...row});' +
    'const refresh=()=>{},toast=()=>{};let formRating=5,screen,searchText,showSaved;' +
    'return async function(form){' + html.slice(start,end) + '}');
  const form = { id:'review-form', isConnected:true, dataset:{community:'condominio',actor:'morador',reviewId:'avaliacao-teste',localProfessionalId:'local-luz-do-bairro',indication:'true'},
    hasAttribute:name=>name==='data-new-professional', querySelector:()=>submit };
  const submit={disabled:false}, error={classList:{remove(){}}};
  const fields={'#modal':{open:true},'#form-error':error,'#referral-name':{value:'Luz do Bairro'},'#referral-category':{value:'Elétrica'},
    '#referral-phone':{value:''},'#referral-email':{value:''},'#review-service':{value:'Reparo'},'#review-description':{value:'Atendimento muito bom.'},
    '#experience-image':{files:[]},'#review-recommend':{checked:true},'#search-input':{},'#category-filter':{}};
  const data={currentUserId:'morador',professionals:[],recommendations:[]}, base={recommendations:[]}, opened=[];
  let available=false, sent;
  const request=async (route,method,payload) => {
    assert.equal(route,'/api/recommendations'); assert.equal(method,'POST');
    sent=payload;
    if(!available) throw Error('Conexão interrompida.');
    return {...payload,authorId:'morador',professionalId:null};
  };
  const send=handler(id=>fields[id],data,base,request,id=>opened.push(id));
  await send(form);
  assert.equal(error.textContent,'Conexão interrompida.'); assert.equal(submit.disabled,false);
  assert.equal(data.recommendations.length,0); assert.equal(opened.length,0);
  available=true; await send(form);
  assert.equal(sent.name,'Luz do Bairro'); assert.equal(sent.localProfessionalId,form.dataset.localProfessionalId);
  assert.equal(data.professionals.length,0); assert.equal(data.recommendations[0].id,form.dataset.reviewId);
  assert.equal(base.recommendations[0].id,form.dataset.reviewId); assert.equal(opened[0],form.dataset.reviewId);
});
