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
  it("keeps the corruption visor mark and bonuses indefinitely through status neutralization", () => {
    const state = battleWith(
      combatant("wearer", "a", {
        passives: ["equipment-olhos-serpente"],
        attack: 30,
        imagination: 30,
      }),
      combatant("enemy", "b"),
    );
    const wearer = state.combatants[0]!;
    const visorEffects = () => wearer.effects.filter(
      (effect) => effect.sourceId === "equipment-olhos-serpente",
    );

    expect(visorEffects()).toHaveLength(3);
    expect(visorEffects().every((effect) => effect.turnsLeft === undefined
      && effect.roundsLeft === undefined)).toBe(true);
    expect(stat(wearer, "attack")).toBe(50);
    expect(stat(wearer, "imagination")).toBe(50);

    wearer.neutralizeStatusModsAfterNextAction = true;
    wearer.pa = 10;
    state.activeId = wearer.id;
    state.queue = [wearer.id];
    state.queueIndex = 0;
    applyAction(state, { combatantId: wearer.id, kind: "pass" });
    for (let round = 0; round < 3; round += 1) startRound(state);

    expect(visorEffects()).toHaveLength(3);
    expect(stat(wearer, "attack")).toBe(50);
    expect(stat(wearer, "imagination")).toBe(50);
  });

  it("clears the corruption visor mark when its wearer receives healing", () => {
    const state = startRound(createBattle({
      seed: 817,
      combatants: [
        combatant("wearer", "a", {
          hp: 400,
          passives: ["equipment-olhos-serpente"],
        }),
        combatant("healer", "a", {
          abilities: [{
            id: "healing-touch",
            name: "Healing Touch",
            target: "ally",
            heal: { flat: 10 },
          }],
        }),
        combatant("enemy", "b"),
      ],
    }));
    const wearer = state.combatants[0]!;
    const healer = state.combatants[1]!;
    healer.pa = 10;
    state.activeId = healer.id;
    state.queue = [healer.id];
    state.queueIndex = 0;

    applyAction(state, {
      combatantId: healer.id,
      kind: "ability",
      abilityId: "healing-touch",
      targetId: wearer.id,
    });

    expect(wearer.effects.some((effect) => effect.sourceId === "equipment-olhos-serpente")).toBe(false);
    expect(stat(wearer, "attack")).toBe(wearer.base.attack);
    expect(stat(wearer, "imagination")).toBe(wearer.base.imagination);
  });

  it("clears the corruption visor mark when the Serpent's Kiss consumes it", () => {
    const state = battleWith(
      combatant("serpent", "a", {
        abilities: [{
          id: "beijo-judas",
          name: "Beijo de Judas",
          target: "any",
          targetMustHaveEffect: "serpent-mark",
          consumeTargetEffect: "serpent-mark",
        }],
      }),
      combatant("wearer", "b", { passives: ["equipment-olhos-serpente"] }),
    );
    const serpent = state.combatants[0]!;
    const wearer = state.combatants[1]!;
    serpent.pa = 10;
    state.activeId = serpent.id;
    state.queue = [serpent.id];
    state.queueIndex = 0;

    applyAction(state, {
      combatantId: serpent.id,
      kind: "ability",
      abilityId: "beijo-judas",
      targetId: wearer.id,
    });

    expect(wearer.effects.some((effect) => effect.sourceId === "equipment-olhos-serpente")).toBe(false);
  });

  it("does not let fruit replacement or Condenação remove the visor's mark", () => {
    const state = startRound(createBattle({
      seed: 817,
      combatants: [
        combatant("serpent", "a", {
          abilities: [
            {
              id: "fruto-tentacao",
              name: "Fruto da Tentação",
              target: "any",
              effects: [
                { kind: "serpent-mark" },
                { kind: "stat", stat: "attack", amount: 20 },
                { kind: "stat", stat: "imagination", amount: 20 },
              ],
            },
            {
              id: "condenacao",
              name: "Condenação",
              target: "enemies",
              power: "imaginary",
              multiplier: 0.5,
              condemnation: true,
            },
          ],
        }),
        combatant("wearer", "b", { passives: ["equipment-olhos-serpente"] }),
        combatant("old-mark", "b"),
        combatant("newer-mark", "b"),
        combatant("new-target", "b"),
      ],
    }));
    const serpent = state.combatants[0]!;
    const wearer = state.combatants[1]!;
    state.combatants[2]!.effects.push({
      id: "old-mark",
      kind: "serpent-mark",
      sourceId: "fruto-tentacao",
      sequence: 1,
    });
    state.combatants[3]!.effects.push({
      id: "newer-mark",
      kind: "serpent-mark",
      sourceId: "fruto-tentacao",
      sequence: 2,
    });
    serpent.pa = 30;
    state.activeId = serpent.id;
    state.queue = [serpent.id];
    state.queueIndex = 0;

    applyAction(state, {
      combatantId: serpent.id,
      kind: "ability",
      abilityId: "fruto-tentacao",
      targetId: wearer.id,
    });
    expect(wearer.effects.some((effect) => effect.sourceId === "equipment-olhos-serpente")).toBe(true);
    expect(stat(wearer, "attack")).toBe(wearer.base.attack + 20);
    expect(stat(wearer, "imagination")).toBe(wearer.base.imagination + 20);

    serpent.pa = 20;
    state.activeId = serpent.id;
    state.queue = [serpent.id];
    state.queueIndex = 0;
    applyAction(state, {
      combatantId: serpent.id,
      kind: "ability",
      abilityId: "fruto-tentacao",
      targetId: "new-target",
    });
    expect(state.combatants[2]!.effects.some((effect) => effect.kind === "serpent-mark")).toBe(false);
    expect(state.combatants[3]!.effects.some((effect) => effect.kind === "serpent-mark")).toBe(true);
    expect(state.combatants[4]!.effects.some((effect) => effect.kind === "serpent-mark")).toBe(true);
    expect(wearer.effects.some((effect) => effect.sourceId === "equipment-olhos-serpente")).toBe(true);

    serpent.pa = 10;
    state.activeId = serpent.id;
    state.queue = [serpent.id];
    state.queueIndex = 0;
    applyAction(state, { combatantId: serpent.id, kind: "ability", abilityId: "condenacao" });

    expect(wearer.effects.some((effect) => effect.sourceId === "equipment-olhos-serpente")).toBe(true);
  });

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
