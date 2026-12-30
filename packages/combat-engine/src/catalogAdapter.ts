import type { AbilityDef, EffectDef } from "./types.js";
import type { CatalogAbility } from "@raccoon/game-data";

type AbilityTarget = AbilityDef["target"];

// Performance cache for toCombatAbility - WeakMap allows GC when CatalogAbility is no longer referenced
const combatAbilityCache = new WeakMap<CatalogAbility, AbilityDef | null>();

// Performance cache for equipment abilities - simple Map since equipment IDs are strings
const equipmentAbilityCache = new Map<string, AbilityDef | null>();

function cloneAbility(ability: AbilityDef | null): AbilityDef | null {
  return ability === null ? null : structuredClone(ability);
}

const explicitAbilities: Record<string, Partial<AbilityDef> | null> = {
  pressagio: {
    target: "enemy",
    effects: [{ kind: "death-omen", turns: 3, sourceId: "morte" }],
  },
  "corte-do-ceifador": {
    target: "enemy",
    power: "physical",
    multiplier: 1,
    conditionalHit: {
      targetEffect: "death-omen",
      multiplier: 2,
      power: "imaginary",
      guaranteeCriticalBelowHealthFraction: 0.5,
      gainPAOnHit: 4,
    },
  },
  "corte-lendario": { target: "enemy", power: "physical", multiplier: 0.5 },
  "golpe-furia": { target: "enemy", power: "physical", multiplier: 2 },
  "arte-guerra": { target: "enemy", power: "physical", multiplier: 0.4 },
  enxame: {
    target: "enemies",
    power: "imaginary",
    multiplier: 0.5,
    conditionalHit: { targetEffect: "plague", multiplier: 0.5, power: "imaginary" },
  },
  "plantar-praga": {
    target: "enemy",
    effects: [{ kind: "plague", amount: 1 }],
  },
  "dar-parte": { target: "ally", heal: { flat: 200 } },
  "grito-vazio": { target: "enemy", power: "imaginary", multiplier: 1 },
  "beijo-amor": {
    target: "ally",
    heal: { stat: "imagination", multiplier: 0.5 },
    healingHits: 4,
  },
  "fruto-compaixao": {
    target: "allies",
    heal: { stat: "imagination", multiplier: 0.25 },
    healingHits: 1,
  },
  "golpe-rapido-raposa": {
    target: "enemy",
    power: "physical",
    multiplier: 1,
    effects: [{ kind: "stun", turns: 1 }],
  },
  "avancar-predar": {
    target: "enemy",
    power: "physical",
    multiplier: 1,
    conditionalHit: {
      targetHealthBelowFraction: 0.25,
      multiplier: 2,
      power: "physical",
    },
  },
  "maple-esconder": {
    target: "self",
    passTurn: true,
    selfEffects: [{ kind: "hidden", turns: 1 }],
  },
  "maple-chuva-nozes": {
    target: "enemies",
    power: "imaginary",
    multiplier: 0.8,
  },
  "arranhao-explorador": {
    target: "enemy",
    power: "physical",
    multiplier: 1,
    selfEffects: [{ kind: "hidden", chance: 0.3, turns: 1 }],
  },
  "chicote-explorador": {
    target: "enemy",
    power: "physical",
    multiplier: 1.25,
    conditionalHit: {
      targetHealthBelowFraction: 0.5,
      multiplier: 1,
      power: "imaginary",
    },
  },
  "armadilha-ancestral": {
    target: "none",
    summon: {
      maxAlive: 2,
      initialEffects: [{ kind: "hidden" }],
      templates: [{
        id: "armadilha-ancestral",
        spriteFolder: "characters",
        name: "Armadilha Ancestral",
        side: "a",
        combatClass: "Aventureiro",
        maxHp: 1,
        attack: 0,
        imagination: 0,
        defense: 0,
        speed: 0,
        abilities: [],
        passives: ["raider-trap"],
      }],
    },
  },
  "tesouro-amaldicoado": {
    target: "enemy",
    power: "physical",
    multiplier: 0.75,
    precisionDelta: -10,
  },
  emboscada: {
    target: "enemy",
    power: "imaginary",
    multiplier: 1,
    conditionalMultiplier: { actorEffect: "hidden", amount: 0.5 },
  },
  "explosao-instavel": {
    target: "enemy",
    power: "imaginary",
    multiplier: 1.5,
    critBonus: 40,
    onCriticalSelfEffects: [{ kind: "stat", stat: "imagination", amount: 30, turns: 2 }],
    onNonCriticalSelfEffects: [{ kind: "stun", turns: 1 }],
  },
  "lanca-da-oferta": {
    target: "enemy",
    power: "imaginary",
    multiplier: 1,
  },
  "braco-da-demanda": { target: "ally" },
  contratacao: {
    target: "self",
    heal: { stat: "imagination", multiplier: 2 },
  },
  "cancao-sobre-justica": {
    target: "enemy",
    power: "imaginary",
    multiplier: 1,
    effects: [{ kind: "witness" }],
    selfEffects: [{ kind: "threat", turns: 2 }],
  },
  "cancao-sobre-coragem": {
    target: "self",
    selfEffects: [{ kind: "stat", stat: "speed", amount: 4, turns: 10 }],
    selfDamageFraction: 0.5,
  },
  "golpe-com-pa": {
    target: "enemy",
    power: "physical",
    multiplier: 1.5,
    selfEffects: [{ kind: "stat", stat: "defense", amount: 20, turns: 10 }],
  },
  "cavar-tunel": {
    target: "enemy",
    power: "physical",
    multiplier: 1,
    selfEffects: [{ kind: "hidden", turns: 1 }],
  },
  emergir: {
    target: "enemy",
    power: "physical",
    powerStat: "defense",
    multiplier: 2,
    hits: 1,
    ignoreThreat: true,
  },
  "danca-da-colmeia": {
    target: "enemy",
    power: "imaginary",
    multiplier: 1,
  },
  "lanca-da-rainha": {
    target: "enemy",
    power: "imaginary",
    multiplier: 1,
    effects: [{ kind: "ferron-mark" }],
  },
  "conjurar-colmeia": {
    target: "none",
  },
  "golpe-cruzado": {
    target: "enemy",
    power: "physical",
    powerStat: "speed",
    multiplier: 6,
    hits: 2,
  },
  "investida-da-noite": {
    target: "enemy",
    power: "physical",
    powerStat: "speed",
    multiplier: 6,
    conditionalMultiplier: { actorEffect: "hidden", amount: 8 },
    onHiddenSelfEffects: [{ kind: "stat", stat: "speed", amount: 1, turns: 2 }],
  },
  "golpe-final": {
    target: "enemy",
    power: "physical",
    powerStat: "speed",
    multiplier: 1,
    conditionalHit: { targetEffect: "witness", multiplier: 10 },
    consumeTargetEffect: "witness",
    consumeTargetEffectGainPA: 10,
  },
  "mochila-suprimentos": {
    target: "ally",
    effects: [
      { kind: "stat", stat: "attack", amount: 10, turns: 2 },
      { kind: "stat", stat: "defense", amount: 10, turns: 2 },
      { kind: "stat", stat: "imagination", amount: 10, turns: 2 },
    ],
  },
  "troca-de-cena": {
    target: "any",
    effects: [{ kind: "scene-swap-tragedy" }],
  },
  "garras-rapidas": {
    target: "enemy",
    power: "physical",
    multiplier: 1,
    effects: [{
      kind: "bleed",
      chance: 0.5,
      turns: 2,
      fallbackOnFailure: { kind: "stun", turns: 1 },
    }],
  },
  "golpe-vento": {
    target: "enemy",
    power: "physical",
    multiplier: 0.3,
    hits: 3,
    precisionCannotBeReduced: true,
    selfEffects: [{ kind: "stat", stat: "imagination", amount: 20, turns: 1 }],
  },
  "sequencia-golpes": {
    target: "enemy",
    power: "imaginary",
    multiplier: 0.2,
    hits: 5,
    combineAttackAndImagination: true,
    selfEffects: [{ kind: "stat", stat: "imagination", amount: -30, turns: 2 }],
  },
  "alta-protecao": {
    target: "self",
    selfEffects: [{ kind: "imagination-defense", turns: 3 }],
  },
  "roubo-taticas": { target: "any", copyTargetPassives: true },
  "melodia-criativa": {
    target: "allies",
    effects: [{ kind: "stat", stat: "imagination", amount: 15, turns: 2 }],
  },
  "chocar-estrategia": {
    target: "self",
    passTurn: true,
    selfEffects: [
      { kind: "hidden", turns: 1 },
      { kind: "egg-strategy", turns: 1 },
    ],
  },
  "ovo-explosivo": {
    target: "enemy",
    power: "physical",
    multiplier: 2,
    conditionalMultiplier: { actorEffect: "egg-strategy", amount: 2 },
    conditionalCritBonus: { actorEffect: "egg-strategy", amount: 40 },
    consumeActorEffect: "egg-strategy",
  },
  "mudanca-ritmo": {
    target: "enemies",
    targetSpeedGreaterThanActor: false,
    effects: [{ kind: "stat", stat: "speed", amount: -4, turns: 1 }],
  },
  "bico-rapido": { target: "enemy", power: "physical", multiplier: 1 },
  trovao: {
    target: "enemy",
    power: "imaginary",
    multiplier: 1,
    criticalMultiplier: 3,
  },
  "melodia-acao": { target: "ally", gainPA: 7 },
  "melodia-graca": { target: "ally", heal: { stat: "speed", multiplier: 15 } },
  "machadada": {
    target: "enemy",
    power: "physical",
    multiplier: 1,
    precisionDelta: -40,
    selfEffects: [{ kind: "guard", turns: 1 }],
  },
  "golpe-perigoso": {
    target: "enemy",
    power: "physical",
    multiplier: 1,
    hits: 3,
    selfDamagePerHitFraction: 0.05,
  },
  "grito-guerra": { target: "self", effects: [{ kind: "threat", turns: 4 }] },
  perseguidor: {
    target: "enemy",
    power: "physical",
    multiplier: 1.5,
    ignoreThreat: true,
  },
  "guardian-fiel": {
    target: "self",
    selfEffects: [
      { kind: "threat", turns: 3 },
      { kind: "guardian-counter", turns: 3 },
    ],
  },
  "frasco-solvente": {
    target: "enemy",
    power: "imaginary",
    multiplier: 0.5,
    effects: [{ kind: "corrosion", turns: 5 }],
  },
  "catalisador-instavel": { target: "enemy", effects: [{ kind: "instability", turns: 5 }] },
  "reacao-explosiva": {
    target: "enemy",
    power: "imaginary",
    multiplier: 1,
    instabilityReaction: {
      initialMultiplier: 0.5,
      chainMultiplier: 0.5,
      defenseReduction: 5,
      maxDefenseReduction: 40,
    },
  },
  "fruto-tentacao": {
    target: "any",
    effects: [
      { kind: "serpent-mark" },
      { kind: "stat", stat: "attack", amount: 20 },
      { kind: "stat", stat: "imagination", amount: 20 },
    ],
  },
  "fruto-chefe": {
    target: "any",
    effects: [
      { kind: "serpent-mark" },
      { kind: "stat", stat: "attack", amount: 20 },
      { kind: "stat", stat: "imagination", amount: 20 },
    ],
  },
  "beijo-judas": {
    target: "any",
    power: "imaginary",
    multiplier: 3.5,
    critBonus: 90,
    targetMustHaveEffect: "serpent-mark",
    consumeTargetEffect: "serpent-mark",
    allyTargetEffect: {
      damageMultiplier: 0.5,
      healActor: { stat: "imagination", multiplier: 0.1 },
      targetEffects: [{ kind: "stat", stat: "defense", amount: -20 }],
      actorEffects: [
        { kind: "serpent-mark", turns: 4 },
        { kind: "stat", stat: "attack", amount: 20, turns: 4 },
        { kind: "stat", stat: "imagination", amount: 20, turns: 4 },
      ],
      actorGainPA: 10,
    },
  },
  "beijo-chefe": {
    target: "any",
    power: "imaginary",
    multiplier: 3.5,
    critBonus: 90,
    targetMustHaveEffect: "serpent-mark",
    consumeTargetEffect: "serpent-mark",
    allyTargetEffect: {
      damageMultiplier: 0.5,
      healActor: { stat: "imagination", multiplier: 0.1 },
      targetEffects: [{ kind: "stat", stat: "defense", amount: -20 }],
      actorEffects: [
        { kind: "serpent-mark", turns: 4 },
        { kind: "stat", stat: "attack", amount: 20, turns: 4 },
        { kind: "stat", stat: "imagination", amount: 20, turns: 4 },
      ],
      actorGainPA: 10,
    },
  },
  condenacao: {
    target: "enemy",
    power: "imaginary",
    multiplier: 0.5,
    condemnation: true,
    canTargetHidden: true,
  },
  "condenacao-chefe": {
    target: "enemy",
    power: "imaginary",
    multiplier: 0.5,
    condemnation: true,
    canTargetHidden: true,
  },
  "meditacao-harold": {
    target: "self",
    selfEffects: [{ kind: "stat", stat: "critRate", amount: 50, turns: 1 }],
  },
  camuflar: {
    target: "self",
    camouflage: { amount: 35, turns: 3, alliesBelowHealthFraction: 0.3 },
  },
  estocada: {
    target: "enemy",
    power: "physical",
    multiplier: 1,
    selfEffects: [{ kind: "stat", stat: "attack", amount: 10 }],
  },
  "golpe-surdina": {
    target: "enemy",
    power: "physical",
    multiplier: 2,
    selfEffects: [{ kind: "stat", stat: "attack", amount: -20 }],
  },
  "sombra-hazard": {
    target: "enemy",
    prepareNextAttackMultiplier: 3,
    selfEffects: [{ kind: "hidden", turns: 1 }],
  },
  casco: {
    target: "self",
    selfEffects: [{ kind: "hidden", turns: 1 }],
    healFractionOfMaxHp: 0.35,
  },
  "ir-com-tudo": {
    target: "enemy",
    power: "physical",
    multiplier: 2,
    selfEffects: [{ kind: "stun", turns: 1 }],
  },
  "dormir-sophie": {
    target: "self",
    selfEffects: [{ kind: "stun", turns: 2 }],
    stunnedTurnHealingFractions: [0, 0.25],
  },
  "dormir-rei-rato": {
    target: "self",
    selfEffects: [{ kind: "stun", turns: 2 }],
    stunnedTurnHealingFractions: [0, 0.5],
  },
  "mordida-poderosa-crocodilo": {
    target: "enemy",
    power: "physical",
    multiplier: 2,
  },
  "investida-violenta-crocodilo": {
    target: "enemy",
    power: "physical",
    multiplier: 1.5,
    selfEffects: [{ kind: "stun", turns: 1 }],
  },
  "golpe-de-cauda-crocodilo": {
    target: "enemies",
    power: "physical",
    multiplier: 0.5,
  },
  "golpe-forcado-porco": {
    target: "enemy",
    power: "physical",
    multiplier: 2,
  },
  "arremessar-palha": {
    target: "enemies",
    power: "imaginary",
    multiplier: 1,
    effects: [{ kind: "stat", stat: "speed", amount: -2 }],
  },
  "dormir-porco-primogenito": {
    target: "self",
    selfEffects: [{ kind: "stun", turns: 2 }],
    stunnedTurnHealingFractions: [0.15, 0.25],
  },
  "golpe-machado-porco": {
    target: "enemy",
    power: "physical",
    multiplier: 2,
  },
  "barricada-porco": {
    target: "none",
    summon: {
      maxAlive: 1,
      templates: [{
        id: "barricada-troncos",
        spriteFolder: "enemies",
        name: "Barricada",
        side: "b",
        maxHp: 200,
        attack: 0,
        imagination: 0,
        defense: 0,
        speed: 0,
        abilities: [],
      }],
      initialEffects: [{ kind: "threat" }],
    },
  },
  "dormir-porco-meio": {
    target: "self",
    selfEffects: [{ kind: "stun", turns: 2 }],
    stunnedTurnHealingFractions: [0.15, 0.25],
  },
  "golpe-martelo-porco": {
    target: "enemy",
    power: "physical",
    multiplier: 2,
  },
  "arremessar-tijolo": {
    target: "enemy",
    power: "physical",
    multiplier: 1,
    effects: [{ kind: "stun", turns: 1 }],
  },
  "construcao-porco": {
    target: "allies",
    effects: [{ kind: "stat", stat: "defense", amount: 50, turns: 2 }],
  },
  "pressao-submundo": {
    target: "enemies",
    effects: [{ kind: "stat", stat: "precision", amount: -20, percentage: true, turns: 3 }],
    selfEffects: [{ kind: "threat", turns: 3 }],
  },
  "pressao-submundo-chefe": {
    target: "enemies",
    effects: [{ kind: "stat", stat: "precision", amount: -20, percentage: true, turns: 3 }],
    selfEffects: [{ kind: "threat", turns: 3 }],
  },
  "batedor-carteiras": {
    target: "enemy",
    power: "physical",
    multiplier: 1,
    effects: [{ kind: "stat", stat: "defense", amount: -10, turns: 2 }],
  },
  "barreira-magica": {
    target: "allies",
    effects: [{ kind: "imaginary-barrier", amount: 40, turns: 4 }],
  },
  "bomba-fumaca": {
    target: "ally",
    targetMustHaveClass: "Ladino",
    heal: { stat: "attack", multiplier: 1 },
    effects: [{ kind: "hidden", turns: 2 }],
  },
  "fuga-tatica": {
    target: "self",
    passTurn: true,
    selfEffects: [
      { kind: "hidden" },
      { kind: "stat", stat: "critRate", amount: 100, turns: 2 },
    ],
  },
  "cobranca-fracionada": {
    target: "enemy",
    power: "physical",
    multiplier: 0.5,
    hits: 5,
  },
  "juros-compostos": {
    target: "enemy",
    power: "imaginary",
    multiplier: 0.35,
    hits: 5,
  },
  "explosao-espinhos": {
    target: "enemies",
    cost: 15,
    power: "physical",
    multiplier: 1,
    effects: [{ kind: "bleed", chance: 0.4, turns: 3 }],
  },
  "estilhacos-casca": {
    target: "enemies",
    power: "physical",
    multiplier: 1,
    effects: [{ kind: "bleed", chance: 0.3, turns: 2 }],
  },
  "latido-motivacional": {
    target: "ally",
    heal: { stat: "speed", targetStat: "speed", multiplier: 10 },
  },
  "avanco-rapido": {
    target: "enemy",
    power: "physical",
    powerStat: "speed",
    multiplier: 15,
  },
  "aura-inspiracao": {
    target: "allies",
    selfDamageFraction: 0.1,
    effects: [{ kind: "stat", stat: "critRate", amount: 30, turns: 2 }],
  },
  "hino-protecao": {
    target: "allies",
    heal: { stat: "imagination", multiplier: 1 },
    selfEffects: [{ kind: "stat", stat: "imagination", amount: -15, turns: 2 }],
  },
  "canto-coral": {
    target: "enemies",
    power: "imaginary",
    multiplier: 0.5,
    classConditionalEffects: {
      targetClass: "Demônio",
      effects: [{ kind: "stun", chance: 0.5, turns: 1 }],
    },
  },
  "manifestar-sonho": {
    target: "self",
  },
  "manifestar-sonho-chefe": {
    target: "self",
  },
  "lamina-pesadelo": {
    target: "enemy",
    power: "imaginary",
    multiplier: 1,
    effects: [{ kind: "bleed", turns: 2 }],
  },
  "abraco-onirico": {
    target: "ally",
    heal: { stat: "imagination", ownerStat: "imagination", multiplier: 1.5 },
  },
  "garra-fera": {
    target: "enemy",
    power: "physical",
    multiplier: 1,
    critBonus: 50,
    conditionalMultiplier: { targetEffect: "bleed", amount: 1 },
  },
  "garra-fera-chefe": {
    target: "enemy",
    power: "physical",
    multiplier: 1,
    conditionalMultiplier: { targetEffect: "bleed", amount: 1 },
  },
  abocanhar: {
    target: "enemy",
    power: "physical",
    multiplier: 3,
    cannotMissTargetEffect: "bleed",
  },
  "abocanhar-chefe": {
    target: "enemy",
    power: "physical",
    multiplier: 1,
    conditionalMultiplier: { targetEffect: "bleed", amount: 2 },
  },
  "barreira-destino": {
    target: "self",
    selfEffects: [
      { kind: "stat", stat: "defense", amount: 20, turns: 2 },
      { kind: "critical-immunity", turns: 2 },
    ],
  },
  maldicao: {
    target: "enemy",
    effects: [
      { kind: "malediction", amount: 40, rounds: 4 },
      { kind: "healing-reduction", amount: 50, rounds: 4 },
      { kind: "stat", stat: "attack", amount: -30, rounds: 4 },
      { kind: "stat", stat: "precision", amount: -20, percentage: true, rounds: 4 },
    ],
  },
  farejar: {
    target: "enemy",
    canTargetHidden: true,
    removeTargetEffect: "hidden",
    effects: [{ kind: "stat", stat: "defense", amount: -20, turns: 2 }],
    conditionalEffects: {
      targetEffect: "hidden",
      effects: [{ kind: "stat", stat: "defense", amount: -20, turns: 2 }],
    },
  },
  casca: { target: "enemy", power: "physical", multiplier: 0.8 },
  "rapido-esquivo": {
    target: "self",
    passTurn: true,
    selfEffects: [{ kind: "stat", stat: "defense", amount: 20 }],
  },
  "fruta-curadora": { target: "self", heal: { flat: 30 }, useBelowHealthFraction: 0.5 },
  "chamar-reforcos": { target: "none" },
  "machado-gigante": {
    target: "enemy",
    power: "physical",
    multiplier: 1.5,
    selfEffects: [{ kind: "stat", stat: "defense", amount: -10 }],
  },
  "barricada-troncos": { target: "none" },
  "reproducao-acelerada": { target: "none" },
  "canto-veloz": {
    target: "ally",
    heal: { stat: "speed", multiplier: 20 },
    effects: [{ kind: "stat", stat: "speed", amount: 5, turns: 1 }],
  },
  "bicada-passaro": { target: "enemy", power: "physical", multiplier: 1 },
  roida: {
    target: "enemy",
    power: "physical",
    multiplier: 0.5,
    effects: [{ kind: "bleed", chance: 0.5, turns: 2 }],
  },
  "morder-rato": { target: "enemy", power: "physical", multiplier: 1 },
  "bola-brilhante": { target: "enemy", power: "imaginary", multiplier: 1 },
  encolher: { target: "self", effects: [{ kind: "stat", stat: "defense", amount: 20, rounds: 2 }] },
  "golpe-iluminado": {
    target: "enemy",
    power: "physical",
    multiplier: 1,
    selfEffects: [{ kind: "stat", stat: "imagination", amount: 10 }],
  },
  luzeterna: {
    target: "enemies",
    power: "imaginary",
    multiplier: 0.5,
    effects: [{ kind: "stat", stat: "precision", amount: -20, percentage: true, turns: 1 }],
  },
  "sopro-vazio": {
    cost: 20,
    target: "enemy",
    power: "imaginary",
    multiplier: 0.5,
    effects: [{ kind: "stun", turns: 1 }],
  },
  "sugador-sangue": {
    target: "enemy",
    power: "physical",
    multiplier: 0.5,
    effects: [{ kind: "bleed", chance: 1, turns: 2 }],
  },
  "mordida-rei-rato": {
    target: "enemy",
    power: "physical",
    multiplier: 0.5,
    canTargetHidden: true,
  },
  "mordida-rei-chefe": {
    target: "enemy",
    power: "physical",
    multiplier: 0.5,
    canTargetHidden: true,
  },
  "dormir-rei-chefe": {
    target: "self",
    selfEffects: [{ kind: "stun", turns: 2 }],
    stunnedTurnHealingFractions: [0, 0.5],
  },
  "bote-sombras": {
    target: "enemy",
    power: "imaginary",
    multiplier: 1,
    conditionalMultiplier: { actorEffect: "hidden", amount: 1 },
  },
  "mestre-ruas-chefe": { target: "none" },
  "sombra-hazard-chefe": {
    target: "enemy",
    prepareNextAttackMultiplier: 2,
    selfEffects: [{ kind: "hidden", turns: 1 }],
  },
  "garras-hazard-chefe": {
    target: "enemy",
    power: "physical",
    multiplier: 1,
    effects: [{
      kind: "bleed",
      chance: 0.5,
      turns: 3,
      fallbackOnFailure: { kind: "stun", turns: 1 },
    }],
  },
  "perseguidor-hazard-chefe": {
    target: "enemy",
    power: "physical",
    multiplier: 1,
    ignoreThreat: true,
  },
  pium: {
    target: "enemies",
    effects: [{ kind: "stat", stat: "precision", amount: -30, percentage: true, rounds: 2 }],
  },
  "canto-sapo": {
    target: "ally",
    heal: { stat: "imagination", multiplier: 2.5 },
  },
  "meditacao-sapo": {
    target: "self",
    selfEffects: [{ kind: "stat", stat: "imagination", amount: 40, turns: 1 }],
  },
  "meditacao-iniciado": {
    target: "self",
    selfEffects: [{ kind: "stat", stat: "imagination", amount: 40, turns: 1 }],
  },
  "serra-giratoria": {
    target: "enemy",
    power: "physical",
    multiplier: 1,
    effects: [{ kind: "stat", stat: "defense", amount: -10, turns: 2 }],
  },
  "construir-barricada": {
    target: "ally",
    effects: [{ kind: "stat", stat: "defense", amount: 15, turns: 2 }],
  },
  "armadilha-galho": {
    target: "enemy",
    power: "physical",
    multiplier: 0.5,
    effects: [{ kind: "stun", chance: 0.5, turns: 1 }],
  },
  "derrubar-arvore": {
    target: "enemies",
    prepareNextAttackMultiplier: 1.5,
    prepareNextAttackArea: true,
    passTurn: true,
  },
  "uivo-lobo": {
    target: "self",
    healFractionOfMaxHp: 0.25,
  },
  "postura-defesa": {
    target: "self",
    selfEffects: [
      { kind: "threat", turns: 2 },
      { kind: "stat", stat: "defense", amount: 20, turns: 2 },
    ],
  },
  "carga-cervo": {
    target: "enemy",
    power: "physical",
    multiplier: 2,
    selfEffects: [{ kind: "stun", turns: 1 }],
  },
  enrolar: {
    target: "self",
    selfEffects: [
      { kind: "stat", stat: "defense", amount: 15, turns: 2 },
      { kind: "physical-reflection", amount: 10, turns: 2 },
    ],
  },
  espinhos: {
    target: "enemy",
    power: "physical",
    multiplier: 0.5,
    effects: [{ kind: "bleed", chance: 0.3, turns: 2 }],
  },
  "mordida-sanguinaria": {
    target: "enemy",
    power: "physical",
    multiplier: 1,
    conditionalMultiplier: { targetEffect: "bleed", amount: 0.5 },
  },
  "noz-explosiva": {
    target: "enemies",
    power: "imaginary",
    multiplier: 0.5,
  },
  planar: {
    target: "enemy",
    power: "physical",
    multiplier: 1,
    selfEffects: [{ kind: "evasion", amount: 30, turns: 1 }],
  },
  "voo-rsante": {
    target: "enemies",
    power: "physical",
    multiplier: 0.8,
    selfEffects: [{ kind: "hidden", turns: 1 }],
  },
  "postura-defensiva-gato": {
    target: "self",
    selfEffects: [
      { kind: "stat", stat: "defense", amount: 15, turns: 2 },
      { kind: "threat", turns: 2 },
    ],
  },
  "mordida-suja": {
    target: "enemy",
    power: "physical",
    multiplier: 0.5,
    effects: [{ kind: "bleed", chance: 0.2, turns: 2 }],
  },
  "arranhao-gato": {
    target: "enemy",
    power: "physical",
    multiplier: 1,
    effects: [{ kind: "bleed", chance: 0.3, turns: 2 }],
  },
  "esperar-sombra": {
    target: "self",
    passTurn: true,
    selfEffects: [{ kind: "hidden", turns: 1 }],
  },
  "refugio-altura": {
    target: "self",
    healFractionOfMaxHp: 0.1,
    selfEffects: [{ kind: "hidden", turns: 1 }],
  },
  "mao-leve": {
    target: "enemy",
    power: "physical",
    multiplier: 0.5,
    paDrain: 5,
  },
  "comer-queijo": {
    target: "self",
    healFractionOfMaxHp: 0.15,
    selfEffects: [
      { kind: "stat", stat: "attack", amount: 10 },
      { kind: "stat", stat: "defense", amount: 10 },
    ],
  },
  "arranhao-sphynx": {
    target: "enemy",
    power: "physical",
    multiplier: 1,
    effects: [{ kind: "bleed", chance: 0.8, turns: 1 }],
  },
  "lamber-feridas": {
    target: "self",
    healFractionOfMaxHp: 0.35,
  },
  "ataque-sorrateiro-persian": {
    target: "enemy",
    prepareNextAttackMultiplier: 2,
    selfEffects: [{ kind: "hidden", turns: 1 }],
    effects: [{ kind: "bleed", turns: 1 }],
  },
  "finta": {
    target: "self",
    selfEffects: [{ kind: "guard", turns: 1 }],
  },
  "golpe-escudo": {
    target: "enemy",
    power: "physical",
    multiplier: 0.5,
  },
  "mordida-profunda-cao": {
    target: "enemy",
    power: "physical",
    multiplier: 1,
    effects: [{ kind: "bleed", chance: 0.5, turns: 1 }],
  },
  "mordida-profunda-marcado": {
    target: "enemy",
    power: "physical",
    multiplier: 1,
    effects: [{ kind: "bleed", chance: 0.5, turns: 1 }],
  },
  "chute-duplo": {
    target: "enemy",
    power: "physical",
    multiplier: 0.5,
    hits: 2,
  },
  "chute-duplo-marcado": {
    target: "enemy",
    power: "physical",
    multiplier: 0.5,
    hits: 2,
  },
  "girassol-furia": {
    target: "enemies",
    power: "physical",
    multiplier: 0.5,
    precisionDelta: -10,
  },
  "assumir-ameaca-cao": {
    target: "self",
    selfDamageFraction: 0.25,
    selfEffects: [{ kind: "threat", turns: 3 }],
  },
  "furia-desesperada-cao": {
    target: "self",
    selfDamageFraction: 0.25,
    selfEffects: [{ kind: "stat", stat: "attack", amount: 20, turns: 3 }],
    cooldownRounds: 3,
  },
  repeticao: { target: "enemy", copyLastAbility: true },
  "grito-ensurdecedor": {
    target: "enemies",
    power: "imaginary",
    multiplier: 0.3,
    effects: [{ kind: "stat", stat: "speed", amount: -1, turns: 2 }],
  },
  "bicada-galinha": {
    target: "enemy",
    power: "physical",
    multiplier: 0.8,
    effects: [{ kind: "bleed", chance: 0.2, turns: 2 }],
  },
  "mergulho-evasivo": {
    target: "self",
    selfEffects: [{ kind: "hidden", turns: 1 }],
    healFractionOfMaxHp: 0.1,
  },
  cabecada: {
    target: "enemy",
    power: "physical",
    multiplier: 0.8,
    effects: [{ kind: "stat", stat: "speed", amount: -1, turns: 2 }],
  },
  investida: {
    target: "enemy",
    power: "physical",
    multiplier: 1.5,
    randomSecondaryTargetMultiplier: 0.5,
  },
  esmagar: {
    target: "enemies",
    power: "physical",
    multiplier: 0.8,
  },
  "latido-intimidador": {
    target: "self",
    selfEffects: [
      { kind: "threat", turns: 2 },
      { kind: "stat", stat: "critRate", amount: 60, turns: 2 },
    ],
  },
  "mordida-defesa": {
    target: "enemy",
    power: "physical",
    multiplier: 1,
    conditionalMultiplier: { actorEffect: "threat", amount: 0.3 },
    criticalHealFractionOfMaxHp: 0.1,
  },
  coice: {
    target: "enemy",
    power: "physical",
    multiplier: 1,
    effects: [{ kind: "stun", chance: 0.2, turns: 1 }],
  },
  pisoteio: {
    target: "enemies",
    power: "physical",
    multiplier: 0.7,
    effects: [{ kind: "stun", chance: 0.15, turns: 1 }],
  },
  "aguardar-palha": {
    target: "self",
    selfEffects: [{ kind: "hidden", turns: 1 }],
    prepareNextAttackMultiplier: 2,
  },
  "roer-celeiro": {
    target: "enemy",
    power: "physical",
    multiplier: 0.5,
    effects: [{ kind: "bleed", chance: 0.2, turns: 2 }],
  },
  "frasco-gamba": {
    target: "enemy",
    power: "imaginary",
    multiplier: 0.5,
    effects: [{ kind: "corrosion", turns: 3 }],
  },
  "neblina-toxica": {
    target: "enemy",
    power: "imaginary",
    multiplier: 1,
    conditionalPAGain: { targetEffect: "corrosion", amount: 8 },
  },
  "catalisador-coelho": {
    target: "enemy",
    effects: [{ kind: "instability", turns: 3 }],
  },
  "reacao-coelho": {
    target: "enemy",
    power: "imaginary",
    multiplier: 1,
    conditionalAreaHit: {
      targetEffect: "instability",
      power: "imaginary",
      multiplier: 0.5,
      effects: [
        { kind: "stun", turns: 1 },
      ],
    },
  },
  "sopro-destino": {
    target: "enemy",
    power: "imaginary",
    multiplier: 2,
    effects: [{ kind: "stun", chance: 0.2, turns: 1 }],
  },
  "golpe-foice": {
    target: "enemy",
    power: "physical",
    multiplier: 1,
    conditionalMultiplier: { targetEffect: "stun", amount: 1 },
  },
  ceifar: {
    target: "enemies",
    power: "physical",
    multiplier: 0.8,
  },
  "leite-sagrado": {
    target: "ally",
    heal: { stat: "imagination", multiplier: 2.5 },
  },
  "bencao-rebanho": {
    target: "allies",
    heal: { stat: "imagination", multiplier: 1.5 },
  },
  "investida-violenta": {
    target: "enemy",
    power: "physical",
    multiplier: 2,
  },
  "estocada-marcada": {
    target: "enemy",
    power: "physical",
    multiplier: 1,
    gainPA: 6,
  },
  chifrada: {
    target: "enemy",
    power: "physical",
    multiplier: 1,
    effects: [{ kind: "stat", stat: "defense", amount: -30, turns: 2 }],
  },
  "barreira-destino-chefe": {
    target: "self",
    selfEffects: [
      { kind: "stat", stat: "defense", amount: 20, turns: 2 },
      { kind: "critical-immunity", turns: 2 },
    ],
  },
  "sopro-vazio-chefe": {
    target: "enemy",
    power: "imaginary",
    multiplier: 0.5,
    effects: [{ kind: "stun", turns: 1 }],
  },
  "oracao-sombria-chefe": {
    target: "ally",
    heal: { stat: "defense", multiplier: 1.5 },
  },
};

const equipmentActiveAbilities: Record<string, Omit<AbilityDef, "id" | "description">> = {
  "guarda-chuva-velho": {
    name: "Postura Defensiva",
    cost: 10,
    target: "self",
    gainPA: 5,
    selfEffects: [
      { kind: "stat", stat: "defense", amount: 20, turns: 2 },
      { kind: "stat", stat: "imagination", amount: 20, turns: 2 },
    ],
  },
  "espelho-mao": {
    name: "Reflexo Invertido",
    cost: 10,
    target: "enemy",
    transferDebuff: true,
    cooldownRounds: 2,
  },
  "tubo-pvc": {
    name: "Disparo de Ar Comprimido",
    cost: 10,
    target: "enemy",
    power: "imaginary",
    multiplier: 1,
    effects: [{ kind: "stat", stat: "speed", amount: -2, rounds: 2 }],
  },
  "corrente-cadeado": {
    name: "Aprisionar Passos",
    cost: 5,
    target: "enemy",
    power: "physical",
    multiplier: 1,
    effects: [{ kind: "hidden-immunity", rounds: 2 }],
  },
  megafone: {
    name: "Clamor Amplificado",
    cost: 10,
    target: "allies",
    effects: [
      { kind: "stat", stat: "attack", amount: 20, rounds: 2 },
      { kind: "stat", stat: "imagination", amount: 20, rounds: 2 },
    ],
  },
};

export function toEquipmentCombatAbility(
  weaponId: string,
  description: string,
): AbilityDef | null {
  const cacheKey = `${weaponId}:${description}`;
  const cached = equipmentAbilityCache.get(cacheKey);
  if (cached !== undefined) return cloneAbility(cached);

  const definition = equipmentActiveAbilities[weaponId];
  if (!definition) {
    equipmentAbilityCache.set(cacheKey, null);
    return null;
  }
  const result = {
    id: `equip-${weaponId}`,
    description,
    ...definition,
  };
  equipmentAbilityCache.set(cacheKey, result);
  return cloneAbility(result);
}

const statNames: Array<[RegExp, EffectDef["stat"]]> = [
  [/imagina(?:ç|c)[aã]o/i, "imagination"],
  [/defesa/i, "defense"],
  [/ataque/i, "attack"],
  [/velocidade/i, "speed"],
  [/precis[aã]o/i, "precision"],
  [/taxa cr[ií]tica/i, "critRate"],
];

function descriptionEffects(description: string): EffectDef[] {
  const effects: EffectDef[] = [];
  const bleed = description.match(/(?:(\d+)%[^.]*chance[^.]*?)?(?:causa|aplica)[^.]*sangramento[^.]*?(\d+)\s+turnos?/i);
  if (bleed) effects.push({
    kind: "bleed",
    chance: bleed[1] ? Number(bleed[1]) / 100 : undefined,
    turns: Number(bleed[2]),
  });
  const stunChance = description.match(/(\d+)%[^.]*atordoad/i);
  if (stunChance) effects.push({ kind: "stun", chance: Number(stunChance[1]) / 100, turns: 1 });
  else if (/atordoa|atordoado/i.test(description)) effects.push({ kind: "stun", turns: 1 });
  if (/ameaça/i.test(description) && !/ignora[^.]*ameaça/i.test(description)) {
    const duration = description.match(/ameaça[^.]*?(\d+)\s+turnos?/i);
    effects.push({ kind: "threat", turns: duration ? Number(duration[1]) : undefined });
  }
  const hiddenApplied = /(?:fica|torna-se|se torna|entra em|entra no|torna)[^.]*escondid[oa]|(?:aplica|ganha|recebe)[^.]*escondid[oa]/i.test(description);
  if (hiddenApplied) {
    const duration = description.match(/escondid[oa][^.]*?(\d+)\s+turnos?/i);
    effects.push({ kind: "hidden", turns: duration ? Number(duration[1]) : undefined });
  }
  return effects;
}

function inferredTarget(description: string, hasDamage: boolean): AbilityTarget {
  if (/todos os oponentes|em área|em todos os/i.test(description)) return "enemies";
  if (/toda a equipe|todos os aliados/i.test(description)) return "allies";
  if (/cura|curad[oa]/i.test(description) || /aliado|parceiro/i.test(description)) return "ally";
  if (/si mesmo|própri[oa]|se torna|ganha.*(?:defesa|ameaça|escondid[oa])/i.test(description)) return "self";
  return hasDamage ? "enemy" : "none";
}

export function toCombatAbility(source: CatalogAbility): AbilityDef | null {
  // Check cache first
  const cached = combatAbilityCache.get(source);
  if (cached !== undefined) return cloneAbility(cached);

  let result: AbilityDef | null;

  if (source.kind !== "active" || source.unresolved?.length) {
    result = null;
  } else {
    const explicit = explicitAbilities[source.id];
    if (explicit === null) {
      result = null;
    } else if (explicit) {
      result = {
        id: source.id,
        name: source.name,
        description: source.description,
        cost: source.paCost,
        target: "none",
        ...explicit,
      };
    } else {
      const description = source.description;
      const damage = description.match(/(\d+(?:[.,]\d+)?)x(?:\s+de)?\s*(?:dano\s*)?(físico|imaginário)/i);
      const healMultiplier = description.match(/(?:cura|curad[oa])[^.]*?(\d+(?:[.,]\d+)?)\s*(?:vez(?:es)?|x)\s*(?:a|sua)?\s*(imaginação|defesa|ataque|velocidade)/i);
      const healFlat = description.match(/(?:cura|curad[oa])[^.]*?(\d+)\s+(?:de\s+)?vida/i);
      const statAdjustment = description.match(/([+-]\d+)\s*(%)?\s*(?:de\s+)?(ataque|imaginação|defesa|velocidade|precisão|taxa crítica)/i);
      const duration = description.match(/(\d+)\s+(turnos?|rodadas?)/i);
      const effect: EffectDef | undefined = statAdjustment
        ? {
          kind: "stat",
          stat: statNames.find(([pattern]) => pattern.test(statAdjustment[3]))?.[1],
          amount: Number(statAdjustment[1]),
          ...(duration?.[2].startsWith("rodada")
            ? { rounds: Number(duration[1]) }
            : duration ? { turns: Number(duration[1]) } : {}),
        }
        : undefined;
      const hasDamage = Boolean(damage);
      const definition: AbilityDef = {
        id: source.id,
        name: source.name,
        description,
        cost: source.paCost,
        target: inferredTarget(description, hasDamage),
        power: damage ? (/imaginário/i.test(damage[2]) ? "imaginary" : "physical") : undefined,
        multiplier: damage ? Number(damage[1].replace(",", ".")) : undefined,
        precisionDelta: /precis[aã]o[^.]*reduzida em (\d+)%/i.exec(description)
          ? -Number(/precis[aã]o[^.]*reduzida em (\d+)%/i.exec(description)?.[1])
          : /precis[aã]o[^.]*\-(\d+)%/i.exec(description)
            ? -Number(/precis[aã]o[^.]*\-(\d+)%/i.exec(description)?.[1])
            : undefined,
        critBonus: /b[oô]nus de (\d+)%[^.]*taxa cr[ií]tica/i.exec(description)
          ? Number(/b[oô]nus de (\d+)%[^.]*taxa cr[ií]tica/i.exec(description)?.[1])
          : undefined,
        cannotMiss: /n[aã]o pode errar/i.test(description),
        precisionCannotBeReduced: /precis[aã]o[^.]*n[aã]o pode ser reduzida/i.test(description),
        effects: [
          ...descriptionEffects(description),
          ...(effect?.stat ? [effect] : []),
        ],
        heal: healMultiplier
          ? {
            stat: statNames.find(([pattern]) => pattern.test(healMultiplier[2]))?.[1] as "attack" | "imagination" | "defense" | "speed" | undefined,
            multiplier: Number(healMultiplier[1].replace(",", ".")),
          }
          : healFlat ? { flat: Number(healFlat[1]) } : undefined,
      };
      if (!hasDamage && !definition.heal && !effect?.stat && definition.effects?.length === 0) {
        result = null;
      } else {
        result = definition;
      }
    }
  }

  // Cache the result
  combatAbilityCache.set(source, result);
  return cloneAbility(result);
}
