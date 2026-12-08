import type { AttackBonusDetail } from './types';

export const COIN_HAMMER_ID = 50043;
export const FLASHLIGHT_ID = 50013;
export const KNIFE_BASIC_ID = 50010;
export const KNIFE_SHARP_ID = 50011;

export const COIN_HAMMER_GOLD_THRESHOLD = 20;
export const COIN_HAMMER_GOLD_PERCENT = 30;
export const FLASHLIGHT_SALARY_PER_ATK = 4;

export interface RelicAtkBonusInput {
  hasCoinHammer: boolean;
  hasFlashlight: boolean;
  hasKnifeBasic: boolean;
  hasKnifeSharp: boolean;
  gold: number;
  cureLayers: number;
  salaryLayers: number;
  hp: number;
  maxHp: number;
}

export interface RelicAtkBonusEvaluation {
  baseAttack: number;
  bonusAttack: number;
  totalAttack: number;
  items: AttackBonusDetail[];
}

export function isFullHp(input: RelicAtkBonusInput): boolean {
  return input.maxHp > 0 && input.hp > 0 && input.hp >= input.maxHp;
}

export function evaluateRelicAtkBonus(
  baseAttack: number,
  input: RelicAtkBonusInput,
): RelicAtkBonusEvaluation {
  const items: AttackBonusDetail[] = [];
  let bonusSum = 0;

  if (input.hasCoinHammer && input.gold > COIN_HAMMER_GOLD_THRESHOLD) {
    const value = Math.trunc((input.gold * COIN_HAMMER_GOLD_PERCENT + 50) / 100);
    if (value > 0) {
      items.push({ relicId: COIN_HAMMER_ID, name: '星币锤', value });
      bonusSum += value;
    }
  }

  if (input.hasFlashlight && input.salaryLayers > 0) {
    const value = Math.trunc(input.salaryLayers / FLASHLIGHT_SALARY_PER_ATK);
    if (value > 0) {
      items.push({ relicId: FLASHLIGHT_ID, name: '手电筒', value });
      bonusSum += value;
    }
  }

  if (isFullHp(input) && input.cureLayers > 0) {
    if (input.hasKnifeBasic) {
      items.push({ relicId: KNIFE_BASIC_ID, name: '美工刀-初级', value: input.cureLayers });
      bonusSum += input.cureLayers;
    }
    if (input.hasKnifeSharp) {
      items.push({ relicId: KNIFE_SHARP_ID, name: '美工刀-锋利', value: input.cureLayers });
      bonusSum += input.cureLayers;
    }
  }

  return {
    baseAttack,
    bonusAttack: bonusSum,
    totalAttack: baseAttack + bonusSum,
    items,
  };
}
