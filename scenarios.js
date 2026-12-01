/* Native trading desk — preview of the two modes. */
(function(){
'use strict';
const $=x=>document.getElementById(x),app=$('desk'),q=new URLSearchParams(location.search),mode=q.get('mode')==='expert'?'expert':'guided',guided=mode==='guided';
const fmt=(x,d=0)=>Number(x||0).toLocaleString('pt-BR',{minimumFractionDigits:d,maximumFractionDigits:d});
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const coords={'Querência|MT':[-12.6093,-52.1828],'Balsas|MA':[-7.5325,-46.0356],'Rio Verde|GO':[-17.7923,-50.9192],'Rio Brilhante|MS':[-21.8019,-54.5461],'Londrina|PR':[-23.3045,-51.1696]};
let engine,data,tab='market',selected=null,map=null,pins=null,timer=null,deadline=0;
const tabs=[['market','Mercado'],['exw','Originação'],['ocean','Frete marítimo'],['china','Venda CFR'],['book','Posição'],['mtm','MTM / P&L']];
const metric=(name,v)=>'<div class="metric"><span>'+esc(name)+'</span><strong>'+esc(v)+'</strong></div>';
const options=(rows,first='Selecione…')=>'<option value="">'+esc(first)+'</option>'+rows.map(([v,t])=>'<option value="'+esc(v)+'">'+esc(t)+'</option>').join('');
const row=(name,value)=>'<p><span class="muted">'+esc(name)+'</span> <strong>'+esc(value)+'</strong></p>';
function setTheme(){document.documentElement.classList.toggle('dark',localStorage.getItem('tg_portal_theme_v4')!=='light');}
function error(e){const x=$('notice');if(x)x.textContent=e?.message||String(e);}
function shell(){
 app.innerHTML='<header class="top"><div><strong>Trading Games</strong> <small>/ '+(guided?'Iniciante':'Expert · prévia técnica')+'</small></div><div class="actions" style="margin:0"><span id="round"></span><span id="clock"></span><button data-action="theme">Tema</button><a class="btn" href="./#cenarios">Sair</a></div></header><div class="desk"><section class="panel"><div class="metrics" id="metrics"></div><div class="eyebrow">NOTÍCIA DA RODADA</div><h2 id="news"></h2><div id="map" aria-label="Mapa das origens"></div><p class="map-caption">Origens geográficas de referência do cenário; fretes são os dados simulados, não cotações calculadas pelo mapa.</p><div id="ports"></div></section><aside class="panel"><nav class="tabs">'+tabs.map(([k,n])=>'<button data-tab="'+k+'">'+n+'</button>').join('')+'</nav><div id="panel"></div><p id="notice" role="status" class="notice"></p><div class="actions"><button class="primary" data-action="advance">Avançar rodada</button></div></aside></div>';
}
function loadMap(){
 if(!window.L)return;
 map=L.map('map',{preferCanvas:false,zoomAnimation:false}).setView([-16,-52],5);
 L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',{attribution:'Cartografia © Esri',maxZoom:15}).addTo(map);
 pins=L.layerGroup().addTo(map);
}
function drawPins(){
 if(!pins)return;pins.clearLayers();
 for(const o of engine.current().offers_exw){const xy=coords[o.city+'|'+o.uf];if(!xy)continue;
 L.marker(xy).bindTooltip(esc(o.city+' · R$ '+fmt(o.price_brl_saca,2)+'/sc')).on('click',()=>{tab='exw';selected=String(o.id);render();}).addTo(pins);}
}
function table(headers,rows){return '<div class="tablewrap"><table><thead><tr>'+headers.map(t=>'<th>'+esc(t)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(t=>'<td>'+esc(t)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';}
function render(){
 const s=engine.state,r=engine.current(),bk=engine.book();
 $('round').textContent='Rodada '+s.round+' / '+data.rules.rounds;
 $('metrics').innerHTML=metric('Chicago',fmt(r.cbot_cent_bu,2)+' ¢/bu')+metric('USDBRL',fmt(r.usd,4))+metric('Originado',fmt(bk.originVol)+' t')+metric('Posição',bk.positionLabel);
 $('news').textContent=r.news;
 $('ports').innerHTML='<h3>Posição por porto</h3>'+table(['Porto','Basis atual','Originação'],engine.ports.map(p=>[p.label,fmt(r.basis_porto?.[p.key],1)+' ¢/bu',fmt(bk.portVolumes[p.key])+' t']));
 document.querySelectorAll('[data-tab]').forEach(x=>x.classList.toggle('active',x.dataset.tab===tab));
 let html='';
 if(tab==='market')html='<h2>Leitura de mercado</h2><p>'+esc(r.news)+'</p>'+(guided?'<div class="guide">Avalie Chicago, câmbio, ofertas EXW, custos de transporte e venda CFR antes de montar sua posição. Cada rodada permite registrar uma oferta por categoria.</div>':'')+'<button class="primary" data-tab="exw">Comparar ofertas</button>';
 if(['exw','ocean','china'].includes(tab)){
 const rows=tab==='exw'?r.offers_exw:tab==='ocean'?r.ocean_freight:r.china_offers;
 const confirmed=s.confirmed[tab]?.[s.round];
 html='<h2>'+esc(tabs.find(x=>x[0]===tab)[1])+'</h2>';
 html+=rows.map(o=>'<button class="offer '+(String(o.id)===selected?'active':'')+'" data-select="'+esc(o.id)+'">'+esc(tab==='exw'?(o.city+'/'+o.uf+' · '+fmt(o.volume_t)+' t'):o.label)+'<strong>'+esc(tab==='exw'?'R$ '+fmt(o.price_brl_saca,2)+'/sc':tab==='ocean'?'US$ '+fmt(o.usd_t,2)+'/t':'+'+fmt(o.basis_cent_bu,1)+' ¢/bu')+'</strong></button>').join('');
 if(confirmed)html+='<div class="guide">Operação confirmada nesta rodada: '+esc(confirmed.label)+' <button data-action="discard">Descartar</button></div>';
 const o=rows.find(x=>String(x.id)===selected);
 if(o){
 html+='<h3>Confirmar operação</h3>';
 if(tab==='exw'){
  html+='<p class="muted">Identificação comercial da base: '+esc(o.label)+'</p><label class="formrow">Corredor<select id="port">'+options(engine.ports.filter(p=>Number(o.inland_by_corridor?.[p.key])<99999).map(p=>[p.key,p.label+' · US$ '+fmt(o.inland_by_corridor[p.key],2)+'/t']))+'</select></label>';
  if(guided)html+='<div id="calc" class="guide">Escolha um corredor para calcular o basis FOB implícito.</div>';
 }else if(tab==='ocean'){
  html+='<label class="formrow">Porto<select id="port">'+options(engine.ports.filter(p=>engine.allowedPorts(o).includes(p.key)&&!s.freightPlansByPort[p.key]).map(p=>[p.key,p.label]))+'</select></label><label class="formrow">Embarque<select id="target" '+(guided?'disabled':'')+'>'+Array.from({length:guided?1:data.rules.rounds-s.round+1},(_,i)=>'<option value="'+(s.round+i)+'">Rodada '+(s.round+i)+'</option>').join('')+'</select></label><label class="formrow">Vincular BID<select id="bid">'+options(Object.entries(s.confirmed.china).filter(([k,v])=>!v.linkedFreightPort).map(([k,v])=>[k,'R'+k+' · '+v.label]),'Não vincular agora')+'</select></label>'+row('Demurrage por rodada','US$ '+fmt(o.demurrage_usd_round));
 }else if(guided)html+=row('Venda CFR equivalente','US$ '+fmt(engine.salePrice(o),2)+'/t');
 html+='<button class="primary" data-action="commit">Confirmar '+(tab==='exw'?'compra':tab==='ocean'?'frete':'venda')+'</button>';
 }
 }
 if(tab==='book'){
 html='<h2>Book do trader</h2><div class="metrics">'+metric('Comprado',fmt(bk.originVol)+' t')+metric('Vendido',fmt(bk.soldVol)+' t')+metric('Fretes',bk.freightCount)+metric('Fluxos vinculados',bk.completeFlowCount)+'</div><h3>Soja originada</h3>'+table(['Rodada','Origem','Volume','Porto'],Object.entries(s.confirmed.exw).map(([k,v])=>[k,v.city+'/'+v.uf,fmt(v.volume_t)+' t',v.corredor]))+'<h3>Fretes</h3>'+table(['Porto','Frete','Embarcado','BID'],Object.entries(s.freightPlansByPort).map(([p,v])=>[p,'US$ '+fmt(v.usd_t,2),fmt(v.shipped_t)+' t',v.linkedBidRound?'R'+v.linkedBidRound:'Aberto']))+'<h3>Vinculação de frete e BID</h3><label class="formrow">Frete em aberto<select id="link-port">'+options(Object.entries(s.freightPlansByPort).filter(([p,v])=>!v.linkedBidRound).map(([p,v])=>[p,p+' · '+v.label]))+'</select></label><label class="formrow">BID em aberto<select id="link-bid">'+options(Object.entries(s.confirmed.china).filter(([k,v])=>!v.linkedFreightPort).map(([k,v])=>[k,'R'+k+' · '+v.label]))+'</select></label><button data-action="link">Vincular</button>';
 }
 if(tab==='mtm'){const p=engine.partial();html='<h2>MTM e P&L parcial</h2><div class="metrics">'+metric('P&L informativo','US$ '+fmt(p.pnlUsd,2))+metric('Demurrage','US$ '+fmt(p.totalDemurrageUsd,2))+'</div>'+table(['Lote','Basis origem','Basis porto','MTM'],engine.mtm().map(x=>['R'+x.roundBought,fmt(x.originBasis,1),fmt(x.marketBasis,1),fmt(x.mtmBasis,1)]))+'<p class="muted">MTM em ¢/bu. P&L parcial informativo, conforme motor original.</p>';}
 $('panel').innerHTML=html;$('notice').textContent='';
}
function ask(label,fn){const d=$('confirm');d.innerHTML='<h2>'+esc(label)+'</h2><p>Confirme para registrar a decisão.</p><div class="actions"><button data-cancel>Cancelar</button><button class="primary" data-ok>Confirmar</button></div>';d.querySelector('[data-cancel]').onclick=()=>d.close();d.querySelector('[data-ok]').onclick=()=>{d.close();try{fn()}catch(e){error(e)}};d.showModal();}
function result(){clearInterval(timer);if(map){map.remove();map=null;}const r=engine.final();app.innerHTML='<section class="native-panel"><div class="eyebrow">RESULTADO FINAL</div><h1>'+esc(r.text.pnl)+'</h1><div class="metrics">'+metric('Receita',r.text.revenue)+metric('Custo',r.text.cost)+'</div><pre>'+esc(r.text.ship1+'\n\n'+r.text.ship2)+'</pre><p>'+esc(r.text.insight)+'</p><div class="actions"><a class="btn" href="./#cenarios">Voltar aos modos</a><button onclick="location.reload()">Repetir</button></div></section>';}
function advance(){if(engine.advance()){result();return}tab='market';selected=null;deadline=Date.now()+Number(data.rules.time_per_round_s||600)*1000;drawPins();render();}
app.addEventListener('click',ev=>{const b=ev.target.closest('button');if(!b||!engine)return;try{
 if(b.dataset.tab){tab=b.dataset.tab;selected=null;render();return}
 if(b.dataset.select){selected=b.dataset.select;render();return}
 const a=b.dataset.action;
 if(a==='theme'){const light=document.documentElement.classList.contains('dark');localStorage.setItem('tg_portal_theme_v4',light?'light':'dark');setTheme();}
 if(a==='advance')ask('Avançar rodada '+engine.state.round+'?',advance);
 if(a==='discard')ask('Descartar operação da rodada?',()=>{engine.discard(tab);render();});
 if(a==='link'){engine.link($('link-port').value,$('link-bid').value);render();}
 if(a==='commit'){const port=$('port')?.value,target=$('target')?.value,bid=$('bid')?.value,id=selected,kind=tab;ask('Confirmar operação?',()=>{if(kind==='exw')engine.buy(id,port);if(kind==='ocean')engine.contract(id,port,target,bid);if(kind==='china')engine.sell(id);render();});}
}catch(e){error(e)}});
app.addEventListener('change',ev=>{if(guided&&tab==='exw'&&ev.target.id==='port'&&$('calc')){const o=engine.current().offers_exw.find(x=>String(x.id)===selected);$('calc').textContent=ev.target.value?'Basis FOB implícito: '+fmt(engine.originBasis(o,ev.target.value),1)+' ¢/bu · fobbing US$ 11/t.':'Selecione um corredor.';}});
(async()=>{try{setTheme();const resp=await fetch('./data/'+mode+'/gameData.json',{cache:'no-store'});if(!resp.ok)throw Error('Dados indisponíveis');data=await resp.json();engine=window.TGScenario.createScenarioEngine(data,mode);shell();loadMap();drawPins();render();deadline=Date.now()+Number(data.rules.time_per_round_s||600)*1000;timer=setInterval(()=>{if(engine.state.finished)return;const seconds=Math.max(0,Math.ceil((deadline-Date.now())/1000));$('clock').textContent=data.rules.time_control_enabled?Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'):'Tempo livre';if(data.rules.time_control_enabled&&seconds===0){$('confirm').close();advance()}},250);}catch(e){app.innerHTML='<section class="native-panel"><h1>Erro ao carregar</h1><p>'+esc(e.message)+'</p><a href="./#cenarios">Voltar</a></section>';}})();
})();