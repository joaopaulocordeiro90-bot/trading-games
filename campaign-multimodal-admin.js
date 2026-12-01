(function(root,factory){const a=factory();if(typeof module==='object'&&module.exports)module.exports=a;else root.TGMultiAdmin=a;})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const round5=n=>Math.round(n/5)*5,fix=n=>Math.round(n*1e6)/1e6;
function validate(l){
 const check=(ok,msg)=>{if(!ok)throw Error(msg);};
 const number=(v,min,max,msg)=>check(Number.isFinite(v)&&v>=min&&v<=max,msg);
 check([2,3].includes(l.id),'Level multimodal inválido');
 check(l.fixedPort==='santos'&&l.targetVolumeT===60000,'Escopo fixo: Santos, 60.000 t');
 check(l.rounds===(l.id===2?5:6)&&l.scenario?.rounds?.length===l.rounds,'Quantidade de rodadas inválida');
 number(l.fixedFobbingUsdT,0,100,'Fobbing inválido');number(l.fixedFreightUsdT,0,200,'Marítimo inválido');number(l.fixedSaleBasisCentBu,-500,800,'Venda inválida');number(l.targetBasisCentBu,-500,l.fixedSaleBasisCentBu,'Meta acima da venda ou inválida');
 for(const [i,r] of l.scenario.rounds.entries()){
  const p='R'+(i+1)+': ';check(r.round===i+1&&r.offers_exw?.length===4,p+'quatro ofertas obrigatórias');number(r.usd,1,15,p+'dólar inválido');number(r.cbot_cent_bu,200,3000,p+'Chicago inválida');number(r.road_index,25,300,p+'índice rodoviário inválido');number(r.feeder_index,25,300,p+'índice de acesso inválido');number(r.physical_reference?.price_brl_sc,20,500,p+'físico inválido');
  for(const k of ['rio_verde','rondonopolis'])number(r.rail_tariffs?.[k],0,1500,p+'tarifa ferroviária inválida');
  for(const k of ['master_news','market_signal','previous_news_review'])check(typeof r[k]==='string'&&r[k].trim(),p+'texto ausente: '+k);
  check(new Set(r.offers_exw.map(o=>o.id)).size===4&&new Set(r.offers_exw.map(o=>o.city)).size===4,p+'ofertas duplicadas');
  for(const o of r.offers_exw){number(o.price_brl_saca,20,500,p+'preço inválido');number(o.volume_t,1,60000,p+'volume inválido');check(Number.isInteger(o.volume_t),p+'volume inteiro exigido');check(o.destination_port==='Santos'&&o.freight_reference&&o.logistics?.road&&o.logistics?.rail,p+'referência logística ausente');number(o.freight_reference.road_santos_brl_t,0,1500,p+'frete-base inválido');number(o.freight_reference.feeder_brl_t,0,1500,p+'acesso-base inválido');check(['rio_verde','rondonopolis'].includes(o.logistics.rail.terminal),p+'terminal inválido');if(o.logistics.rail_alt){check(l.id===3&&o.logistics.rail_alt.terminal!==o.logistics.rail.terminal,p+'terminal alternativo inválido');number(o.freight_reference.alternative_rio_verde_brl_t,0,1500,p+'referência alternativa inválida');}}
 }
 return true;
}
function reconcile(l){
 validate(l);
 const rs=l.scenario.rounds;
 for(const [i,r] of rs.entries()){
  r.news=r.market_headline=r.master_news;r.rail_brl_t=r.rail_tariffs.rio_verde;
  for(const o of r.offers_exw){const f=o.freight_reference,term=o.logistics.rail.terminal,road=round5(f.road_santos_brl_t*r.road_index/100),feed=round5(f.feeder_brl_t*r.feeder_index/100),rail=r.rail_tariffs[term];o.ref_cambio=r.usd;o.ref_cbot_cent_bu=r.cbot_cent_bu;o.freight_brl_t_santos=road;o.logistics.road.brl_t=road;o.rail_brl_t=rail;o['freight_brl_t_'+term]=feed;Object.assign(o.logistics.rail,{feeder_brl_t:feed,rail_brl_t:rail,brl_t:feed+rail});
   if(o.logistics.rail_alt){const a=o.logistics.rail_alt,ff=round5(f.alternative_rio_verde_brl_t*r.feeder_index/100),rr=r.rail_tariffs[a.terminal];Object.assign(a,{feeder_brl_t:ff,rail_brl_t:rr,brl_t:ff+rr});}
   if(o.price_reference?.kind==='observed_screen_reference')o.price_reference.scenario_adjustment_brl_sc=fix(o.price_brl_saca-o.price_reference.brl_sc);
  }
  const n=rs[i+1];if(n)r.impact_next={...r.impact_next,cbot_cent_bu:fix(n.cbot_cent_bu-r.cbot_cent_bu),usd_brl:fix(n.usd-r.usd),rail_brl_t:fix(n.rail_tariffs.rio_verde-r.rail_tariffs.rio_verde),rail_rondonopolis_brl_t:fix(n.rail_tariffs.rondonopolis-r.rail_tariffs.rondonopolis),road_index:fix(n.road_index-r.road_index),feeder_index:fix(n.feeder_index-r.feeder_index),physical_reference_brl_sc:fix(n.physical_reference.price_brl_sc-r.physical_reference.price_brl_sc)};else delete r.impact_next;
 }
 return l;
}
return {validate,reconcile};
});
