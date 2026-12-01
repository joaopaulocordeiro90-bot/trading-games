const fs=require('node:fs'),assert=require('node:assert/strict'),A=require('../campaign-multimodal-admin.js'),E=require('../campaign-multimodal-engine.js');
for(const id of [2,3]){
 const l=JSON.parse(fs.readFileSync('data/campaign/levels/level'+id+'.json'));A.validate(l);
 const old=structuredClone(l);A.reconcile(l);
 for(let i=0;i<l.rounds;i++)for(let j=0;j<4;j++)assert.deepEqual(l.scenario.rounds[i].offers_exw[j].logistics,old.scenario.rounds[i].offers_exw[j].logistics);
 const r=l.scenario.rounds[0],o=r.offers_exw[0],tariff=r.rail_tariffs[o.logistics.rail.terminal];r.rail_tariffs[o.logistics.rail.terminal]+=25;r.usd+=.02;r.road_index+=10;o.price_brl_saca+=1;A.reconcile(l);
 assert.equal(o.logistics.rail.rail_brl_t,tariff+25);assert.equal(o.logistics.rail.brl_t,o.logistics.rail.feeder_brl_t+tariff+25);assert.equal(o.ref_cambio,r.usd);assert(Math.abs(r.impact_next.usd_brl-(l.scenario.rounds[1].usd-r.usd))<1e-6);assert(Number.isFinite(E.calc(l,r,o,'rail').basis));
 r.usd=0;assert.throws(()=>A.reconcile(l),/dólar/);
 console.log('ADMIN L'+id+' OK: invariância, reconciliação de tarifas e rejeição de dados inválidos');
}
