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
  pObj,
  pText,
  toJsonId,
  type GameProtocolContext,
  type ProtoMapEntry,
  type ProtoObj,
} from '../protoContext';
import type {
  ProtocolFrameRaw,
  ReplayTimelinePayload,
  TimelineFrameEventPayload,
  TimelineRoundPayload,
  TimelineSnapshotPayload,
  TimelineSpanPayload,
} from '../types';
import {
  ACTION_NAMES,
  eventIcon,
  localizeRelicSource,
  localizeResult,
  localizeWinner,
} from './localization';
import {
  evaluateHeroAttack,
  readCondDeaths,
  readCondKills,
  readHeroPanelDefense,
  SHARED_HP_BUFF_LION,
  SHARED_HP_BUFF_PLATFORM,
  SKILL_HANNAH_TRANSFER,
  type InternalPlayerSummary,
} from './summary';

interface MonsterMeta {
  heroId: number;
  name: string;
  imagePath: string;
}

interface ActiveSubSpan {
  span: TimelineSpanPayload;
  pendingCloseAftermath: boolean;
  damageAccum: number | null;
  effectiveDamageAccum: number;
  damageTakenAccum: number;
  killsAccum: number;
  deathsAccum: number;
  transferAccum: number;
  goldSpentAccum: number;
  highlight: string | null;
}

function nonZeroBig(first: bigint, fallback: bigint): bigint {
  return first !== 0n ? first : fallback;
}

function normalizeCause(raw: string): string {
  switch (raw) {
    case 'Battle':
    case 'battle':
      return 'battle';
    case 'Skill':
    case 'skill':
      return 'skill';
    case 'Card':
    case 'card':
      return 'card';
    case 'ShopBuy':
    case 'shop_buy':
      return 'shop_buy';
    case 'ShopOpen':
    case 'shop_open':
      return 'shop_open';
    case 'HeroBuff':
    case 'heroBuff':
      return 'heroBuff';
    case 'LandBuff':
    case 'landBuff':
      return 'landBuff';
    case 'Land':
    case 'land':
      return 'land';
    case 'Event':
    case 'event':
      return 'event';
    case 'Destiny':
    case 'destiny':
      return 'destiny';
    case 'Divination':
    case 'divination':
      return 'divination';
    case 'MapEvent':
    case 'map_event':
      return 'map_event';
    case 'BombDie':
    case 'bomb_die':
      return 'bomb_die';
    case 'RoundAward':
    case 'round_award':
      return 'round_award';
    case 'RoundEnd':
    case 'round_end':
      return 'round_end';
    case 'SelectRelic':
    case 'select_relic':
      return 'select_relic';
    case 'Mission':
    case 'mission':
      return 'mission';
    case 'BountyKill':
    case 'bounty_kill':
      return 'bounty_kill';
    case 'BountyDefend':
    case 'bounty_defend':
      return 'bounty_defend';
    case 'Building':
    case 'building':
      return 'building';
    default:
      return raw;
  }
}

function classifyDamageTerm(causeSource: string, damageType: number): string {
  switch (causeSource) {
    case 'battle':
      return '战斗';
    case 'skill':
      return '技能';
    case 'card':
      return '卡牌';
    case 'land':
    case 'event':
    case 'map_event':
    case 'destiny':
    case 'divination':
      return '地块/事件';
    case 'heroBuff':
    case 'landBuff':
    case 'bomb_die':
    case 'building':
      return '状态/机制';
    default:
      switch (damageType) {
        case 7:
          return '战斗';
        case 1:
          return '技能';
        case 2:
          return '卡牌';
        case 3:
        case 4:
        case 5:
        case 6:
        case 11:
          return '地块/事件';
        default:
          return '其他';
      }
  }
}

export class ReplayTimelineBuilder {
  private readonly config: ConfigCatalog;
  private readonly assets: AssetLocator;
  private readonly protocol: GameProtocolContext;
  private readonly playerIds: Set<string>;
  private readonly playerNames: Map<string, string>;
  private readonly monsters = new Map<string, MonsterMeta>();
  private readonly landTypes: Map<number, number>;
  private readonly cardInstances = new Map<string, number>();
  private readonly cardInstancesAnyOwner = new Map<number, number>();
  private readonly battleCardFallback = new Map<string, number>();
  private readonly buffByUniqueId = new Map<string, number>();
  private readonly playerDeathsSoFar = new Map<string, number>();
  private readonly roundMap = new Map<number, TimelineRoundPayload>();
  private readonly pendingRelicMeta = new Map<string, { level: number; source: string }>();
  private readonly activeRelicSpans = new Map<string, TimelineSpanPayload>();
  private readonly resultText: string;
  private readonly winnerText: string;

  private nextEventId = 0;
  private nextSpanSeq = 0;
  private currentRound = 0;
  private currentTurnPlayerId = 0n;
  private lastBattleAttackerId = 0n;
  private lastBattleDefenderId = 0n;
  private activeTurnSpan: TimelineSpanPayload | null = null;
  private activeSubSpan: ActiveSubSpan | null = null;
  private readonly activeBattles = new Set<string>();
  private readonly battleInitiators = new Map<string, bigint>();

  readonly timeline: ReplayTimelinePayload;

  constructor(
    protocol: GameProtocolContext,
    config: ConfigCatalog,
    assets: AssetLocator,
    frameCount: number,
    startUnix: bigint,
    finishUnix: bigint,
    players: InternalPlayerSummary[],
    landTypes: Map<number, number>,
    resultText = '',
    winnerText = '',
  ) {
    this.protocol = protocol;
    this.config = config;
    this.assets = assets;
    this.playerIds = new Set(players.map((p) => idKey(p.id)));
    this.playerNames = new Map(players.map((p) => [idKey(p.id), p.payload.nickname]));
    this.landTypes = new Map(landTypes);
    this.resultText = resultText;
    this.winnerText = winnerText;
    this.timeline = {
      frameCount,
      matchStartUnix: Number(startUnix),
      matchFinishUnix: Number(finishUnix),
      rounds: [],
      spans: [],
      events: [],
      snapshots: [],
    };
  }

  seedBattleCardFallback(frames: ProtocolFrameRaw[]): void {
    for (const frame of frames) {
      if (frame.cmdId !== 1007) continue;
      const msg = this.protocol.tryDecode(1007, frame.payload);
      const battle = pObj(msg, 'Battle');
      if (!battle) continue;
      this.registerBattleRoleCards(pObj(battle, 'Attacker'));
      this.registerBattleRoleCards(pObj(battle, 'Defender'));
    }
  }

  private registerBattleRoleCards(role: ProtoObj | null): void {
    if (!role) return;
    const ownerId = pBig(role, 'PlayerId');
    if (ownerId === 0n) return;
    const useCards = pItems<number | bigint>(pGet(role, 'UseCards')).map((x) => Number(x));
    if (useCards.length === 0) return;
    const bonuses = pItems<ProtoObj>(pGet(role, 'CardCombatBonus'));
    const count = Math.min(useCards.length, bonuses.length);
    for (let i = 0; i < count; i++) {
      const uid = useCards[i]!;
      const cid = pInt(bonuses[i]!, 'CardId');
      if (uid > 0 && cid > 0) {
        this.battleCardFallback.set(`${idKey(ownerId)}:${uid}`, cid);
      }
    }
  }

  private registerCardItems(entityId: bigint, cardsCollection: unknown): void {
    for (const card of pItems<ProtoObj>(cardsCollection)) {
      const uid = pInt(card, 'UniqueId');
      const cid = pInt(card, 'CardId');
      if (uid > 0 && cid > 0) {
        if (entityId !== 0n) this.cardInstances.set(`${idKey(entityId)}:${uid}`, cid);
        this.cardInstancesAnyOwner.set(uid, cid);
      }
    }
  }

  private registerHeroBuffs(hero: ProtoObj | null): void {
    if (!hero) return;
    for (const entry of pItems<ProtoMapEntry | ProtoObj>(pGet(hero, 'Buffs'))) {
      const buffInfo = pObj(entry, 'Value') ?? ('desc' in entry ? entry : null);
      let uid = pBig(buffInfo, 'UniqueId');
      if (uid <= 0n) uid = pBig(entry, 'Key');
      const buffId = pInt(buffInfo, 'BuffId');
      if (uid > 0n && buffId > 0) this.buffByUniqueId.set(idKey(uid), buffId);
    }
  }

  private registerBuffChange(buffChange: ProtoObj | null): void {
    if (!buffChange) return;
    const single = pObj(buffChange, 'Buff');
    if (single) {
      const uid = pBig(single, 'UniqueId');
      const buffId = pInt(single, 'BuffId');
      if (uid > 0n && buffId > 0) this.buffByUniqueId.set(idKey(uid), buffId);
    }
    for (const item of pItems<ProtoObj>(pGet(buffChange, 'Buffs'))) {
      const uid = pBig(item, 'UniqueId');
      const buffId = pInt(item, 'BuffId');
      if (uid > 0n && buffId > 0) this.buffByUniqueId.set(idKey(uid), buffId);
    }
  }

  private resolveCardConfigId(entityId: bigint, rawId: number): number {
    if (rawId <= 0) return 0;
    if (entityId !== 0n) {
      const key = `${idKey(entityId)}:${rawId}`;
      const hit1 = this.cardInstances.get(key);
      if (hit1 !== undefined) return hit1;
      const hit2 = this.battleCardFallback.get(key);
      if (hit2 !== undefined) return hit2;
    }
    const hit3 = this.cardInstancesAnyOwner.get(rawId);
    if (hit3 !== undefined) return hit3;
    return rawId >= 10000 ? rawId : 0;
  }

  private isSharedHpMirror(causeSource: string, causeId: bigint): boolean {
    if (causeSource !== 'heroBuff' || causeId <= 0n) return false;
    const buffId = this.buffByUniqueId.get(idKey(causeId));
    return buffId === SHARED_HP_BUFF_LION || buffId === SHARED_HP_BUFF_PLATFORM;
  }

  seedInitialRoom(runningFrame: ProtocolFrameRaw, initialRoom: ProtoObj, initialRound: number): void {
    this.registerRoomEntities(initialRoom);
    this.currentRound = Math.max(0, initialRound);
    this.ensureRound(this.currentRound, runningFrame.index);
    this.captureSnapshot(runningFrame.index, this.currentRound, 0n, initialRoom);

    this.addEvent({
      frame: runningFrame,
      round: this.currentRound,
      lane: 'system',
      playerId: 0n,
      category: 'system',
      isRoutine: false,
      title: '对局初始化',
      detail: `进入地图「${this.config.map(pInt(initialRoom, 'MapId'))}」，初始第 ${Math.max(1, initialRound)} 回合开始前准备就绪`,
      iconKey: 'turn',
    });
  }

  onFrame(
    frame: ProtocolFrameRaw,
    currentRound: number,
    currentPlayerId: bigint,
    preDecoded: ProtoObj | null = null,
    isLastSnapshot = false,
  ): void {
    const effectiveRound = Math.max(this.currentRound, currentRound);
    if (effectiveRound !== this.currentRound) {
      this.closeRound(this.currentRound, frame.index - 1);
      this.currentRound = effectiveRound;
    }
    this.ensureRound(effectiveRound, frame.index);

    switch (frame.cmdId) {
      case 1015:
        this.handleRoundStart(frame);
        break;
      case 1026:
        this.handleActionStartNotify(frame);
        break;
      case 1113:
        this.handleSnapshot(frame, preDecoded, isLastSnapshot);
        break;
      case 5308:
        this.handleTimeWasting(frame);
        break;
      case 1002:
        this.handlePredictAction(frame, preDecoded);
        break;
      case 5056:
        this.handleUseEffectCard(frame);
        break;
      case 5074:
        this.handleUseQuickCard(frame);
        break;
      case 5048:
        this.handleAskBattle(frame);
        break;
      case 1007:
        this.handleBattle(frame, preDecoded);
        break;
      case 5036:
        this.handleBattleUseCard(frame);
        break;
      case 5038:
      case 5040:
        this.handleBattleDiceOrChoice(frame, preDecoded);
        break;
      case 5022:
        this.handleThrowDice(frame, preDecoded);
        break;
      case 5028:
        this.handleMove(frame);
        break;
      case 5030:
      case 5216:
        this.handleShopBuy(frame, preDecoded);
        break;
      case 5324:
        this.handleVendorBuy(frame, preDecoded);
        break;
      case 5400:
      case 5402:
      case 5404:
        this.handlePlantOrCardSelect(frame);
        break;
      case 5212:
        this.handleSelectRelic(frame, preDecoded);
        break;
      case 5250:
        this.handleBuyRelic(frame, preDecoded);
        break;
      case 5318:
        this.handleSelectEvent(frame, preDecoded);
        break;
      case 1040:
        this.handleUpdateHeroAttr(frame, preDecoded, effectiveRound);
        break;
      case 1096:
        this.handleSkillMoveEffect(frame, preDecoded, effectiveRound);
        break;
      case 1115:
        this.handleDie(frame, preDecoded, effectiveRound);
        break;
      case 1018:
        this.handleMonsterRefresh(frame, preDecoded, effectiveRound);
        break;
      case 1071:
        this.handleProgressChange(frame, effectiveRound);
        break;
      case 1072:
      case 1122:
        this.handleMission(frame, effectiveRound);
        break;
      case 1055:
        this.handleMapEvent(frame, effectiveRound);
        break;
      case 1098:
        this.handleSayPhrase(frame, effectiveRound);
        break;
      case 1109:
        this.handleRoomHeroCardChange(frame, effectiveRound);
        break;
      case 1019:
      case 1013:
      case 1118:
      case 1119:
      case 5050:
      case 5052:
      case 5054:
      case 5060:
      case 5068:
      case 5076:
      case 5078:
      case 5084:
      case 5214:
      case 1049:
      case 5012:
      case 1077:
      case 1078:
      case 1112:
      case 1043:
      case 1020:
      case 1022:
        this.handleMiscGameplayFrame(frame, effectiveRound, currentPlayerId, preDecoded);
        break;
      case 1016:
        this.handleFinish(frame, preDecoded, effectiveRound);
        break;
    }
  }

  finalizeTimeline(totalFrames: number): void {
    const lastIdx = Math.max(0, totalFrames - 1);
    this.closeSubSpan(lastIdx);
    if (this.activeTurnSpan) {
      this.activeTurnSpan.endFrame = Math.max(this.activeTurnSpan.startFrame, lastIdx);
      this.activeTurnSpan = null;
    }
    for (const seg of this.roundMap.values()) {
      if (seg.endFrame < seg.startFrame) seg.endFrame = lastIdx;
    }
    const orderedRounds = [...this.roundMap.values()].sort((a, b) => a.round - b.round);
    for (let i = 0; i < orderedRounds.length; i++) {
      const cur = orderedRounds[i]!;
      cur.endFrame =
        i + 1 < orderedRounds.length
          ? Math.max(cur.startFrame, orderedRounds[i + 1]!.startFrame - 1)
          : Math.max(cur.startFrame, lastIdx);
    }
    this.timeline.rounds = orderedRounds;
  }

  private handleRoundStart(frame: ProtocolFrameRaw): void {
    const msg = this.protocol.tryDecode(1015, frame.payload);
    if (!msg) return;
    const round = pInt(msg, 'Round');
    const playerId = pBig(msg, 'PlayerId');
    const gold = pInt(msg, 'Gold');
    const cardNum = pInt(msg, 'CardNum');
    const useMax = pInt(msg, 'UseCardMaxNum');

    if (round > 0 && round !== this.currentRound) {
      this.closeSubSpan(Math.max(0, frame.index - 1));
      this.closeTurnSpan(Math.max(0, frame.index - 1));
      this.closeRound(this.currentRound, frame.index - 1);
      this.currentRound = round;
      this.ensureRound(round, frame.index);
    }

    const isPlayer = this.playerIds.has(idKey(playerId));
    this.addEvent({
      frame,
      round: this.currentRound,
      lane: isPlayer ? 'player' : 'system',
      playerId: isPlayer ? playerId : 0n,
      category: 'turn',
      isRoutine: false,
      title: `R${Math.max(1, this.currentRound)} 回合开始补给`,
      detail: `${this.entityName(playerId)} 进入第 ${round} 回合准备：回合工资 +${gold} 星币，摸牌 ${cardNum} 张，本回合可用卡上限 ${useMax} 张`,
      iconKey: 'starCoin',
      goldDelta: gold,
    });
  }

  private handleActionStartNotify(frame: ProtocolFrameRaw): void {
    const msg = this.protocol.tryDecode(1026, frame.payload);
    if (!msg) return;
    this.closeSubSpan(Math.max(0, frame.index - 1));
    const playerId = pBig(msg, 'PlayerId');
    const isDie = pBool(msg, 'IsDie');
    const isHospital = pBool(msg, 'IsHospital');
    const isStop = pBool(msg, 'IsStopRound');
    const status = isDie
      ? '倒地休整中'
      : isHospital
        ? '住院治疗中'
        : isStop
          ? '跳过行动'
          : '开始行动';
    this.addEvent({
      frame,
      round: this.currentRound,
      lane: this.laneOf(playerId),
      playerId,
      category: 'turn',
      isRoutine: !isDie && !isHospital && !isStop,
      title: status,
      detail: `${this.entityName(playerId)} ${status}`,
      iconKey: isHospital ? 'healing' : 'turn',
    });
  }

  private handleSnapshot(
    frame: ProtocolFrameRaw,
    decoded: ProtoObj | null,
    isLastSnapshot: boolean,
  ): void {
    const msg = decoded ?? this.protocol.tryDecode(1113, frame.payload);
    if (!msg) return;
    const actorId = pBig(msg, 'PlayerId');
    const room = pObj(msg, 'Room');
    const roomRound = pInt(room, 'Round');
    this.registerRoomEntities(room);
    this.captureSnapshot(frame.index, roomRound, actorId, room);

    if (isLastSnapshot) {
      this.closeSubSpan(frame.index);
      this.closeTurnSpan(frame.index);
      return;
    }

    this.closeSubSpan(Math.max(0, frame.index - 1));
    this.closeTurnSpan(Math.max(0, frame.index - 1));
    this.currentTurnPlayerId = actorId;
    if (roomRound > 0) {
      this.currentRound = roomRound;
      const r = this.ensureRound(roomRound, frame.index);
      r.turnCount++;
    }

    this.activeTurnSpan = {
      id: `span-${this.nextSpanSeq++}`,
      level: 0,
      lane: this.laneOf(actorId),
      playerId: toJsonId(actorId),
      round: this.currentRound,
      startFrame: frame.index,
      endFrame: frame.index,
      category: 'turn',
      title: `${this.entityName(actorId)} 行动回合`,
      subtitle: '',
      timerSeconds: null,
      targetId: 0,
      targetHeroId: 0,
      targetAvatar: '',
      icon: '',
      iconKey: 'turn',
    };
    this.timeline.spans.push(this.activeTurnSpan);

    const lastSnap = this.timeline.snapshots[this.timeline.snapshots.length - 1];
    const actorState = lastSnap?.players.find((p) => String(p.playerId) === idKey(actorId)) ?? null;
    const statSummary = actorState
      ? `HP ${actorState.hp}/${actorState.maxHp} · 攻击 ${actorState.attack}${
          actorState.relicAttackBonus > 0 ? `（含筹码 +${actorState.relicAttackBonus}）` : ''
        } · 星币 ${actorState.gold}${actorState.landName.length > 0 ? ` · 位于「${actorState.landName}」` : ''}`
      : `${this.entityName(actorId)} 行动开始`;

    this.addEvent({
      frame,
      round: this.currentRound,
      lane: this.laneOf(actorId),
      playerId: actorId,
      category: 'turn',
      isRoutine: false,
      title: '行动回合开始',
      detail: `${this.entityName(actorId)} 开启第 ${this.currentRound} 回合行动（${statSummary}）`,
      iconKey: 'turn',
      spanId: this.activeTurnSpan.id,
      landType: actorState?.landType ?? 0,
    });
  }

  private handleTimeWasting(frame: ProtocolFrameRaw): void {
    const msg = this.protocol.tryDecode(5308, frame.payload);
    if (!msg) return;
    const seconds = pInt(msg, 'Time');
    const playerId = pBig(msg, 'PlayerId');
    const pStr = idKey(playerId);
    if (seconds > 0) {
      if (this.activeTurnSpan && (String(this.activeTurnSpan.playerId) === pStr || playerId === 0n)) {
        this.activeTurnSpan.timerSeconds = Math.max(this.activeTurnSpan.timerSeconds ?? 0, seconds);
      }
      if (this.activeSubSpan && (String(this.activeSubSpan.span.playerId) === pStr || playerId === 0n)) {
        this.activeSubSpan.span.timerSeconds = Math.max(
          this.activeSubSpan.span.timerSeconds ?? 0,
          seconds,
        );
      }
    }
    this.addEvent({
      frame,
      round: this.currentRound,
      lane: this.laneOf(playerId),
      playerId,
      category: 'system',
      isRoutine: true,
      title: seconds > 0 ? `操作读秒 ${seconds}s` : '结束操作读秒',
      detail:
        seconds > 0
          ? `${this.entityName(playerId)} 进入操作计时（限时 ${seconds} 秒）`
          : `${this.entityName(playerId)} 操作确认，关闭计时器`,
      iconKey: 'turn',
    });
  }

  private handlePredictAction(frame: ProtocolFrameRaw, decoded: ProtoObj | null): void {
    const msg = decoded ?? this.protocol.tryDecode(1002, frame.payload);
    if (!msg) return;

    const actions = pItems<ProtoObj>(pGet(msg, 'Actions'));
    if (actions.length === 0) return;

    if (this.activeSubSpan?.pendingCloseAftermath) {
      this.closeSubSpan(Math.max(0, frame.index - 1));
    }

    for (const action of actions) {
      const actionId = pInt(action, 'Id');
      const playerId = pBig(action, 'PlayerId');
      const pKey = idKey(playerId);

      if (actionId === 5211) {
        try {
          const offer = this.protocol.decode('party.protocol.SelectRelicC2S', pBytes(action, 'Data'));
          const level = pInt(offer, 'Lv');
          const supLv = pInt(offer, 'SupLv');
          const source = localizeRelicSource(this.config.language, level, supLv, 0);
          this.pendingRelicMeta.set(pKey, { level, source });
          const ids = pItems<number | bigint>(pGet(offer, 'Relics')).map((x) => Number(x));
          const span: TimelineSpanPayload = {
            id: `span-${this.nextSpanSeq++}`,
            level: 1,
            lane: this.laneOf(playerId),
            playerId: toJsonId(playerId),
            round: this.currentRound,
            startFrame: frame.index,
            endFrame: frame.index,
            category: 'relic',
            title: `筹码三选一 · ${source}`,
            subtitle: '',
            timerSeconds: null,
            targetId: 0,
            targetHeroId: 0,
            targetAvatar: '',
            icon: '',
            iconKey: 'relicLand',
          };
          this.timeline.spans.push(span);
          this.activeRelicSpans.set(pKey, span);
          const names = ids.map((id) => this.config.relic(id)).join(' / ');
          this.addEvent({
            frame,
            round: this.currentRound,
            lane: this.laneOf(playerId),
            playerId,
            category: 'relic',
            isRoutine: false,
            title: `${source} 筹码三选一`,
            detail: `${this.entityName(playerId)} 触发 ${source} 筹码候选：${names}`,
            iconKey: 'relicLand',
            spanId: span.id,
            relicId: ids[0] ?? 0,
          });
        } catch {
          // ignore
        }
      } else if (actionId === 5029 || actionId === 5215) {
        const label = actionId === 5029 ? 'PVP 商店' : 'PVE 商店';
        if (
          !this.activeSubSpan ||
          this.activeSubSpan.span.category !== 'shop' ||
          String(this.activeSubSpan.span.playerId) !== pKey
        ) {
          this.openSubSpan(frame.index, playerId, 'shop', `进入 ${label}`, eventIcon(this.assets, 'shop'), 'starCoin');
        }
      } else if (actionId === 5323) {
        if (!this.activeSubSpan || this.activeSubSpan.span.category !== 'shop') {
          this.openSubSpan(frame.index, playerId, 'shop', '流浪商人交易', eventIcon(this.assets, 'shop'), 'starCoin');
        }
      } else if (actionId === 5399) {
        if (!this.activeSubSpan || this.activeSubSpan.span.category !== 'shop') {
          this.openSubSpan(frame.index, playerId, 'shop', '植物建筑商店', eventIcon(this.assets, 'shop'), 'starCoin');
        }
      } else if (
        [5041, 5049, 5053, 5063, 5067, 5069, 5071, 5073, 5075, 5081, 5093, 5233, 5259, 5309, 5313, 5317, 5377].includes(
          actionId,
        )
      ) {
        const meta = ACTION_NAMES[actionId] ?? { name: `行动 ${actionId}`, key: 'event' };
        const category =
          meta.key === 'card'
            ? 'card'
            : meta.key === 'heal'
              ? 'heal'
              : meta.key === 'skill'
                ? 'skill'
                : 'event';
        this.addEvent({
          frame,
          round: this.currentRound,
          lane: this.laneOf(playerId),
          playerId,
          category,
          isRoutine: false,
          title: `待操作 · ${meta.name}`,
          detail: `${this.entityName(playerId)} 进入「${meta.name}」决策阶段`,
          iconKey: meta.key,
        });
      } else {
        const meta = ACTION_NAMES[actionId] ?? { name: `行动 ${actionId}`, key: 'event' };
        this.addEvent({
          frame,
          round: this.currentRound,
          lane: this.laneOf(playerId),
          playerId,
          category: 'system',
          isRoutine: true,
          title: `等待${meta.name}`,
          detail: `服务器下发指令：${this.entityName(playerId)} · ${meta.name} (Action ${actionId})`,
          iconKey: meta.key,
        });
      }
    }
  }

  private handleUseEffectCard(frame: ProtocolFrameRaw): void {
    const msg = this.protocol.tryDecode(5056, frame.payload);
    if (!msg) return;
    const playerId = pBig(msg, 'PlayerId');
    const cardId = pInt(msg, 'CardId');
    const useSkill = pBool(msg, 'UseSkill');
    const skillId = pInt(msg, 'SkillId');
    const reverse = pBool(msg, 'EnterReverse');

    if (useSkill || skillId > 0) {
      const skillName = skillId > 0 ? this.config.skill(skillId) : '角色主动技能';
      const skillDesc = skillId > 0 ? this.config.skillDetail(skillId).description : '';
      const reverseTag = reverse ? '（进入反转形态）' : '';
      const span = this.openSubSpan(frame.index, playerId, 'skill', `发动技能 · ${skillName}`, '', 'attack');
      this.activeSubSpan!.pendingCloseAftermath = true;
      this.addEvent({
        frame,
        round: this.currentRound,
        lane: this.laneOf(playerId),
        playerId,
        category: 'skill',
        isRoutine: false,
        title: `发动技能《${skillName}》${reverseTag}`,
        detail:
          `${this.entityName(playerId)} 发动主动技能《${skillName}》${reverseTag}` +
          (skillDesc.length > 0 ? ` — ${skillDesc}` : ''),
        iconKey: 'attack',
        spanId: span.id,
        skillId,
      });
    } else if (cardId > 0) {
      const cardName = this.config.card(cardId);
      const cardImg = this.cardImage(cardId);
      const span = this.openSubSpan(frame.index, playerId, 'card', `使用效果卡 · ${cardName}`, cardImg, 'card');
      this.activeSubSpan!.pendingCloseAftermath = true;
      this.addEvent({
        frame,
        round: this.currentRound,
        lane: this.laneOf(playerId),
        playerId,
        category: 'card',
        isRoutine: false,
        title: `打出效果卡《${cardName}》`,
        detail: `${this.entityName(playerId)} 在行动阶段使用了效果卡《${cardName}》`,
        iconPath: cardImg,
        iconKey: 'card',
        spanId: span.id,
        cardId,
      });
    }
  }

  private handleUseQuickCard(frame: ProtocolFrameRaw): void {
    const msg = this.protocol.tryDecode(5074, frame.payload);
    if (!msg) return;
    const playerId = pBig(msg, 'PlayerId');
    const cardId = pInt(msg, 'CardId');
    if (cardId <= 0) return;
    const cardName = this.config.card(cardId);
    const cardImg = this.cardImage(cardId);
    this.addEvent({
      frame,
      round: this.currentRound,
      lane: this.laneOf(playerId),
      playerId,
      category: 'card',
      isRoutine: false,
      title: `使用快捷卡《${cardName}》`,
      detail: `${this.entityName(playerId)} 使用了快捷卡《${cardName}》`,
      iconPath: cardImg,
      iconKey: 'card',
      spanId: this.activeSubSpan?.span.id ?? null,
      cardId,
    });
  }

  private handleAskBattle(frame: ProtocolFrameRaw): void {
    const msg = this.protocol.tryDecode(5048, frame.payload);
    if (!msg) return;
    const deciderId = pBig(msg, 'PlayerId');
    const askId = pBig(msg, 'AskPlayerId');
    const isBattle = pBool(msg, 'IsBattle');
    const initiator = this.currentTurnPlayerId !== 0n ? this.currentTurnPlayerId : deciderId;
    const targetId = askId !== 0n ? askId : deciderId !== initiator ? deciderId : 0n;
    let span = this.activeSubSpan?.span ?? null;
    if (isBattle && (!span || span.category !== 'battle')) {
      span = this.openSubSpan(
        frame.index,
        initiator,
        'battle',
        `发起交战 · vs ${this.entityName(targetId)}`,
        '',
        'attack',
      );
      this.attachTarget(span, targetId);
    }
    this.addEvent({
      frame,
      round: this.currentRound,
      lane: this.laneOf(initiator),
      playerId: initiator,
      category: 'battle',
      isRoutine: false,
      targetId,
      title: isBattle ? `确认交战 vs ${this.entityName(targetId)}` : `回避交战 (${this.entityName(targetId)})`,
      detail: isBattle
        ? `${this.entityName(initiator)} 向 ${this.entityName(targetId)} 发起战斗交锋`
        : `${this.entityName(deciderId)} 选择不与 ${this.entityName(targetId)} 交战`,
      iconKey: 'attack',
      spanId: span?.id ?? null,
    });
  }

  private handleBattle(frame: ProtocolFrameRaw, decoded: ProtoObj | null): void {
    const msg = decoded ?? this.protocol.tryDecode(1007, frame.payload);
    if (!msg) return;
    const battle = pObj(msg, 'Battle');
    if (!battle) return;

    const battleId = pBig(battle, 'BattleId');
    const isEnd = pBool(battle, 'IsEnd');
    const isPursuit = pBool(battle, 'IsPursuit');
    const isFightBack = pBool(battle, 'FightBack');
    const atk = pObj(battle, 'Attacker');
    const def = pObj(battle, 'Defender');
    this.registerBattleRoleCards(atk);
    this.registerBattleRoleCards(def);

    const atkId = pBig(atk, 'PlayerId');
    const defId = pBig(def, 'PlayerId');
    const atkInit = pInt(atk, 'InitAtk');
    const atkAtk = pInt(atk, 'Atk');
    const atkBonus = pInt(atk, 'AttackBonus');
    const atkPoint = pInt(atk, 'Point');
    let atkCardBonus = 0;
    for (const x of pItems<ProtoObj>(pGet(atk, 'CardCombatBonus'))) {
      atkCardBonus += pInt(x, 'CardBonus');
    }

    const defInit = pInt(def, 'InitDef');
    const defDef = pInt(def, 'Def');
    const defPoint = pInt(def, 'Point');
    let defCardBonus = 0;
    for (const x of pItems<ProtoObj>(pGet(def, 'CardCombatBonus'))) {
      defCardBonus += pInt(x, 'CardBonus');
    }
    const defDodge = pBool(def, 'Dodge');

    const defHeroId = pInt(def, 'HeroId');
    if (!this.monsters.has(idKey(defId)) && defHeroId > 0 && !this.playerIds.has(idKey(defId))) {
      this.registerMonster(defId, defHeroId);
    }
    const atkHeroId = pInt(atk, 'HeroId');
    if (!this.monsters.has(idKey(atkId)) && atkHeroId > 0 && !this.playerIds.has(idKey(atkId))) {
      this.registerMonster(atkId, atkHeroId);
    }

    const bKey = idKey(battleId);
    this.battleInitiators.set(bKey, atkId);
    this.lastBattleAttackerId = atkId;
    this.lastBattleDefenderId = defId;

    const lanePlayer = this.playerIds.has(idKey(atkId))
      ? atkId
      : this.playerIds.has(idKey(defId))
        ? defId
        : this.currentTurnPlayerId;
    const opponentId = lanePlayer === atkId ? defId : atkId;

    if (!this.activeSubSpan || this.activeSubSpan.span.category !== 'battle') {
      const tag = isPursuit ? '追击交战' : '战斗交锋';
      const newSpan = this.openSubSpan(
        frame.index,
        lanePlayer,
        'battle',
        `${tag} · vs ${this.entityName(opponentId)}`,
        '',
        'attack',
      );
      this.attachTarget(newSpan, opponentId);
    }
    const battleSpan = this.activeSubSpan!.span;

    if (!this.activeBattles.has(bKey)) {
      this.activeBattles.add(bKey);
      this.ensureRound(this.currentRound, frame.index).battleCount++;
      const modeTag = isPursuit ? '追击战' : isFightBack ? '先手交战' : '遭遇战';
      this.addEvent({
        frame,
        round: this.currentRound,
        lane: this.laneOf(lanePlayer),
        playerId: lanePlayer,
        category: 'battle',
        isRoutine: false,
        targetId: opponentId,
        title: `战斗开始（${modeTag}）`,
        detail: `${this.entityName(atkId)}（攻 ${atkAtk}）向 ${this.entityName(defId)}（防 ${defDef}）发起${modeTag}`,
        iconKey: 'attack',
        spanId: battleSpan.id,
      });
    } else if (isEnd) {
      const fmtSigned = (val: number, prefix: string) => (val > 0 ? `+${prefix}${val}` : `${prefix}${val}`);
      const atkSummary =
        atkInit + atkCardBonus + atkBonus + atkPoint === atkAtk
          ? `基础${atkInit}${atkCardBonus !== 0 ? fmtSigned(atkCardBonus, '卡') : ''}${
              atkBonus !== 0 ? fmtSigned(atkBonus, '加成') : ''
            }+骰${atkPoint}＝${atkAtk}`
          : `总攻 ${atkAtk}（基础${atkInit}，骰${atkPoint}${
              atkCardBonus !== 0 ? `，卡${atkCardBonus > 0 ? '+' : ''}${atkCardBonus}` : ''
            }${atkBonus !== 0 ? `，加成${atkBonus > 0 ? '+' : ''}${atkBonus}` : ''}）`;
      const defLabel = defDodge
        ? `闪避判定 ${defPoint}`
        : defInit + defCardBonus + defPoint === defDef
          ? `基础${defInit}${defCardBonus !== 0 ? fmtSigned(defCardBonus, '卡') : ''}+骰${defPoint}＝${defDef}`
          : `总防 ${defDef}（基础${defInit}，骰${defPoint}${
              defCardBonus !== 0 ? `，卡${defCardBonus > 0 ? '+' : ''}${defCardBonus}` : ''
            }）`;
      this.addEvent({
        frame,
        round: this.currentRound,
        lane: this.laneOf(lanePlayer),
        playerId: lanePlayer,
        category: 'battle',
        isRoutine: false,
        targetId: opponentId,
        title: '战斗结算完成',
        detail: `${this.entityName(atkId)}（${atkSummary}） vs ${this.entityName(defId)}（${defLabel}）`,
        iconKey: 'attack',
        spanId: battleSpan.id,
      });
      this.activeSubSpan!.pendingCloseAftermath = true;
    } else {
      this.addEvent({
        frame,
        round: this.currentRound,
        lane: this.laneOf(lanePlayer),
        playerId: lanePlayer,
        category: 'battle',
        isRoutine: true,
        targetId: opponentId,
        title: '战斗状态同步',
        detail: `交战面板更新：${this.entityName(atkId)} 攻${atkAtk} / ${this.entityName(defId)} 防${defDef}`,
        iconKey: 'attack',
        spanId: battleSpan.id,
      });
    }
  }

  private handleBattleUseCard(frame: ProtocolFrameRaw): void {
    const msg = this.protocol.tryDecode(5036, frame.payload);
    if (!msg) return;
    const playerId = pBig(msg, 'PlayerId');
    const rawCardId = pInt(msg, 'CardId');
    const noCard = pBool(msg, 'NoCard');

    if (noCard) {
      this.addEvent({
        frame,
        round: this.currentRound,
        lane: this.laneOf(playerId),
        playerId,
        category: 'card',
        isRoutine: true,
        title: '跳过战斗出牌',
        detail: `${this.entityName(playerId)} 本次交战不出战斗牌`,
        iconKey: 'card',
        spanId: this.activeSubSpan?.span.id ?? null,
      });
      return;
    }

    if (rawCardId <= 0) {
      this.addEvent({
        frame,
        round: this.currentRound,
        lane: this.laneOf(playerId),
        playerId,
        category: 'card',
        isRoutine: true,
        title: '确认战斗出牌',
        detail: `${this.entityName(playerId)} 结束战斗出牌阶段`,
        iconKey: 'card',
        spanId: this.activeSubSpan?.span.id ?? null,
      });
      return;
    }

    const resolvedCardId = this.resolveCardConfigId(playerId, rawCardId);
    const cardName = resolvedCardId > 0 ? this.config.card(resolvedCardId) : `未知手牌 #${rawCardId}`;
    const cardImg = resolvedCardId > 0 ? this.cardImage(resolvedCardId) : '';
    const [roleTitle, roleDetail] =
      this.lastBattleAttackerId !== this.lastBattleDefenderId && playerId === this.lastBattleAttackerId
        ? ['进攻出牌', '在进攻阶段打出战斗牌']
        : this.lastBattleAttackerId !== this.lastBattleDefenderId && playerId === this.lastBattleDefenderId
          ? ['防守出牌', '在防守阶段打出战斗牌']
          : ['战斗出牌', '在战斗中使用了'];
    this.addEvent({
      frame,
      round: this.currentRound,
      lane: this.laneOf(playerId),
      playerId,
      category: 'card',
      isRoutine: false,
      title: `${roleTitle}《${cardName}》`,
      detail: `${this.entityName(playerId)} ${roleDetail}《${cardName}》`,
      iconPath: cardImg,
      iconKey: 'card',
      spanId: this.activeSubSpan?.span.id ?? null,
      cardId: resolvedCardId,
    });
  }

  private handleBattleDiceOrChoice(frame: ProtocolFrameRaw, decoded: ProtoObj | null): void {
    const msg = decoded ?? this.protocol.tryDecode(frame.cmdId, frame.payload);
    if (!msg) return;
    const playerId = pBig(msg, 'PlayerId');
    const val = pInt(msg, 'Val');
    if (frame.cmdId === 5038) {
      this.addEvent({
        frame,
        round: this.currentRound,
        lane: this.laneOf(playerId),
        playerId,
        category: 'dice',
        isRoutine: false,
        title: `攻击掷骰 ${val} 点`,
        detail: `${this.entityName(playerId)} 战斗攻击骰点结果：${val}`,
        iconKey: 'attack',
        spanId: this.activeSubSpan?.span.id ?? null,
        diceValues: val > 0 ? [val] : [],
      });
    } else {
      const dodge = pBool(msg, 'Dodge');
      const choice = dodge ? '闪避' : '防御';
      this.addEvent({
        frame,
        round: this.currentRound,
        lane: this.laneOf(playerId),
        playerId,
        category: 'dice',
        isRoutine: false,
        title: `${choice}掷骰 ${val} 点`,
        detail: `${this.entityName(playerId)} 选择「${choice}」，掷骰结果：${val}`,
        iconKey: 'defense',
        spanId: this.activeSubSpan?.span.id ?? null,
        diceValues: val > 0 ? [val] : [],
      });
    }
  }

  private handleThrowDice(frame: ProtocolFrameRaw, decoded: ProtoObj | null): void {
    const msg = decoded ?? this.protocol.tryDecode(5022, frame.payload);
    if (!msg) return;
    const playerId = pBig(msg, 'PlayerId');
    const vals = pItems<number | bigint>(pGet(msg, 'Vals')).map((x) => Number(x));
    const movePoint = pInt(msg, 'MovePoint');
    const controlled = pBool(msg, 'IsControlMovePoint');
    const span =
      this.activeSubSpan?.span.category === 'move' &&
      String(this.activeSubSpan.span.playerId) === idKey(playerId)
        ? this.activeSubSpan.span
        : this.openSubSpan(frame.index, playerId, 'move', `移动行进 · ${movePoint} 步`, '', 'move');
    const diceText = vals.length > 0 ? vals.join(' + ') : String(movePoint);
    this.addEvent({
      frame,
      round: this.currentRound,
      lane: this.laneOf(playerId),
      playerId,
      category: 'dice',
      isRoutine: false,
      title: controlled ? `遥控步数 ${movePoint} 点` : `移动掷骰 [${diceText}]`,
      detail: `${this.entityName(playerId)} ${controlled ? '触发遥控掷骰' : '投掷移动骰'}，点数 [${diceText}]，总步数 ${movePoint} 步`,
      iconKey: 'move',
      spanId: span.id,
      diceValues: vals,
    });
  }

  private handleMove(frame: ProtocolFrameRaw): void {
    const msg = this.protocol.tryDecode(5028, frame.payload);
    if (!msg) return;
    const playerId = pBig(msg, 'PlayerId');
    const end = pBool(msg, 'End');
    const nodes = pItems<number | bigint>(pGet(msg, 'NodeIds')).map((x) => Number(x));
    const lastNode = nodes.length > 0 ? nodes[nodes.length - 1]! : 0;
    const landType = lastNode > 0 ? (this.landTypes.get(lastNode) ?? 0) : 0;
    const landName = landType > 0 ? this.config.land(landType) : '';
    const moveSpan =
      this.activeSubSpan?.span.category === 'move' &&
      String(this.activeSubSpan.span.playerId) === idKey(playerId)
        ? this.activeSubSpan.span
        : this.openSubSpan(frame.index, playerId, 'move', '棋盘移动', '', 'move');

    this.addEvent({
      frame,
      round: this.currentRound,
      lane: this.laneOf(playerId),
      playerId,
      category: 'move',
      isRoutine: !end && nodes.length <= 1,
      title: end ? (landName.length > 0 ? `停留在「${landName}」` : '结束本段移动') : `移动途经 ${nodes.length} 格`,
      detail:
        `${this.entityName(playerId)} 沿棋盘节点 [${nodes.join(' → ')}] ${end ? '完成本段移动' : '行进'}` +
        (landName.length > 0 ? `，落点地块：「${landName}」` : ''),
      iconKey: 'move',
      spanId: moveSpan.id,
      landType,
    });

    if (end && this.activeSubSpan && this.activeSubSpan.span.id === moveSpan.id) {
      if (landName.length > 0) this.activeSubSpan.span.subtitle = `落点 · ${landName}`;
      this.activeSubSpan.pendingCloseAftermath = true;
    }
  }

  private handleShopBuy(frame: ProtocolFrameRaw, decoded: ProtoObj | null): void {
    const msg = decoded ?? this.protocol.tryDecode(frame.cmdId, frame.payload);
    if (!msg) return;
    const playerId = pBig(msg, 'PlayerId');
    const buyIndices = pItems<number | bigint>(pGet(msg, 'BuyCards')).map((x) => Number(x));
    const isClose = frame.cmdId === 5216 ? pBool(msg, 'IsClose') : buyIndices.length === 0;
    const label = frame.cmdId === 5216 ? 'PVE 商店' : 'PVP 商店';

    if (!this.activeSubSpan || this.activeSubSpan.span.category !== 'shop') {
      this.openSubSpan(frame.index, playerId, 'shop', `访问 ${label}`, eventIcon(this.assets, 'shop'), 'starCoin');
    }

    this.addEvent({
      frame,
      round: this.currentRound,
      lane: this.laneOf(playerId),
      playerId,
      category: 'shop',
      isRoutine: isClose && buyIndices.length === 0,
      title: buyIndices.length > 0 ? `${label}购入 ${buyIndices.length} 张卡` : `离开 ${label}`,
      detail:
        buyIndices.length > 0
          ? `${this.entityName(playerId)} 在${label}购入了第 ${buyIndices.map((i) => i + 1).join('、')} 号货架卡牌`
          : `${this.entityName(playerId)} 未购买更多卡牌，离开${label}`,
      iconPath: eventIcon(this.assets, 'shop'),
      iconKey: 'starCoin',
      spanId: this.activeSubSpan?.span.id ?? null,
    });

    if (isClose && this.activeSubSpan) {
      this.activeSubSpan.pendingCloseAftermath = true;
    }
  }

  private handleVendorBuy(frame: ProtocolFrameRaw, decoded: ProtoObj | null): void {
    const msg = decoded ?? this.protocol.tryDecode(5324, frame.payload);
    if (!msg) return;
    const playerId = pBig(msg, 'PlayerId');
    const isBuy = pBool(msg, 'IsBuy');
    this.addEvent({
      frame,
      round: this.currentRound,
      lane: this.laneOf(playerId),
      playerId,
      category: 'shop',
      isRoutine: false,
      title: isBuy ? '从流浪商人买卡' : '婉拒流浪商人',
      detail: `${this.entityName(playerId)} ${isBuy ? '向流浪商人购入卡牌' : '放弃向流浪商人购卡'}`,
      iconPath: eventIcon(this.assets, 'shop'),
      iconKey: 'starCoin',
      spanId: this.activeSubSpan?.span.id ?? null,
    });
    if (this.activeSubSpan?.span.category === 'shop') {
      this.activeSubSpan.pendingCloseAftermath = true;
    }
  }

  private handlePlantOrCardSelect(frame: ProtocolFrameRaw): void {
    const msg = this.protocol.tryDecode(frame.cmdId, frame.payload);
    if (!msg) return;
    const playerId = pBig(msg, 'PlayerId');
    const cardId = pInt(msg, 'CardId');
    const isBuy = pBool(msg, 'IsBuy');
    const cardName = cardId > 0 ? this.config.card(cardId) : '';
    const cardImg = cardId > 0 ? this.cardImage(cardId) : '';
    const title =
      frame.cmdId === 5400
        ? isBuy
          ? '购买植物/建筑卡包'
          : '离开植物建筑商店'
        : frame.cmdId === 5402
          ? `选择植物建筑卡《${cardName}》`
          : `选择卡牌《${cardName}》`;
    this.addEvent({
      frame,
      round: this.currentRound,
      lane: this.laneOf(playerId),
      playerId,
      category: cardId > 0 ? 'card' : 'shop',
      isRoutine: false,
      title,
      detail: `${this.entityName(playerId)} ${title}`,
      iconPath: cardImg,
      iconKey: 'card',
      spanId: this.activeSubSpan?.span.id ?? null,
      cardId,
    });
  }

  private handleSelectRelic(frame: ProtocolFrameRaw, decoded: ProtoObj | null): void {
    const msg = decoded ?? this.protocol.tryDecode(5212, frame.payload);
    if (!msg) return;
    const playerId = pBig(msg, 'PlayerId');
    const pKey = idKey(playerId);
    const relicId = pInt(msg, 'RelicId');
    const reroll = pBool(msg, 'IsReroll');
    const relicName = relicId > 0 ? this.config.relic(relicId) : '—';
    const quality = relicId > 0 ? this.config.relicQuality(relicId) : '';
    const relicImg = relicId > 0 ? this.assets.relic(relicId, this.config.relicAssets(relicId)) : '';
    const meta = this.pendingRelicMeta.get(pKey);

    let span: TimelineSpanPayload;
    const pendingSpan = this.activeRelicSpans.get(pKey);
    if (pendingSpan) {
      span = pendingSpan;
      span.endFrame = Math.max(span.startFrame, frame.index);
    } else if (
      this.activeSubSpan?.span.category === 'relic' &&
      String(this.activeSubSpan.span.playerId) === pKey
    ) {
      span = this.activeSubSpan.span;
    } else {
      span = this.openSubSpan(
        frame.index,
        playerId,
        'relic',
        `筹码选择 · ${meta?.source ?? '事件'}`,
        '',
        'relicLand',
      );
    }

    this.addEvent({
      frame,
      round: this.currentRound,
      lane: this.laneOf(playerId),
      playerId,
      category: 'relic',
      isRoutine: false,
      title: reroll ? '刷新候选筹码' : `选定筹码【${relicName}】`,
      detail: reroll
        ? `${this.entityName(playerId)} 花费机会刷新当前三个候选筹码`
        : `${this.entityName(playerId)} 选定${quality}筹码【${relicName}】`,
      iconPath: relicImg,
      iconKey: 'relicLand',
      spanId: span.id,
      relicId,
    });

    if (!reroll) {
      const doneRelicSpan = this.activeRelicSpans.get(pKey);
      if (doneRelicSpan) {
        this.activeRelicSpans.delete(pKey);
        doneRelicSpan.endFrame = Math.max(doneRelicSpan.startFrame, frame.index);
        if (!doneRelicSpan.subtitle) doneRelicSpan.subtitle = relicName;
        if (!doneRelicSpan.icon) doneRelicSpan.icon = relicImg;
      } else if (this.activeSubSpan && this.activeSubSpan.span.id === span.id) {
        this.activeSubSpan.highlight = relicName;
        this.activeSubSpan.span.icon = relicImg;
        this.activeSubSpan.pendingCloseAftermath = true;
      }
    }
  }

  private handleBuyRelic(frame: ProtocolFrameRaw, decoded: ProtoObj | null): void {
    const msg = decoded ?? this.protocol.tryDecode(5250, frame.payload);
    if (!msg) return;
    const playerId = pBig(msg, 'PlayerId');
    const select = pInt(msg, 'Select');
    const exit = pBool(msg, 'Exit');
    if (select <= 0 && !exit) return;

    this.addEvent({
      frame,
      round: this.currentRound,
      lane: this.laneOf(playerId),
      playerId,
      category: 'relic',
      isRoutine: false,
      title: select > 0 ? `购买第 ${select} 档筹码` : '放弃购买筹码',
      detail:
        select > 0
          ? `${this.entityName(playerId)} 在筹码商店选择了第 ${select} 档方案`
          : `${this.entityName(playerId)} 未在筹码地块购买筹码`,
      iconKey: 'relicLand',
      spanId: this.activeSubSpan?.span.id ?? null,
    });

    if (exit && this.activeSubSpan?.span.category === 'relic') {
      this.activeSubSpan.pendingCloseAftermath = true;
    }
  }

  private handleSelectEvent(frame: ProtocolFrameRaw, decoded: ProtoObj | null): void {
    const msg = decoded ?? this.protocol.tryDecode(5318, frame.payload);
    if (!msg) return;
    const playerId = pBig(msg, 'PlayerId');
    const eventId = pInt(msg, 'EventId');
    const { name: eventName, description: eventDesc } =
      eventId > 0 ? this.config.eventDetail(eventId) : { name: '未知事件', description: '' };
    const span = this.openSubSpan(frame.index, playerId, 'skill', `触发事件《${eventName}》`, '', 'event');
    this.activeSubSpan!.pendingCloseAftermath = true;
    this.addEvent({
      frame,
      round: this.currentRound,
      lane: this.laneOf(playerId),
      playerId,
      category: 'skill',
      isRoutine: false,
      title: `主动技能触发《${eventName}》`,
      detail:
        `${this.entityName(playerId)} 二选一触发地图事件《${eventName}》` +
        (eventDesc.length > 0 ? ` — ${eventDesc}` : ''),
      iconPath: this.assets.skill(10202),
      iconKey: 'event',
      spanId: span.id,
    });
  }

  private handleUpdateHeroAttr(frame: ProtocolFrameRaw, decoded: ProtoObj | null, round: number): void {
    const msg = decoded ?? this.protocol.tryDecode(1040, frame.payload);
    if (!msg) return;
    this.emitAttrMessage(frame, msg, round, 0);
  }

  private handleSkillMoveEffect(frame: ProtocolFrameRaw, decoded: ProtoObj | null, round: number): void {
    const msg = decoded ?? this.protocol.tryDecode(1096, frame.payload);
    if (!msg) return;
    for (const entry of pItems<ProtoMapEntry>(pGet(msg, 'EffectData'))) {
      const moveEffect = pObj(entry, 'Value');
      for (const attrMsg of pItems<ProtoObj>(pGet(moveEffect, 'Effects'))) {
        this.emitAttrMessage(frame, attrMsg, round, 1);
      }
    }
  }

  private emitAttrMessage(frame: ProtocolFrameRaw, msg: ProtoObj, round: number, skillMoveId: number): void {
    const effectDatas = pItems<ProtoObj>(pGet(msg, 'EffectDatas'));
    if (effectDatas.length === 0) return;

    const actorId = pBig(msg, 'PlayerId');
    const cause = pObj(msg, 'Cause');
    const causeSource = normalizeCause(pText(cause, 'S'));
    const causeId = pBig(cause, 'Id');

    for (const eff of effectDatas) {
      if (pText(eff, 'DataCase') === 'Buff') {
        this.registerBuffChange(pObj(eff, 'Buff'));
      }
    }

    const causeLabel = this.describeCause(causeSource, causeId);
    const isSharedHpMirror = this.isSharedHpMirror(causeSource, causeId);

    for (const eff of effectDatas) {
      const effPlayerId = pBig(eff, 'PlayerId');
      const dataCase = pText(eff, 'DataCase');
      if (dataCase === 'None') continue;

      if (dataCase === 'Hp') {
        const hp = pObj(eff, 'Hp');
        if (!hp) continue;
        const targetId = nonZeroBig(pBig(hp, 'PlayerId'), effPlayerId);
        const realDelta = pInt(hp, 'RealChangeHp');
        const changeHp = pInt(hp, 'ChangeHp');
        const oriHp = Math.max(0, pInt(hp, 'OriHp'));
        const currHp = pInt(hp, 'CurrHp');
        let killerId = pBig(hp, 'Killer');
        const dmgType = pInt(hp, 'DamageType');

        if (realDelta < 0) {
          const raw = -realDelta;
          const effDmg = Math.min(raw, oriHp);
          if (causeSource === 'battle' && killerId === 0n) {
            const initId = this.battleInitiators.get(idKey(causeId));
            if (initId !== undefined && targetId !== initId) killerId = initId;
          }
          const isPlayerDealt = !isSharedHpMirror && this.playerIds.has(idKey(killerId)) && killerId !== targetId;
          const isPlayerTaken = this.playerIds.has(idKey(targetId));
          const ownerId = isPlayerDealt
            ? killerId
            : isPlayerTaken
              ? targetId
              : this.playerIds.has(idKey(actorId))
                ? actorId
                : targetId;

          const srcName = causeLabel.length > 0 ? causeLabel : classifyDamageTerm(causeSource, dmgType);
          const targetName = this.entityName(targetId);
          const killerName = killerId > 0n ? this.entityName(killerId) : '环境/未知来源';

          if (isPlayerDealt) {
            const rSeg = this.ensureRound(round, frame.index);
            rSeg.damageTotal += raw;
            if (this.activeSubSpan) {
              this.activeSubSpan.damageAccum = (this.activeSubSpan.damageAccum ?? 0) + raw;
              this.activeSubSpan.effectiveDamageAccum += effDmg;
            }
          }
          if (
            isPlayerTaken &&
            this.activeSubSpan &&
            String(this.activeSubSpan.span.playerId) === idKey(targetId)
          ) {
            this.activeSubSpan.damageTakenAccum += raw;
          }

          const cardId = causeSource === 'card' ? Number(causeId) : 0;
          const skillId = causeSource === 'skill' ? Number(causeId) : 0;
          const title = isSharedHpMirror
            ? `生命共享同步 -${raw} HP（${targetName}）`
            : killerId > 0n && killerId !== targetId
              ? `对「${targetName}」造成 ${raw} 伤（有效 ${effDmg}）`
              : `受到 ${raw} 点${srcName}伤害`;
          const detail = isSharedHpMirror
            ? `${targetName} 因【${srcName}】同步扣除 ${raw} 点生命（HP ${oriHp} → ${currHp}，不重复计入输出伤害）`
            : `${killerName} 通过【${srcName}】对 ${targetName} 造成 ${raw} 点伤害（有效伤害 ${effDmg}，HP ${oriHp} → ${currHp}）`;

          this.addEvent({
            frame,
            round,
            lane: this.laneOf(ownerId),
            playerId: ownerId,
            category: 'damage',
            isRoutine: isSharedHpMirror,
            targetId: killerId > 0n && ownerId !== targetId ? targetId : killerId,
            title,
            detail,
            iconPath: cardId > 0 ? this.cardImage(cardId) : '',
            iconKey: 'damage',
            spanId: this.activeSubSpan?.span.id ?? null,
            damageDealt: isPlayerDealt ? raw : 0,
            effectiveDamageDealt: isPlayerDealt ? effDmg : 0,
            damageTaken: isPlayerTaken ? raw : 0,
            cardId,
            skillId,
          });
        } else if (realDelta > 0 || changeHp > 0) {
          const heal = realDelta > 0 ? realDelta : changeHp;
          this.addEvent({
            frame,
            round,
            lane: this.laneOf(targetId),
            playerId: targetId,
            category: 'heal',
            isRoutine: false,
            targetId: actorId !== targetId ? actorId : 0n,
            title: `恢复 ${heal} 点生命`,
            detail: `${this.entityName(targetId)} 因【${causeLabel.length > 0 ? causeLabel : '效果'}】恢复 ${heal} 点生命（HP ${oriHp} → ${currHp}）`,
            iconKey: 'healing',
            spanId: this.activeSubSpan?.span.id ?? null,
            healAmount: heal,
          });
        }
        continue;
      }

      if (dataCase === 'Gold') {
        const gold = pObj(eff, 'Gold');
        if (!gold) continue;
        const targetId = nonZeroBig(pBig(gold, 'PlayerId'), effPlayerId);
        const delta = pInt(gold, 'ChangeGold');
        const ori = pInt(gold, 'OriGold');
        const curr = pInt(gold, 'CurrGold');
        if (delta === 0) continue;

        const isShopTransfer = causeSource === 'shop_buy' && delta > 0 && this.playerIds.has(idKey(targetId));
        const isSkillTransfer =
          causeSource === 'skill' &&
          causeId === BigInt(SKILL_HANNAH_TRANSFER) &&
          delta > 0 &&
          this.playerIds.has(idKey(actorId)) &&
          this.playerIds.has(idKey(targetId)) &&
          actorId !== targetId;
        const isTransfer = isShopTransfer || isSkillTransfer;

        if (isTransfer && this.activeSubSpan) this.activeSubSpan.transferAccum += delta;
        if (causeSource === 'shop_buy' && delta < 0 && this.activeSubSpan) {
          this.activeSubSpan.goldSpentAccum += -delta;
        }

        const category = isTransfer ? 'transfer' : 'gold';
        const srcText = isShopTransfer
          ? '购物分红转账'
          : isSkillTransfer
            ? `技能《${this.config.skill(SKILL_HANNAH_TRANSFER)}》转账`
            : causeLabel.length > 0
              ? causeLabel
              : '星币结算';
        const sign = delta > 0 ? `+${delta}` : String(delta);
        this.addEvent({
          frame,
          round,
          lane: this.laneOf(targetId),
          playerId: targetId,
          category,
          isRoutine: false,
          title: isTransfer ? `收到转账 +${delta} 星币` : `星币 ${sign}（${srcText}）`,
          detail: `${this.entityName(targetId)} ${srcText} ${sign} 星币（${ori} → ${curr}）`,
          iconKey: 'starCoin',
          spanId: this.activeSubSpan?.span.id ?? null,
          goldDelta: delta,
          transferAmount: isTransfer ? delta : 0,
        });
        continue;
      }

      if (dataCase === 'Buff') {
        const buffChange = pObj(eff, 'Buff');
        if (!buffChange) continue;
        const targetId = nonZeroBig(pBig(buffChange, 'PlayerId'), effPlayerId);
        const op = pText(buffChange, 'Op');
        const buffObj = pObj(buffChange, 'Buff');
        let buffId = pInt(buffObj, 'BuffId');
        if (buffId <= 0) {
          const firstBuff = pItems<ProtoObj>(pGet(buffChange, 'Buffs'))[0] ?? null;
          buffId = pInt(firstBuff, 'BuffId');
        }
        if (buffId <= 0) continue;
        const { name: buffName, description: buffDesc } = this.config.buffDetail(buffId);
        const opLabel =
          op === 'Insert'
            ? '获得状态'
            : op === 'Delete'
              ? '移除状态'
              : op === 'Update'
                ? '层数更新'
                : '状态变化';
        const isMinor = op === 'Delete' && !this.playerIds.has(idKey(targetId));
        this.addEvent({
          frame,
          round,
          lane: this.laneOf(targetId),
          playerId: targetId,
          category: 'buff',
          isRoutine: isMinor,
          title: `${opLabel}《${buffName}》`,
          detail:
            `${this.entityName(targetId)} ${opLabel}《${buffName}》` +
            (causeLabel.length > 0 ? `（来源：${causeLabel}）` : '') +
            (buffDesc.length > 0 ? ` — ${buffDesc}` : ''),
          iconKey: 'buff',
          spanId: this.activeSubSpan?.span.id ?? null,
          buffId,
        });
        continue;
      }

      if (dataCase === 'Card') {
        const cardChange = pObj(eff, 'Card');
        const targetId = nonZeroBig(pBig(cardChange, 'PlayerId'), effPlayerId);
        const cardsObj = pGet(cardChange, 'Cards');
        this.registerCardItems(targetId, cardsObj);
        const cardIds = pItems<ProtoObj>(cardsObj)
          .map((c) => pInt(c, 'CardId'))
          .filter((id) => id > 0);
        if (cardIds.length === 0) continue;
        const cardList =
          cardIds
            .slice(0, 4)
            .map((id) => `《${this.config.card(id)}》`)
            .join('、') + (cardIds.length > 4 ? ` 等 ${cardIds.length} 张` : '');
        const isShopOpenHint = causeSource === 'shop_open';
        this.addEvent({
          frame,
          round,
          lane: this.laneOf(targetId),
          playerId: targetId,
          category: 'card',
          isRoutine: isShopOpenHint,
          title: isShopOpenHint ? `商店刷出 ${cardIds.length} 张货架卡` : `手牌变动：${cardList}`,
          detail: `${this.entityName(targetId)} ${causeLabel.length > 0 ? `因【${causeLabel}】` : ''}${
            isShopOpenHint ? '商店货架生成：' : '手牌变化：'
          }${cardList}`,
          iconPath: this.cardImage(cardIds[0]!),
          iconKey: 'card',
          spanId: this.activeSubSpan?.span.id ?? null,
          cardId: cardIds[0]!,
        });
        continue;
      }

      if (dataCase === 'Atk' || dataCase === 'Def') {
        const sub = pObj(eff, dataCase);
        const targetId = nonZeroBig(pBig(sub, 'PlayerId'), effPlayerId);
        const currVal = pInt(sub, dataCase === 'Atk' ? 'CurrAtk' : 'CurrDef');
        const label = dataCase === 'Atk' ? '攻击力' : '防御力';
        this.addEvent({
          frame,
          round,
          lane: this.laneOf(targetId),
          playerId: targetId,
          category: 'buff',
          isRoutine: false,
          title: `${label}调整为 ${currVal}`,
          detail: `${this.entityName(targetId)} ${causeLabel.length > 0 ? `受【${causeLabel}】影响，` : ''}当前基础${label}变为 ${currVal}`,
          iconKey: dataCase === 'Atk' ? 'attack' : 'defense',
          spanId: this.activeSubSpan?.span.id ?? null,
        });
        continue;
      }

      if (dataCase === 'Lv') {
        const lvObj = pObj(eff, 'Lv');
        const targetId = nonZeroBig(pBig(lvObj, 'PlayerId'), effPlayerId);
        const currLv = pInt(lvObj, 'CurrLv');
        this.addEvent({
          frame,
          round,
          lane: this.laneOf(targetId),
          playerId: targetId,
          category: 'turn',
          isRoutine: false,
          title: `升星 · Lv.${currLv}`,
          detail: `${this.entityName(targetId)} 角色等级提升至 ${currLv} 星`,
          iconKey: 'relicLand',
          spanId: this.activeSubSpan?.span.id ?? null,
        });
        continue;
      }

      if (dataCase === 'UseCardNum') {
        const obj = pObj(eff, 'UseCardNum');
        const targetId = nonZeroBig(pBig(obj, 'PlayerId'), effPlayerId);
        const currNum = pInt(obj, 'CurrNum');
        this.addEvent({
          frame,
          round,
          lane: this.laneOf(targetId),
          playerId: targetId,
          category: 'system',
          isRoutine: true,
          title: `同步出牌次数（${currNum}）`,
          detail: `${this.entityName(targetId)} 出牌计数更新为 ${currNum}${skillMoveId > 0 ? '（移动技能链）' : ''}`,
          iconKey: 'card',
          spanId: this.activeSubSpan?.span.id ?? null,
        });
        continue;
      }

      if (
        ['CureNum', 'SalaryNum', 'MarkNum', 'EnergyNum', 'CrimeNum', 'UniqueNum', 'SpecialScore'].includes(
          dataCase,
        )
      ) {
        const sub = pObj(eff, dataCase);
        const targetId = nonZeroBig(pBig(sub, 'PlayerId'), effPlayerId);
        const curr = pInt(sub, dataCase === 'SpecialScore' ? 'CurrScore' : 'CurrNum');
        const statName =
          dataCase === 'CureNum'
            ? '治疗计数'
            : dataCase === 'SalaryNum'
              ? '低保层数'
              : dataCase === 'MarkNum'
                ? '印记层数'
                : dataCase === 'EnergyNum'
                  ? '能量层数'
                  : dataCase === 'CrimeNum'
                    ? '通缉值'
                    : dataCase === 'UniqueNum'
                      ? '专属计数'
                      : '特殊积分';
        this.addEvent({
          frame,
          round,
          lane: this.laneOf(targetId),
          playerId: targetId,
          category: 'buff',
          isRoutine: false,
          title: `${statName} → ${curr}`,
          detail: `${this.entityName(targetId)} 的${statName}更新为 ${curr}${causeLabel.length > 0 ? `（${causeLabel}）` : ''}`,
          iconKey: 'damage',
          spanId: this.activeSubSpan?.span.id ?? null,
        });
      }
    }
  }

  private handleDie(frame: ProtocolFrameRaw, decoded: ProtoObj | null, round: number): void {
    const msg = decoded ?? this.protocol.tryDecode(1115, frame.payload);
    if (!msg) return;
    const dyingId = pBig(msg, 'PlayerId');
    const killerId = pBig(msg, 'KillerId');
    const heroId = pInt(msg, 'HeroId');
    const isPlayerDying = this.playerIds.has(idKey(dyingId));
    const isPlayerKiller = this.playerIds.has(idKey(killerId)) && killerId !== dyingId;
    if (!isPlayerDying && heroId > 0) this.registerMonster(dyingId, heroId);

    const dyingName = this.entityName(dyingId);
    const killerName = killerId > 0n ? this.entityName(killerId) : '系统/效果';
    const monsterImg = !isPlayerDying && heroId > 0 ? this.assets.monster(heroId, this.config.monsterAssets(heroId)) : '';

    if (isPlayerDying) {
      const k = idKey(dyingId);
      this.playerDeathsSoFar.set(k, (this.playerDeathsSoFar.get(k) ?? 0) + 1);
    }

    if (isPlayerKiller) {
      this.ensureRound(round, frame.index).killCount++;
      if (this.activeSubSpan) this.activeSubSpan.killsAccum++;
    } else if (isPlayerDying && this.activeSubSpan) {
      this.activeSubSpan.deathsAccum++;
    }

    const isPlayerDeathEvent = isPlayerDying && !isPlayerKiller;
    const ownerId = isPlayerDeathEvent
      ? dyingId
      : isPlayerKiller
        ? killerId
        : isPlayerDying
          ? dyingId
          : 0n;
    this.addEvent({
      frame,
      round,
      lane: ownerId !== 0n ? this.laneOf(ownerId) : 'system',
      playerId: ownerId,
      category: isPlayerDeathEvent ? 'death' : 'kill',
      isRoutine: false,
      targetId: isPlayerDeathEvent ? killerId : dyingId,
      targetHeroId: isPlayerDeathEvent ? 0 : heroId,
      targetAvatarPath: monsterImg,
      title: isPlayerDying ? `玩家倒地 · ${dyingName}` : `击败 ${dyingName}`,
      detail: isPlayerDying
        ? `${dyingName} 被 ${killerName} 击倒进入休整`
        : `${killerName} 击杀了 ${dyingName}`,
      iconPath: monsterImg,
      iconKey: 'monster',
      spanId: this.activeSubSpan?.span.id ?? null,
    });
  }

  private handleMonsterRefresh(frame: ProtocolFrameRaw, decoded: ProtoObj | null, round: number): void {
    const msg = decoded ?? this.protocol.tryDecode(1018, frame.payload);
    if (!msg) return;
    const monster = pObj(msg, 'Monster');
    if (!monster) return;
    const id = pBig(monster, 'Id');
    const hero = pObj(monster, 'Hero');
    const heroId = pInt(hero, 'HeroId');
    const hp = pInt(hero, 'Hp');
    const atk = pInt(hero, 'Attack');
    const def = pInt(hero, 'Defense');
    this.registerMonster(id, heroId);
    this.registerHeroBuffs(hero);
    this.registerCardItems(id, pGet(hero, 'Cards'));
    const mName = this.config.monster(heroId);
    const mImg = this.assets.monster(heroId, this.config.monsterAssets(heroId));
    this.addEvent({
      frame,
      round,
      lane: 'system',
      playerId: 0n,
      category: 'event',
      isRoutine: false,
      targetId: id,
      targetHeroId: heroId,
      targetAvatarPath: mImg,
      title: `怪物登场 · ${mName}`,
      detail: `场上刷出「${mName}」（HP ${hp} / 攻 ${atk} / 防 ${def}）`,
      iconPath: mImg,
      iconKey: 'monster',
      spanId: this.activeSubSpan?.span.id ?? null,
    });
  }

  private handleProgressChange(frame: ProtocolFrameRaw, round: number): void {
    const msg = this.protocol.tryDecode(1071, frame.payload);
    if (!msg) return;
    const cur = pInt(msg, 'Progress');
    const max = pInt(msg, 'MaxProgress');
    this.addEvent({
      frame,
      round,
      lane: 'system',
      playerId: 0n,
      category: 'mission',
      isRoutine: false,
      title: `战局进度 ${cur}/${max}`,
      detail: `副本/战局进度推进至 ${cur} / ${max}`,
      iconKey: 'mission',
    });
  }

  private handleMission(frame: ProtocolFrameRaw, round: number): void {
    const msg = this.protocol.tryDecode(frame.cmdId, frame.payload);
    if (!msg) return;
    const mission = pObj(msg, 'Mission');
    const actorId =
      frame.cmdId === 1122 ? pBig(msg, 'PlayerId') : pBig(mission, 'LastProgressPlayerId');
    const missionId = pInt(mission, frame.cmdId === 1122 ? 'SwordMissionId' : 'MissionId');
    const state = pText(mission, frame.cmdId === 1122 ? 'State' : 'MissionState');
    const stateLabel =
      state === 'Accept'
        ? '接取任务'
        : state === 'Complete'
          ? '完成任务'
          : state === 'Remove'
            ? '任务移除'
            : state === 'Failed'
              ? '任务失败'
              : state;
    const kindName = frame.cmdId === 1122 ? '剑徽试炼' : '地图任务';
    const isPlayerActor = this.playerIds.has(idKey(actorId));
    this.addEvent({
      frame,
      round,
      lane: this.laneOf(actorId),
      playerId: isPlayerActor ? actorId : 0n,
      category: 'mission',
      isRoutine: false,
      title: `${kindName} · ${stateLabel}`,
      detail: `${isPlayerActor ? `${this.entityName(actorId)} ` : ''}${kindName} #${missionId} ${stateLabel}`,
      iconKey: 'mission',
      spanId: this.activeSubSpan?.span.id ?? null,
    });
  }

  private handleMapEvent(frame: ProtocolFrameRaw, round: number): void {
    const msg = this.protocol.tryDecode(1055, frame.payload);
    if (!msg) return;
    const eventId = pInt(msg, 'EventId');
    if (eventId <= 0) return;
    const name = this.config.card(eventId);
    this.addEvent({
      frame,
      round,
      lane: 'system',
      playerId: 0n,
      category: 'event',
      isRoutine: false,
      title: `全局地图事件《${name}》`,
      detail: `本轮触发全局地图事件：《${name}》`,
      iconPath: eventIcon(this.assets, 'event'),
      iconKey: 'mission',
    });
  }

  private handleSayPhrase(frame: ProtocolFrameRaw, round: number): void {
    const msg = this.protocol.tryDecode(1098, frame.payload);
    if (!msg) return;
    const phrase = pObj(msg, 'Phrase');
    if (!phrase) return;
    const activeId = pBig(phrase, 'ActivePlayerId');
    const passiveId = pBig(phrase, 'PassivePlayerId');
    const type = pText(phrase, 'TriggerType');
    const phraseName =
      type === 'TransferGold'
        ? '发送「谢谢老板 / 转账语音」'
        : type === 'GiveCard'
          ? '发送「赠牌致谢语音」'
          : type === 'CureFriend'
            ? '发送「治疗队友语音」'
            : type === 'KillBoss'
              ? '发送「斩杀首领语音」'
              : `快捷短语 (${type})`;
    this.addEvent({
      frame,
      round,
      lane: this.laneOf(activeId),
      playerId: activeId,
      category: 'chat',
      isRoutine: false,
      targetId: passiveId,
      title: phraseName,
      detail: `${this.entityName(activeId)} ${passiveId > 0n ? `向 ${this.entityName(passiveId)} ` : ''}${phraseName}`,
      iconKey: 'turn',
      spanId: this.activeSubSpan?.span.id ?? null,
    });
  }

  private handleRoomHeroCardChange(frame: ProtocolFrameRaw, round: number): void {
    const msg = this.protocol.tryDecode(1109, frame.payload);
    if (!msg) return;
    const playerId = pBig(msg, 'PlayerId');
    const cardsObj = pGet(msg, 'Cards');
    this.registerCardItems(playerId, cardsObj);
    const cardIds = pItems<ProtoObj>(cardsObj)
      .map((c) => pInt(c, 'CardId'))
      .filter((id) => id > 0);
    const desc =
      cardIds.length > 0
        ? cardIds
            .slice(0, 5)
            .map((id) => `《${this.config.card(id)}》`)
            .join('、') + (cardIds.length > 5 ? ` 等${cardIds.length}张` : '')
        : '手牌同步';
    this.addEvent({
      frame,
      round,
      lane: this.laneOf(playerId),
      playerId,
      category: 'system',
      isRoutine: true,
      title: `手牌数量同步（${cardIds.length} 张）`,
      detail: `${this.entityName(playerId)} 当前持有手牌：${desc}`,
      iconKey: 'card',
      spanId: this.activeSubSpan?.span.id ?? null,
      cardId: cardIds[0] ?? 0,
    });
  }

  private handleMiscGameplayFrame(
    frame: ProtocolFrameRaw,
    round: number,
    fallbackPlayerId: bigint,
    decoded: ProtoObj | null,
  ): void {
    const msg = decoded ?? this.protocol.tryDecode(frame.cmdId, frame.payload);
    if (!msg) return;
    let playerId = pBig(msg, 'PlayerId');
    if (playerId === 0n) playerId = fallbackPlayerId;

    switch (frame.cmdId) {
      case 5050: {
        const pt = pInt(msg, 'Point');
        this.addEvent({
          frame,
          round,
          lane: this.laneOf(this.currentTurnPlayerId),
          playerId: this.currentTurnPlayerId,
          category: 'gold',
          isRoutine: false,
          title: pt > 0 ? `摇星币地块掷出 ${pt} 点` : '触发摇星币地块',
          detail: `${this.entityName(this.currentTurnPlayerId)} 在摇星币地块结算${pt > 0 ? `（点数 ${pt}）` : ''}`,
          iconKey: 'starCoin',
          spanId: this.activeSubSpan?.span.id ?? null,
        });
        break;
      }
      case 5052:
      case 5060:
      case 5084: {
        const pt = pInt(msg, 'Point');
        const label =
          frame.cmdId === 5052 ? '事件判定骰' : frame.cmdId === 5060 ? '炸弹判定骰' : '博弈赌骰';
        this.addEvent({
          frame,
          round,
          lane: this.laneOf(playerId),
          playerId,
          category: 'dice',
          isRoutine: false,
          title: `${label} · ${pt} 点`,
          detail: `${this.entityName(playerId)} 投掷${label}：${pt} 点`,
          iconKey: 'event',
          spanId: this.activeSubSpan?.span.id ?? null,
          diceValues: pt > 0 ? [pt] : [],
        });
        break;
      }
      case 5068: {
        const pt = pInt(msg, 'Point');
        const max = pInt(msg, 'MaxPoint');
        this.addEvent({
          frame,
          round,
          lane: this.laneOf(playerId),
          playerId,
          category: 'dice',
          isRoutine: false,
          title: `比拼掷骰 ${pt}/${max}`,
          detail: `${this.entityName(playerId)} 掷骰结果 ${pt}（最大点数 ${max}）`,
          iconKey: 'turn',
          spanId: this.activeSubSpan?.span.id ?? null,
          diceValues: pt > 0 ? [pt] : [],
        });
        break;
      }
      case 5054: {
        const evId = pInt(msg, 'EventId');
        const evName = this.config.card(evId);
        this.addEvent({
          frame,
          round,
          lane: this.laneOf(playerId),
          playerId,
          category: 'event',
          isRoutine: false,
          title: `触发事件《${evName}》`,
          detail: `${this.entityName(playerId)} 触发效果事件《${evName}》`,
          iconPath: this.cardImage(evId),
          iconKey: 'event',
          spanId: this.activeSubSpan?.span.id ?? null,
        });
        break;
      }
      case 5076: {
        let rawUids = pItems<number | bigint>(pGet(msg, 'CardUniqueIds')).map((x) => Number(x));
        if (rawUids.length === 0) {
          rawUids = pItems<number | bigint>(pGet(msg, 'Cards')).map((x) => Number(x));
        }
        const resolvedIds = rawUids
          .map((uid) => this.resolveCardConfigId(playerId, uid))
          .filter((cid) => cid > 0);
        const cardList =
          resolvedIds.length > 0 ? resolvedIds.map((cid) => `《${this.config.card(cid)}》`).join('、') : '';
        this.addEvent({
          frame,
          round,
          lane: this.laneOf(playerId),
          playerId,
          category: 'card',
          isRoutine: false,
          title: resolvedIds.length > 0 ? `弃牌结算（${resolvedIds.length} 张）` : '弃牌结算',
          detail:
            cardList.length > 0
              ? `${this.entityName(playerId)} 回合末弃置手牌：${cardList}`
              : `${this.entityName(playerId)} 完成回合末弃牌`,
          iconPath: resolvedIds.length > 0 ? this.cardImage(resolvedIds[0]!) : '',
          iconKey: 'card',
          spanId: this.activeSubSpan?.span.id ?? null,
          cardId: resolvedIds[0] ?? 0,
        });
        break;
      }
      case 5078: {
        const stop = pBool(msg, 'Stop');
        this.addEvent({
          frame,
          round,
          lane: this.laneOf(playerId),
          playerId,
          category: 'move',
          isRoutine: false,
          title: stop ? '补给站选择停留' : '补给站继续前进',
          detail: `${this.entityName(playerId)} ${stop ? '停在当前站点' : '选择继续移动'}`,
          iconKey: 'move',
          spanId: this.activeSubSpan?.span.id ?? null,
        });
        break;
      }
      case 5214:
        this.addEvent({
          frame,
          round,
          lane: this.laneOf(playerId),
          playerId,
          category: 'battle',
          isRoutine: false,
          title: '怪物追击判定',
          detail: `${this.entityName(playerId)} 触发怪物追击（${pBool(msg, 'Exit') ? '脱离追击' : '迎战/被拦停'}）`,
          iconKey: 'monster',
          spanId: this.activeSubSpan?.span.id ?? null,
        });
        break;
      case 1019: {
        const mp = pInt(msg, 'MovePoint');
        this.addEvent({
          frame,
          round,
          lane: this.laneOf(playerId),
          playerId,
          category: 'move',
          isRoutine: false,
          title: `移动步数修正 → ${mp}`,
          detail: `${this.entityName(playerId)} 剩余/修正移动点数：${mp}`,
          iconKey: 'move',
          spanId: this.activeSubSpan?.span.id ?? null,
        });
        break;
      }
      case 1118:
      case 1119: {
        const isLand = frame.cmdId === 1119;
        const oldT = pInt(msg, 'OldLandType');
        const newT = pInt(msg, 'NewLandType');
        if (isLand) {
          const nodeId = pInt(msg, 'NodeId');
          if (nodeId > 0 && newT > 0) this.landTypes.set(nodeId, newT);
        }
        this.addEvent({
          frame,
          round,
          lane: this.laneOf(playerId),
          playerId: this.playerIds.has(idKey(playerId)) ? playerId : 0n,
          category: 'event',
          isRoutine: false,
          title: isLand ? `地块变为「${this.config.land(newT)}」` : '地图建筑变化',
          detail: isLand
            ? `${this.entityName(playerId)} 将节点地块从「${this.config.land(oldT)}」改为「${this.config.land(newT)}」`
            : `${this.entityName(playerId)} 触发地图建筑变动`,
          iconKey: 'mission',
          spanId: this.activeSubSpan?.span.id ?? null,
          landType: newT,
        });
        break;
      }
      case 1049: {
        const online = pBool(msg, 'IsOnline');
        this.addEvent({
          frame,
          round,
          lane: this.laneOf(playerId),
          playerId,
          category: 'system',
          isRoutine: false,
          title: online ? '玩家重连上线' : '玩家离线/托管',
          detail: `${this.entityName(playerId)} ${online ? '已重新连接对局' : '暂时掉线/由系统托管'}`,
          iconKey: 'turn',
        });
        break;
      }
      case 1077: {
        const atk = pBig(msg, 'AttackerId');
        const def = pBig(msg, 'DefenderId');
        this.addEvent({
          frame,
          round,
          lane: this.laneOf(atk),
          playerId: this.playerIds.has(idKey(atk)) ? atk : 0n,
          category: 'kill',
          isRoutine: false,
          targetId: def,
          title: `击杀播报：${this.entityName(atk)} → ${this.entityName(def)}`,
          detail: `${this.entityName(atk)} 击杀了 ${this.entityName(def)}`,
          iconKey: 'monster',
          spanId: this.activeSubSpan?.span.id ?? null,
        });
        break;
      }
      default: {
        const msgName = this.protocol.messageName(frame.cmdId);
        this.addEvent({
          frame,
          round,
          lane: this.laneOf(playerId),
          playerId: this.playerIds.has(idKey(playerId)) ? playerId : 0n,
          category: 'system',
          isRoutine: true,
          title: msgName,
          detail: `${this.entityName(playerId)} 触发 ${msgName}`,
          iconKey: 'turn',
          spanId: this.activeSubSpan?.span.id ?? null,
        });
        break;
      }
    }
  }

  private handleFinish(frame: ProtocolFrameRaw, decoded: ProtoObj | null, round: number): void {
    const msg = decoded ?? this.protocol.tryDecode(1016, frame.payload);
    this.closeSubSpan(frame.index);
    this.closeTurnSpan(frame.index);
    const winner = pBig(msg, 'Winer');
    const resultLabel = this.resultText || localizeResult(this.config.language, winner);
    const winnerLabel = this.winnerText || localizeWinner(this.config.language, winner);
    this.addEvent({
      frame,
      round,
      lane: 'system',
      playerId: 0n,
      category: 'turn',
      isRoutine: false,
      title: '对局终局结算',
      detail: `对局正式结束，${resultLabel}（${winnerLabel}）`,
      iconPath: eventIcon(this.assets, 'finish'),
      iconKey: 'turn',
    });
  }

  private captureSnapshot(
    frameIndex: number,
    round: number,
    activePlayerId: bigint,
    room: ProtoObj | null,
  ): void {
    if (!room) return;
    let aliveMonsters = 0;
    for (const m of pItems<ProtoObj>(pGet(room, 'Monsters'))) {
      if (pInt(pObj(m, 'Hero'), 'Hp') > 0) aliveMonsters++;
    }

    const state: TimelineSnapshotPayload = {
      frameIndex,
      round,
      activePlayerId: toJsonId(activePlayerId),
      aliveMonsters,
      players: [],
    };

    for (const p of pItems<ProtoObj>(pGet(room, 'Players'))) {
      const pid = pBig(p, 'Id');
      const hero = pObj(p, 'Hero');
      if (pid === 0n || !hero) continue;
      const cond = pObj(hero, 'Cond');
      const nodeId = pInt(hero, 'NodeId');
      const landType = this.landTypes.get(nodeId) ?? 0;
      const atkEval = evaluateHeroAttack(hero);

      const seenBuff = new Set<number>();
      const buffIds: number[] = [];
      for (const entry of pItems<ProtoMapEntry | ProtoObj>(pGet(hero, 'Buffs'))) {
        const bid = pInt(pObj(entry, 'Value'), 'BuffId');
        if (bid > 0 && !seenBuff.has(bid)) {
          seenBuff.add(bid);
          buffIds.push(bid);
        }
      }

      let relicCount = 0;
      for (const entry of pItems<ProtoMapEntry>(pGet(hero, 'SelectRelics'))) {
        if (pBool(entry, 'Value')) relicCount++;
      }

      state.players.push({
        playerId: toJsonId(pid),
        hp: pInt(hero, 'Hp'),
        maxHp: pInt(hero, 'MaxHp'),
        gold: pInt(hero, 'Gold'),
        attack: atkEval.totalAttack,
        baseAttack: atkEval.baseAttack,
        relicAttackBonus: atkEval.bonusAttack,
        defense: readHeroPanelDefense(hero),
        nodeId,
        landType,
        landName: landType > 0 ? this.config.land(landType) : '',
        handCardCount: pItems(pGet(hero, 'Cards')).length,
        relicCount,
        kills: readCondKills(cond),
        deaths: Math.max(readCondDeaths(cond), this.playerDeathsSoFar.get(idKey(pid)) ?? 0),
        buffIds,
        buffNames: buffIds.map((id) => this.config.buff(id)),
      });
    }

    this.timeline.snapshots.push(state);
  }

  private registerRoomEntities(room: ProtoObj | null): void {
    if (!room) return;
    for (const land of pItems<ProtoMapEntry>(pGet(room, 'Lands'))) {
      const nodeId = pInt(land, 'Key');
      const lt = pInt(pObj(land, 'Value'), 'LandType');
      if (nodeId > 0 && lt > 0) this.landTypes.set(nodeId, lt);
    }
    for (const player of pItems<ProtoObj>(pGet(room, 'Players'))) {
      const pid = pBig(player, 'Id');
      const hero = pObj(player, 'Hero');
      this.registerHeroBuffs(hero);
      this.registerCardItems(pid, pGet(hero, 'Cards'));
    }
    for (const monster of pItems<ProtoObj>(pGet(room, 'Monsters'))) {
      const id = pBig(monster, 'Id');
      const hero = pObj(monster, 'Hero');
      const heroId = pInt(hero, 'HeroId');
      if (id !== 0n && heroId > 0) this.registerMonster(id, heroId);
      this.registerHeroBuffs(hero);
      this.registerCardItems(id, pGet(hero, 'Cards'));
    }
  }

  private registerMonster(entityId: bigint, heroId: number): void {
    const key = idKey(entityId);
    if (entityId === 0n || heroId <= 0 || this.playerIds.has(key)) return;
    if (this.monsters.has(key)) return;
    this.monsters.set(key, {
      heroId,
      name: this.config.monster(heroId),
      imagePath: this.assets.monster(heroId, this.config.monsterAssets(heroId)),
    });
  }

  private ensureRound(round: number, startFrame: number): TimelineRoundPayload {
    const existing = this.roundMap.get(round);
    if (existing) {
      if (startFrame < existing.startFrame) existing.startFrame = startFrame;
      if (startFrame > existing.endFrame) existing.endFrame = startFrame;
      return existing;
    }
    const seg: TimelineRoundPayload = {
      round,
      startFrame,
      endFrame: startFrame,
      turnCount: 0,
      eventCount: 0,
      battleCount: 0,
      killCount: 0,
      damageTotal: 0,
    };
    this.roundMap.set(round, seg);
    return seg;
  }

  private closeRound(round: number, endFrame: number): void {
    const seg = this.roundMap.get(round);
    if (seg && endFrame >= seg.startFrame) {
      seg.endFrame = Math.max(seg.endFrame, endFrame);
    }
  }

  private openSubSpan(
    frameIndex: number,
    playerId: bigint,
    category: string,
    title: string,
    iconPath = '',
    iconKey = '',
  ): TimelineSpanPayload {
    this.closeSubSpan(Math.max(0, frameIndex - 1));
    const ownerId = this.playerIds.has(idKey(playerId)) ? playerId : this.currentTurnPlayerId;
    const span: TimelineSpanPayload = {
      id: `span-${this.nextSpanSeq++}`,
      level: 1,
      lane: this.laneOf(ownerId),
      playerId: toJsonId(ownerId),
      round: this.currentRound,
      startFrame: frameIndex,
      endFrame: frameIndex,
      category,
      title,
      subtitle: '',
      timerSeconds: null,
      targetId: 0,
      targetHeroId: 0,
      targetAvatar: '',
      icon: iconPath,
      iconKey,
    };
    this.timeline.spans.push(span);
    this.activeSubSpan = {
      span,
      pendingCloseAftermath: false,
      damageAccum: null,
      effectiveDamageAccum: 0,
      damageTakenAccum: 0,
      killsAccum: 0,
      deathsAccum: 0,
      transferAccum: 0,
      goldSpentAccum: 0,
      highlight: null,
    };
    return span;
  }

  private closeSubSpan(endFrame: number): void {
    if (!this.activeSubSpan) return;
    const sub = this.activeSubSpan;
    sub.span.endFrame = Math.max(sub.span.startFrame, endFrame);
    if (!sub.span.subtitle) {
      const parts: string[] = [];
      if ((sub.damageAccum ?? 0) > 0) {
        parts.push(`伤害 ${sub.damageAccum}（有效 ${sub.effectiveDamageAccum}）`);
      }
      if (sub.damageTakenAccum > 0) parts.push(`承伤 ${sub.damageTakenAccum}`);
      if (sub.killsAccum > 0) parts.push(`击杀 ×${sub.killsAccum}`);
      if (sub.deathsAccum > 0) parts.push(`倒地 ×${sub.deathsAccum}`);
      if (sub.transferAccum > 0) parts.push(`分红转账 +${sub.transferAccum}`);
      if (sub.goldSpentAccum > 0) parts.push(`消费 ${sub.goldSpentAccum} 星币`);
      if (sub.highlight) parts.push(sub.highlight);
      sub.span.subtitle = parts.join(' · ');
    }
    this.activeSubSpan = null;
  }

  private closeTurnSpan(endFrame: number): void {
    if (!this.activeTurnSpan) return;
    this.activeTurnSpan.endFrame = Math.max(this.activeTurnSpan.startFrame, endFrame);
    this.activeTurnSpan = null;
  }

  private attachTarget(span: TimelineSpanPayload, targetId: bigint): void {
    if (targetId === 0n) return;
    span.targetId = toJsonId(targetId);
    const meta = this.monsters.get(idKey(targetId));
    if (meta) {
      span.targetHeroId = meta.heroId;
      span.targetAvatar = meta.imagePath;
    }
  }

  private addEvent(opts: {
    frame: ProtocolFrameRaw;
    round: number;
    lane: string;
    playerId: bigint;
    category: string;
    isRoutine: boolean;
    title: string;
    detail: string;
    targetId?: bigint;
    targetHeroId?: number;
    targetAvatarPath?: string;
    iconPath?: string;
    iconKey?: string;
    spanId?: string | null;
    damageDealt?: number;
    effectiveDamageDealt?: number;
    damageTaken?: number;
    healAmount?: number;
    goldDelta?: number;
    transferAmount?: number;
    diceValues?: number[];
    cardId?: number;
    skillId?: number;
    relicId?: number;
    buffId?: number;
    landType?: number;
  }): void {
    const targetId = opts.targetId ?? 0n;
    let targetHeroId = opts.targetHeroId ?? 0;
    let targetAvatarPath = opts.targetAvatarPath ?? '';
    if (targetId !== 0n && targetHeroId === 0) {
      const m = this.monsters.get(idKey(targetId));
      if (m) {
        targetHeroId = m.heroId;
        if (!targetAvatarPath) targetAvatarPath = m.imagePath;
      }
    }

    if (this.activeTurnSpan && opts.frame.index > this.activeTurnSpan.endFrame) {
      this.activeTurnSpan.endFrame = opts.frame.index;
    }
    if (this.activeSubSpan && opts.frame.index > this.activeSubSpan.span.endFrame) {
      this.activeSubSpan.span.endFrame = opts.frame.index;
    }

    const seg = this.ensureRound(opts.round, opts.frame.index);
    if (!opts.isRoutine) seg.eventCount++;

    const ev: TimelineFrameEventPayload = {
      id: this.nextEventId++,
      frameIndex: opts.frame.index,
      cmdId: opts.frame.cmdId,
      messageName: this.protocol.messageName(opts.frame.cmdId),
      round: opts.round,
      lane: opts.lane,
      playerId: toJsonId(opts.playerId),
      playerName: opts.playerId !== 0n ? this.entityName(opts.playerId) : '系统',
      targetId: toJsonId(targetId),
      targetName: targetId !== 0n ? this.entityName(targetId) : '',
      targetHeroId,
      targetAvatar: targetAvatarPath,
      category: opts.category,
      isRoutine: opts.isRoutine,
      title: opts.title,
      detail: opts.detail,
      icon: opts.iconPath ?? '',
      iconKey: opts.iconKey ?? '',
      spanId: opts.spanId ?? null,
      damageDealt: opts.damageDealt ?? 0,
      effectiveDamageDealt: opts.effectiveDamageDealt ?? 0,
      damageTaken: opts.damageTaken ?? 0,
      healAmount: opts.healAmount ?? 0,
      goldDelta: opts.goldDelta ?? 0,
      transferAmount: opts.transferAmount ?? 0,
      diceValues: opts.diceValues ?? [],
      cardId: opts.cardId ?? 0,
      skillId: opts.skillId ?? 0,
      relicId: opts.relicId ?? 0,
      buffId: opts.buffId ?? 0,
      landType: opts.landType ?? 0,
    };
    this.timeline.events.push(ev);
  }

  private laneOf(playerId: bigint): string {
    return this.playerIds.has(idKey(playerId)) ? 'player' : 'system';
  }

  private entityName(id: bigint): string {
    if (id === 0n) return '系统';
    const k = idKey(id);
    const p = this.playerNames.get(k);
    if (p !== undefined) return p;
    const m = this.monsters.get(k);
    if (m !== undefined) return m.name;
    return `单位 ${id.toString()}`;
  }

  private cardImage(cardId: number): string {
    if (cardId <= 0) return '';
    const path = this.assets.named(...this.config.cardAssets(cardId));
    return path.length > 0 ? path : this.assets.card(cardId);
  }

  private describeCause(causeSource: string, causeId: bigint): string {
    switch (causeSource) {
      case 'battle':
        return '战斗交锋';
      case 'skill':
        return causeId > 0n ? `技能《${this.config.skill(Number(causeId))}》` : '角色技能';
      case 'card':
        return causeId > 0n ? `卡牌《${this.config.card(Number(causeId))}》` : '效果卡牌';
      case 'shop_buy':
        return '商店交易';
      case 'shop_open':
        return '打开商店';
      case 'heroBuff': {
        if (causeId > 0n) {
          const buffId = this.buffByUniqueId.get(idKey(causeId));
          if (buffId && buffId > 0) return `状态《${this.config.buff(buffId)}》`;
          return '角色状态';
        }
        return '角色 Buff';
      }
      case 'landBuff':
        return '地块效果';
      case 'land':
        return causeId > 0n ? this.config.land(Number(causeId)) : '地块触发';
      case 'event':
        return causeId > 0n ? `事件《${this.config.card(Number(causeId))}》` : '随机事件';
      case 'destiny':
        return '命运事件';
      case 'divination':
        return '占卜事件';
      case 'map_event':
        return causeId > 0n ? `地图事件《${this.config.card(Number(causeId))}》` : '地图事件';
      case 'bomb_die':
        return '炸弹引爆';
      case 'round_award':
        return '回合奖励';
      case 'round_end':
        return '回合结算';
      case 'select_relic':
        return '筹码效果';
      case 'mission':
        return '任务奖励';
      case 'bounty_kill':
        return '击杀悬赏';
      case 'bounty_defend':
        return '防卫赏金';
      case 'building':
        return '建筑效果';
      default:
        return '';
    }
  }
}
