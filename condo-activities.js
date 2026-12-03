const categories = ['Esportes','Bem-estar','Cultura','Lazer','Outros'];
const schema = `
  CREATE TABLE IF NOT EXISTS activity_groups (
    id TEXT PRIMARY KEY, gid TEXT NOT NULL REFERENCES condos ON DELETE CASCADE, name TEXT NOT NULL, category TEXT NOT NULL,
    description TEXT NOT NULL, creator TEXT NOT NULL, UNIQUE(gid,name COLLATE NOCASE));
  CREATE TABLE IF NOT EXISTS activity_members (
    aid TEXT REFERENCES activity_groups ON DELETE CASCADE, gid TEXT NOT NULL, uid TEXT NOT NULL,
    PRIMARY KEY(aid,uid), FOREIGN KEY(gid,uid) REFERENCES condo_people ON DELETE CASCADE);
  CREATE TABLE IF NOT EXISTS activity_meetings (
    id TEXT PRIMARY KEY, aid TEXT NOT NULL REFERENCES activity_groups ON DELETE CASCADE, title TEXT NOT NULL,
    starts TEXT NOT NULL, ends TEXT NOT NULL, place TEXT NOT NULL);`;

function group(c,id) {
  const row = c.one('SELECT * FROM activity_groups WHERE gid=? AND id=?',c.gid,id || '');
  if (!row) c.fail(404,'Grupo indisponível.');
  return row;
}
function member(c,id) {
  const row = group(c,id);
  if (!c.one('SELECT 1 FROM activity_members WHERE aid=? AND uid=?',row.id,c.actor.id)) c.fail(403,'Entre neste grupo para participar.');
  return row;
}
function list(c) {
  const groups = c.all(`SELECT a.id,a.name,a.category,a.description,
    (SELECT count(*) FROM activity_members m WHERE m.aid=a.id) AS total,
    EXISTS(SELECT 1 FROM activity_members m WHERE m.aid=a.id AND m.uid=?) AS joined
    FROM activity_groups a WHERE a.gid=? ORDER BY a.category,a.name COLLATE NOCASE`,c.actor.id,c.gid);
  return {categories,groups,canCreate:c.admin || c.actor.role !== 'professional'};
}
function details(c) {
  const row = member(c,c.query.get('id'));
  const members = c.all('SELECT uid FROM activity_members WHERE aid=?',row.id).map(m => c.state.users.find(u => u.id === m.uid)?.name || 'Participante');
  const meetings = c.all('SELECT * FROM activity_meetings WHERE aid=? AND ends>? ORDER BY starts',row.id,c.now);
  return {name:row.name,members,meetings};
}
function create(c) {
  c.residentOnly(c);
  const name=c.string(c.body.name,80,'nome'), description=c.string(c.body.description,400,'descrição'), category=c.body.category;
  if (!categories.includes(category)) c.fail(400,'Escolha uma categoria.');
  return c.once(() => {
    if (c.one('SELECT id FROM activity_groups WHERE gid=? AND name=? COLLATE NOCASE',c.gid,name)) c.fail(409,'Já existe um grupo com este nome.');
    const id=c.id();
    c.run('INSERT INTO activity_groups VALUES(?,?,?,?,?,?)',id,c.gid,name,category,description,c.actor.id);
    c.run('INSERT INTO activity_members VALUES(?,?,?)',id,c.gid,c.actor.id);
    return {id};
  });
}
function membership(c) {
  const {id,join}=c.body; group(c,id);
  if (typeof join !== 'boolean') c.fail(400,'Escolha entrar ou sair.');
  if (join) c.run('INSERT OR IGNORE INTO activity_members VALUES(?,?,?)',id,c.gid,c.actor.id);
  else c.run('DELETE FROM activity_members WHERE aid=? AND uid=?',id,c.actor.id);
  return {joined:join};
}
function meeting(c) {
  const row=member(c,c.body.id);
  return c.once(() => {
    const starts=c.date(c.body.starts), ends=c.date(c.body.ends), title=c.string(c.body.title,100,'título'), place=c.string(c.body.place,100,'local');
    if (starts<=c.now || ends<=starts) c.fail(400,'Escolha um período futuro e um término após o início.');
    const id=c.id();
    c.run('INSERT INTO activity_meetings VALUES(?,?,?,?,?,?)',id,row.id,title,starts,ends,place);
    return {id};
  });
}
module.exports = {schema,member,routes:{
  'GET activities':list,'GET activity':details,'POST activities':create,'POST membership':membership,'POST meetings':meeting
}};
