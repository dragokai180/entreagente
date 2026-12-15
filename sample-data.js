const { createHash, randomBytes } = require('node:crypto');

const demoGroup = '5da885b7-daa7-4e82-a646-ead8a7b20bf1';
function examplePack(gid, createdAt) {
  const key = label => {
    const hash=createHash('sha256').update('entreagente-amostra-v1/'+gid+'/'+label).digest('hex');
    return [hash.slice(0,8),hash.slice(8,12),'4'+hash.slice(13,16),'a'+hash.slice(17,20),hash.slice(20,32)].join('-');
  };
  const hour = n => new Date(Date.parse(createdAt)+n*3600000).toISOString();
  const people={};
  for(const [tag,name,role] of [
    ['sindica','Helena Duarte','moderator'],['moradora','Ana Lima','resident'],['vizinho','Caio Reis','resident'],
    ['prestador','Rui Costa','professional'],['portaria','Lia Alves','resident']
  ]) people[tag]={id:key(tag),name,role,sampleCommunityId:gid};
  return {gid,key,hour,people};
}
function sharedExamples(state,group,pack,demo) {
  const {gid,key,hour,people:p}=pack;
  const people=Object.entries(p).filter(([k])=>demo || k!=='portaria').map(([,v])=>v);
  const add=(rows,items)=>{const ids=new Set(rows.map(r=>r.id));return [...rows,...items.filter(r=>!ids.has(r.id))];};
  const exampleName=(s)=>demo?s:s+' (exemplo)';
  const post=(tag,author,kind,text,age,extra={})=>({id:key(tag),communityId:gid,authorId:author.id,kind,text,createdAt:hour(age),...extra});
  const profile={id:key('ficha'),ownerId:p.prestador.id,name:exampleName(p.prestador.name),category:'Elétrica',about:'Instalação de luminárias, revisão de tomadas e manutenção elétrica residencial.',sampleCommunityId:gid};
  const posts=[
    post('aviso',p.sindica,'notice','A reunião de moradores será no salão. Confirme a leitura e deixe suas sugestões para a pauta.',-21,{expiresAt:hour(120),readRequired:true,readBy:[p.moradora.id],likes:[p.vizinho.id]}),
    post('feira',p.sindica,'event','Feira de trocas de livros no pátio. Traga um título que já leu.',-5,{official:true,startsAt:hour(52),place:'Pátio central',attendees:[p.moradora.id,p.vizinho.id]}),
    post('horta',p.moradora,'post','A primeira colheita de manjericão ficou pronta. Alguém quer uma muda?',-3,{likes:[p.vizinho.id],comments:[{id:key('comentario'),authorId:p.vizinho.id,text:'Quero uma! Passo na horta depois das seis.',createdAt:hour(-2)}]}),
    post('pedido',p.vizinho,'request','Alguém indica uma pessoa para revisar as tomadas da cozinha?',-28),
    post('oferta',p.prestador,'service','Tenho horários disponíveis para pequenos reparos elétricos nesta semana.',-32,{professionalId:profile.id}),
    post('achado',p.moradora,'found','Encontramos uma garrafa térmica azul perto da quadra.',-9,{status:'open'})
  ];
  const reviews=[
    {id:key('avaliacao'),professionalId:profile.id,name:profile.name,category:'Elétrica',service:'Troca de luminárias',description:'O Rui chegou no horário e deixou tudo organizado.',author:p.moradora.name,authorId:p.moradora.id},
    {id:key('tomadas'),professionalId:profile.id,name:profile.name,category:'Elétrica',service:'Revisão de tomadas',description:'Ele passou o orçamento antes da visita e explicou a troca das peças.',author:p.vizinho.name,authorId:p.vizinho.id,rating:4},
    {id:key('indicacao'),professionalId:null,localProfessionalId:'local-'+key('externa'),name:exampleName('Oficina das Torneiras'),category:'Hidráulica',service:'Reparo de vazamento',description:'A equipe resolveu o vazamento da pia na primeira visita.',author:p.vizinho.name,authorId:p.vizinho.id}
  ];
  for (const [category, name, service, description, author, rating] of [
    ['Limpeza','Clara Martins','Limpeza após reforma','Tirou o pó dos armários e entregou a cozinha pronta para usar.',p.moradora,5],
    ['Pintura','Carlos Moura','Pintura de apartamento','Protegeu os móveis e terminou a sala no prazo combinado.',p.sindica,4],
    ['Reparos','Oficina do Bairro','Montagem de estante','Ajustaram a estante ao nicho da sala e recolheram as embalagens.',p.vizinho,5],
    ['Climatização','Brisa Climatização','Limpeza de ar-condicionado','A equipe revisou o dreno e resolveu o gotejamento na varanda.',p.sindica,5]
  ]) {
    reviews.push({
      id:key('avaliacao-'+category), professionalId:null, localProfessionalId:'local-'+key('ficha-'+category),
      name:exampleName(name), category, service, description, author:author.name, authorId:author.id, rating
    });
  }
  const recommendations = reviews.map(row => ({
    ...row, communityId:gid, rating:row.rating || 5, recommend:true, indication:true, imageId:null
  }));
  const ids=people.filter(person=>person.id!==p.portaria.id).map(person=>person.id);
  return {users:add(state.users,people.map(v=>({...v,name:exampleName(v.name)}))),professionals:add(state.professionals,[profile]),posts:add(state.posts,posts),
    recommendations:add(state.recommendations,recommendations),communities:state.communities.map(c=>c.id===gid?{...c,members:[...new Set([...c.members,...ids])]}:c)};
}
function sqliteExamples(db,pack,presenter,demo) {
  const {gid,key,hour,people:p}=pack;
  const execute=(sql,...v)=>db.prepare(sql).run(...v);
  const get=(sql,...v)=>db.prepare(sql).get(...v);
  if(get('SELECT 1 FROM sample_batches WHERE gid=?',gid))return;
  const name=s=>demo?s:s+' · exemplo';
  function unused(table,label) {
    let candidate=name(label),n=1;
    while(get('SELECT id FROM '+table+' WHERE gid=? AND name=? COLLATE NOCASE',gid,candidate))candidate=name(label)+' '+(++n);
    return candidate;
  }
  const runGroup=key('corrida'),bookGroup=key('leitura');
  for(const [id,title,category,desc] of [[runGroup,'Corrida no parque','Esportes','Treinos de sábado com os vizinhos.'],[bookGroup,'Clube do livro','Cultura','Uma leitura e uma conversa por mês.']]){
    execute('INSERT INTO activity_groups VALUES(?,?,?,?,?,?)',id,gid,unused('activity_groups',title),category,desc,p.moradora.id);
    for(const uid of new Set([p.moradora.id,p.vizinho.id,p.sindica.id,presenter]))execute('INSERT INTO activity_members VALUES(?,?,?)',id,gid,uid);
  }
  execute('INSERT INTO activity_meetings VALUES(?,?,?,?,?,?)',key('treino'),runGroup,'Treino leve de 3 km',hour(27),hour(28),'Portão do parque');
  execute('INSERT INTO activity_meetings VALUES(?,?,?,?,?,?)',key('encontro'),bookGroup,'Roda de leitura',hour(52),hour(53),'Salão de convivência');
  for(const [author,message,time] of [[p.moradora.id,'Pessoal, combinamos às sete no portão?',-6],[p.vizinho.id,'Combinado! Vou levar água para o grupo.',-5],[p.moradora.id,'Ótimo. Vamos começar com uma volta leve.',-4]])
    execute('INSERT INTO chat_messages(gid,aid,author,message,sent) VALUES(?,?,?,?,?)',gid,runGroup,author,message,hour(time));
  execute('INSERT INTO chat_messages(gid,peer,author,message,sent) VALUES(?,?,?,?,?)',gid,p.moradora.id,p.moradora.id,'Já reservei o salão. Posso chegar quinze minutos antes?',hour(-2));
  const units=[];
  for(const [person,no] of [[p.moradora,'101'],[p.vizinho,'203']]){
    let unit=demo?'BLOCO A – '+no:'EXEMPLO '+no,n=1,base=unit;
    while(get('SELECT 1 FROM condo_units WHERE gid=? AND code=?',gid,unit))unit=base+' ('+(++n)+')';
    execute('INSERT INTO condo_units VALUES(?,?)',gid,unit);execute('INSERT INTO unit_members VALUES(?,?,?)',gid,person.id,unit);units.push(unit);
  }
  const hall=key('salao'),bbq=key('churrasqueira');
  execute('INSERT INTO spaces VALUES(?,?,?,?)',hall,gid,unused('spaces','Salão de convivência'),1);
  execute('INSERT INTO spaces VALUES(?,?,?,?)',bbq,gid,unused('spaces','Churrasqueira do jardim'),0);
  for(const [tag,space,unit,who,from,to,status,meeting] of [
    ['pedido-sala',hall,units[0],p.moradora.id,52,53,'pending',key('encontro')],
    ['reserva',bbq,units[1],p.vizinho.id,73,76,'approved',null],['espera',bbq,units[0],p.moradora.id,73,76,'waiting',null]
  ])execute('INSERT INTO bookings VALUES(?,?,?,?,?,?,?,?)',key(tag),space,unit,who,hour(from),hour(to),status,meeting);
  // No condomínio escolhido, o registro ilustrativo da piscina fica no histórico.
  let start=demo?-1:-48,end=demo?5:-42;
  while(get('SELECT 1 FROM pool_slots WHERE gid=? AND starts<? AND ends>?',gid,hour(end),hour(start))){start-=24;end-=24;}
  execute('INSERT INTO pool_slots VALUES(?,?,?,?,?,?,?)',key('piscina'),gid,name('Piscina da tarde'),hour(start),hour(end),12,2);
  execute('INSERT INTO pool_passes(id,slot,unit,issuer,visitor,code,state) VALUES(?,?,?,?,?,?,?)',key('visita'),key('piscina'),units[0],p.moradora.id,'Beatriz Lima',randomBytes(8).toString('hex').toUpperCase(),demo?'issued':'revoked');
  if(demo)execute('INSERT INTO porters VALUES(?,?)',gid,p.portaria.id);
  execute('INSERT INTO sample_batches VALUES(?)',gid);
}
module.exports={demoGroup,examplePack,sharedExamples,sqliteExamples};
