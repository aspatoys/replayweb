import type { AssetLocator } from '../assetLocator';
import type { ConfigCatalog } from '../configCatalog';
import {
  idKey,
  pBig,
  pBool,
  pBytes,
  pGet,
  pInt,
  pItems,
  toJsonId,
  type GameProtocolContext,
  type ProtoObj,
} from '../protoContext';
import type {
  ProtocolFrameRaw,
  RelicDisplay,
  RelicRecordPayload,
  ShopRecordPayload,
  TimelineEventPayload,
} from '../types';
import {
  ACTION_NAMES,
  eventIcon,
  localizeRelicSource,
  relicSourceIcon,
} from './localization';
import { playerNameOf } from './monsters';

export interface PendingRelicOffer {
  level: number;
  source: string;
  sourceIconPath: string;
  refreshCount: number;
  purchaseCost: number;
}

export interface PendingShopVisit {
  frameIndex: number;
  round: number;
  playerId: bigint;
  shopType: string;
  cards: number[];
  price: number;
  discount: number;
  freeCard: number;
  freeCardNum: number;
  alreadys: boolean[];
  buyIndices: number[];
  isClosed: boolean;
}

export interface PendingEventSelection {
  frameIndex: number;
  round: number;
  playerId: bigint;
  candidateIds: number[];
}

export function buildRelicDisplay(
  id: number,
  config: ConfigCatalog,
  assets: AssetLocator,
): RelicDisplay {
  return {
    id,
    name: config.relic(id),
    quality: config.relicQuality(id),
    image: assets.relic(id, config.relicAssets(id)),
  };
}

export function formatLevelText(level: number): string {
  return level > 0 ? `第 ${level} 档` : '—';
}

export function formatRefreshText(isRefresh: boolean, refreshNumber: number): string {
  if (isRefresh) return `第 ${Math.max(1, refreshNumber)} 次刷新`;
  if (refreshNumber > 0) return `刷新 ${refreshNumber} 次后选择`;
  return '未刷新';
}

export function buildShopRecord(
  visit: PendingShopVisit,
  playerNames: Map<string, string>,
  playerHeroes: Map<string, string>,
  config: ConfigCatalog,
): ShopRecordPayload {
  const bought = visit.buyIndices
    .filter((idx) => idx >= 0 && idx < visit.cards.length)
    .map((idx) => `第${idx + 1}个 ${config.card(visit.cards[idx]!)}`);
  const boughtText = bought.length > 0 ? bought.join('、') : '';
  const hasPurchase = visit.buyIndices.length > 0;
  const priceText =
    visit.discount > 0
      ? `${visit.price}（折后 ${Math.max(0, visit.price - visit.discount)}）`
      : visit.price > 0
        ? `${visit.price}`
        : '—';
  const soldOutParts = visit.alreadys
    .map((sold, index) => (sold ? `第${index + 1}格已售出` : ''))
    .filter((s) => s.length > 0);
  const soldOutText = soldOutParts.length > 0 ? soldOutParts.join('、') : '';
  const purchaseText = hasPurchase ? boughtText : visit.isClosed ? '未购买，关闭商店' : '—';

  return {
    frameIndex: visit.frameIndex,
    round: visit.round,
    playerId: toJsonId(visit.playerId),
    playerName: playerNameOf(playerNames, visit.playerId),
    heroName: playerHeroes.get(idKey(visit.playerId)) ?? '未知角色',
    shopType: visit.shopType,
    optionsText: visit.cards.map((id) => config.card(id)).join('、'),
    price: visit.price,
    discount: visit.discount,
    priceText,
    freeCard: visit.freeCard,
    freeCardNum: visit.freeCardNum,
    alreadys: [...visit.alreadys],
    buyIndices: [...visit.buyIndices],
    boughtText,
    purchaseText,
    isClosed: visit.isClosed,
    hasPurchase,
    soldOutText,
  };
}

function sameNumberArray(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export interface ParseActionsContext {
  protocol: GameProtocolContext;
  config: ConfigCatalog;
  assets: AssetLocator;
  playerNames: Map<string, string>;
  playerHeroes: Map<string, string>;
  seenActions: Set<bigint>;
  pendingRelicOffers: Map<string, PendingRelicOffer>;
  pendingRelicPurchaseCosts: Map<string, number>;
  confirmedRelicPurchases: Set<string>;
  pendingShopVisits: Map<string, PendingShopVisit>;
  pendingEventSelections: Map<string, PendingEventSelection>;
  actionCounts: Map<string, number>;
  relics: RelicRecordPayload[];
  shops: ShopRecordPayload[];
  events: TimelineEventPayload[];
}

export function parseActions(
  frame: ProtocolFrameRaw,
  round: number,
  predict: ProtoObj | null,
  ctx: ParseActionsContext,
): void {
  if (!predict) return;
  const {
    protocol,
    config,
    assets,
    playerNames,
    playerHeroes,
    seenActions,
    pendingRelicOffers,
    pendingRelicPurchaseCosts,
    confirmedRelicPurchases,
    pendingShopVisits,
    pendingEventSelections,
    actionCounts,
    relics,
    shops,
    events,
  } = ctx;

  for (const action of pItems<ProtoObj>(pGet(predict, 'Actions'))) {
    const actionId = pInt(action, 'Id');
    const sn = pBig(action, 'Sn');
    if (sn !== 0n) {
      if (seenActions.has(sn)) continue;
      seenActions.add(sn);
    }

    const playerId = pBig(action, 'PlayerId');
    const pKey = idKey(playerId);
    const meta = ACTION_NAMES[actionId] ?? { name: `动作 ${actionId}`, key: 'event' };
    const actionCountKey = `${actionId} · ${meta.name}`;
    actionCounts.set(actionCountKey, (actionCounts.get(actionCountKey) ?? 0) + 1);

    if (actionId === 5317) {
      try {
        const select = protocol.decode('party.protocol.SelectEventC2S', pBytes(action, 'Data'));
        const candidateIds = pItems<number | bigint>(pGet(select, 'Events'))
          .map((x) => Number(x))
          .filter((id) => id > 0);
        if (candidateIds.length > 0) {
          pendingEventSelections.set(pKey, {
            frameIndex: frame.index,
            round,
            playerId,
            candidateIds,
          });
          continue;
        }
      } catch {
        // ignore decode failures
      }
    }

    if (actionId === 5249) {
      try {
        const purchase = protocol.decode('party.protocol.BuyRelicC2S', pBytes(action, 'Data'));
        pendingRelicPurchaseCosts.set(pKey, pInt(purchase, 'RelicGold'));
      } catch {
        // ignore
      }
      continue;
    }

    if (actionId === 5250) {
      confirmedRelicPurchases.add(pKey);
      continue;
    }

    if (actionId === 5029 || actionId === 5215) {
      handleShopAction(frame.index, action, actionId, round, ctx);
      continue;
    }

    if (actionId === 5323) {
      handleVendorAction(frame.index, action, round, ctx);
      continue;
    }

    if (actionId === 5211) {
      try {
        const offer = protocol.decode('party.protocol.SelectRelicC2S', pBytes(action, 'Data'));
        const level = pInt(offer, 'Lv');
        const supLv = pInt(offer, 'SupLv');
        const pendingCost = pendingRelicPurchaseCosts.get(pKey);
        const purchaseCost =
          pendingCost !== undefined && confirmedRelicPurchases.delete(pKey) ? pendingCost : 0;
        pendingRelicPurchaseCosts.delete(pKey);

        const existing = pendingRelicOffers.get(pKey);
        const source =
          existing && existing.level === level
            ? existing.source
            : localizeRelicSource(config.language, level, supLv, purchaseCost);
        const sourceIcon = relicSourceIcon(assets, source);
        const refreshCount = existing && existing.level === level ? existing.refreshCount + 1 : 0;

        pendingRelicOffers.set(pKey, {
          level,
          source,
          sourceIconPath: sourceIcon,
          refreshCount,
          purchaseCost,
        });

        const ids = pItems<number | bigint>(pGet(offer, 'Relics')).map((x) => Number(x));
        const optionsText = ids
          .map((id) => `${config.relic(id)}（${config.relicQuality(id)}）`)
          .join('、');
        const isRefresh = refreshCount > 0;

        relics.push({
          frameIndex: frame.index,
          round,
          playerId: toJsonId(playerId),
          playerName: playerNameOf(playerNames, playerId),
          heroName: playerHeroes.get(pKey) ?? '未知角色',
          kind: isRefresh ? '刷新候选' : '首次候选',
          level,
          levelText: formatLevelText(level),
          relicId: 0,
          relicName: '',
          quality: '',
          optionsText,
          options: ids.map((id) => buildRelicDisplay(id, config, assets)),
          image: '',
          source,
          sourceIcon,
          refreshNumber: refreshCount,
          isRefresh,
          refreshText: formatRefreshText(isRefresh, refreshCount),
        });

        events.push({
          frameIndex: frame.index,
          round,
          roundText: round > 0 ? `第 ${round} 回合` : '对局',
          playerId: toJsonId(playerId),
          playerName: playerNameOf(playerNames, playerId),
          type: '筹码',
          title: isRefresh ? `第 ${refreshCount} 次刷新筹码` : `${source} · 出现三个候选筹码`,
          description:
            `${playerNameOf(playerNames, playerId)}${isRefresh ? '刷新后看到了' : '可以从中选择'}：${optionsText}` +
            (purchaseCost > 0 ? `（价格 ${purchaseCost} 星币）` : ''),
          icon: sourceIcon.length > 0 ? sourceIcon : eventIcon(assets, 'relic'),
          eventSelection: null,
        });
        continue;
      } catch {
        // ignore
      }
      continue;
    }

    events.push({
      frameIndex: frame.index,
      round,
      roundText: round > 0 ? `第 ${round} 回合` : '对局',
      playerId: toJsonId(playerId),
      playerName: playerNameOf(playerNames, playerId),
      type: '行动',
      title: meta.name,
      description: playerId === 0n ? meta.name : `${playerNameOf(playerNames, playerId)}进行了${meta.name}`,
      icon: eventIcon(assets, meta.key),
      eventSelection: null,
    });
  }
}

function handleShopAction(
  frameIndex: number,
  action: ProtoObj,
  actionId: number,
  round: number,
  ctx: ParseActionsContext,
): void {
  const playerId = pBig(action, 'PlayerId');
  const pKey = idKey(playerId);
  const typeName = actionId === 5029 ? 'party.protocol.ShopBuyC2S' : 'party.protocol.PVEShopBuyC2S';
  let message: ProtoObj;
  try {
    message = ctx.protocol.decode(typeName, pBytes(action, 'Data'));
  } catch {
    return;
  }

  const cards = pItems<number | bigint>(pGet(message, 'Cards')).map((x) => Number(x));
  const alreadys = pItems<boolean>(pGet(message, 'Alreadys')).map((x) => Boolean(x));
  const gold = pInt(message, 'Gold');
  const discount = pInt(message, 'DisCountGold');
  const freeCard = pInt(message, 'FreeCard');
  const freeCardNum = pInt(message, 'FreeCardNum');
  const shopType = actionId === 5029 ? 'PVP商店' : 'PVE商店';

  const existing = ctx.pendingShopVisits.get(pKey);
  if (existing) {
    if (sameNumberArray(existing.cards, cards)) {
      if (alreadys.length > 0) existing.alreadys = alreadys;
      return;
    }
    ctx.shops.push(buildShopRecord(existing, ctx.playerNames, ctx.playerHeroes, ctx.config));
  }

  const visit: PendingShopVisit = {
    frameIndex,
    round,
    playerId,
    shopType,
    cards,
    price: gold,
    discount,
    freeCard,
    freeCardNum,
    alreadys,
    buyIndices: [],
    isClosed: false,
  };
  ctx.pendingShopVisits.set(pKey, visit);

  ctx.events.push({
    frameIndex,
    round,
    roundText: round > 0 ? `第 ${round} 回合` : '对局',
    playerId: toJsonId(playerId),
    playerName: playerNameOf(ctx.playerNames, playerId),
    type: '商店',
    title: `进入${shopType}`,
    description:
      `${playerNameOf(ctx.playerNames, playerId)}走进商店，货架上有：${cards.map((id) => ctx.config.card(id)).join('、')}` +
      (gold > 0
        ? `（每张 ${gold} 星币${discount > 0 ? `，折后 ${Math.max(0, gold - discount)}` : ''}）`
        : ''),
    icon: eventIcon(ctx.assets, 'shop'),
    eventSelection: null,
  });
}

function handleVendorAction(
  frameIndex: number,
  action: ProtoObj,
  round: number,
  ctx: ParseActionsContext,
): void {
  const playerId = pBig(action, 'PlayerId');
  let message: ProtoObj;
  try {
    message = ctx.protocol.decode('party.protocol.VendorBuyCardC2S', pBytes(action, 'Data'));
  } catch {
    return;
  }

  const cardId = pInt(message, 'CardId');
  const gold = pInt(message, 'Gold');
  const isBuy = pBool(message, 'IsBuy');
  const visit: PendingShopVisit = {
    frameIndex,
    round,
    playerId,
    shopType: '商人买卡',
    cards: cardId > 0 ? [cardId] : [],
    price: gold,
    discount: 0,
    freeCard: 0,
    freeCardNum: 0,
    alreadys: [],
    buyIndices: isBuy && cardId > 0 ? [0] : [],
    isClosed: true,
  };
  ctx.shops.push(buildShopRecord(visit, ctx.playerNames, ctx.playerHeroes, ctx.config));
  ctx.events.push({
    frameIndex,
    round,
    roundText: round > 0 ? `第 ${round} 回合` : '对局',
    playerId: toJsonId(playerId),
    playerName: playerNameOf(ctx.playerNames, playerId),
    type: '商店',
    title: isBuy ? '商人买卡' : '商人未买卡',
    description: `${playerNameOf(ctx.playerNames, playerId)}在商人处${isBuy ? `买下了「${ctx.config.card(cardId)}」` : '没有买卡'}`,
    icon: eventIcon(ctx.assets, 'shop'),
    eventSelection: null,
  });
}
