/** Versão do motor. Muda quando a resolução de uma regra muda. */
export const ENGINE_VERSION = "0.2.6";

/** Conjunto de decisões do registro usadas por este motor. */
export const RULES_VERSION = "2026-12-28";

export type SideId = "a" | "b";

export type StatName = "attack" | "imagination" | "defense" | "speed" | "precision" | "critRate";

export type EffectKind =
  | "bleed"
  | "stun"
  | "hidden"
  | "damage-immunity"
  | "threat"
  | "stat"
  | "guard"
  | "corrosion"
  | "instability"
  | "serpent-mark"
  | "ferron-mark"
  | "rules-of-pip"
  | "imagination-defense"
  | "camouflage"
  | "imaginary-barrier"
  | "next-damage-reduction"
  | "stun-immunity"
  | "ability-seal"
  | "malediction"
  | "healing-reduction"
  | "cooperation"
  | "grand-band"
  | "hidden-immunity"
  | "evasion"
  | "physical-reflection"
  | "critical-immunity"
  | "guardian-counter"
  | "egg-strategy"
  | "witness"
  | "scene-swap-tragedy"
  | "scene-swap-comedy"
  | "death-omen"
  | "plague"
  | "fury"
  | "heat"
  | "rhythm"

/**
 * Duração em turnos cai na ação seguinte do portador (não na ação que aplicou).
 * Duração em rodadas cai no fim de cada rodada, e a rodada da aplicação conta.
 */
export interface EffectDef {
  kind: EffectKind;
  /** Chance de 0 a 1. Omitir = certeza, se o golpe acertou. */
  chance?: number;
  fallbackOnFailure?: EffectDef;
  turns?: number;
  rounds?: number;
  stat?: StatName;
  amount?: number;
  percentage?: boolean;
  abilityId?: string;
  sourceId?: string;
}

export interface AbilityDef {
  id: string;
  name: string;
  description?: string;
  /** Substitui os 10 PA quando presente. R-L11. */
  cost?: number;
  target: "enemy" | "ally" | "any" | "self" | "enemies" | "allies" | "none";
  power?: "physical" | "imaginary";
  powerStat?: StatName;
  powerOwnerStat?: StatName;
  combineAttackAndImagination?: boolean;
  /** Multiplicador do atributo de dano. Cada golpe rola erro e crítico. */
  multiplier?: number;
  /** Multiplicador usado em vez do normal quando o golpe é crítico. */
  criticalMultiplier?: number;
  /** Quantidade de golpes. Cada um rola à parte. R-L02. */
  hits?: number;
  /** Multiplicador de dano aplicado a um segundo oponente aleatório. */
  randomSecondaryTargetMultiplier?: number;
  /** Soma na taxa crítica do personagem, em pontos percentuais. R-L19. */
  critBonus?: number;
  critDamageBonus?: number;
  /** Alteração de precisão só deste uso, em pontos percentuais. */
  precisionDelta?: number;
  cannotMiss?: boolean;
  cannotMissTargetEffect?: EffectKind;
  /** Ignora penalidades que reduziriam a precisão deste uso. */
  precisionCannotBeReduced?: boolean;
  /** Fração da defesa, já somada em pontos, que este golpe remove antes do teto. R-L20. */
  defenseReduction?: number;
  heal?: {
    flat?: number;
    stat?: "attack" | "imagination" | "defense" | "speed";
    targetStat?: "attack" | "imagination" | "defense" | "speed";
    ownerStat?: "attack" | "imagination" | "defense" | "speed";
    multiplier?: number;
  };
  effects?: EffectDef[];
  selfEffects?: EffectDef[];
  conditionalMultiplier?: { actorEffect?: EffectKind; targetEffect?: EffectKind; amount: number };
  conditionalEffects?: { targetEffect: EffectKind; effects: EffectDef[] };
  conditionalPAGain?: { targetEffect: EffectKind; amount: number };
  conditionalAreaHit?: {
    targetEffect: EffectKind;
    multiplier: number;
    power: "physical" | "imaginary";
    effects?: EffectDef[];
  };
  classConditionalEffects?: { targetClass: string; effects: EffectDef[] };
  conditionalHit?: {
    always?: boolean;
    targetEffect?: EffectKind;
    targetHealthBelowFraction?: number;
    multiplier: number;
    power?: "physical" | "imaginary";
    guaranteeCriticalBelowHealthFraction?: number;
    gainPAOnHit?: number;
  };
  healingHits?: number;
  conditionalCritBonus?: { actorEffect?: EffectKind; targetEffect?: EffectKind; amount: number };
  onHiddenSelfEffects?: EffectDef[];
  instabilityReaction?: {
    initialMultiplier: number;
    chainMultiplier: number;
    defenseReduction: number;
    maxDefenseReduction: number;
  };
  onCriticalSelfEffects?: EffectDef[];
  onNonCriticalSelfEffects?: EffectDef[];
  criticalHealFractionOfMaxHp?: number;
  gainPA?: number;
  paDrain?: number;
  consumeTargetEffectGainPA?: number;
  selfDamageFraction?: number;
  selfDamagePerHitFraction?: number;
  useBelowHealthFraction?: number;
  healFractionOfMaxHp?: number;
  copyLastAbility?: boolean;
  targetMustHaveEffect?: EffectKind;
  consumeTargetEffect?: EffectKind;
  removeTargetEffect?: EffectKind;
  consumeActorEffect?: EffectKind;
  condemnation?: boolean;
  allyTargetEffect?: {
    damageMultiplier?: number;
    healActor?: { stat: "attack" | "imagination" | "defense" | "speed"; multiplier: number };
    targetEffects?: EffectDef[];
    actorEffects?: EffectDef[];
    actorGainPA?: number;
  };
  nextAttackCritBonus?: number;
  prepareNextAttackMultiplier?: number;
  prepareNextAttackArea?: boolean;
  stunnedTurnHealingFractions?: number[];
  canTargetHidden?: boolean;
  ignoreThreat?: boolean;
  targetMustHaveClass?: string;
  targetSpeedGreaterThanActor?: boolean;
  passTurn?: boolean;
  copyTargetPassives?: boolean;
  camouflage?: { amount: number; turns: number; alliesBelowHealthFraction: number };
  fieldEffect?: {
    kind: "sala-brincadeira";
    rounds: number;
    description: string;
  };
  cooldownRounds?: number;
  transferDebuff?: boolean;
  summon?: {
    templates: CombatantSetup[];
    count?: number;
    maxAlive?: number;
    maxAlivePerTemplate?: number;
    summonEachTemplate?: boolean;
    teamMaxAlive?: number;
    defenseOwnerStat?: StatName;
    durationTurns?: number;
    initialEffects?: EffectDef[];
  };
}

export interface CombatantTransformationSetup {
  name: string;
  spriteId: string;
  spriteFolder?: "characters" | "enemies";
  combatClass?: string;
  maxHpDelta: number;
  statDeltas: Partial<Record<StatName, number>>;
  abilities: AbilityDef[];
  passives: string[];
  preserveAbilities?: boolean;
  passiveId?: string;
  hiddenOnTransform?: boolean;
}

export interface ItemDef {
  id: string;
  name: string;
  charges: number;
  target: AbilityDef["target"];
  heal?: AbilityDef["heal"];
  effects?: EffectDef[];
}

export interface CombatantSetup {
  id: string;
  spriteId?: string;
  spriteFolder?: "characters" | "enemies";
  name: string;
  side: SideId;
  combatClass?: string;
  maxHp: number;
  hp?: number;
  attack: number;
  imagination: number;
  defense: number;
  /** Velocidade de ficha. Também é a Velocidade base do desempate. */
  speed: number;
  precision?: number;
  critRate?: number;
  abilities?: AbilityDef[];
  passives?: string[];
  extraFlasks?: number;
  items?: ItemDef[];
  /** Uma vez por batalha, dano letal deixa com 1 de vida e Escondido por 1 rodada. */
  surviveLethalOnce?: boolean;
  transformation?: CombatantTransformationSetup;
  marketGems?: number;
  marketCoins?: number;
  marketCrown?: boolean;
  summonOwnerId?: string;
  summonSourceId?: string;
  summonTemplateId?: string;
  summonDurationTurns?: number;
  startingEffects?: EffectDef[];
}

export interface BattleSetup {
  seed: number;
  combatants: CombatantSetup[];
  startingProof?: number;
  proofVictoryThreshold?: number;
}

export interface ActiveEffect {
  id: string;
  kind: EffectKind;
  turnsLeft?: number;
  roundsLeft?: number;
  stat?: StatName;
  amount?: number;
  percentage?: boolean;
  abilityId?: string;
  /** A rodada em que Escondido foi ganho. R-025. */
  gainedRound?: number;
  sourceId?: string;
  sequence?: number;
}

export interface CombatantState {
  id: string;
  spriteId: string;
  spriteFolder?: "characters" | "enemies";
  name: string;
  side: SideId;
  combatClass?: string;
  maxHp: number;
  hp: number;
  alive: boolean;
  defeatHandled: boolean;
  base: {
    attack: number;
    imagination: number;
    defense: number;
    speed: number;
    precision: number;
    critRate: number;
  };
  pa: number;
  abilities: AbilityDef[];
  passives: string[];
  proofDamageUnlocked: boolean;
  extraFlasks: number;
  items: ItemDef[];
  effects: ActiveEffect[];
  borrowedPassives: string[];
  louiseLastStandUsed: boolean;
  surviveLethalOnce: boolean;
  surviveLethalUsed: boolean;
  transformation?: CombatantTransformationSetup;
  pipDisguise?: {
    name: string;
    spriteId: string;
    spriteFolder?: "characters" | "enemies";
    combatClass?: string;
    abilities: AbilityDef[];
  };
  classBorrowedAbilityIds: string[];
  underworldReviveUsed: boolean;
  deathExplosionUsed: boolean;
  marketGems: number;
  marketCoins: number;
  marketCrown: boolean;
  lastStunnedRound?: number;
  lastHiddenGainRound?: number;
  lastHiddenExitRound?: number;
  lastSerpentVisorPaGainAction?: number;
  lastGlassCrownPaGainAction?: number;
  nextAttackCritBonus: number;
  /** Ability id to round index when the ability is available again. */
  abilityReadyRounds: Record<string, number>;
  nextRoundPaBonus: number;
  passedTurnThisRound: boolean;
  offensiveActionThisRound: boolean;
  pendingAttack?: { abilityId: string; targetId?: string; multiplier: number; area?: boolean };
  stunnedTurnHealingFractions: number[];
  slowSteadyPassCount: number;
  neutralizeStatusModsAfterNextAction: boolean;
  summonOwnerId?: string;
  summonSourceId?: string;
  summonTemplateId?: string;
  summonTurnsRemaining?: number;
  charleyDepth?: number;
  meloraPollen?: number;
}

export type Phase = "round-start" | "awaiting" | "ended";

export interface BattleEvent {
  type: string;
  [key: string]: unknown;
}

export interface BattleState {
  engineVersion: string;
  rulesVersion: string;
  seed: number;
  rng: number;
  round: number;
  phase: Phase;
  combatants: CombatantState[];
  fieldEffects: ActiveFieldEffect[];
  /** Ordem fixa desta rodada. Não é reordenada no meio do esgotamento. R-L13. */
  queue: string[];
  queueIndex: number;
  activeId: string | null;
  winner: SideId | "draw" | null;
  endReason: string | null;
  /** Shared, once-per-round count while a living Prova user is present. */
  proof: number;
  proofVictoryThreshold: number;
  loveProof: Record<SideId, number> | null;
  horsemenRotationIndex: number;
  lastAbility: AbilityDef | null;
  effectSequence: number;
  events: BattleEvent[];
  actions: PlayerAction[];
}

export interface TurnForecastEntry {
  combatantId: string;
  round: number;
  roundBoundaryBefore: boolean;
}

export interface ActiveFieldEffect {
  kind: "sala-brincadeira";
  roundsLeft: number;
  description: string;
}

export interface PlayerAction {
  combatantId: string;
  kind: "ability" | "item" | "pass";
  abilityId?: string;
  itemId?: string;
  targetId?: string;
}

export class IllegalActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IllegalActionError";
  }
}
