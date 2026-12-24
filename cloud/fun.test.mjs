// Fun: an armed device is told to redirect presses; ends on hit count, clock, or Stop.
// run: node cloud/fun.test.mjs
import assert from 'node:assert';
import worker from './notify-worker.js';
const env={SUBS:{map:new Map(),async get(k){return this.map.get(k);},async put(k,v){this.map.set(k,v);},async delete(k){this.map.delete(k);},
  async list(o){const p=(o&&o.prefix)||'';return{keys:[...this.map.keys()].filter(k=>k.startsWith(p)).map(name=>({name})),list_complete:true};}},ADMIN_TOKEN:'tk',CAP:'50'};
const call=async(path,body)=>(await worker.fetch(new Request('https://x'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),env,{})).json();
env.SUBS.map.set('dev:d1',JSON.stringify({id:'d1',status:'approved',lastSeen:Date.now()}));
assert.equal((await call('/status',{deviceId:'d1'})).fun,null);
assert.equal((await call('/fun-set',{deviceId:'d1',title:'x'})).error,'unauthorized');
assert.equal((await call('/fun-set',{token:'tk',deviceId:'d1',title:''})).ok,false);
const s=await call('/fun-set',{token:'tk',deviceId:'d1',title:'Classroom of the Elite Season 2',ep:6,minutes:99999,maxHits:2});
assert.equal(s.ok,true); assert(s.fun.until-Date.now()<=720*60000+1000,'12h ceiling');
let st=await call('/status',{deviceId:'d1'}); assert.equal(st.fun.title,'Classroom of the Elite Season 2'); assert.equal(st.fun.ep,6);
await call('/fun-hit',{deviceId:'d1'}); await call('/fun-hit',{deviceId:'d1'});
assert.equal((await call('/status',{deviceId:'d1'})).fun,null,'ends after maxHits');
await call('/fun-set',{token:'tk',deviceId:'d1',title:'a',ep:1});
await call('/fun-set',{token:'tk',deviceId:'d1',clear:true});
assert.equal((await call('/status',{deviceId:'d1'})).fun,null,'Stop');
const r=JSON.parse(env.SUBS.map.get('dev:d1')); r.fun={title:'a',ep:1,until:Date.now()-1,maxHits:5,hits:0}; env.SUBS.map.set('dev:d1',JSON.stringify(r));
assert.equal((await call('/status',{deviceId:'d1'})).fun,null,'ends on clock');
console.log('fun: ok');
