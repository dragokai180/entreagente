const { member } = require('./condo-activities');
const schema = `
  CREATE TABLE IF NOT EXISTS chat_messages (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, gid TEXT NOT NULL REFERENCES condos ON DELETE CASCADE,
    aid TEXT REFERENCES activity_groups ON DELETE CASCADE, peer TEXT, author TEXT NOT NULL, message TEXT NOT NULL, sent TEXT NOT NULL,
    CHECK((aid IS NULL) <> (peer IS NULL)), FOREIGN KEY(gid,peer) REFERENCES condo_people ON DELETE CASCADE);
  CREATE INDEX IF NOT EXISTS chat_by_group ON chat_messages(gid,aid,seq);
  CREATE INDEX IF NOT EXISTS chat_by_peer ON chat_messages(gid,peer,seq);`;
const name = (c,id) => c.state.users.find(u=>u.id===id)?.name || 'Ex-participante';
function scope(c,type,id) {
  if (type === 'group') {
    const row=member(c,id);
    return {aid:id,peer:null,title:row.name};
  }
  if (type !== 'admin' || !c.group.members.includes(id) || (id!==c.actor.id && !c.admin)) c.fail(403,'Conversa indisponível.');
  return {aid:null,peer:id,title:id===c.actor.id?'Administração do condomínio':'Atendimento · '+name(c,id)};
}
function list(c) {
  const groups=c.all(`SELECT a.id,a.name FROM activity_groups a JOIN activity_members m ON m.aid=a.id
    WHERE a.gid=? AND m.uid=? ORDER BY a.name`,c.gid,c.actor.id);
  const privateChats=c.admin ? c.all('SELECT peer,MAX(seq) AS last FROM chat_messages WHERE gid=? AND peer IS NOT NULL AND peer<>? GROUP BY peer ORDER BY last DESC',c.gid,c.actor.id).map(row=>({id:row.peer,name:name(c,row.peer)})) : [];
  return {groups,privateChats,actor:c.actor.id};
}
function history(c) {
  const thread=scope(c,c.query.get('type'),c.query.get('id'));
  const before=Number(c.query.get('before')||Number.MAX_SAFE_INTEGER);
  if (!Number.isSafeInteger(before)||before<1) c.fail(400,'Página de mensagens inválida.');
  const rows=c.all('SELECT seq,author,message,sent FROM chat_messages WHERE gid=? AND aid IS ? AND peer IS ? AND seq<? ORDER BY seq DESC LIMIT 51',c.gid,thread.aid,thread.peer,before);
  const messages=rows.slice(0,50).reverse().map(m=>({seq:m.seq,message:m.message,sent:m.sent,mine:m.author===c.actor.id,name:name(c,m.author)}));
  return {title:thread.title,messages,more:rows.length>50};
}
function sendMessage(c) {
  const thread=scope(c,c.body.type,c.body.id);
  const text=c.string(c.body.message,2000,'mensagem');
  return c.once(()=>{
    const write=c.run('INSERT INTO chat_messages(gid,aid,peer,author,message,sent) VALUES(?,?,?,?,?,?)',
      c.gid,thread.aid,thread.peer,c.actor.id,text,c.now);
    return {seq:Number(write.lastInsertRowid)};
  });
}
module.exports={schema,routes:{'GET chats':list,'GET messages':history,'POST messages':sendMessage}};
