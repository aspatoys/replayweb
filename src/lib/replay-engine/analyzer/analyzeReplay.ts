import { AssetLocator } from '../assetLocator';
import { ConfigCatalog } from '../configCatalog';
import {
  bytesToBase64,
  formatDurationSeconds,
  formatSize,
  formatUnixTime,
  readFrames,
  sha256HexUpper,
} from '../frameReader';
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
  type GameProtocolContext,
  type ProtoMapEntry,
  type ProtoObj,
} from '../protoContext';
import type {
  EventSelectionOptionPayload,
  GameDataBundle,
  PlayerPerformancePayload,
  ProtocolFrameRaw,
  RelicRecordPayload,
  ReplayReportPayload,
  ShopRecordPayload,
  TimelineEventPayload,
} from '../types';
import {
  buildRelicDisplay,
  buildShopRecord,
  formatLevelText,
  formatRefreshText,
  parseActions,
  type PendingEventSelection,
  type PendingRelicOffer,
  type PendingShopVisit,
} from './actions';
import { eventIcon, fillUiAssets, localizeAwards } from './localization';
import {
  attributeTileSpawns,
  buildStats,
  finalizeMonsters,
  findBossName,
  playerNameOf,
  readLandTypes,
  seedPlayerNodes,
  toMonsterRecordPayload,
  toMonsterTileStepPayload,
  trackMonsters,
  trackMonsterTileSteps,
  type InternalMonsterRecord,
  type InternalMonsterTileStep,
} from './monsters';
import {
  fillPlayers,
  populatePerformancePoints,
  readSettlementDeaths,
  readSettlementPlayerStats,
  ReplayFrameMetricsAccumulator,
  resolveMatchOutcome,
} from './summary';
import { ReplayTimelineBuilder } from './timelineBuilder';

export interface AnalyzeReplayResult {
  report: ReplayReportPayload;
  rawFrames: ProtocolFrameRaw[];
}

export function analyzeReplayBytes(
  bytes: Uint8Array,
  fileName: string,
  protocol: GameProtocolContext,
  gameData: GameDataBundle,
  onProgress?: (message: string) => void,
  filePath = '',
): AnalyzeReplayResult {
  const config = new ConfigCatalog(gameData);
  const assets = new AssetLocator();

  onProgress?.('读取回放文件…');
  const frames = readFrames(bytes, (cmdId) => protocol.messageName(cmdId));
  onProgress?.(`已拆分 ${frames.length.toLocaleString('en-US')} 帧，正在解析协议…`);

  const runningFrame = frames.find((f) => f.cmdId === 1003);
  if (!runningFrame) {
    throw new Error('找不到开局锚点 RunningGameS2C（cmd 1003）。');
  }
  const running = protocol.tryDecode(1003, runningFrame.payload);
  if (!running) {
    throw new Error('RunningGameS2C 解码失败，可能与当前游戏协议版本不兼容。');
  }
  const initialRoom = pObj(running, 'Room');
  if (!initialRoom) {
    throw new Error('开局消息中没有 Room 数据。');
  }

  let finishFrame: ProtocolFrameRaw | null = null;
  for (let i = frames.length - 1; i >= 0; i--) {
    if (frames[i]!.cmdId === 1016) {
      finishFrame = frames[i]!;
      break;
    }
  }
  const finish = finishFrame ? protocol.tryDecode(1016, finishFrame.payload) : null;

  const snapshots: Array<{ frame: ProtocolFrameRaw; value: ProtoObj }> = [];
  for (const frame of frames) {
    if (frame.cmdId !== 1113) continue;
    const val = protocol.tryDecode(1113, frame.payload);
    if (val) snapshots.push({ frame, value: val });
  }

  const finalRoom =
    snapshots.length > 0 ? pObj(snapshots[snapshots.length - 1]!.value, 'Room') : initialRoom;
  const settlementDeaths = readSettlementDeaths(finish);
  const settlementStats = readSettlementPlayerStats(finish);

  const players = fillPlayers(initialRoom, finalRoom, settlementStats, config, assets);
  const { resultText, winnerText } = resolveMatchOutcome(
    initialRoom,
    finalRoom,
    finish,
    players,
    config,
  );

  const roomId = pBig(initialRoom, 'Id');
  const roomServerId = pInt(initialRoom, 'RoomServerId');
  const mapId = pInt(initialRoom, 'MapId');
  const mapName = config.map(mapId);
  const mapImage = assets.map(mapId, config.mapAssets(mapId));
  const mapType = pInt(initialRoom, 'MapType');
  const difficulty = pInt(initialRoom, 'Difficulty');
  const roomDeaths = pInt(finalRoom, 'PlayerTotalDie');
  let playerDeaths = settlementDeaths.hasData
    ? Math.max(roomDeaths, settlementDeaths.total)
    : roomDeaths;
  const gameProgress = pInt(finalRoom, 'GameProgress');
  const gameMaxProgress = pInt(finalRoom, 'GameMaxProgress');

  let roundCount = 0;
  for (const snap of snapshots) {
    const r = pInt(pObj(snap.value, 'Room'), 'Round');
    if (r > roundCount) roundCount = r;
  }
  const turnCount = Math.max(0, snapshots.length - 1);

  const startUnix = pBig(initialRoom, 'StartTime');
  const finishUnix = pBig(finish, 'FinishTime');
  const startTimeText = formatUnixTime(startUnix);
  const finishTimeText = formatUnixTime(finishUnix);
  const durationText =
    startUnix > 0n && finishUnix >= startUnix
      ? formatDurationSeconds(Number(finishUnix - startUnix))
      : '—';

  const rawReplayId = pText(finish, 'ReplayId');
  const replayId = rawReplayId.length > 0 ? rawReplayId : fileName;
  const rawVersion = pText(finish, 'Version');
  const gameVersion = rawVersion.length > 0 ? rawVersion : '—';

  const awardParts: string[] = [];
  for (const entry of pItems<ProtoMapEntry>(pGet(finish, 'Awards'))) {
    const id = pInt(entry, 'Key');
    const count = pInt(entry, 'Value');
    if (count !== 0) {
      awardParts.push(`${config.item(id)} ×${count}`);
    }
  }
  const awardsText = awardParts.length > 0 ? awardParts.join(' · ') : localizeAwards(config.language, '');

  const performanceList: PlayerPerformancePayload[] = players.map((p) => ({
    playerId: toJsonId(p.id),
    points: [],
    dice: [],
  }));
  const performanceByPlayer = new Map<string, PlayerPerformancePayload>();
  players.forEach((p, idx) => performanceByPlayer.set(idKey(p.id), performanceList[idx]!));

  const frameMetrics = new ReplayFrameMetricsAccumulator(players.map((p) => p.id));
  frameMetrics.seedRoom(initialRoom);

  const playerNames = new Map<string, string>(players.map((p) => [idKey(p.id), p.payload.nickname]));
  const playerHeroes = new Map<string, string>(players.map((p) => [idKey(p.id), p.payload.heroName]));
  const refreshedMonsters: ProtoObj[] = [];

  const commandCounts = new Map<number, number>();
  for (const f of frames) {
    commandCounts.set(f.cmdId, (commandCounts.get(f.cmdId) ?? 0) + 1);
  }
  const commandLabelCounts = new Map<string, number>();
  for (const [cmdId, count] of commandCounts.entries()) {
    commandLabelCounts.set(`${cmdId} · ${protocol.messageName(cmdId)}`, count);
  }

  const actionCounts = new Map<string, number>();
  const qualityCounts = new Map<string, number>();
  const selectedByPlayer = new Map<string, number[]>();
  const seenActions = new Set<bigint>();
  const pendingRelicOffers = new Map<string, PendingRelicOffer>();
  const pendingRelicPurchaseCosts = new Map<string, number>();
  const confirmedRelicPurchases = new Set<string>();
  const pendingShopVisits = new Map<string, PendingShopVisit>();
  const pendingEventSelections = new Map<string, PendingEventSelection>();

  const events: TimelineEventPayload[] = [];
  const relics: RelicRecordPayload[] = [];
  const shops: ShopRecordPayload[] = [];
  const monsterList: InternalMonsterRecord[] = [];
  const monsters = new Map<string, InternalMonsterRecord>();
  const monsterTileSteps: InternalMonsterTileStep[] = [];
  const playerDeathRounds = new Map<string, number[]>();

  let currentRound = 0;
  let currentPlayer = 0n;
  const lastSnapshotFrame = snapshots.length > 0 ? snapshots[snapshots.length - 1]!.frame.index : -1;
  const initialRound = Math.max(1, pInt(initialRoom, 'Round'));
  const landTypes = new Map<number, number>();
  const lastPlayerNodes = new Map<string, number>();

  readLandTypes(initialRoom, landTypes);
  seedPlayerNodes(initialRoom, lastPlayerNodes);
  trackMonsters(initialRoom, runningFrame.index, initialRound, landTypes, monsters, monsterList, config, assets);

  const timelineBuilder = new ReplayTimelineBuilder(
    protocol,
    config,
    assets,
    frames.length,
    startUnix,
    finishUnix,
    players,
    landTypes,
    resultText,
    winnerText,
  );
  timelineBuilder.seedBattleCardFallback(frames);
  timelineBuilder.seedInitialRoom(runningFrame, initialRoom, initialRound);

  const buildEventOption = (eventId: number, selected: boolean): EventSelectionOptionPayload => {
    const { name, description } = config.eventDetail(eventId);
    let image = assets.named(...config.cardAssets(eventId));
    if (!image) image = assets.card(eventId);
    return { id: eventId, name, description, image, selected };
  };

  for (const frame of frames) {
    let decodedForTimeline: ProtoObj | null = null;

    if (frame.index > runningFrame.index && frame.cmdId === 1007) {
      decodedForTimeline = protocol.tryDecode(1007, frame.payload);
      if (decodedForTimeline) frameMetrics.recordBattle(decodedForTimeline);
    } else if (frame.index > runningFrame.index && (frame.cmdId === 1040 || frame.cmdId === 1096)) {
      decodedForTimeline = protocol.tryDecode(frame.cmdId, frame.payload);
      if (decodedForTimeline) {
        frameMetrics.recordAttrMessage(frame.cmdId, decodedForTimeline, Math.max(initialRound, currentRound));
      }
    } else if (frame.index > runningFrame.index && frame.cmdId === 1018) {
      decodedForTimeline = protocol.tryDecode(1018, frame.payload);
      if (decodedForTimeline) {
        frameMetrics.recordMonsterRefresh(decodedForTimeline);
        const refreshedMonster = pObj(decodedForTimeline, 'Monster');
        if (refreshedMonster) refreshedMonsters.push(refreshedMonster);
      }
    } else if (frame.cmdId === 5022) {
      decodedForTimeline = protocol.tryDecode(5022, frame.payload);
      if (decodedForTimeline) {
        const playerId = pBig(decodedForTimeline, 'PlayerId');
        const perf = performanceByPlayer.get(idKey(playerId));
        if (perf) {
          perf.dice.push({
            round: currentRound,
            kind: 'move',
            values: pItems<number | bigint>(pGet(decodedForTimeline, 'Vals')).map((x) => Number(x)),
            movePoint: pInt(decodedForTimeline, 'MovePoint'),
            controlled: pBool(decodedForTimeline, 'IsControlMovePoint'),
          });
        }
      }
    } else if (frame.cmdId === 5038 || frame.cmdId === 5040) {
      decodedForTimeline = protocol.tryDecode(frame.cmdId, frame.payload);
      if (decodedForTimeline) {
        const playerId = pBig(decodedForTimeline, 'PlayerId');
        const val = pInt(decodedForTimeline, 'Val');
        const perf = performanceByPlayer.get(idKey(playerId));
        if (val > 0 && perf) {
          perf.dice.push({
            round: currentRound,
            kind: frame.cmdId === 5038 ? 'battle_attack' : 'battle_defense',
            values: [val],
            movePoint: 0,
            controlled: false,
          });
        }
      }
    } else if (frame.cmdId === 5052 || frame.cmdId === 5060 || frame.cmdId === 5084) {
      decodedForTimeline = protocol.tryDecode(frame.cmdId, frame.payload);
      if (decodedForTimeline) {
        const playerId = pBig(decodedForTimeline, 'PlayerId');
        const point = pInt(decodedForTimeline, 'Point');
        const perf = performanceByPlayer.get(idKey(playerId));
        if (point > 0 && perf) {
          perf.dice.push({
            round: currentRound,
            kind: 'event',
            values: [point],
            movePoint: 0,
            controlled: false,
          });
        }
      }
    } else if (frame.cmdId === 1113) {
      decodedForTimeline = protocol.tryDecode(1113, frame.payload);
      if (decodedForTimeline) {
        currentPlayer = pBig(decodedForTimeline, 'PlayerId');
        const room = pObj(decodedForTimeline, 'Room');
        currentRound = pInt(room, 'Round');
        frameMetrics.seedRoom(room);
        readLandTypes(room, landTypes);
        const steps = trackMonsterTileSteps(
          room,
          frame.index,
          currentRound,
          landTypes,
          lastPlayerNodes,
          playerNames,
        );
        const spawnedMonsters = trackMonsters(
          room,
          frame.index,
          currentRound,
          landTypes,
          monsters,
          monsterList,
          config,
          assets,
        );
        attributeTileSpawns(steps, spawnedMonsters, currentPlayer, monsterTileSteps);
        if (frame.index !== lastSnapshotFrame) {
          events.push({
            frameIndex: frame.index,
            round: currentRound,
            roundText: currentRound > 0 ? `第 ${currentRound} 回合` : '对局',
            playerId: toJsonId(currentPlayer),
            playerName: playerNameOf(playerNames, currentPlayer),
            type: '回合',
            title: '行动回合开始',
            description: `${playerNameOf(playerNames, currentPlayer)} 的行动快照`,
            icon: eventIcon(assets, 'turn'),
            eventSelection: null,
          });
        }
      }
    } else if (frame.cmdId === 1002) {
      decodedForTimeline = protocol.tryDecode(1002, frame.payload);
      parseActions(frame, currentRound, decodedForTimeline, {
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
      });
    } else if (frame.cmdId === 5318) {
      decodedForTimeline = protocol.tryDecode(5318, frame.payload);
      if (decodedForTimeline) {
        const playerId = pBig(decodedForTimeline, 'PlayerId');
        const pKey = idKey(playerId);
        const selectedEventId = pInt(decodedForTimeline, 'EventId');
        const pendingSelection = pendingEventSelections.get(pKey);
        pendingEventSelections.delete(pKey);
        const candidateIds = [...(pendingSelection?.candidateIds ?? [])];
        if (selectedEventId > 0 && !candidateIds.includes(selectedEventId)) {
          candidateIds.push(selectedEventId);
        }
        const options = candidateIds.map((id) => buildEventOption(id, id === selectedEventId));
        const selectedName = selectedEventId > 0 ? config.eventDetail(selectedEventId).name : '未知事件';
        const playerName = playerNameOf(playerNames, playerId);
        const heroName = playerHeroes.get(pKey) ?? '';
        const skillLabel = heroName.length > 0 ? `${heroName}主动技能` : '主动技能';
        const candidatesSummary =
          options.length > 0 ? options.map((o) => `「${o.name}」`).join(' / ') : '候选未记录';
        const evRound = currentRound > 0 ? currentRound : (pendingSelection?.round ?? 0);
        const skillIcon = assets.skill(10202);
        events.push({
          frameIndex: frame.index,
          round: evRound,
          roundText: evRound > 0 ? `第 ${evRound} 回合` : '对局',
          playerId: toJsonId(playerId),
          playerName,
          type: '技能',
          title: `${skillLabel} · 触发「${selectedName}」`,
          description: `${playerName}发动${skillLabel}，从 ${candidatesSummary} 中选择了「${selectedName}」`,
          icon: skillIcon.length > 0 ? skillIcon : eventIcon(assets, 'event'),
          eventSelection: {
            skillName: skillLabel,
            selectedId: selectedEventId,
            selectedName,
            options,
          },
        });
      }
    } else if (frame.cmdId === 5212) {
      decodedForTimeline = protocol.tryDecode(5212, frame.payload);
      if (decodedForTimeline) {
        const playerId = pBig(decodedForTimeline, 'PlayerId');
        const pKey = idKey(playerId);
        const relicId = pInt(decodedForTimeline, 'RelicId');
        const reroll = pBool(decodedForTimeline, 'IsReroll');
        const relicName = relicId > 0 ? config.relic(relicId) : '—';
        const quality = relicId > 0 ? config.relicQuality(relicId) : '—';
        const pendingOffer = pendingRelicOffers.get(pKey);
        const refreshNumber = pendingOffer?.refreshCount ?? 0;

        if (reroll) {
          events.push({
            frameIndex: frame.index,
            round: currentRound,
            roundText: currentRound > 0 ? `第 ${currentRound} 回合` : '对局',
            playerId: toJsonId(playerId),
            playerName: playerNameOf(playerNames, playerId),
            type: '筹码',
            title: '请求刷新筹码',
            description: `${playerNameOf(playerNames, playerId)}请求更换这一组三个候选筹码`,
            icon: pendingOffer?.sourceIconPath ?? eventIcon(assets, 'relic'),
            eventSelection: null,
          });
        } else {
          pendingRelicOffers.delete(pKey);
          const level = pendingOffer?.level ?? 0;
          const source = pendingOffer?.source ?? '来源未记录';
          const sourceIcon = pendingOffer?.sourceIconPath ?? '';
          relics.push({
            frameIndex: frame.index,
            round: currentRound,
            playerId: toJsonId(playerId),
            playerName: playerNameOf(playerNames, playerId),
            heroName: playerHeroes.get(pKey) ?? '未知角色',
            kind: '选择',
            level,
            levelText: formatLevelText(level),
            relicId,
            relicName,
            quality,
            optionsText: '',
            options: [],
            image: relicId > 0 ? assets.relic(relicId, config.relicAssets(relicId)) : '',
            source,
            sourceIcon,
            refreshNumber,
            isRefresh: false,
            refreshText: formatRefreshText(false, refreshNumber),
          });
          events.push({
            frameIndex: frame.index,
            round: currentRound,
            roundText: currentRound > 0 ? `第 ${currentRound} 回合` : '对局',
            playerId: toJsonId(playerId),
            playerName: playerNameOf(playerNames, playerId),
            type: '筹码',
            title: `获得筹码 · ${relicName}`,
            description: `${playerNameOf(playerNames, playerId)}通过${pendingOffer?.source ?? '未知途径'}获得了${relicName}，此前刷新 ${refreshNumber} 次`,
            icon: eventIcon(assets, 'relic'),
            eventSelection: null,
          });

          if (relicId > 0) {
            let selected = selectedByPlayer.get(pKey);
            if (!selected) {
              selected = [];
              selectedByPlayer.set(pKey, selected);
            }
            selected.push(relicId);
            qualityCounts.set(quality, (qualityCounts.get(quality) ?? 0) + 1);
          }
        }
      }
    } else if (frame.cmdId === 5250) {
      decodedForTimeline = protocol.tryDecode(5250, frame.payload);
      if (decodedForTimeline) {
        const playerId = pBig(decodedForTimeline, 'PlayerId');
        const pKey = idKey(playerId);
        if (pInt(decodedForTimeline, 'Select') > 0) {
          confirmedRelicPurchases.add(pKey);
        } else if (pBool(decodedForTimeline, 'Exit')) {
          pendingRelicPurchaseCosts.delete(pKey);
          events.push({
            frameIndex: frame.index,
            round: currentRound,
            roundText: currentRound > 0 ? `第 ${currentRound} 回合` : '对局',
            playerId: toJsonId(playerId),
            playerName: playerNameOf(playerNames, playerId),
            type: '筹码',
            title: '离开筹码地块',
            description: `${playerNameOf(playerNames, playerId)}没有购买筹码`,
            icon: eventIcon(assets, 'relic'),
            eventSelection: null,
          });
        }
      }
    } else if (frame.cmdId === 1115) {
      decodedForTimeline = protocol.tryDecode(1115, frame.payload);
      if (decodedForTimeline) {
        const heroId = pInt(decodedForTimeline, 'HeroId');
        const killerId = pBig(decodedForTimeline, 'KillerId');
        const dyingId = pBig(decodedForTimeline, 'PlayerId');
        const dyingKey = idKey(dyingId);

        if (playerNames.has(dyingKey)) {
          const deathRound = Math.max(initialRound, currentRound);
          let arr = playerDeathRounds.get(dyingKey);
          if (!arr) {
            arr = [];
            playerDeathRounds.set(dyingKey, arr);
          }
          arr.push(deathRound);
          events.push({
            frameIndex: frame.index,
            round: deathRound,
            roundText: deathRound > 0 ? `第 ${deathRound} 回合` : '对局',
            playerId: toJsonId(dyingId),
            playerName: playerNameOf(playerNames, dyingId),
            type: '阵亡',
            title: `玩家倒地 · ${playerNameOf(playerNames, dyingId)}`,
            description:
              killerId > 0n
                ? `${playerNameOf(playerNames, dyingId)} 被 ${playerNameOf(playerNames, killerId)} 击倒`
                : `${playerNameOf(playerNames, dyingId)} 倒地进入休整`,
            icon: eventIcon(assets, 'monster'),
            eventSelection: null,
          });
        } else {
          const defeated = monsters.get(dyingKey);
          if (defeated) {
            defeated.deathFrameIndex = frame.index;
            defeated.deathRound = currentRound;
            defeated.killerId = killerId;
            defeated.killerName = playerNameOf(playerNames, killerId);
          } else {
            const deathOnly: InternalMonsterRecord = {
              id: dyingId,
              heroId,
              monsterName: config.monster(heroId),
              imagePath: assets.monster(heroId, config.monsterAssets(heroId)),
              monsterIndex: 0,
              spawnFrameIndex: -1,
              spawnRound: 0,
              spawnNodeId: 0,
              spawnLandType: 0,
              spawnedByMonsterTile: false,
              hp: 0,
              maxHp: 0,
              attack: 0,
              defense: 0,
              lastFrameIndex: 0,
              lastRound: 0,
              lastNodeId: 0,
              deathFrameIndex: frame.index,
              deathRound: currentRound,
              killerId,
              killerName: playerNameOf(playerNames, killerId),
              status: '存活至结算',
              statusKey: 'alive',
            };
            monsters.set(dyingKey, deathOnly);
            monsterList.push(deathOnly);
          }

          const mImg = assets.monster(heroId, config.monsterAssets(heroId));
          events.push({
            frameIndex: frame.index,
            round: currentRound,
            roundText: currentRound > 0 ? `第 ${currentRound} 回合` : '对局',
            playerId: toJsonId(killerId),
            playerName: playerNameOf(playerNames, killerId),
            type: '击败',
            title: `击败 ${config.monster(heroId)}`,
            description: `目标 ID ${heroId} · 击杀者 ${playerNameOf(playerNames, killerId)}`,
            icon: mImg.length > 0 ? mImg : eventIcon(assets, 'monster'),
            eventSelection: null,
          });
        }
      }
    } else if (frame.cmdId === 5030 || frame.cmdId === 5216) {
      decodedForTimeline = protocol.tryDecode(frame.cmdId, frame.payload);
      if (decodedForTimeline) {
        const playerId = pBig(decodedForTimeline, 'PlayerId');
        const pKey = idKey(playerId);
        const buyIndices = pItems<number | bigint>(pGet(decodedForTimeline, 'BuyCards')).map((x) => Number(x));
        const isClose =
          frame.cmdId === 5216 ? pBool(decodedForTimeline, 'IsClose') : buyIndices.length === 0;

        const visit = pendingShopVisits.get(pKey);
        if (visit) {
          for (const index of buyIndices) {
            if (index >= 0 && !visit.buyIndices.includes(index)) visit.buyIndices.push(index);
          }
          if (isClose) visit.isClosed = true;
        } else if (buyIndices.length > 0) {
          events.push({
            frameIndex: frame.index,
            round: currentRound,
            roundText: currentRound > 0 ? `第 ${currentRound} 回合` : '对局',
            playerId: toJsonId(playerId),
            playerName: playerNameOf(playerNames, playerId),
            type: '商店',
            title: frame.cmdId === 5216 ? 'PVE 商店购买' : 'PVP 商店购买',
            description: `购买了 ${buyIndices.length} 张卡牌（缺少候选上下文）`,
            icon: eventIcon(assets, 'shop'),
            eventSelection: null,
          });
        }
      }
    } else if (frame.cmdId === 5324) {
      decodedForTimeline = protocol.tryDecode(5324, frame.payload);
      if (decodedForTimeline) {
        const playerId = pBig(decodedForTimeline, 'PlayerId');
        const isBuy = pBool(decodedForTimeline, 'IsBuy');
        const visit = pendingShopVisits.get(idKey(playerId));
        if (visit) {
          visit.isClosed = true;
          if (isBuy && visit.buyIndices.length === 0 && visit.cards.length > 0) {
            visit.buyIndices.push(0);
          }
        }
        events.push({
          frameIndex: frame.index,
          round: currentRound,
          roundText: currentRound > 0 ? `第 ${currentRound} 回合` : '对局',
          playerId: toJsonId(playerId),
          playerName: playerNameOf(playerNames, playerId),
          type: '商店',
          title: isBuy ? '商人买卡' : '商人未买卡',
          description: `${playerNameOf(playerNames, playerId)}${isBuy ? '从商人处购买了一张卡牌' : '没有从商人处买卡'}`,
          icon: eventIcon(assets, 'shop'),
          eventSelection: null,
        });
      }
    } else if (frame.cmdId === 5214) {
      events.push({
        frameIndex: frame.index,
        round: currentRound,
        roundText: currentRound > 0 ? `第 ${currentRound} 回合` : '对局',
        playerId: toJsonId(currentPlayer),
        playerName: playerNameOf(playerNames, currentPlayer),
        type: '系统',
        title: '怪物追击结算',
        description: protocol.messageName(frame.cmdId),
        icon: eventIcon(assets, 'monster'),
        eventSelection: null,
      });
    }

    if (frame.index > runningFrame.index) {
      timelineBuilder.onFrame(
        frame,
        currentRound,
        currentPlayer,
        decodedForTimeline,
        frame.index === lastSnapshotFrame,
      );
    }
  }

  timelineBuilder.finalizeTimeline(frames.length);

  const finalizedMonsters = finalizeMonsters(
    monsterList,
    snapshots.length > 0 ? snapshots[snapshots.length - 1]!.frame.index : -1,
    config,
  );
  const bossName = findBossName(
    finalRoom,
    snapshots,
    initialRoom,
    refreshedMonsters,
    finalizedMonsters,
    config,
  );

  populatePerformancePoints(
    players,
    initialRoom,
    snapshots,
    frameMetrics,
    performanceByPlayer,
    playerDeathRounds,
    settlementDeaths.byPlayer,
  );

  if (!settlementDeaths.hasData) {
    let eventDeaths = 0;
    for (const arr of playerDeathRounds.values()) eventDeaths += arr.length;
    if (eventDeaths > 0) playerDeaths = eventDeaths;
  }

  if (finishFrame) {
    events.push({
      frameIndex: finishFrame.index,
      round: roundCount,
      roundText: roundCount > 0 ? `第 ${roundCount} 回合` : '对局',
      playerId: 0,
      playerName: '系统',
      type: '结算',
      title: `对局结束 · ${resultText}`,
      description: `${winnerText} · ${awardsText}`,
      icon: eventIcon(assets, 'finish'),
      eventSelection: null,
    });
  }

  const finalPlayersById = new Map<string, ProtoObj>();
  for (const fp of pItems<ProtoObj>(pGet(finalRoom, 'Players'))) {
    finalPlayersById.set(idKey(pBig(fp, 'Id')), fp);
  }

  for (const player of players) {
    const pKey = idKey(player.id);
    let ids = selectedByPlayer.get(pKey);
    if (!ids || ids.length === 0) {
      const s = settlementStats.get(pKey);
      if (s && s.relics.length > 0) {
        ids = [...s.relics];
      } else {
        const fp = finalPlayersById.get(pKey);
        if (fp) {
          const heroRelics: number[] = [];
          for (const entry of pItems<ProtoMapEntry>(pGet(pObj(fp, 'Hero'), 'SelectRelics'))) {
            if (pBool(entry, 'Value')) {
              const id = pInt(entry, 'Key');
              if (id > 0) heroRelics.push(id);
            }
          }
          if (heroRelics.length > 0) ids = heroRelics;
        }
      }
    }

    if (!ids || ids.length === 0) continue;
    player.payload.selectedRelicCount = ids.length;
    player.payload.selectedRelicsText = ids.map((id) => config.relic(id)).join('、');
    player.payload.selectedRelics = ids.map((id) => buildRelicDisplay(id, config, assets));
  }

  for (const visit of pendingShopVisits.values()) {
    shops.push(buildShopRecord(visit, playerNames, playerHeroes, config));
  }

  for (const pendingSelection of pendingEventSelections.values()) {
    const options = pendingSelection.candidateIds.map((id) => buildEventOption(id, false));
    const playerName = playerNameOf(playerNames, pendingSelection.playerId);
    const heroName = playerHeroes.get(idKey(pendingSelection.playerId)) ?? '';
    const skillLabel = heroName.length > 0 ? `${heroName}主动技能` : '主动技能';
    const skillIcon = assets.skill(10202);
    events.push({
      frameIndex: pendingSelection.frameIndex,
      round: pendingSelection.round,
      roundText: pendingSelection.round > 0 ? `第 ${pendingSelection.round} 回合` : '对局',
      playerId: toJsonId(pendingSelection.playerId),
      playerName,
      type: '技能',
      title: `${skillLabel} · 事件二选一`,
      description: `${playerName}发动${skillLabel}，候选事件：${options.map((o) => `「${o.name}」`).join(' / ')}（未记录最终选择）`,
      icon: skillIcon.length > 0 ? skillIcon : eventIcon(assets, 'event'),
      eventSelection: {
        skillName: skillLabel,
        selectedId: 0,
        selectedName: '',
        options,
      },
    });
  }

  let totalActions = 0;
  for (const c of actionCounts.values()) totalActions += c;
  let totalQualities = 0;
  for (const c of qualityCounts.values()) totalQualities += c;

  const monsterPayloads = finalizedMonsters.map(toMonsterRecordPayload);
  const stepPayloads = monsterTileSteps.map((s) => toMonsterTileStepPayload(s, finalizedMonsters));

  const report: ReplayReportPayload = {
    file: {
      fileName,
      filePath,
      fileSizeText: formatSize(bytes.length),
      sha256: sha256HexUpper(bytes),
    },
    assets: fillUiAssets(assets),
    match: {
      replayId,
      gameVersion,
      roomId: toJsonId(roomId),
      roomServerId,
      mapId,
      mapName,
      mapImage,
      mapType,
      difficulty,
      roundCount,
      turnCount,
      frameCount: frames.length,
      commandTypeCount: commandCounts.size,
      playerDeaths,
      gameProgress,
      gameMaxProgress,
      progressText: gameMaxProgress > 0 ? `${gameProgress} / ${gameMaxProgress}` : '—',
      startTimeText,
      finishTimeText,
      durationText,
      resultText,
      winnerText,
      bossName,
      awardsText,
      warningCount: 0,
    },
    players: players.map((p) => p.payload),
    performance: performanceList,
    monsters: monsterPayloads,
    monsterTileSteps: stepPayloads,
    monsterSummary: {
      total: monsterPayloads.length,
      defeated: monsterPayloads.filter((x) => x.statusKey === 'defeated').length,
      alive: monsterPayloads.filter((x) => x.statusKey === 'alive').length,
      spawnTile: monsterPayloads.filter((x) => x.spawnedOnMonsterTile).length,
      tileSpawned: monsterPayloads.filter((x) => x.spawnedByMonsterTile).length,
      tileDefeated: monsterPayloads.filter(
        (x) => x.spawnedByMonsterTile && x.statusKey === 'defeated',
      ).length,
      steps: stepPayloads.length,
      tileSteps: stepPayloads.filter((x) => x.monsterIds.length > 0).length,
    },
    events,
    relics,
    timeline: timelineBuilder.timeline,
    shops,
    frames: frames.map((f) => ({
      index: f.index,
      offset: f.offset,
      offsetText: f.offsetText,
      cmdId: f.cmdId,
      messageName: f.messageName,
      payloadLength: f.payloadLength,
    })),
    statistics: {
      commands: buildStats(commandLabelCounts, frames.length),
      actions: buildStats(actionCounts, Math.max(1, totalActions)),
      relicQualities: buildStats(qualityCounts, Math.max(1, totalQualities)),
    },
    warnings: [],
  };

  onProgress?.('回放解析完成');
  return { report, rawFrames: frames };
}

export function buildExportReportObject(
  report: ReplayReportPayload,
  rawFrames: ProtocolFrameRaw[],
) {
  return {
    schemaVersion: 1,
    source: {
      fileName: report.file.fileName,
      fileSizeText: report.file.fileSizeText,
      sha256: report.file.sha256,
    },
    match: {
      replayId: report.match.replayId,
      gameVersion: report.match.gameVersion,
      roomId: report.match.roomId,
      roomServerId: report.match.roomServerId,
      mapId: report.match.mapId,
      mapName: report.match.mapName,
      mapType: report.match.mapType,
      difficulty: report.match.difficulty,
      startTimeText: report.match.startTimeText,
      finishTimeText: report.match.finishTimeText,
      durationText: report.match.durationText,
      resultText: report.match.resultText,
      winnerText: report.match.winnerText,
      roundCount: report.match.roundCount,
      turnCount: report.match.turnCount,
      playerDeaths: report.match.playerDeaths,
      gameProgress: report.match.gameProgress,
      gameMaxProgress: report.match.gameMaxProgress,
      bossName: report.match.bossName,
      awardsText: report.match.awardsText,
    },
    players: report.players,
    performance: report.performance,
    timeline: report.events,
    relics: report.relics,
    shops: report.shops,
    monsters: report.monsters,
    monsterTileSteps: report.monsterTileSteps,
    statistics: report.statistics,
    frames: rawFrames.map((frame) => ({
      index: frame.index,
      offset: frame.offset,
      cmdId: frame.cmdId,
      messageName: frame.messageName,
      payloadLength: frame.payloadLength,
      payloadBase64: bytesToBase64(frame.payload),
    })),
    warnings: report.warnings,
  };
}
