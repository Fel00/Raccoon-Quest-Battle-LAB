import { critForHit, defenseMultiplier, paGain, precisionForHit, stat, strikeDamage } from "./formulas.js";
export { paGain } from "./formulas.js";
import { nextRandom, roll } from "./rng.js";
import {
  ActiveFieldEffect,
  AbilityDef,
  ActiveEffect,
  BattleSetup,
  BattleState,
  CombatantSetup,
  CombatantState,
  EffectDef,
  IllegalActionError,
  PlayerAction,
  SideId,
  TurnForecastEntry,
} from "./types.js";

export * from "./formulas.js";
export * from "./rng.js";
export * from "./types.js";
export * from "./catalogAdapter.js";
export * from "./teamSetup.js";
export * from "./ai.js";

function addEvent(state: BattleState, type: string, payload: Record<string, unknown> = {}): void {
  state.events.push({ type, ...payload });
  if (type === "damage") {
    const attacker = state.combatants.find((combatant) => combatant.id === payload.attackerId);
    if (attacker && (payload.power === "physical" || payload.power === "imaginary")) {
      grantCorvusResource(state, attacker.side, payload.power === "physical" ? "gems" : "coins");
    }
    tryInvokeDreamManifestation(state, payload.targetId, payload.amount);
  } else if (type === "bleed-damage") {
    tryInvokeDreamManifestation(state, payload.combatantId, payload.amount);
  } else if (type === "healed") {
    const healer = state.combatants.find((combatant) => combatant.id === payload.healerId);
    if (healer) grantCorvusResource(state, healer.side, "gems");
  }
}

function tryInvokeDreamManifestation(state: BattleState, targetId: unknown, damage: unknown): void {
  if (typeof targetId !== "string" || typeof damage !== "number" || damage <= 0) return;
  const beast = state.combatants.find((combatant) => combatant.id === targetId);
  if (!beast || !alive(beast) || !hasPassive(beast, "siege-beast-dream-summon")) return;
  const summonAbility = beast.abilities.find((ability) => ability.id === "manifestar-sonho-chefe");
  if (!summonAbility?.summon || availableSummonSlots(state, beast, summonAbility) === 0) return;

  const chance = roll(state.rng, 0.5);
  state.rng = chance.state;
  if (!chance.hit) return;
  addSummonedCombatants(state, beast, summonAbility);
  addEvent(state, "passive-triggered", {
    combatantId: beast.id,
    passiveId: "siege-beast-dream-summon",
  });
}
function resolveProphecy(state: BattleState): void {
  if (state.proof < state.proofVictoryThreshold) return;
  const prophet = state.combatants.find((combatant) =>
    combatant.id === state.activeId
    && (hasPassive(combatant, "profecia-inevitavel") || hasPassive(combatant, "profecia-fazenda")),
  );
  if (!prophet || !alive(prophet)) return;
  let knockoutOccurred = false;
  for (const opponent of state.combatants) {
    if (opponent.side === prophet.side) continue;
    if (alive(opponent)) knockoutOccurred = true;
    opponent.hp = 0;
    opponent.alive = false;
    opponent.pa = 0;
  }
  endFieldEffectsOnKnockout(state, knockoutOccurred);
  addEvent(state, "prophecy-fulfilled", { combatantId: prophet.id, proof: state.proof });
  removeKOs(state);
}

function addSiegeProof(state: BattleState, amount: number, sourceId: string): void {
  const prophet = state.combatants.find((combatant) =>
    alive(combatant) && hasPassive(combatant, "siege-proof-reactions"),
  );
  if (!prophet) return;
  state.proof += amount;
  addEvent(state, "proof-increased", { amount: state.proof, sourceId, delta: amount });
  if (hasPassive(prophet, "siege-proof-defense")) {
    applyEffect(
      prophet,
      { kind: "stat", stat: "defense", amount: 5 * amount },
      state.round,
      `siege-proof-defense-${state.proof}`,
    );
  }
}

function alive(combatant: CombatantState): boolean {
  return combatant.alive && combatant.hp > 0;
}

function isRat(combatant: CombatantState): boolean {
  return combatant.spriteId.toLocaleLowerCase().includes("rato");
}

function isChicken(combatant: CombatantState): boolean {
  return combatant.spriteId.toLocaleLowerCase().includes("galinha");
}

function hasPassive(combatant: CombatantState, passiveId: string): boolean {
  return combatant.passives.includes(passiveId) || combatant.borrowedPassives.includes(passiveId);
}

const pigFamilySpriteIds = new Set(["porco-primogenito", "porco-meio", "porco-cacula"]);

function setPigFamilyStatBonus(
  state: BattleState,
  combatant: CombatantState,
  sourceId: string,
  statName: "attack" | "defense" | "speed",
  amount: number,
): void {
  const matching = combatant.effects.filter((effect) =>
    effect.kind === "stat" && effect.stat === statName && effect.sourceId === sourceId,
  );
  if (amount <= 0) {
    if (matching.length > 0) {
      combatant.effects = combatant.effects.filter((effect) =>
        !(effect.kind === "stat" && effect.stat === statName && effect.sourceId === sourceId),
      );
      addEvent(state, "effect-ended", { combatantId: combatant.id, effect: "stat" });
    }
    return;
  }
  const [existing, ...duplicates] = matching;
  if (existing) {
    existing.amount = amount;
    existing.turnsLeft = undefined;
    existing.roundsLeft = undefined;
    if (duplicates.length > 0) {
      const duplicateIds = new Set(duplicates.map((effect) => effect.id));
      combatant.effects = combatant.effects.filter((effect) => !duplicateIds.has(effect.id));
    }
    return;
  }
  const applied = applyEffect(
    combatant,
    { kind: "stat", stat: statName, amount },
    state.round,
    sourceId,
  );
  if (applied) addEvent(state, "effect-applied", { targetId: combatant.id, effect: "stat" });
}

function refreshPigFamilyPassives(state: BattleState): void {
  for (const pig of state.combatants.filter((combatant) =>
    alive(combatant) && pigFamilySpriteIds.has(combatant.spriteId),
  )) {
    if (pig.spriteId === "porco-meio" && hasPassive(pig, "irmao-do-meio")) {
      const primogenitoAlive = state.combatants.some((combatant) =>
        combatant.side === pig.side
        && alive(combatant)
        && combatant.spriteId === "porco-primogenito",
      );
      setPigFamilyStatBonus(state, pig, "irmao-do-meio-passive", "speed", primogenitoAlive ? 1 : 0);
    }
    if (pig.spriteId === "porco-cacula" && hasPassive(pig, "irmao-cacula")) {
      const olderBrothersAlive = state.combatants.filter((combatant) =>
        combatant.side === pig.side
        && alive(combatant)
        && (combatant.spriteId === "porco-primogenito" || combatant.spriteId === "porco-meio"),
      ).length;
      const bonus = Math.min(2, olderBrothersAlive) * 20;
      setPigFamilyStatBonus(state, pig, "irmao-cacula-passive", "attack", bonus);
      setPigFamilyStatBonus(state, pig, "irmao-cacula-passive", "defense", bonus);
    }
  }
}

function resolvePigFamilyKnockouts(
  state: BattleState,
  newlyDefeated: CombatantState[],
): void {
  for (const defeated of newlyDefeated) {
    if (!pigFamilySpriteIds.has(defeated.spriteId)) continue;
    const youngerSiblingDefeated = defeated.spriteId === "porco-meio" || defeated.spriteId === "porco-cacula";
    if (youngerSiblingDefeated) {
      const primogenito = state.combatants.find((combatant) =>
        combatant.side === defeated.side
        && alive(combatant)
        && combatant.spriteId === "porco-primogenito"
        && hasPassive(combatant, "irmao-mais-velho"),
      );
      const sourceId = `irmao-mais-velho-${defeated.id}`;
      if (primogenito && !primogenito.effects.some((effect) => effect.sourceId === sourceId)) {
        for (const [statName, amount] of [["attack", 80], ["speed", 3], ["defense", 20]] as const) {
          const applied = applyEffect(
            primogenito,
            { kind: "stat", stat: statName, amount },
            state.round,
            sourceId,
          );
          if (applied) addEvent(state, "effect-applied", { targetId: primogenito.id, effect: "stat" });
        }
        if (!primogenito.effects.some((effect) => effect.kind === "critical-immunity")) {
          const applied = applyEffect(
            primogenito,
            { kind: "critical-immunity" },
            state.round,
            "irmao-mais-velho",
          );
          if (applied) addEvent(state, "effect-applied", { targetId: primogenito.id, effect: "critical-immunity" });
        }
        addEvent(state, "passive-triggered", {
          combatantId: primogenito.id,
          passiveId: "irmao-mais-velho",
          targetId: defeated.id,
        });
      }
    }
    if (defeated.spriteId === "porco-cacula") {
      const middleBrother = state.combatants.find((combatant) =>
        combatant.side === defeated.side
        && alive(combatant)
        && combatant.spriteId === "porco-meio"
        && hasPassive(combatant, "irmao-do-meio"),
      );
      if (middleBrother) {
        let triggered = false;
        const attackSourceId = `irmao-do-meio-attack-${defeated.id}`;
        if (!middleBrother.effects.some((effect) =>
          effect.kind === "stat"
          && effect.stat === "attack"
          && effect.sourceId === attackSourceId,
        )) {
          const attackBonus = applyEffect(
            middleBrother,
            { kind: "stat", stat: "attack", amount: 80 },
            state.round,
            attackSourceId,
          );
          if (attackBonus) {
            addEvent(state, "effect-applied", { targetId: middleBrother.id, effect: "stat" });
            triggered = true;
          }
        }
        if (!middleBrother.effects.some((effect) =>
          effect.kind === "threat" && effect.sourceId === "irmao-do-meio",
        )) {
          const threat = applyEffect(
            middleBrother,
            { kind: "threat" },
            state.round,
            "irmao-do-meio",
          );
          if (threat) {
            addEvent(state, "effect-applied", { targetId: middleBrother.id, effect: "threat" });
            triggered = true;
          }
        }
        if (triggered) {
          addEvent(state, "passive-triggered", {
            combatantId: middleBrother.id,
            passiveId: "irmao-do-meio",
            targetId: defeated.id,
          });
        }
      }
    }
  }
  refreshPigFamilyPassives(state);
}

const horsemenOrder = ["morte", "guerra", "peste", "fome"];

function horsemanIndex(combatant: CombatantState): number {
  const index = horsemenOrder.indexOf(combatant.spriteId);
  return index >= 0 ? index : horsemenOrder.indexOf(combatant.id);
}

function furyLimit(combatant: CombatantState): number {
  if (hasEquipment(combatant, "trofeu-torneio")) return 10;
  return hasPassive(combatant, "furia-incontida") ? 26 : 10;
}

function furyCount(combatant: CombatantState): number {
  return Math.min(furyLimit(combatant), Math.max(0, combatant.effects
    .find((effect) => effect.kind === "fury")?.amount ?? 0));
}

function changeFury(
  state: BattleState,
  combatant: CombatantState,
  amount: number,
  sourceId: string,
): number {
  const current = combatant.effects.find((effect) => effect.kind === "fury");
  const previous = furyCount(combatant);
  const maximum = furyLimit(combatant);
  const next = Math.min(maximum, Math.max(0, previous + amount));
  if (next === previous) return 0;
  if (next === 0) {
    combatant.effects = combatant.effects.filter((effect) => effect.kind !== "fury");
  } else if (current) {
    current.amount = next;
  } else {
    combatant.effects.push({
      id: `${combatant.id}-fury`,
      kind: "fury",
      amount: next,
      sourceId,
    });
  }
  const delta = next - previous;
  addEvent(state, delta > 0 ? "resource-gained" : "resource-spent", {
    combatantId: combatant.id,
    resource: "fury",
    amount: Math.abs(delta),
    total: next,
    maximum,
    sourceId,
  });
  return delta;
}

function heatCount(combatant: CombatantState): number {
  return Math.max(0, combatant.effects.find((effect) =>
    effect.kind === "heat" && effect.sourceId === "equipment-chapeu-fantasia",
  )?.amount ?? 0);
}

function changeHeat(state: BattleState, combatant: CombatantState, amount: number): void {
  const current = combatant.effects.find((effect) =>
    effect.kind === "heat" && effect.sourceId === "equipment-chapeu-fantasia",
  );
  const previous = heatCount(combatant);
  const next = Math.min(11, Math.max(0, previous + amount));
  if (next === previous) return;
  if (next === 0) {
    combatant.effects = combatant.effects.filter((effect) =>
      !(effect.kind === "heat" && effect.sourceId === "equipment-chapeu-fantasia"),
    );
  } else if (current) {
    current.amount = next;
  } else {
    combatant.effects.push({
      id: `${combatant.id}-heat`,
      kind: "heat",
      amount: next,
      sourceId: "equipment-chapeu-fantasia",
    });
  }
  addEvent(state, next > previous ? "resource-gained" : "resource-spent", {
    combatantId: combatant.id,
    resource: "heat",
    amount: Math.abs(next - previous),
    total: next,
    maximum: 11,
    sourceId: "equipment-chapeu-fantasia",
  });
  if (previous < 11 && next === 11) {
    const applied = applyEffect(
      combatant,
      { kind: "stun", turns: 3 },
      state.round,
      "equipment-chapeu-fantasia",
      ++state.effectSequence,
    );
    if (applied) addEvent(state, "effect-applied", { targetId: combatant.id, effect: "stun" });
    addEvent(state, "passive-triggered", {
      combatantId: combatant.id,
      passiveId: "equipment-chapeu-fantasia",
    });
  }
}

function rhythmCount(combatant: CombatantState): number {
  return Math.max(0, combatant.effects.find((effect) =>
    effect.kind === "rhythm" && effect.sourceId === "equipment-chapeu-aniversario",
  )?.amount ?? 0);
}

function changeRhythm(state: BattleState, combatant: CombatantState, amount: number): void {
  const current = combatant.effects.find((effect) =>
    effect.kind === "rhythm" && effect.sourceId === "equipment-chapeu-aniversario",
  );
  const previous = rhythmCount(combatant);
  const next = Math.min(10, Math.max(0, previous + amount));
  if (next === previous) return;
  if (next === 0) {
    combatant.effects = combatant.effects.filter((effect) =>
      !(effect.kind === "rhythm" && effect.sourceId === "equipment-chapeu-aniversario"),
    );
  } else if (current) {
    current.amount = next;
  } else {
    combatant.effects.push({
      id: `${combatant.id}-rhythm`,
      kind: "rhythm",
      amount: next,
      sourceId: "equipment-chapeu-aniversario",
    });
  }
  addEvent(state, next > previous ? "resource-gained" : "resource-spent", {
    combatantId: combatant.id,
    resource: "rhythm",
    amount: Math.abs(next - previous),
    total: next,
    maximum: 10,
    sourceId: "equipment-chapeu-aniversario",
  });
}

function destroyRaiderTrap(state: BattleState, trap: CombatantState, reason: string): void {
  if (!trap.alive) return;
  trap.hp = 0;
  trap.alive = false;
  trap.pa = 0;
  trap.defeatHandled = true;
  addEvent(state, "combatant-expired", { combatantId: trap.id, reason });
}

function triggerRaiderTraps(
  state: BattleState,
  attacker: CombatantState,
  attackedAlly: CombatantState,
): void {
  const traps = state.combatants.filter((combatant) =>
    combatant.side === attackedAlly.side
    && combatant.alive
    && hasPassive(combatant, "raider-trap")
    && combatant.effects.some((effect) => effect.kind === "hidden"),
  );
  for (const trap of traps) {
    const owner = state.combatants.find((combatant) => combatant.id === trap.summonOwnerId);
    if (!owner) throw new Error(`Raider trap ${trap.id} has no Pip owner.`);
    const damage = strikeDamage(stat(owner, "attack"), 1, stat(attacker, "defense"), false);
    applyDefenses(state, attacker, damage);
    addEvent(state, "damage", {
      attackerId: trap.id,
      targetId: attacker.id,
      abilityId: "armadilha-ancestral",
      amount: damage,
      critical: false,
      power: "physical",
    });
    const stunRoll = roll(state.rng, 0.5);
    state.rng = stunRoll.state;
    if (stunRoll.hit) {
      const applied = applyEffect(
        attacker,
        { kind: "stun", turns: 1 },
        state.round,
        "armadilha-ancestral",
        ++state.effectSequence,
      );
      if (applied) addEvent(state, "effect-applied", { targetId: attacker.id, effect: "stun" });
    }
    addEvent(state, "passive-triggered", {
      combatantId: owner.id,
      passiveId: "armadilha-ancestral",
      targetId: attacker.id,
    });
    destroyRaiderTrap(state, trap, "trap-triggered");
  }
}

function advanceHorsemenRotation(state: BattleState): void {
  const livingHorsemen = state.combatants.filter((combatant) =>
    alive(combatant) && hasPassive(combatant, "colaboracao-dominio"),
  );
  if (livingHorsemen.length < 2) return;

  for (let offset = 1; offset <= horsemenOrder.length; offset += 1) {
    const index = (state.horsemenRotationIndex + offset + horsemenOrder.length) % horsemenOrder.length;
    const selected = livingHorsemen.find((combatant) => horsemanIndex(combatant) === index);
    if (!selected) continue;

    state.horsemenRotationIndex = index;
    const threat = applyEffect(selected, { kind: "threat", rounds: 1 }, state.round, "colaboracao-dominio");
    if (threat) addEvent(state, "effect-applied", { targetId: selected.id, effect: "threat" });
    selected.pa += 10;
    addEvent(state, "pa-gained", {
      targetId: selected.id,
      amount: 10,
      sourceId: "colaboracao-dominio",
    });
    addEvent(state, "passive-triggered", {
      combatantId: selected.id,
      passiveId: "colaboracao-dominio",
    });
    return;
  }
}

function isCorvus(combatant: CombatantState): boolean {
  return hasPassive(combatant, "asa-invisivel-mercado");
}

function applyMarketCrown(state: BattleState, corvus: CombatantState): void {
  if (corvus.marketCrown) return;
  corvus.marketCrown = true;
  corvus.maxHp *= 1.5;
  corvus.hp *= 1.5;
  corvus.base.attack *= 1.5;
  corvus.base.imagination *= 2;
  corvus.base.defense *= 1.5;
  corvus.base.speed *= 2;
  addEvent(state, "passive-triggered", {
    combatantId: corvus.id,
    passiveId: "asa-invisivel-mercado",
    status: "market-crown",
  });
}

function gainCorvusResource(
  state: BattleState,
  corvus: CombatantState,
  resource: "gems" | "coins",
  amount: number,
): void {
  if (amount <= 0) return;
  const field = resource === "gems" ? "marketGems" : "marketCoins";
  const previous = corvus[field];
  corvus[field] = Math.min(100, previous + amount);
  const gained = corvus[field] - previous;
  if (gained > 0) {
    addEvent(state, "resource-gained", {
      combatantId: corvus.id,
      resource: resource === "gems" ? "gemas-preciosas" : "moedas-valiosas",
      amount: gained,
    });
  }
  if (corvus.marketGems >= 100 && corvus.marketCoins >= 100) applyMarketCrown(state, corvus);
}

function grantCorvusResource(state: BattleState, side: SideId, resource: "gems" | "coins"): void {
  for (const corvus of state.combatants.filter((combatant) =>
    combatant.side === side && alive(combatant) && isCorvus(combatant),
  )) {
    gainCorvusResource(state, corvus, resource, 1);
  }
}

function spendCorvusResource(
  state: BattleState,
  corvus: CombatantState,
  resource: "gems" | "coins",
  amount: number,
): void {
  const field = resource === "gems" ? "marketGems" : "marketCoins";
  corvus[field] -= amount;
  addEvent(state, "resource-spent", {
    combatantId: corvus.id,
    resource: resource === "gems" ? "gemas-preciosas" : "moedas-valiosas",
    amount,
  });
}

function resolveCorvusSummonTurn(state: BattleState, summoned: CombatantState): void {
  if (!summoned.summonOwnerId) return;
  const owner = state.combatants.find((combatant) =>
    combatant.id === summoned.summonOwnerId && combatant.side === summoned.side && alive(combatant),
  );
  if (!owner || !isCorvus(owner)) return;
  if (hasPassive(summoned, "corvus-manager")) {
    gainCorvusResource(state, owner, "gems", 5);
    gainCorvusResource(state, owner, "coins", 5);
  } else if (hasPassive(summoned, "corvus-counter")) {
    const higherResource = owner.marketGems > owner.marketCoins ? "gems" : "coins";
    const lowerResource = higherResource === "gems" ? "coins" : "gems";
    const higherField = higherResource === "gems" ? "marketGems" : "marketCoins";
    const lowerField = lowerResource === "gems" ? "marketGems" : "marketCoins";
    if (owner[higherField] > owner[lowerField] && owner[higherField] >= 5 && owner[lowerField] < 100) {
      spendCorvusResource(state, owner, higherResource, 5);
      gainCorvusResource(state, owner, lowerResource, 10);
    }
  }
}

function hasEquipment(combatant: CombatantState, equipmentId: string): boolean {
  return hasPassive(combatant, `equipment-${equipmentId}`);
}

function isSerpentVisorEffect(effect: ActiveEffect): boolean {
  return effect.sourceId === serpentVisorSourceId;
}

function hasSerpentVisorMark(combatant: CombatantState): boolean {
  return combatant.effects.some((effect) =>
    effect.kind === "serpent-mark" && isSerpentVisorEffect(effect),
  );
}

function replaceableSerpentMarks(state: BattleState): Array<{
  combatant: CombatantState;
  effect: ActiveEffect;
}> {
  return state.combatants.flatMap((combatant) =>
    combatant.effects
      .filter((effect) =>
        effect.kind === "serpent-mark"
        && !isSerpentVisorEffect(effect)
        && effect.sourceId !== "portador-marca-cao"
        && effect.sourceId !== "portador-marca-coelho",
      )
      .map((effect) => ({ combatant, effect })),
  );
}

function isPip(combatant: CombatantState): boolean {
  return combatant.spriteId.startsWith("pip-") || combatant.pipDisguise !== undefined;
}

const proofPassiveIds = [
  "provacao-menor",
  "provacao-media",
  "protecao-profeta",
  "profecia-fazenda",
  "profecia-inevitavel",
  "equipment-manto-arauto",
];

export function getProofSources(state: BattleState): Array<{
  combatant: CombatantState;
  passiveIds: string[];
}> {
  return state.combatants.flatMap((combatant) => {
    if (!alive(combatant)) return [];
    const passiveIds = proofPassiveIds.filter((passiveId) => hasPassive(combatant, passiveId));
    return passiveIds.length > 0 ? [{ combatant, passiveIds }] : [];
  });
}

const serpentVisorSourceId = "equipment-olhos-serpente";
const serpentStartingMarkSourceId = "serpent-siege-start-mark";
const serpentFruitAbilityIds = new Set(["fruto-tentacao", "fruto-chefe"]);
const serpentKissAbilityIds = new Set(["beijo-judas", "beijo-chefe"]);

function isSerpentFruit(abilityId: string): boolean {
  return serpentFruitAbilityIds.has(abilityId);
}

function serpentNullifiesImaginaryDamage(attacker: CombatantState, target: CombatantState, power: AbilityDef["power"]): boolean {
  return power === "imaginary"
    && attacker.side !== target.side
    && (hasPassive(target, "enganadora") || hasPassive(target, "enganadora-chefe"))
    && attacker.effects.some((effect) => effect.kind === "serpent-mark");
}

function removeHidden(state: BattleState, combatant: CombatantState): void {
  if (!combatant.effects.some((effect) => effect.kind === "hidden")) return;
  combatant.effects = combatant.effects.filter((effect) => effect.kind !== "hidden");
  combatant.lastHiddenExitRound = state.round;
  if (hasPassive(combatant, "caca-ao-tesouro")) combatant.charleyDepth = 0;
  addEvent(state, "effect-ended", { combatantId: combatant.id, effect: "hidden" });
}

function canUseExtraFlask(combatant: CombatantState): boolean {
  return hasPassive(combatant, "setup-laboratorio") && combatant.extraFlasks > 0;
}

function roundPaGain(combatant: CombatantState): number {
  if (combatant.spriteId === "boneco-treinamento") return 10;
  return paGain(stat(combatant, "speed"))
    + (hasPassive(combatant, "corvus-automatic-summon") ? 1 : 0);
}

function syncMantoProofBonus(state: BattleState): void {
  const sourceId = "equipment-manto-arauto-proof";
  for (const combatant of state.combatants.filter((candidate) => hasEquipment(candidate, "manto-arauto"))) {
    const amount = Math.min(state.proof, 6) * 5;
    const effectIndex = combatant.effects.findIndex((effect) =>
      effect.kind === "stat" && effect.stat === "defense" && effect.sourceId === sourceId,
    );
    if (amount === 0) {
      if (effectIndex >= 0) combatant.effects.splice(effectIndex, 1);
      continue;
    }
    if (effectIndex >= 0) {
      combatant.effects[effectIndex] = { ...combatant.effects[effectIndex], amount };
    } else {
      applyEffect(combatant, { kind: "stat", stat: "defense", amount }, state.round, sourceId);
    }
  }
}

function endFieldEffectsOnKnockout(state: BattleState, knockoutOccurred: boolean): void {
  if (!knockoutOccurred || state.fieldEffects.length === 0) return;
  for (const effect of state.fieldEffects) {
    addEvent(state, "field-effect-ended", { effect: effect.kind, reason: "combatant-defeated" });
  }
  state.fieldEffects = [];
}

function removeKOs(
  state: BattleState,
  suppressedGuardianPassiveIds: Set<string> = new Set(),
): void {
  for (const trap of state.combatants.filter((combatant) =>
    combatant.alive
    && hasPassive(combatant, "raider-trap")
    && !combatant.effects.some((effect) => effect.kind === "hidden"),
  )) {
    destroyRaiderTrap(state, trap, "hidden-removed");
  }
  const newlyDefeated: CombatantState[] = [];
  const pressagioDefeats = new Set<string>();
  for (const combatant of state.combatants) {
    if (combatant.hp <= 0) {
      if (!combatant.defeatHandled) {
        newlyDefeated.push(combatant);
        combatant.defeatHandled = true;
      }
      combatant.hp = 0;
      combatant.alive = false;
      combatant.pa = 0;
    }
  }
  for (const defeated of newlyDefeated) {
    if (defeated.spriteId !== "morte") continue;
    for (const marked of state.combatants.filter((combatant) =>
      combatant.alive
      && combatant.effects.some((effect) => effect.kind === "death-omen" && effect.sourceId === "morte"),
    )) {
      marked.hp = 0;
      marked.alive = false;
      marked.pa = 0;
      marked.defeatHandled = true;
      newlyDefeated.push(marked);
      pressagioDefeats.add(marked.id);
      if (suppressedGuardianPassiveIds.has(defeated.id)) {
        suppressedGuardianPassiveIds.add(marked.id);
      }
      addEvent(state, "passive-triggered", {
        combatantId: defeated.id,
        passiveId: "pressagio",
        targetId: marked.id,
      });
      addEvent(state, "combatant-defeated", {
        combatantId: marked.id,
        sourceId: "pressagio",
        killerId: defeated.id,
      });
    }
  }
  for (const defeated of newlyDefeated) {
    if (pressagioDefeats.has(defeated.id)) continue;
    let lastImpact: BattleState["events"][number] | undefined;
    for (let index = state.events.length - 1; index >= 0; index -= 1) {
      const event = state.events[index];
      if ((event?.type === "damage" && event.targetId === defeated.id)
        || (event?.type === "bleed-damage" && event.combatantId === defeated.id)) {
        lastImpact = event;
        break;
      }
    }
    const killerId = lastImpact?.type === "damage" && typeof lastImpact.attackerId === "string"
      ? lastImpact.attackerId
      : undefined;
    const killer = killerId
      ? state.combatants.find((combatant) => combatant.id === killerId)
      : undefined;
    if (killer
      && killer.side !== defeated.side
      && hasPassive(killer, "saqueador-implacavel")) {
      killer.pa += 3;
      const attackBonus = applyEffect(
        killer,
        { kind: "stat", stat: "attack", amount: 10, turns: 3 },
        state.round,
        "saqueador-implacavel",
      );
      addEvent(state, "pa-gained", {
        targetId: killer.id,
        amount: 3,
        sourceId: "saqueador-implacavel",
      });
      if (attackBonus) addEvent(state, "effect-applied", { targetId: killer.id, effect: "stat" });
      addEvent(state, "passive-triggered", {
        combatantId: killer.id,
        passiveId: "saqueador-implacavel",
        targetId: defeated.id,
      });
    }
    addEvent(state, "combatant-defeated", {
      combatantId: defeated.id,
      ...(killerId ? { killerId } : {}),
    });
    if (defeated.spriteId === "escudo-arcano") {
      const sourceId = "equipment-armacao-abajur-shield";
      let grantedBuff = false;
      for (const ally of state.combatants.filter((combatant) =>
        combatant.side === defeated.side && alive(combatant),
      )) {
        if (ally.effects.some((effect) =>
          effect.kind === "stat"
          && effect.stat === "imagination"
          && effect.sourceId === sourceId,
        )) continue;
        const applied = applyEffect(
          ally,
          { kind: "stat", stat: "imagination", amount: 20 },
          state.round,
          sourceId,
        );
        if (applied) {
          addEvent(state, "effect-applied", { targetId: ally.id, effect: "stat" });
          grantedBuff = true;
        }
      }
      if (grantedBuff) {
        addEvent(state, "passive-triggered", {
          combatantId: defeated.summonOwnerId ?? defeated.id,
          passiveId: "equipment-armacao-abajur",
          targetId: defeated.id,
        });
      }
    }
  }
  for (const defeated of newlyDefeated) {
    for (const pip of state.combatants.filter((combatant) =>
      alive(combatant)
      && isPip(combatant)
      && combatant.side === defeated.side
      && hasEquipment(combatant, "trofeu-torneio"),
    )) {
      changeFury(state, pip, 5, "equipment-trofeu-torneio");
    }
    if (horsemanIndex(defeated) >= 0) {
      for (const war of state.combatants.filter((combatant) =>
        alive(combatant)
        && combatant.id !== defeated.id
        && hasPassive(combatant, "progressao-conflito"),
      )) {
        changeFury(state, war, 5, "progressao-conflito");
      }
    }
    if (hasPassive(defeated, "amor-puro")
      && !suppressedGuardianPassiveIds.has(defeated.id)
      && state.winner === null) {
      state.winner = defeated.side;
      state.phase = "ended";
      state.activeId = null;
      state.endReason = "guardian-eliminated";
      addEvent(state, "battle-ended", {
        winner: state.winner,
        endReason: state.endReason,
        combatantId: defeated.id,
      });
    }
  }
  resolvePigFamilyKnockouts(state, newlyDefeated);
  const sides = ["a", "b"] as const;
  for (const side of sides) {
    if (!state.combatants.some((combatant) => combatant.side === side && alive(combatant))) {
      if (state.winner === null) {
        const winner = side === "a" ? "b" : "a";
        state.winner = winner;
        state.phase = "ended";
        state.activeId = null;
        state.endReason = "team-defeat";
        addEvent(state, "battle-ended", { winner, endReason: state.endReason });
      }
    }
  }
  refreshClassSynergies(state);
}

function setupCombatant(setup: CombatantSetup): CombatantState {
  const statusMultiplier = setup.marketCrown ? 2 : 1;
  const maxHp = setup.maxHp * statusMultiplier;
  const startingEffects = [
    ...(setup.startingEffects ?? []),
    ...(setup.passives?.includes("maple-bully")
      ? [{ kind: "hidden" as const, sourceId: "maple-bully" }]
      : []),
    ...(setup.passives?.includes("base-subterranea")
      ? [{ kind: "hidden" as const, sourceId: "base-subterranea" }]
      : []),
  ];
  return {
    id: setup.id,
    spriteId: setup.spriteId ?? setup.id,
    spriteFolder: setup.spriteFolder,
    name: setup.name,
    side: setup.side,
    combatClass: setup.combatClass,
    maxHp,
    hp: (setup.hp ?? setup.maxHp) * statusMultiplier,
    alive: (setup.hp ?? setup.maxHp) > 0,
    defeatHandled: (setup.hp ?? setup.maxHp) <= 0,
    base: {
      attack: setup.attack * statusMultiplier,
      imagination: setup.imagination * statusMultiplier,
      defense: setup.defense * statusMultiplier,
      speed: setup.speed * statusMultiplier,
      precision: setup.precision ?? 100,
      critRate: setup.critRate ?? 10,
    },
    pa: 0,
    abilities: setup.abilities ?? [],
    passives: setup.passives ?? [],
    borrowedPassives: [],
    proofDamageUnlocked: false,
    extraFlasks: setup.extraFlasks ?? (setup.passives?.includes("setup-laboratorio") ? 2 : 0),
    items: setup.items ?? [],
    effects: startingEffects.map((effect, index) => ({
      id: `${setup.id}-starting-${index}`,
      kind: effect.kind,
      turnsLeft: effect.turns,
      roundsLeft: effect.rounds,
      stat: effect.stat,
      amount: effect.amount,
      percentage: effect.percentage,
      abilityId: effect.abilityId,
      sourceId: effect.sourceId ?? "siege-start",
    })),
    louiseLastStandUsed: false,
    surviveLethalOnce: setup.surviveLethalOnce ?? false,
    surviveLethalUsed: false,
    underworldReviveUsed: false,
    deathExplosionUsed: false,
    transformation: setup.transformation
      ? {
        ...setup.transformation,
        statDeltas: { ...setup.transformation.statDeltas },
        abilities: [...setup.transformation.abilities],
        passives: [...setup.transformation.passives],
      }
      : undefined,
    classBorrowedAbilityIds: [],
    marketGems: setup.marketGems ?? 0,
    marketCoins: setup.marketCoins ?? 0,
    marketCrown: setup.marketCrown ?? false,
    charleyDepth: setup.passives?.includes("base-subterranea") ? 1 : 0,
    meloraPollen: 0,
    nextAttackCritBonus: 0,
    abilityReadyRounds: {},
    nextRoundPaBonus: 0,
    passedTurnThisRound: false,
    offensiveActionThisRound: false,
    stunnedTurnHealingFractions: [],
    slowSteadyPassCount: 0,
    neutralizeStatusModsAfterNextAction: false,
    summonOwnerId: setup.summonOwnerId,
    summonSourceId: setup.summonSourceId,
    summonTemplateId: setup.summonTemplateId,
    summonTurnsRemaining: setup.summonDurationTurns,
  };
}

function applyMarkedCombatantPassives(state: BattleState, combatant: CombatantState): void {
  const markPassive = hasPassive(combatant, "portador-marca-cao")
    ? "portador-marca-cao"
    : hasPassive(combatant, "portador-marca-coelho")
      ? "portador-marca-coelho"
      : undefined;
  if (!markPassive) return;

  const bonuses = markPassive === "portador-marca-cao"
    ? [["attack", 20], ["defense", 60]] as const
    : [["attack", 50], ["defense", 30]] as const;
  if (!combatant.effects.some((effect) => effect.kind === "serpent-mark")) {
    const mark = applyEffect(combatant, { kind: "serpent-mark" }, state.round, markPassive);
    if (mark) addEvent(state, "effect-applied", { targetId: combatant.id, effect: "serpent-mark" });
  }
  for (const [statName, amount] of bonuses) {
    const applied = applyEffect(
      combatant,
      { kind: "stat", stat: statName, amount },
      state.round,
      markPassive,
    );
    if (applied) addEvent(state, "effect-applied", { targetId: combatant.id, effect: "stat" });
  }
  addEvent(state, "passive-triggered", { combatantId: combatant.id, passiveId: markPassive });
}

export function availableSummonSlots(state: BattleState, actor: CombatantState, ability: AbilityDef): number {
  const summon = ability.summon;
  if (!summon) return 0;
  const sourceId = `${actor.id}:${ability.id}`;
  const sourceCount = state.combatants.filter((combatant) =>
    combatant.side === actor.side
    && combatant.alive
    && combatant.summonSourceId === sourceId,
  ).length;
  const teamTemplateIds = new Set(summon.templates.map((template) => template.spriteId ?? template.id));
  const teamCount = state.combatants.filter((combatant) =>
    combatant.side === actor.side
    && combatant.alive
    && teamTemplateIds.has(combatant.summonTemplateId ?? combatant.spriteId),
  ).length;
  const templateSlots = summon.maxAlivePerTemplate === undefined
    ? Infinity
    : summon.templates.reduce((sum, template) => {
      const templateId = template.spriteId ?? template.id;
      const sourceTemplateCount = state.combatants.filter((combatant) =>
        combatant.side === actor.side
        && combatant.alive
        && combatant.summonSourceId === sourceId
        && combatant.summonTemplateId === templateId,
      ).length;
      return sum + Math.max(0, summon.maxAlivePerTemplate! - sourceTemplateCount);
    }, 0);
  return Math.max(
    0,
    Math.min(
      summon.count ?? 1,
      (summon.maxAlive ?? Infinity) - sourceCount,
      templateSlots,
      (summon.teamMaxAlive ?? Infinity) - teamCount,
    ),
  );
}

function meloraOwnerFor(state: BattleState, servant: CombatantState): CombatantState | undefined {
  if (!servant.summonOwnerId) return undefined;
  return state.combatants.find((combatant) =>
    combatant.id === servant.summonOwnerId
    && combatant.side === servant.side
    && hasPassive(combatant, "estoque-real"),
  );
}

function changeMeloraPollen(state: BattleState, owner: CombatantState, amount: number): void {
  const previous = owner.meloraPollen ?? 0;
  const current = Math.max(0, Math.min(10, previous + amount));
  if (current === previous) return;
  owner.meloraPollen = current;
  addEvent(state, "resource-changed", {
    combatantId: owner.id,
    resource: "pollen",
    amount: current - previous,
    value: current,
  });
}

function meloraSummonFor(state: BattleState, actor: CombatantState): NonNullable<AbilityDef["summon"]> {
  const hiveAlreadyAlive = state.combatants.some((combatant) =>
    combatant.side === actor.side
    && combatant.spriteId === "colmeia-real"
    && alive(combatant),
  );
  return {
    templates: hiveAlreadyAlive
      ? []
      : [{
        id: "colmeia-real",
        spriteFolder: "characters",
        name: "Colmeia Real",
        side: actor.side,
        maxHp: 600,
        attack: 0,
        imagination: 0,
        defense: 25,
        speed: 6,
        abilities: [{
          id: "gerar-polen",
          name: "Trabalho da Colmeia",
          target: "none",
        }],
        passives: ["melora-automatic-summon", "melora-hive"],
      }],
    count: hiveAlreadyAlive ? 0 : 1,
    maxAlive: 1,
    maxAlivePerTemplate: 1,
    teamMaxAlive: 1,
  };
}

function meloraSwarmTemplate(templateId: "enxame-operarios" | "enxame-zangoes", side: SideId): CombatantSetup {
  return templateId === "enxame-operarios"
    ? {
      id: templateId,
      spriteFolder: "characters",
      name: "Enxame de Operários",
      side,
      maxHp: 200,
      attack: 0,
      imagination: 0,
      defense: 25,
      speed: 5,
      abilities: [{ id: "trabalho-operario", name: "Trabalho Operário", target: "none" }],
      passives: ["melora-automatic-summon", "melora-worker"],
    }
    : {
      id: templateId,
      spriteFolder: "characters",
      name: "Enxame de Zangões",
      side,
      maxHp: 300,
      attack: 0,
      imagination: 0,
      defense: 25,
      speed: 5,
      abilities: [{
        id: "trabalho-da-guarda",
        name: "Trabalho da Guarda",
        target: "enemy",
        power: "imaginary",
        powerOwnerStat: "imagination",
        multiplier: 0.5,
      }],
      passives: ["melora-automatic-summon", "melora-drone"],
    };
}

function clearReplaceableSerpentMark(combatant: CombatantState): void {
  combatant.effects = combatant.effects.filter((effect) =>
    isSerpentVisorEffect(effect)
    || (effect.kind !== "serpent-mark"
      && !serpentFruitAbilityIds.has(effect.sourceId ?? "")
      && !serpentKissAbilityIds.has(effect.sourceId ?? "")
      && effect.sourceId !== "portador-marca-cao"
      && effect.sourceId !== "portador-marca-coelho"
      && effect.sourceId !== serpentStartingMarkSourceId),
  );
}

function addSummonedCombatants(state: BattleState, actor: CombatantState, ability: AbilityDef): void {
  const summon = ability.summon;
  if (!summon) return;
  let remaining = Math.min(summon.count ?? 1, availableSummonSlots(state, actor, ability));
  const sourceId = `${actor.id}:${ability.id}`;
  const selectedTemplates = new Set<string>();
  let index = 0;
  while (remaining > 0) {
    let template: CombatantSetup | undefined = summon.templates[0];
    if (summon.summonEachTemplate && summon.maxAlivePerTemplate !== undefined) {
      template = summon.templates.find((candidate) => {
        const templateId = candidate.spriteId ?? candidate.id;
        const sourceTemplateCount = state.combatants.filter((combatant) =>
          combatant.side === actor.side
          && combatant.alive
          && combatant.summonSourceId === sourceId
          && combatant.summonTemplateId === templateId,
        ).length;
        return !selectedTemplates.has(templateId)
          && sourceTemplateCount < summon.maxAlivePerTemplate!;
      });
    } else if (summon.maxAlivePerTemplate !== undefined) {
      const availableTemplates = summon.templates.filter((candidate) => {
        const templateId = candidate.spriteId ?? candidate.id;
        return state.combatants.filter((combatant) =>
          combatant.side === actor.side
          && combatant.alive
          && combatant.summonSourceId === sourceId
          && combatant.summonTemplateId === templateId,
        ).length < summon.maxAlivePerTemplate!;
      });
      if (availableTemplates.length > 1) {
        const random = nextRandom(state.rng);
        state.rng = random.state;
        template = availableTemplates[Math.floor(random.value * availableTemplates.length)];
      } else {
        template = availableTemplates[0];
      }
    } else if (summon.templates.length > 1) {
      const random = nextRandom(state.rng);
      state.rng = random.state;
      template = summon.templates[Math.floor(random.value * summon.templates.length)];
    }
    if (!template) break;
    if (summon.summonEachTemplate) {
      selectedTemplates.add(template.spriteId ?? template.id);
    }
    const summonOwnerId = hasPassive(actor, "melora-hive")
      ? actor.summonOwnerId ?? actor.id
      : actor.id;
    const summoned = setupCombatant({
      ...template,
      id: `${actor.id}-summon-${ability.id}-${state.actions.length}-${index}`,
      spriteId: template.spriteId ?? template.id,
      side: actor.side,
      summonOwnerId,
      summonSourceId: sourceId,
      summonTemplateId: template.spriteId ?? template.id,
      summonDurationTurns: summon.durationTurns,
    });
    if (summon.defenseOwnerStat) {
      summoned.base.defense = fieldStat(state, actor, summon.defenseOwnerStat);
    }
    if (state.combatants.some((combatant) =>
      combatant.side === summoned.side && hasPassive(combatant, "siege-beast-team-damage"),
    )) {
      summoned.base.attack += 20;
    }
    state.combatants.push(summoned);
    applyMarkedCombatantPassives(state, summoned);
    if (summoned.spriteId === "barricada-troncos"
      && hasPassive(actor, "siege-beaver-barricade-heal")) {
      heal(state, actor, actor.maxHp * 0.2, actor);
      addEvent(state, "passive-triggered", {
        combatantId: actor.id,
        passiveId: "siege-beaver-barricade-heal",
      });
    }
    if (summoned.spriteId.startsWith("castor-")) {
      const patriarch = state.combatants.find((candidate) =>
        candidate.side === summoned.side && alive(candidate) && hasPassive(candidate, "siege-beaver-dynamic-attack"),
      );
      if (patriarch) patriarch.base.attack += 10;
    }
    if (summoned.spriteId.startsWith("rato-")) {
      const ratKing = state.combatants.find((candidate) =>
        candidate.side === summoned.side && alive(candidate) && hasPassive(candidate, "siege-rat-dynamic-attack"),
      );
      if (ratKing) ratKing.base.attack += 10;
    }
    for (const effect of summon.initialEffects ?? []) {
      const applied = applyCombatEffect(
        state,
        summoned,
        effect,
        state.round,
        ability.id,
        ++state.effectSequence,
        actor.side,
        actor,
      );
      if (applied) addEvent(state, "effect-applied", { targetId: summoned.id, effect: applied.kind });
    }
    addEvent(state, "combatant-summoned", {
      combatantId: actor.id,
      targetId: summoned.id,
      name: summoned.name,
      abilityId: ability.id,
    });
    remaining -= 1;
    index += 1;
  }
}

function refreshClassSynergies(state: BattleState): void {
  for (const side of ["a", "b"] as const) {
    const sideCombatants = state.combatants.filter((combatant) => combatant.side === side && alive(combatant));
    const bards = sideCombatants.filter((combatant) => combatant.combatClass === "Bardo");
    const grandBandActive = bards.length >= 2
      && bards.some((combatant) => hasPassive(combatant, "uma-banda-grandiosa"));

    for (const combatant of state.combatants.filter((candidate) => candidate.side === side)) {
      combatant.effects = combatant.effects.filter((effect) =>
        effect.sourceId !== "uma-banda-grandiosa" && effect.sourceId !== "duetos-amigaveis",
      );
      if (!alive(combatant)) continue;
      if (grandBandActive) {
        applyEffect(
          combatant,
          { kind: "stat", stat: "speed", amount: 1 },
          state.round,
          "uma-banda-grandiosa",
        );
      }
      if (bards.length >= 2
        && combatant.combatClass === "Bardo"
        && hasPassive(combatant, "duetos-amigaveis")) {
        applyEffect(
          combatant,
          { kind: "stat", stat: "speed", amount: 2 },
          state.round,
          "duetos-amigaveis",
        );
      }
    }

    for (const ratKing of state.combatants.filter((combatant) =>
      combatant.side === side
      && (hasPassive(combatant, "mestre-ruas")
        || combatant.abilities.some((ability) => ability.id === "mestre-ruas-chefe")),
    )) {
      const priorBorrowedIds = new Set(ratKing.classBorrowedAbilityIds);
      ratKing.abilities = ratKing.abilities.filter((ability) => !priorBorrowedIds.has(ability.id));
      ratKing.classBorrowedAbilityIds = [];
      for (const rogue of sideCombatants.filter((combatant) => combatant.combatClass === "Ladino")) {
        rogue.effects = rogue.effects.filter((effect) => effect.sourceId !== "mestre-ruas");
      }
      const alliedRogues = sideCombatants.filter((combatant) =>
        combatant.id !== ratKing.id && combatant.combatClass === "Ladino",
      );
      if (alliedRogues.length > 0) {
        for (const rogue of sideCombatants.filter((combatant) => combatant.combatClass === "Ladino")) {
          applyEffect(
            rogue,
            { kind: "stat", stat: "attack", amount: alliedRogues.length * 10 },
            state.round,
            "mestre-ruas",
          );
        }
      }
      const knownAbilityIds = new Set(ratKing.abilities.map((ability) => ability.id));
      for (const rogue of alliedRogues) {
        for (const ability of rogue.abilities) {
          if (knownAbilityIds.has(ability.id)) continue;
          ratKing.abilities.push(ability);
          ratKing.classBorrowedAbilityIds.push(ability.id);
          knownAbilityIds.add(ability.id);
        }
      }
    }
  }
}

export function createBattle(setup: BattleSetup): BattleState {
  if (setup.combatants.length < 2) throw new IllegalActionError("A battle needs at least two combatants.");
  const combatants = setup.combatants.map(setupCombatant);
  const state: BattleState = {
    engineVersion: "0.2.0",
    rulesVersion: "2026-11-27",
    seed: setup.seed,
    rng: setup.seed >>> 0,
    round: 0,
    phase: "awaiting",
    combatants,
    fieldEffects: [],
    queue: [],
    queueIndex: 0,
    activeId: null,
    winner: null,
    endReason: null,
    proof: setup.startingProof ?? 0,
    proofVictoryThreshold: setup.proofVictoryThreshold ?? 13,
    loveProof: combatants.some((combatant) => alive(combatant) && hasPassive(combatant, "amor-puro"))
      ? { a: 0, b: 0 }
      : null,
    horsemenRotationIndex: -1,
    lastAbility: null,
    effectSequence: 0,
    events: [],
    actions: [],
  };
  for (const side of ["a", "b"] as const) {
    const sideCombatants = state.combatants.filter((combatant) => combatant.side === side && alive(combatant));
    const bardCount = sideCombatants.filter((combatant) => combatant.combatClass === "Bardo").length;
    if (bardCount >= 2 && sideCombatants.some((combatant) => hasPassive(combatant, "uma-banda-grandiosa"))) {
      for (const combatant of sideCombatants) {
        applyEffect(combatant, { kind: "stat", stat: "speed", amount: 1 }, state.round, "uma-banda-grandiosa");
      }
    }
    if (bardCount >= 2) {
      for (const combatant of sideCombatants.filter((candidate) => hasPassive(candidate, "duetos-amigaveis"))) {
        applyEffect(combatant, { kind: "stat", stat: "speed", amount: 2 }, state.round, "duetos-amigaveis");
      }
    }
  }
  for (const combatant of combatants) {
    applyMarkedCombatantPassives(state, combatant);
  }
  refreshPigFamilyPassives(state);
  for (const maple of combatants.filter((combatant) =>
    alive(combatant) && hasPassive(combatant, "maple-bully"),
  )) {
    for (const squirrel of combatants.filter((combatant) =>
      combatant.side === maple.side
      && alive(combatant)
      && (combatant.spriteId.startsWith("esquilo-") || hasPassive(combatant, "maple-bully")),
    )) {
      for (const statName of ["attack", "imagination"] as const) {
        const applied = applyEffect(
          squirrel,
          { kind: "stat", stat: statName, amount: 55 },
          state.round,
          `maple-bully-${maple.id}`,
        );
        if (applied) addEvent(state, "effect-applied", { targetId: squirrel.id, effect: "stat" });
      }
    }
    addEvent(state, "passive-triggered", {
      combatantId: maple.id,
      passiveId: "maple-bully",
    });
  }
  refreshClassSynergies(state);
  refreshThreatPassives(state);
  addEvent(state, "battle-started", { seed: setup.seed });
  return state;
}

export function forfeitBattle(state: BattleState, losingSide: SideId): BattleState {
  if (state.phase === "ended") return state;
  state.winner = losingSide === "a" ? "b" : "a";
  state.phase = "ended";
  state.activeId = null;
  state.endReason = "forfeit";
  addEvent(state, "battle-ended", { winner: state.winner, endReason: state.endReason });
  return state;
}

function fieldStat(state: BattleState, combatant: CombatantState, name: Parameters<typeof stat>[1]): number {
  const base = stat(combatant, name);
  const fieldBonus = name === "imagination" && state.fieldEffects.some((effect) => effect.kind === "sala-brincadeira")
    ? 10
    : 0;
  const serpentMarkBonus = name === "imagination" && hasPassive(combatant, "siege-serpent-four-marks")
    ? state.combatants.filter((candidate) => candidate.effects.some((effect) => effect.kind === "serpent-mark")).length * 10
    : 0;
  return base + fieldBonus + serpentMarkBonus;
}

function lakeWeaponCriticalBonus(state: BattleState, combatant: CombatantState): number {
  if (!hasEquipment(combatant, "tridente-mare-lago")) return 0;
  return Math.min(40, Math.max(0, state.proof) * 3);
}

function applyFieldEffect(state: BattleState, ability: AbilityDef): void {
  if (!ability.fieldEffect) return;
  const existing = state.fieldEffects.find((effect) => effect.kind === ability.fieldEffect?.kind);
  const applied: ActiveFieldEffect = {
    kind: ability.fieldEffect.kind,
    roundsLeft: ability.fieldEffect.rounds,
    description: ability.fieldEffect.description,
  };
  if (existing) {
    existing.roundsLeft = applied.roundsLeft;
    existing.description = applied.description;
  } else {
    state.fieldEffects.push(applied);
  }
  addEvent(state, "field-effect-applied", { effect: applied.kind, roundsLeft: applied.roundsLeft });
}

function sumTeamSpeed(
  combatants: CombatantState[],
  side: BattleState["combatants"][number]["side"],
): number {
  return combatants
    .filter((combatant) => combatant.side === side && alive(combatant))
    .reduce((sum, combatant) => sum + stat(combatant, "speed"), 0);
}

function orderEligible(
  combatants: CombatantState[],
  initialRng: number,
): { ordered: CombatantState[]; rng: number } {
  const eligible = combatants.filter((combatant) =>
    alive(combatant)
    && (combatant.pa >= 10 || canUseExtraFlask(combatant)),
  );
  const randomRanks = new Map<string, number>();
  let rng = initialRng;
  for (const combatant of eligible) {
    const tieRoll = roll(rng, 0.5);
    rng = tieRoll.state;
    randomRanks.set(combatant.id, tieRoll.hit ? 1 : 0);
  }
  eligible.sort((left, right) => {
    if (right.pa !== left.pa) return right.pa - left.pa;
    if (stat(right, "speed") !== stat(left, "speed")) return stat(right, "speed") - stat(left, "speed");
    const teamDifference = sumTeamSpeed(combatants, right.side) - sumTeamSpeed(combatants, left.side);
    if (teamDifference !== 0) return teamDifference;
    return (randomRanks.get(left.id) ?? 0) - (randomRanks.get(right.id) ?? 0);
  });
  return { ordered: eligible, rng };
}

export function previewNextTurns(state: BattleState, count = 7): TurnForecastEntry[] {
  if (state.phase === "ended" || count <= 0) return [];

  const combatants = state.combatants.map((combatant) => ({ ...combatant }));
  let queue = [...state.queue];
  let queueIndex = state.activeId === null ? queue.length : state.queueIndex;
  let round = state.round;
  let rng = state.rng;
  let roundBoundaryPending = false;
  const forecast: TurnForecastEntry[] = [];

  while (forecast.length < count) {
    if (queueIndex >= queue.length) {
      round += 1;
      for (const combatant of combatants) {
        if (alive(combatant)) combatant.pa += roundPaGain(combatant);
      }
      const nextQueue = orderEligible(combatants, rng);
      rng = nextQueue.rng;
      queue = nextQueue.ordered.map((combatant) => combatant.id);
      queueIndex = 0;
      roundBoundaryPending = true;

      if (queue.length === 0) {
        if (!combatants.some((combatant) => alive(combatant) && roundPaGain(combatant) > 0)) break;
        continue;
      }
    }

    const combatantId = queue[queueIndex];
    const actor = combatants.find((combatant) => combatant.id === combatantId);
    if (!actor || !alive(actor) || actor.pa < 10) {
      queueIndex += 1;
      continue;
    }

    forecast.push({
      combatantId: actor.id,
      round,
      roundBoundaryBefore: roundBoundaryPending && forecast.length > 0,
    });
    roundBoundaryPending = false;
    if (actor.pa >= 10) actor.pa -= 10;
    else actor.extraFlasks -= 1;
    if (actor.pa < 10 && !canUseExtraFlask(actor)) queueIndex += 1;
  }

  return forecast;
}

export function settleRound(state: BattleState): BattleState {
  if (state.phase === "ended") return state;
  for (const combatant of state.combatants) {
    if (alive(combatant) && hasEquipment(combatant, "gorro-la") && !isPip(combatant)
      && (combatant.passedTurnThisRound || !combatant.offensiveActionThisRound)) {
      const debuffIndex = combatant.effects.findIndex(isNegativeEffect);
      if (debuffIndex >= 0) {
        const [debuff] = combatant.effects.splice(debuffIndex, 1);
        addEvent(state, "effect-ended", { combatantId: combatant.id, effect: debuff?.kind });
      }
      heal(state, combatant, combatant.maxHp * 0.08, combatant);
      addEvent(state, "passive-triggered", {
        combatantId: combatant.id,
        passiveId: "equipment-gorro-la",
      });
    }
    if (alive(combatant)) {
      for (const effect of combatant.effects) {
        if (effect.roundsLeft !== undefined) effect.roundsLeft -= 1;
      }
      combatant.effects = combatant.effects.filter((effect) =>
        effect.roundsLeft === undefined || effect.roundsLeft > 0,
      );
    }
    combatant.passedTurnThisRound = false;
    combatant.offensiveActionThisRound = false;
  }
  for (const effect of state.fieldEffects) effect.roundsLeft -= 1;
  const expiredFieldEffects = state.fieldEffects.filter((effect) => effect.roundsLeft <= 0);
  state.fieldEffects = state.fieldEffects.filter((effect) => effect.roundsLeft > 0);
  for (const effect of expiredFieldEffects) {
    addEvent(state, "field-effect-ended", { effect: effect.kind, reason: "duration-expired" });
  }
  addEvent(state, "round-ended", { round: state.round });
  return state;
}

export function startRound(state: BattleState): BattleState {
  if (state.phase === "ended") return state;
  if (state.round > 0) {
    settleRound(state);
  }
  state.round += 1;
  for (const combatant of state.combatants) {
    if (!alive(combatant)) continue;
    if (state.round === 1 && hasEquipment(combatant, "caixa-papelao")) {
      const effect = applyEffect(
        combatant,
        { kind: "damage-immunity", turns: 1 },
        state.round,
        "equipment-caixa-papelao",
      );
      if (effect) addEvent(state, "passive-triggered", {
        combatantId: combatant.id,
        passiveId: "equipment-caixa-papelao",
      });
    }
    if (state.round === 1 && hasEquipment(combatant, "engrenagem-dourada")) {
      applyEffect(
        combatant,
        { kind: "stat", stat: "speed", amount: 1 },
        state.round,
        "equipment-engrenagem-dourada",
      );
      addEvent(state, "passive-triggered", {
        combatantId: combatant.id,
        passiveId: "equipment-engrenagem-dourada",
      });
    }
    if (state.round === 1 && hasEquipment(combatant, "olhos-serpente")) {
      reapplySnakeEyeMark(state, combatant);
      addEvent(state, "passive-triggered", {
        combatantId: combatant.id,
        passiveId: "equipment-olhos-serpente",
      });
    }
    combatant.pa += roundPaGain(combatant);
    if (combatant.nextRoundPaBonus > 0) {
      combatant.pa += combatant.nextRoundPaBonus;
      addEvent(state, "pa-gained", {
        targetId: combatant.id,
        amount: combatant.nextRoundPaBonus,
        sourceId: "equipment-ponteiro-relogio",
      });
      combatant.nextRoundPaBonus = 0;
    }
  }
  advanceHorsemenRotation(state);
  if (state.round > 1 && getProofSources(state).length > 0) {
    state.proof += 1;
    addEvent(state, "proof-increased", { amount: state.proof, round: state.round });
    for (const combatant of state.combatants.filter(alive)) {
      if (hasPassive(combatant, "siege-proof-defense")) {
        applyEffect(
          combatant,
          { kind: "stat", stat: "defense", amount: 5 },
          state.round,
          `siege-proof-defense-${state.proof}`,
        );
      }
      if (hasPassive(combatant, "provacao-media")) {
        const cyclePosition = (state.proof - 1) % 5 + 1;
        if (cyclePosition === 5) {
          combatant.effects = combatant.effects.filter((effect) =>
            !effect.sourceId?.startsWith("provacao-media-"),
          );
          heal(state, combatant, combatant.maxHp, combatant);
        } else {
          const sourceId = `provacao-media-${state.proof}`;
          for (const [statName, amount] of [["attack", 5], ["defense", 5]] as const) {
            const applied = applyEffect(
              combatant,
              { kind: "stat", stat: statName, amount },
              state.round,
              sourceId,
            );
            if (applied) addEvent(state, "effect-applied", { targetId: combatant.id, effect: "stat" });
          }
        }
        addEvent(state, "passive-triggered", {
          combatantId: combatant.id,
          passiveId: "provacao-media",
          cyclePosition,
        });
      }
      if (state.proof === 5 && hasPassive(combatant, "provacao-menor")) {
        combatant.proofDamageUnlocked = true;
        addEvent(state, "passive-triggered", { combatantId: combatant.id, passiveId: "provacao-menor" });
      }
      if (hasPassive(combatant, "protecao-profeta")) {
        const statName = state.proof % 2 === 0 ? "imagination" : "attack";
        const sourceId = `protecao-profeta-${combatant.id}`;
        for (const opponent of state.combatants.filter((candidate) =>
          candidate.side !== combatant.side && alive(candidate),
        )) {
          opponent.effects = opponent.effects.filter((effect) =>
            effect.sourceId !== sourceId,
          );
          const applied = applyEffect(
            opponent,
            { kind: "stat", stat: statName, amount: -13 },
            state.round,
            sourceId,
          );
          if (applied) addEvent(state, "effect-applied", { targetId: opponent.id, effect: "stat" });
        }
        addEvent(state, "passive-triggered", {
          combatantId: combatant.id,
          passiveId: "protecao-profeta",
          stat: statName,
        });
      }
    }
  }
  if (state.round % 3 === 0) {
    for (const beast of state.combatants.filter((combatant) =>
      alive(combatant) && hasPassive(combatant, "siege-bat-wave"),
    )) {
      const maxAlive = hasPassive(beast, "siege-bat-cap-4") ? 4 : 2;
      const aliveBats = state.combatants.filter((combatant) =>
        combatant.side === beast.side && alive(combatant) && combatant.spriteId === "morcego-vampiro",
      ).length;
      const count = Math.min(2, maxAlive - aliveBats);
      if (count <= 0) continue;
      const batHp = 580 + (hasPassive(beast, "siege-bat-hp-500") ? 500 : 0);
      addSummonedCombatants(state, beast, {
        id: `siege-bat-wave-${state.round}`,
        name: "Reforços da Besta",
        target: "none",
        summon: {
          count,
          maxAlive: 2,
          teamMaxAlive: maxAlive,
          templates: [{
            id: "morcego-vampiro",
            spriteFolder: "enemies",
            name: "Morcego Vampiro",
            side: beast.side,
            combatClass: "Ladino",
            maxHp: batHp,
            attack: 62,
            imagination: 18,
            defense: 20,
            speed: 6,
            abilities: [{
              id: "sugador-sangue",
              name: "Sugador de Sangue",
              target: "enemy",
              power: "physical",
              multiplier: 0.5,
              effects: [{ kind: "bleed", turns: 2 }],
            }],
          }],
        },
      });
    }
  }
  syncMantoProofBonus(state);
  removeKOs(state);
  if (state.winner !== null) return state;

  const { ordered, rng } = orderEligible(state.combatants, state.rng);
  state.rng = rng;
  state.queue = ordered.map((combatant) => combatant.id);
  state.queueIndex = 0;
  state.activeId = state.queue[0] ?? null;
  state.phase = "awaiting";
  resolveProphecy(state);
  addEvent(state, "round-started", { round: state.round, queue: [...state.queue] });
  return state;
}

function getCombatant(state: BattleState, id: string): CombatantState {
  const combatant = state.combatants.find((candidate) => candidate.id === id);
  if (!combatant) throw new IllegalActionError(`Unknown combatant: ${id}`);
  return combatant;
}

function isStunned(combatant: CombatantState): boolean {
  return combatant.effects.some((effect) => effect.kind === "stun");
}

function payPA(combatant: CombatantState, cost: number): void {
  combatant.pa -= cost;
  if (combatant.pa < 0) {
    // Negative PA is preserved; the rule intentionally allows costly abilities to overspend.
  }
}

function payActionCost(state: BattleState, actor: CombatantState, cost: number): void {
  if (canUseExtraFlask(actor) && actor.pa < cost) {
    actor.extraFlasks -= 1;
    addEvent(state, "resource-spent", {
      combatantId: actor.id,
      resource: "extra-flasks",
      amount: 1,
    });
    return;
  }
  payPA(actor, cost);
}

function transformCombatant(state: BattleState, combatant: CombatantState): boolean {
  const transformation = combatant.transformation;
  if (!transformation) return false;

  combatant.transformation = undefined;
  combatant.name = transformation.name;
  combatant.spriteId = transformation.spriteId;
  combatant.spriteFolder = transformation.spriteFolder ?? combatant.spriteFolder;
  combatant.combatClass = transformation.combatClass;
  combatant.maxHp += transformation.maxHpDelta;
  combatant.hp = combatant.maxHp;
  combatant.alive = true;
  for (const statName of ["attack", "imagination", "defense", "speed", "precision", "critRate"] as const) {
    const amount = transformation.statDeltas[statName];
    if (amount !== undefined) combatant.base[statName] += amount;
  }
  if (!transformation.preserveAbilities) {
    const equipmentAbilities = combatant.abilities.filter((ability) => ability.id.startsWith("equip-"));
    const abilityIds = new Set(transformation.abilities.map((ability) => ability.id));
    combatant.abilities = [
      ...transformation.abilities,
      ...equipmentAbilities.filter((ability) => !abilityIds.has(ability.id)),
    ];
  }
  combatant.passives = [
    ...combatant.passives.filter((passive) =>
      passive !== "identidade-secreta" && passive !== transformation.passiveId,
    ),
    ...transformation.passives.filter((passive) => !combatant.passives.includes(passive)),
  ];
  if (transformation.hiddenOnTransform !== false) {
    const hidden = applyEffect(
      combatant,
      { kind: "hidden", turns: 1 },
      state.round,
      transformation.passiveId ?? "identidade-secreta",
      ++state.effectSequence,
    );
    if (hidden) {
      addEvent(state, "effect-applied", { targetId: combatant.id, effect: "hidden" });
      triggerPipCrownHidden(state, combatant, hidden);
    }
  }
  addEvent(state, "passive-triggered", {
    combatantId: combatant.id,
    passiveId: transformation.passiveId ?? "identidade-secreta",
  });
  addEvent(state, "combatant-transformed", {
    combatantId: combatant.id,
    name: transformation.name,
    combatClass: transformation.combatClass,
  });
  refreshClassSynergies(state);
  return true;
}

function restorePipDisguise(state: BattleState, combatant: CombatantState): void {
  const disguise = combatant.pipDisguise;
  if (!disguise) return;
  combatant.name = disguise.name;
  combatant.spriteId = disguise.spriteId;
  combatant.spriteFolder = disguise.spriteFolder;
  combatant.combatClass = disguise.combatClass;
  combatant.abilities = disguise.abilities;
  combatant.pipDisguise = undefined;
  addEvent(state, "combatant-transformed", {
    combatantId: combatant.id,
    name: combatant.name,
    combatClass: combatant.combatClass,
  });
  refreshClassSynergies(state);
}

function applyDefenses(state: BattleState, combatant: CombatantState, amount: number): number {
  if (amount > 0 && combatant.effects.some((effect) => effect.kind === "damage-immunity")) {
    return 0;
  }
  const guard = combatant.effects.findIndex((effect) => effect.kind === "guard");
  if (amount > 0 && guard >= 0) {
    combatant.effects.splice(guard, 1);
    return 0;
  }
  const nextDamageReduction = combatant.effects.findIndex((effect) => effect.kind === "next-damage-reduction");
  if (amount > 0 && nextDamageReduction >= 0) {
    const [reduction] = combatant.effects.splice(nextDamageReduction, 1);
    amount *= Math.max(0, 1 - (reduction?.amount ?? 20) / 100);
    addEvent(state, "effect-ended", { combatantId: combatant.id, effect: "next-damage-reduction" });
  }
  const oldHp = combatant.hp;
  let rescuedHp: number | undefined;
  let applied = amount;
  let thresholdBarricadeAbility: AbilityDef | null = null;
  const beaverSurvivalThreshold = hasPassive(combatant, "estrutura-reforcada")
    ? 0.1
    : hasPassive(combatant, "casca-resistente") ? 0.5 : undefined;
  if (beaverSurvivalThreshold !== undefined && oldHp > 0) {
    const thresholdHp = Math.ceil(combatant.maxHp * beaverSurvivalThreshold);
    if (oldHp > thresholdHp && oldHp - applied <= thresholdHp) {
      applied = oldHp - thresholdHp;
      addEvent(state, "passive-triggered", {
        combatantId: combatant.id,
        passiveId: hasPassive(combatant, "estrutura-reforcada")
          ? "estrutura-reforcada"
          : "casca-resistente",
      });
    }
  }
  if ((hasPassive(combatant, "morte-submundo") || hasPassive(combatant, "siege-king-75-revive"))
    && !combatant.underworldReviveUsed
    && oldHp > 0
    && oldHp - applied <= 0) {
    combatant.underworldReviveUsed = true;
    combatant.hp = Math.max(1, combatant.maxHp * (hasPassive(combatant, "siege-king-75-revive") ? 0.75 : 0.5));
    combatant.alive = true;
    addEvent(state, "passive-triggered", { combatantId: combatant.id, passiveId: "morte-submundo" });
    addSummonedCombatants(state, combatant, {
      id: "morte-submundo",
      name: "Morte do Submundo",
      target: "none",
      summon: {
        count: 2,
        maxAlive: 2,
        templates: [{
          id: "rato-guarda-costas",
          spriteFolder: "enemies",
          name: "Rato Guarda-Costas",
          side: combatant.side,
          combatClass: "Guerreiro",
          maxHp: 650,
          attack: 64,
          imagination: 18,
          defense: 38,
          speed: 2,
          abilities: [{
            id: "golpe-escudo",
            name: "Golpe de Escudo",
            target: "enemy",
            power: "physical",
            multiplier: 0.5,
          }],
          passives: ["proteger-bando"],
        }],
      },
    });
    return oldHp;
  }
  if (hasPassive(combatant, "siege-beaver-threshold") && oldHp > 0) {
    const crossedThreshold = [0.75, 0.5, 0.25].find((threshold) =>
      oldHp / combatant.maxHp > threshold
      && (oldHp - applied) / combatant.maxHp <= threshold
      && !combatant.effects.some((effect) => effect.sourceId === `siege-threshold-${threshold}`),
    );
    if (crossedThreshold !== undefined) {
      applied = oldHp - combatant.maxHp * crossedThreshold;
      combatant.pa += 10;
      combatant.effects.push({
        id: `${combatant.id}-siege-threshold-${crossedThreshold}`,
        kind: "stat",
        stat: "attack",
        amount: 0,
        sourceId: `siege-threshold-${crossedThreshold}`,
      });
      addEvent(state, "pa-gained", { targetId: combatant.id, amount: 10, sourceId: "siege-beaver-threshold" });
      if (hasPassive(combatant, "siege-beaver-threshold-barricade")) {
        thresholdBarricadeAbility = {
          id: "siege-beaver-threshold-barricade",
          name: "Barricada de Troncos",
          target: "none",
          summon: {
            templates: [{
              id: "barricada-troncos",
              spriteFolder: "enemies",
              name: "Muralha de Troncos",
              side: combatant.side,
              maxHp: 100,
              attack: 0,
              imagination: 0,
              defense: 80,
              speed: 0,
              abilities: [],
            }],
            initialEffects: [{ kind: "threat" }],
          },
        };
      }
    }
  }
  const lethalHit = oldHp > 0 && oldHp - applied <= 0;
  if (lethalHit && transformCombatant(state, combatant)) {
    return oldHp;
  }
  if (hasPassive(combatant, "rigido") && !combatant.louiseLastStandUsed && lethalHit) {
    combatant.louiseLastStandUsed = true;
    rescuedHp = Math.ceil(combatant.maxHp * 0.2);
    applied = Math.max(0, oldHp - rescuedHp);
    addEvent(state, "passive-triggered", { combatantId: combatant.id, passiveId: "rigido" });
    if (rescuedHp > oldHp) {
      addEvent(state, "healed", {
        targetId: combatant.id,
        healerId: combatant.id,
        amount: rescuedHp - oldHp,
        critical: false,
        overflow: 0,
      });
    }
    const immunity = applyEffect(
      combatant,
      { kind: "damage-immunity", turns: 1 },
      state.round,
      "rigido",
    );
    if (immunity) addEvent(state, "effect-applied", { targetId: combatant.id, effect: "damage-immunity" });
  }
  if (combatant.surviveLethalOnce && !combatant.surviveLethalUsed && lethalHit) {
    combatant.surviveLethalUsed = true;
    applied = oldHp - 1;
    combatant.hp = 1;
    combatant.alive = true;
    if (!combatant.effects.some((effect) =>
      effect.kind === "hidden" || effect.kind === "hidden-immunity",
    )) {
      const hidden = applyEffect(
        combatant,
        { kind: "hidden", rounds: 1 },
        state.round,
        "survive-lethal",
      );
      if (hidden) {
        addEvent(state, "effect-applied", { targetId: combatant.id, effect: "hidden" });
        triggerPipCrownHidden(state, combatant, hidden);
      }
    }
    return applied;
  }
  combatant.hp = rescuedHp ?? Math.max(0, oldHp - applied);
  if (oldHp > combatant.hp && hasPassive(combatant, "progressao-conflito")) {
    changeFury(state, combatant, 1, "progressao-conflito");
  }
  if (combatant.hp <= 0) combatant.alive = false;
  if (thresholdBarricadeAbility) {
    addSummonedCombatants(state, combatant, thresholdBarricadeAbility);
  }
  if (oldHp > 0 && combatant.hp <= 0) {
    const enemyBeaver = combatant.side === "b"
      && combatant.spriteId.startsWith("castor-")
      && combatant.spriteId !== "castor-patriarca";
    const enemyBarricade = combatant.side === "b" && combatant.spriteId === "barricada-troncos";
    for (const leader of state.combatants.filter((candidate) =>
      candidate.side === combatant.side && alive(candidate),
    )) {
      if (enemyBeaver && hasPassive(leader, "siege-beaver-pa-on-ko")) {
        leader.pa += 6;
        addEvent(state, "pa-gained", { targetId: leader.id, amount: 6, sourceId: "siege-beaver-pa-on-ko" });
      }
      if (enemyBeaver && hasPassive(leader, "siege-beaver-dynamic-attack")) {
        leader.base.attack = Math.max(0, leader.base.attack - 10);
      }
      if (combatant.side === "b"
        && combatant.spriteId.startsWith("rato-")
        && hasPassive(leader, "siege-rat-dynamic-attack")) {
        leader.base.attack = Math.max(0, leader.base.attack - 10);
      }
      if (combatant.spriteId.startsWith("rato-")
        && hasPassive(leader, "siege-rat-hidden-on-ko")) {
        const hidden = applyEffect(leader, { kind: "hidden", turns: 1 }, state.round, "siege-rat-hidden-on-ko");
        if (hidden) {
          addEvent(state, "effect-applied", { targetId: leader.id, effect: "hidden" });
          triggerPipCrownHidden(state, leader, hidden);
          addEvent(state, "passive-triggered", {
            combatantId: leader.id,
            passiveId: "siege-rat-hidden-on-ko",
          });
        }
      }
      if (enemyBarricade && hasPassive(leader, "siege-barricade-rage")) {
        const sourceId = "siege-barricade-rage";
        const current = leader.effects
          .filter((effect) => effect.sourceId === sourceId)
          .reduce((sum, effect) => sum + (effect.amount ?? 0), 0);
        if (current < 50) {
          leader.effects.push({
            id: `${leader.id}-${sourceId}-${current}`,
            kind: "stat",
            stat: "attack",
            amount: Math.min(5, 50 - current),
            sourceId,
          });
        }
      }
    }
    if (combatant.side === "b") addSiegeProof(state, 2, "ally-defeated");
  }
  if (combatant.hp <= 0
    && hasPassive(combatant, "estouro-acidental")
    && !combatant.deathExplosionUsed) {
    combatant.deathExplosionUsed = true;
    addEvent(state, "passive-triggered", { combatantId: combatant.id, passiveId: "estouro-acidental" });
    for (const target of state.combatants.filter((candidate) =>
      candidate.side !== combatant.side && alive(candidate),
    )) {
      const explosionDamage = strikeDamage(
        stat(combatant, "imagination"),
        0.5,
        stat(target, "defense"),
        false,
      );
      applyDefenses(state, target, explosionDamage);
      addEvent(state, "damage", {
        attackerId: combatant.id,
        targetId: target.id,
        abilityId: "estouro-acidental",
        amount: explosionDamage,
        critical: false,
        power: "imaginary",
      });
    }
  }
  endFieldEffectsOnKnockout(state, oldHp > 0 && combatant.hp <= 0);
  return applied;
}

function reduceInstabilityDefense(
  state: BattleState,
  actor: CombatantState,
  ability: AbilityDef,
): void {
  const reaction = ability.instabilityReaction;
  if (!reaction) return;
  for (const combatant of state.combatants.filter((candidate) =>
    candidate.side !== actor.side
    && alive(candidate)
    && candidate.effects.some((effect) => effect.kind === "instability"),
  )) {
    const currentReduction = combatant.effects
      .filter((effect) =>
        effect.kind === "stat"
        && effect.stat === "defense"
        && effect.sourceId === ability.id
        && (effect.amount ?? 0) < 0,
      )
      .reduce((total, effect) => total + Math.abs(effect.amount ?? 0), 0);
    const reduction = Math.min(
      reaction.defenseReduction,
      Math.max(0, reaction.maxDefenseReduction - currentReduction),
    );
    if (reduction === 0) continue;
    const applied = applyEffect(
      combatant,
      { kind: "stat", stat: "defense", amount: -reduction, turns: 1 },
      state.round,
      ability.id,
      ++state.effectSequence,
    );
    if (applied) addEvent(state, "effect-applied", { targetId: combatant.id, effect: "stat" });
  }
}

function applyInstabilityReaction(
  state: BattleState,
  actor: CombatantState,
  ability: AbilityDef,
  primaryTarget: CombatantState,
): void {
  const reaction = ability.instabilityReaction;
  if (!reaction || !primaryTarget.effects.some((effect) => effect.kind === "instability")) return;

  const opponents = state.combatants.filter((combatant) =>
    combatant.side !== actor.side && alive(combatant),
  );
  const visibleOpponents = opponents.filter((combatant) =>
    !combatant.effects.some((effect) => effect.kind === "hidden"),
  );
  const additionalUnstable = opponents.filter((combatant) =>
    combatant.id !== primaryTarget.id
    && combatant.effects.some((effect) => effect.kind === "instability"),
  ).length;
  const damageInstances = [
    {
      multiplier: reaction.initialMultiplier,
      targets: visibleOpponents.filter((target) => target.id !== primaryTarget.id),
    },
    ...Array.from({ length: additionalUnstable }, () => ({
      multiplier: reaction.chainMultiplier,
      targets: visibleOpponents,
    })),
  ];

  for (const instance of damageInstances) {
    for (const target of instance.targets) {
      const defense = target.effects.some((effect) => effect.kind === "imagination-defense")
        ? fieldStat(state, target, "imagination") + fieldStat(state, target, "defense")
        : fieldStat(state, target, "defense");
      let damage = strikeDamage(
        fieldStat(state, actor, ability.powerStat ?? "imagination"),
        instance.multiplier,
        defense,
        false,
      );
      const barrier = target.effects.find((effect) => effect.kind === "imaginary-barrier");
      if (barrier) damage *= Math.max(0, 1 - (barrier.amount ?? 40) / 100);
      applyDefenses(state, target, damage);
      addEvent(state, "damage", {
        attackerId: actor.id,
        targetId: target.id,
        abilityId: ability.id,
        amount: damage,
        critical: false,
        power: "imaginary",
      });
      reduceInstabilityDefense(state, actor, ability);
    }
  }
}

export function isNegativeEffect(effect: Pick<EffectDef, "kind" | "amount">): boolean {
  return effect.kind === "bleed"
    || effect.kind === "death-omen"
    || effect.kind === "plague"
    || effect.kind === "stun"
    || effect.kind === "corrosion"
    || effect.kind === "instability"
    || effect.kind === "malediction"
    || effect.kind === "healing-reduction"
    || effect.kind === "serpent-mark"
    || effect.kind === "ability-seal"
    || effect.kind === "scene-swap-tragedy"
    || effect.kind === "scene-swap-comedy"
    || (effect.kind === "stat" && (effect.amount ?? 0) < 0);
}

function markAttackerAfterSerpentEvasion(
  state: BattleState,
  serpent: CombatantState,
  attacker: CombatantState,
): void {
  if (!hasPassive(serpent, "siege-serpent-evasion")) return;
  const applied = applyCombatEffect(
    state,
    attacker,
    { kind: "serpent-mark" },
    state.round,
    "siege-serpent-evasion",
    ++state.effectSequence,
    serpent.side,
    serpent,
  );
  if (applied) addEvent(state, "effect-applied", { targetId: attacker.id, effect: "serpent-mark" });
}

function clearThreatProtectedPipDebuffs(combatant: CombatantState): void {
  if (!isPip(combatant) || !hasEquipment(combatant, "capacete-moto")) return;
  combatant.effects = combatant.effects.filter((effect) =>
    effect.kind !== "bleed" && !(effect.kind === "stat" && (effect.amount ?? 0) < 0),
  );
}

function applyEffect(
  combatant: CombatantState,
  effect: EffectDef,
  round: number,
  sourceId?: string,
  sequence?: number,
  ignoreHiddenRoundLimit = false,
): ActiveEffect | null {
  if (effect.kind === "hidden"
    && combatant.effects.some((current) => current.kind === "hidden-immunity")) {
    return null;
  }
  if (effect.kind === "stat"
    && effect.stat === "speed"
    && (effect.amount ?? 0) < 0
    && hasPassive(combatant, "resistencia-rural")) {
    return null;
  }
  if (isPip(combatant)
    && hasEquipment(combatant, "capacete-moto")
    && combatant.effects.some((current) => current.kind === "threat")
    && (effect.kind === "bleed" || (effect.kind === "stat" && (effect.amount ?? 0) < 0))) {
    return null;
  }
  if (effect.kind === "stun"
    && (combatant.effects.some((current) => current.kind === "stun-immunity")
      || hasPassive(combatant, "sono-eterno")
      || hasPassive(combatant, "sono-eterno-chefe")
      || hasPassive(combatant, "siege-stun-immunity")
      || hasPassive(combatant, "siege-bleed-stun-immunity")
      || combatant.lastStunnedRound === round - 1)) {
    return null;
  }
  if (effect.kind === "bleed"
    && (hasPassive(combatant, "siege-bleed-immunity")
      || hasPassive(combatant, "siege-bleed-stun-immunity"))) {
    return null;
  }
  if (effect.kind === "stat"
    && (effect.amount ?? 0) < 0
    && hasPassive(combatant, "siege-stat-reduction-immunity")) {
    return null;
  }
  if (effect.kind === "ability-seal") {
    const index = combatant.effects.findIndex((current) =>
      current.kind === "ability-seal" && current.abilityId === effect.abilityId,
    );
    if (index >= 0) {
      const refreshed: ActiveEffect = {
        ...combatant.effects[index],
        turnsLeft: effect.turns,
        roundsLeft: effect.rounds,
        sourceId,
        sequence,
      };
      combatant.effects[index] = refreshed;
      clearThreatProtectedPipDebuffs(combatant);
      return refreshed;
    }
  }
  if (effect.kind === "healing-reduction" && sourceId) {
    const index = combatant.effects.findIndex((current) =>
      current.kind === "healing-reduction" && current.sourceId === sourceId,
    );
    if (index >= 0) {
      const current = combatant.effects[index]!;
      const amount = sourceId === "siege-rat-healing-reduction"
        ? Math.min(60, (current.amount ?? 0) + (effect.amount ?? 0))
        : effect.amount;
      const refreshed: ActiveEffect = {
        ...current,
        amount,
        turnsLeft: effect.turns,
        roundsLeft: effect.rounds,
        sourceId,
        sequence,
      };
      combatant.effects[index] = refreshed;
      return refreshed;
    }
  }
  if (effect.kind === "stat"
    && effect.stat === "defense"
    && sourceId === "siege-beaver-defense-break") {
    const index = combatant.effects.findIndex((current) =>
      current.kind === "stat"
      && current.stat === "defense"
      && current.sourceId === sourceId,
    );
    if (index >= 0) {
      const current = combatant.effects[index]!;
      const refreshed: ActiveEffect = {
        ...current,
        amount: (current.amount ?? 0) + (effect.amount ?? 0),
        turnsLeft: effect.turns,
        roundsLeft: effect.rounds,
        sourceId,
        sequence,
      };
      combatant.effects[index] = refreshed;
      return refreshed;
    }
  }
  if (effect.kind === "stat"
    && effect.stat === "defense"
    && sourceId === "equipment-chapeu-aniversario") {
    const index = combatant.effects.findIndex((current) =>
      current.kind === "stat"
      && current.stat === "defense"
      && current.sourceId === sourceId,
    );
    if (index >= 0) {
      const current = combatant.effects[index]!;
      const refreshed: ActiveEffect = {
        ...current,
        amount: Math.max(-30, (current.amount ?? 0) + (effect.amount ?? 0)),
        turnsLeft: effect.turns,
        roundsLeft: effect.rounds,
        sourceId,
        sequence,
      };
      combatant.effects[index] = refreshed;
      return refreshed;
    }
  }
  if (effect.kind === "malediction") {
    const index = combatant.effects.findIndex((current) =>
      current.kind === "malediction" && current.sourceId === sourceId,
    );
    if (index >= 0) {
      const refreshed: ActiveEffect = {
        ...combatant.effects[index],
        amount: effect.amount,
        turnsLeft: effect.turns,
        roundsLeft: effect.rounds,
        sourceId,
        sequence,
      };
      combatant.effects[index] = refreshed;
      return refreshed;
    }
  }
  const nonStackingStat = effect.kind === "stat"
    && sourceId !== undefined
    && (effect.stat === "speed"
      || effect.stat === "critRate"
      || sourceId === "maldicao"
      || sourceId === "construcao-porco"
      || sourceId === "equipment-mascara-gas");
  if (nonStackingStat) {
    const index = combatant.effects.findIndex((current) =>
      current.kind === "stat"
      && current.sourceId === sourceId
      && current.stat === effect.stat
      && current.percentage === effect.percentage,
    );
    if (index >= 0) {
      const refreshed: ActiveEffect = {
        ...combatant.effects[index],
        amount: effect.amount,
        turnsLeft: effect.turns,
        roundsLeft: effect.rounds,
        sourceId,
        sequence,
      };
      combatant.effects[index] = refreshed;
      return refreshed;
    }
  }
  if (effect.kind === "plague") {
    const existing = combatant.effects.find((current) => current.kind === "plague");
    if (existing) return existing;
  }
  if (effect.kind === "death-omen") {
    const index = combatant.effects.findIndex((current) =>
      current.kind === "death-omen" && current.sourceId === sourceId,
    );
    if (index >= 0) {
      const refreshed: ActiveEffect = {
        ...combatant.effects[index],
        roundsLeft: effect.rounds,
        sourceId,
        sequence,
      };
      combatant.effects[index] = refreshed;
      return refreshed;
    }
  }
  if (effect.kind === "hidden") {
    if (!ignoreHiddenRoundLimit
      && (combatant.lastHiddenGainRound === round || combatant.lastHiddenExitRound === round)) return null;
    combatant.lastHiddenGainRound = round;
  }
  if (effect.kind === "threat") {
    const index = combatant.effects.findIndex((current) => current.kind === "threat");
    if (index >= 0) {
      const refreshed: ActiveEffect = {
        ...combatant.effects[index],
        turnsLeft: effect.turns,
        roundsLeft: effect.rounds,
        sourceId,
        sequence,
      };
      combatant.effects[index] = refreshed;
      return refreshed;
    }
  }
  if (effect.kind === "scene-swap-tragedy" || effect.kind === "scene-swap-comedy") {
    const index = combatant.effects.findIndex((current) => current.kind === effect.kind);
    if (index >= 0) {
      const refreshed: ActiveEffect = {
        ...combatant.effects[index],
        turnsLeft: undefined,
        roundsLeft: undefined,
        sourceId,
        sequence,
      };
      combatant.effects[index] = refreshed;
      return refreshed;
    }
  }
  if (effect.kind === "bleed") {
    const index = combatant.effects.findIndex((current) => current.kind === "bleed");
    if (index >= 0) {
      const refreshed: ActiveEffect = {
        ...combatant.effects[index],
        turnsLeft: effect.turns,
        roundsLeft: effect.rounds,
        amount: Math.max(combatant.effects[index].amount ?? 0, effect.amount ?? 0),
        sourceId,
        sequence,
      };
      combatant.effects[index] = refreshed;
      return refreshed;
    }
  }
  if (effect.kind === "camouflage"
    || effect.kind === "imagination-defense"
    || effect.kind === "imaginary-barrier"
    || effect.kind === "next-damage-reduction"
    || effect.kind === "hidden-immunity"
    || effect.kind === "critical-immunity"
    || effect.kind === "guardian-counter"
    || effect.kind === "egg-strategy") {
    const index = combatant.effects.findIndex((current) => current.kind === effect.kind);
    if (index >= 0) {
      const refreshed: ActiveEffect = {
        ...combatant.effects[index],
        turnsLeft: effect.turns,
        roundsLeft: effect.rounds,
        amount: effect.amount,
        percentage: effect.percentage,
        sourceId,
        sequence,
      };
      combatant.effects[index] = refreshed;
      return refreshed;
    }
  }
  const active: ActiveEffect = {
    id: `${combatant.id}-${effect.kind}-${combatant.effects.length}`,
    kind: effect.kind,
    turnsLeft: effect.turns,
    roundsLeft: effect.rounds,
    stat: effect.stat,
    amount: effect.amount,
    percentage: effect.percentage,
    abilityId: effect.abilityId,
    gainedRound: effect.kind === "hidden" ? round : undefined,
    sourceId,
    sequence,
  };
  if (effect.kind === "corrosion") {
    active.stat = "defense";
    active.amount = -10;
    active.turnsLeft = effect.turns ?? 2;
  }
  if (effect.kind === "hidden") {
    combatant.effects = combatant.effects.filter((current) => current.kind !== "hidden");
  }
  if (effect.kind === "stun") combatant.lastStunnedRound = round;
  combatant.effects.push(active);
  if (effect.kind === "threat") clearThreatProtectedPipDebuffs(combatant);
  if (effect.kind === "hidden" && hasEquipment(combatant, "mascara-gas") && !isPip(combatant)) {
    applyEffect(
      combatant,
      { kind: "stat", stat: "attack", amount: 20, turns: 1 },
      round,
      "equipment-mascara-gas",
    );
  }
  return active;
}

function triggerPipCrownHidden(
  state: BattleState,
  combatant: CombatantState,
  hidden: ActiveEffect,
): void {
  if (!isPip(combatant) && hasEquipment(combatant, "mascara-caveira")) {
    const hadAttackBonus = combatant.effects.some((effect) =>
      effect.kind === "stat"
      && effect.stat === "attack"
      && effect.sourceId === "equipment-mascara-caveira",
    );
    combatant.effects = combatant.effects.filter((effect) =>
      !(effect.kind === "stat"
        && effect.stat === "attack"
        && effect.sourceId === "equipment-mascara-caveira"),
    );
    if (hadAttackBonus) {
      addEvent(state, "effect-ended", {
        combatantId: combatant.id,
        effect: "stat",
      });
    }
  }
  if (combatant.combatClass === "Ladino") {
    for (const wearer of state.combatants.filter((candidate) =>
      alive(candidate)
      && candidate.side === combatant.side
      && candidate.id !== combatant.id
      && !candidate.effects.some((effect) => effect.kind === "hidden")
      && !isPip(candidate)
      && hasEquipment(candidate, "mascara-caveira"),
    )) {
      const currentAttackBonus = wearer.effects.find((effect) =>
        effect.kind === "stat"
        && effect.stat === "attack"
        && effect.sourceId === "equipment-mascara-caveira",
      )?.amount ?? 0;
      wearer.effects = wearer.effects.filter((effect) =>
        !(effect.kind === "stat"
          && effect.stat === "attack"
          && effect.sourceId === "equipment-mascara-caveira"),
      );
      const attackBonus = applyEffect(
        wearer,
        { kind: "stat", stat: "attack", amount: Math.min(30, currentAttackBonus + 10), turns: 1 },
        state.round,
        "equipment-mascara-caveira",
        ++state.effectSequence,
      );
      if (attackBonus) addEvent(state, "effect-applied", { targetId: wearer.id, effect: "stat" });
      addEvent(state, "passive-triggered", {
        combatantId: wearer.id,
        passiveId: "equipment-mascara-caveira",
        targetId: combatant.id,
      });
    }
  }
  if (!isPip(combatant) || !hasEquipment(combatant, "coroa-fast-food")) return;

  combatant.pa += 10;
  addEvent(state, "pa-gained", {
    targetId: combatant.id,
    amount: 10,
    sourceId: "equipment-coroa-fast-food",
  });
  const criticalBonus = applyEffect(
    combatant,
    {
      kind: "stat",
      stat: "critRate",
      amount: 100,
      turns: hidden.turnsLeft,
      rounds: hidden.roundsLeft,
    },
    state.round,
    "equipment-coroa-fast-food",
    ++state.effectSequence,
  );
  if (criticalBonus) addEvent(state, "effect-applied", { targetId: combatant.id, effect: "stat" });
  addEvent(state, "passive-triggered", {
    combatantId: combatant.id,
    passiveId: "equipment-coroa-fast-food",
  });
}

function advancePlague(state: BattleState, carrier: CombatantState): void {
  if (!alive(carrier)) return;
  for (const plague of [...carrier.effects].filter((effect) => effect.kind === "plague")) {
    const level = Math.min(3, Math.max(1, plague.amount ?? 1));
    if (level >= 3) continue;

    plague.amount = level + 1;
    addEvent(state, "effect-applied", {
      targetId: carrier.id,
      effect: "plague",
      level: plague.amount,
    });
    const allies = state.combatants.filter((combatant) =>
      combatant.side === carrier.side
      && combatant.id !== carrier.id
      && alive(combatant)
      && !combatant.effects.some((effect) => effect.kind === "plague"),
    );
    if (allies.length === 0) continue;

    const infection = roll(state.rng, 0.3);
    state.rng = infection.state;
    if (!infection.hit) continue;
    const random = nextRandom(state.rng);
    state.rng = random.state;
    const target = allies[Math.floor(random.value * allies.length)];
    if (!target) continue;
    const applied = applyEffect(
      target,
      { kind: "plague", amount: 1 },
      state.round,
      `plantar-praga-${carrier.id}`,
      ++state.effectSequence,
    );
    if (applied) {
      addEvent(state, "effect-applied", {
        targetId: target.id,
        effect: "plague",
        level: 1,
      });
    }
  }
}

function reapplySnakeEyeMark(state: BattleState, combatant: CombatantState): void {
  const mark = combatant.effects.find((effect) =>
    effect.kind === "serpent-mark" && isSerpentVisorEffect(effect),
  );
  if (!mark) {
    if (combatant.effects.some((effect) => effect.kind === "serpent-mark")) {
      clearReplaceableSerpentMark(combatant);
    }
    const markedTargets = replaceableSerpentMarks(state);
    if (markedTargets.length >= 2) {
      const oldest = markedTargets.sort((left, right) =>
        (left.effect.sequence ?? 0) - (right.effect.sequence ?? 0),
      )[0];
      if (oldest) clearReplaceableSerpentMark(oldest.combatant);
    }
    applyEffect(combatant, { kind: "serpent-mark" }, state.round, serpentVisorSourceId);
  } else {
    mark.turnsLeft = undefined;
    mark.roundsLeft = undefined;
  }
  for (const statName of ["attack", "imagination"] as const) {
    const bonus = combatant.effects.find((effect) =>
      effect.kind === "stat"
      && effect.stat === statName
      && isSerpentVisorEffect(effect),
    );
    if (bonus) {
      bonus.amount = 20;
      bonus.turnsLeft = undefined;
      bonus.roundsLeft = undefined;
    } else {
      applyEffect(
        combatant,
        { kind: "stat", stat: statName, amount: 20 },
        state.round,
        serpentVisorSourceId,
      );
    }
  }
}

function applyCombatEffect(
  state: BattleState,
  combatant: CombatantState,
  effect: EffectDef,
  round: number,
  sourceId?: string,
  sequence?: number,
  sourceSide?: SideId,
  sourceCombatant?: CombatantState,
): ActiveEffect | null {
  if (sourceCombatant
    && isSerpentFruit(sourceId ?? "")
    && hasPassive(sourceCombatant, "siege-no-fruit-status")
    && effect.kind !== "serpent-mark") {
    return null;
  }
  const adjustedEffect = sourceCombatant
    && sourceCombatant.side !== combatant.side
    && hasEquipment(sourceCombatant, "giz-cera")
    && isNegativeEffect(effect)
    ? {
      ...effect,
      turns: effect.turns === undefined ? undefined : effect.turns + 1,
      rounds: effect.rounds === undefined ? undefined : effect.rounds + 1,
    }
    : effect;
  if (adjustedEffect.kind === "stun" && hasPassive(combatant, "teimosia")) {
    const resistance = roll(state.rng, 0.5);
    state.rng = resistance.state;
    if (resistance.hit) {
      addEvent(state, "passive-triggered", {
        combatantId: combatant.id,
        passiveId: "teimosia",
      });
      return null;
    }
  }
  if (adjustedEffect.kind === "stat"
    && adjustedEffect.stat === "speed"
    && (adjustedEffect.amount ?? 0) < 0
    && hasPassive(combatant, "resistencia-rural")) {
    addEvent(state, "passive-triggered", {
      combatantId: combatant.id,
      passiveId: "resistencia-rural",
    });
    return null;
  }
  const applyAndTrigger = (effectToApply: EffectDef): ActiveEffect | null => {
    const applied = applyEffect(combatant, effectToApply, round, sourceId, sequence);
    if (applied?.kind === "hidden") triggerPipCrownHidden(state, combatant, applied);
    if (applied
      && sourceCombatant
      && sourceCombatant.side !== combatant.side
      && !isPip(sourceCombatant)
      && hasEquipment(sourceCombatant, "armacao-abajur")
      && isNegativeEffect(effectToApply)
      && sourceCombatant.lastGlassCrownPaGainAction !== state.actions.length) {
      sourceCombatant.lastGlassCrownPaGainAction = state.actions.length;
      sourceCombatant.pa += 4;
      addEvent(state, "pa-gained", {
        targetId: sourceCombatant.id,
        amount: 4,
        sourceId: "equipment-armacao-abajur",
      });
      addEvent(state, "passive-triggered", {
        combatantId: sourceCombatant.id,
        passiveId: "equipment-armacao-abajur",
        targetId: combatant.id,
      });
    }
    if (applied?.kind === "bleed" && sourceCombatant && hasEquipment(sourceCombatant, "mascara-carnaval")) {
      heal(state, sourceCombatant, sourceCombatant.maxHp * 0.05, sourceCombatant);
      addEvent(state, "passive-triggered", {
        combatantId: sourceCombatant.id,
        passiveId: "equipment-mascara-carnaval",
      });
    }
    if (applied?.kind === "hidden" && hasEquipment(combatant, "mascara-gas") && !isPip(combatant)) {
      addEvent(state, "effect-applied", { targetId: combatant.id, effect: "stat" });
      addEvent(state, "passive-triggered", {
        combatantId: combatant.id,
        passiveId: "equipment-mascara-gas",
      });
    }
    return applied;
  };
  if (adjustedEffect.kind === "ferron-mark") {
    if (combatant.effects.some((current) => current.kind === "ferron-mark")) return null;
    for (const marked of state.combatants) {
      if (marked.id === combatant.id) continue;
      const previousCount = marked.effects.length;
      marked.effects = marked.effects.filter((current) => current.kind !== "ferron-mark");
      if (marked.effects.length !== previousCount) {
        addEvent(state, "effect-ended", { combatantId: marked.id, effect: "ferron-mark" });
      }
    }
  }
  if (adjustedEffect.kind !== "bleed" || sourceSide === undefined) {
    return applyAndTrigger(adjustedEffect);
  }

  const existingBleed = combatant.effects.find((current) => current.kind === "bleed");
  if (!existingBleed) return applyAndTrigger(adjustedEffect);

  const sourceTeam = state.combatants.filter((ally) => ally.side === sourceSide && alive(ally));
  const adventureCount = sourceTeam.filter((ally) => ally.combatClass === "Aventureiro").length;
  const hasCooperation = sourceTeam.some((ally) => hasPassive(ally, "cooperacao-aditiva"));
  const upgradedAmount = hasCooperation
    ? adventureCount >= 3 ? 15 : adventureCount >= 2 ? 10 : existingBleed.amount ?? 0
    : existingBleed.amount ?? 0;
  const applied = applyAndTrigger({ ...adjustedEffect, amount: upgradedAmount });
  if (applied && hasCooperation && adventureCount >= 2) {
    for (const owner of sourceTeam.filter((ally) => hasPassive(ally, "cooperacao-aditiva"))) {
      addEvent(state, "passive-triggered", {
        combatantId: owner.id,
        passiveId: "cooperacao-aditiva",
      });
    }
  }
  return applied;
}

function applyAbilityEffect(
  state: BattleState,
  actor: CombatantState,
  target: CombatantState,
  effect: EffectDef,
  sourceId: string,
  sequence?: number,
  assignSequenceWhenApplied = false,
): ActiveEffect | null {
  const effectSourceId = sourceId === "mudanca-ritmo"
    && effect.kind === "stat"
    && effect.stat === "defense"
    && hasEquipment(actor, "chapeu-aniversario")
    ? "equipment-chapeu-aniversario"
    : sourceId;
  let shouldApply = true;
  if (effect.chance !== undefined) {
    const effectRoll = roll(state.rng, effect.chance);
    state.rng = effectRoll.state;
    shouldApply = effectRoll.hit;
  }
  if (sequence === undefined && assignSequenceWhenApplied && (shouldApply || effect.fallbackOnFailure)) {
    sequence = ++state.effectSequence;
  }
  const applied = shouldApply
    ? applyCombatEffect(
      state,
      target,
      effect,
      state.round,
      effect.kind === "death-omen" ? effect.sourceId ?? effectSourceId : effectSourceId,
      sequence,
      actor.side,
      actor,
    )
    : null;
  if (applied || !effect.fallbackOnFailure) return applied;
  return applyCombatEffect(
    state,
    target,
    effect.fallbackOnFailure,
    state.round,
    effect.fallbackOnFailure.kind === "death-omen"
      ? effect.fallbackOnFailure.sourceId ?? effectSourceId
      : effectSourceId,
    sequence,
    actor.side,
    actor,
  );
}

function applyConditionalAreaHit(
  state: BattleState,
  actor: CombatantState,
  ability: AbilityDef,
  areaHit: NonNullable<AbilityDef["conditionalAreaHit"]>,
): void {
  for (const target of targetCandidates(state, actor, "enemies")) {
    const camouflagePenalty = target.effects
      .filter((effect) => effect.kind === "camouflage")
      .reduce((sum, effect) => sum + (effect.amount ?? 0), 0);
    const dancePenalty = hasPassive(target, "dancinha") ? 20 : 0;
    const precision = Math.max(
      0,
      precisionForHit(actor, ability.precisionDelta === undefined ? {} : { delta: ability.precisionDelta })
        - camouflagePenalty - dancePenalty,
    );
    const accuracy = roll(state.rng, precision / 100);
    state.rng = accuracy.state;
    if (!accuracy.hit) {
      addEvent(state, "attack-missed", {
        attackerId: actor.id,
        targetId: target.id,
        abilityId: ability.id,
      });
      continue;
    }

    const evasionChance = Math.max(
      hasPassive(target, "instinto-felino") ? 0.2 : 0,
      hasPassive(target, "siege-serpent-evasion") ? 0.1 : 0,
      ...target.effects
        .filter((effect) => effect.kind === "evasion")
        .map((effect) => (effect.amount ?? 0) / 100),
      hasEquipment(target, "lenco-pescoco") ? 0.4 : 0,
    );
    if (evasionChance > 0) {
      const evasion = roll(state.rng, evasionChance);
      state.rng = evasion.state;
      if (evasion.hit) {
        addEvent(state, "attack-missed", {
          attackerId: actor.id,
          targetId: target.id,
          abilityId: ability.id,
        });
        markAttackerAfterSerpentEvasion(state, target, actor);
        continue;
      }
    }

    const alchemyBonus = hasPassive(actor, "alquimia-avancada")
      ? (target.effects.some((effect) => effect.kind === "corrosion") ? 20 : 0)
      + (target.effects.some((effect) => effect.kind === "instability") ? 20 : 0)
      : 0;
    const criticalRoll = roll(
      state.rng,
      Math.min(100, Math.max(0, critForHit(actor, (ability.critBonus ?? 0) + alchemyBonus))) / 100,
    );
    state.rng = criticalRoll.state;
    const critical = !target.effects.some((effect) => effect.kind === "critical-immunity") && criticalRoll.hit;
    const power = fieldStat(state, actor, areaHit.power === "physical" ? "attack" : "imagination");
    const defense = target.effects.some((effect) => effect.kind === "imagination-defense")
      ? fieldStat(state, target, "imagination") + fieldStat(state, target, "defense")
      : fieldStat(state, target, "defense");
    let damage = strikeDamage(power, areaHit.multiplier, defense, critical, ability.defenseReduction);
    if (critical) damage += ability.critDamageBonus ?? 0;
    if (areaHit.power === "imaginary") {
      const barrier = target.effects.find((effect) => effect.kind === "imaginary-barrier");
      if (barrier) damage *= Math.max(0, 1 - (barrier.amount ?? 40) / 100);
      if (serpentNullifiesImaginaryDamage(actor, target, areaHit.power)) damage = 0;
    }
    if (areaHit.power === "physical" && hasPassive(target, "barreira-la")) damage *= 0.8;
    if (areaHit.power === "physical" && hasPassive(target, "pele-grossa-crocodilo")) damage *= 0.8;
    const hpBefore = target.hp;
    applyDefenses(state, target, damage);
    addEvent(state, "damage", {
      attackerId: actor.id,
      targetId: target.id,
      abilityId: ability.id,
      amount: hpBefore - target.hp,
      critical,
      power: areaHit.power,
    });
  }
}

function targetCandidates(state: BattleState, actor: CombatantState, target: AbilityDef["target"]): CombatantState[] {
  if (target === "enemy" || target === "enemies") {
    return state.combatants.filter((candidate) =>
      candidate.side !== actor.side &&
      alive(candidate) &&
      !candidate.effects.some((effect) => effect.kind === "hidden"),
    );
  }
  if (target === "ally" || target === "allies") {
    return state.combatants.filter((candidate) => candidate.side === actor.side && alive(candidate));
  }
  if (target === "any") {
    return state.combatants.filter((candidate) =>
      alive(candidate) && !candidate.effects.some((effect) => effect.kind === "hidden"),
    );
  }
  if (target === "self") return [actor];
  return [];
}

function canBeForcedThreatTarget(
  state: BattleState,
  actor: CombatantState,
  ability: AbilityDef,
  target: CombatantState,
): boolean {
  if (target.side === actor.side || !alive(target)) return false;
  if (!ability.canTargetHidden && target.effects.some((effect) => effect.kind === "hidden")) return false;
  if (ability.targetMustHaveClass && target.combatClass !== ability.targetMustHaveClass) return false;
  if (ability.targetMustHaveEffect
    && !target.effects.some((effect) => effect.kind === ability.targetMustHaveEffect)) return false;
  if (ability.targetSpeedGreaterThanActor && stat(target, "speed") <= stat(actor, "speed")) return false;
  return true;
}

function clearSerpentMark(combatant: CombatantState): void {
  combatant.effects = combatant.effects.filter((effect) =>
    effect.kind !== "serpent-mark"
    && !serpentFruitAbilityIds.has(effect.sourceId ?? "")
    && !serpentKissAbilityIds.has(effect.sourceId ?? "")
    && effect.sourceId !== "portador-marca-cao"
    && effect.sourceId !== "portador-marca-coelho"
    && effect.sourceId !== serpentStartingMarkSourceId
    && !(hasEquipment(combatant, "olhos-serpente") && effect.sourceId === "equipment-olhos-serpente"),
  );
}

function recordLoveProof(state: BattleState, healer: CombatantState): void {
  if (!state.loveProof || state.phase === "ended") return;
  const previous = state.loveProof[healer.side];
  if (previous >= 50) return;
  const next = Math.min(50, state.loveProof[healer.side] + 1);
  state.loveProof[healer.side] = next;
  addEvent(state, "love-proof-increased", {
    side: healer.side,
    amount: next,
    threshold: 50,
  });
  if (previous < 50 && next >= 50) resolveLoveProofLimit(state, healer.side);
}

function resolveLoveProofLimit(state: BattleState, scoringSide: SideId): void {
  const opposingSide: SideId = scoringSide === "a" ? "b" : "a";
  const guardians = state.combatants.filter((combatant) =>
    combatant.side === scoringSide
    && alive(combatant)
    && hasPassive(combatant, "amor-puro"),
  );
  if (guardians.length > 0) {
    const targets = state.combatants.filter((combatant) =>
      combatant.side === opposingSide && alive(combatant),
    );
    if (targets.length === 0 || !state.loveProof) return;

    const random = nextRandom(state.rng);
    state.rng = random.state;
    const target = targets[Math.floor(random.value * targets.length)];
    if (!target) return;

    target.hp = 0;
    target.alive = false;
    target.pa = 0;
    state.loveProof[scoringSide] = 0;
    addEvent(state, "combatant-defeated", {
      combatantId: target.id,
      sourceId: "love-proof-limit",
    });
    addEvent(state, "love-proof-reset", {
      side: scoringSide,
      amount: 0,
      reason: "guardian-limit",
    });
    removeKOs(state, new Set([target.id]));
    return;
  }

  const opposingGuardians = state.combatants.filter((combatant) =>
    combatant.side === opposingSide
    && alive(combatant)
    && hasPassive(combatant, "amor-puro"),
  );
  if (opposingGuardians.length === 0) return;

  for (const guardian of opposingGuardians) {
    guardian.hp = 0;
    guardian.alive = false;
    guardian.pa = 0;
    addEvent(state, "combatant-defeated", {
      combatantId: guardian.id,
      sourceId: "love-proof-limit",
    });
  }
  removeKOs(state, new Set(opposingGuardians.map((guardian) => guardian.id)));
}

function heal(
  state: BattleState,
  combatant: CombatantState,
  amount: number,
  healer: CombatantState,
  allowFamineTransfer = true,
): void {
  const oldHp = combatant.hp;
  let healing = amount;
  let critical = false;
  if (hasEquipment(healer, "boina-vovo") && !isPip(healer)) healing *= 1.15;
  if (hasPassive(combatant, "siege-prophet-healing-bonus")) healing *= 1.2;
  if (hasPassive(healer, "voz-divina")) {
    const criticalRoll = roll(
      state.rng,
      Math.min(100, Math.max(0, stat(healer, "critRate") + lakeWeaponCriticalBonus(state, healer))) / 100,
    );
    state.rng = criticalRoll.state;
    critical = criticalRoll.hit;
    if (critical) healing *= 2;
  }
  const healingReduction = combatant.effects
    .filter((effect) => effect.kind === "healing-reduction")
    .reduce((sum, effect) => sum + (effect.amount ?? 0), 0);
  const beastBleedReduction = combatant.effects.some((effect) => effect.kind === "bleed")
    && state.combatants.some((candidate) =>
      candidate.side !== combatant.side
      && alive(candidate)
      && hasPassive(candidate, "siege-beast-bleed-heal-reduction"),
    )
    ? 30
    : 0;
  healing *= 1 - Math.min(100, healingReduction + beastBleedReduction) / 100;
  const famine = allowFamineTransfer && healing > 0
    ? state.combatants.find((candidate) =>
      alive(candidate)
      && candidate.side !== healer.side
      && hasPassive(candidate, "tomar-consumir"),
    )
    : undefined;
  const transferredHealing = famine ? healing * 0.5 : 0;
  if (famine) healing -= transferredHealing;
  const hpBeforeCap = oldHp + healing;
  const overflow = Math.max(0, hpBeforeCap - combatant.maxHp);
  combatant.hp = Math.min(combatant.maxHp, hpBeforeCap);
  combatant.alive = true;
  if (oldHp <= 0 && combatant.hp > 0) combatant.defeatHandled = false;
  const actual = combatant.hp - oldHp;
  const isMarked = combatant.effects.some((effect) => effect.kind === "serpent-mark");
  const markRetentionChance = state.combatants.reduce((chance, candidate) => {
    if (!alive(candidate)) return chance;
    if (hasPassive(candidate, "siege-serpent-mark-retention")) return Math.max(chance, 0.7);
    if (hasPassive(candidate, "siege-serpent-mark-retention-30")) return Math.max(chance, 0.3);
    return chance;
  }, 0);
  let retainedMark = false;
  if (isMarked && markRetentionChance > 0) {
    const retention = roll(state.rng, markRetentionChance);
    state.rng = retention.state;
    retainedMark = retention.hit;
  }
  const removedPassiveMarks = retainedMark
    ? []
    : combatant.effects.filter((effect) =>
      effect.sourceId === "portador-marca-cao" || effect.sourceId === "portador-marca-coelho",
    );
  if (!retainedMark) clearSerpentMark(combatant);
  for (const mark of removedPassiveMarks) {
    addEvent(state, "passive-triggered", {
      combatantId: combatant.id,
      passiveId: mark.sourceId,
    });
  }
  addEvent(state, "healed", {
    targetId: combatant.id,
    healerId: healer.id,
    amount: actual,
    critical,
    overflow,
  });
  if (actual > 0
    && healer.id !== combatant.id
    && !isPip(healer)
    && hasEquipment(healer, "chapeu-aniversario")) {
    healer.effects = healer.effects.filter((effect) =>
      effect.sourceId !== "equipment-chapeu-aniversario",
    );
    const speedBonus = applyEffect(
      healer,
      { kind: "stat", stat: "speed", amount: 2, turns: 1 },
      state.round,
      "equipment-chapeu-aniversario",
      ++state.effectSequence,
    );
    if (speedBonus) addEvent(state, "effect-applied", { targetId: healer.id, effect: "stat" });
    addEvent(state, "passive-triggered", {
      combatantId: healer.id,
      passiveId: "equipment-chapeu-aniversario",
    });
  }
  if (hasPassive(combatant, "tomar-consumir")) {
    combatant.effects = combatant.effects.filter((effect) => effect.kind !== "critical-immunity");
    const immunity = applyEffect(
      combatant,
      { kind: "critical-immunity", turns: 1 },
      state.round,
      "tomar-consumir",
    );
    if (immunity) addEvent(state, "effect-applied", { targetId: combatant.id, effect: "critical-immunity" });
    addEvent(state, "passive-triggered", {
      combatantId: combatant.id,
      passiveId: "tomar-consumir",
    });
  }
  if (transferredHealing > 0 && famine) {
    heal(state, famine, transferredHealing, healer, false);
  }
  if (amount > 0) recordLoveProof(state, healer);
  if (amount > 0 && combatant.effects.some((effect) => effect.kind === "plague")) {
    const plagueCure = roll(state.rng, 0.5);
    state.rng = plagueCure.state;
    if (plagueCure.hit) {
      combatant.effects = combatant.effects.filter((effect) => effect.kind !== "plague");
      addEvent(state, "effect-ended", { combatantId: combatant.id, effect: "plague" });
    }
  }
  if (overflow > 0 && hasPassive(healer, "fe-transbordante")) {
    const attackBonus = applyEffect(
      combatant,
      { kind: "stat", stat: "attack", amount: overflow * 0.1, rounds: 1 },
      state.round,
      "fe-transbordante",
    );
    if (attackBonus) {
      addEvent(state, "effect-applied", { targetId: combatant.id, effect: "stat" });
      addEvent(state, "passive-triggered", { combatantId: healer.id, passiveId: "fe-transbordante" });
    }
  }
  const chance = Math.min(1, (30 + healer.base.critRate + healer.base.speed) / 100);
  if (actual > 0) {
    const cleanse = roll(state.rng, chance);
    state.rng = cleanse.state;
    const hadBleed = combatant.effects.some((effect) => effect.kind === "bleed");
    if (cleanse.hit && hadBleed) {
      combatant.effects = combatant.effects.filter((effect) => effect.kind !== "bleed");
      triggerSiegeBeastBleedCleanse(state);
    }

  }
}

function triggerSiegeBeastBleedCleanse(state: BattleState): void {
  const beast = state.combatants.find((candidate) =>
    alive(candidate) && hasPassive(candidate, "siege-beast-bleed-cleanse-heal"),
  );
  if (!beast) return;
  const amount = Math.min(beast.maxHp - beast.hp, beast.maxHp * 0.02);
  beast.hp += amount;
  if (amount > 0) {
    addEvent(state, "healed", {
      targetId: beast.id,
      healerId: beast.id,
      amount,
      critical: false,
      overflow: 0,
    });
  }
  addEvent(state, "passive-triggered", {
    combatantId: beast.id,
    passiveId: "siege-beast-bleed-cleanse-heal",
  });
}

function endOfActorAction(
  state: BattleState,
  actor: CombatantState,
  effectsAtActionStart: ReadonlySet<ActiveEffect>,
  preserveHidden: boolean,
): void {
  const startedHidden = [...effectsAtActionStart].some((effect) => effect.kind === "hidden");
  if (actor.effects.some((effect) => effect.kind === "bleed")) {
    const bleedBonus = actor.effects
      .filter((effect) => effect.kind === "bleed")
      .reduce((sum, effect) => sum + (effect.amount ?? 0), 0);
    const curseBonus = actor.effects
      .filter((effect) => effect.kind === "malediction")
      .reduce((sum, effect) => sum + (effect.amount ?? 0), 0);
    const damage = actor.maxHp * (0.05 + bleedBonus / 100) + curseBonus;
    const bleedDamage = applyDefenses(state, actor, damage);
    addEvent(state, "bleed-damage", { combatantId: actor.id, amount: damage });
    if (bleedDamage > 0) {
      for (const opportunist of state.combatants.filter((combatant) =>
        combatant.side !== actor.side
        && alive(combatant)
        && hasPassive(combatant, "oportunista-persiano"),
      )) {
        opportunist.pa += 1;
        addEvent(state, "pa-gained", {
          targetId: opportunist.id,
          amount: 1,
          sourceId: "oportunista-persiano",
        });
        addEvent(state, "passive-triggered", {
          combatantId: opportunist.id,
          passiveId: "oportunista-persiano",
          targetId: actor.id,
        });
      }
    }
  }
  removeKOs(state);
  for (const effect of actor.effects) {
    if (!effectsAtActionStart.has(effect)) continue;
    if (preserveHidden && effect.kind === "hidden") continue;
    if (effect.kind === "corrosion" && (effect.amount ?? 0) > -20) {
      effect.amount = Math.max(-20, (effect.amount ?? 0) - 10);
    }
    if (effect.turnsLeft !== undefined) effect.turnsLeft -= 1;
  }
  actor.effects = actor.effects.filter((effect) =>
    (preserveHidden && effect.kind === "hidden")
    || effect.turnsLeft === undefined
    || effect.turnsLeft > 0,
  );
  if (startedHidden
    && !actor.effects.some((effect) => effect.kind === "hidden")
    && hasPassive(actor, "caca-ao-tesouro")) {
    actor.charleyDepth = 0;
  }
  if (actor.summonTurnsRemaining !== undefined) {
    actor.summonTurnsRemaining -= 1;
    if (actor.summonTurnsRemaining <= 0 && alive(actor)) {
      actor.hp = 0;
      actor.alive = false;
      actor.pa = 0;
      addEvent(state, "combatant-expired", { combatantId: actor.id, reason: "summon-duration" });
      removeKOs(state);
    }
  }
  if (actor.neutralizeStatusModsAfterNextAction) {
    actor.effects = actor.effects.filter((effect) =>
      effect.kind !== "stat" || isSerpentVisorEffect(effect),
    );
    actor.neutralizeStatusModsAfterNextAction = false;
  }
}

function resetSlowAndSteady(state: BattleState, side: SideId): void {
  for (const combatant of state.combatants) {
    combatant.effects = combatant.effects.filter((effect) => effect.sourceId !== "devagar-sempre");
    if (combatant.side === side && hasPassive(combatant, "devagar-sempre")) {
      combatant.slowSteadyPassCount = 0;
    }
  }
}

function refreshThreatPassives(state: BattleState): void {
  for (const combatant of state.combatants.filter((candidate) => hasPassive(candidate, "constante-ameaca"))) {
    const sourceId = "constante-ameaca";
    const hasPassiveThreat = combatant.effects.some((effect) => effect.kind === "threat" && effect.sourceId === sourceId);
    if (!alive(combatant) || combatant.hp / combatant.maxHp <= 0.75) {
      combatant.effects = combatant.effects.filter((effect) => effect.sourceId !== sourceId);
      continue;
    }
    if (hasPassiveThreat || combatant.effects.some((effect) => effect.kind === "threat")) continue;
    const applied = applyEffect(combatant, { kind: "threat" }, state.round, sourceId);
    if (applied) addEvent(state, "effect-applied", { targetId: combatant.id, effect: applied.kind });
  }
  for (const combatant of state.combatants.filter((candidate) => hasPassive(candidate, "proteger-bando"))) {
    const sourceId = "proteger-bando";
    const needsProtection = alive(combatant) && state.combatants.some((ally) =>
      ally.side === combatant.side
      && ally.id !== combatant.id
      && alive(ally)
      && isRat(ally)
      && ally.hp / ally.maxHp < 0.5,
    );
    combatant.effects = combatant.effects.filter((effect) =>
      !(effect.sourceId === sourceId
        && (effect.kind === "threat" || (effect.kind === "stat" && effect.stat === "defense"))),
    );
    if (needsProtection) {
      applyEffect(combatant, { kind: "threat" }, state.round, sourceId);
      applyEffect(combatant, { kind: "stat", stat: "defense", amount: 20 }, state.round, sourceId);
    }
  }
  for (const combatant of state.combatants.filter((candidate) => hasPassive(candidate, "poder-grupo"))) {
    const sourceId = "poder-grupo";
    combatant.effects = combatant.effects.filter((effect) => effect.sourceId !== sourceId);
    if (!alive(combatant)) continue;
    const otherRats = state.combatants.filter((ally) =>
      ally.side === combatant.side
      && ally.id !== combatant.id
      && alive(ally)
      && isRat(ally),
    ).length;
    if (otherRats > 0) {
      applyEffect(
        combatant,
        { kind: "stat", stat: "speed", amount: otherRats * 2 },
        state.round,
        sourceId,
      );
    }
  }
  for (const combatant of state.combatants.filter((candidate) => hasPassive(candidate, "roer-canos"))) {
    const sourceId = "roer-canos";
    combatant.effects = combatant.effects.filter((effect) => effect.sourceId !== sourceId);
    if (!alive(combatant)) continue;
    const otherHungryRats = state.combatants.filter((ally) =>
      ally.side === combatant.side
      && ally.id !== combatant.id
      && alive(ally)
      && ally.spriteId === "rato-esfomeado",
    ).length;
    if (otherHungryRats > 0) {
      applyEffect(
        combatant,
        { kind: "stat", stat: "attack", amount: otherHungryRats * 5 },
        state.round,
        sourceId,
      );
    }
  }
  for (const combatant of state.combatants.filter((candidate) => hasPassive(candidate, "infestacao"))) {
    const sourceId = "infestacao";
    combatant.effects = combatant.effects.filter((effect) => effect.sourceId !== sourceId);
    if (!alive(combatant)) continue;
    const livingRats = state.combatants.filter((ally) =>
      ally.side === combatant.side
      && alive(ally)
      && isRat(ally),
    ).length;
    if (livingRats > 0) {
      applyEffect(
        combatant,
        { kind: "stat", stat: "attack", amount: livingRats * 10 },
        state.round,
        sourceId,
      );
    }
  }
  for (const leader of state.combatants.filter((candidate) =>
    alive(candidate) && hasPassive(candidate, "lideranca-sombria"),
  )) {
    for (const rat of state.combatants.filter((candidate) =>
      candidate.side === leader.side && alive(candidate) && isRat(candidate),
    )) {
      const speedBonus = hasPassive(leader, "siege-strong-leadership") ? 4 : 2;
      const critBonus = hasPassive(leader, "siege-strong-leadership") ? 40 : 20;
      applyEffect(rat, { kind: "stat", stat: "speed", amount: speedBonus }, state.round, "lideranca-sombria");
      applyEffect(
        rat,
        { kind: "stat", stat: "critRate", amount: critBonus, percentage: true },
        state.round,
        "lideranca-sombria",
      );
    }
  }
}

function grantHazardOpportunity(state: BattleState, opposingSide: SideId): string[] {
  const hazards = state.combatants.filter((combatant) =>
    combatant.side !== opposingSide
    && alive(combatant)
    && (hasPassive(combatant, "oportunista-hazard") || hasPassive(combatant, "oportunista-hazard-chefe")),
  );
  for (const hazard of hazards) {
    hazard.pa += 10;
    const passiveId = hasPassive(hazard, "oportunista-hazard-chefe")
      ? "oportunista-hazard-chefe"
      : "oportunista-hazard";
    addEvent(state, "pa-gained", { targetId: hazard.id, amount: 10, sourceId: passiveId });
    addEvent(state, "passive-triggered", { combatantId: hazard.id, passiveId });
  }
  return hazards.map((hazard) => hazard.id);
}

function prioritizeHazardsAfterMiss(
  state: BattleState,
  actor: CombatantState,
  hazardIds: ReadonlySet<string>,
  resumeActor: boolean,
): boolean {
  const readyHazards = state.combatants.filter((combatant) =>
    hazardIds.has(combatant.id) && alive(combatant) && combatant.pa >= 10,
  );
  if (readyHazards.length === 0) return false;

  const prefix = state.queue.slice(0, state.queueIndex + 1);
  const tail = state.queue.slice(state.queueIndex + 1)
    .filter((combatantId) => !hazardIds.has(combatantId) && combatantId !== actor.id);
  state.queue = [
    ...prefix,
    ...readyHazards.map((hazard) => hazard.id),
    ...(resumeActor ? [actor.id] : []),
    ...tail,
  ];
  return true;
}

function onAllyPassed(state: BattleState, passer: CombatantState): void {
  passer.passedTurnThisRound = true;
  const prophets = state.combatants.filter((combatant) =>
    alive(combatant) && hasPassive(combatant, "siege-proof-reactions"),
  );
  if (prophets.some((prophet) => prophet.side !== passer.side)) {
    addSiegeProof(state, 2, "opponent-passed");
  }
  if (hasEquipment(passer, "tampa-lixeira")) {
    applyEffect(
      passer,
      { kind: "stat", stat: "defense", amount: 20, turns: 1 },
      state.round,
      "equipment-tampa-lixeira",
    );
    addEvent(state, "passive-triggered", {
      combatantId: passer.id,
      passiveId: "equipment-tampa-lixeira",
    });
  }
  if (hasEquipment(passer, "ponteiro-relogio")) {
    passer.nextRoundPaBonus += 9;
    addEvent(state, "passive-triggered", {
      combatantId: passer.id,
      passiveId: "equipment-ponteiro-relogio",
    });
  }
  const oliver = state.combatants.find((combatant) =>
    combatant.side === passer.side && alive(combatant) && hasPassive(combatant, "devagar-sempre"),
  );
  if (oliver) {
    oliver.slowSteadyPassCount += 1;
    if (oliver.slowSteadyPassCount >= 1
      && !oliver.effects.some((effect) => effect.kind === "stat" && effect.stat === "defense" && effect.sourceId === "devagar-sempre")) {
      applyEffect(oliver, { kind: "stat", stat: "defense", amount: 20 }, state.round, "devagar-sempre");
    }
    if (oliver.slowSteadyPassCount === 2) {
      applyEffect(oliver, { kind: "threat" }, state.round, "devagar-sempre");
    }
    if (oliver.slowSteadyPassCount >= 3) {
      for (const ally of state.combatants.filter((combatant) => combatant.side === passer.side && alive(combatant))) {
        ally.effects = ally.effects.filter((effect) =>
          !(effect.kind === "stat" && effect.stat === "defense" && effect.sourceId === "devagar-sempre"),
        );
        applyEffect(ally, { kind: "stat", stat: "defense", amount: 20 }, state.round, "devagar-sempre");
      }
    }
    removeHidden(state, oliver);
    addEvent(state, "passive-triggered", {
      combatantId: oliver.id,
      passiveId: "devagar-sempre",
      passCount: oliver.slowSteadyPassCount,
    });
  }

  for (const dazy of state.combatants.filter((combatant) =>
    combatant.side === passer.side && alive(combatant) && hasPassive(combatant, "momento-paz"),
  )) {
    heal(state, dazy, dazy.maxHp * 0.15, dazy);
    addEvent(state, "passive-triggered", { combatantId: dazy.id, passiveId: "momento-paz" });
  }
  for (const fox of state.combatants.filter((combatant) =>
    combatant.side !== passer.side && alive(combatant) && hasPassive(combatant, "oportunista-raposa"),
  )) {
    if (!fox.effects.some((effect) => effect.kind === "hidden")) {
      const hidden = applyEffect(
        fox,
        { kind: "hidden", turns: 1 },
        state.round,
        "oportunista-raposa",
        undefined,
        true,
      );
      if (hidden) {
        addEvent(state, "effect-applied", { targetId: fox.id, effect: "hidden" });
        triggerPipCrownHidden(state, fox, hidden);
      }
    }
    fox.pa += 10;
    addEvent(state, "pa-gained", {
      targetId: fox.id,
      amount: 10,
      sourceId: "oportunista-raposa",
    });
    addEvent(state, "passive-triggered", {
      combatantId: fox.id,
      passiveId: "oportunista-raposa",
    });
  }
  grantHazardOpportunity(state, passer.side);
  for (const scout of state.combatants.filter((combatant) =>
    combatant.side !== passer.side && alive(combatant) && hasPassive(combatant, "oportunista-rato"),
  )) {
    scout.pa += 5;
    addEvent(state, "pa-gained", { targetId: scout.id, amount: 5, sourceId: "oportunista-rato" });
    addEvent(state, "passive-triggered", { combatantId: scout.id, passiveId: "oportunista-rato" });
  }
}

export function applyAction(state: BattleState, action: PlayerAction): BattleState {
  if (state.phase === "ended") throw new IllegalActionError("The battle has ended.");
  if (action.combatantId !== state.activeId) {
    throw new IllegalActionError(`It is not ${action.combatantId}'s turn.`);
  }
  const actor = getCombatant(state, action.combatantId);
  if (!alive(actor)) throw new IllegalActionError("A defeated combatant cannot act.");
  if (hasPassive(actor, "siege-rat-reinforce")
    && !actor.effects.some((effect) => effect.sourceId === `siege-rat-reinforce-${state.round}`)) {
    const alliedRats = state.combatants.filter((combatant) =>
      combatant.side === actor.side && combatant.id !== actor.id && alive(combatant) && isRat(combatant),
    ).length;
    const ability = actor.abilities.find((candidate) => candidate.id === "invocar-ratos-siege");
    if (alliedRats < 4 && ability?.summon) {
      addSummonedCombatants(state, actor, {
        ...ability,
        id: `invocar-ratos-siege-auto-${state.round}`,
        summon: { ...ability.summon, count: 1, maxAlive: 1, teamMaxAlive: 4 },
      });
      actor.effects.push({
        id: `${actor.id}-siege-rat-reinforce-${state.round}`,
        kind: "stat",
        stat: "attack",
        amount: 0,
        sourceId: `siege-rat-reinforce-${state.round}`,
      });
      addEvent(state, "passive-triggered", { combatantId: actor.id, passiveId: "siege-rat-reinforce" });
    }
  }
  if (action.targetId) {
    const selectedTarget = getCombatant(state, action.targetId);
    if (selectedTarget.spriteId === "oswaldo") {
      const protectiveBeast = state.combatants.find((combatant) =>
        combatant.side === selectedTarget.side
        && alive(combatant)
        && hasPassive(combatant, "siege-protect-oswaldo"),
      );
      if (protectiveBeast && protectiveBeast.hp / protectiveBeast.maxHp > 0.75) {
        throw new IllegalActionError("Oswaldo cannot be targeted while the Besta is above 75% health.");
      }
    }
  }
  const forcedStunnedPass = isStunned(actor);
  const pendingAttack = actor.pendingAttack;
  const pendingTarget = actor.pendingAttack
    ? state.combatants.find((combatant) => combatant.id === actor.pendingAttack?.targetId)
    : undefined;
  const pendingAbility = pendingAttack
    ? actor.abilities.find((ability) => ability.id === pendingAttack.abilityId)
    : undefined;
  if (pendingAttack && !pendingAttack.area
    && (!pendingTarget || !alive(pendingTarget) || pendingTarget.effects.some((effect) => effect.kind === "hidden"))) {
    addEvent(state, "pending-attack-cancelled", {
      combatantId: actor.id,
      abilityId: pendingAttack.abilityId,
      reason: pendingTarget && alive(pendingTarget) ? "target-hidden" : "target-defeated",
    });
    actor.pendingAttack = undefined;
    if (action.kind === "ability"
      && action.abilityId === pendingAttack.abilityId
      && action.targetId === pendingAttack.targetId) {
      action = { combatantId: actor.id, kind: "pass" };
    }
  }
  const pendingThreatTargets = pendingAttack
    && !pendingAttack.area
    && pendingAbility?.target === "enemy"
    && !pendingAbility.ignoreThreat
    && !hasPassive(actor, "fanatico")
    ? state.combatants.filter((target) =>
      target.effects.some((effect) => effect.kind === "threat")
      && canBeForcedThreatTarget(state, actor, pendingAbility, target),
    )
    : [];
  if (pendingAttack
    && pendingTarget
    && !pendingTarget.effects.some((effect) => effect.kind === "threat")
    && pendingThreatTargets.length > 0) {
    const originalTargetId = pendingAttack.targetId;
    const replacementTarget = pendingThreatTargets[0]!;
    pendingAttack.targetId = replacementTarget.id;
    if (action.kind === "ability"
      && action.abilityId === pendingAttack.abilityId
      && action.targetId === originalTargetId) {
      action = { ...action, targetId: replacementTarget.id };
    }
  }
  if (actor.pendingAttack && !isStunned(actor)
    && (action.kind !== "ability"
      || action.abilityId !== actor.pendingAttack.abilityId
      || action.targetId !== actor.pendingAttack.targetId)) {
    throw new IllegalActionError("This combatant must complete its prepared attack before taking another action.");
  }
  const resolvingPendingAttack = actor.pendingAttack !== undefined;
  if (action.targetId && !alive(getCombatant(state, action.targetId))) {
    throw new IllegalActionError("Defeated combatants cannot be targeted.");
  }
  const effectsAtActionStart = new Set(actor.effects);
  const actorStartedHidden = actor.effects.some((effect) => effect.kind === "hidden");
  const actionAbility = action.kind === "ability"
    ? actor.abilities.find((ability) => ability.id === action.abilityId)
    : undefined;
  const passesTurn = action.kind === "pass" || (actionAbility?.passTurn === true && !resolvingPendingAttack);
  const immediateHazardTurnIds = new Set<string>();
  state.actions.push({ ...action });
  if (hasPassive(actor, "devagar-sempre") && !passesTurn) {
    resetSlowAndSteady(state, actor.side);
  }

  if (forcedStunnedPass) {
    const cost = 10;
    payPA(actor, cost);
    const healFraction = actor.stunnedTurnHealingFractions.shift();
    if (healFraction) heal(state, actor, actor.maxHp * healFraction, actor);
    addEvent(state, "turn-stunned", { combatantId: actor.id });
    addEvent(state, "turn-passed", { combatantId: actor.id });
    onAllyPassed(state, actor);
  } else if (action.kind === "pass") {
    const passCost = canUseExtraFlask(actor) && actor.pa < 10
      ? Math.max(0, actor.pa)
      : 10;
    payPA(actor, passCost);
    if (hasPassive(actor, "corvus-manager") || hasPassive(actor, "corvus-counter")) {
      resolveCorvusSummonTurn(state, actor);
    }
    addEvent(state, "turn-passed", { combatantId: actor.id });
    onAllyPassed(state, actor);
  } else if (action.kind === "item") {
    const item = actor.items.find((candidate) => candidate.id === action.itemId);
    if (!item) throw new IllegalActionError(`Unknown item: ${action.itemId}`);
    if (item.charges <= 0) throw new IllegalActionError("The item has no charges.");
    item.charges -= 1;
    payActionCost(state, actor, 10);
    const targets = action.targetId
      ? [getCombatant(state, action.targetId)]
      : targetCandidates(state, actor, item.target);
    for (const target of targets) {
      if (item.heal?.flat) heal(state, target, item.heal.flat, actor);
      for (const effect of item.effects ?? []) {
        if (effect.chance !== undefined) {
          const rolled = roll(state.rng, effect.chance);
          state.rng = rolled.state;
          if (!rolled.hit) continue;
        }
        applyCombatEffect(state, target, effect, state.round, undefined, undefined, actor.side, actor);
      }
    }
    addEvent(state, "item-used", { combatantId: actor.id, itemId: item.id, targetId: action.targetId });
  } else {
    const selectedAbility = actor.abilities.find((candidate) => candidate.id === action.abilityId);
    if (!selectedAbility) throw new IllegalActionError(`Unknown ability: ${action.abilityId}`);
    let ability = selectedAbility;
    let hivePollenToSpend = 0;
    if (selectedAbility.id === "cavar-tunel" && hasPassive(actor, "caca-ao-tesouro")) {
      const tunnelDefenseStacks = actor.effects.filter((effect) =>
        effect.kind === "stat"
        && effect.stat === "defense"
        && effect.sourceId === "cavar-tunel",
      ).length;
      const tunnelDefenseEffect = tunnelDefenseStacks < 4
        ? [{ kind: "stat" as const, stat: "defense" as const, amount: 10, turns: 4 }]
        : [];
      if (actor.effects.some((effect) => effect.kind === "hidden")) {
        ability = {
          ...selectedAbility,
          target: "self",
          power: undefined,
          multiplier: undefined,
          selfEffects: tunnelDefenseEffect,
        };
      } else {
        ability = {
          ...selectedAbility,
          selfEffects: [...(selectedAbility.selfEffects ?? []), ...tunnelDefenseEffect],
        };
      }
    } else if (selectedAbility.id === "emergir" && hasPassive(actor, "caca-ao-tesouro")) {
      const depth = actor.charleyDepth ?? 0;
      if (depth <= 0) throw new IllegalActionError("Charley needs at least 1 depth level to emerge.");
      ability = {
        ...selectedAbility,
        hits: depth,
        selfEffects: depth === 3 ? [{ kind: "threat" }] : [],
      };
    } else if (selectedAbility.id === "conjurar-colmeia" && hasPassive(actor, "estoque-real")) {
      ability = { ...selectedAbility, summon: meloraSummonFor(state, actor) };
    } else if (selectedAbility.id === "gerar-polen" && hasPassive(actor, "melora-hive")) {
      const pollenOwner = meloraOwnerFor(state, actor);
      const pollen = pollenOwner?.meloraPollen ?? 0;
      const swarmCount = (templateId: string) => state.combatants.filter((combatant) =>
        combatant.side === actor.side
        && alive(combatant)
        && (combatant.summonTemplateId ?? combatant.spriteId) === templateId,
      ).length;
      const availableWorkers = swarmCount("enxame-operarios") < 2;
      const availableDrones = swarmCount("enxame-zangoes") < 2;
      let templates: CombatantSetup[] = [];
      if (pollen >= 2 && availableWorkers && availableDrones) {
        templates = [
          meloraSwarmTemplate("enxame-operarios", actor.side),
          meloraSwarmTemplate("enxame-zangoes", actor.side),
        ];
        hivePollenToSpend = 2;
      } else if (pollen >= 1 && (availableWorkers || availableDrones)) {
        const templateId = availableWorkers ? "enxame-operarios" : "enxame-zangoes";
        templates = [meloraSwarmTemplate(templateId, actor.side)];
        hivePollenToSpend = 1;
      }
      if (templates.length > 0) {
        ability = {
          ...selectedAbility,
          summon: {
            templates,
            count: templates.length,
            maxAlive: 4,
            maxAlivePerTemplate: 2,
            summonEachTemplate: true,
            teamMaxAlive: 4,
          },
        };
      }
    }
    let furyToSpend = 0;
    let rhythmToSpend = 0;
    if (selectedAbility.id === "golpe-furia") {
      if (furyCount(actor) < 2) throw new IllegalActionError("Golpe de Fúria requires at least 2 Fury.");
      furyToSpend = 2;
    } else if (selectedAbility.id === "arte-guerra") {
      furyToSpend = furyCount(actor);
      if (furyToSpend < 1) throw new IllegalActionError("Arte da Guerra requires Fury.");
      ability = { ...selectedAbility, multiplier: 0.4 * furyToSpend };
    } else if (selectedAbility.id === "sequencia-golpes"
      && isPip(actor)
      && hasEquipment(actor, "trofeu-torneio")) {
      if (furyCount(actor) < 5) throw new IllegalActionError("Pip needs at least 5 Fury for Sequência de golpes sérios.");
      furyToSpend = 5;
      ability = { ...selectedAbility, multiplier: (selectedAbility.multiplier ?? 1) * 2 };
    } else if (selectedAbility.id === "alta-protecao"
      && isPip(actor)
      && hasEquipment(actor, "trofeu-torneio")) {
      if (furyCount(actor) < 5) throw new IllegalActionError("Pip needs at least 5 Fury for Alta proteção.");
      furyToSpend = 5;
      ability = { ...selectedAbility, healFractionOfMaxHp: 0.2 };
    }
    if (selectedAbility.id === "tesouro-amaldicoado" && action.targetId) {
      const target = getCombatant(state, action.targetId);
      if (target.effects.some(isNegativeEffect)) {
        ability = {
          ...ability,
          conditionalHit: { always: true, multiplier: 2, power: "imaginary" },
        };
      }
    }
    if (selectedAbility.id === "mudanca-ritmo"
      && isPip(actor)
      && hasEquipment(actor, "chapeu-aniversario")) {
      rhythmToSpend = rhythmCount(actor);
      if (rhythmToSpend > 0) {
        ability = {
          ...ability,
          effects: [
            ...(ability.effects ?? []),
            { kind: "stat", stat: "defense", amount: -3 * rhythmToSpend, turns: 2 },
          ],
        };
      }
    }
    if (selectedAbility.id === "explosao-instavel"
      && isPip(actor)
      && hasEquipment(actor, "chapeu-fantasia")) {
      ability = { ...ability, onNonCriticalSelfEffects: [] };
    }
    if (ability.copyTargetPassives
      && isPip(actor)
      && hasEquipment(actor, "mascara-caveira")) {
      if (!action.targetId) throw new IllegalActionError("Roubo de táticas requires an opponent.");
      if (getCombatant(state, action.targetId).side === actor.side) {
        throw new IllegalActionError("The Face of the Executor can only copy an opponent.");
      }
    }
    let extraDemandHealing = false;
    let extraDemandSummonHealing = false;
    let gemsToSpend = 0;
    let coinsToSpend = 0;
    let crownedOfferSpearArea = false;
    let offerSpearBaseHit = false;
    let pollenToSpend = hivePollenToSpend;
    if (isCorvus(actor)
      && selectedAbility.id === "lanca-da-oferta"
      && actor.marketCrown
      && action.targetId === actor.id) {
      if (actor.marketGems < 50 || actor.marketCoins < 50) {
        throw new IllegalActionError("Corvus needs 50 gems and 50 coins to aim the crowned Offer Spear at himself.");
      }
      gemsToSpend = 50;
      coinsToSpend = 50;
      crownedOfferSpearArea = true;
      ability = {
        ...selectedAbility,
        target: "enemies",
        power: "imaginary",
        multiplier: 1.2,
        hits: 1,
      };
    } else if (isCorvus(actor) && selectedAbility.id === "lanca-da-oferta" && actor.marketGems >= 5) {
      gemsToSpend = 5;
      offerSpearBaseHit = true;
      ability = { ...selectedAbility, multiplier: 0.2, hits: 7 };
    } else if (isCorvus(actor) && selectedAbility.id === "braco-da-demanda" && actor.marketCoins >= 10) {
      coinsToSpend = 10;
      extraDemandHealing = true;
    } else if (isCorvus(actor) && selectedAbility.id === "contratacao") {
      const requiredSummons = selectedAbility.summon?.templates.length ?? 0;
      const canHire = actor.marketGems >= 10
        && actor.marketCoins >= 10
        && requiredSummons > 0
        && availableSummonSlots(state, actor, selectedAbility) >= requiredSummons;
      if (canHire) {
        gemsToSpend = 10;
        coinsToSpend = 10;
      } else {
        ability = { ...selectedAbility, summon: undefined };
      }
    }
    if (selectedAbility.id === "lanca-da-rainha" && hasPassive(actor, "estoque-real")) {
      const livingDrones = state.combatants.filter((combatant) =>
        combatant.side === actor.side
        && combatant.summonOwnerId === actor.id
        && combatant.spriteId === "enxame-zangoes"
        && alive(combatant),
      );
      if ((actor.meloraPollen ?? 0) >= 2 && livingDrones.length > 0) {
        pollenToSpend = 2;
        ability = {
          ...ability,
          hits: livingDrones.length + 1,
          conditionalHit: { always: true, multiplier: 1, power: "imaginary" },
        };
      }
    } else if (selectedAbility.id === "trabalho-da-guarda") {
      const owner = meloraOwnerFor(state, actor);
      if (owner && (owner.meloraPollen ?? 0) >= 1) {
        pollenToSpend = 1;
        ability = {
          ...ability,
          hits: 2,
          conditionalHit: { always: true, multiplier: 1, power: "imaginary" },
        };
      }
    }
    let equipmentSummon = false;
    const sealedAbility = actor.effects.find((effect) =>
      effect.kind === "ability-seal" && effect.abilityId === selectedAbility.id,
    );
    if (sealedAbility && !actor.pendingAttack) {
      throw new IllegalActionError("This ability is disabled for this turn.");
    }
    if (!actor.pendingAttack && (actor.abilityReadyRounds[selectedAbility.id] ?? 0) > state.round) {
      throw new IllegalActionError("This ability is still on cooldown.");
    }
    const resolvingPendingAttack = actor.pendingAttack;
    if (resolvingPendingAttack) {
      ability = {
        ...selectedAbility,
        power: "physical",
        multiplier: resolvingPendingAttack.multiplier,
        prepareNextAttackMultiplier: undefined,
        prepareNextAttackArea: undefined,
        passTurn: undefined,
        selfEffects: undefined,
      };
      actor.pendingAttack = undefined;
    }
    if (selectedAbility.copyLastAbility) {
      if (!state.lastAbility?.power || !state.lastAbility.multiplier) {
        throw new IllegalActionError("There is no previous damage ability to copy.");
      }
      ability = {
        ...selectedAbility,
        power: state.lastAbility.power,
        multiplier: state.lastAbility.multiplier * 0.5,
        effects: state.lastAbility.effects,
        defenseReduction: hasPassive(actor, "siege-copy-defense-penetration") ? 0.2 : selectedAbility.defenseReduction,
      };
    }
    if (ability.power && state.fieldEffects.some((effect) => effect.kind === "sala-brincadeira")) {
      ability = {
        ...ability,
        power: "imaginary",
        powerStat: "imagination",
        combineAttackAndImagination: false,
      };
    }
    if (ability.id === "melodia-criativa" && isPip(actor) && hasEquipment(actor, "cartola-magico")) {
      ability = {
        ...ability,
        effects: [
          ...(ability.effects ?? []),
          { kind: "stat", stat: "speed", amount: 2, turns: 2 },
        ],
      };
    }
    if (ability.id === "golpe-vento"
      && actor.spriteId === "pip-trash-knight"
      && hasEquipment(actor, "tridente-mare-lago")) {
      ability = {
        ...ability,
        selfEffects: [
          ...(ability.selfEffects ?? []),
          { kind: "stat", stat: "imagination", amount: 15, turns: 2 },
        ],
      };
    }
    if (hasEquipment(actor, "capa-submundo")
      && ability.power === undefined
      && ability.id !== "cavar-tunel"
      && !ability.summon) {
      equipmentSummon = true;
      ability = {
        ...ability,
        summon: {
          templates: [{
            id: "rato-capanga",
            spriteFolder: "enemies",
            name: "Rato Capanga",
            side: actor.side,
            combatClass: "Ladino",
            maxHp: 120,
            attack: 28,
            imagination: 18,
            defense: 28,
            speed: 3,
            abilities: [
              {
                id: "estocada-capanga",
                name: "Estocada Rápida",
                target: "enemy",
                power: "physical",
                multiplier: 1,
              },
              {
                id: "esperar-sombra",
                name: "Esperar na Sombra",
                target: "self",
                passTurn: true,
                selfEffects: [{ kind: "hidden", turns: 1 }],
              },
            ],
            passives: ["poder-grupo"],
          }],
          maxAlive: 2,
          teamMaxAlive: 2,
        },
      };
    }
    if (ability.useBelowHealthFraction !== undefined
      && actor.hp / actor.maxHp >= ability.useBelowHealthFraction) {
      throw new IllegalActionError("This ability can only be used below its health threshold.");
    }
    if (ability.summon && availableSummonSlots(state, actor, ability) === 0 && !equipmentSummon) {
      throw new IllegalActionError("This ability cannot summon any more combatants.");
    }
    if (ability.transferDebuff && !actor.effects.some(isNegativeEffect)) {
      throw new IllegalActionError("There is no negative status to transfer.");
    }
    if (ability.id === "dar-parte" && actor.hp <= actor.maxHp * 0.2) {
      throw new IllegalActionError("Fome needs more than 20% of its maximum Life to use Dar Parte.");
    }
    const pollenOwner = hasPassive(actor, "estoque-real") ? actor : meloraOwnerFor(state, actor);
    if (pollenToSpend > 0 && (!pollenOwner || (pollenOwner.meloraPollen ?? 0) < pollenToSpend)) {
      throw new IllegalActionError("There is not enough Pollen for this attack.");
    }
    payActionCost(state, actor, ability.cost ?? 10);
    if (pollenToSpend > 0 && pollenOwner) changeMeloraPollen(state, pollenOwner, -pollenToSpend);
    if (ability.cooldownRounds) {
      actor.abilityReadyRounds[ability.id] = state.round + ability.cooldownRounds;
    }
    if (ability.power) actor.offensiveActionThisRound = true;
    if (ability.nextAttackCritBonus) {
      actor.nextAttackCritBonus = Math.max(actor.nextAttackCritBonus, ability.nextAttackCritBonus);
    }
    if (ability.stunnedTurnHealingFractions) {
      actor.stunnedTurnHealingFractions = [...ability.stunnedTurnHealingFractions];
    }
    if (ability.prepareNextAttackMultiplier && (action.targetId || ability.prepareNextAttackArea)) {
      actor.pendingAttack = {
        abilityId: ability.id,
        targetId: action.targetId,
        multiplier: ability.prepareNextAttackMultiplier,
        area: ability.prepareNextAttackArea,
      };
    }
    if (!action.targetId
      && ability.target !== "allies"
      && ability.target !== "enemies"
      && ability.target !== "none"
      && ability.target !== "self") {
      throw new IllegalActionError("A target is required.");
    }
    if (action.targetId) {
      const selectedTarget = getCombatant(state, action.targetId);
      if (ability.target === "enemy" && selectedTarget.side === actor.side) {
        throw new IllegalActionError("This ability can only target an opponent.");
      }
      if (ability.target === "ally" && selectedTarget.side !== actor.side) {
        throw new IllegalActionError("This ability can only target an ally.");
      }
      if (ability.target === "self" && selectedTarget.id !== actor.id) {
        throw new IllegalActionError("This ability can only target its user.");
      }
      if (ability.id === "dar-parte" && selectedTarget.id === actor.id) {
        throw new IllegalActionError("Dar Parte must target another ally.");
      }
      if (isSerpentFruit(ability.id) && selectedTarget.id === actor.id) {
        throw new IllegalActionError("The Serpent cannot target herself with Fruto da Tentação.");
      }
      if (ability.targetMustHaveClass && selectedTarget.combatClass !== ability.targetMustHaveClass) {
        throw new IllegalActionError(`This ability can only target a ${ability.targetMustHaveClass}.`);
      }
      if (!ability.canTargetHidden
        && (ability.target === "enemy" || ability.target === "ally" || ability.target === "any")
        && selectedTarget.effects.some((effect) => effect.kind === "hidden")) {
        throw new IllegalActionError("Hidden combatants cannot be targeted.");
      }
    }
    let sceneSwapDamageMultiplier = 1;
    let targets = crownedOfferSpearArea
      ? targetCandidates(state, actor, "enemies")
      : action.targetId
        ? [getCombatant(state, action.targetId)]
        : targetCandidates(state, actor, ability.target);
    if (isSerpentFruit(ability.id) && targets.some((target) => target.id === actor.id)) {
      throw new IllegalActionError("The Serpent cannot target herself with Fruto da Tentação.");
    }
    if (ability.targetSpeedGreaterThanActor) {
      targets = targets.filter((target) => stat(target, "speed") > stat(actor, "speed"));
    }
    if (ability.targetMustHaveClass
      && targets.some((target) => target.combatClass !== ability.targetMustHaveClass)) {
      throw new IllegalActionError(`This ability can only target a ${ability.targetMustHaveClass}.`);
    }
    if (!ability.canTargetHidden
      && (ability.target === "enemy" || ability.target === "enemies" || ability.target === "any")
      && targets.some((target) => target.effects.some((effect) => effect.kind === "hidden"))) {
      throw new IllegalActionError("Hidden combatants cannot be direct targets.");
    }
    if (ability.target === "enemy" || ability.target === "enemies" || ability.target === "any") {
      if (ability.target === "enemy" && !ability.ignoreThreat && !hasPassive(actor, "fanatico")) {
        const threatened = state.combatants.filter((target) =>
          target.effects.some((effect) => effect.kind === "threat")
          && canBeForcedThreatTarget(state, actor, ability, target),
        );
        if (threatened.length > 0) {
          targets = targets.filter((target) => target.effects.some((effect) => effect.kind === "threat"));
        }
      }
    }
    if (ability.targetMustHaveEffect
      && targets.some((target) => !target.effects.some((effect) => effect.kind === ability.targetMustHaveEffect))) {
      throw new IllegalActionError("The selected target does not have the required status.");
    }
    if (ability.target === "enemy" && targets.length === 0 && !hasPassive(actor, "fanatico")) {
      throw new IllegalActionError("A threatened combatant must be targeted.");
    }
    if (ability.condemnation) {
      const target = targets[0];
      if (!target) throw new IllegalActionError("Condenação requires an opponent.");
      const removedEffects = target.effects.filter((effect) => effect.kind !== "ferron-mark");
      target.effects = target.effects.filter((effect) => effect.kind === "ferron-mark");
      for (const effect of removedEffects) {
        addEvent(state, "effect-ended", { combatantId: target.id, effect: effect.kind });
        heal(state, actor, actor.maxHp * 0.02, actor);
      }
      ability = { ...ability, hits: Math.min(removedEffects.length, 6) };
    }
    const sceneSwapEffectIndex = actor.effects.findIndex((effect) =>
      effect.kind === "scene-swap-tragedy",
    );
    if (sceneSwapEffectIndex >= 0
      && ability.power
      && ability.multiplier
      && (ability.target === "enemy" || ability.target === "any")
      && targets.length === 1
      && targets[0]!.side !== actor.side) {
      const allies = state.combatants.filter((combatant) =>
        combatant.side === actor.side && combatant.id !== actor.id && alive(combatant),
      );
      if (allies.length > 0) {
        const sceneSwapRoll = roll(state.rng, 0.5);
        state.rng = sceneSwapRoll.state;
        if (sceneSwapRoll.hit) {
          const allyRoll = nextRandom(state.rng);
          state.rng = allyRoll.state;
          const redirectedTarget = allies[Math.floor(allyRoll.value * allies.length)];
          if (redirectedTarget) {
            targets = [redirectedTarget];
            sceneSwapDamageMultiplier = 0.5;
            actor.effects.splice(sceneSwapEffectIndex, 1);
            addEvent(state, "effect-ended", { combatantId: actor.id, effect: "scene-swap-tragedy" });
          }
        }
      }
    }
    const sceneSwapCarrier = targets.length === 1 ? targets[0] : undefined;
    const sceneSwapComedyIndex = sceneSwapCarrier?.effects.findIndex((effect) =>
      effect.kind === "scene-swap-comedy",
    ) ?? -1;
    if (sceneSwapCarrier
      && sceneSwapComedyIndex >= 0
      && ability.power
      && ability.multiplier
      && (ability.target === "enemy" || ability.target === "any")
      && sceneSwapCarrier.side !== actor.side) {
      const allies = state.combatants.filter((combatant) =>
        combatant.side === actor.side && combatant.id !== actor.id && alive(combatant),
      );
      if (allies.length > 0) {
        const sceneSwapRoll = roll(state.rng, 0.5);
        state.rng = sceneSwapRoll.state;
        if (sceneSwapRoll.hit) {
          const allyRoll = nextRandom(state.rng);
          state.rng = allyRoll.state;
          const redirectedTarget = allies[Math.floor(allyRoll.value * allies.length)];
          if (redirectedTarget) {
            targets = [redirectedTarget];
            sceneSwapCarrier.effects.splice(sceneSwapComedyIndex, 1);
            addEvent(state, "effect-ended", {
              combatantId: sceneSwapCarrier.id,
              effect: "scene-swap-comedy",
            });
          }
        }
      }
    }
    let randomSecondaryTargetId: string | undefined;
    const primaryTarget = targets.length === 1 ? targets[0] : undefined;
    if (ability.randomSecondaryTargetMultiplier !== undefined
      && primaryTarget
      && primaryTarget.side !== actor.side) {
      const candidates = targetCandidates(state, actor, "enemies")
        .filter((candidate) => candidate.id !== primaryTarget.id);
      if (candidates.length > 0) {
        const random = nextRandom(state.rng);
        state.rng = random.state;
        const secondaryTarget = candidates[Math.floor(random.value * candidates.length)];
        if (secondaryTarget) {
          randomSecondaryTargetId = secondaryTarget.id;
          targets = [...targets, secondaryTarget];
        }
      }
    }
    if (gemsToSpend > 0) spendCorvusResource(state, actor, "gems", gemsToSpend);
    if (coinsToSpend > 0) spendCorvusResource(state, actor, "coins", coinsToSpend);
    if (ability.transferDebuff) {
      const target = targets[0];
      const debuffIndex = actor.effects.findIndex(isNegativeEffect);
      if (!target || debuffIndex < 0) throw new IllegalActionError("There is no negative status to transfer.");
      const [debuff] = actor.effects.splice(debuffIndex, 1);
      if (!debuff) throw new Error("The selected negative status could not be read.");
      const transferred = applyEffect(target, {
        kind: debuff.kind,
        turns: debuff.turnsLeft,
        rounds: debuff.roundsLeft,
        stat: debuff.stat,
        amount: debuff.amount,
        percentage: debuff.percentage,
        abilityId: debuff.abilityId,
      }, state.round, ability.id, ++state.effectSequence);
      if (transferred) {
        addEvent(state, "effect-ended", { combatantId: actor.id, effect: debuff.kind });
        addEvent(state, "effect-applied", { targetId: target.id, effect: debuff.kind });
      } else {
        actor.effects.push(debuff);
      }
    }
    if (ability.copyTargetPassives && targets[0]) {
      if (isPip(actor) && actor.pipDisguise) restorePipDisguise(state, actor);
      const targetPassives = targets[0].combatClass === "Demônio"
        ? []
        : targets[0].passives.filter((passiveId) => !passiveId.startsWith("equipment-"));
      actor.borrowedPassives = [...new Set(targetPassives)];
      if (actor.spriteId === "pip-fool"
        && ability.id === "roubo-taticas"
        && targets[0].spriteId === "bartholomew"
        && actor.borrowedPassives.includes("identidade-secreta")) {
        actor.transformation = {
          name: "Pip Justiceiro",
          spriteId: "pip-justiceiro",
          combatClass: "Ladino",
          maxHpDelta: 10,
          statDeltas: {
            attack: 10,
            imagination: 10,
            defense: 10,
            speed: 1,
            critRate: 10,
          },
          abilities: [],
          passives: [],
          preserveAbilities: true,
        };
        transformCombatant(state, actor);
      }
      if (isPip(actor) && hasEquipment(actor, "mascara-caveira")) {
        actor.pipDisguise = {
          name: actor.name,
          spriteId: actor.spriteId,
          spriteFolder: actor.spriteFolder,
          combatClass: actor.combatClass,
          abilities: actor.abilities,
        };
        const copiedAbilities = targets[0].abilities.filter((targetAbility) =>
          !targetAbility.id.startsWith("equip-"),
        );
        const pipEquipmentAbilities = actor.abilities.filter((pipAbility) =>
          pipAbility.id.startsWith("equip-"),
        );
        actor.name = targets[0].name;
        actor.spriteId = targets[0].spriteId;
        actor.spriteFolder = targets[0].spriteFolder;
        actor.combatClass = targets[0].combatClass;
        actor.abilities = [...copiedAbilities, ...pipEquipmentAbilities];
        addEvent(state, "combatant-transformed", {
          combatantId: actor.id,
          name: actor.name,
          combatClass: actor.combatClass,
        });
        refreshClassSynergies(state);
      }
      addEvent(state, "passives-copied", {
        combatantId: actor.id,
        targetId: targets[0].id,
        passiveIds: [...actor.borrowedPassives],
      });
    }
    if (ability.id === "troca-de-cena" && isPip(actor) && hasEquipment(actor, "mascara-gas")) {
      for (const target of targets.filter((combatant) => combatant.side !== actor.side)) {
        const applied = applyEffect(
          target,
          { kind: "stat", stat: "precision", amount: -30, percentage: true, turns: 2 },
          state.round,
          "equipment-mascara-gas",
          ++state.effectSequence,
        );
        if (applied) {
          addEvent(state, "effect-applied", { targetId: target.id, effect: "stat" });
          addEvent(state, "passive-triggered", {
            combatantId: actor.id,
            passiveId: "equipment-mascara-gas",
          });
        }
      }
    }
    const actorHasConditionalEffect = Boolean(
      ability.conditionalMultiplier?.actorEffect
      && actor.effects.some((effect) => effect.kind === ability.conditionalMultiplier?.actorEffect),
    );
    if (actorStartedHidden
      && actor.effects.some((effect) => effect.kind === "hidden")
      && !(ability.id === "cavar-tunel" && hasPassive(actor, "caca-ao-tesouro"))
      && (!passesTurn || actor.spriteId === "oliver")) {
      removeHidden(state, actor);
    }

    const pipRulesReady = Boolean(
      ability.power && actor.effects.some((effect) => effect.kind === "rules-of-pip"),
    );
    if (pipRulesReady) {
      actor.effects = actor.effects.filter((effect) => effect.kind !== "rules-of-pip");
      addEvent(state, "effect-ended", { combatantId: actor.id, effect: "rules-of-pip" });
    }
    let criticalHit = false;
    const nextAttackCritBonus = ability.power ? actor.nextAttackCritBonus : 0;
    if (ability.power) actor.nextAttackCritBonus = 0;
    const cartolaSpeedFollowUp = ability.id === "absurdo-alto"
      && isPip(actor)
      && hasEquipment(actor, "cartola-magico");
    if (ability.id === "pressagio") {
      for (const combatant of state.combatants) {
        const previousLength = combatant.effects.length;
        combatant.effects = combatant.effects.filter((effect) =>
          !(effect.kind === "death-omen" && effect.sourceId === "morte"),
        );
        if (combatant.effects.length !== previousLength) {
          addEvent(state, "effect-ended", { combatantId: combatant.id, effect: "death-omen" });
        }
      }
    }
    let serpentPaGranted = false;
    const sphynxFollowUps = new Set<string>();
    const baseAbility = ability;
    for (const target of targets) {
      ability = target.id === randomSecondaryTargetId
        ? { ...baseAbility, multiplier: baseAbility.randomSecondaryTargetMultiplier }
        : baseAbility;
      if (ability.id === "construcao-porco" && !pigFamilySpriteIds.has(target.spriteId)) continue;
      let connected = !ability.power;
      const targetsAlly = ability.target === "any" && target.side === actor.side;
      const allyBehavior = targetsAlly ? ability.allyTargetEffect : undefined;
      if (isSerpentFruit(ability.id)
        && target.effects.some((effect) => effect.kind === "serpent-mark")
        && !hasSerpentVisorMark(target)) {
        clearReplaceableSerpentMark(target);
      }
      if (ability.gainPA) {
        target.pa += ability.gainPA;
        addEvent(state, "pa-gained", { targetId: target.id, amount: ability.gainPA });
      }
      if (ability.power && ability.multiplier) {
        const conditionalHitActive = Boolean(
          ability.conditionalHit
          && (ability.conditionalHit.always === true
            || (ability.conditionalHit.targetEffect !== undefined
              && target.effects.some((effect) => effect.kind === ability.conditionalHit?.targetEffect))
            || (ability.conditionalHit.targetHealthBelowFraction !== undefined
              && target.hp / target.maxHp < ability.conditionalHit.targetHealthBelowFraction)),
        );
        const markedBelowHalf = Boolean(
          ability.conditionalHit?.guaranteeCriticalBelowHealthFraction !== undefined
          && conditionalHitActive
          && ability.conditionalHit.targetEffect !== undefined
          && target.effects.some((effect) => effect.kind === ability.conditionalHit?.targetEffect)
          && target.hp / target.maxHp < ability.conditionalHit.guaranteeCriticalBelowHealthFraction,
        );
        let conditionalPAGained = false;
        const regularHitCount = ability.condemnation
          ? (ability.hits ?? 0)
          : ability.hits ?? (conditionalHitActive ? 2 : 1);
        const hitCount = regularHitCount + (cartolaSpeedFollowUp ? 1 : 0);
        for (let hit = 0; hit < hitCount; hit += 1) {
          const isCartolaSpeedHit = cartolaSpeedFollowUp && hit === regularHitCount;
          const hitPower = conditionalHitActive && hit === 1
            ? ability.conditionalHit?.power ?? ability.power
            : ability.power;
          if (ability.selfDamagePerHitFraction) {
            const selfDamage = actor.maxHp * ability.selfDamagePerHitFraction;
            applyDefenses(state, actor, selfDamage);
            addEvent(state, "damage", {
              attackerId: actor.id,
              targetId: actor.id,
              abilityId: ability.id,
              amount: selfDamage,
              critical: false,
            });
          }
          const camouflagePenalty = ability.precisionCannotBeReduced
            ? 0
            : target.effects
              .filter((effect) => effect.kind === "camouflage")
              .reduce((sum, effect) => sum + (effect.amount ?? 0), 0);
          const dancePenalty = ability.precisionCannotBeReduced || !hasPassive(target, "dancinha") ? 0 : 20;
          const gearPrecisionBonus = hasEquipment(actor, "estilingue-elastico") ? 20 : 0;
          const statusPrecisionPenalty = actor.effects
            .filter((effect) => effect.kind === "stat" && effect.stat === "precision" && (effect.amount ?? 0) < 0)
            .reduce((sum, effect) => sum + Math.abs(effect.percentage
              ? actor.base.precision * (effect.amount ?? 0) / 100
              : effect.amount ?? 0), 0);
          const precision = ability.cannotMiss
            || pipRulesReady
            || (ability.cannotMissTargetEffect
              && target.effects.some((effect) => effect.kind === ability.cannotMissTargetEffect))
            ? 100
            : Math.max(0, precisionForHit(actor, {
              delta: (ability.precisionDelta ?? 0) + gearPrecisionBonus,
              cannotReduce: ability.precisionCannotBeReduced,
            }) - camouflagePenalty - dancePenalty);
          const accuracy = roll(state.rng, precision / 100);
          state.rng = accuracy.state;
          if (!accuracy.hit) {
            addEvent(state, "attack-missed", { attackerId: actor.id, targetId: target.id, abilityId: ability.id });
            for (const hazardId of grantHazardOpportunity(state, actor.side)) {
              immediateHazardTurnIds.add(hazardId);
            }
            markAttackerAfterSerpentEvasion(state, target, actor);
            continue;
          }
          const evasionChance = Math.max(
            hasPassive(target, "instinto-felino") ? 0.2 : 0,
            hasPassive(target, "siege-serpent-evasion") ? 0.1 : 0,
            ...target.effects
              .filter((effect) => effect.kind === "evasion")
              .map((effect) => (effect.amount ?? 0) / 100),
            ability.power !== undefined && hasEquipment(target, "lenco-pescoco") ? 0.4 : 0,
            ability.power !== undefined && targets.length === 1
              && hasEquipment(target, "escorredor-macarrao")
              && target.effects.some((effect) => effect.kind === "threat") ? 0.1 : 0,
          );
          if (evasionChance > 0) {
            const evasion = roll(state.rng, evasionChance);
            state.rng = evasion.state;
            if (evasion.hit) {
              addEvent(state, "attack-missed", { attackerId: actor.id, targetId: target.id, abilityId: ability.id });
              for (const hazardId of grantHazardOpportunity(state, actor.side)) {
                immediateHazardTurnIds.add(hazardId);
              }
              addEvent(state, "passive-triggered", {
                combatantId: target.id,
                passiveId: hasPassive(target, "instinto-felino")
                  ? "instinto-felino"
                  : hasPassive(target, "siege-serpent-evasion")
                    ? "siege-serpent-evasion"
                    : target.effects.some((effect) => effect.kind === "evasion")
                      ? target.effects.find((effect) => effect.kind === "evasion")?.sourceId ?? "evasion"
                      : hasEquipment(target, "lenco-pescoco")
                        ? "equipment-lenco-pescoco"
                        : "equipment-escorredor-macarrao",
              });
              markAttackerAfterSerpentEvasion(state, target, actor);
              const evasionEffect = target.effects.findIndex((effect) => effect.kind === "evasion");
              if (evasionEffect >= 0) target.effects.splice(evasionEffect, 1);
              continue;
            }
          }
          connected = true;
          if (markedBelowHalf && !conditionalPAGained && ability.conditionalHit?.gainPAOnHit) {
            actor.pa += ability.conditionalHit.gainPAOnHit;
            conditionalPAGained = true;
            addEvent(state, "pa-gained", {
              targetId: actor.id,
              amount: ability.conditionalHit.gainPAOnHit,
              sourceId: ability.id,
            });
          }
          if (!conditionalPAGained
            && ability.conditionalPAGain
            && target.effects.some((effect) => effect.kind === ability.conditionalPAGain?.targetEffect)) {
            actor.pa += ability.conditionalPAGain.amount;
            conditionalPAGained = true;
            addEvent(state, "pa-gained", {
              targetId: actor.id,
              amount: ability.conditionalPAGain.amount,
              sourceId: ability.id,
            });
          }
          const alchemyBonus = hasPassive(actor, "alquimia-avancada")
            ? (target.effects.some((effect) => effect.kind === "corrosion") ? 20 : 0)
            + (target.effects.some((effect) => effect.kind === "instability") ? 20 : 0)
            : 0;
          const critChance = pipRulesReady ? 100 : Math.min(100, Math.max(0, critForHit(
            actor,
            (ability.critBonus ?? 0)
            + lakeWeaponCriticalBonus(state, actor)
            + (hasPassive(actor, "o-medo-que-impoe")
              && target.effects.some((effect) => effect.kind === "witness")
              ? 30
              : 0)
            + (ability.conditionalCritBonus
              && (
                (ability.conditionalCritBonus.actorEffect
                  && actor.effects.some((effect) => effect.kind === ability.conditionalCritBonus?.actorEffect))
                || (ability.conditionalCritBonus.targetEffect
                  && target.effects.some((effect) => effect.kind === ability.conditionalCritBonus?.targetEffect))
              )
              ? ability.conditionalCritBonus.amount
              : 0)
            + alchemyBonus
            + (hitPower === "imaginary" && hasEquipment(actor, "galho-retorcido") ? 20 : 0)
            + nextAttackCritBonus
            + (actorStartedHidden && hasEquipment(actor, "tesoura-jardinagem") ? 20 : 0),
          ))) / 100;
          const targetCritChance = target.effects.some((effect) => effect.kind === "critical-immunity")
            ? 0
            : targetsAlly
              ? Math.min(100, Math.max(0, critForHit(
                actor,
                alchemyBonus + lakeWeaponCriticalBonus(state, actor),
              ))) / 100
              : critChance;
          const critical = roll(state.rng, targetCritChance);
          state.rng = critical.state;
          const isCritical = !target.effects.some((effect) => effect.kind === "critical-immunity")
            && (markedBelowHalf || critical.hit);
          criticalHit ||= isCritical;
          if (isCritical && ability.criticalHealFractionOfMaxHp) {
            heal(state, actor, actor.maxHp * ability.criticalHealFractionOfMaxHp, actor);
          }
          if (isPip(actor) && hasEquipment(actor, "chapeu-fantasia")) {
            changeHeat(state, actor, isCritical ? 1 : -1);
          }
          if (isCritical
            && hasEquipment(actor, "olhos-serpente")
            && actor.lastSerpentVisorPaGainAction !== state.actions.length) {
            actor.pa += 4;
            actor.lastSerpentVisorPaGainAction = state.actions.length;
            addEvent(state, "pa-gained", {
              targetId: actor.id,
              amount: 4,
              sourceId: "equipment-olhos-serpente",
            });
            reapplySnakeEyeMark(state, actor);
            addEvent(state, "passive-triggered", {
              combatantId: actor.id,
              passiveId: "equipment-olhos-serpente",
            });
          }
          if (isCritical && hasPassive(actor, "poder-excesso")) {
            for (const ally of state.combatants.filter((combatant) =>
              combatant.side === actor.side && alive(combatant),
            )) {
              const applied = applyEffect(
                ally,
                { kind: "stat", stat: "critRate", amount: 10, turns: 2 },
                state.round,
                "poder-excesso",
              );
              if (applied) addEvent(state, "effect-applied", { targetId: ally.id, effect: "stat" });
            }
            addEvent(state, "passive-triggered", { combatantId: actor.id, passiveId: "poder-excesso" });
          }
          if (isCritical) {
            for (const rufus of state.combatants.filter((combatant) =>
              combatant.side === actor.side && alive(combatant) && hasPassive(combatant, "luz-guia"),
            )) {
              heal(state, rufus, rufus.maxHp * 0.1, rufus);
              addEvent(state, "passive-triggered", { combatantId: rufus.id, passiveId: "luz-guia" });
            }
          }
          if (isCritical && hasPassive(actor, "setup-laboratorio")) {
            actor.extraFlasks = Math.min(3, actor.extraFlasks + 1);
            addEvent(state, "resource-gained", { combatantId: actor.id, resource: "extra-flasks", amount: 1 });
          }
          if (isCritical
            && hasPassive(actor, "o-medo-que-impoe")
            && !actor.effects.some((effect) => effect.kind === "hidden")) {
            const hidden = applyEffect(
              actor,
              { kind: "hidden", turns: 1 },
              state.round,
              ability.id,
              ++state.effectSequence,
            );
            if (hidden) {
              addEvent(state, "effect-applied", { targetId: actor.id, effect: "hidden" });
              triggerPipCrownHidden(state, actor, hidden);
            }
          }
          const powerOwner = ability.powerOwnerStat && actor.summonOwnerId
            ? state.combatants.find((combatant) =>
              combatant.id === actor.summonOwnerId && combatant.side === actor.side,
            ) ?? actor
            : actor;
          const power = isCartolaSpeedHit
            ? fieldStat(state, actor, "speed")
            : ability.combineAttackAndImagination
              ? fieldStat(state, actor, "attack") + fieldStat(state, actor, "imagination")
              : fieldStat(
                state,
                powerOwner,
                ability.powerOwnerStat ?? ability.powerStat ?? (hitPower === "physical" ? "attack" : "imagination"),
              );
          const defense = target.effects.some((effect) => effect.kind === "imagination-defense")
            ? fieldStat(state, target, "imagination") + fieldStat(state, target, "defense")
            : fieldStat(state, target, "defense");
          const axeReduction = hitPower === "physical"
            ? target.effects
              .filter((effect) => effect.kind === "stat"
                && effect.stat === "defense"
                && effect.sourceId === "equipment-machado-desmatador")
              .reduce((sum, effect) => sum + Math.abs(effect.amount ?? 0), 0)
            : 0;
          const defenseReduction = (ability.defenseReduction ?? 0)
            + (hitPower === "physical" && hasEquipment(actor, "pe-cabra") ? 0.2 : 0)
            + (axeReduction >= 30 ? 0.3 : 0);
          const hitMultiplier = isCartolaSpeedHit
            ? 5
            : ability.conditionalHit && conditionalHitActive && hit === 1
              ? ability.conditionalHit.multiplier
              : offerSpearBaseHit && hit === 0
                ? 1
                : ability.multiplier;
          const baseDamageMultiplier = isCritical
            ? ability.criticalMultiplier ?? hitMultiplier
            : hitMultiplier;
          const damageMultiplier = (
            baseDamageMultiplier * (allyBehavior?.damageMultiplier ?? 1) + (
              ability.conditionalMultiplier
                && (
                  (ability.conditionalMultiplier.actorEffect && actorHasConditionalEffect)
                  || (ability.conditionalMultiplier.targetEffect
                    && target.effects.some((effect) => effect.kind === ability.conditionalMultiplier?.targetEffect))
                )
                ? ability.conditionalMultiplier.amount
                : 0
            )
          ) * (ability.power === "imaginary" && hasEquipment(actor, "galho-retorcido") ? 1.1 : 1)
            * (actor.proofDamageUnlocked && hasPassive(actor, "provacao-menor") ? 3 : 1)
            * (actorStartedHidden && hasPassive(actor, "ataque-surpresa") ? 1.5 : 1)
            * (hasPassive(actor, "predador-roedores")
              && (target.combatClass === "Aventureiro" || target.combatClass === "Ladino") ? 1.5 : 1)
            * (hasPassive(actor, "cacador-demonios") && target.combatClass === "Demônio" ? 2 : 1)
            * (hasPassive(actor, "siege-fanatic-damage") ? 1.5 : 1)
            * (hasPassive(actor, "siege-serpent-croc-damage") ? 1.2 : 1)
            * (hasEquipment(actor, "rolo-macarrao")
              && actor.effects.some((effect) => effect.kind === "threat") ? 1.5 : 1);
          let damage = strikeDamage(
            power,
            damageMultiplier,
            defense,
            isCritical,
            defenseReduction,
          );
          if (isCritical) damage += ability.critDamageBonus ?? 0;
          if (target.side !== actor.side
            && target.effects.some((effect) => effect.kind === "bleed")
            && hasEquipment(actor, "chapeu-palha")) {
            damage += 30;
          }
          if (target.side !== actor.side
            && target.hp === target.maxHp
            && hasEquipment(actor, "fedora-rasgado")) {
            damage += 30;
          }
          if (hitPower === "imaginary") {
            const barrier = target.effects.find((effect) => effect.kind === "imaginary-barrier");
            if (barrier) damage *= Math.max(0, 1 - (barrier.amount ?? 40) / 100);
          }
          if (hitPower === "physical" && hasPassive(target, "barreira-la")) {
            damage *= 0.8;
          }
          if (hitPower === "physical" && hasPassive(target, "pele-grossa-crocodilo")) {
            damage *= 0.8;
          }
          if (hasPassive(actor, "sangue-deus") || hasPassive(actor, "sangue-deus-chefe")) {
            if (target.effects.some((effect) => effect.kind === "bleed")) damage *= 1.2;
          }
          if (hitPower === "imaginary" && hasEquipment(actor, "cone-transito")) damage += 20;
          if (isCritical && !isPip(actor) && hasEquipment(actor, "chapeu-fantasia")) damage *= 1.2;
          if (isCritical
            && !isPip(target)
            && hasEquipment(target, "capacete-moto")
            && target.effects.some((effect) => effect.kind === "threat")) {
            damage *= 0.6;
          }
          if (actor.spriteId === "besta-chefe" && ability.power && damage === 0) {
            damage = 1;
          }
          damage *= sceneSwapDamageMultiplier;
          if (isPip(actor)
            && hasEquipment(actor, "gorro-la")
            && actor.effects.some((effect) =>
              effect.kind === "imagination-defense" && effect.sourceId === "alta-protecao",
            )) {
            damage *= 1.5;
          }
          if (serpentNullifiesImaginaryDamage(actor, target, hitPower)) damage = 0;
          const targetHpBefore = target.hp;
          applyDefenses(state, target, damage);
          const damageReceived = targetHpBefore - target.hp;
          if (damageReceived > 0
            && isPip(target)
            && hasEquipment(target, "trofeu-torneio")) {
            changeFury(state, target, 1, "equipment-trofeu-torneio");
          }
          if (damageReceived > 0
            && !isPip(target)
            && hasEquipment(target, "trofeu-torneio")
            && target.effects.some((effect) => effect.kind === "threat")) {
            target.effects = target.effects.filter((effect) =>
              effect.sourceId !== "equipment-trofeu-torneio",
            );
            const attackBonus = applyEffect(
              target,
              { kind: "stat", stat: "attack", amount: 30, turns: 1 },
              state.round,
              "equipment-trofeu-torneio",
              ++state.effectSequence,
            );
            if (attackBonus) addEvent(state, "effect-applied", { targetId: target.id, effect: "stat" });
            addEvent(state, "passive-triggered", {
              combatantId: target.id,
              passiveId: "equipment-trofeu-torneio",
            });
          }
          if (ability.id === "corte-lendario" && hit === 0) {
            changeFury(state, actor, 1, "corte-lendario");
          }
          const lifeStealRate = hasPassive(actor, "siege-serpent-damage-heal")
            ? 0.05
            : hasPassive(actor, "siege-rat-damage-heal") ? 0.01 : 0;
          if (damageReceived > 0 && lifeStealRate > 0) {
            heal(state, actor, damageReceived * lifeStealRate, actor);
          }
          if (damageReceived > 0
            && hitPower === "physical"
            && target.spriteId === "barricada-troncos"
            && state.combatants.some((combatant) =>
              combatant.side === target.side
              && alive(combatant)
              && hasPassive(combatant, "siege-barricade-bleed"),
            )) {
            const bleedRoll = roll(state.rng, 0.5);
            state.rng = bleedRoll.state;
            if (bleedRoll.hit) {
              const appliedBleed = applyCombatEffect(
                state,
                actor,
                { kind: "bleed", turns: 2 },
                state.round,
                "siege-barricade-bleed",
                ++state.effectSequence,
                target.side,
                target,
              );
              if (appliedBleed) addEvent(state, "effect-applied", { targetId: actor.id, effect: "bleed" });
            }
          }
          if (damageReceived > 0 && !isCritical && !isPip(target)
            && hasEquipment(target, "capacete-moto")
            && defenseMultiplier(defense) < 1) {
            const pa = Math.floor(Math.max(0, stat(target, "defense")) / 20);
            if (pa > 0) {
              target.pa += pa;
              addEvent(state, "pa-gained", {
                targetId: target.id,
                amount: pa,
                sourceId: "equipment-capacete-moto",
              });
            }
          }
          if (damageReceived > 0 && target.alive && hitPower === "physical"
            && hasEquipment(actor, "machado-desmatador")) {
            const armorBreaks = target.effects.filter((effect) =>
              effect.kind === "stat"
              && effect.stat === "defense"
              && effect.sourceId === "equipment-machado-desmatador",
            );
            if (armorBreaks.length < 3) {
              applyEffect(
                target,
                { kind: "stat", stat: "defense", amount: -15, percentage: true, rounds: 2 },
                state.round,
                "equipment-machado-desmatador",
                ++state.effectSequence,
              );
            } else {
              for (const effect of armorBreaks) effect.roundsLeft = 2;
            }
            addEvent(state, "passive-triggered", {
              combatantId: actor.id,
              passiveId: "equipment-machado-desmatador",
              stacks: Math.min(3, armorBreaks.length + (armorBreaks.length < 3 ? 1 : 0)),
            });
          }
          if (target.side !== actor.side && target.effects.some((effect) => effect.kind === "bleed")
            && hasEquipment(actor, "pele-besta")) {
            const attackStack = actor.effects.find((effect) =>
              effect.kind === "stat"
              && effect.stat === "attack"
              && effect.sourceId === "equipment-pele-besta",
            );
            const nextBonus = Math.min(60, (attackStack?.amount ?? 0) + 15);
            if (attackStack) {
              attackStack.amount = nextBonus;
            } else {
              applyEffect(
                actor,
                { kind: "stat", stat: "attack", amount: nextBonus },
                state.round,
                "equipment-pele-besta",
              );
            }
            actor.pa += 1;
            addEvent(state, "pa-gained", {
              targetId: actor.id,
              amount: 1,
              sourceId: "equipment-pele-besta",
            });
            addEvent(state, "passive-triggered", {
              combatantId: actor.id,
              passiveId: "equipment-pele-besta",
              attackBonus: nextBonus,
            });
          }
          if (hitPower === "physical" && target.alive
            && hasEquipment(actor, "estilete-escritorio")) {
            const bleedRoll = roll(state.rng, 0.4);
            state.rng = bleedRoll.state;
            if (bleedRoll.hit) {
              const applied = applyCombatEffect(
                state,
                target,
                { kind: "bleed", turns: 1 },
                state.round,
                "equipment-estilete-escritorio",
                ++state.effectSequence,
                actor.side,
                actor,
              );
              if (applied) addEvent(state, "effect-applied", { targetId: target.id, effect: "bleed" });
            }
          }
          if (damageReceived > 0) {
            if (target.alive && hitPower === "physical") {
              const guardianCounter = target.effects.some((effect) => effect.kind === "guardian-counter");
              if (guardianCounter && actor.side !== target.side) {
                const counterDamage = strikeDamage(
                  stat(target, "attack"),
                  1,
                  stat(actor, "defense"),
                  false,
                );
                applyDefenses(state, actor, counterDamage);
                addEvent(state, "damage", {
                  attackerId: target.id,
                  targetId: actor.id,
                  abilityId: "guardian-fiel",
                  amount: counterDamage,
                  critical: false,
                  power: "physical",
                });
                addEvent(state, "passive-triggered", {
                  combatantId: target.id,
                  passiveId: "guardian-fiel",
                });
              }
              const reflection = target.effects
                .filter((effect) => effect.kind === "physical-reflection")
                .reduce((sum, effect) => sum + (effect.amount ?? 0), 0);
              if (reflection > 0) {
                const reflectedDamage = damageReceived * reflection / 100;
                applyDefenses(state, actor, reflectedDamage);
                addEvent(state, "damage", {
                  attackerId: target.id,
                  targetId: actor.id,
                  abilityId: "enrolar",
                  amount: reflectedDamage,
                  critical: false,
                  power: "physical",
                });
              }
            }
            if (target.alive && hasPassive(target, "furia-incontida")) {
              changeFury(state, target, 1, "furia-incontida");
              addEvent(state, "passive-triggered", {
                combatantId: target.id,
                passiveId: "furia-incontida",
                attackBonus: furyCount(target) * 10,
              });
            }
            for (const henrietta of state.combatants.filter((combatant) =>
              combatant.side === target.side && alive(combatant) && hasPassive(combatant, "mae-furiosa")
              && target.hp / target.maxHp < 0.3,
            )) {
              const critEffect = henrietta.effects.find((effect) =>
                effect.kind === "stat"
                && effect.stat === "critRate"
                && effect.sourceId === "mae-furiosa",
              );
              if (critEffect) critEffect.turnsLeft = 1;
              else applyEffect(
                henrietta,
                { kind: "stat", stat: "critRate", amount: 20, turns: 1 },
                state.round,
                "mae-furiosa",
              );
              addEvent(state, "passive-triggered", { combatantId: henrietta.id, passiveId: "mae-furiosa" });
            }
          }
          if (damageReceived > 0
            && target.alive
            && target.id !== actor.id
            && targets.length === 1
            && hasPassive(target, "fofoqueiro-vulneravel")) {
            const attackReduction = applyEffect(
              target,
              { kind: "stat", stat: "attack", amount: -20 },
              state.round,
              "fofoqueiro-vulneravel",
              ++state.effectSequence,
            );
            if (attackReduction) addEvent(state, "effect-applied", { targetId: target.id, effect: "stat" });
            const hidden = applyEffect(
              target,
              { kind: "hidden", turns: 1 },
              state.round,
              "fofoqueiro-vulneravel",
              ++state.effectSequence,
            );
            if (hidden) {
              addEvent(state, "effect-applied", { targetId: target.id, effect: "hidden" });
              triggerPipCrownHidden(state, target, hidden);
            }
            target.neutralizeStatusModsAfterNextAction = true;
          }
          if (damageReceived > 0
            && target.id !== actor.id
            && hasPassive(target, "devagar-sempre")
            && target.slowSteadyPassCount >= 2) {
            const reflected = damageReceived * 0.5;
            applyDefenses(state, actor, reflected);
            addEvent(state, "damage", {
              attackerId: target.id,
              targetId: actor.id,
              abilityId: "devagar-sempre",
              amount: reflected,
              critical: false,
              power: "physical",
            });
          }
          addEvent(state, "damage", {
            attackerId: actor.id,
            targetId: target.id,
            abilityId: ability.id,
            amount: damage,
            critical: isCritical,
            power: hitPower,
          });
          if (target.pipDisguise) restorePipDisguise(state, target);
          if (target.passives.includes("raider-trap")
            && actor.side !== target.side
            && connected) {
            destroyRaiderTrap(state, target, "directly-attacked");
          } else if (actor.side !== target.side && connected) {
            triggerRaiderTraps(state, actor, target);
          }
          if (connected && target.side !== actor.side && target.alive) {
            const patriarch = state.combatants.find((combatant) =>
              combatant.side === actor.side
              && alive(combatant)
              && hasPassive(combatant, "siege-beaver-pa-on-hit"),
            );
            if (actor.spriteId.startsWith("castor-")
              && actor !== patriarch
              && patriarch) {
              patriarch.pa += 2;
              addEvent(state, "pa-gained", {
                targetId: patriarch.id,
                amount: 2,
                sourceId: "siege-beaver-pa-on-hit",
              });
            }
            if (!serpentPaGranted
              && actor.spriteId === "crocodilo-esgoto"
              && hasPassive(actor, "siege-serpent-croc-pa-on-hit")) {
              const serpent = state.combatants.find((combatant) =>
                combatant.side === actor.side
                && alive(combatant)
                && combatant.spriteId === "serpente-chefe",
              );
              if (serpent) {
                serpent.pa += 3;
                serpentPaGranted = true;
                addEvent(state, "pa-gained", {
                  targetId: serpent.id,
                  amount: 3,
                  sourceId: "siege-serpent-croc-pa-on-hit",
                });
              }
            }
            if (ability.power && state.combatants.some((combatant) =>
              combatant.side === actor.side
              && alive(combatant)
              && hasPassive(combatant, "siege-beast-team-bleed"),
            )) {
              const appliedBleed = applyCombatEffect(
                state,
                target,
                { kind: "bleed", turns: 2 },
                state.round,
                "siege-beast-team-bleed",
                ++state.effectSequence,
                actor.side,
                actor,
              );
              if (appliedBleed) addEvent(state, "effect-applied", { targetId: target.id, effect: "bleed" });
            }
          }
          if (ability.paDrain && target.alive) {
            const drained = Math.min(target.pa, ability.paDrain);
            if (drained > 0) {
              target.pa -= drained;
              addEvent(state, "resource-spent", {
                combatantId: target.id,
                resource: "pa",
                amount: drained,
                sourceId: ability.id,
              });
            }
          }
          if (damageReceived > 0 && isChicken(target)) {
            for (const chicken of state.combatants.filter((combatant) =>
              combatant.side === target.side
              && combatant.id !== target.id
              && alive(combatant)
              && hasPassive(combatant, "cacarejo-alerta"),
            )) {
              applyEffect(
                chicken,
                { kind: "stat", stat: "attack", amount: 5 },
                state.round,
                "cacarejo-alerta",
                ++state.effectSequence,
              );
              addEvent(state, "passive-triggered", {
                combatantId: chicken.id,
                passiveId: "cacarejo-alerta",
              });
            }
          }
          if (damageReceived > 0 && actor.side !== target.side) {
            for (const guardian of state.combatants.filter((combatant) =>
              combatant.side === target.side
              && combatant.id !== target.id
              && alive(combatant)
              && hasPassive(combatant, "reacao-protetora"),
            )) {
              const counterRoll = roll(state.rng, 0.25);
              state.rng = counterRoll.state;
              if (!counterRoll.hit || !alive(actor)) continue;
              const counterDamage = strikeDamage(
                stat(guardian, "attack"),
                1,
                stat(actor, "defense"),
                false,
              );
              applyDefenses(state, actor, counterDamage);
              addEvent(state, "damage", {
                attackerId: guardian.id,
                targetId: actor.id,
                abilityId: "reacao-protetora",
                amount: counterDamage,
                critical: false,
                power: "physical",
              });
              addEvent(state, "passive-triggered", {
                combatantId: guardian.id,
                passiveId: "reacao-protetora",
              });
            }
          }
          if (ability.instabilityReaction
            && target.effects.some((effect) => effect.kind === "instability")) {
            reduceInstabilityDefense(state, actor, ability);
            applyInstabilityReaction(state, actor, ability, target);
          }
          if (isCritical && target.id !== actor.id && hasEquipment(target, "panela-pressao")) {
            const reflectedDamage = 50;
            applyDefenses(state, actor, reflectedDamage);
            addEvent(state, "damage", {
              attackerId: target.id,
              targetId: actor.id,
              abilityId: "equipment-panela-pressao",
              amount: reflectedDamage,
              critical: false,
              power: "physical",
            });
            addEvent(state, "passive-triggered", {
              combatantId: target.id,
              passiveId: "equipment-panela-pressao",
            });
          }
          if (target.alive && target.id !== actor.id && hitPower === "physical"
            && hasPassive(target, "sistema-defesa")) {
            const retaliation = strikeDamage(
              stat(target, "attack"),
              0.5,
              stat(actor, "defense"),
              false,
            );
            applyDefenses(state, actor, retaliation);
            addEvent(state, "damage", {
              attackerId: target.id,
              targetId: actor.id,
              abilityId: "sistema-defesa",
              amount: retaliation,
              critical: false,
              power: "physical",
            });
            const bleedRoll = roll(state.rng, 0.2);
            state.rng = bleedRoll.state;
            if (bleedRoll.hit) {
              const applied = applyCombatEffect(
                state,
                actor,
                { kind: "bleed", turns: 2 },
                state.round,
                "sistema-defesa",
                ++state.effectSequence,
                target.side,
                target,
              );
              if (applied) addEvent(state, "effect-applied", { targetId: actor.id, effect: "bleed" });
            }
          }
          if (connected && target.alive && hasPassive(target, "corpo-amaldicoado")) {
            const applied = applyEffect(
              actor,
              { kind: "ability-seal", abilityId: ability.id, turns: 1 },
              state.round,
              "corpo-amaldicoado",
              ++state.effectSequence,
            );
            if (applied) addEvent(state, "effect-applied", { targetId: actor.id, effect: "ability-seal" });
            addEvent(state, "passive-triggered", { combatantId: target.id, passiveId: "corpo-amaldicoado" });
          }
          const selfEffects = isCritical ? ability.onCriticalSelfEffects : ability.onNonCriticalSelfEffects;
          for (const effect of selfEffects ?? []) {
            const applied = applyCombatEffect(state, actor, effect, state.round, ability.id, undefined, actor.side, actor);
            if (applied) addEvent(state, "effect-applied", { targetId: actor.id, effect: applied.kind });
          }
          const effects = [
            ...(!selectedAbility.prepareNextAttackMultiplier || resolvingPendingAttack
              ? ability.effects ?? []
              : []),
            ...(ability.conditionalEffects
              && target.effects.some((effect) => effect.kind === ability.conditionalEffects?.targetEffect)
              ? ability.conditionalEffects.effects
              : []),
            ...(ability.classConditionalEffects
              && ability.classConditionalEffects.targetClass === target.combatClass
              ? ability.classConditionalEffects.effects
              : []),
          ];
          for (const effect of effects) {
            const applied = applyAbilityEffect(state, actor, target, effect, ability.id);
            if (applied) addEvent(state, "effect-applied", { targetId: target.id, effect: applied.kind });
          }
          if (connected
            && ability.conditionalAreaHit
            && target.effects.some((effect) => effect.kind === ability.conditionalAreaHit?.targetEffect)) {
            if (target.alive) {
              for (const effect of ability.conditionalAreaHit.effects ?? []) {
                const applied = applyAbilityEffect(state, actor, target, effect, ability.id);
                if (applied) addEvent(state, "effect-applied", { targetId: target.id, effect: applied.kind });
              }
            }
            applyConditionalAreaHit(state, actor, ability, ability.conditionalAreaHit);
          }
          if (ability.id === "grito-vazio") {
            const removedBonuses = target.effects.filter((effect) =>
              effect.kind === "stat" && (effect.amount ?? 0) > 0,
            );
            target.effects = target.effects.filter((effect) =>
              effect.kind !== "stat" || (effect.amount ?? 0) <= 0,
            );
            for (const effect of removedBonuses) {
              addEvent(state, "effect-ended", { combatantId: target.id, effect: effect.kind });
            }
            const fury = furyCount(target);
            if (fury > 0) changeFury(state, target, -fury, ability.id);
          }
        }
      }
      if (ability.power
        && connected
        && target.alive
        && target.side !== actor.side
        && isRat(actor)
        && state.combatants.some((combatant) =>
          combatant.side === actor.side && hasPassive(combatant, "siege-rat-healing-reduction"),
        )) {
        const applied = applyCombatEffect(
          state,
          target,
          { kind: "healing-reduction", amount: 5, turns: 2 },
          state.round,
          "siege-rat-healing-reduction",
          ++state.effectSequence,
          actor.side,
          actor,
        );
        if (applied) addEvent(state, "effect-applied", { targetId: target.id, effect: "healing-reduction" });
      }
      if (ability.power
        && connected
        && actorStartedHidden
        && target.alive
        && target.side !== actor.side) {
        for (const bass of state.combatants.filter((combatant) =>
          combatant.side === actor.side
          && combatant.id !== actor.id
          && alive(combatant)
          && hasPassive(combatant, "trabalho-sombras"),
        )) {
          const extraDamage = strikeDamage(stat(bass, "attack"), 0.5, stat(target, "defense"), false);
          applyDefenses(state, target, extraDamage);
          addEvent(state, "damage", {
            attackerId: bass.id,
            targetId: target.id,
            abilityId: "trabalho-sombras",
            amount: extraDamage,
            critical: false,
            power: ability.power,
          });
          addEvent(state, "passive-triggered", { combatantId: bass.id, passiveId: "trabalho-sombras" });
        }
        for (const sphynx of state.combatants.filter((combatant) =>
          combatant.side === actor.side
          && combatant.id !== actor.id
          && alive(combatant)
          && hasPassive(combatant, "trabalho-sombras-sphynx"),
        )) {
          const followUpKey = `${sphynx.id}:${target.id}`;
          if (sphynxFollowUps.has(followUpKey)) continue;
          sphynxFollowUps.add(followUpKey);
          const extraDamage = strikeDamage(stat(sphynx, "attack"), 1, stat(target, "defense"), false);
          applyDefenses(state, target, extraDamage);
          addEvent(state, "damage", {
            attackerId: sphynx.id,
            targetId: target.id,
            abilityId: "trabalho-sombras-sphynx",
            amount: extraDamage,
            critical: false,
            power: "physical",
          });
          if (target.alive) {
            const applied = applyCombatEffect(
              state,
              target,
              { kind: "bleed", turns: 1 },
              state.round,
              "trabalho-sombras-sphynx",
              ++state.effectSequence,
              sphynx.side,
              sphynx,
            );
            if (applied) addEvent(state, "effect-applied", { targetId: target.id, effect: "bleed" });
          }
          addEvent(state, "passive-triggered", {
            combatantId: sphynx.id,
            passiveId: "trabalho-sombras-sphynx",
            targetId: target.id,
          });
        }
      }
      if (ability.power
        && connected
        && target.alive
        && target.side !== actor.side
        && hasPassive(actor, "siege-beaver-defense-break")) {
        const applied = applyCombatEffect(
          state,
          target,
          { kind: "stat", stat: "defense", amount: -10, turns: 3 },
          state.round,
          "siege-beaver-defense-break",
          ++state.effectSequence,
          actor.side,
          actor,
        );
        if (applied) addEvent(state, "effect-applied", { targetId: target.id, effect: "stat" });
      }
      if (ability.heal) {
        const baseStat = ability.heal.stat;
        const owner = actor.summonOwnerId
          ? state.combatants.find((combatant) => combatant.id === actor.summonOwnerId)
          : undefined;
        const multiplier = ability.heal.multiplier ?? 0;
        const healAmount = (ability.heal.flat ?? 0)
          + (baseStat ? fieldStat(state, actor, baseStat) * multiplier : 0)
          + (ability.heal.targetStat ? fieldStat(state, target, ability.heal.targetStat) * multiplier : 0)
          + (ability.heal.ownerStat && owner
            ? fieldStat(state, owner, ability.heal.ownerStat) * multiplier
            : 0);
        const adjustedHealAmount = ability.id === "dar-parte"
          ? actor.maxHp * 0.2
          : healAmount;
        for (let hit = 0; hit < (ability.healingHits ?? 1); hit += 1) {
          heal(state, target, adjustedHealAmount, actor);
        }
      }
      if (ability.healFractionOfMaxHp) {
        for (let hit = 0; hit < (ability.healingHits ?? 1); hit += 1) {
          heal(state, target, target.maxHp * ability.healFractionOfMaxHp, actor);
        }
      }
      const targetEffects = [
        ...(ability.effects ?? []),
        ...(ability.conditionalEffects
          && target.effects.some((activeEffect) => activeEffect.kind === ability.conditionalEffects?.targetEffect)
          ? ability.conditionalEffects.effects
          : []),
        ...(ability.classConditionalEffects
          && ability.classConditionalEffects.targetClass === target.combatClass
          ? ability.classConditionalEffects.effects
          : []),
      ];
      for (const effect of targetEffects) {
        if (ability.power) continue;
        if (isSerpentFruit(ability.id) && hasSerpentVisorMark(target)) continue;
        if (isSerpentFruit(ability.id) && effect.kind === "serpent-mark"
          && !target.effects.some((activeEffect) => activeEffect.kind === "serpent-mark")) {
          const markedTargets = replaceableSerpentMarks(state);
          const markLimit = hasPassive(actor, "siege-serpent-four-marks") ? 4 : 2;
          if (markedTargets.length >= markLimit) {
            const oldest = markedTargets.sort((left, right) =>
              (left.effect.sequence ?? 0) - (right.effect.sequence ?? 0),
            )[0];
            if (oldest) clearReplaceableSerpentMark(oldest.combatant);
          }
        }
        const sceneSwapEffect = ability.id === "troca-de-cena"
          && effect.kind === "scene-swap-tragedy"
          ? {
            ...effect,
            kind: target.side === actor.side
              ? "scene-swap-comedy" as const
              : "scene-swap-tragedy" as const,
          }
          : effect;
        const applied = applyAbilityEffect(state, actor, target, sceneSwapEffect, ability.id, undefined, true);
        if (applied) addEvent(state, "effect-applied", { targetId: target.id, effect: applied.kind });
      }
      if (isCorvus(actor) && ability.id === "braco-da-demanda") {
        const applied = applyCombatEffect(
          state,
          target,
          {
            kind: "stat",
            stat: "imagination",
            amount: fieldStat(state, actor, "imagination") * 0.5,
            turns: 2,
          },
          state.round,
          ability.id,
          ++state.effectSequence,
          actor.side,
          actor,
        );
        if (applied) addEvent(state, "effect-applied", { targetId: target.id, effect: applied.kind });
        if (target.summonOwnerId === actor.id && extraDemandHealing) {
          extraDemandSummonHealing = true;
          const promotion = applyCombatEffect(
            state,
            target,
            { kind: "stat", stat: "speed", amount: 6 },
            state.round,
            "corvus-promotion",
            ++state.effectSequence,
            actor.side,
            actor,
          );
          if (promotion) addEvent(state, "effect-applied", { targetId: target.id, effect: promotion.kind });
          const healAmount = fieldStat(state, actor, "imagination") * 0.1;
          for (let hit = 0; hit < 8; hit += 1) heal(state, target, healAmount, actor);
        }
      }
      if (ability.power === undefined
        && target.side === actor.side
        && hasEquipment(actor, "fone-ouvido")) {
        target.pa += 1;
        addEvent(state, "pa-gained", {
          targetId: target.id,
          amount: 1,
          sourceId: "equipment-fone-ouvido",
        });
        addEvent(state, "passive-triggered", {
          combatantId: actor.id,
          passiveId: "equipment-fone-ouvido",
        });
      }
      if (ability.removeTargetEffect) {
        const previousLength = target.effects.length;
        target.effects = target.effects.filter((effect) =>
          effect.kind !== ability.removeTargetEffect
          || (ability.removeTargetEffect === "serpent-mark" && isSerpentVisorEffect(effect)),
        );
        if (target.effects.length !== previousLength) {
          addEvent(state, "effect-ended", { combatantId: target.id, effect: ability.removeTargetEffect });
          if (ability.removeTargetEffect === "hidden" && hasPassive(target, "caca-ao-tesouro")) {
            target.charleyDepth = 0;
          }
          if (ability.removeTargetEffect === "bleed") triggerSiegeBeastBleedCleanse(state);
        }
      }
      if (ability.consumeTargetEffect) {
        const hadTargetEffect = target.effects.some((effect) => effect.kind === ability.consumeTargetEffect);
        if (ability.consumeTargetEffect === "serpent-mark" && serpentKissAbilityIds.has(ability.id)) {
          clearSerpentMark(target);
        } else {
          target.effects = target.effects.filter((effect) =>
            effect.kind !== ability.consumeTargetEffect
            || (ability.consumeTargetEffect === "serpent-mark" && isSerpentVisorEffect(effect)),
          );
        }
        if (ability.consumeTargetEffectGainPA
          && hadTargetEffect
          && !target.effects.some((effect) => effect.kind === ability.consumeTargetEffect)) {
          actor.pa += ability.consumeTargetEffectGainPA;
          addEvent(state, "pa-gained", {
            targetId: actor.id,
            amount: ability.consumeTargetEffectGainPA,
            sourceId: ability.id,
          });
        }
      }
      if (allyBehavior && connected) {
        if (allyBehavior.healActor) {
          heal(state, actor, fieldStat(state, actor, allyBehavior.healActor.stat) * allyBehavior.healActor.multiplier, actor);
        }
        for (const effect of allyBehavior.targetEffects ?? []) {
          applyCombatEffect(state, target, effect, state.round, ability.id, ++state.effectSequence, actor.side, actor);
        }
        if (allyBehavior.actorEffects?.some((effect) => effect.kind === "serpent-mark")) {
          clearSerpentMark(actor);
          const marks = replaceableSerpentMarks(state);
          const markLimit = hasPassive(actor, "siege-serpent-four-marks") ? 4 : 2;
          if (marks.length >= markLimit) {
            const oldest = marks.sort((left, right) =>
              (left.effect.sequence ?? 0) - (right.effect.sequence ?? 0),
            )[0];
            if (oldest) clearReplaceableSerpentMark(oldest.combatant);
          }
        }
        for (const effect of allyBehavior.actorEffects ?? []) {
          applyCombatEffect(state, actor, effect, state.round, ability.id, ++state.effectSequence, actor.side, actor);
        }
        if (allyBehavior.actorGainPA) {
          actor.pa += allyBehavior.actorGainPA;
          addEvent(state, "pa-gained", { targetId: actor.id, amount: allyBehavior.actorGainPA });
        }
      }
    }
    ability = baseAbility;
    if (ability.power && actorStartedHidden) {
      for (const effect of ability.onHiddenSelfEffects ?? []) {
        const applied = applyCombatEffect(
          state,
          actor,
          effect,
          state.round,
          ability.id,
          ++state.effectSequence,
          actor.side,
          actor,
        );
        if (applied) addEvent(state, "effect-applied", { targetId: actor.id, effect: applied.kind });
      }
    }
    if (extraDemandHealing && !extraDemandSummonHealing) {
      const healAmount = fieldStat(state, actor, "imagination") * 0.3;
      for (const ally of state.combatants.filter((combatant) =>
        combatant.side === actor.side && alive(combatant),
      )) {
        for (let hit = 0; hit < 3; hit += 1) heal(state, ally, healAmount, actor);
      }
    }
    if (ability.power
      && !pipRulesReady
      && criticalHit
      && hasPassive(actor, "inventando-regras")
      && !actor.effects.some((effect) => effect.kind === "rules-of-pip")) {
      const applied = applyEffect(actor, { kind: "rules-of-pip" }, state.round, "inventando-regras");
      if (applied) {
        addEvent(state, "effect-applied", { targetId: actor.id, effect: applied.kind });
        addEvent(state, "passive-triggered", { combatantId: actor.id, passiveId: "inventando-regras" });
      }
    }
    if (ability.camouflage) {
      for (const recipient of state.combatants.filter((combatant) =>
        combatant.side === actor.side
        && alive(combatant)
        && (combatant.id === actor.id
          || combatant.hp / combatant.maxHp < ability.camouflage!.alliesBelowHealthFraction),
      )) {
        const applied = applyEffect(recipient, {
          kind: "camouflage",
          amount: ability.camouflage.amount,
          turns: ability.camouflage.turns,
        }, state.round, ability.id);
        if (applied) addEvent(state, "effect-applied", { targetId: recipient.id, effect: applied.kind });
      }
    }
    for (const effect of ability.selfEffects ?? []) {
      if (effect.chance !== undefined) {
        const effectRoll = roll(state.rng, effect.chance);
        state.rng = effectRoll.state;
        if (!effectRoll.hit) continue;
      }
      let effectToApply = effect;
      if (ability.id === "golpe-iluminado"
        && effect.kind === "stat"
        && effect.stat === "imagination"
        && effect.turns === undefined
        && effect.rounds === undefined) {
        const gainedImagination = actor.effects
          .filter((active) =>
            active.kind === "stat"
            && active.stat === "imagination"
            && active.sourceId === ability.id,
          )
          .reduce((total, active) => total + (active.amount ?? 0), 0);
        const remainingGain = Math.max(0, 50 - gainedImagination);
        const amount = Math.min(effect.amount ?? 0, remainingGain);
        if (amount <= 0) continue;
        effectToApply = { ...effect, amount };
      }
      const applied = applyCombatEffect(state, actor, effectToApply, state.round, ability.id, ++state.effectSequence, actor.side, actor);
      if (applied) addEvent(state, "effect-applied", { targetId: actor.id, effect: applied.kind });
    }
    if (ability.id === "cavar-tunel" && hasPassive(actor, "caca-ao-tesouro")
      && actor.effects.some((effect) => effect.kind === "hidden")) {
      actor.charleyDepth = Math.min(3, (actor.charleyDepth ?? 0) + 1);
      const previousThreats = actor.effects.length;
      actor.effects = actor.effects.filter((effect) =>
        !(effect.kind === "threat" && effect.sourceId === "emergir"),
      );
      if (actor.effects.length !== previousThreats) {
        addEvent(state, "effect-ended", { combatantId: actor.id, effect: "threat" });
      }
    }
    if (ability.id === "danca-da-colmeia" && hasPassive(actor, "estoque-real")) {
      changeMeloraPollen(state, actor, 2);
    } else if (ability.id === "gerar-polen" && !ability.summon) {
      const owner = meloraOwnerFor(state, actor);
      if (owner) changeMeloraPollen(state, owner, 2);
    } else if (ability.id === "trabalho-operario") {
      const owner = meloraOwnerFor(state, actor);
      if (owner) {
        const target = state.combatants
          .filter((combatant) =>
            combatant.side === actor.side
            && alive(combatant)
            && combatant.hp / combatant.maxHp < 0.75,
          )
          .sort((left, right) =>
            (right.maxHp - right.hp) - (left.maxHp - left.hp),
          )[0];
        if (target && (owner.meloraPollen ?? 0) >= 1) {
          changeMeloraPollen(state, owner, -1);
          heal(state, target, fieldStat(state, owner, "imagination"), owner);
        } else {
          changeMeloraPollen(state, owner, 1);
        }
      }
    }
    if (ability.consumeActorEffect) {
      const previousLength = actor.effects.length;
      actor.effects = actor.effects.filter((effect) => effect.kind !== ability.consumeActorEffect);
      if (actor.effects.length !== previousLength) {
        addEvent(state, "effect-ended", { combatantId: actor.id, effect: ability.consumeActorEffect });
      }
    }
    if (ability.power === undefined
      && ability.id !== "cavar-tunel"
      && hasEquipment(actor, "coador-pano")) {
      const applied = applyEffect(
        actor,
        { kind: "stat", stat: "imagination", amount: 10, turns: 2 },
        state.round,
        "equipment-coador-pano",
        ++state.effectSequence,
      );
      if (applied) {
        addEvent(state, "effect-applied", { targetId: actor.id, effect: "stat" });
        addEvent(state, "passive-triggered", {
          combatantId: actor.id,
          passiveId: "equipment-coador-pano",
        });
      }
    }
    if (ability.selfDamageFraction) {
      const selfDamage = actor.maxHp * ability.selfDamageFraction;
      applyDefenses(state, actor, selfDamage);
      addEvent(state, "damage", {
        attackerId: actor.id,
        targetId: actor.id,
        abilityId: ability.id,
        amount: selfDamage,
        critical: false,
      });
    }
    applyFieldEffect(state, ability);
    addSummonedCombatants(state, actor, ability);
    addEvent(state, "ability-used", { combatantId: actor.id, abilityId: ability.id, targetId: action.targetId });
    if (ability.id === "dar-parte") {
      const sacrificed = actor.maxHp * 0.2;
      actor.hp -= sacrificed;
      addEvent(state, "damage", {
        attackerId: actor.id,
        targetId: actor.id,
        abilityId: ability.id,
        amount: sacrificed,
        critical: false,
        power: "physical",
      });
    }
    if (ability.id === "sopro-vazio-chefe" && hasPassive(actor, "siege-void-proof")) {
      state.proof += 1;
      addEvent(state, "proof-increased", {
        amount: state.proof,
        sourceId: "siege-void-proof",
        delta: 1,
      });
      if (hasPassive(actor, "siege-proof-defense")) {
        const applied = applyEffect(
          actor,
          { kind: "stat", stat: "defense", amount: 5 },
          state.round,
          `siege-proof-defense-${state.proof}`,
        );
        if (applied) addEvent(state, "effect-applied", { targetId: actor.id, effect: "stat" });
      }
    }
    const alliedBards = state.combatants.filter((combatant) =>
      combatant.side === actor.side && alive(combatant) && combatant.combatClass === "Bardo",
    );
    if (actor.combatClass === "Bardo"
      && ability.power === undefined
      && alliedBards.length >= 3
      && alliedBards.some((combatant) => hasPassive(combatant, "uma-banda-grandiosa"))) {
      const allies = state.combatants.filter((combatant) => combatant.side === actor.side && alive(combatant));
      const random = nextRandom(state.rng);
      state.rng = random.state;
      const recipient = allies[Math.floor(random.value * allies.length)];
      if (recipient) {
        recipient.pa += 3;
        addEvent(state, "pa-gained", { targetId: recipient.id, amount: 3, sourceId: "uma-banda-grandiosa" });
      }
      for (const bard of alliedBards.filter((combatant) => hasPassive(combatant, "uma-banda-grandiosa"))) {
        addEvent(state, "passive-triggered", {
          combatantId: bard.id,
          passiveId: "uma-banda-grandiosa",
        });
      }
      for (const ally of allies) {
        const applied = applyEffect(ally, { kind: "stun-immunity" }, state.round, "uma-banda-grandiosa-trigger");
        if (applied) addEvent(state, "effect-applied", { targetId: ally.id, effect: applied.kind });
      }
      addEvent(state, "passive-triggered", {
        combatantId: actor.id,
        passiveId: "uma-banda-grandiosa",
      });
    }
    if (furyToSpend > 0) changeFury(state, actor, -furyToSpend, ability.id);
    if (rhythmToSpend > 0) {
      changeRhythm(state, actor, -rhythmToSpend);
      addEvent(state, "passive-triggered", {
        combatantId: actor.id,
        passiveId: "equipment-chapeu-aniversario",
      });
    }
    if (selectedAbility.id === "golpe-vento"
      && isPip(actor)
      && hasEquipment(actor, "trofeu-torneio")) {
      changeFury(state, actor, 2, "equipment-trofeu-torneio");
    }
    if (ability.passTurn) {
      addEvent(state, "turn-passed", { combatantId: actor.id });
      onAllyPassed(state, actor);
    }
    if (ability.power && !selectedAbility.copyLastAbility) {
      state.lastAbility = { ...ability };
    }
  }

  const supportAction = action.kind === "ability"
    && actionAbility !== undefined
    && actionAbility.power === undefined
    && (actionAbility.target === "ally"
      || actionAbility.target === "allies"
      || (actionAbility.target === "any" && actionAbility.allyTargetEffect !== undefined));
  if (supportAction && hasPassive(actor, "acao-suporte")) {
    const pa = Math.min(8, Math.floor(fieldStat(state, actor, "imagination") * 0.1));
    if (pa > 0) {
      actor.pa += pa;
      addEvent(state, "pa-gained", { targetId: actor.id, amount: pa, sourceId: "acao-suporte" });
    }
    addEvent(state, "passive-triggered", { combatantId: actor.id, passiveId: "acao-suporte" });
  }
  if (!passesTurn && !forcedStunnedPass) advancePlague(state, actor);
  const preserveHidden = passesTurn
    || (action.kind === "ability"
      && action.abilityId === "cavar-tunel"
      && actorStartedHidden
      && hasPassive(actor, "caca-ao-tesouro"));
  endOfActorAction(state, actor, effectsAtActionStart, preserveHidden);
  if (passesTurn && isPip(actor) && hasEquipment(actor, "chapeu-fantasia")) {
    changeHeat(state, actor, -2);
  }
  if (actor.combatClass === "Bardo") {
    for (const pip of state.combatants.filter((combatant) =>
      alive(combatant)
      && combatant.id !== actor.id
      && isPip(combatant)
      && hasEquipment(combatant, "chapeu-aniversario"),
    )) {
      changeRhythm(state, pip, 1);
    }
  }
  if (action.kind === "ability" && actionAbility?.power) {
    const ratKing = state.combatants.find((combatant) =>
      combatant.side === actor.side
      && alive(combatant)
      && hasPassive(combatant, "siege-rat-gives-pa"),
    );
    if (ratKing && ratKing.id !== actor.id) {
      ratKing.pa += 1;
      addEvent(state, "pa-gained", { targetId: ratKing.id, amount: 1, sourceId: "siege-rat-gives-pa" });
    }
  }
  if (actor.hp > 0 && actor.hp / actor.maxHp < 0.5) {
    const beast = state.combatants.find((combatant) =>
      combatant.side !== actor.side
      && alive(combatant)
      && hasPassive(combatant, "siege-below-half-pa"),
    );
    if (beast) {
      beast.pa += 1;
      addEvent(state, "pa-gained", { targetId: beast.id, amount: 1, sourceId: "siege-below-half-pa" });
    }
  }

  refreshThreatPassives(state);
  if (state.winner !== null) return state;

  const canResumeAfterHazard = !forcedStunnedPass
    && (actionAbility?.passTurn !== true || resolvingPendingAttack)
    && action.kind !== "item"
    && (actor.pa >= 10 || (!passesTurn && canUseExtraFlask(actor)));
  const hazardHasPriority = prioritizeHazardsAfterMiss(
    state,
    actor,
    immediateHazardTurnIds,
    canResumeAfterHazard,
  );
  if (!hazardHasPriority
    && !forcedStunnedPass
    && (actionAbility?.passTurn !== true || resolvingPendingAttack)
    && action.kind !== "item"
    && actor.pa >= 10
    && state.queue[state.queueIndex] === actor.id) {
    state.activeId = actor.id;
  } else if (!hazardHasPriority
    && !passesTurn
    && canUseExtraFlask(actor)
    && state.queue[state.queueIndex] === actor.id) {
    state.activeId = actor.id;
  } else {
    state.queueIndex += 1;
    while (state.queueIndex < state.queue.length && !alive(getCombatant(state, state.queue[state.queueIndex]))) {
      state.queueIndex += 1;
    }
    state.activeId = state.queue[state.queueIndex] ?? null;
  }

  if (!state.activeId) {
    state.phase = "round-start";
  } else {
    resolveProphecy(state);
  }
  return state;
}
