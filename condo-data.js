const { sqliteExamples } = require('./sample-data');
const { createHash, randomUUID } = require('node:crypto');
const { fail, manages, communityForMember } = require('./communities');
const { readJson } = require('./http-json');
const activities = require('./condo-activities');

const chat = require('./condo-chat');
const bookings = require('./condo-bookings');
const pool = require('./condo-pool');
const portaria = require('./condo-portaria');
const modules = [activities,chat,bookings,pool,portaria];
const one = (db, sql, ...args) => db.prepare(sql).get(...args);
const all = (db, sql, ...args) => db.prepare(sql).all(...args);
const run = (db, sql, ...args) => db.prepare(sql).run(...args);
function atomic(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const result = fn(); db.exec('COMMIT'); return result; }
  catch (error) { db.exec('ROLLBACK'); throw error; }
}
function string(value, max, label) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) fail(400, 'Confira o campo ' + label + '.');
  return value.trim();
}
function date(value) {
  if (typeof value !== 'string' || !/(Z|[+-]\d\d:\d\d)$/i.test(value) || !Number.isFinite(Date.parse(value))) fail(400,'Informe a data e o horário.');
  return new Date(value).toISOString();
}
function adminOnly(c) { if (!c.admin) fail(403,'Esta ação pertence à administração do condomínio.'); }
function residentOnly(c) { if (!c.admin && c.actor.role === 'professional') fail(403,'Esta ação exige um perfil de morador.'); }
function createCondoStore(path, state, DatabaseSync = require('node:sqlite').DatabaseSync) {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS condos (gid TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS condo_people (gid TEXT, uid TEXT, PRIMARY KEY(gid,uid), FOREIGN KEY(gid) REFERENCES condos ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS condo_requests (gid TEXT, uid TEXT, token TEXT, digest TEXT NOT NULL, result TEXT NOT NULL,
      PRIMARY KEY(gid,uid,token), FOREIGN KEY(gid,uid) REFERENCES condo_people ON DELETE CASCADE);`);
  db.exec('CREATE TABLE IF NOT EXISTS sample_batches(gid TEXT PRIMARY KEY REFERENCES condos ON DELETE CASCADE)');
  for (const module of modules) db.exec(module.schema);
  let signature;
  function syncPeople(snapshot) {
    const groups = snapshot.communities.map(g => [g.id,g.members]);
    const users = new Set(snapshot.users.map(u=>u.id));
    const signatureNow = JSON.stringify([groups,[...users]]);
    if (signature === signatureNow) return;
    atomic(db, () => {
      for (const {uid} of all(db,'SELECT DISTINCT uid FROM porters')) if(!users.has(uid)) run(db,'DELETE FROM porters WHERE uid=?',uid);
      const map = new Map(groups.map(([id,users]) => [id,new Set(users)]));
      for (const {gid} of all(db,'SELECT gid FROM condos')) if (!map.has(gid)) run(db,'DELETE FROM condos WHERE gid=?',gid);
      for (const {gid,uid} of all(db,'SELECT gid,uid FROM condo_people')) {
        if (!map.get(gid)?.has(uid)) run(db,'DELETE FROM condo_people WHERE gid=? AND uid=?',gid,uid);
      }
      for (const [gid,users] of map) {
        run(db,'INSERT OR IGNORE INTO condos VALUES(?)',gid);
        for (const uid of users) run(db,'INSERT OR IGNORE INTO condo_people VALUES(?,?)',gid,uid);
      }
    });
    signature = signatureNow;
  }
  syncPeople(state);
  const handlers = Object.assign({}, ...modules.map(m => m.routes));
  async function handle(req,res,url,auth,send) {
    if (url.pathname === '/api/portaria' && req.method === 'GET') {
      const actor=auth.current(req)?.account;
      if(!actor)fail(401,'Entre na sua conta.');
      const assigned=new Set(all(db,'SELECT gid FROM porters WHERE uid=?',actor.id).map(r=>r.gid));
      send(res,200,{communities:state.communities.filter(g=>manages(g,actor.id)||assigned.has(g.id)).map(g=>({id:g.id,name:g.name}))});return true;
    }
    const match = /^\/api\/condominiums\/([A-Za-z0-9_-]+)\/([a-z-]+)$/.exec(url.pathname);
    if (!match) return false;
    const [,gid,resource] = match;
    const handler = handlers[req.method + ' ' + resource];
    if (!handler) fail(404,'Operação indisponível.');
    const body = req.method === 'POST' ? await readJson(req) : {};
    const actor = auth.current(req)?.account;
    if (!actor) fail(401,'Entre na sua conta.');
    syncPeople(state);
    const porter = ['pool-lookup','pool-admit'].includes(resource) && !!one(db,'SELECT 1 FROM porters WHERE gid=? AND uid=?',gid,actor.id);
    const group = porter ? state.communities.find(g=>g.id===gid) : communityForMember(state.communities,gid,actor.id);
    if(!group) fail(403,'Condomínio indisponível.');
    const context = { gid, actor, group, state, porter, accountIdFor:auth.accountIdFor, admin:manages(group,actor.id), body, query:url.searchParams,
      transaction:fn=>req.method==='POST'?fn():atomic(db,fn),
      id:randomUUID, now:new Date().toISOString(), fail, string, date, adminOnly, residentOnly,
      one:(sql,...args)=>one(db,sql,...args), all:(sql,...args)=>all(db,sql,...args), run:(sql,...args)=>run(db,sql,...args) };
    function perform() {
      context.once = fn => {
        if (body.requestId === undefined) return fn();
        const token = string(body.requestId,80,'identificador do envio');
        const digest = createHash('sha256').update(resource+JSON.stringify(body)).digest('hex');
        const previous = context.one('SELECT digest,result FROM condo_requests WHERE gid=? AND uid=? AND token=?',gid,actor.id,token);
        if (previous) {
          if (previous.digest !== digest) fail(409,'Este envio já foi usado com outros dados.');
          return JSON.parse(previous.result);
        }
        const result = fn();
        context.run('INSERT INTO condo_requests VALUES(?,?,?,?,?)',gid,actor.id,token,digest,JSON.stringify(result));
        return result;
      };
      return handler(context);
    }
    const result = req.method === 'POST' ? atomic(db,perform) : perform();
    send(res,200,result); return true;
  }
  return {handle,syncPeople,close:()=>db.close(),populate:(pack,presenter,demo)=>atomic(db,()=>sqliteExamples(db,pack,presenter,demo))};
}
module.exports = {createCondoStore};
