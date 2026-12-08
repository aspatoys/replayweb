import assetManifestJson from './generated/asset-manifest.json';

const ASSET_MANIFEST = assetManifestJson as Record<string, string>;

function stemOf(rawName: string): string {
  const cleaned = rawName.replace(/\\/g, '/').split('/').pop() ?? '';
  const dot = cleaned.lastIndexOf('.');
  return dot > 0 ? cleaned.slice(0, dot) : cleaned;
}

export class AssetLocator {
  private readonly manifest: Record<string, string>;

  constructor(manifest: Record<string, string> = ASSET_MANIFEST) {
    this.manifest = manifest;
  }

  map(id: number, hints: string[] = []): string {
    return this.find('Maps', [...hints, String(id)]);
  }

  character(id: number, hints: string[] = []): string {
    return this.find('Characters', [...hints, `UT_Hero_ProfilePhoto_${id}`, `UT_Item_Hero_${id}`, String(id)]);
  }

  relic(id: number, hints: string[] = []): string {
    return this.find('Relics', [...hints, `UT_Relic_${id}`, String(id)]);
  }

  monster(id: number, hints: string[] = []): string {
    const card = this.find('Monsters', [...hints, `UT_Monster_Card_${id}`, String(id)]);
    return card.length > 0 ? card : this.find('Monsters', [`UT_Monster_Bust_${id}_0`]);
  }

  item(id: number): string {
    return this.find('Items', [`UT_Item_${id}`, String(id)]);
  }

  card(id: number): string {
    return this.find('Cards', [`UT_HandCard_${id}`, String(id)]);
  }

  skill(id: number): string {
    return this.find('Skills', [`UT_Skill_${id}`, String(id)]);
  }

  buff(id: number): string {
    return this.find('Buffs', [`UT_Buff_${id}`, String(id)]);
  }

  land(id: number): string {
    return this.find('Lands', [`UT_Land_${id}`, String(id)]);
  }

  event(key: string): string {
    return this.find('Events', [key]);
  }

  named(...names: string[]): string {
    return this.find('UI', names);
  }

  private find(folder: string, names: string[]): string {
    const folderLower = folder.toLowerCase();
    for (const rawName of names) {
      if (!rawName || !rawName.trim()) continue;
      const stem = stemOf(rawName).toLowerCase();
      if (!stem) continue;
      const hit = this.manifest[`${folderLower}/${stem}`];
      if (hit) return hit;
    }
    return '';
  }
}
