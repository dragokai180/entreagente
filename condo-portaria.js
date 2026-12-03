const schema = `
 CREATE TABLE IF NOT EXISTS porters(gid TEXT NOT NULL REFERENCES condos ON DELETE CASCADE,uid TEXT NOT NULL,PRIMARY KEY(gid,uid));
 CREATE TRIGGER IF NOT EXISTS desk_departed AFTER DELETE ON condo_people BEGIN
   DELETE FROM porters WHERE gid=OLD.gid AND uid=OLD.uid; END;`;
function list(c) {
  c.adminOnly(c);
  return c.all('SELECT uid FROM porters WHERE gid=?',c.gid).map(p=>({id:p.uid,name:c.state.users.find(u=>u.id===p.uid)?.name||'Conta removida'}));
}
function assign(c) {
  c.adminOnly(c);
  const identifier=c.string(c.body.identifier,254,'e-mail ou ID');
  const id=c.accountIdFor(identifier);
  if(!id)c.fail(404,'Conta não encontrada. Confira o e-mail ou ID de acesso.');
  if(c.body.action==='grant') c.run('INSERT OR IGNORE INTO porters VALUES(?,?)',c.gid,id);
  else if(c.body.action==='revoke')c.run('DELETE FROM porters WHERE gid=? AND uid=?',c.gid,id);
  else c.fail(400,'Escolha conceder ou revogar acesso.');
  return {ok:true};
}
module.exports={schema,routes:{'GET porters':list,'POST porters':assign}};
