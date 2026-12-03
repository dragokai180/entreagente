const { member } = require('./condo-activities');
const schema = `
 CREATE TABLE IF NOT EXISTS spaces(id TEXT PRIMARY KEY, gid TEXT NOT NULL REFERENCES condos ON DELETE CASCADE,
   name TEXT NOT NULL, approval INTEGER NOT NULL, UNIQUE(gid,name COLLATE NOCASE));
 CREATE TABLE IF NOT EXISTS condo_units(gid TEXT NOT NULL REFERENCES condos ON DELETE CASCADE, code TEXT NOT NULL, PRIMARY KEY(gid,code));
 CREATE TABLE IF NOT EXISTS unit_members(gid TEXT NOT NULL,uid TEXT NOT NULL,unit TEXT NOT NULL, PRIMARY KEY(gid,uid),
   FOREIGN KEY(gid,uid) REFERENCES condo_people ON DELETE CASCADE, FOREIGN KEY(gid,unit) REFERENCES condo_units ON DELETE CASCADE);
 CREATE TABLE IF NOT EXISTS bookings(id TEXT PRIMARY KEY,space TEXT NOT NULL REFERENCES spaces ON DELETE CASCADE,
   unit TEXT,owner TEXT NOT NULL,starts TEXT NOT NULL,ends TEXT NOT NULL,status TEXT NOT NULL,
   meeting TEXT REFERENCES activity_meetings ON DELETE SET NULL);
 CREATE TABLE IF NOT EXISTS booking_promotions(booking TEXT PRIMARY KEY REFERENCES bookings ON DELETE CASCADE, promoted TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS bookings_calendar ON bookings(space,starts,ends,status);`;
const active = "('approved','pending','blocked')";
function bookingUnit(c,input) {
  const own=c.one('SELECT unit FROM unit_members WHERE gid=? AND uid=?',c.gid,c.actor.id)?.unit;
  if(!c.admin && input && input!==own) c.fail(403,'Escolha sua própria unidade.');
  const unit=c.admin && input ? input : own;
  if(!unit || !c.one('SELECT 1 FROM condo_units WHERE gid=? AND code=?',c.gid,unit)) c.fail(400,'A administração deve vincular a unidade primeiro.');
  return unit;
}
function assign(c) {
  c.adminOnly(c);
  const user=c.state.users.find(u=>u.id===c.body.uid && c.group.members.includes(u.id));
  if(!user || user.role==='professional') c.fail(400,'Selecione um morador do condomínio.');
  const code=c.string(c.body.unit,40,'unidade').toLocaleUpperCase('pt-BR');
  c.run('INSERT OR IGNORE INTO condo_units VALUES(?,?)',c.gid,code);
  c.run('INSERT INTO unit_members VALUES(?,?,?) ON CONFLICT(gid,uid) DO UPDATE SET unit=excluded.unit',c.gid,user.id,code);
  return {unit:code};
}
function createSpace(c) {
  c.adminOnly(c); const name=c.string(c.body.name,80,'nome do espaço');
  if(typeof c.body.approval!=='boolean') c.fail(400,'Escolha a regra de aprovação.');
  return c.once(()=>{
    if(c.one('SELECT id FROM spaces WHERE gid=? AND name=? COLLATE NOCASE',c.gid,name)) c.fail(409,'Este espaço já está cadastrado.');
    const id=c.id();c.run('INSERT INTO spaces VALUES(?,?,?,?)',id,c.gid,name,Number(c.body.approval));return {id};
  });
}
function spaceFor(c,id) {
  const space=c.one('SELECT * FROM spaces WHERE gid=? AND id=?',c.gid,id||'');
  if(!space)c.fail(404,'Espaço indisponível.');return space;
}
function overlaps(c,space,starts,ends) {
  return c.one('SELECT 1 FROM bookings WHERE space=? AND starts<? AND ends>? AND status IN '+active,space,ends,starts);
}
function olderWaiting(c,space,starts,ends,position=Number.MAX_SAFE_INTEGER) {
  return c.one(`SELECT count(*) AS total FROM bookings b JOIN spaces s ON b.space=s.id
    WHERE b.space=? AND b.status='waiting' AND b.starts>? AND b.starts<? AND b.ends>? AND b.rowid<?
    AND EXISTS(SELECT 1 FROM unit_members u WHERE u.gid=s.gid AND u.unit=b.unit)`,
    space,c.now,ends,starts,position).total;
}
function promote(c,space) {
  const queue=c.all(`SELECT b.*,b.rowid AS position,s.approval FROM bookings b JOIN spaces s ON s.id=b.space
    WHERE b.space=? AND b.status='waiting' AND b.starts>? ORDER BY b.rowid`,space,c.now);
  for(const b of queue){
    if(!c.one('SELECT 1 FROM unit_members WHERE gid=? AND unit=?',c.gid,b.unit)) continue;
    if(overlaps(c,space,b.starts,b.ends) || olderWaiting(c,space,b.starts,b.ends,b.position)) continue;
    c.run('UPDATE bookings SET status=? WHERE id=?',b.approval?'pending':'approved',b.id);
    c.run('INSERT INTO booking_promotions VALUES(?,?)',b.id,c.now);
  }
}
function period(c) {
  const starts=c.date(c.body.starts),ends=c.date(c.body.ends);
  if(starts<=c.now || ends<=starts)c.fail(400,'Escolha um período futuro e um término após o início.');
  return {starts,ends};
}
function createBooking(c) {
  const blocked=c.body.block===true;
  if(blocked)c.adminOnly(c);else c.residentOnly(c);
  const space=spaceFor(c,c.body.space),unit=blocked?null:bookingUnit(c,c.body.unit);
  return c.once(()=>{
    const {starts,ends}=period(c);
    const meeting=c.body.meeting || null;
    if(meeting){
      const m=c.one('SELECT aid,starts,ends FROM activity_meetings WHERE id=?',meeting);
      if(!m)c.fail(404,'Encontro indisponível.');member(c,m.aid);
      if(blocked || m.starts!==starts || m.ends!==ends)c.fail(400,'Use o mesmo período do encontro.');
    }
    promote(c,space.id);
    const occupied=overlaps(c,space.id,starts,ends) || (!blocked && olderWaiting(c,space.id,starts,ends));
    if(occupied && (blocked || c.body.wait!==true))c.fail(409,'Horário ocupado. Se desejar, marque a opção de fila de espera.');
    if(occupied && c.one("SELECT id FROM bookings WHERE space=? AND starts=? AND ends=? AND unit=? AND status IN ('waiting','approved','pending')",space.id,starts,ends,unit))c.fail(409,'Sua unidade já tem uma solicitação para este horário.');
    const status=occupied?'waiting':blocked?'blocked':space.approval&&!c.admin?'pending':'approved';
    const id=c.id();
    c.run('INSERT INTO bookings VALUES(?,?,?,?,?,?,?,?)',id,space.id,unit,c.actor.id,starts,ends,status,meeting);
    return {id,status};
  });
}
function changeBooking(c) {
  const b=c.one('SELECT b.* FROM bookings b JOIN spaces s ON s.id=b.space WHERE b.id=? AND s.gid=?',c.body.id||'',c.gid);
  if(!b)c.fail(404,'Reserva indisponível.');
  const action=c.body.action;
  if(!['approve','deny','cancel'].includes(action))c.fail(400,'Escolha uma ação válida.');
  if(action!=='cancel'||!b.unit)c.adminOnly(c);
  if(!c.admin && bookingUnit(c)!==b.unit)c.fail(403,'Esta reserva pertence a outra unidade.');
  const status={approve:'approved',deny:'denied',cancel:'cancelled'}[action];
  if(b.status===status)return {id:b.id,status};
  if(b.ends<=c.now || (action==='cancel'?!['approved','pending','blocked','waiting'].includes(b.status):b.status!=='pending'))c.fail(409,'Esta reserva já mudou de situação.');
  c.run('UPDATE bookings SET status=? WHERE id=?',status,b.id);
  if(status==='cancelled' || status==='denied') promote(c,b.space);
  return {id:b.id,status};
}
function agenda(c) {
  // O tempo e a troca de unidade também podem liberar o próximo da fila.
  const available=c.all(`SELECT DISTINCT b.space FROM bookings b JOIN spaces s ON s.id=b.space
    WHERE s.gid=? AND b.status='waiting' AND b.starts>?
    AND EXISTS(SELECT 1 FROM unit_members u WHERE u.gid=s.gid AND u.unit=b.unit)
    AND NOT EXISTS(SELECT 1 FROM bookings x WHERE x.space=b.space AND x.starts<b.ends AND x.ends>b.starts AND x.status IN `+active+')',c.gid,c.now);
  if(available.length)c.transaction(()=>{for(const {space} of available)promote(c,space);});
  const own=c.one('SELECT unit FROM unit_members WHERE gid=? AND uid=?',c.gid,c.actor.id)?.unit || null;
  const spaces=c.all('SELECT id,name,approval FROM spaces WHERE gid=? ORDER BY name',c.gid);
  const bookings=c.all(`SELECT b.id,b.rowid AS ordinal,b.space,b.starts,b.ends,b.unit,b.status,b.meeting,p.promoted FROM bookings b JOIN spaces s ON s.id=b.space LEFT JOIN booking_promotions p ON p.booking=b.id
    WHERE s.gid=? AND b.ends>? ORDER BY b.starts,b.rowid`,c.gid,c.now).filter(b=>c.admin || (own && b.unit===own) || ['pending','approved','blocked'].includes(b.status))
    .map(b=>({...b,ordinal:undefined,status:b.status==='waiting' && b.starts<=c.now?'expired':b.status,position:b.status==='waiting'&&b.starts>c.now?1+olderWaiting(c,b.space,b.starts,b.ends,b.ordinal):null,unit:c.admin || b.unit===own?b.unit:null,managed:c.admin || !!own && b.unit===own,meeting:undefined}));
  const meetings=c.all(`SELECT m.id,m.title,m.starts,m.ends,m.place,a.name AS activity FROM activity_meetings m
    JOIN activity_groups a ON a.id=m.aid JOIN activity_members am ON am.aid=a.id
    WHERE a.gid=? AND am.uid=? AND m.ends>? ORDER BY m.starts`,c.gid,c.actor.id,c.now).map(m=>{
      const reservation=c.one('SELECT s.name,b.status FROM bookings b JOIN spaces s ON s.id=b.space WHERE b.meeting=? AND b.status IN '+active+' ORDER BY b.rowid LIMIT 1',m.id);
      return {...m,reservation:reservation || null};
    });
  const events=c.state.posts.filter(p=>p.communityId===c.gid && p.kind==='event' && !p.hidden && p.startsAt>c.now)
    .map(p=>({id:p.id,title:p.text||'Evento com foto',starts:p.startsAt,place:p.place,official:!!p.official}));
  const people=c.admin?c.state.users.filter(u=>c.group.members.includes(u.id)&&u.role!=='professional').map(u=>({id:u.id,name:u.name,unit:c.one('SELECT unit FROM unit_members WHERE gid=? AND uid=?',c.gid,u.id)?.unit||null})):[];
  const units=c.admin?c.all('SELECT code FROM condo_units WHERE gid=? ORDER BY code',c.gid).map(r=>r.code):[];
  return {admin:c.admin,canBook:c.admin||c.actor.role!=='professional',own,units,people,spaces,bookings,meetings,events};
}
module.exports = {schema,bookingUnit,overlaps,routes:{'GET agenda':agenda,'POST units':assign,'POST spaces':createSpace,
  'POST bookings':createBooking,'POST booking-action':changeBooking}};
