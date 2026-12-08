import type { AssetLocator } from '../assetLocator';
import type { ConfigCatalog } from '../configCatalog';
import { cleanNickname } from '../nickSanitizer';
import {
  idKey,
  pBig,
  pBool,
  pGet,
  pInt,
  pItems,
  pObj,
  pText,
  toJsonId,
  type ProtoMapEntry,
  type ProtoObj,
} from '../protoContext';
import {
  COIN_HAMMER_ID,
  evaluateRelicAtkBonus,
  FLASHLIGHT_ID,
  KNIFE_BASIC_ID,
  KNIFE_SHARP_ID,
  type RelicAtkBonusEvaluation,
} from '../relicAtkBonus';
import type {
  DamageSourceBreakdown,
  PerformancePointPayload,
  PlayerPerformancePayload,
  PlayerSummaryPayload,
  ProtocolFrameRaw,
} from '../types';
import {
  localizeDefeat,
  localizeFinalStatus,
  localizePveClearWinner,
  localizePveDefeatWinner,
  localizeResult,
  localizeVictory,
  localizeWinner,
  localizeWinnerLabel,
} from './localization';

export const FINISH_ACHIEVE_TYPE_TOTAL_DIE = 4;
export const SHARED_HP_BUFF_LION = 10131102;
export const SHARED_HP_BUFF_PLATFORM = 10141201;
export const SKILL_HANNAH_TRANSFER = 30512;

export interface SettlementDeaths {
  hasData: boolean;
  total: number;
  byPlayer: Map<string, number>;
}

export interface SettlementPlayerStats {
  totalDamage: number;
  totalInjured: number;
  killCount: number;
  treatmentScore: number;
  movePoint: number;
  pveTransferGold: number;
  totalDie: number;
  finalKillBoss: boolean;
  relics: number[];
}

export interface InternalPlayerSummary {
  id: bigint;
  payload: PlayerSummaryPayload;
}

export function makeDamageBreakdown(
  battle = 0,
  skill = 0,
  card = 0,
  landEvent = 0,
  other = 0,
): DamageSourceBreakdown {
  return {
    battle,
    skill,
    card,
    landEvent,
    other,
    total: battle + skill + card + landEvent + other,
  };
}

export function readSettlementDeaths(finish: ProtoObj | null): SettlementDeaths {
  const byPlayer = new Map<string, number>();
  let hasData = false;

  for (const entry of pItems<ProtoMapEntry>(pGet(finish, 'NewAchieve'))) {
    const pid = pBig(entry, 'Key');
    if (pid <= 0n) continue;
    hasData = true;
    byPlayer.set(idKey(pid), pInt(pObj(entry, 'Value'), 'TotalDie'));
  }

  if (!hasData) {
    for (const entry of pItems<ProtoObj>(pGet(finish, 'Achieve'))) {
      if (pInt(entry, 'Type') !== FINISH_ACHIEVE_TYPE_TOTAL_DIE) continue;
      const pid = pBig(entry, 'PlayerId');
      if (pid <= 0n) continue;
      hasData = true;
      const k = idKey(pid);
      byPlayer.set(k, (byPlayer.get(k) ?? 0) + pInt(entry, 'Value'));
    }
  }

  let total = 0;
  for (const v of byPlayer.values()) total += v;
  return { hasData, total, byPlayer };
}

export function readSettlementPlayerStats(finish: ProtoObj | null): Map<string, SettlementPlayerStats> {
  const result = new Map<string, SettlementPlayerStats>();
  for (const entry of pItems<ProtoMapEntry>(pGet(finish, 'NewAchieve'))) {
    const pid = pBig(entry, 'Key');
    if (pid <= 0n) continue;
    const value = pObj(entry, 'Value');
    if (!value) continue;
    const relics = pItems<number | bigint>(pGet(value, 'Relics'))
      .map((x) => Number(x))
      .filter((id) => id > 0);
    result.set(idKey(pid), {
      totalDamage: pInt(value, 'TotalDamage'),
      totalInjured: pInt(value, 'TotalInjured'),
      killCount: pInt(value, 'KillCount'),
      treatmentScore: pInt(value, 'TreatmentScore'),
      movePoint: pInt(value, 'MovePoint'),
      pveTransferGold: pInt(value, 'PveTransferGold'),
      totalDie: pInt(value, 'TotalDie'),
      finalKillBoss: pBool(value, 'FinalKillBoss'),
      relics,
    });
  }
  return result;
}

export function readCondKills(cond: ProtoObj | null): number {
  if (!cond) return 0;
  const total = pInt(cond, 'KillCount');
  const parts =
    pInt(cond, 'KillPveMonster') + pInt(cond, 'KillThief') + pInt(cond, 'KillPvpMonster');
  return Math.max(total, parts);
}

export function readCondDeaths(cond: ProtoObj | null): number {
  if (!cond) return 0;
  return Math.max(pInt(cond, 'TotalDie'), pInt(cond, 'SelfDie'));
}

export function readHeroPanelAttack(hero: ProtoObj | null): number {
  if (!hero) return 0;
  let total = pInt(hero, 'Attack');
  for (const entry of pItems<ProtoMapEntry>(pGet(hero, 'AdditionAttrs'))) {
    total += pInt(pObj(entry, 'Value'), 'Attack');
  }
  return Math.max(0, total);
}

export function readHeroPanelDefense(hero: ProtoObj | null): number {
  if (!hero) return 0;
  let total = pInt(hero, 'Defense');
  for (const entry of pItems<ProtoMapEntry>(pGet(hero, 'AdditionAttrs'))) {
    total += pInt(pObj(entry, 'Value'), 'Defense');
  }
  return Math.max(0, total);
}

export function evaluateHeroAttack(hero: ProtoObj | null): RelicAtkBonusEvaluation {
  if (!hero) {
    return { baseAttack: 0, bonusAttack: 0, totalAttack: 0, items: [] };
  }

  const baseAttack = readHeroPanelAttack(hero);
  let hasCoinHammer = false;
  let hasFlashlight = false;
  let hasKnifeBasic = false;
  let hasKnifeSharp = false;

  for (const entry of pItems<ProtoMapEntry>(pGet(hero, 'SelectRelics'))) {
    if (!pBool(entry, 'Value')) continue;
    switch (pInt(entry, 'Key')) {
      case COIN_HAMMER_ID:
        hasCoinHammer = true;
        break;
      case FLASHLIGHT_ID:
        hasFlashlight = true;
        break;
      case KNIFE_BASIC_ID:
        hasKnifeBasic = true;
        break;
      case KNIFE_SHARP_ID:
        hasKnifeSharp = true;
        break;
    }
  }

  return evaluateRelicAtkBonus(baseAttack, {
    hasCoinHammer,
    hasFlashlight,
    hasKnifeBasic,
    hasKnifeSharp,
    gold: pInt(hero, 'Gold'),
    cureLayers: pInt(hero, 'CureNum'),
    salaryLayers: pInt(hero, 'SalaryNum'),
    hp: pInt(hero, 'Hp'),
    maxHp: pInt(hero, 'MaxHp'),
  });
}

export function resolveMatchOutcome(
  initialRoom: ProtoObj,
  finalRoom: ProtoObj | null,
  finish: ProtoObj | null,
  players: InternalPlayerSummary[],
  config: ConfigCatalog,
): { resultText: string; winnerText: string } {
  const lang = config.language;
  if (!finish) {
    return { resultText: localizeResult(lang, 0n), winnerText: localizeWinner(lang, 0n) };
  }

  const winner = pBig(finish, 'Winer');
  if (winner > 0n) {
    const directPlayer = players.find((p) => p.id === winner);
    if (directPlayer) {
      const label =
        directPlayer.payload.nickname === directPlayer.id.toString()
          ? directPlayer.id.toString()
          : `${directPlayer.payload.nickname} (${directPlayer.id.toString()})`;
      return {
        resultText: localizeVictory(lang),
        winnerText: localizeWinnerLabel(lang, label),
      };
    }
  }

  let mapType = pInt(initialRoom, 'MapType');
  if (mapType === 0) mapType = pInt(finish, 'MapType');
  let mapTypeText = pText(initialRoom, 'MapType');
  if (!mapTypeText) mapTypeText = pText(finish, 'MapType');

  const isPve =
    [4, 5, 6, 8, 12, 13, 14].includes(mapType) ||
    mapTypeText.toLowerCase().includes('pve') ||
    mapTypeText.toLowerCase().includes('trial');

  if (isPve) {
    return winner > 0n
      ? { resultText: localizeVictory(lang), winnerText: localizePveClearWinner(lang) }
      : { resultText: localizeDefeat(lang), winnerText: localizePveDefeatWinner(lang) };
  }

  const playerTeams = new Map<string, bigint>();
  for (const room of [initialRoom, finalRoom]) {
    if (!room) continue;
    for (const p of pItems<ProtoObj>(pGet(room, 'Players'))) {
      const pid = pBig(p, 'Id');
      const teamId = pBig(pObj(p, 'Hero'), 'TeamId');
      if (pid > 0n && teamId > 0n) playerTeams.set(idKey(pid), teamId);
    }
  }

  const rankOneIds = new Set<string>();
  for (const entry of pItems<ProtoMapEntry>(pGet(finish, 'Rank'))) {
    if (pInt(entry, 'Value') === 1) {
      const pid = pBig(entry, 'Key');
      if (pid > 0n) rankOneIds.add(idKey(pid));
    }
  }

  let winPlayers: InternalPlayerSummary[] = [];
  if (winner > 0n) {
    winPlayers = players.filter((p) => (playerTeams.get(idKey(p.id)) ?? 0n) === winner);
  }
  if (winPlayers.length === 0 && rankOneIds.size > 0) {
    winPlayers = players.filter((p) => rankOneIds.has(idKey(p.id)));
  }

  if (winPlayers.length > 0) {
    const names = winPlayers.map((p) => p.payload.nickname).join(' · ');
    return {
      resultText: localizeVictory(lang),
      winnerText: localizeWinnerLabel(lang, names),
    };
  }

  return {
    resultText: localizeResult(lang, winner),
    winnerText: localizeWinner(lang, winner),
  };
}

export function fillPlayers(
  initialRoom: ProtoObj,
  finalRoom: ProtoObj | null,
  settlementStats: Map<string, SettlementPlayerStats>,
  config: ConfigCatalog,
  assets: AssetLocator,
): InternalPlayerSummary[] {
  const finalPlayers = new Map<string, ProtoObj>();
  for (const p of pItems<ProtoObj>(pGet(finalRoom, 'Players'))) {
    finalPlayers.set(idKey(pBig(p, 'Id')), p);
  }

  const players: InternalPlayerSummary[] = [];
  for (const player of pItems<ProtoObj>(pGet(initialRoom, 'Players'))) {
    const id = pBig(player, 'Id');
    const pKey = idKey(id);
    const initialHero = pObj(player, 'Hero');
    const heroId = pInt(initialHero, 'HeroId');
    const finalPlayer = finalPlayers.get(pKey) ?? null;
    const finalHero = pObj(finalPlayer, 'Hero');
    const cond = pObj(finalHero, 'Cond');
    const finalIsBot = pBool(finalPlayer, 'IsBot');
    const hp = pInt(finalHero, 'Hp');
    const maxHp = pInt(finalHero, 'MaxHp');
    const cleanNick = cleanNickname(pText(player, 'Nick'));

    const summary: PlayerSummaryPayload = {
      id: toJsonId(id),
      nickname: cleanNick.length > 0 ? cleanNick : id.toString(),
      slot: pInt(player, 'Slot'),
      accountLevel: pInt(player, 'Level'),
      heroId,
      heroName: config.character(heroId),
      avatar: assets.character(heroId, config.characterAssets(heroId)),
      finalStatus: localizeFinalStatus(config.language, finalHero === null, finalIsBot, hp),
      hp,
      maxHp,
      hpText: maxHp > 0 ? `${hp} / ${maxHp}` : '—',
      gold: pInt(finalHero, 'Gold'),
      attack: readHeroPanelAttack(finalHero),
      defense: readHeroPanelDefense(finalHero),
      damage: pInt(cond, 'TotalDamage'),
      effectiveDamage: 0,
      injured: pInt(cond, 'TotalInjured'),
      damageTakenSources: makeDamageBreakdown(),
      kills: readCondKills(cond),
      deaths: readCondDeaths(cond),
      healing: pInt(cond, 'TreatmentScore'),
      movePoints: pInt(cond, 'MovePoint'),
      usedCards: pInt(cond, 'UseCard'),
      usedSkills: pInt(cond, 'UseSkill'),
      transferGold: pInt(cond, 'TransferGold'),
      receivedTransferGold: 0,
      boughtRelics: pInt(finalHero, 'BuyRelicNum'),
      finalBossKill: pBool(cond, 'FinalKillBoss'),
      selectedRelicCount: 0,
      selectedRelicsText: '—',
      selectedRelics: [],
    };

    const s = settlementStats.get(pKey);
    if (s) {
      summary.damage = Math.max(summary.damage, s.totalDamage);
      summary.injured = Math.max(summary.injured, s.totalInjured);
      summary.kills = Math.max(summary.kills, s.killCount);
      summary.deaths = Math.max(summary.deaths, s.totalDie);
      summary.healing = Math.max(summary.healing, s.treatmentScore);
      summary.movePoints = Math.max(summary.movePoints, s.movePoint);
      summary.transferGold = Math.max(summary.transferGold, s.pveTransferGold);
      summary.finalBossKill = summary.finalBossKill || s.finalKillBoss;
    }

    players.push({ id, payload: summary });
  }

  return players;
}

interface EndedBattleInfo {
  attackerId: bigint;
  defenderId: bigint;
  attackerChainAttacker: bigint;
  attackerChainDamage: number;
  attackerChainConsumed: boolean;
  defenderChainAttacker: bigint;
  defenderChainDamage: number;
  defenderChainConsumed: boolean;
}

interface RoundBucket {
  effectiveDamage: number;
  receivedTransfer: number;
  takenBattle: number;
  takenSkill: number;
  takenCard: number;
  takenLandEvent: number;
  takenOther: number;
}

export class ReplayFrameMetricsAccumulator {
  private readonly playerIds: Set<string>;
  private readonly endedBattles = new Map<string, EndedBattleInfo>();
  private readonly byPlayerRound = new Map<string, Map<number, RoundBucket>>();
  private readonly buffByUniqueId = new Map<string, number>();

  constructor(playerIds: bigint[]) {
    this.playerIds = new Set(playerIds.map(idKey));
    for (const key of this.playerIds) {
      this.byPlayerRound.set(key, new Map());
    }
  }

  seedRoom(room: ProtoObj | null): void {
    if (!room) return;
    for (const player of pItems<ProtoObj>(pGet(room, 'Players'))) {
      this.registerHeroBuffs(pObj(player, 'Hero'));
    }
    for (const monster of pItems<ProtoObj>(pGet(room, 'Monsters'))) {
      this.registerHeroBuffs(pObj(monster, 'Hero'));
    }
  }

  recordMonsterRefresh(monsterRefreshMsg: ProtoObj | null): void {
    if (!monsterRefreshMsg) return;
    const monster = pObj(monsterRefreshMsg, 'Monster');
    this.registerHeroBuffs(pObj(monster, 'Hero'));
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

  private isSharedHpMirror(causeSource: string, causeId: bigint): boolean {
    if (causeSource !== 'HeroBuff' && causeSource !== 'heroBuff') return false;
    if (causeId <= 0n) return false;
    const buffId = this.buffByUniqueId.get(idKey(causeId));
    return buffId === SHARED_HP_BUFF_LION || buffId === SHARED_HP_BUFF_PLATFORM;
  }

  recordBattle(battleMessage: ProtoObj): void {
    const battle = pObj(battleMessage, 'Battle');
    if (!battle || !pBool(battle, 'IsEnd')) return;
    const battleId = pBig(battle, 'BattleId');
    if (battleId === 0n) return;

    const atk = pObj(battle, 'Attacker');
    const def = pObj(battle, 'Defender');
    this.endedBattles.set(idKey(battleId), {
      attackerId: pBig(atk, 'PlayerId'),
      defenderId: pBig(def, 'PlayerId'),
      attackerChainAttacker: pBig(atk, 'ChainAttacker'),
      attackerChainDamage: pInt(atk, 'ChainAttackDamage'),
      attackerChainConsumed: false,
      defenderChainAttacker: pBig(def, 'ChainAttacker'),
      defenderChainDamage: pInt(def, 'ChainAttackDamage'),
      defenderChainConsumed: false,
    });
  }

  recordAttrMessage(cmdId: number, decoded: ProtoObj, round: number): void {
    if (cmdId === 1040) {
      this.processUpdateHeroAttr(decoded, round);
      return;
    }
    if (cmdId === 1096) {
      for (const entry of pItems<ProtoMapEntry>(pGet(decoded, 'EffectData'))) {
        const moveEffect = pObj(entry, 'Value');
        for (const attrMsg of pItems<ProtoObj>(pGet(moveEffect, 'Effects'))) {
          this.processUpdateHeroAttr(attrMsg, round);
        }
      }
    }
  }

  sumRange(
    playerId: bigint,
    exclusiveStartRound: number,
    inclusiveEndRound: number,
  ): {
    effectiveDamage: number;
    receivedTransfer: number;
    battle: number;
    skill: number;
    card: number;
    landEvent: number;
    other: number;
  } {
    const rounds = this.byPlayerRound.get(idKey(playerId));
    if (!rounds) {
      return { effectiveDamage: 0, receivedTransfer: 0, battle: 0, skill: 0, card: 0, landEvent: 0, other: 0 };
    }
    let effectiveDamage = 0;
    let receivedTransfer = 0;
    let battle = 0;
    let skill = 0;
    let card = 0;
    let landEvent = 0;
    let other = 0;

    for (const [round, bucket] of rounds.entries()) {
      if (round <= exclusiveStartRound || round > inclusiveEndRound) continue;
      effectiveDamage += bucket.effectiveDamage;
      receivedTransfer += bucket.receivedTransfer;
      battle += bucket.takenBattle;
      skill += bucket.takenSkill;
      card += bucket.takenCard;
      landEvent += bucket.takenLandEvent;
      other += bucket.takenOther;
    }

    return { effectiveDamage, receivedTransfer, battle, skill, card, landEvent, other };
  }

  sumAll(playerId: bigint) {
    return this.sumRange(playerId, Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
  }

  private bucketOf(playerId: bigint, round: number): RoundBucket {
    const pKey = idKey(playerId);
    let rounds = this.byPlayerRound.get(pKey);
    if (!rounds) {
      rounds = new Map();
      this.byPlayerRound.set(pKey, rounds);
    }
    let bucket = rounds.get(round);
    if (!bucket) {
      bucket = {
        effectiveDamage: 0,
        receivedTransfer: 0,
        takenBattle: 0,
        takenSkill: 0,
        takenCard: 0,
        takenLandEvent: 0,
        takenOther: 0,
      };
      rounds.set(round, bucket);
    }
    return bucket;
  }

  private processUpdateHeroAttr(msg: ProtoObj, round: number): void {
    const actorId = pBig(msg, 'PlayerId');
    const cause = pObj(msg, 'Cause');
    const causeSource = pText(cause, 'S');
    const causeId = pBig(cause, 'Id');
    const effectDatas = pItems<ProtoObj>(pGet(msg, 'EffectDatas'));

    for (const eff of effectDatas) {
      const buffChange = pObj(eff, 'Buff');
      if (buffChange) this.registerBuffChange(buffChange);
    }

    const isSharedHpMirror = this.isSharedHpMirror(causeSource, causeId);

    for (const eff of effectDatas) {
      const effPlayerId = pBig(eff, 'PlayerId');

      const gold = pObj(eff, 'Gold');
      if (gold) {
        const changeGold = pInt(gold, 'ChangeGold');
        const goldTarget = pBig(gold, 'PlayerId');
        const receiverId = goldTarget !== 0n ? goldTarget : effPlayerId;
        const isShopTransfer = causeSource === 'ShopBuy' || causeSource === 'shop_buy';
        const isSkillTransfer =
          (causeSource === 'Skill' || causeSource === 'skill') &&
          causeId === BigInt(SKILL_HANNAH_TRANSFER) &&
          actorId !== 0n &&
          this.playerIds.has(idKey(actorId)) &&
          receiverId !== actorId;

        if (
          (isShopTransfer || isSkillTransfer) &&
          changeGold > 0 &&
          receiverId !== 0n &&
          this.playerIds.has(idKey(receiverId))
        ) {
          this.bucketOf(receiverId, round).receivedTransfer += changeGold;
        }
      }

      const hp = pObj(eff, 'Hp');
      if (!hp) continue;
      const realChangeHp = pInt(hp, 'RealChangeHp');
      if (realChangeHp >= 0) continue;

      const hpTarget = pBig(hp, 'PlayerId');
      const targetId = hpTarget !== 0n ? hpTarget : effPlayerId;
      const rawDamage = -realChangeHp;
      const oriHp = Math.max(0, pInt(hp, 'OriHp'));
      const effectiveDmg = Math.min(rawDamage, oriHp);
      let killerId = pBig(hp, 'Killer');

      if (causeSource === 'Battle') {
        const battle = this.endedBattles.get(idKey(causeId));
        if (battle) {
          if (
            targetId === battle.defenderId &&
            battle.defenderChainAttacker > 0n &&
            !battle.defenderChainConsumed &&
            realChangeHp === battle.defenderChainDamage
          ) {
            killerId = battle.defenderChainAttacker;
            battle.defenderChainConsumed = true;
          } else if (
            targetId === battle.attackerId &&
            battle.attackerChainAttacker > 0n &&
            !battle.attackerChainConsumed &&
            realChangeHp === battle.attackerChainDamage
          ) {
            killerId = battle.attackerChainAttacker;
            battle.attackerChainConsumed = true;
          }
        }
      }

      if (
        !isSharedHpMirror &&
        effectiveDmg > 0 &&
        this.playerIds.has(idKey(killerId)) &&
        targetId !== killerId
      ) {
        this.bucketOf(killerId, round).effectiveDamage += effectiveDmg;
      }

      if (rawDamage > 0 && this.playerIds.has(idKey(targetId))) {
        const bucket = this.bucketOf(targetId, round);
        switch (classifyDamageSource(causeSource, pInt(hp, 'DamageType'))) {
          case 'battle':
            bucket.takenBattle += rawDamage;
            break;
          case 'skill':
            bucket.takenSkill += rawDamage;
            break;
          case 'card':
            bucket.takenCard += rawDamage;
            break;
          case 'landEvent':
            bucket.takenLandEvent += rawDamage;
            break;
          default:
            bucket.takenOther += rawDamage;
            break;
        }
      }
    }
  }
}

function classifyDamageSource(causeSource: string, damageType: number): string {
  switch (causeSource) {
    case 'Battle':
      return 'battle';
    case 'Skill':
      return 'skill';
    case 'Card':
      return 'card';
    case 'Land':
    case 'Event':
    case 'MapEvent':
    case 'Destiny':
    case 'Divination':
      return 'landEvent';
    case 'HeroBuff':
    case 'LandBuff':
    case 'BombDie':
    case 'Building':
    case 'SelectRelic':
      return 'other';
    default:
      switch (damageType) {
        case 7:
          return 'battle';
        case 1:
          return 'skill';
        case 2:
          return 'card';
        case 3:
        case 4:
        case 5:
        case 6:
        case 11:
          return 'landEvent';
        default:
          return 'other';
      }
  }
}

interface PerformanceTotals {
  damage: number;
  transfer: number;
  cards: number;
  earnedGold: number;
  currentGold: number;
  deaths: number;
  kills: number;
}

export function populatePerformancePoints(
  players: InternalPlayerSummary[],
  initialRoom: ProtoObj,
  snapshots: Array<{ frame: ProtocolFrameRaw; value: ProtoObj }>,
  frameMetrics: ReplayFrameMetricsAccumulator,
  performanceByPlayer: Map<string, PlayerPerformancePayload>,
  playerDeathRounds: Map<string, number[]>,
  settlementDeathsByPlayer: Map<string, number>,
): void {
  const initialPlayers = new Map<string, ProtoObj>();
  for (const p of pItems<ProtoObj>(pGet(initialRoom, 'Players'))) {
    initialPlayers.set(idKey(pBig(p, 'Id')), p);
  }
  const lastSnapshotFrame = snapshots.length > 0 ? snapshots[snapshots.length - 1]!.frame.index : -1;

  for (const player of players) {
    const pKey = idKey(player.id);
    const baseline = initialPlayers.get(pKey) ?? null;
    const initialHero = pObj(baseline, 'Hero');
    const initialCond = pObj(initialHero, 'Cond');

    const rounds = new Map<number, PerformanceTotals>();
    const boundaryHeroes = new Map<number, ProtoObj | null>();
    const roundStartHeroes = new Map<number, ProtoObj | null>();
    const ownTurnHeroes = new Map<number, ProtoObj | null>();

    for (const { frame, value } of snapshots) {
      const room = pObj(value, 'Room');
      const actorId = pBig(value, 'PlayerId');
      const roomRound = pInt(room, 'Round');
      const snapshotPlayer =
        pItems<ProtoObj>(pGet(room, 'Players')).find((x) => pBig(x, 'Id') === player.id) ?? null;
      const hero = pObj(snapshotPlayer, 'Hero');
      if (!hero) continue;
      const cond = pObj(hero, 'Cond');

      if (roomRound >= 1) {
        if (!roundStartHeroes.has(roomRound)) {
          roundStartHeroes.set(roomRound, hero);
        }
        if (actorId === player.id && !ownTurnHeroes.has(roomRound)) {
          ownTurnHeroes.set(roomRound, hero);
        }
      }

      const round = Math.max(0, roomRound - (frame.index === lastSnapshotFrame ? 0 : 1));
      if (!rounds.has(round) || frame.index === lastSnapshotFrame) {
        rounds.set(round, {
          damage: pInt(cond, 'TotalDamage'),
          transfer: pInt(cond, 'TransferGold'),
          cards: pInt(cond, 'UseCard'),
          earnedGold: pInt(cond, 'Gold'),
          currentGold: pInt(hero, 'Gold'),
          deaths: readCondDeaths(cond),
          kills: readCondKills(cond),
        });
        boundaryHeroes.set(round, hero);
      }
    }

    let damage = pInt(initialCond, 'TotalDamage');
    let transfer = pInt(initialCond, 'TransferGold');
    let cards = pInt(initialCond, 'UseCard');
    let earnedGold = pInt(initialCond, 'Gold');
    let currentGold = pInt(initialHero, 'Gold');
    let deaths = readCondDeaths(initialCond);
    let kills = readCondKills(initialCond);

    let effectiveDamageTotal = 0;
    let receivedTransferTotal = 0;
    let takenBattle = 0;
    let takenSkill = 0;
    let takenCard = 0;
    let takenLandEvent = 0;
    let takenOther = 0;

    const deathRounds = playerDeathRounds.get(pKey);
    const settlementDeaths = settlementDeathsByPlayer.get(pKey) ?? 0;

    const roundKeys = [...rounds.keys()].sort((a, b) => a - b);
    const points: PerformancePointPayload[] = [];
    let previousRound = 0;

    for (let i = 0; i < roundKeys.length; i++) {
      const round = roundKeys[i]!;
      const totals = rounds.get(round)!;
      const isLastPoint = i === roundKeys.length - 1;

      let effectiveDelta = 0;
      let receivedDelta = 0;
      let deltaBattle = 0;
      let deltaSkill = 0;
      let deltaCard = 0;
      let deltaLandEvent = 0;
      let deltaOther = 0;

      if (round > 0) {
        const range = frameMetrics.sumRange(
          player.id,
          previousRound,
          isLastPoint ? Number.MAX_SAFE_INTEGER : round,
        );
        effectiveDelta = range.effectiveDamage;
        receivedDelta = range.receivedTransfer;
        deltaBattle = range.battle;
        deltaSkill = range.skill;
        deltaCard = range.card;
        deltaLandEvent = range.landEvent;
        deltaOther = range.other;
        previousRound = round;
      }

      effectiveDamageTotal += effectiveDelta;
      receivedTransferTotal += receivedDelta;
      takenBattle += deltaBattle;
      takenSkill += deltaSkill;
      takenCard += deltaCard;
      takenLandEvent += deltaLandEvent;
      takenOther += deltaOther;

      const attackHero =
        round === 0
          ? initialHero
          : (ownTurnHeroes.get(round) ??
            roundStartHeroes.get(round) ??
            boundaryHeroes.get(round) ??
            null);
      const attackEval = evaluateHeroAttack(attackHero);

      const eventDeaths =
        deathRounds && deathRounds.length > 0
          ? deathRounds.filter((dr) => dr <= round || isLastPoint).length
          : 0;
      let pointDeaths = Math.max(totals.deaths, eventDeaths);
      if (isLastPoint) pointDeaths = Math.max(pointDeaths, settlementDeaths);
      const pointKills = isLastPoint ? Math.max(totals.kills, player.payload.kills) : totals.kills;
      const pointDamage = isLastPoint ? Math.max(totals.damage, player.payload.damage) : totals.damage;
      const pointTransfer = isLastPoint
        ? Math.max(totals.transfer, player.payload.transferGold)
        : totals.transfer;

      const deltaSources = makeDamageBreakdown(
        deltaBattle,
        deltaSkill,
        deltaCard,
        deltaLandEvent,
        deltaOther,
      );
      const totalSources = makeDamageBreakdown(
        takenBattle,
        takenSkill,
        takenCard,
        takenLandEvent,
        takenOther,
      );

      points.push({
        round,
        damage: pointDamage,
        effectiveDamage: effectiveDamageTotal,
        transfer: pointTransfer,
        receivedTransfer: receivedTransferTotal,
        cards: totals.cards,
        earnedGold: totals.earnedGold,
        currentGold: totals.currentGold,
        attack: attackEval.totalAttack,
        baseAttack: attackEval.baseAttack,
        relicAttackBonus: attackEval.bonusAttack,
        attackBonusItems: attackEval.items,
        damageTaken: totalSources.total,
        damageTakenSources: totalSources,
        deaths: pointDeaths,
        kills: pointKills,
        damageDelta: pointDamage - damage,
        effectiveDamageDelta: effectiveDelta,
        transferDelta: pointTransfer - transfer,
        receivedTransferDelta: receivedDelta,
        cardsDelta: totals.cards - cards,
        earnedGoldDelta: totals.earnedGold - earnedGold,
        currentGoldDelta: totals.currentGold - currentGold,
        damageTakenDelta: deltaSources.total,
        damageTakenDeltaSources: deltaSources,
        deathsDelta: pointDeaths - deaths,
        killsDelta: pointKills - kills,
      });

      damage = pointDamage;
      transfer = pointTransfer;
      cards = totals.cards;
      earnedGold = totals.earnedGold;
      currentGold = totals.currentGold;
      deaths = pointDeaths;
      kills = pointKills;
    }

    const perf = performanceByPlayer.get(pKey);
    if (perf) {
      perf.points.push(...points);
    }

    const all = frameMetrics.sumAll(player.id);
    player.payload.effectiveDamage = all.effectiveDamage;
    player.payload.receivedTransferGold = all.receivedTransfer;
    player.payload.deaths = Math.max(player.payload.deaths, deaths);
    player.payload.damageTakenSources = makeDamageBreakdown(
      all.battle,
      all.skill,
      all.card,
      all.landEvent,
      all.other,
    );
  }
}
