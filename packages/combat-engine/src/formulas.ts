import type { CombatantState, StatName } from "./types.js";

// Simple memoization cache for stat() - keyed by combatant identity + stat name + effect count + hp/maxHp
// This avoids recomputing when the combatant's relevant state hasn't changed
const statCache = new WeakMap<CombatantState, Map<StatName, { value: number; effectCount: number; hp: number; maxHp: number; effectHash: number }>>();

function getStatCacheSignature(combatant: CombatantState): { effectCount: number; hp: number; maxHp: number; effectHash: number } {
  // Hash of effect kinds + stat + amount + sourceId to detect effect replacements without count change
  let effectHash = 0;
  for (const effect of combatant.effects) {
    effectHash = (effectHash * 31 + effect.kind.length) ^ effect.kind.charCodeAt(0);
    if (effect.stat) {
      effectHash = (effectHash * 31 + effect.stat.length) ^ effect.stat.charCodeAt(0);
    }
    effectHash ^= (effect.amount ?? 0) * 17;
    if (effect.sourceId) {
      for (let i = 0; i < effect.sourceId.length; i++) {
        effectHash = (effectHash * 31) ^ effect.sourceId.charCodeAt(i);
      }
    }
  }
  return {
    effectCount: combatant.effects.length,
    hp: combatant.hp,
    maxHp: combatant.maxHp,
    effectHash,
  };
}

/** R-L17. Sem teto e sem piso. */
export function paGain(speed: number): number {
  return Math.floor(speed) + 4;
}

export function stat(combatant: CombatantState, name: StatName): number {
  // Check cache
  let combatantCache = statCache.get(combatant);
  const signature = getStatCacheSignature(combatant);
  if (combatantCache) {
    const cached = combatantCache.get(name);
    if (cached && cached.effectCount === signature.effectCount && cached.hp === signature.hp && cached.maxHp === signature.maxHp && cached.effectHash === signature.effectHash) {
      return cached.value;
    }
  } else {
    combatantCache = new Map();
    statCache.set(combatant, combatantCache);
  }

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
  const wearsTournamentTrophy = combatant.passives.includes("equipment-trofeu-torneio")
    || combatant.borrowedPassives.includes("equipment-trofeu-torneio");
  const furyBonus = name === "attack" && !wearsTournamentTrophy
    ? combatant.effects
      .filter((effect) => effect.kind === "fury")
      .reduce((sum, effect) => sum + 10 * (effect.amount ?? 0), 0)
    : 0;
  const pipHeat = name === "critRate"
    && (combatant.passives.includes("equipment-chapeu-fantasia")
      || combatant.borrowedPassives.includes("equipment-chapeu-fantasia"))
    && (combatant.spriteId.startsWith("pip-") || combatant.pipDisguise !== undefined)
    ? Math.min(10, combatant.effects.find((effect) =>
      effect.kind === "heat" && effect.sourceId === "equipment-chapeu-fantasia",
    )?.amount ?? 0) * 5
    : 0;
  const fullHealthWizardHatBonus = name === "imagination"
    && combatant.hp === combatant.maxHp
    && !combatant.spriteId.startsWith("pip-")
    && combatant.pipDisguise === undefined
    && (combatant.passives.includes("equipment-chapeu-fantasia")
      || combatant.borrowedPassives.includes("equipment-chapeu-fantasia"))
    ? 30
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
    + furyBonus + beaverCrownBonus + speedScaling + threatCritBonus
    + pipHeat + fullHealthWizardHatBonus;
  const finalValue = name === "speed" ? Math.floor(result) : result;

  // Store in cache
  combatantCache.set(name, { value: finalValue, ...signature });
  return finalValue;
}

// Export for cache invalidation if needed
export function clearStatCache(combatant?: CombatantState): void {
  if (combatant) {
    statCache.delete(combatant);
  } else {
    // Can't easily clear WeakMap entirely, but individual entries will be GC'd
  }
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