import { describe, expect, it } from "vitest";
import {
  applyAction,
  createBattle,
  getProofSources,
  startRound,
  stat,
  type CombatantSetup,
} from "../packages/combat-engine/src/index.js";

function battleWith(player: CombatantSetup, opponent: CombatantSetup) {
  return startRound(createBattle({ seed: 817, combatants: [player, opponent] }));
}

function combatant(
  id: string,
  side: "a" | "b",
  overrides: Partial<CombatantSetup> = {},
): CombatantSetup {
  return {
    id,
    name: id,
    side,
    maxHp: 500,
    attack: 30,
    imagination: 30,
    defense: 20,
    speed: side === "a" ? 6 : 0,
    abilities: [],
    ...overrides,
  };
}

describe("equipment combat abilities", () => {
  it("uses the Manto do Arauto as one source of shared Prova", () => {
    const state = battleWith(
      combatant("bearer", "a", { passives: ["equipment-manto-arauto"] }),
      combatant("enemy", "b"),
    );
    expect(getProofSources(state)).toEqual([
      expect.objectContaining({
        combatant: expect.objectContaining({ id: "bearer" }),
        passiveIds: ["equipment-manto-arauto"],
      }),
    ]);

    applyAction(state, { combatantId: "bearer", kind: "pass" });
    startRound(state);

    expect(state.proof).toBe(1);
  });

  it("grants the Manto wearer five defense per proof, capped at thirty", () => {
    const state = battleWith(
      combatant("bearer", "a", { passives: ["equipment-manto-arauto"] }),
      combatant("enemy", "b"),
    );

    for (let proof = 0; proof < 6; proof += 1) startRound(state);
    expect(state.proof).toBe(6);
    expect(stat(state.combatants[0]!, "defense")).toBe(50);

    startRound(state);
    expect(state.proof).toBe(7);
    expect(stat(state.combatants[0]!, "defense")).toBe(50);
  });

  it("stops accumulating shared Prova when every source is knocked out", () => {
    const state = battleWith(
      combatant("bearer", "a", { passives: ["equipment-manto-arauto"] }),
      combatant("enemy", "b"),
    );
    const bearer = state.combatants[0]!;
    bearer.hp = 0;
    bearer.alive = false;

    startRound(state);

    expect(state.proof).toBe(0);
    expect(getProofSources(state)).toHaveLength(0);
  });

  it("transfers one debuff and enforces the mirror's two-round cooldown", () => {
    const state = battleWith(
      combatant("hero", "a", {
        abilities: [{
          id: "equip-espelho-mao",
          name: "Reflexo Invertido",
          target: "enemy",
          transferDebuff: true,
          cooldownRounds: 2,
        }],
      }),
      combatant("enemy", "b"),
    );
    const hero = state.combatants[0]!;
    const enemy = state.combatants[1]!;
    hero.effects.push({
      id: "slow",
      kind: "stat",
      stat: "speed",
      amount: -1,
      turnsLeft: 2,
    });

    applyAction(state, {
      combatantId: "hero",
      kind: "ability",
      abilityId: "equip-espelho-mao",
      targetId: "enemy",
    });

    expect(hero.effects.some((effect) => effect.id === "slow")).toBe(false);
    expect(enemy.effects).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "stat", stat: "speed", amount: -1, turnsLeft: 2 }),
    ]));
    expect(hero.abilityReadyRounds["equip-espelho-mao"]).toBe(3);

    hero.pa = 10;
    state.activeId = hero.id;
    expect(() => applyAction(state, {
      combatantId: hero.id,
      kind: "ability",
      abilityId: "equip-espelho-mao",
      targetId: enemy.id,
    })).toThrow("still on cooldown");
  });

  it("prevents Escondido while Aprisionar Passos is active", () => {
    const state = battleWith(
      combatant("hero", "a", {
        abilities: [{
          id: "chain",
          name: "Aprisionar Passos",
          cost: 5,
          target: "enemy",
          power: "physical",
          multiplier: 1,
          effects: [{ kind: "hidden-immunity", rounds: 2 }],
        }],
      }),
      combatant("enemy", "b", {
        abilities: [{
          id: "hide",
          name: "Hide",
          target: "self",
          selfEffects: [{ kind: "hidden", turns: 1 }],
        }],
      }),
    );
    const enemy = state.combatants[1]!;

    applyAction(state, {
      combatantId: "hero",
      kind: "ability",
      abilityId: "chain",
      targetId: enemy.id,
    });
    enemy.pa = 10;
    state.activeId = enemy.id;
    applyAction(state, { combatantId: enemy.id, kind: "ability", abilityId: "hide" });

    expect(enemy.effects.some((effect) => effect.kind === "hidden-immunity")).toBe(true);
    expect(enemy.effects.some((effect) => effect.kind === "hidden")).toBe(false);
  });

  it("cleanses Pip's stat reductions and bleeding when the motorcycle helmet grants Threat", () => {
    const state = battleWith(
      combatant("pip-trash-knight", "a", {
        spriteId: "pip-trash-knight",
        speed: 0,
        passives: ["equipment-capacete-moto"],
      }),
      combatant("enemy", "b", {
        speed: 6,
        abilities: [{
          id: "threaten",
          name: "Threaten",
          target: "enemy",
          effects: [{ kind: "threat", turns: 2 }],
        }],
      }),
    );
    const pip = state.combatants[0]!;
    pip.effects.push(
      { id: "weakened", kind: "stat", stat: "attack", amount: -20 },
      { id: "bleeding", kind: "bleed", turnsLeft: 2 },
    );

    applyAction(state, {
      combatantId: "enemy",
      kind: "ability",
      abilityId: "threaten",
      targetId: pip.id,
    });

    expect(pip.effects.some((effect) => effect.kind === "threat")).toBe(true);
    expect(pip.effects.some((effect) => effect.kind === "bleed")).toBe(false);
    expect(pip.effects.some((effect) => effect.kind === "stat" && (effect.amount ?? 0) < 0)).toBe(false);
  });

  it("builds the Fera Imortal attack bonus and PA when striking a bleeding opponent", () => {
    const state = battleWith(
      combatant("fighter", "a", {
        passives: ["equipment-pele-besta"],
        abilities: [{
          id: "hit",
          name: "Hit",
          target: "enemy",
          power: "physical",
          multiplier: 1,
        }],
      }),
      combatant("enemy", "b"),
    );
    const fighter = state.combatants[0]!;
    const enemy = state.combatants[1]!;
    enemy.effects.push({ id: "bleed", kind: "bleed", turnsLeft: 2 });

    applyAction(state, {
      combatantId: fighter.id,
      kind: "ability",
      abilityId: "hit",
      targetId: enemy.id,
    });

    expect(stat(fighter, "attack")).toBe(45);
    expect(fighter.pa).toBe(1);
  });

  it("uses the fast-food crown's lethal survival only once per battle", () => {
    const state = battleWith(
      combatant("owner", "a", {
        maxHp: 20,
        hp: 20,
        speed: 0,
        surviveLethalOnce: true,
      }),
      combatant("attacker", "b", {
        speed: 6,
        abilities: [{
          id: "finisher",
          name: "Finisher",
          target: "enemy",
          power: "physical",
          multiplier: 10,
          cannotMiss: true,
          canTargetHidden: true,
        }],
      }),
    );
    const owner = state.combatants[0]!;
    const attacker = state.combatants[1]!;

    applyAction(state, {
      combatantId: attacker.id,
      kind: "ability",
      abilityId: "finisher",
      targetId: owner.id,
    });
    expect(owner.hp).toBe(1);
    expect(owner.effects.some((effect) => effect.kind === "hidden" && effect.roundsLeft === 1)).toBe(true);

    attacker.pa = 10;
    state.activeId = attacker.id;
    applyAction(state, {
      combatantId: attacker.id,
      kind: "ability",
      abilityId: "finisher",
      targetId: owner.id,
    });

    expect(owner.hp).toBe(0);
    expect(owner.alive).toBe(false);
  });

  it("applies the King Beaver crown and Cartola's conditional combat stats", () => {
    const beaver = createBattle({
      seed: 82,
      combatants: [
        combatant("beaver", "a", {
          maxHp: 100,
          hp: 51,
          passives: ["equipment-elmo-rei-castor"],
        }),
        combatant("enemy", "b"),
      ],
    }).combatants[0]!;
    expect(stat(beaver, "attack")).toBe(50);
    beaver.hp = 50;
    expect(stat(beaver, "attack")).toBe(30);

    const cartola = createBattle({
      seed: 82,
      combatants: [
        combatant("wearer", "a", {
          speed: 5,
          passives: ["equipment-cartola-magico"],
        }),
        combatant("enemy", "b"),
      ],
    }).combatants[0]!;
    expect(stat(cartola, "critRate")).toBe(20);
  });
});
