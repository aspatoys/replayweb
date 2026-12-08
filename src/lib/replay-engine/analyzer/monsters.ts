import type { AssetLocator } from '../assetLocator';
import type { ConfigCatalog } from '../configCatalog';
import {
  idKey,
  pBig,
  pGet,
  pInt,
  pItems,
  pObj,
  pText,
  toJsonId,
  type ProtoMapEntry,
  type ProtoObj,
} from '../protoContext';
import type { MonsterRecordPayload, MonsterTileStepPayload, ProtocolFrameRaw, StatItemPayload } from '../types';
import { monsterStatusText } from './localization';

export const MONSTER_TILE_LAND_TYPE = 19;

export interface InternalMonsterRecord {
  id: bigint;
  heroId: number;
  monsterName: string;
  imagePath: string;
  monsterIndex: number;
  spawnFrameIndex: number;
  spawnRound: number;
  spawnNodeId: number;
  spawnLandType: number;
  spawnedByMonsterTile: boolean;
  hp: number;
  maxHp: number;
  attack: number;
  defense: number;
  lastFrameIndex: number;
  lastRound: number;
  lastNodeId: number;
  deathFrameIndex: number | null;
  deathRound: number | null;
  killerId: bigint;
  killerName: string;
  status: string;
  statusKey: string;
}

export interface InternalMonsterTileStep {
  frameIndex: number;
  round: number;
  playerId: bigint;
  playerName: string;
  nodeId: number;
  monsterIds: bigint[];
}

export function playerNameOf(players: Map<string, string>, id: bigint): string {
  if (id === 0n) return '系统';
  return players.get(idKey(id)) ?? `实体 ${id.toString()}`;
}

export function readLandTypes(room: ProtoObj | null, target: Map<number, number>): void {
  if (!room) return;
  for (const land of pItems<ProtoMapEntry>(pGet(room, 'Lands'))) {
    const nodeId = pInt(land, 'Key');
    const val = pObj(land, 'Value');
    target.set(nodeId, pInt(val, 'LandType'));
  }
}

export function seedPlayerNodes(room: ProtoObj | null, target: Map<string, number>): void {
  if (!room) return;
  for (const player of pItems<ProtoObj>(pGet(room, 'Players'))) {
    const id = pBig(player, 'Id');
    const nodeId = pInt(pObj(player, 'Hero'), 'NodeId');
    if (id !== 0n) target.set(idKey(id), nodeId);
  }
}

export function trackMonsterTileSteps(
  room: ProtoObj | null,
  frameIndex: number,
  round: number,
  landTypes: Map<number, number>,
  lastPlayerNodes: Map<string, number>,
  playerNames: Map<string, string>,
): InternalMonsterTileStep[] {
  const steps: InternalMonsterTileStep[] = [];
  if (!room) return steps;

  for (const player of pItems<ProtoObj>(pGet(room, 'Players'))) {
    const id = pBig(player, 'Id');
    const nodeId = pInt(pObj(player, 'Hero'), 'NodeId');
    if (id === 0n) continue;

    const key = idKey(id);
    const prevNode = lastPlayerNodes.get(key);
    if (
      prevNode !== undefined &&
      prevNode !== nodeId &&
      (landTypes.get(nodeId) ?? 0) === MONSTER_TILE_LAND_TYPE
    ) {
      steps.push({
        frameIndex,
        round,
        playerId: id,
        playerName: playerNameOf(playerNames, id),
        nodeId,
        monsterIds: [],
      });
    }
    lastPlayerNodes.set(key, nodeId);
  }
  return steps;
}

export function trackMonsters(
  room: ProtoObj | null,
  frameIndex: number,
  round: number,
  landTypes: Map<number, number>,
  monsters: Map<string, InternalMonsterRecord>,
  monsterList: InternalMonsterRecord[],
  config: ConfigCatalog,
  assets: AssetLocator,
): InternalMonsterRecord[] {
  const spawned: InternalMonsterRecord[] = [];
  if (!room) return spawned;

  for (const monster of pItems<ProtoObj>(pGet(room, 'Monsters'))) {
    const id = pBig(monster, 'Id');
    if (id === 0n) continue;
    const hero = pObj(monster, 'Hero');
    const heroId = pInt(hero, 'HeroId');
    const nodeId = pInt(hero, 'NodeId');
    const hp = pInt(hero, 'Hp');
    const maxHp = pInt(hero, 'MaxHp');
    const attack = pInt(hero, 'Attack');
    const defense = pInt(hero, 'Defense');
    const index = pInt(hero, 'MonsterIndex');

    const key = idKey(id);
    let record = monsters.get(key);
    if (!record) {
      record = {
        id,
        heroId,
        monsterName: config.monster(heroId),
        imagePath: assets.monster(heroId, config.monsterAssets(heroId)),
        monsterIndex: index,
        spawnFrameIndex: frameIndex,
        spawnRound: round,
        spawnNodeId: nodeId,
        spawnLandType: landTypes.get(nodeId) ?? 0,
        spawnedByMonsterTile: false,
        hp,
        maxHp,
        attack,
        defense,
        lastFrameIndex: frameIndex,
        lastRound: round,
        lastNodeId: nodeId,
        deathFrameIndex: null,
        deathRound: null,
        killerId: 0n,
        killerName: '',
        status: '存活至结算',
        statusKey: 'alive',
      };
      monsters.set(key, record);
      monsterList.push(record);
      spawned.push(record);
    }

    record.monsterIndex = index;
    record.hp = hp;
    record.maxHp = maxHp;
    record.attack = attack;
    record.defense = defense;
    record.lastFrameIndex = frameIndex;
    record.lastRound = round;
    record.lastNodeId = nodeId;
  }

  return spawned;
}

export function attributeTileSpawns(
  steps: InternalMonsterTileStep[],
  spawned: InternalMonsterRecord[],
  currentPlayer: bigint,
  targetSteps: InternalMonsterTileStep[],
): void {
  if (steps.length === 0 || spawned.length === 0) return;
  const target = steps.find((s) => s.playerId === currentPlayer) ?? steps[0]!;
  for (const monster of spawned) {
    target.monsterIds.push(monster.id);
    monster.spawnedByMonsterTile = true;
  }
  targetSteps.push(target);
}

export function finalizeMonsters(
  monsterList: InternalMonsterRecord[],
  finalFrameIndex: number,
  config: ConfigCatalog,
): InternalMonsterRecord[] {
  const lang = config.language;
  for (const record of monsterList) {
    if (record.deathFrameIndex !== null) {
      record.statusKey = 'defeated';
      record.status = monsterStatusText(lang, 'defeated');
    } else if (record.spawnFrameIndex < 0) {
      record.statusKey = 'defeated';
      record.status = monsterStatusText(lang, 'deathOnly');
      record.deathFrameIndex = finalFrameIndex >= 0 ? finalFrameIndex : null;
    } else if (finalFrameIndex < 0) {
      record.statusKey = 'left';
      record.status = monsterStatusText(lang, 'left');
    } else if (record.lastFrameIndex === finalFrameIndex) {
      record.statusKey = 'alive';
      record.status = monsterStatusText(lang, 'alive');
    } else {
      record.statusKey = 'left';
      record.status = monsterStatusText(lang, 'left');
    }
  }

  return [...monsterList].sort((a, b) => {
    const fa = a.spawnFrameIndex < 0 ? (a.deathFrameIndex ?? Number.MAX_SAFE_INTEGER) : a.spawnFrameIndex;
    const fb = b.spawnFrameIndex < 0 ? (b.deathFrameIndex ?? Number.MAX_SAFE_INTEGER) : b.spawnFrameIndex;
    if (fa !== fb) return fa - fb;
    if (a.id < b.id) return -1;
    if (a.id > b.id) return 1;
    return 0;
  });
}

function tryFindBossInMonster(
  monster: ProtoObj | null,
  matchConfigFallback: boolean,
  config: ConfigCatalog,
): string | null {
  if (!monster) return null;
  const hero = pObj(monster, 'Hero');
  const heroId = pInt(hero, 'HeroId');
  if (heroId <= 0) return null;
  const isBoss = matchConfigFallback
    ? config.isBossMonster(heroId)
    : pText(hero, 'MonsterType').toUpperCase().includes('BOSS');
  return isBoss ? config.monster(heroId) : null;
}

function tryFindBossInMonsters(
  monstersVal: unknown,
  matchConfigFallback: boolean,
  config: ConfigCatalog,
): string | null {
  for (const monster of pItems<ProtoObj>(monstersVal)) {
    const found = tryFindBossInMonster(monster, matchConfigFallback, config);
    if (found) return found;
  }
  return null;
}

function tryFindBossAcrossSources(
  finalRoom: ProtoObj | null,
  snapshots: Array<{ frame: ProtocolFrameRaw; value: ProtoObj }>,
  initialRoom: ProtoObj | null,
  refreshedMonsters: ProtoObj[],
  trackedMonsters: InternalMonsterRecord[],
  matchConfigFallback: boolean,
  config: ConfigCatalog,
): string | null {
  const fromFinal = tryFindBossInMonsters(pGet(finalRoom, 'Monsters'), matchConfigFallback, config);
  if (fromFinal) return fromFinal;

  for (let i = snapshots.length - 1; i >= 0; i--) {
    const room = pObj(snapshots[i]!.value, 'Room');
    const found = tryFindBossInMonsters(pGet(room, 'Monsters'), matchConfigFallback, config);
    if (found) return found;
  }

  for (let i = refreshedMonsters.length - 1; i >= 0; i--) {
    const found = tryFindBossInMonster(refreshedMonsters[i]!, matchConfigFallback, config);
    if (found) return found;
  }

  const fromInitial = tryFindBossInMonsters(pGet(initialRoom, 'Monsters'), matchConfigFallback, config);
  if (fromInitial) return fromInitial;

  if (matchConfigFallback) {
    for (let i = trackedMonsters.length - 1; i >= 0; i--) {
      const heroId = trackedMonsters[i]!.heroId;
      if (heroId > 0 && config.isBossMonster(heroId)) {
        return config.monster(heroId);
      }
    }
  }

  return null;
}

export function findBossName(
  finalRoom: ProtoObj | null,
  snapshots: Array<{ frame: ProtocolFrameRaw; value: ProtoObj }>,
  initialRoom: ProtoObj | null,
  refreshedMonsters: ProtoObj[],
  trackedMonsters: InternalMonsterRecord[],
  config: ConfigCatalog,
): string {
  return (
    tryFindBossAcrossSources(
      finalRoom,
      snapshots,
      initialRoom,
      refreshedMonsters,
      trackedMonsters,
      false,
      config,
    ) ??
    tryFindBossAcrossSources(
      finalRoom,
      snapshots,
      initialRoom,
      refreshedMonsters,
      trackedMonsters,
      true,
      config,
    ) ??
    '—'
  );
}

export function buildStats(counts: Map<string, number>, total: number): StatItemPayload[] {
  let max = 1;
  for (const v of counts.values()) {
    if (v > max) max = v;
  }
  const safeTotal = Math.max(1, total);
  return [...counts.entries()]
    .sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;
    })
    .map(([name, count]) => {
      const percent = count / safeTotal;
      return {
        name,
        count,
        percent,
        barWidth: (130 * count) / max,
        detail: `${count.toLocaleString('en-US')} · ${(percent * 100).toFixed(1)}%`,
      };
    });
}

export function toMonsterRecordPayload(r: InternalMonsterRecord): MonsterRecordPayload {
  return {
    id: toJsonId(r.id),
    heroId: r.heroId,
    monsterName: r.monsterName,
    image: r.imagePath,
    monsterIndex: r.monsterIndex,
    spawnFrameIndex: r.spawnFrameIndex,
    spawnRound: r.spawnRound,
    spawnNodeId: r.spawnNodeId,
    spawnLandType: r.spawnLandType,
    spawnedOnMonsterTile: r.spawnLandType === MONSTER_TILE_LAND_TYPE,
    spawnedByMonsterTile: r.spawnedByMonsterTile,
    hp: r.hp,
    maxHp: r.maxHp,
    attack: r.attack,
    defense: r.defense,
    lastFrameIndex: r.lastFrameIndex,
    lastRound: r.lastRound,
    lastNodeId: r.lastNodeId,
    deathFrameIndex: r.deathFrameIndex,
    deathRound: r.deathRound,
    killerId: toJsonId(r.killerId),
    killerName: r.killerName,
    status: r.status,
    statusKey: r.statusKey,
  };
}

export function toMonsterTileStepPayload(
  step: InternalMonsterTileStep,
  monsters: InternalMonsterRecord[],
): MonsterTileStepPayload {
  const names: string[] = [];
  for (const mid of step.monsterIds) {
    const found = monsters.find((m) => m.id === mid);
    if (found && found.monsterName.length > 0) names.push(found.monsterName);
  }
  return {
    frameIndex: step.frameIndex,
    round: step.round,
    playerId: toJsonId(step.playerId),
    playerName: step.playerName,
    nodeId: step.nodeId,
    monsterIds: step.monsterIds.map(toJsonId),
    monsterCount: step.monsterIds.length,
    monsterNames: names,
  };
}
