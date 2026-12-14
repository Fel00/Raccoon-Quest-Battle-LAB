import type { CombatantState, StatName } from "./types.js";

/** R-L17. Sem teto e sem piso. */
export function paGain(speed: number): number {
  return Math.floor(speed) + 4;
}

export function stat(combatant: CombatantState, name: StatName): number {
  const base = combatant.base[name];
  const modifiers = combatant.effects.filter((effect) =>
    (effect.kind === "stat" || (effect.kind === "corrosion" && name === "defense"))
    && effect.stat === name,
  );
  const flat = modifiers
    .filter((effect) => !effect.percentage)
    .reduce((sum, effect) => sum + (effect.amount ?? 0), 0);
  const percent = modifiers
    .filter((effect) => effect.percentage)
    .reduce((sum, effect) => sum + (effect.amount ?? 0), 0);
  const plaguePercent = combatant.effects
    .filter((effect) => effect.kind === "plague")
    .reduce((sum, effect) => sum - 20 * (effect.amount ?? 1), 0);
  const furyBonus = name === "attack"
    ? combatant.effects
      .filter((effect) => effect.kind === "fury")
      .reduce((sum, effect) => sum + 10 * (effect.amount ?? 0), 0)
    : 0;
  const hasBeaverCrown = combatant.passives.includes("equipment-elmo-rei-castor")
    || combatant.borrowedPassives.includes("equipment-elmo-rei-castor");
  const beaverCrownBonus = hasBeaverCrown
    && combatant.hp / combatant.maxHp > 0.5
    && (name === "attack" || name === "imagination")
    ? 20
    : 0;
  const speedScaling = name === "critRate"
    && (combatant.passives.includes("equipment-cartola-magico")
      || combatant.borrowedPassives.includes("equipment-cartola-magico"))
    ? stat(combatant, "speed") * 2
    : 0;
  const threatCritBonus = name === "critRate"
    && (combatant.passives.includes("equipment-escorredor-macarrao")
      || combatant.borrowedPassives.includes("equipment-escorredor-macarrao"))
    && combatant.effects.some((effect) => effect.kind === "threat")
    ? 10
    : 0;
  const result = base + flat + base * (percent + plaguePercent) / 100
    + furyBonus + beaverCrownBonus + speedScaling + threatCritBonus;
  return name === "speed" ? Math.floor(result) : result;
}

/**
 * R-L20. Pontos já estão no número recebido.
 * Defesa positiva: 0 a 100 = 0,5% por ponto; 101 a 200 = 0,25% adicional;
 * acima de 200 = 0,1% adicional, com redução máxima de 100%.
 * Defesa negativa usa 0,5% de vulnerabilidade por ponto.
 * Crítico não chama esta função.
 */
export function defenseMultiplier(defensePoints: number, reduction = 0): number {
  const reduced = defensePoints * (1 - reduction);
  if (reduced < 0) {
    return 1 + Math.abs(reduced) * 0.005;
  }

  let damageReduction = 0;
  if (reduced <= 100) {
    damageReduction = reduced * 0.005;
  } else if (reduced <= 200) {
    damageReduction = 0.50 + (reduced - 100) * 0.0025;
  } else {
    damageReduction = 0.75 + (reduced - 200) * 0.001;
  }

  return 1 - Math.min(1, damageReduction);
}

/** R-L22. Taxa crítica e velocidade entram em pontos. Teto 100%. */
export function bleedCleanseChance(critRate: number, speed: number): number {
  return Math.min(100, 30 + critRate + speed) / 100;
}

/**
 * Precisão usada na rolagem, em pontos de 0 a 100.
 * R-L18 e R-L21.
 */
export function precisionForHit(
  combatant: CombatantState,
  options: { delta?: number; cannotReduce?: boolean } = {},
): number {
  const base = combatant.base.precision;
  const mods = combatant.effects
    .filter((effect) => effect.kind === "stat" && effect.stat === "precision")
  const flatMods = mods.filter((effect) => !effect.percentage).map((effect) => effect.amount ?? 0);
  const percentageMods = mods.filter((effect) => effect.percentage).map((effect) => effect.amount ?? 0);
  const usedFlatMods = options.cannotReduce ? flatMods.filter((amount) => amount > 0) : flatMods;
  const usedPercentageMods = options.cannotReduce
    ? percentageMods.filter((amount) => amount > 0)
    : percentageMods;
  const delta = options.delta ?? 0;
  const usedDelta = options.cannotReduce && delta < 0 ? 0 : delta;
  const raw = base
    + usedFlatMods.reduce((sum, amount) => sum + amount, 0)
    + base * usedPercentageMods.reduce((sum, amount) => sum + amount, 0) / 100
    + usedDelta;
  return Math.min(100, Math.max(0, raw));
}

export function critForHit(combatant: CombatantState, bonus = 0): number {
  return stat(combatant, "critRate") + bonus;
}

/** Dano de um golpe já sabido como acerto. Crítico ignora defesa e não multiplica. R-015, R-L02. */
export function strikeDamage(power: number, multiplier: number, defense: number, crit: boolean, defenseReduction = 0): number {
  const raw = power * multiplier;
  if (crit) return raw;
  return raw * defenseMultiplier(defense, defenseReduction);
}

/** R-026. Sangramento perde 5% da vida máxima após a ação do portador. */
export const BLEED_FRACTION_OF_MAX_HP = 0.05;

export function bleedDamage(maxHp: number): number {
  return maxHp * BLEED_FRACTION_OF_MAX_HP;
}
