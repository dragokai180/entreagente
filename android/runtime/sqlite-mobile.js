const fs=require('node:fs');

// SQL.js runs one database per environment. A write is durable before its HTTP response.
function databaseClass(SQL){
  return class MobileDatabase{
    constructor(file){this.file=file;this.load();}
    load(){
      this.db=new SQL.Database(fs.existsSync(this.file)?fs.readFileSync(this.file):undefined);
      this.db.run('PRAGMA foreign_keys=ON');this.inTransaction=false;
    }
    save(){
      const bytes=this.db.export();
      this.db.run('PRAGMA foreign_keys=ON');
      fs.writeFileSync(this.file+'.tmp',Buffer.from(bytes));fs.renameSync(this.file+'.tmp',this.file);
    }
    exec(sql){
      const action=sql.trim().toUpperCase();
      if(action==='ROLLBACK'&&!this.inTransaction)return;
      this.db.run(sql);
      if(action.startsWith('BEGIN')){this.inTransaction=true;return;}
      if(action==='ROLLBACK'){this.inTransaction=false;return;}
      if(action==='COMMIT')this.inTransaction=false;
      if(!this.inTransaction){
        try{this.save();}catch(error){this.db.close();this.load();throw error;}
      }
    }
    prepare(sql){
      const rows=(values,first)=>{
        const statement=this.db.prepare(sql);
        try{
          statement.bind(values);
          if(first)return statement.step()?statement.getAsObject():undefined;
          const out=[];while(statement.step())out.push(statement.getAsObject());return out;
        }finally{statement.free();}
      };
      return {get:(...v)=>rows(v,true),all:(...v)=>rows(v,false),run:(...args)=>{
        this.db.run(sql,args);
        const result={changes:this.db.getRowsModified(),lastInsertRowid:this.db.exec('SELECT last_insert_rowid()')[0].values[0][0]};
        if(!this.inTransaction)this.save();
        return result;
      }};
    }
    close(){this.db.close();}
  };
}
module.exports={databaseClass};
