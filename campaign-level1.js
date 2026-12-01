/* TG 2.0 — adaptador nativo para a interface cartográfica aprovada. */
const screen=document.getElementById('screen');
function campaignL1UiData(rd) {
  const level=getCampaignLevel(1),book=calculateCampaignBookSnapshot();
  const offers=getCurrentExwOffersForRender(rd);
  const tab=['market','offers','book'].includes(state.campaign.l1Tab)?state.campaign.l1Tab:'market';
  const confirmed=!!state.confirmed?.exw?.[state.round];
  const selected=state.choices?.exw?.[state.round]||null;
  const maxVol=Number(level.targetVolumeT||60000);
  const remaining=Math.max(0,maxVol-Number(book.totalUsedT||0));
  return {level,book,offers,tab,confirmed,selected,maxVol,remaining};
}


function campaignL1CalculatorMarkup(rd){
  const {selected,confirmed,book,remaining}=campaignL1UiData(rd);
  if(!selected)return '';
  const num=(v,d=2)=>Number(v||0).toLocaleString('pt-BR',{minimumFractionDigits:d,maximumFractionDigits:d});
  const effective=confirmed?Number(state.confirmed.exw[state.round]?.volume_t||0):Math.min(Number(selected.available_volume_t||selected.volume_t||0),remaining);
  const lot=calculateCampaignOfferBasisSnapshot({...selected,volume_t:effective},state.round);
  const header=`<div class="l1wb-dialog-head"><h2>${state.round===1?'Exemplo resolvido':'Faça os cálculos'} · ${escapeHtml(formatOfferDisplayName(selected))}</h2><button class="l1wb-btn" type="button" data-l1-action="close">Fechar ✕</button></div>`;
  if(state.round===1){
    const rows=[
      ['Preço EXW convertido',num(lot.interiorUsdT)+' US$/t'],
      ['Frete rodoviário cotado',num(Number(selected.freight_brl_t_santos))+' R$/t'],
      ['Frete rodoviário convertido',num(lot.inlandUsdT)+' US$/t'],
      ['Fobbing + marítimo',num(lot.fobbingUsdT+lot.maritimeUsdT)+' US$/t'],
      ['Custo CFR equivalente',num(lot.cfrCostCentBu,1)+' ¢/bu'],
      ['Chicago',num(lot.cbotCentBu)+' ¢/bu'],
      ['Basis = CFR − Chicago',num(lot.basisCentBu,1)+' ¢/bu']
    ];
    return header+`<p><strong>Rodada 1: exemplo resolvido.</strong> Observe os passos e a conversão de unidades.</p>
    <p class="l1wb-hint">EXW = R$ ${num(lot.priceBrlSc)}/sc × ${num((1000/60),4)} sc/t ÷ câmbio R$ ${num(lot.fx,4)}/US$. Frete em US$/t = R$/t ÷ câmbio. CFR = (EXW + rodoviário + fobbing + marítimo) ÷ ${num(36.7437,4)} bu/t × 100.</p>
    ${rows.map(x=>`<div class="l1wb-costrow"><span>${x[0]}</span><strong>${x[1]}</strong></div>`).join('')}
    <p class="l1wb-hint">Valores simulados; não inclui hedge, financiamento ou MTM.</p>`;
  }
  const key=String(state.round)+':'+String(selected.id??formatOfferDisplayName(selected));
  const answers=(state.campaign.l1Exercises||(state.campaign.l1Exercises={}))[key]||{};
  const steps=[
    ['freight','1. Converta o frete rodoviário (US$/t)',`Frete rodoviário: R$ ${num(Number(selected.freight_brl_t_santos))}/t · Câmbio: R$ ${num(lot.fx,4)}/US$.`],
    ['exw','2. Converta o preço EXW (US$/t)',`Preço EXW: R$ ${num(lot.priceBrlSc)}/sc · Conversão: ${num((1000/60),4)} sc/t · Câmbio: R$ ${num(lot.fx,4)}/US$.`],
    ['cfr','3. Calcule o custo CFR (¢/bu)',`EXW: preço convertido na etapa 2 (US$/t) · Rodoviário: resultado da etapa 1 (US$/t) · Fobbing: US$ ${num(lot.fobbingUsdT)}/t · Marítimo: US$ ${num(lot.maritimeUsdT)}/t · Conversão: ${num(36.7437,4)} bu/t.`],
    ['basis','4. Calcule o basis de custo (¢/bu)',`Custo CFR: resultado da etapa 3 (¢/bu) · Chicago: ${num(lot.cbotCentBu)} ¢/bu.`]
  ];
  return header+`<p><strong>Rodada ${state.round} de 5.</strong> Responda cada conta e confira. Os botões e a navegação do jogo permanecem disponíveis.</p>
    ${steps.map(([id,label,hint])=>`<div class="l1wb-exercise"><strong>${label}</strong><p class="l1wb-hint">${hint}</p><div class="l1wb-exercise-controls">
      <input type="text" inputmode="decimal" data-l1-answer="${id}" aria-label="${label}" placeholder="Digite o resultado" value="${escapeHtml(String(answers[id]?.value||''))}"/>
      <button type="button" class="l1wb-btn" data-l1-check="${id}">Conferir</button></div>
      <div class="l1wb-exercise-feedback" data-l1-feedback="${id}" aria-live="polite">${answers[id]?.ok?'✓ Correto':answers[id]?.attempted?'Resultado incorreto. Revise os dados e tente novamente.':''}${answers[id]?.attempts>=2&&!answers[id]?.ok?`<button type="button" class="l1wb-btn l1wb-hint-btn" data-l1-hint="${id}">Dica opcional</button>`:''}</div></div>`).join('')}
    <p class="l1wb-hint">Você pode tentar novamente sem penalidade. Os resultados são validados sem revelar a resposta antecipadamente.</p>`;
}


function attachCampaignL1WorkbenchEvents(container,rd){
 container.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  const key=b.dataset.l1Check, hint=b.dataset.l1Hint;
  const selected=state.choices.exw[state.round];if(!selected)return;
  if(key){
   const input=container.querySelector('[data-l1-answer="'+key+'"]'),out=container.querySelector('[data-l1-feedback="'+key+'"]');
   const lot=calculateCampaignOfferBasisSnapshot(selected,state.round);
   const targets={freight:[lot.inlandUsdT,.06],exw:[lot.interiorUsdT,.06],cfr:[lot.cfrCostCentBu,.16],basis:[lot.basisCentBu,.17]};
   if(!input||!out||!targets[key])return;
   const value=input.value.trim(),n=Number(value.replace(/\s/g,'').replace(',','.')),t=targets[key],storeKey=state.round+':'+selected.id;
   const store=state.campaign.l1Exercises[storeKey]||={};const attempts=(store[key]?.attempts||0)+1,ok=value!==''&&Number.isFinite(n)&&Math.abs(n-t[0])<=t[1];
   store[key]={value,attempted:true,ok,attempts};
   out.textContent=ok?'✓ Correto.':'Resultado incorreto. Revise os dados e tente novamente.';
   if(!ok&&attempts>=2){const h=document.createElement('button');h.type='button';h.className='l1wb-btn';h.dataset.l1Hint=key;h.textContent='Dica opcional';out.append(h);}
  }
  if(hint){const out=container.querySelector('[data-l1-feedback="'+hint+'"]');if(out)out.textContent='Confira as unidades, o câmbio e as referências utilizadas.';}
 });
}
function selectExwOfferForCurrentRound(o,rd){chooseCampaignOffer(o,rd);window.CampaignL1Map?.panel();}
function setStage(stage){state.prevStage=state.stage;state.stage=stage;renderStage();}
function renderStage(){
 if(['r1_home','r1_exw'].includes(state.stage)){screen.innerHTML='';window.CampaignL1Map.mount();return;}
 window.CampaignL1Map.unmount();
 if(state.stage==='campaign_result')renderCampaignResultScreen();else renderNativeCampaignAux();
}
function openPartialsMenu() {
  // Memoriza a tela de trabalho; navegar pelas sub-telas não deve substituir o retorno.
  const origin=state.stage;
  state.partialsReturnStage = origin.startsWith('partials_') ? (state.partialsReturnStage || 'r1_exw') : origin;
  setStage('partials_menu');
}

function backFromPartials() {
  // Soja Originada → Menu do Trader → Oferta EXW (ou tela de origem).
  if (state.stage !== 'partials_menu' && String(state.stage).startsWith('partials_')) {
    setStage('partials_menu');
    return;
  }
  const destination=state.partialsReturnStage || (isCampaignMode() ? 'r1_exw' : 'r1_home');
  state.partialsReturnStage=null;
  setStage(destination);
}

function renderNativeCampaignAux(){
  const rd=getRoundData(state.round)||{},stage=state.stage,lv=getCampaignLevel(1);
  const fmt=(n,d=0)=>Number(n||0).toLocaleString('pt-BR',{minimumFractionDigits:d,maximumFractionDigits:d});
  const bk=calculateCampaignBookSnapshot();
  let title='',body='',buttons='';
  if(stage==='r1_news'){
    title='Notícia-mestre · Rodada '+state.round;
    body='<h2>'+escapeHtml(rd.master_news||rd.market_headline||rd.news||'')+'</h2><p class="campaign-lead">'+escapeHtml(rd.market_signal||'')+'</p><div class="campaign-metrics"><div class="metric-box"><span>Chicago</span><strong>'+fmt(rd.cbot_cent_bu,2)+' ¢/bu</strong></div><div class="metric-box"><span>USDBRL</span><strong>'+fmt(rd.usd,4)+'</strong></div></div><p class="campaign-lead">'+escapeHtml(rd.decision_prompt||'')+'</p>';
    buttons='<button class="campaign-btn campaign-btn-dark" onclick="setStage(\'r1_exw\')">Voltar à mesa</button>';
  } else if(stage==='partials_menu'){
    title='Posição da operação';
    body='<div class="campaign-metrics"><div class="metric-box"><span>Volume originado</span><strong>'+fmt(bk.totalUsedT)+' t</strong></div><div class="metric-box"><span>Saldo do navio</span><strong>'+fmt(bk.missingT)+' t</strong></div></div><p class="campaign-lead">Soja · Santos · '+fmt(lv.targetVolumeT)+' t. As demais operações não fazem parte deste nível.</p>';
    buttons='<button class="campaign-btn campaign-btn-light" onclick="backFromPartials()">Voltar à mesa</button><button class="campaign-btn campaign-btn-dark" onclick="setStage(\'partials_soja\')">Soja originada</button>';
  } else if(stage==='partials_soja'){
    title='Soja originada · Compras confirmadas';
    const rows=Object.entries(state.confirmed?.exw||{}).sort((a,b)=>Number(a[0])-Number(b[0])).map(([r,o])=>'<tr><td>'+escapeHtml(r)+'</td><td>'+escapeHtml(formatOfferDisplayName(o))+'</td><td>'+fmt(o.volume_t)+' t</td><td>R$ '+fmt(o.price_brl_saca,2)+'/sc</td><td>R$ '+fmt(o.freight_brl_t_santos,2)+'/t</td><td>'+fmt(o.ref_cbot_cent_bu,2)+' ¢/bu</td><td>'+fmt(o.ref_cambio,4)+'</td></tr>').join('');
    body=rows?'<div class="campaign-table-wrap"><table class="campaign-table"><thead><tr><th>Rodada</th><th>Origem</th><th>Volume</th><th>EXW</th><th>Rodoviário</th><th>Chicago</th><th>Câmbio</th></tr></thead><tbody>'+rows+'</tbody></table></div>':'<p class="campaign-lead">Nenhuma compra confirmada até agora.</p>';
    buttons='<button class="campaign-btn campaign-btn-dark" onclick="backFromPartials()">Voltar à posição</button>';
  } else {
    title='Etapa indisponível neste nível';
    body='<p class="campaign-lead">O Level 1 trabalha exclusivamente com originação rodoviária e embarque pelo Porto de Santos.</p>';
    buttons='<button class="campaign-btn campaign-btn-dark" onclick="setStage(\'r1_exw\')">Voltar à mesa</button>';
  }
  screen.innerHTML='<section class="campaign-shell"><div class="campaign-card campaign-card-xl"><div class="campaign-kicker">TRADING GAMES / LEVEL 1</div><h1>'+title+'</h1>'+body+'<div class="campaign-actions">'+buttons+'</div></div></section>';
}


function renderCampaignResultScreen() {
  const result = buildCampaignLevel1Result();
  const level = result.level;
  const rows = result.usedLots.length ? result.usedLots.map(lot => `
    <tr><td>R${lot.round}</td><td>${escapeHtml(lot.origin)}</td><td>${formatTon(lot.usedVolumeT)} t</td>
    <td>${lot.interiorCentBu.toFixed(1)}</td><td>${lot.inlandCentBu.toFixed(1)}</td>
    <td>${lot.fobbingCentBu.toFixed(1)}</td><td>${lot.maritimeCentBu.toFixed(1)}</td>
    <td>${lot.cfrCostCentBu.toFixed(1)}</td><td>${lot.basisCentBu.toFixed(1)}</td></tr>
  `).join('') : `<tr><td colspan="9">Nenhuma compra confirmada no level.</td></tr>`;
  const verdict = result.approved ? 'RESULTADO SATISFATÓRIO' : 'RESULTADO NÃO SATISFATÓRIO';
  const diagnosis = result.excessT > 0
    ? `Compra excedente de ${formatTon(result.excessT)} t: a capacidade é ${formatTon(level.targetVolumeT)} t. O resultado não autoriza excedentes; use compras parciais para completar o navio. Basis e margem são calculados apenas sobre ${formatTon(result.totalUsedT)} t.`
    : result.missingT > 0
      ? `Faltaram ${formatTon(result.missingT)} t para completar o cargo de ${formatTon(level.targetVolumeT)} t.`
      : result.basisAvg > level.targetBasisCentBu
        ? `Navio completo, mas o basis médio ${formatCampaignSigned(result.basisAvg, 1, ' c/bu')} supera o teto de +${level.targetBasisCentBu.toFixed(1)} c/bu.`
        : result.grossMarginUsd <= 0
          ? `Navio completo e basis dentro da meta, porém margem bruta não positiva. Revise a estrutura comercial.`
          : `Navio completo, basis médio dentro da meta e margem bruta positiva frente à venda CFR simulada.`;
  const nextLevel = getCampaignLevelData(2);
  const nextReady = !!(nextLevel?.scenario?.rounds?.length);
  const score = result.scorecard;
  const approvedText = result.approved
    ? (nextReady ? 'Level 2 desbloqueado. Você já pode acessar a próxima missão.' : 'Level 2 desbloqueado no progresso. A missão seguinte ainda está em desenvolvimento.')
    : (result.economicApproved ? `Condições econômicas atendidas, mas a nota ${score.total} está abaixo da mínima ${score.minScore}. Revise a qualidade da originação.` : 'Revise as condições econômicas obrigatórias e tente novamente.');
  screen.innerHTML = `
    <section class="campaign-shell">
      <div class="campaign-card campaign-card-xl">
        <div class="campaign-kicker">LEVEL 1 — RESULTADO FINAL</div>
        <h1>${verdict}</h1>
        <p class="campaign-lead">Operação simulada de originação, com destino e logística principal já definidos. Venda CFR China: +${level.fixedSaleBasisCentBu.toFixed(1)} c/bu · frete marítimo fixo: US$ ${level.fixedFreightUsdT.toFixed(2)}/t · fobbing: US$ ${level.fixedFobbingUsdT.toFixed(2)}/t.</p>
        <div class="campaign-metrics">
          <div class="metric-box"><span>Volume-alvo</span><strong>${formatTon(level.targetVolumeT)} t</strong></div>
          <div class="metric-box"><span>Volume contratado</span><strong>${formatTon(result.totalBoughtT)} t</strong></div>
          <div class="metric-box"><span>Basis médio CFR eq.</span><strong>${formatCampaignSigned(result.basisAvg, 1, ' c/bu')}</strong></div>
          <div class="metric-box"><span>Meta do nível</span><strong>≤ +${level.targetBasisCentBu.toFixed(1)} c/bu</strong></div>
          <div class="metric-box"><span>Margem bruta indicativa</span><strong>${formatCampaignUsd(result.grossMarginUsd, 0)}</strong></div>
        </div>
        <div class="campaign-diagnosis">${diagnosis}</div>
        ${campaignL1ScoreMarkup(score)}
        <div class="campaign-diagnosis">${approvedText}</div>
        <details class="l1-result-details"><summary>Auditar os lotes e a formação do custo CFR equivalente</summary><div class="campaign-table-wrap">
          <table class="campaign-table">
            <thead><tr><th>Rodada</th><th>Origem</th><th>Volume</th><th>Soja interior</th><th>Rodoviário</th><th>Fobbing</th><th>Marítimo</th><th>Custo CFR eq.</th><th>Basis</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div></details>
        <p class="campaign-lead" style="font-size:13px;margin-top:10px">Valores em c/bu, salvo volume. A margem indicada é didática e não inclui hedge executado, capital, custos financeiros, impostos ou marcação a mercado. Preços, volumes e venda são simulados.</p>
        <div class="campaign-actions">
          <button class="campaign-btn campaign-btn-light" onclick="window.restartCampaignLevel()">Repetir level</button>
          <button class="campaign-btn campaign-btn-light" onclick="window.backToCampaignMenu()">Voltar ao menu campanha</button>
          ${result.approved && nextReady ? '<button class="campaign-btn campaign-btn-dark" onclick="window.backToCampaignMenu()">Próximo level</button>' : ''}
        </div>
      </div>
    </section>
  `;
}

// --------------------
// Render tela por imagem
// --------------------

const setTimerText=()=>{};
function commitCampaignNativePurchase(){return confirmCampaignOffer();}
function discardCampaignNativeOffer(){const ok=clearCampaignOffer();window.CampaignL1Map?.panel();return ok;}
window.discardCampaignNativeOffer=discardCampaignNativeOffer;
function ensureCampaignRoundUI(){return Promise.resolve(window.TGRoundUI);}
function openCampaignMapRoundDialog(kind){
  if(!isCampaignLevel1Exw(state.stage))return;
  const round=state.round,lv=getCampaignLevel(1),chosen=state.choices.exw[round],confirmed=state.confirmed.exw[round],bk=calculateCampaignBookSnapshot();
  const buy=kind==='purchase';
  if(buy&&(!chosen||confirmed||!bk.missingT))return;
  const volume=buy?Math.min(Number(chosen.available_volume_t||chosen.volume_t),bk.missingT):0;
  const draft=buy?{...chosen,volume_t:volume}:null;
  const projected=buy?calculateCampaignBookSnapshot(draft):bk;
  const data={kind,level:1,round,rounds:lv.rounds,final:round===lv.rounds,target:lv.targetVolumeT,projectedVolume:projected.totalUsedT,complete:!bk.missingT};
  if(buy){
    const lot=calculateCampaignOfferBasisSnapshot(draft,round);
    Object.assign(data,{origin:formatOfferDisplayName(chosen),modal:'Rodo direto',route:chosen.city+' → Santos',volume,available:Number(chosen.available_volume_t||chosen.volume_t),price:lot.priceBrlSc,freight:Number(chosen.freight_brl_t_santos),cbot:lot.cbotCentBu,fx:lot.fx,fobbing:lot.fobbingUsdT,sea:lot.maritimeUsdT});
    // R1 remains a solved exercise. R2–R5 never reveal the answers before final results.
    if(round===1)data.teaching={review:(lot.marginCentBu>=0?'Margem bruta indicativa não negativa.':'Margem bruta indicativa negativa.')+' '+(lot.basisCentBu<=lv.targetBasisCentBu?'Basis dentro da meta.':'Basis acima da meta.'),exwUsd:lot.interiorUsdT,inlandUsd:lot.inlandUsdT,cfr:lot.cfrCostCentBu,lotBasis:lot.basisCentBu,sale:lot.saleBasisCentBu,lotMargin:lot.pnlUsd,avgBasis:projected.basisAvg,bookMargin:projected.pnlUsd};
  }
  ensureCampaignRoundUI().then(ui=>{
    if(!isCampaignLevel1Exw(state.stage)||state.round!==round||(buy&&(state.choices.exw[round]!==chosen||state.confirmed.exw[round])))return;
    document.getElementById('campaignRoundSplashFixed')?.remove();
    ui.open(data,()=>{
      if(!isCampaignLevel1Exw(state.stage)||state.round!==round)return;
      if(buy){
        if(state.choices.exw[round]!==chosen||state.confirmed.exw[round])return;
        if(!commitCampaignNativePurchase())return;
      }
      nextRound();
    });
  }).catch(e=>{console.warn('Campaign dialog',e);alert('Não foi possível abrir a confirmação. Tente novamente.');});
}
window.openCampaignMapRoundDialog=openCampaignMapRoundDialog;


function nextRound(){
 if(state.round<getCampaignLevel(1).rounds){state.round++;state.campaign.l1Tab='market';setStage('r1_exw');window.TGRoundUI.splash(state.round);}
 else{const r=buildCampaignLevel1Result();saveCampaignL1Record(r);if(r.approved)setCampaignUnlockedLevel(Math.max(getCampaignUnlockedLevel(),2));setStage('campaign_result');}
}
window.backToCampaignMenu=()=>location.assign('./#campanha');
window.restartCampaignLevel=()=>location.reload();
(async()=>{try{
 campaignLevels=await Promise.all([1,2,3].map(async n=>{const r=await fetch('./data/campaign/levels/level'+n+'.json',{cache:'no-store'});if(!r.ok)throw Error('Dados indisponíveis');return r.json()}));
 state.campaign.unlockedLevel=getCampaignUnlockedLevel();renderStage();
}catch(e){screen.innerHTML='<section class="native-panel"><h1>Não foi possível carregar o Level 1</h1><p>'+escapeHtml(e.message)+'</p><a href="./#campanha">Voltar à campanha</a></section>';}})();
