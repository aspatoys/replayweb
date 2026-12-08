import type { GameDataBundle, ReplayLanguage } from './types';

export class ConfigCatalog {
  private readonly data: GameDataBundle;
  private readonly bossSet: Set<number>;

  constructor(data: GameDataBundle) {
    this.data = data;
    this.bossSet = new Set(data.bossMonsters);
  }

  get language(): ReplayLanguage {
    return this.data.language;
  }

  get unknownCharacter(): string {
    switch (this.language) {
      case 'en':
        return 'Unknown Character';
      case 'ja':
        return '未知のキャラクター';
      default:
        return '未知角色';
    }
  }

  character(id: number): string {
    const found = this.data.characters[String(id)];
    if (found !== undefined) return found;
    if (id === 0) return this.unknownCharacter;
    switch (this.language) {
      case 'en':
        return `Character ${id}`;
      case 'ja':
        return `キャラクター ${id}`;
      default:
        return `角色 ${id}`;
    }
  }

  characterNick(id: number): string {
    return this.data.characterNicks[String(id)] ?? '';
  }

  get unknownMap(): string {
    switch (this.language) {
      case 'en':
        return 'Unknown Map';
      case 'ja':
        return '未知のマップ';
      case 'zh-Hant':
        return '未知地圖';
      default:
        return '未知地图';
    }
  }

  map(id: number): string {
    const found = this.data.maps[String(id)];
    if (found !== undefined) return found;
    if (id === 0) return this.unknownMap;
    switch (this.language) {
      case 'en':
        return `Map ${id}`;
      case 'ja':
        return `マップ ${id}`;
      case 'zh-Hant':
        return `地圖 ${id}`;
      default:
        return `地图 ${id}`;
    }
  }

  get unknownMonster(): string {
    switch (this.language) {
      case 'en':
        return 'Unknown Monster';
      case 'ja':
        return '未知のモンスター';
      default:
        return '未知怪物';
    }
  }

  monster(id: number): string {
    const found = this.data.monsters[String(id)];
    if (found !== undefined) return found;
    if (id === 0) return this.unknownMonster;
    switch (this.language) {
      case 'en':
        return `Monster ${id}`;
      case 'ja':
        return `モンスター ${id}`;
      default:
        return `怪物 ${id}`;
    }
  }

  item(id: number): string {
    const found = this.data.items[String(id)];
    if (found !== undefined) return found;
    switch (this.language) {
      case 'en':
        return `Item ${id}`;
      case 'ja':
        return `アイテム ${id}`;
      default:
        return `物品 ${id}`;
    }
  }

  card(id: number): string {
    const found = this.data.cards[String(id)];
    if (found && found.length > 0) return found;
    switch (this.language) {
      case 'en':
        return `Card ${id}`;
      case 'ja':
        return `カード ${id}`;
      default:
        return `卡牌 ${id}`;
    }
  }

  eventDetail(id: number): { name: string; description: string } {
    const found = this.data.events[String(id)];
    return found ? { name: found.name, description: found.description } : { name: this.card(id), description: '' };
  }

  skill(id: number): string {
    const found = this.data.skills[String(id)];
    if (found && found.name.length > 0) return found.name;
    switch (this.language) {
      case 'en':
        return `Skill ${id}`;
      case 'ja':
        return `スキル ${id}`;
      default:
        return `技能 ${id}`;
    }
  }

  skillDetail(id: number): { name: string; description: string } {
    const found = this.data.skills[String(id)];
    return found ? { name: found.name, description: found.description } : { name: this.skill(id), description: '' };
  }

  buff(id: number): string {
    const found = this.data.buffs[String(id)];
    if (found && found.name.length > 0) return found.name;
    switch (this.language) {
      case 'en':
        return `Buff ${id}`;
      case 'ja':
        return `バフ ${id}`;
      default:
        return `状态 ${id}`;
    }
  }

  buffDetail(id: number): { name: string; description: string; icon: string } {
    const found = this.data.buffs[String(id)];
    return found
      ? { name: found.name, description: found.description, icon: found.icon }
      : { name: this.buff(id), description: '', icon: '' };
  }

  land(landType: number): string {
    const found = this.data.lands[String(landType)];
    if (found && found.name.length > 0) return found.name;
    switch (this.language) {
      case 'en':
        return `Tile ${landType}`;
      case 'ja':
        return `マス ${landType}`;
      case 'zh-Hant':
        return `地塊 ${landType}`;
      default:
        return `地块 ${landType}`;
    }
  }

  landDetail(landType: number): { name: string; description: string; icon: string } {
    const found = this.data.lands[String(landType)];
    return found
      ? { name: found.name, description: found.description, icon: found.icon }
      : { name: this.land(landType), description: '', icon: '' };
  }

  relic(id: number): string {
    const found = this.data.relics[String(id)];
    if (found !== undefined) return found.name;
    switch (this.language) {
      case 'en':
        return `Relic ${id}`;
      case 'ja':
        return `レリック ${id}`;
      case 'zh-Hant':
        return `籌碼 ${id}`;
      default:
        return `筹码 ${id}`;
    }
  }

  relicQuality(id: number): string {
    const found = this.data.relics[String(id)];
    if (found !== undefined) return found.quality;
    switch (this.language) {
      case 'en':
        return 'Unknown';
      case 'ja':
        return '不明';
      default:
        return '未知';
    }
  }

  cardAssets(id: number): string[] {
    return this.data.cardAssets[String(id)] ?? [];
  }

  characterAssets(id: number): string[] {
    return this.data.characterAssets[String(id)] ?? [];
  }

  mapAssets(id: number): string[] {
    return this.data.mapAssets[String(id)] ?? [];
  }

  monsterAssets(id: number): string[] {
    return this.data.monsterAssets[String(id)] ?? [];
  }

  relicAssets(id: number): string[] {
    return this.data.relicAssets[String(id)] ?? [];
  }

  isBossMonster(id: number): boolean {
    return this.bossSet.has(id);
  }
}
