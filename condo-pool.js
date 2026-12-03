const {randomBytes} = require('node:crypto');
const {bookingUnit} = require('./condo-bookings');
const schema = `
 CREATE TABLE IF NOT EXISTS pool_slots(id TEXT PRIMARY KEY,gid TEXT NOT NULL REFERENCES condos ON DELETE CASCADE,
   name TEXT NOT NULL, starts TEXT NOT NULL, ends TEXT NOT NULL, capacity INTEGER NOT NULL, quota INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS pool_passes(id TEXT PRIMARY KEY,slot TEXT NOT NULL REFERENCES pool_slots ON DELETE CASCADE,
   unit TEXT NOT NULL, issuer TEXT NOT NULL, visitor TEXT NOT NULL, code TEXT NOT NULL UNIQUE, state TEXT NOT NULL,
   admitted TEXT, checked_by TEXT);
 CREATE INDEX IF NOT EXISTS passes_by_slot ON pool_passes(slot,unit,state);
 CREATE TRIGGER IF NOT EXISTS pool_unlink AFTER DELETE ON unit_members BEGIN
   UPDATE pool_passes SET state='revoked' WHERE state='issued' AND unit=OLD.unit AND slot IN (SELECT id FROM pool_slots WHERE gid=OLD.gid)
   AND (issuer=OLD.uid OR NOT EXISTS(SELECT 1 FROM unit_members WHERE gid=OLD.gid AND unit=OLD.unit)); END;
 CREATE TRIGGER IF NOT EXISTS pool_move AFTER UPDATE OF unit ON unit_members WHEN OLD.unit<>NEW.unit BEGIN
   UPDATE pool_passes SET state='revoked' WHERE state='issued' AND unit=OLD.unit AND slot IN (SELECT id FROM pool_slots WHERE gid=OLD.gid)
   AND (issuer=OLD.uid OR NOT EXISTS(SELECT 1 FROM unit_members WHERE gid=OLD.gid AND unit=OLD.unit)); END;`;
function status(p,now) {
  if(p.state!=='issued') return p.state;
  if(p.ends<=now)return 'expired';
  return p.starts>now?'scheduled':'valid';
}
function createSlot(c) {
  c.adminOnly(c);
  const name=c.string(c.body.name,80,'nome do período'), starts=c.date(c.body.starts), ends=c.date(c.body.ends);
  const {capacity,quota}=c.body;
  return c.once(()=>{
    if(ends<=starts || ends<=c.now)c.fail(400,'O término deve ser posterior ao início e ao horário atual.');
    if(!Number.isSafeInteger(capacity)||capacity<1||capacity>10000||!Number.isSafeInteger(quota)||quota<1||quota>capacity)c.fail(400,'Confira a lotação e o limite por unidade.');
    if(c.one('SELECT id FROM pool_slots WHERE gid=? AND starts<? AND ends>?',c.gid,ends,starts))c.fail(409,'A piscina já tem um período neste horário.');
    const id=c.id();c.run('INSERT INTO pool_slots VALUES(?,?,?,?,?,?,?)',id,c.gid,name,starts,ends,capacity,quota);return {id};
  });
}
function issue(c) {
  c.residentOnly(c);const unit=bookingUnit(c,c.body.unit);
  const visitor=c.string(c.body.visitor,100,'nome do visitante');
  return c.once(()=>{
    const s=c.one('SELECT * FROM pool_slots WHERE id=? AND gid=?',c.body.slot||'',c.gid);
    if(!s || s.ends<=c.now)c.fail(409,'A emissão para este período está encerrada.');
    if(!c.one('SELECT 1 FROM unit_members WHERE gid=? AND unit=?',c.gid,unit))c.fail(400,'Esta unidade precisa de um morador vinculado.');
    const counts=c.one("SELECT count(*) AS total, count(CASE WHEN unit=? THEN 1 END) AS own FROM pool_passes WHERE slot=? AND state IN ('issued','used')",unit,s.id);
    if(counts.own>=s.quota || counts.total>=s.capacity)c.fail(409,'O limite de convites da unidade ou a lotação do período foi atingido.');
    const id=c.id(); const code=randomBytes(8).toString('hex').toUpperCase();
    c.run("INSERT INTO pool_passes(id,slot,unit,issuer,visitor,code,state) VALUES(?,?,?,?,?,?,'issued')",id,s.id,unit,c.actor.id,visitor,code);
    return {id,code};
  });
}
function pool(c) {
  const own=c.one('SELECT unit FROM unit_members WHERE gid=? AND uid=?',c.gid,c.actor.id)?.unit||null;
  const slots=c.all(`SELECT s.*,(SELECT count(*) FROM pool_passes p WHERE p.slot=s.id AND p.state IN ('issued','used')) AS taken
    FROM pool_slots s WHERE gid=? AND ends>? ORDER BY starts`,c.gid,c.now);
  const passes=c.all(`SELECT p.id,p.visitor,p.unit,p.code,p.state,p.admitted,s.name,s.starts,s.ends FROM pool_passes p JOIN pool_slots s ON s.id=p.slot
    WHERE s.gid=? AND (?=1 OR p.unit=?) ORDER BY s.starts DESC,p.rowid DESC`,c.gid,Number(c.admin),own).map(p=>({...p,status:status(p,c.now)}));
  const units=c.admin?c.all('SELECT DISTINCT unit FROM unit_members WHERE gid=? ORDER BY unit',c.gid).map(r=>r.unit):[];
  return {admin:c.admin,own,canIssue:c.admin||!!own&&c.actor.role!=='professional',units,slots,passes};
}
function revoke(c) {
  const p=c.one('SELECT p.* FROM pool_passes p JOIN pool_slots s ON s.id=p.slot WHERE p.id=? AND s.gid=?',c.body.id||'',c.gid);
  if(!p)c.fail(404,'Convite indisponível.');
  if(!c.admin && bookingUnit(c)!==p.unit)c.fail(403,'Este convite pertence a outra unidade.');
  if(p.state==='used')c.fail(409,'A entrada já foi registrada.');
  c.run("UPDATE pool_passes SET state='revoked' WHERE id=?",p.id);
  return {id:p.id,status:'revoked'};
}
function lookup(c,admit) {
  if(!c.admin && !c.porter)c.fail(403,'Apenas a portaria e a administração podem conferir convites.');
  const code=c.string(c.body.code,32,'código').replace(/[\s-]/g,'').toUpperCase();
  const p=c.one(`SELECT p.id,p.visitor,p.unit,p.state,p.admitted,s.name,s.starts,s.ends FROM pool_passes p JOIN pool_slots s ON s.id=p.slot
    WHERE s.gid=? AND p.code=?`,c.gid,code);
  if(!p)c.fail(404,'Código não encontrado neste condomínio.');
  const current=status(p,c.now);
  if(!admit)return {...p,status:current};
  if(current!=='valid')c.fail(409,'Este convite não permite uma nova entrada.');
  c.run("UPDATE pool_passes SET state='used',admitted=?,checked_by=? WHERE id=?",c.now,c.actor.id,p.id);
  return {...p,status:'used',admitted:c.now};
}
module.exports={schema,routes:{'GET pool':pool,'POST pool-slots':createSlot,'POST pool-passes':issue,'POST pool-revoke':revoke,
  'POST pool-lookup':c=>lookup(c,false),'POST pool-admit':c=>lookup(c,true)}};
