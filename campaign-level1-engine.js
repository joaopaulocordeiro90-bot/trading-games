/* TG 2.0 — Campanha L1: núcleo de cálculo, sem imagem de fundo, calibração ou hotspots. Origem da4670e9d1e21cdaaee341b2440e19a4da66deeb. */
const state={round:1,stage:'r1_exw',prevStage:null,choices:{exw:{}},confirmed:{exw:{}},exwPositions:[],campaign:{active:true,levelId:1,l1Tab:'market',l1Exercises:{},unlockedLevel:1}};
let campaignLevels=[];
const BU_PER_TON_SOY=36.7437,SACKS_PER_TON=1000/60,CAMPAIGN_STORAGE_KEY='tg_campaign_unlocked_level';
const getCampaignLevelData=id=>campaignLevels.find(x=>x.id===Number(id))||null;
const getCampaignLevel=id=>getCampaignLevelData(id)||campaignLevels[0];
const getActiveRules=()=>getCampaignLevel(1)?.rules||{};
const getRoundData=r=>getCampaignLevel(1)?.scenario?.rounds.find(x=>x.round===r);
const getCurrentExwOffersForRender=rd=>rd?.offers_exw||[];
const isCampaignMode=()=>state.campaign.active;

const PORTS=[{key:'barcarena',label:'Barcarena'},{key:'itaqui',label:'Itaqui'},{key:'santos',label:'Santos'},{key:'paranagua',label:'Paranaguá'},{key:'riogrande',label:'Rio Grande'}];
const PORT_LABEL_SAFE=p=>PORTS.find(x=>x.key===p)?.label||String(p||'—');
const FMT_TON_SAFE=v=>Number(v||0).toLocaleString('pt-BR',{maximumFractionDigits:0});
const fmtUSD=v=>Number(v||0).toLocaleString('en-US',{style:'currency',currency:'USD'});
function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
}



function getCampaignUnlockedLevel() {
  try {
    const raw = parseInt(localStorage.getItem(CAMPAIGN_STORAGE_KEY) || "1", 10);
    return Number.isFinite(raw) && raw > 0 ? raw : 1;
  } catch (_) {
    return 1;
  }
}

function setCampaignUnlockedLevel(levelNum) {
  const value = Math.max(1, Number(levelNum || 1));
  state.campaign.unlockedLevel = value;
  try { localStorage.setItem(CAMPAIGN_STORAGE_KEY, String(value)); } catch (_) {}
}

function campaignWeightedAverage(entries, valueKey, volumeKey = 'usedVolumeT') {
  let sumV = 0;
  let sum = 0;
  (entries || []).forEach(entry => {
    const v = Number(entry?.[volumeKey] || 0);
    const x = Number(entry?.[valueKey] || 0);
    if (v <= 0 || !Number.isFinite(x)) return;
    sumV += v;
    sum += x * v;
  });
  return sumV > 0 ? sum / sumV : 0;
}

function getCampaignRoundHistory() {
  const level = getCampaignLevel(state.campaign.levelId || 1);
  const lines = [];
  for (let r = 1; r <= level.rounds; r++) {
    const exw = state.confirmed?.exw?.[r];
    if (!exw) {
      lines.push(`Rodada ${r}: nenhuma compra confirmada`);
      continue;
    }
    const origin = formatOfferDisplayName(exw) || `Oferta ${r}`;
    const volume = Number(exw.volume_t || exw.volume || 0);
    const price = Number(exw.price_brl_saca || 0);
    lines.push(`Rodada ${r}: comprou ${origin} — ${formatTon(volume)} t — R$ ${price.toFixed(1)}/sc`);
  }
  return lines;
}


function formatCampaignSigned(value, digits = 1, suffix = '') {
  const n = Number(value || 0);
  const sign = n > 0 ? '+' : '';
  return `${sign}${n.toFixed(digits)}${suffix}`;
}

function formatCampaignUsd(value, digits = 0) {
  const n = Number(value || 0);
  const sign = n > 0 ? '+' : n < 0 ? '-' : '';
  const abs = Math.abs(n);
  return `${sign}US$ ${abs.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

function centsBuToUsdT(centsBu) {
  return (Number(centsBu || 0) / 100) * BU_PER_TON_SOY;
}

function calculateCampaignOfferBasisSnapshot(offer, roundNum = state.round) {
  const level = getCampaignLevel(state.campaign?.levelId || 1);
  const rd = getRoundData(roundNum) || {};
  const exw = offer || {};
  const volumeT = Number(exw.volume_t || exw.volume || 0);
  const priceBrlSc = Number(exw.price_brl_saca || 0);
  const fx = Number(exw.ref_cambio || rd.usd || 0);
  const cbotCentBu = Number(exw.ref_cbot_cent_bu || rd.cbot_cent_bu || 0);
  const inlandMap = getExwInlandByCorridor(exw);
  const fixedKey = level.fixedPort || 'santos';
  const inlandUsdT = Number(exw.inland_usd_t_selected ?? inlandMap?.[fixedKey] ?? exw.inland_usd_t ?? exw.freight_inland_usd_t ?? 0);
  const interiorUsdT = fx > 0 ? (priceBrlSc * SACKS_PER_TON) / fx : 0;
  const maritimeUsdT = Number(level.fixedFreightUsdT || 0);
  // L1 pedagógico: fobbing explícito da base BRZ. Não alteramos os demais modos/níveis.
  const fobbingUsdT = Number(state.campaign?.levelId) === 1 ? Number(level.fixedFobbingUsdT || 0) : 0;
  const interiorCentBu = (interiorUsdT / BU_PER_TON_SOY) * 100;
  const inlandCentBu = (inlandUsdT / BU_PER_TON_SOY) * 100;
  const maritimeCentBu = (maritimeUsdT / BU_PER_TON_SOY) * 100;
  const fobbingCentBu = (fobbingUsdT / BU_PER_TON_SOY) * 100;
  const cfrCostCentBu = interiorCentBu + inlandCentBu + fobbingCentBu + maritimeCentBu;
  const basisCentBu = cfrCostCentBu - cbotCentBu;
  const saleBasisCentBu = Number(level.fixedSaleBasisCentBu ?? level.targetBasisCentBu ?? 0);
  const marginCentBu = saleBasisCentBu - basisCentBu;
  const pnlUsdT = centsBuToUsdT(marginCentBu);
  const pnlUsd = pnlUsdT * volumeT;
  return {
    level,
    round: roundNum,
    origin: formatOfferDisplayName(exw) || `Oferta ${roundNum}`,
    volumeT,
    priceBrlSc,
    fx,
    cbotCentBu,
    inlandUsdT,
    maritimeUsdT,
    fobbingUsdT,
    interiorUsdT,
    interiorCentBu,
    inlandCentBu,
    maritimeCentBu,
    fobbingCentBu,
    cfrCostCentBu,
    basisCentBu,
    saleBasisCentBu,
    marginCentBu,
    pnlUsdT,
    pnlUsd
  };
}

function getCampaignUsedLotsWithPnl(extraOffer = null, extraRound = state.round) {
  const level = getCampaignLevel(state.campaign?.levelId || 1);
  const lots = [];
  for (let r = 1; r <= Number(level.rounds || 1); r++) {
    const exw = state.confirmed?.exw?.[r];
    if (exw) lots.push(calculateCampaignOfferBasisSnapshot(exw, r));
  }
  if (extraOffer) lots.push(calculateCampaignOfferBasisSnapshot(extraOffer, extraRound));
  let remaining = Number(level.targetVolumeT || 60000);
  return lots.map(lot => {
    const usedVolumeT = Math.max(0, Math.min(remaining, Number(lot.volumeT || 0)));
    remaining -= usedVolumeT;
    return {
      ...lot,
      usedVolumeT,
      pnlUsedUsd: centsBuToUsdT(lot.marginCentBu) * usedVolumeT
    };
  }).filter(lot => lot.usedVolumeT > 0);
}

function calculateCampaignBookSnapshot(extraOffer = null) {
  const level = getCampaignLevel(state.campaign?.levelId || 1);
  const usedLots = getCampaignUsedLotsWithPnl(extraOffer, state.round);
  const totalUsedT = usedLots.reduce((acc, lot) => acc + Number(lot.usedVolumeT || 0), 0);
  const missingT = Math.max(0, Number(level.targetVolumeT || 0) - totalUsedT);
  const basisAvg = campaignWeightedAverage(usedLots, 'basisCentBu');
  const pnlUsd = usedLots.reduce((acc, lot) => acc + Number(lot.pnlUsedUsd || 0), 0);
  const pnlUsdT = totalUsedT > 0 ? pnlUsd / totalUsedT : 0;
  const saleBasisCentBu = Number(level.fixedSaleBasisCentBu ?? level.targetBasisCentBu ?? 0);
  const mtmCentBu = saleBasisCentBu - basisAvg;
  return { level, usedLots, totalUsedT, missingT, basisAvg, pnlUsd, pnlUsdT, saleBasisCentBu, mtmCentBu };
}

/* ============================================================================
   CAMPANHA L1 — INTERFACE INTEGRADA AO CADERNO + QUADRO ORIGINAL
   Restitui integralmente a imagem do mapa, caderno, quadro de ofertas, sacas e
   hotspots originais. Calculadora/detalhes só abrem por escolha do jogador.
   Esta seção só é utilizada no Modo Campanha / Level 1 / tela r1_exw.
   ============================================================================ */

function isCampaignLevel1Exw(screenId='r1_exw') {
  return screenId === 'r1_exw' && isCampaignMode() && Number(state.campaign?.levelId) === 1;
}

const CAMPAIGN_L1_RECORD_KEY = 'tg_campaign_l1_scorecard_final_v1';
const CAMPAIGN_L1_MIN_SCORE = 70;
const CAMPAIGN_L1_MARGIN_FULL_SCORE_CENT_BU = 40;
const CAMPAIGN_L1_ORIGIN_REGRET_CENT_BU = 45;

function campaignL1Clamp(value, min=0, max=1) {
  return Math.min(max, Math.max(min, Number(value) || 0));
}

function readCampaignL1Record() {
  try {
    const raw = JSON.parse(localStorage.getItem(CAMPAIGN_L1_RECORD_KEY) || 'null');
    return raw && raw.version === 2 && Number.isFinite(Number(raw.bestScore)) ? raw : null;
  } catch (_) { return null; }
}

function saveCampaignL1Record(result) {
  if (!result || !result.scorecard || Number(state.campaign?.levelId) !== 1) return;
  const last = readCampaignL1Record();
  const bestScore = Math.max(0, Number(last?.bestScore || 0), Number(result.scorecard.total || 0));
  const record = {
    version: 2, bestScore,
    approved: Boolean(last?.approved || result.approved),
    lastScore: Number(result.scorecard.total || 0),
    lastApproved: Boolean(result.approved),
    completedAt: new Date().toISOString()
  };
  try { localStorage.setItem(CAMPAIGN_L1_RECORD_KEY, JSON.stringify(record)); } catch (_) {}
}

function campaignL1RoundCheapestBasis(round) {
  const rd = getRoundData(round) || {};
  const offers = Array.isArray(rd.offers_exw) ? rd.offers_exw : [];
  const basisValues = offers.map(o => {
    const draft = { ...o, ref_cbot_cent_bu: Number(rd.cbot_cent_bu || 0), ref_cambio: Number(rd.usd || 0) };
    return calculateCampaignOfferBasisSnapshot(draft, round).basisCentBu;
  }).filter(Number.isFinite);
  return basisValues.length ? Math.min(...basisValues) : null;
}

function calculateCampaignL1Score(usedLots, book, excessT=0) {
  const level = getCampaignLevel(1);
  const lots = Array.isArray(usedLots) ? usedLots : [];
  const volumeT = lots.reduce((sum,l) => sum + Math.max(0, Number(l.usedVolumeT || 0)), 0);
  const targetT = Math.max(1, Number(level.targetVolumeT || 60000));
  const basisAvg = volumeT > 0 ? campaignWeightedAverage(lots,'basisCentBu') : 0;
  const saleBasis = Number(level.fixedSaleBasisCentBu ?? level.targetBasisCentBu ?? 0);
  const marginCentBu = volumeT > 0 ? saleBasis - basisAvg : 0;
  let totalRegret = 0, positiveMarginT = 0, compliantT = 0;
  for (const lot of lots) {
    const vol = Math.max(0, Number(lot.usedVolumeT || 0));
    const benchmark = campaignL1RoundCheapestBasis(lot.round);
    totalRegret += (benchmark === null ? 0 : Math.max(0, Number(lot.basisCentBu) - benchmark)) * vol;
    if (Number(lot.marginCentBu) >= -1e-8) positiveMarginT += vol;
    if (Number(lot.basisCentBu) <= Number(level.targetBasisCentBu) + 1e-8) compliantT += vol;
  }
  const avgRegret = volumeT > 0 ? totalRegret / volumeT : 0;
  // O benchmark é a menor oferta de cada sessão efetivamente utilizada, não um preço nacional executável.
  const origination = volumeT > 0 ? Math.round(35 * campaignL1Clamp(1-avgRegret/CAMPAIGN_L1_ORIGIN_REGRET_CENT_BU)) : 0;
  const margin = volumeT > 0 ? Math.round(30 * campaignL1Clamp(marginCentBu/CAMPAIGN_L1_MARGIN_FULL_SCORE_CENT_BU)) : 0;
  const utilization = Math.round(20 * campaignL1Clamp(volumeT/targetT));
  const discipline = volumeT > 0 ? Math.round(
    (excessT <= 1e-8 ? 5 : 0) + 5 * positiveMarginT/volumeT + 5 * compliantT/volumeT
  ) : 0;
  const total = origination + margin + utilization + discipline;
  return {
    version:2, total, minScore:CAMPAIGN_L1_MIN_SCORE,
    origination, margin, utilization, discipline, avgRegret, marginCentBu,
    weights:{origination:35,margin:30,utilization:20,discipline:15},
    targetVolumeT:targetT, volumeT, basisAvg,
    qualifyingScore:total>=CAMPAIGN_L1_MIN_SCORE
  };
}

function campaignL1ScoreMarkup(score) {
  const metrics = [
    ['Originação',score.origination,35],['Margem',score.margin,30],
    ['Ocupação',score.utilization,20],['Disciplina',score.discipline,15]
  ];
  return `<div class="l1-scorecard" aria-label="Avaliação de desempenho do Level 1">
      <div class="l1-scorecard-head"><span>AVALIAÇÃO DE DESEMPENHO</span><strong>${score.total}<small> / 100 pontos</small></strong></div>
      <div class="l1-scorecard-grid">${metrics.map(([name,value,max])=>`<div class="l1-score-item"><div><span>${name}</span><strong>${value}/${max}</strong></div><i><b style="width:${(100*value/max).toFixed(1)}%"></b></i></div>`).join('')}</div>
      <p class="l1-score-note">Pontuação didática: originação versus menor basis das ofertas das sessões compradas; margem bruta indicativa, ocupação e disciplina. Aprovação exige nota ≥ ${score.minScore}, 60.000 t, basis médio dentro da meta, margem não negativa e ausência de excesso.</p>
    </div>`;
}


function buildCampaignLevel1Result() {
  const level = getCampaignLevel(1);
  // Reutiliza exatamente o mesmo cálculo exibido no book/resumo de cada rodada.
  const usedLots = getCampaignUsedLotsWithPnl();
  const totalBoughtT = Object.values(state.confirmed?.exw || {}).reduce((acc, exw) => acc + Number(exw?.volume_t || 0), 0);
  const totalUsedT = usedLots.reduce((acc, lot) => acc + Number(lot.usedVolumeT || 0), 0);
  const basisAvg = campaignWeightedAverage(usedLots, 'basisCentBu');
  const cfrAvg = campaignWeightedAverage(usedLots, 'cfrCostCentBu');
  const grossMarginUsd = usedLots.reduce((acc, lot) => acc + Number(lot.pnlUsedUsd || 0), 0);
  const missingT = Math.max(0, Number(level.targetVolumeT || 0) - totalUsedT);
  const excessT = Math.max(0, totalBoughtT - Number(level.targetVolumeT || 0));
  const economicApproved = missingT <= 1e-9 && excessT <= 1e-9 && basisAvg <= Number(level.targetBasisCentBu || 0) + 1e-9 && grossMarginUsd >= -1e-6;
  const scorecard = calculateCampaignL1Score(usedLots, { level, totalUsedT, basisAvg, grossMarginUsd }, excessT);
  const approved = economicApproved && scorecard.qualifyingScore;
  return { level, lots:usedLots, usedLots, totalBoughtT, totalUsedT, missingT, excessT, basisAvg, cfrAvg, grossMarginUsd, economicApproved, scorecard, approved };
}


function formatOfferDisplayName(offer) {
  if (!offer) return "Oferta";
  // O quadro OFERTAS EXW deve exibir o nome principal da oferta,
  // o mesmo que aparece no resumo ao selecionar o saco.
  // Prioridade correta: label/nome editável > cidade/UF > map_label.
  const raw = String(offer.label || offer.name || offer.nome || "").trim();
  if (raw) return raw.split(" - ")[0].trim();
  if (offer.city && offer.uf) return `${String(offer.city).trim()} ${String(offer.uf).trim()}`.trim();
  if (offer.city) return String(offer.city).trim();
  if (offer.map_label) return String(offer.map_label).trim();
  return "Oferta";
}


const FOBINS_USD_T = 11;

// Converte EXW (R$/saca) em USD/t e soma frete interno (USD/t)
function exwCostUsdPerT(rd, exw) {
  const sacaToT = rd.saca_to_t ?? getActiveRules()?.conversion?.saca_to_t_default ?? 0.06;

  const brlPerT = exw.price_brl_saca / sacaToT;     // R$/t
  const usdPerT = brlPerT / rd.usd;                 // USD/t

  // frete interno: usar o selecionado no corredor (quando existir)
  const inland = (exw.inland_usd_t_selected != null) ? exw.inland_usd_t_selected : (exw.freight_inland_usd_t ?? 0);

  // custo fixo FOB/insumos (default 4 USD/t)
  const fobins = (exw.fobins_usd_t != null) ? exw.fobins_usd_t : FOBINS_USD_T;

  return usdPerT + inland + fobins;
}

// ===============================
// POSIÇÕES EXW (Carteira) para MTM
// ===============================

function computeExwOriginBasis(rd, exw) {
  if (!rd || !exw) return null;
  const conv = rd.conv_centbu_to_usd_t || getActiveRules()?.conversion?.centbu_to_usd_t_default || 0.367454;
  const costUsdT = exwCostUsdPerT(rd, exw);
  const costCentBu = costUsdT / conv;
  return costCentBu - rd.cbot_cent_bu;
}

function upsertExwPositionForRound(roundNum, rdBuy, exwConfirmed) {
  if (!roundNum || !rdBuy || !exwConfirmed) return;
  const port = exwConfirmed.corredor;
  if (!port) return;

  const originBasis = computeExwOriginBasis(rdBuy, exwConfirmed);
  if (originBasis == null) return;

  state.exwPositions = Array.isArray(state.exwPositions) ? state.exwPositions : [];
  // 1 EXW por rodada: substitui se já existir
  state.exwPositions = state.exwPositions.filter(p => p && p.roundBought !== roundNum);

  state.exwPositions.push({
    id: `exw_r${roundNum}`,               // id estável (1 EXW por rodada)
    roundBought: roundNum,
    offerId: exwConfirmed.id,
    label: exwConfirmed.label,
    port,
    originBasis,                          // basis implícito no momento da compra
    ref_cbot_cent_bu: rdBuy.cbot_cent_bu,
    ref_usd: rdBuy.usd
  });
}

function removeExwPositionForRound(roundNum) {
  state.exwPositions = Array.isArray(state.exwPositions) ? state.exwPositions : [];
  state.exwPositions = state.exwPositions.filter(p => p && p.roundBought !== roundNum);
}

// ===============================
// MTM EXW (Basis)
// ===============================


function getExwInlandByCorridor(offer){
  // A partir da Etapa 1, todas as ofertas EXW já possuem inland_by_corridor no gameData.json.
  if (offer && offer.inland_by_corridor && typeof offer.inland_by_corridor === "object") {
    return offer.inland_by_corridor;
  }

  // Segurança: se por algum motivo vier sem o mapa, retorna zeros (não quebra o jogo)
  return { barcarena:0, itaqui:0, santos:0, paranagua:0, riogrande:0 };
}


function safeNum(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function fmtLsNum(v, decimals = 0) {
  return safeNum(v).toLocaleString('pt-BR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

function fmtLsUsd(v, decimals = 2) {
  return `US$ ${safeNum(v).toLocaleString('pt-BR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}

function fmtLsBrl(v, decimals = 2) {
  return `R$ ${safeNum(v).toLocaleString('pt-BR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}

function formatTon(v, decimals = 0) {
  return safeNum(v).toLocaleString('pt-BR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}


function chooseCampaignOffer(offer,rd){
 if(!offer||state.confirmed.exw[state.round])return;
 const key=getCampaignLevel(1).fixedPort||'santos';
 state.choices.exw[state.round]={...offer,ref_cbot_cent_bu:rd.cbot_cent_bu,ref_cambio:rd.usd,corredor:key,inland_usd_t_selected:Number(getExwInlandByCorridor(offer)[key]||0)};
 state.campaign.l1Tab='offers';
}
function confirmCampaignOffer(){
 const chosen=state.choices.exw[state.round];
 if(!chosen||state.confirmed.exw[state.round])return false;
 const remaining=calculateCampaignBookSnapshot().missingT;
 if(!remaining)return false;
 const offered=Number(chosen.available_volume_t||chosen.volume_t||0);if(!Number.isFinite(offered)||offered<=0)return false;
 chosen.available_volume_t=offered;chosen.volume_t=Math.min(offered,remaining);
 state.confirmed.exw[state.round]=chosen;upsertExwPositionForRound(state.round,getRoundData(state.round),chosen);return true;
}
function clearCampaignOffer(){
 if(state.confirmed.exw[state.round])return false;
 delete state.choices.exw[state.round];removeExwPositionForRound(state.round);return true;
}
