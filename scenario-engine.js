/* TG 2.0 — funções econômicas extraídas de game.js @ da4670e9d1e21cdaaee341b2440e19a4da66deeb. Nenhuma dependência da interface. */
(function(root){
'use strict';
function createScenarioEngine(data,mode='guided',scenarioId){
 const scenario=data.scenarios.find(s=>s.id===scenarioId)||data.scenarios[0];
 if(!scenario?.rounds?.length)throw Error('Cenário inválido');
 const state={round:1,gameMode:mode,scenarioId:scenario.id,settings:{shipCount:1},confirmed:{exw:{},ocean:{},china:{}},exwPositions:[],freightPlansByPort:{},freightPlanByRound:{},finished:false};
 const getActiveRules=()=>data.rules||{};
 const getRoundData=r=>scenario.rounds.find(x=>x.round===r);
 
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

function computeExwMtmBasis(rd, exw) {
  if (!rd || !exw) return null;

  const port = exw.corredor;
  if (!port) return null;

  // Basis atual do porto
  const portoBasis = rd.basis_porto?.[port];
  if (portoBasis == null) return null;

  // Custo EXW convertido para USD/t
  const costUsdT = exwCostUsdPerT(rd, exw);

  // Converte para cent/bu
  const conv = rd.conv_centbu_to_usd_t || 0.367454;
  const costCentBu = costUsdT / conv;

  // Basis implícito da originação
  const originBasis = costCentBu - rd.cbot_cent_bu;

  // MTM = diferença de basis
  const mtmBasis = portoBasis - originBasis;

  return {
    port,
    portoBasis,
    originBasis,
    mtmBasis
  };
}

// Preço de venda China em USD/t: (CBOT + basis) * conv
function chinaPriceUsdPerT(rd, china) {
  const conv = rd.conv_centbu_to_usd_t ?? getActiveRules()?.conversion?.centbu_to_usd_t_default ?? 0.367454;
  const centsPerBu = rd.cbot_cent_bu + china.basis_cent_bu;
  return centsPerBu * conv; // USD/t
}

// FIFO: consome estoque por lotes e devolve custo total do volume consumido
function consumeInventoryFifo(lots, qtyT) {
  let remaining = qtyT;
  let costUsd = 0;

  while (remaining > 0 && lots.length > 0) {
    const lot = lots[0];
    const take = Math.min(remaining, lot.vol_t);

    costUsd += take * lot.cost_usd_t;
    lot.vol_t -= take;
    remaining -= take;

    if (lot.vol_t <= 1e-9) lots.shift();
  }

  return { costUsd, filled: remaining <= 1e-9, missingT: remaining };
}

// Retorna escolhas CONFIRMADAS do round
function getConfirmedChoice(map, r) {
  const obj = map?.[r];
  if (!obj) return null;
  if (obj.confirmed === false) return null;
  if (obj.chosen) return obj.chosen;
  return obj;
}

// Computa PnL final baseado em escolhas confirmadas
function computeFinal() {

  const rules = getActiveRules() || {};

  const shipSizeT = rules.ship_sizes_t?.[0] ?? 60000;
  const shipCount = state.settings?.shipCount ?? 1;

  const pSaleCancel = rules.penalties?.sale_cancel_no_full_ship_usd ?? 5000000;
  const pUnusedFrete = rules.penalties?.unused_ocean_freight_penalty_usd ?? 1500000;
  const pOverBuyPerT = rules.penalties?.single_ship_overbuy_usd_per_t ?? 500;

  const lots = [];
  const freteContracts = [];
  const chinaContracts = [];

  let totalBoughtT = 0;

  for (let r = 1; r <= (rules.rounds ?? 5); r++) {
    const rd = getRoundData(r);

    const exw = getConfirmedChoice(state.confirmed.exw, r); // ✅ usa CONFIRMADOS
    if (exw) {
      totalBoughtT += (exw.volume_t ?? 0);
      lots.push({
        vol_t: exw.volume_t,
        cost_usd_t: exwCostUsdPerT(rd, exw),
        label: exw.label
      });
    }

    const ocean = getConfirmedChoice(state.confirmed.ocean, r); // ✅ usa CONFIRMADOS
    if (ocean) freteContracts.push({ round: r, usd_t: ocean.usd_t, label: ocean.label });

    const china = getConfirmedChoice(state.confirmed.china, r); // ✅ usa CONFIRMADOS
    if (china) chinaContracts.push({ round: r, price_usd_t: chinaPriceUsdPerT(rd, china), label: china.label });
  }

  const ships = [];
  const total = { revenue: 0, cost: 0, penalties: 0, pnl: 0, notes: [] };

  for (let i = 0; i < shipCount; i++) {
    const frete = freteContracts[i] || null;
    const sale = chinaContracts[i] || null;

    const ship = {
      ship: i + 1,
      size_t: shipSizeT,
      hasFrete: !!frete,
      hasSale: !!sale,
      executed: false,
      revenue: 0,
      cost: 0,
      penalties: 0,
      notes: []
    };

    if (!sale) {
      if (frete) {
        const freteCost = shipSizeT * frete.usd_t;
        ship.cost += freteCost;
        ship.penalties += pUnusedFrete;
        ship.notes.push(`Frete contratado sem venda (${frete.label}) → paga frete ${fmtUSD(freteCost)} + multa frete não usado ${fmtUSD(pUnusedFrete)}.`);
      }
      ships.push(ship);
      continue;
    }

    const { costUsd, filled, missingT } = consumeInventoryFifo(lots, shipSizeT);

    if (!filled) {
      ship.penalties += pSaleCancel;
      ship.cost += costUsd;

      ship.notes.push(`Venda sem lastro (${sale.label}) → navio NÃO completo. Faltaram ${Math.round(missingT)} t.`);
      ship.notes.push(`Multa venda sem lastro: ${fmtUSD(pSaleCancel)}.`);

      if (frete) {
        const freteCost = shipSizeT * frete.usd_t;
        ship.cost += freteCost;
        ship.penalties += pUnusedFrete;
        ship.notes.push(`Frete contratado (${frete.label}) e navio não embarcou → paga frete ${fmtUSD(freteCost)} + multa frete não usado ${fmtUSD(pUnusedFrete)}.`);
      }
      ships.push(ship);
      continue;
    }

    ship.executed = true;
    ship.cost += costUsd;

    if (frete) {
      const freteCost = shipSizeT * frete.usd_t;
      ship.cost += freteCost;
      ship.notes.push(`Frete aplicado (${frete.label}): ${fmtUSD(freteCost)}.`);
    }

    ship.revenue = shipSizeT * sale.price_usd_t;
    ship.notes.push(`Venda executada (${sale.label}): ${fmtUSD(ship.revenue)}.`);

    ships.push(ship);
  }

  if (shipCount === 1 && totalBoughtT > shipSizeT) {
    const excessT = totalBoughtT - shipSizeT;
    const pen = excessT * pOverBuyPerT;
    total.penalties += pen;
    total.notes.push(`Compras excederam 1 navio (${shipSizeT} t). Excedente: ${Math.round(excessT)} t.`);
    total.notes.push(`Multa excesso (US$ ${pOverBuyPerT}/t): ${fmtUSD(pen)}.`);
  }

  for (const s of ships) {
    total.revenue += s.revenue;
    total.cost += s.cost;
    total.penalties += s.penalties;
  }

  // Demurrage acumulado (custo) - soma por navio
  if (state.freightPlansByPort && typeof state.freightPlansByPort === 'object') {
    const dem = Object.values(state.freightPlansByPort).reduce((s,p)=>s+(p?.demurrageAcc||0),0);
    if (dem) total.cost += dem;
  }
  total.pnl = total.revenue - total.cost - total.penalties;

  return { shipSizeT, shipCount, ships, total };
}


function buildPortLotsUpToRound(port, upToRound){
  const lots = [];
  for (let r = 1; r <= upToRound; r++){
    const rd = getRoundData(r);
    const exw = getConfirmedChoice(state.confirmed.exw, r);
    if (!exw) continue;
    if ((exw.corredor || "") !== port) continue;
    lots.push({ vol_t: (exw.volume_t ?? 0), cost_usd_t: exwCostUsdPerT(rd, exw) });
  }
  return lots;
}

function consumeLotsFIFO(lots, qty_t){
  let remaining = qty_t;
  let taken = 0;
  let costUsd = 0;
  while (remaining > 0 && lots.length > 0){
    const lot = lots[0];
    const take = Math.min(remaining, lot.vol_t);
    if (take > 0){
      taken += take;
      costUsd += take * (lot.cost_usd_t ?? 0);
      lot.vol_t -= take;
      remaining -= take;
    }
    if (lot.vol_t <= 1e-9) lots.shift();
  }
  return { taken_t: taken, cost_usd: costUsd, remaining_t: remaining };
}

function computePartial(upToRound) {
  // P/L parcial (informativo) – usa o estado confirmado até a rodada atual.
  const rules = getActiveRules() || {};
  const shipSizeT = rules.ship_sizes_t?.[0] ?? 60000;

  // ----- Compras EXW (FIFO global) -----
  const lots = [];
  for (let r = 1; r <= upToRound; r++) {
    const rd = getRoundData(r);
    const exw = getConfirmedChoice(state.confirmed.exw, r);
    if (!exw) continue;
    lots.push({ vol_t: exw.volume_t, cost_usd_t: exwCostUsdPerT(rd, exw) });
  }

  // ----- Vendas China (por volume) -----
  const sales = [];
  for (let r = 1; r <= upToRound; r++) {
    const rd = getRoundData(r);
    const china = getConfirmedChoice(state.confirmed.china, r);
    if (!china) continue;
    const vol = (china.volume_t ?? shipSizeT);
    sales.push({ round: r, vol_t: vol, price_usd_t: chinaPriceUsdPerT(rd, china) });
  }

  // ----- Fretes contratados (por porto) -----
  const plans = (state.freightPlansByPort && typeof state.freightPlansByPort === "object") ? state.freightPlansByPort : {};
  const freightCostUsd = Object.keys(plans).reduce((acc, p) => acc + shipSizeT * (plans[p]?.usd_t ?? 0), 0);

  // Demurrage acumulado até aqui (já é atualizado por rodada no endRound)
  const demurrageUsd = Object.keys(plans).reduce((acc, p) => acc + (plans[p]?.demurrageAcc ?? 0), 0);

  // Consome inventário FIFO para atender vendas, na ordem em que foram confirmadas
  let revenue = 0;
  let cost = 0;

  sales.forEach((s) => {
    let remaining = s.vol_t;
    while (remaining > 0 && lots.length > 0) {
      const lot = lots[0];
      const take = Math.min(remaining, lot.vol_t);
      revenue += take * s.price_usd_t;
      cost += take * lot.cost_usd_t;
      lot.vol_t -= take;
      remaining -= take;
      if (lot.vol_t <= 1e-9) lots.shift();
    }
    // Se faltar lastro, a parte não atendida não entra no parcial (informativo)
  });

  const totalCost = cost + freightCostUsd + demurrageUsd;
  const pnl = revenue - totalCost;

  return {
    totalRevenueUsd: revenue,
    totalCostUsd: totalCost,
    totalFreightUsd: freightCostUsd,
    totalDemurrageUsd: demurrageUsd,
    pnlUsd: pnl
  };
}

// --------------------
// UI de calibração (painel)
function processEmbarkmentsForRound(roundNum){
  // ✅ NOVA LÓGICA (embarque progressivo):
  // - Se o frete foi marcado para embarcar na rodada X, a partir de X o navio "abre".
  // - Em cada rodada >= X, embarcamos o que houver disponível (FIFO) até completar 60k.
  // - Assim, compras feitas após a rodada X entram no custo do embarque.
  const rules = getActiveRules() || {};
  const shipSizeT = rules.ship_sizes_t?.[0] ?? 60000;

  state.freightPlansByPort = (state.freightPlansByPort && typeof state.freightPlansByPort === "object") ? state.freightPlansByPort : {};
  const plans = state.freightPlansByPort;

  Object.keys(plans).forEach((port) => {
    const plan = plans[port];
    if (!plan || !plan.targetRound) return;
    if (roundNum < plan.targetRound) return;

    // só embarca se houver BID vinculado
    const bidRound = plan.linkedBidRound ?? null;
    if (!bidRound) {
      plan.shippedRound = roundNum;
      plan.shipped_t = 0;
      plan.shipCostUsd = 0;
      plan.shipComplete = false;
      return;
    }

    const prevShipped = Number(plan.shipped_t ?? 0);

    // Recalcula embarcado acumulado (FIFO) com base nas compras até a rodada atual.
    const lots = buildPortLotsUpToRound(port, roundNum);
    const res = consumeLotsFIFO(lots, shipSizeT);

    const newShipped = Number(res.taken_t ?? 0);
    plan.shippedRound = roundNum;          // última rodada em que recalculamos/atualizamos
    plan.shipped_t = newShipped;           // embarcado acumulado até a rodada atual
    plan.shipCostUsd = Number(res.cost_usd ?? 0); // custo (USD) do que foi embarcado (FIFO)
    plan.shipComplete = (newShipped >= shipSizeT - 1e-9);

    // Atualiza o BID apenas pelo delta (para não somar repetido a cada rodada)
    const delta = Math.max(0, newShipped - prevShipped);
    state.confirmed = state.confirmed || {};
    state.confirmed.china = state.confirmed.china || {};
    state.confirmed.cfr = state.confirmed.cfr || {};
    const bid = state.confirmed.china[bidRound] || state.confirmed.cfr[bidRound];
    if (bid && delta > 0) {
      bid.shipped_t = (bid.shipped_t ?? 0) + delta;
      bid.shippedPort = port;
      bid.shippedRound = roundNum;
    }
  });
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

function buildLongShortSnapshot() {
  const confirmed = state.confirmed || {};
  const exwMap = confirmed.exw || {};
  const chinaMap = confirmed.china || confirmed.cfr || {};
  const plans = (state.freightPlansByPort && typeof state.freightPlansByPort === 'object') ? state.freightPlansByPort : {};
  const shipSize = Number(getActiveRules()?.ship_sizes_t?.[0] || 60000) || 60000;

  const exws = Object.entries(exwMap)
    .map(([round, exw]) => exw ? { ...exw, __round: Number(round) } : null)
    .filter(Boolean);
  const bids = Object.entries(chinaMap)
    .map(([round, bid]) => bid ? { ...bid, __round: Number(round) } : null)
    .filter(Boolean);
  const planEntries = Object.entries(plans)
    .map(([port, plan]) => plan ? { port, ...plan } : null)
    .filter(Boolean);

  const originVol = exws.reduce((s, exw) => s + safeNum(exw.volume_t ?? exw.volume), 0);
  const soldVol = bids.reduce((s, bid) => s + safeNum(bid.volume_t ?? bid.volume ?? shipSize), 0);
  const netVol = originVol - soldVol;
  const positionLabel = netVol > 0 ? `LONG ${fmtLsNum(netVol)} t` : (netVol < 0 ? `SHORT ${fmtLsNum(Math.abs(netVol))} t` : 'FLAT');

  const freightTotalVol = planEntries.length * shipSize;
  const freightLinked = planEntries.filter(pl => pl.linkedBidRound != null);
  const freightOpen = planEntries.filter(pl => pl.linkedBidRound == null);

  const bidsWithFreight = bids.filter(b => !!b.linkedFreightPort);
  const bidsWithoutFreight = bids.filter(b => !b.linkedFreightPort);

  const portOrder = ['santos', 'paranagua', 'riogrande', 'barcarena', 'itaqui'];
  const portVolumes = Object.fromEntries(portOrder.map(p => [p, 0]));
  exws.forEach(exw => {
    const port = String(exw.corredor || '').trim();
    if (port && portVolumes[port] != null) portVolumes[port] += safeNum(exw.volume_t ?? exw.volume);
  });

  const flowEntries = planEntries.filter(pl => {
    const bidRound = Number(pl.linkedBidRound);
    if (!bidRound) return false;
    const bid = bids.find(b => Number(b.__round) === bidRound);
    return !!bid;
  });
  const completeFlowCount = flowEntries.length;
  const completeFlowVol = flowEntries.reduce((s, pl) => {
    const bid = bids.find(b => Number(b.__round) === Number(pl.linkedBidRound));
    return s + Math.min(shipSize, safeNum(bid?.volume_t ?? bid?.volume ?? shipSize));
  }, 0);

  const boughtWithoutSaleVol = Math.max(0, originVol - soldVol);
  const saleWithoutFreightVol = bidsWithoutFreight.reduce((s, bid) => s + safeNum(bid.volume_t ?? bid.volume ?? shipSize), 0);
  const freightWithoutBuyerVol = freightOpen.length * shipSize;

  let weightedOriginRsSaca = 0, weightedOriginUsdT = 0, weightedFreightUsdT = 0, weightedSaleUsdT = 0, weightedVol = 0;
  flowEntries.forEach(pl => {
    const bid = bids.find(b => Number(b.__round) === Number(pl.linkedBidRound));
    if (!bid) return;
    const flowVol = Math.min(shipSize, safeNum(bid.volume_t ?? bid.volume ?? shipSize));
    if (flowVol <= 0) return;
    const portExws = exws.filter(exw => String(exw.corredor || '').trim() === String(pl.port || '').trim());
    const portVol = portExws.reduce((s, exw) => s + safeNum(exw.volume_t ?? exw.volume), 0);
    let avgRsSaca = 0;
    let avgUsdT = 0;
    if (portVol > 0) {
      avgRsSaca = portExws.reduce((s, exw) => s + safeNum(exw.price_brl_saca ?? exw.price) * safeNum(exw.volume_t ?? exw.volume), 0) / portVol;
      avgUsdT = portExws.reduce((s, exw) => {
        const rd = getRoundData(Number(exw.__round) || 1) || getRoundData(state.round) || {};
        return s + exwCostUsdPerT(rd, exw) * safeNum(exw.volume_t ?? exw.volume);
      }, 0) / portVol;
    }
    const rdBid = getRoundData(Number(bid.__round) || 1) || getRoundData(state.round) || {};
    const saleUsdT = chinaPriceUsdPerT(rdBid, bid);
    weightedOriginRsSaca += avgRsSaca * flowVol;
    weightedOriginUsdT += avgUsdT * flowVol;
    weightedFreightUsdT += safeNum(pl.usd_t) * flowVol;
    weightedSaleUsdT += saleUsdT * flowVol;
    weightedVol += flowVol;
  });

  const avgOriginRsSaca = weightedVol > 0 ? weightedOriginRsSaca / weightedVol : 0;
  const avgOriginUsdT = weightedVol > 0 ? weightedOriginUsdT / weightedVol : 0;
  const avgFreightUsdT = weightedVol > 0 ? weightedFreightUsdT / weightedVol : 0;
  const avgSaleUsdT = weightedVol > 0 ? weightedSaleUsdT / weightedVol : 0;
  const avgFobUsdT = avgOriginUsdT;
  const avgCfrCostUsdT = avgOriginUsdT + avgFreightUsdT;
  const conv = Number(getRoundData(state.round)?.conv_centbu_to_usd_t || getActiveRules()?.conversion?.centbu_to_usd_t_default || 0.367454) || 0.367454;
  const costCbu = conv > 0 ? (avgCfrCostUsdT / conv) : 0;
  const saleCbu = conv > 0 ? (avgSaleUsdT / conv) : 0;
  const marginCbu = saleCbu - costCbu;

  return {
    shipSize,
    positionLabel,
    originVol,
    soldVol,
    netVol,
    freightCount: planEntries.length,
    freightTotalVol,
    freightLinkedCount: freightLinked.length,
    freightLinkedVol: freightLinked.length * shipSize,
    freightOpenCount: freightOpen.length,
    freightOpenVol: freightOpen.length * shipSize,
    bidsCount: bids.length,
    bidsVol: soldVol,
    bidsWithFreightCount: bidsWithFreight.length,
    bidsWithFreightVol: bidsWithFreight.reduce((s, bid) => s + safeNum(bid.volume_t ?? bid.volume ?? shipSize), 0),
    bidsWithoutFreightCount: bidsWithoutFreight.length,
    bidsWithoutFreightVol: saleWithoutFreightVol,
    portVolumes,
    ships: planEntries.map((pl, idx) => ({
      label: pl.label || `Frete ${idx + 1}`,
      portLabel: PORT_LABEL_SAFE(pl.port || '—'),
      status: pl.linkedBidRound != null ? 'Vinculado' : 'Aberto',
      targetRound: pl.targetRound || null,
      linkedBidRound: pl.linkedBidRound || null,
    })),
    completeFlowCount,
    completeFlowVol,
    boughtWithoutSaleVol,
    saleWithoutFreightVol,
    freightWithoutBuyerVol,
    avgOriginRsSaca,
    avgOriginUsdT,
    avgFobUsdT,
    avgFreightUsdT,
    avgCfrCostUsdT,
    avgSaleUsdT,
    costCbu,
    saleCbu,
    marginCbu,
  };
}

function buildResultsPayload() {
  // Resultado final (3 blocos):
  // 1) Geral
  // 2) Por Negociação (BID/Navio) – até 5 (1 por porto)
  // 3) Por Porto – 5 portos sempre
  try {
    const rules = getActiveRules() || {};
    const roundsMax = rules.rounds || 10;
    const shipSizeT = (rules.ship_sizes_t && rules.ship_sizes_t[0]) ? rules.ship_sizes_t[0] : 60000;

    // Ordem fixa dos 5 portos (sempre mostrar)
    const PORTS = ["barcarena","itaqui","santos","paranagua","riogrande"];

    const confirmed = state.confirmed || {};
    const exwByRound = confirmed.exw || {};
    const bidsByRound = (confirmed.china || confirmed.cfr || {});
    const oceanByPort = confirmed.ocean || {};
    const plansByPort = (state.freightPlansByPort && typeof state.freightPlansByPort === "object") ? state.freightPlansByPort : oceanByPort;

    function getBidRoundForPort(portKey){
      // 1) prefer plan.linkedBidRound
      const pl = plansByPort && plansByPort[portKey];
      if (pl && pl.linkedBidRound) return parseInt(pl.linkedBidRound,10);

      // 2) search bids with linkedFreightPort == portKey
      const china = confirmed.china || {};
      for (const [r, b] of Object.entries(china)){
        if (b && b.linkedFreightPort === portKey) return parseInt(r,10);
      }
      return null;
    }

    function getBid(bidRound){
      if (!bidRound) return null;
      const china = confirmed.china || {};
      const cfr = confirmed.cfr || {};
      return china[bidRound] || cfr[bidRound] || null;
    }

    function getPlan(portKey){
      const pl = (plansByPort && plansByPort[portKey]) ? plansByPort[portKey] : null;
      if (!pl) return null;
      // normalize
      pl.embarqueRound = pl.embarqueRound || pl.embarque || pl.targetRound || pl.target || null;
      pl.usd_t = (typeof pl.usd_t === "number") ? pl.usd_t : (typeof pl.price_usd_t === "number" ? pl.price_usd_t : pl.usdT);
      pl.demurrageAcc = (typeof pl.demurrageAcc === "number") ? pl.demurrageAcc : 0;
      pl.shipped_t = (typeof pl.shipped_t === "number") ? pl.shipped_t : 0;
      return pl;
    }

    function fmtNegLabel(i){ return `Negociação ${i}`; }

    // --- Consolidar negociações (1 por porto, até 5)
    const negotiations = [];
    const notes = [];

    // flags de “uso” por porto (para bloco 3)
    const portUsage = {};
    PORTS.forEach(p => portUsage[p] = { used:false, messages:[], negotiation:null });

    // detectar originação por porto (informativo)
    const originByPort = {};
    PORTS.forEach(p => originByPort[p]=0);
    for (const c of Object.values(exwByRound)){
      if (!c) continue;
      const p = c.corredor || null;
      if (p && originByPort[p] != null) originByPort[p] += (c.volume_t ?? c.volume ?? 0);
    }

    // helper: compute soy cost FIFO for a port up to embarqueRound, consuming shipSizeT
    function computeSoyCostFor(portKey, embarqueRound){
      if (!portKey || !embarqueRound) return 0;
      const lots = buildPortLotsUpToRound(portKey, embarqueRound);
      const res = consumeLotsFIFO(lots, shipSizeT);
      return res && typeof res.cost_usd === "number" ? res.cost_usd : 0;
    }

    // helper: compute china revenue for bidRound
    function computeRevenueFor(bidRound){
      const bid = getBid(bidRound);
      if (!bid) return 0;
      const rd = getRoundData(bidRound);
      const px = chinaPriceUsdPerT(rd, bid);
      return shipSizeT * px;
    }

    // determine end-of-game round
    const atEnd = (state.round >= roundsMax);

    PORTS.forEach((portKey, idx0)=>{
      const i = idx0+1;
      const plan = getPlan(portKey);
      const bidRound = getBidRoundForPort(portKey);
      const bid = getBid(bidRound);

      // determine if used
      const hasOrigin = (originByPort[portKey] || 0) > 0;
      const hasPlan = !!plan && (plan.status === "confirmed" || plan.confirmed || plan.usd_t != null);
      const hasBid = !!bid && (bid.status === "confirmed" || bid.confirmed || true);

      if (hasOrigin || hasPlan || hasBid) portUsage[portKey].used = true;

      // status logic
      let status = "Não utilizado";
      let executed = false;

      if (!hasPlan && !hasBid && hasOrigin){
        status = "Soja originada, mas sem frete e sem BID.";
        portUsage[portKey].messages.push(status);
      } else if (hasBid && !hasPlan){
        status = "BID fechado, mas sem frete marítimo.";
        portUsage[portKey].messages.push(status);
      } else if (hasPlan && !hasBid){
        status = "Frete contratado, mas sem BID.";
        portUsage[portKey].messages.push(status);
      } else if (hasPlan && hasBid){
        // executed only if shipped completed (>= 60k)
        const shippedOk = (plan.shipped_t || 0) >= shipSizeT;
        if (shippedOk){
          executed = true;
          status = "Executada.";
        } else if (atEnd){
          status = "Cancelada: não completou 60.000 t até o fim do jogo (BID e frete cancelados – informativo).";
          portUsage[portKey].messages.push(status);
        } else {
          status = "Pendente: aguardando completar carga.";
          portUsage[portKey].messages.push(status);
        }
      }

      // build negotiation result
      const neg = {
        idx: i,
        portKey,
        portLabel: PORT_LABEL_SAFE(portKey),
        bidRound: bidRound || null,
        bidLabel: bid ? (bid.label || bid.name || `CHINA ${bidRound}`) : null,
        embarqueRound: plan ? (plan.embarqueRound || null) : null,
        executed,
        status,
        revenue: 0,
        soyCost: 0,
        oceanCost: 0,
        demurrageCost: 0,
        pnl: 0
      };

      if (executed){
        neg.revenue = computeRevenueFor(bidRound);
        // ✅ Soja: custo FIFO do que foi efetivamente embarcado (pode ser completado após a rodada de embarque)
        // O processEmbarkmentsForRound atualiza plan.shipCostUsd a cada rodada com base nas compras até a rodada atual.
        neg.soyCost = (plan && typeof plan.shipCostUsd === "number")
          ? plan.shipCostUsd
          : computeSoyCostFor(portKey, state.round);
        neg.oceanCost = shipSizeT * (plan.usd_t || 0);
        neg.demurrageCost = plan.demurrageAcc || 0;
        neg.pnl = neg.revenue - neg.soyCost - neg.oceanCost - neg.demurrageCost;
      }

      negotiations.push(neg);
      portUsage[portKey].negotiation = neg;
    });

    // --- Bloco 1: Geral (somente negociações executadas)
    const total = { revenue:0, cost:0, pnl:0, demurrage:0, ocean:0, soy:0 };
    negotiations.forEach(n=>{
      if (!n.executed) return;
      total.revenue += n.revenue;
      total.soy += n.soyCost;
      total.ocean += n.oceanCost;
      total.demurrage += n.demurrageCost;
    });
    total.cost = total.soy + total.ocean + total.demurrage;
    total.pnl = total.revenue - total.cost;

    // --- Bloco 2: Por Negociação (até 5)
    const bidLines = [];
    negotiations.forEach(n=>{
      bidLines.push(`${fmtNegLabel(n.idx)} • Porto ${n.portLabel}`);
      if (n.executed){
        bidLines.push(`  BID: R${n.bidRound} ${n.bidLabel || ""} • Embarque: R${n.embarqueRound || "-"}`);
        bidLines.push(`  Receita: ${fmtUSD(n.revenue)} • Custo soja: ${fmtUSD(n.soyCost)}`);
        bidLines.push(`  Frete mar.: ${fmtUSD(n.oceanCost)} • Demurrage: ${fmtUSD(n.demurrageCost)}`);
        bidLines.push(`  P/L Negociação: ${fmtUSD(n.pnl)}`);
      } else {
        bidLines.push(`  Status: ${n.status}`);
      }
      bidLines.push("");
    });
    const blockBids = bidLines.join("\n").trim();

    // --- Bloco 3: Por Porto (sempre 5 portos)
    const portLines = [];
    PORTS.forEach((p)=>{
      const u = portUsage[p];
      const label = PORT_LABEL_SAFE(p);
      if (!u.used){
        portLines.push(`${label}: Não utilizado`);
        return;
      }
      const orig = originByPort[p] || 0;
      // shipped total (60k se executado; 0 se não)
      const shipped = (u.negotiation && u.negotiation.executed) ? shipSizeT : 0;
      const saldo = orig - shipped;
      portLines.push(`${label}: Originado ${FMT_TON_SAFE(orig)} t • Embarcado ${FMT_TON_SAFE(shipped)} t • Saldo ${FMT_TON_SAFE(saldo)} t`);
      if (u.messages && u.messages.length){
        u.messages.forEach(msg=>portLines.push(`  - ${msg}`));
      } else {
        portLines.push(`  - Operação executada.`);
      }
    });
    const blockPorts = portLines.join("\n");

    const insight =
      total.pnl >= 0
        ? "✅ Bom resultado: operação fechou no positivo. Compare receita vs custos por negociação/porto."
        : "⚠️ Resultado negativo: avalie custo de originação, fretes e timing do BID.";

    return {
      out: { total },
      text: {
        title: "RESULTADO FINAL",
        revenue: fmtUSD(total.revenue),
        cost: fmtUSD(total.cost),
        penalties: fmtUSD(0),
        pnl: fmtUSD(total.pnl),
        ship1: "— RESULTADO POR NEGOCIAÇÃO (1–5) —\n" + (blockBids || "Nenhuma negociação."),
        ship2: "— STATUS POR PORTO (5 portos) —\n" + (blockPorts || "Sem dados."),
        penaltiesApplied: "Notas:\n" + (notes.length ? notes.join("\n") : "Sem notas adicionais."),
        insight
      }
    };
  } catch (e) {
    console.error(e);
    // fallback ultra seguro: nunca deixar tela branca
    return {
      out: { total: { revenue:0, cost:0, penalties:0, pnl:0 } },
      text: {
        title: "RESULTADO FINAL",
        revenue: fmtUSD(0),
        cost: fmtUSD(0),
        penalties: fmtUSD(0),
        pnl: fmtUSD(0),
        ship1: "Erro ao gerar resultado por negociação.",
        ship2: "Erro ao gerar status por porto.",
        penaltiesApplied: "Ocorreu um erro ao consolidar o resultado. Veja o console.",
        insight: "⚠️ Erro ao consolidar resultado."
      }
    };
  }
}

function getExwInlandByCorridor(offer){
  // A partir da Etapa 1, todas as ofertas EXW já possuem inland_by_corridor no gameData.json.
  if (offer && offer.inland_by_corridor && typeof offer.inland_by_corridor === "object") {
    return offer.inland_by_corridor;
  }

  // Segurança: se por algum motivo vier sem o mapa, retorna zeros (não quebra o jogo)
  return { barcarena:0, itaqui:0, santos:0, paranagua:0, riogrande:0 };
}

function getAllowedPortsForFreight(chosen){
  const raw = String(chosen?.label || chosen?.name || chosen?.id || "").toUpperCase();
  const m = raw.match(/(\d+)/);
  const num = m ? parseInt(m[1], 10) : NaN;
  // Arco Norte: Frete 1 e 2 -> Barcarena / Itaqui
  if (num === 1 || num === 2) return ["barcarena", "itaqui"];
  // Arco Sul/Sudeste: Frete 3, 4 e 5 -> Santos / Paranaguá / Rio Grande
  return ["santos", "paranagua", "riogrande"];
}


 function requireActive(){if(state.finished)throw Error('Partida encerrada');}
 function current(){return getRoundData(state.round);}
 function buy(id,port){
  requireActive();const rd=current(),o=rd.offers_exw.find(x=>String(x.id)===String(id));
  if(!o||!PORTS.some(p=>p.key===port))throw Error('Oferta ou corredor inválido');
  const cost=getExwInlandByCorridor(o)[port];if(!Number.isFinite(cost)||cost>=99999)throw Error('Corredor indisponível');
  const chosen={...o,ref_cbot_cent_bu:rd.cbot_cent_bu,ref_cambio:rd.usd,corredor:port,inland_usd_t_selected:cost};
  state.confirmed.exw[state.round]=chosen;upsertExwPositionForRound(state.round,rd,chosen);return chosen;
 }
 function sell(id){
  requireActive();const rd=current(),o=rd.china_offers.find(x=>String(x.id)===String(id));if(!o)throw Error('BID inválido');
  const previous=state.confirmed.china[state.round];if(previous?.linkedFreightPort)throw Error('Desvincule o frete antes de substituir o BID');
  state.confirmed.china[state.round]={...o,ref_cbot_cent_bu:rd.cbot_cent_bu,ref_cambio:rd.usd,port:null,status:'CONFIRMADO'};
 }
 function link(port,bidRound){
  requireActive();const p=state.freightPlansByPort[port],b=state.confirmed.china[bidRound];
  if(!p||!b||p.linkedBidRound||b.linkedFreightPort)throw Error('Frete ou BID indisponível para vínculo');
  p.linkedBidRound=Number(bidRound);b.linkedFreightPort=port;
 }
 function contract(id,port,targetRound,bidRound){
  requireActive();const rd=current(),o=rd.ocean_freight.find(x=>String(x.id)===String(id));
  if(!o||!getAllowedPortsForFreight(o).includes(port)||state.freightPlansByPort[port]||state.freightPlanByRound[state.round])throw Error('Frete ou porto indisponível');
  const target=mode==='guided'?state.round:Number(targetRound);
  if(!Number.isInteger(target)||target<state.round||target>getActiveRules().rounds)throw Error('Rodada de embarque inválida');
  if(bidRound&&(!state.confirmed.china[bidRound]||state.confirmed.china[bidRound].linkedFreightPort))throw Error('BID indisponível');
  state.confirmed.ocean[state.round]={...o,ref_cambio:rd.usd};
  state.freightPlansByPort[port]={port,contractRound:state.round,targetRound:target,usd_t:o.usd_t,label:o.label,ref_cambio:rd.usd,demurrageUsdPerRound:o.demurrage_usd_round??0,demurrageAcc:0,lastChargedRound:null};
  state.freightPlanByRound[state.round]=port;if(bidRound)link(port,bidRound);
 }
 function discard(kind){
  requireActive();const r=state.round;
  if(kind==='exw'){delete state.confirmed.exw[r];removeExwPositionForRound(r);}
  if(kind==='china'){const b=state.confirmed.china[r];if(b?.linkedFreightPort)delete state.freightPlansByPort[b.linkedFreightPort]?.linkedBidRound;delete state.confirmed.china[r];}
  if(kind==='ocean'){const port=state.freightPlanByRound[r],p=state.freightPlansByPort[port];if(p?.linkedBidRound&&state.confirmed.china[p.linkedBidRound])delete state.confirmed.china[p.linkedBidRound].linkedFreightPort;delete state.freightPlansByPort[port];delete state.freightPlanByRound[r];delete state.confirmed.ocean[r];}
 }
 function advance(){
  requireActive();
    const nextR = state.round + 1;

  // soma compras EXW confirmadas por porto até a rodada atual
  const boughtByPort = {};
  for (let r = 1; r <= state.round; r++) {
    const exw = getConfirmedChoice(state.confirmed.exw, r);
    if (!exw) continue;
    const p = exw.corredor;
    const v = (exw.volume_t ?? 0);
    if (!p) continue;
    boughtByPort[p] = (boughtByPort[p] || 0) + v;
  }

  state.freightPlansByPort = (state.freightPlansByPort && typeof state.freightPlansByPort === 'object') ? state.freightPlansByPort : {};
  Object.keys(state.freightPlansByPort).forEach((port) => {
    const plan = state.freightPlansByPort[port];
    if (!plan || !plan.targetRound) return;

    const bought = boughtByPort[port] || 0;
    const required = 60000;
    if (nextR > plan.targetRound && bought < required) {
      if (plan.lastChargedRound !== nextR) {
        plan.demurrageAcc = (plan.demurrageAcc ?? 0) + (plan.demurrageUsdPerRound ?? 0);
        plan.lastChargedRound = nextR;
      }
    }
  });


  const totalRounds=getActiveRules().rounds||scenario.rounds.length;
  if(state.round<totalRounds){state.round++;processEmbarkmentsForRound(state.round);}
  else state.finished=true;
  return state.finished;
 }
 return {state,current,buy,sell,contract,link,discard,advance,ports:PORTS,allowedPorts:getAllowedPortsForFreight,partial:()=>computePartial(state.round),book:buildLongShortSnapshot,final:buildResultsPayload,legacyPenaltyModel:computeFinal,originBasis:(offer,port)=>computeExwOriginBasis(current(),{...offer,corredor:port,inland_usd_t_selected:getExwInlandByCorridor(offer)[port]}),salePrice:o=>chinaPriceUsdPerT(current(),o),mtm:()=>state.exwPositions.map(p=>({...p,marketBasis:current().basis_porto?.[p.port],mtmBasis:current().basis_porto?.[p.port]-p.originBasis}))};
}
root.TGScenario={createScenarioEngine};
})(typeof window!=='undefined'?window:globalThis);
