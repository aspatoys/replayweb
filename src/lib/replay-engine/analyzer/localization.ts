import type { AssetLocator } from '../assetLocator';
import type { ReplayLanguage } from '../types';

export const ACTION_NAMES: Record<number, { name: string; key: string }> = {
  5021: { name: '移动掷骰', key: 'dice' },
  5027: { name: '棋盘移动', key: 'move' },
  5029: { name: 'PVP 商店', key: 'shop' },
  5033: { name: '追击选择', key: 'monster' },
  5035: { name: '战斗出牌', key: 'card' },
  5037: { name: '战斗掷骰', key: 'dice' },
  5039: { name: '防御选择', key: 'battle' },
  5041: { name: '抽奖地块', key: 'event' },
  5043: { name: '再动一次', key: 'move' },
  5047: { name: '发起交战', key: 'battle' },
  5049: { name: '摇星币地块', key: 'gold' },
  5053: { name: '地图事件', key: 'event' },
  5055: { name: '行动出牌', key: 'card' },
  5059: { name: '炸弹掷骰', key: 'dice' },
  5063: { name: '炮台指定目标', key: 'battle' },
  5067: { name: '遥控骰点', key: 'dice' },
  5069: { name: '占卜地块', key: 'event' },
  5071: { name: '命运地块', key: 'event' },
  5073: { name: '快捷响应出牌', key: 'card' },
  5075: { name: '弃牌选择', key: 'card' },
  5077: { name: '补给站停走', key: 'move' },
  5081: { name: '博弈地块', key: 'event' },
  5083: { name: '博弈掷骰', key: 'dice' },
  5093: { name: '医院恢复', key: 'heal' },
  5211: { name: '筹码三选一', key: 'relic' },
  5213: { name: '怪物追击', key: 'monster' },
  5215: { name: 'PVE 商店', key: 'shop' },
  5233: { name: '救援倒地队友', key: 'heal' },
  5249: { name: '筹码地块', key: 'relic' },
  5259: { name: '机关选择', key: 'event' },
  5309: { name: '协助投票', key: 'event' },
  5313: { name: '剧情对话', key: 'event' },
  5317: { name: '技能事件二选一', key: 'skill' },
  5323: { name: '流浪商人', key: 'shop' },
  5377: { name: '回合奖励选卡', key: 'card' },
  5399: { name: '植物建筑商店', key: 'shop' },
  5401: { name: '植物建筑选卡', key: 'card' },
  5403: { name: '选牌弹窗', key: 'card' },
  5413: { name: '筹码争夺', key: 'relic' },
  5415: { name: '筹码争夺选择', key: 'relic' },
  5417: { name: '筹码争夺对决', key: 'relic' },
};

export function fillUiAssets(assets: AssetLocator): Record<string, string> {
  const candidates: Record<string, string> = {
    starCoin: assets.named('UT_Item_Currency_1'),
    hp: assets.named('UT_Relic_Hp', 'UT_Buff_HPUp'),
    attack: assets.named('UT_Relic_Attack', 'UT_Buff_AttackUp'),
    defense: assets.named('UT_Relic_Defend', 'UT_Buff_DefUp'),
    damage: assets.named('UT_Buff_DamagedUp'),
    healing: assets.named('UT_Relic_Heal', 'UT_Buff_Heal'),
    move: assets.named('UT_Relic_Speed', 'UT_Buff_MoveUp'),
    relicLand: assets.named('UT_Platform_Relic'),
    mission: assets.named('UT_Platform_Event'),
    card: assets.named('UT_Platform_Card'),
    monster: assets.named('UT_Platform_Monster'),
  };
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(candidates)) {
    if (v.length > 0) out[k] = v;
  }
  return out;
}

export function eventIcon(assets: AssetLocator, key: string): string {
  const local = assets.event(key);
  if (local.length > 0) return local;
  switch (key) {
    case 'gold':
      return assets.named('UT_Item_Currency_1', 'UT_Platform_Gold');
    case 'relic':
      return assets.named('UT_Platform_Relic');
    case 'card':
      return assets.named('UT_Platform_Card');
    case 'heal':
      return assets.named('UT_Platform_Heal', 'UT_Relic_Heal');
    case 'monster':
    case 'battle':
      return assets.named('UT_Platform_Monster');
    case 'move':
      return assets.named('UT_Platform_MoveAgain', 'UT_Relic_Speed');
    case 'shop':
      return assets.named('UT_Platform_Shop');
    case 'event':
    case 'mission':
      return assets.named('UT_Platform_Event');
    case 'turn':
      return assets.named('UT_Platform_Start');
    case 'attribute':
      return assets.named('UT_Buff_HPUp');
    default:
      return '';
  }
}

export function localizeVictory(lang: ReplayLanguage): string {
  switch (lang) {
    case 'en':
      return 'Victory';
    case 'ja':
      return '勝利';
    case 'zh-Hant':
      return '勝利';
    default:
      return '胜利';
  }
}

export function localizeDefeat(lang: ReplayLanguage): string {
  switch (lang) {
    case 'en':
      return 'Defeat';
    case 'ja':
      return '敗北';
    case 'zh-Hant':
      return '失敗';
    default:
      return '失败';
  }
}

export function localizeWinnerLabel(lang: ReplayLanguage, label: string): string {
  switch (lang) {
    case 'en':
      return `Winner ${label}`;
    case 'ja':
      return `勝者 ${label}`;
    case 'zh-Hant':
      return `獲勝方 ${label}`;
    default:
      return `获胜方 ${label}`;
  }
}

export function localizePveClearWinner(lang: ReplayLanguage): string {
  switch (lang) {
    case 'en':
      return 'Winner All Players Cleared';
    case 'ja':
      return '勝者 全員クリア';
    case 'zh-Hant':
      return '獲勝方 全員通關';
    default:
      return '获胜方 全员通关';
  }
}

export function localizePveDefeatWinner(lang: ReplayLanguage): string {
  switch (lang) {
    case 'en':
      return 'Stage Failed';
    case 'ja':
      return 'クリア失敗';
    case 'zh-Hant':
      return '未能通關';
    default:
      return '未能通关';
  }
}

export function localizeWinner(lang: ReplayLanguage, winner: bigint): string {
  if (winner <= 0n) {
    switch (lang) {
      case 'en':
        return 'No winner recorded';
      case 'ja':
        return '勝者記録なし';
      case 'zh-Hant':
        return '未記錄獲勝方';
      default:
        return '未记录获胜方';
    }
  }
  return localizeWinnerLabel(lang, winner.toString());
}

export function localizeResult(lang: ReplayLanguage, winner: bigint): string {
  if (winner > 0n) return localizeVictory(lang);
  switch (lang) {
    case 'en':
      return 'Finished';
    case 'ja':
      return '終了';
    case 'zh-Hant':
      return '已結束';
    default:
      return '已结束';
  }
}

export function localizeAwards(lang: ReplayLanguage, awards: string): string {
  if (!awards) {
    switch (lang) {
      case 'en':
        return 'No awards recorded';
      case 'ja':
        return '報酬記録なし';
      case 'zh-Hant':
        return '未記錄獎勵';
      default:
        return '未记录奖励';
    }
  }
  return awards;
}

export function localizeFinalStatus(
  lang: ReplayLanguage,
  isHeroNull: boolean,
  isBot: boolean,
  hp: number,
): string {
  if (isHeroNull) {
    if (isBot) {
      switch (lang) {
        case 'en':
          return 'Bot placeholder · No final data';
        case 'ja':
          return 'BOTプレースホルダー · 最終データなし';
        case 'zh-Hant':
          return '機器人佔位 · 無末局英雄數據';
        default:
          return '机器人占位 · 无末局英雄数据';
      }
    }
    switch (lang) {
      case 'en':
        return 'No final hero data';
      case 'ja':
        return '最終ヒーローデータなし';
      case 'zh-Hant':
        return '無末局英雄數據';
      default:
        return '无末局英雄数据';
    }
  }

  if (hp > 0) {
    switch (lang) {
      case 'en':
        return 'Survived until settlement';
      case 'ja':
        return '決着まで生存';
      case 'zh-Hant':
        return '存活至結算';
      default:
        return '存活至结算';
    }
  }

  switch (lang) {
    case 'en':
      return 'HP reached 0 at settlement';
    case 'ja':
      return '決着時HPが0';
    case 'zh-Hant':
      return '結算時生命值為 0';
    default:
      return '结算时生命值为 0';
  }
}

export function localizeRelicSource(
  lang: ReplayLanguage,
  _level: number,
  supLv: number,
  purchaseCost: number,
): string {
  if (purchaseCost > 0) {
    switch (lang) {
      case 'en':
        return 'Relic Tile Purchase';
      case 'ja':
        return 'レリックマス購入';
      case 'zh-Hant':
        return '籌碼地塊購買';
      default:
        return '筹码地块购买';
    }
  }
  if (supLv > 0) {
    switch (lang) {
      case 'en':
        return 'Star Up';
      case 'ja':
        return '昇格';
      case 'zh-Hant':
        return '升星';
      default:
        return '升星';
    }
  }
  switch (lang) {
    case 'en':
      return 'Mission';
    case 'ja':
      return 'ミッション';
    case 'zh-Hant':
      return '任務';
    default:
      return '任务';
  }
}

export function relicSourceIcon(assets: AssetLocator, source: string): string {
  if (
    source.includes('购买') ||
    source.includes('商店') ||
    source.includes('地块') ||
    source.includes('Purchase') ||
    source.includes('購入')
  ) {
    return eventIcon(assets, 'shop');
  }
  if (source.includes('升星') || source.includes('Star') || source.includes('昇格')) {
    return eventIcon(assets, 'attribute');
  }
  if (
    source.includes('任务') ||
    source.includes('Mission') ||
    source.includes('ミッション') ||
    source.includes('任務')
  ) {
    return eventIcon(assets, 'mission');
  }
  return eventIcon(assets, 'relic');
}

export function monsterStatusText(lang: ReplayLanguage, key: string): string {
  switch (key) {
    case 'defeated':
      switch (lang) {
        case 'en':
          return 'Defeated';
        case 'ja':
          return '撃破';
        case 'zh-Hant':
          return '被擊敗';
        default:
          return '被击败';
      }
    case 'deathOnly':
      switch (lang) {
        case 'en':
          return 'Defeated (spawn not captured)';
        case 'ja':
          return '撃破（出現未記録）';
        case 'zh-Hant':
          return '被擊敗（未捕獲出生）';
        default:
          return '被击败（未捕获出生）';
      }
    case 'left':
      switch (lang) {
        case 'en':
          return 'Left (defeat not recorded)';
        case 'ja':
          return '離脱（撃破未記録）';
        case 'zh-Hant':
          return '離場（未記錄擊敗）';
        default:
          return '离场（未记录击败）';
      }
    default:
      switch (lang) {
        case 'en':
          return 'Survived to settlement';
        case 'ja':
          return '決着まで生存';
        case 'zh-Hant':
          return '存活至結算';
        default:
          return '存活至结算';
      }
  }
}
