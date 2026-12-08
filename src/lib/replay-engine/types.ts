import type { ConcreteLanguage } from '@/i18n/engine';

export type ReplayLanguage = ConcreteLanguage;

export interface RelicDisplay {
  id: number;
  name: string;
  quality: string;
  image: string;
}

export interface DamageSourceBreakdown {
  battle: number;
  skill: number;
  card: number;
  landEvent: number;
  other: number;
  total: number;
}

export interface AttackBonusDetail {
  relicId: number;
  name: string;
  value: number;
}

export interface PlayerSummaryPayload {
  id: number | string;
  nickname: string;
  slot: number;
  accountLevel: number;
  heroId: number;
  heroName: string;
  avatar: string;
  finalStatus: string;
  hp: number;
  maxHp: number;
  hpText: string;
  gold: number;
  attack: number;
  defense: number;
  damage: number;
  effectiveDamage: number;
  injured: number;
  damageTakenSources: DamageSourceBreakdown;
  kills: number;
  deaths: number;
  healing: number;
  movePoints: number;
  usedCards: number;
  usedSkills: number;
  transferGold: number;
  receivedTransferGold: number;
  boughtRelics: number;
  finalBossKill: boolean;
  selectedRelicCount: number;
  selectedRelicsText: string;
  selectedRelics: RelicDisplay[];
}

export interface PerformancePointPayload {
  round: number;
  damage: number;
  effectiveDamage: number;
  transfer: number;
  receivedTransfer: number;
  cards: number;
  earnedGold: number;
  currentGold: number;
  attack: number;
  baseAttack: number;
  relicAttackBonus: number;
  attackBonusItems: AttackBonusDetail[];
  damageTaken: number;
  damageTakenSources: DamageSourceBreakdown;
  deaths: number;
  kills: number;
  damageDelta: number;
  effectiveDamageDelta: number;
  transferDelta: number;
  receivedTransferDelta: number;
  cardsDelta: number;
  earnedGoldDelta: number;
  currentGoldDelta: number;
  damageTakenDelta: number;
  damageTakenDeltaSources: DamageSourceBreakdown;
  deathsDelta: number;
  killsDelta: number;
}

export type DiceKind = 'move' | 'battle_attack' | 'battle_defense' | 'event' | string;

export interface DiceRollPayload {
  round: number;
  kind: DiceKind;
  values: number[];
  movePoint: number;
  controlled: boolean;
}

export interface PlayerPerformancePayload {
  playerId: number | string;
  points: PerformancePointPayload[];
  dice: DiceRollPayload[];
}

export interface MonsterRecordPayload {
  id: number | string;
  heroId: number;
  monsterName: string;
  image: string;
  monsterIndex: number;
  spawnFrameIndex: number;
  spawnRound: number;
  spawnNodeId: number;
  spawnLandType: number;
  spawnedOnMonsterTile: boolean;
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
  killerId: number | string;
  killerName: string;
  status: string;
  statusKey: string;
}

export interface MonsterTileStepPayload {
  frameIndex: number;
  round: number;
  playerId: number | string;
  playerName: string;
  nodeId: number;
  monsterIds: Array<number | string>;
  monsterCount: number;
  monsterNames: string[];
}

export interface MonsterSummaryPayload {
  total: number;
  defeated: number;
  alive: number;
  spawnTile: number;
  tileSpawned: number;
  tileDefeated: number;
  steps: number;
  tileSteps: number;
}

export interface EventSelectionOptionPayload {
  id: number;
  name: string;
  description: string;
  image: string;
  selected: boolean;
}

export interface EventSelectionRecordPayload {
  skillName: string;
  selectedId: number;
  selectedName: string;
  options: EventSelectionOptionPayload[];
}

export interface TimelineEventPayload {
  frameIndex: number;
  round: number;
  roundText: string;
  playerId: number | string;
  playerName: string;
  type: string;
  title: string;
  description: string;
  icon: string;
  eventSelection: EventSelectionRecordPayload | null;
}

export interface RelicRecordPayload {
  frameIndex: number;
  round: number;
  playerId: number | string;
  playerName: string;
  heroName: string;
  kind: string;
  level: number;
  levelText: string;
  relicId: number;
  relicName: string;
  quality: string;
  optionsText: string;
  source: string;
  refreshNumber: number;
  isRefresh: boolean;
  refreshText: string;
  image: string;
  sourceIcon: string;
  options: RelicDisplay[];
}

export interface ShopRecordPayload {
  frameIndex: number;
  round: number;
  playerId: number | string;
  playerName: string;
  heroName: string;
  shopType: string;
  optionsText: string;
  price: number;
  discount: number;
  priceText: string;
  freeCard: number;
  freeCardNum: number;
  alreadys: boolean[];
  buyIndices: number[];
  boughtText: string;
  purchaseText: string;
  isClosed: boolean;
  hasPurchase: boolean;
  soldOutText: string;
}

export interface ProtocolFrameSummary {
  index: number;
  offset: number;
  offsetText: string;
  cmdId: number;
  messageName: string;
  payloadLength: number;
}

export interface ProtocolFrameRaw extends ProtocolFrameSummary {
  payload: Uint8Array;
}

export interface ProtocolFrameDetail extends ProtocolFrameSummary {
  detail: string;
}

export interface StatItemPayload {
  name: string;
  count: number;
  percent: number;
  barWidth: number;
  detail: string;
}

export interface TimelineRoundPayload {
  round: number;
  startFrame: number;
  endFrame: number;
  turnCount: number;
  eventCount: number;
  battleCount: number;
  killCount: number;
  damageTotal: number;
}

export interface TimelineSpanPayload {
  id: string;
  level: number;
  lane: 'system' | 'player' | 'monster' | string;
  playerId: number | string;
  round: number;
  startFrame: number;
  endFrame: number;
  category: string;
  title: string;
  subtitle: string;
  timerSeconds: number | null;
  targetId: number | string;
  targetHeroId: number;
  targetAvatar: string;
  icon: string;
  iconKey: string;
}

export interface TimelineFrameEventPayload {
  id: number;
  frameIndex: number;
  cmdId: number;
  messageName: string;
  round: number;
  lane: 'system' | 'player' | 'monster' | string;
  playerId: number | string;
  playerName: string;
  targetId: number | string;
  targetName: string;
  targetHeroId: number;
  targetAvatar: string;
  category: string;
  isRoutine: boolean;
  title: string;
  detail: string;
  icon: string;
  iconKey: string;
  spanId: string | null;
  damageDealt: number;
  effectiveDamageDealt: number;
  damageTaken: number;
  healAmount: number;
  goldDelta: number;
  transferAmount: number;
  diceValues: number[];
  cardId: number;
  skillId: number;
  relicId: number;
  buffId: number;
  landType: number;
}

export interface TimelinePlayerStatePayload {
  playerId: number | string;
  hp: number;
  maxHp: number;
  gold: number;
  attack: number;
  baseAttack: number;
  relicAttackBonus: number;
  defense: number;
  nodeId: number;
  landType: number;
  landName: string;
  handCardCount: number;
  relicCount: number;
  kills: number;
  deaths: number;
  buffIds: number[];
  buffNames: string[];
}

export interface TimelineSnapshotPayload {
  frameIndex: number;
  round: number;
  activePlayerId: number | string;
  aliveMonsters: number;
  players: TimelinePlayerStatePayload[];
}

export interface ReplayTimelinePayload {
  frameCount: number;
  matchStartUnix: number;
  matchFinishUnix: number;
  rounds: TimelineRoundPayload[];
  spans: TimelineSpanPayload[];
  events: TimelineFrameEventPayload[];
  snapshots: TimelineSnapshotPayload[];
}

export interface ReplayReportPayload {
  file: {
    fileName: string;
    filePath: string;
    fileSizeText: string;
    sha256: string;
  };
  assets: Record<string, string>;
  match: {
    replayId: string;
    gameVersion: string;
    roomId: number | string;
    roomServerId: number;
    mapId: number;
    mapName: string;
    mapImage: string;
    mapType: number;
    difficulty: number;
    roundCount: number;
    turnCount: number;
    frameCount: number;
    commandTypeCount: number;
    playerDeaths: number;
    gameProgress: number;
    gameMaxProgress: number;
    progressText: string;
    startTimeText: string;
    finishTimeText: string;
    durationText: string;
    resultText: string;
    winnerText: string;
    bossName: string;
    awardsText: string;
    warningCount: number;
  };
  players: PlayerSummaryPayload[];
  performance: PlayerPerformancePayload[];
  monsters: MonsterRecordPayload[];
  monsterTileSteps: MonsterTileStepPayload[];
  monsterSummary: MonsterSummaryPayload;
  events: TimelineEventPayload[];
  relics: RelicRecordPayload[];
  timeline: ReplayTimelinePayload;
  shops: ShopRecordPayload[];
  frames: ProtocolFrameSummary[];
  statistics: {
    commands: StatItemPayload[];
    actions: StatItemPayload[];
    relicQualities: StatItemPayload[];
  };
  warnings: string[];
}

export interface GameDataBundle {
  language: ReplayLanguage;
  characters: Record<string, string>;
  characterNicks: Record<string, string>;
  maps: Record<string, string>;
  monsters: Record<string, string>;
  items: Record<string, string>;
  cards: Record<string, string>;
  events: Record<string, { name: string; description: string }>;
  skills: Record<string, { name: string; description: string }>;
  buffs: Record<string, { name: string; description: string; icon: string }>;
  lands: Record<string, { name: string; description: string; icon: string }>;
  achievements: Record<string, string>;
  playerLevels: Record<string, number>;
  relics: Record<string, { name: string; rawQuality: string; quality: string }>;
  cardAssets: Record<string, string[]>;
  characterAssets: Record<string, string[]>;
  mapAssets: Record<string, string[]>;
  monsterAssets: Record<string, string[]>;
  relicAssets: Record<string, string[]>;
  bossMonsters: number[];
}

export interface ProtocolMetaBundle {
  supportedGameVersion: string;
  messageTypes: Record<string, string>;
  csharpEnums: Record<string, Record<string, string>>;
}
