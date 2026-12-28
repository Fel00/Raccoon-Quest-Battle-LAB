import { describe, expect, it } from "vitest";
import { pipVariations } from "../packages/game-data/src/catalog.js";
import {
  applyAction,
  createBattle,
  startRound,
  stat,
  type CombatantSetup,
} from "../packages/combat-engine/src/index.js";
import { toCombatAbility } from "../packages/combat-engine/src/catalogAdapter.js";

function pipSetup(
  variationId: string,
  hatId: string,
  overrides: Partial<CombatantSetup> = {},
): CombatantSetup {
  const variation = pipVariations.find(({ id }) => id === variationId);
  if (!variation) throw new Error(`Missing test Pip variation: ${variationId}`);
  return {
    id: "pip",
    spriteId: variation.id,
    name: variation.name,
    side: "a",
    combatClass: variation.class,
    maxHp: variation.stats.hp,
    attack: variation.stats.attack,
    imagination: variation.stats.imagination,
    defense: variation.stats.defense,
    speed: variation.stats.speed,
    precision: 100,
    critRate: 0,
    abilities: variation.abilities.flatMap((ability) => {
      const combatAbility = toCombatAbility(ability);
      return combatAbility ? [combatAbility] : [];
    }),
    passives: [
      ...variation.abilities
        .filter((ability) => ability.kind === "passive")
        .map((ability) => ability.id),
      `equipment-${hatId}`,
    ],
    ...overrides,
  };
}

function unit(
  id: string,
  side: "a" | "b",
  overrides: Partial<CombatantSetup> = {},
): CombatantSetup {
  return {
    id,
    name: id,
    side,
    maxHp: 1000,
    attack: 30,
    imagination: 20,
    defense: 0,
    speed: side === "a" ? 4 : 2,
    abilities: [],
    ...overrides,
  };
}

function activate(state: ReturnType<typeof startRound>, combatantId: string): void {
  const combatant = state.combatants.find(({ id }) => id === combatantId);
  if (!combatant) throw new Error(`Missing test combatant: ${combatantId}`);
  combatant.pa = 10;
  state.phase = "awaiting";
  state.queue = [combatantId];
  state.queueIndex = 0;
  state.activeId = combatantId;
}

function battle(...combatants: CombatantSetup[]) {
  return startRound(createBattle({ seed: 71, combatants }));
}

describe("Tier 3 hats and Raider of Tombs", () => {
  it("uses Fedora's defense-ignoring bonus and Raider's conditional whip hit", () => {
    const state = battle(
      pipSetup("pip-raider", "fedora-rasgado"),
      unit("full-health", "b", { maxHp: 500, hp: 500, defense: 100 }),
      unit("wounded", "b", { maxHp: 1000, hp: 490 }),
    );
    const pip = state.combatants.find(({ id }) => id === "pip")!;
    pip.base.critRate = 0;

    activate(state, "pip");
    applyAction(state, {
      combatantId: "pip",
      kind: "ability",
      abilityId: "chicote-explorador",
      targetId: "full-health",
    });
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "damage",
      attackerId: "pip",
      targetId: "full-health",
      amount: 61.25,
    }));

    activate(state, "pip");
    applyAction(state, {
      combatantId: "pip",
      kind: "ability",
      abilityId: "chicote-explorador",
      targetId: "wounded",
    });
    expect(state.events.filter((event) =>
      event.type === "damage" && event.attackerId === "pip" && event.targetId === "wounded",
    ).map((event) => event.amount)).toEqual([62.5, 50]);
  });

  it("awards Saqueador Implacável on a knockout", () => {
    const state = battle(
      pipSetup("pip-raider", "fedora-rasgado"),
      unit("enemy", "b", { maxHp: 50, hp: 20 }),
    );
    const pip = state.combatants.find(({ id }) => id === "pip")!;
    pip.base.critRate = 0;
    activate(state, "pip");

    applyAction(state, {
      combatantId: pip.id,
      kind: "ability",
      abilityId: "chicote-explorador",
      targetId: "enemy",
    });

    expect(pip.pa).toBe(3);
    expect(pip.effects).toContainEqual(expect.objectContaining({
      kind: "stat",
      stat: "attack",
      amount: 10,
      turnsLeft: 3,
      sourceId: "saqueador-implacavel",
    }));
  });

  it("adds Tesouro Amaldiçoado's imaginary hit only against a debuffed target", () => {
    const state = battle(
      pipSetup("pip-raider", "fedora-rasgado"),
      unit("debuffed", "b", {
        hp: 490,
        startingEffects: [{ kind: "bleed", turns: 2 }],
      }),
      unit("clean", "b", { hp: 490 }),
    );
    const pip = state.combatants.find(({ id }) => id === "pip")!;
    pip.base.critRate = 0;

    activate(state, "pip");
    applyAction(state, {
      combatantId: "pip",
      kind: "ability",
      abilityId: "tesouro-amaldicoado",
      targetId: "debuffed",
    });
    expect(state.events.filter((event) =>
      event.type === "damage" && event.attackerId === "pip" && event.targetId === "debuffed",
    ).map((event) => event.amount)).toEqual([37.5, 100]);

    activate(state, "pip");
    applyAction(state, {
      combatantId: "pip",
      kind: "ability",
      abilityId: "tesouro-amaldicoado",
      targetId: "clean",
    });
    expect(state.events.filter((event) =>
      event.type === "damage" && event.attackerId === "pip" && event.targetId === "clean",
    )).toHaveLength(1);
  });

  it("caps Armadilha Ancestral at two and triggers both against an attacking enemy", () => {
    const pip = pipSetup("pip-raider", "fedora-rasgado");
    const attacker = unit("attacker", "b", {
      abilities: [{
        id: "attack-ally",
        name: "Attack",
        target: "enemy",
        power: "physical",
        multiplier: 1,
      }],
    });
    const state = battle(pip, attacker, unit("ally", "a"));
    activate(state, "pip");
    for (let index = 0; index < 2; index += 1) {
      applyAction(state, {
        combatantId: "pip",
        kind: "ability",
        abilityId: "armadilha-ancestral",
      });
      activate(state, "pip");
    }
    const traps = state.combatants.filter((combatant) =>
      combatant.passives.includes("raider-trap") && combatant.alive,
    );
    expect(traps).toHaveLength(2);
    expect(traps.every((trap) => trap.effects.some((effect) => effect.kind === "hidden"))).toBe(true);

    activate(state, "attacker");
    applyAction(state, {
      combatantId: "attacker",
      kind: "ability",
      abilityId: "attack-ally",
      targetId: "ally",
    });

    expect(state.events.filter((event) =>
      event.type === "damage" && event.abilityId === "armadilha-ancestral",
    )).toHaveLength(2);
    expect(traps.every((trap) => !trap.alive)).toBe(true);
  });
});

describe("class-specific Tier 3 passives", () => {
  it("spends five Fury to double Sequência de golpes sérios damage", () => {
    const state = battle(
      pipSetup("pip-trash-knight", "trofeu-torneio", {
        startingEffects: [{ kind: "fury", amount: 5 }],
      }),
      unit("enemy", "b"),
    );
    activate(state, "pip");

    applyAction(state, {
      combatantId: "pip",
      kind: "ability",
      abilityId: "sequencia-golpes",
      targetId: "enemy",
    });

    const hits = state.events.filter((event) =>
      event.type === "damage" && event.attackerId === "pip" && event.abilityId === "sequencia-golpes",
    );
    expect(hits.reduce((sum, event) => sum + Number(event.amount), 0)).toBe(200);
    expect(state.combatants[0]!.effects.some((effect) => effect.kind === "fury")).toBe(false);
  });

  it("builds Pip's Fury from damage and an ally's defeat, and spends it on Alta proteção", () => {
    const attacker = unit("attacker", "b", {
      abilities: [{
        id: "attack-ally",
        name: "Attack",
        target: "enemy",
        power: "physical",
        multiplier: 1,
      }],
    });
    const pip = pipSetup("pip-trash-knight", "trofeu-torneio", { hp: 500 });
    const state = battle(pip, attacker, unit("ally", "a", { maxHp: 20, hp: 20 }));

    activate(state, "attacker");
    applyAction(state, {
      combatantId: "attacker",
      kind: "ability",
      abilityId: "attack-ally",
      targetId: "pip",
    });
    expect(state.combatants[0]!.effects).toContainEqual(expect.objectContaining({ kind: "fury", amount: 1 }));

    activate(state, "attacker");
    applyAction(state, {
      combatantId: "attacker",
      kind: "ability",
      abilityId: "attack-ally",
      targetId: "ally",
    });
    expect(state.combatants[0]!.effects).toContainEqual(expect.objectContaining({ kind: "fury", amount: 6 }));

    const pipState = state.combatants[0]!;
    pipState.effects.find((effect) => effect.kind === "fury")!.amount = 5;
    activate(state, "pip");
    applyAction(state, {
      combatantId: "pip",
      kind: "ability",
      abilityId: "alta-protecao",
    });
    expect(pipState.hp).toBe(616);
    expect(pipState.effects.some((effect) => effect.kind === "fury")).toBe(false);
  });

  it("gives non-Pip Trophy wearers Attack while threatened and +30 Imagination to full-health mages", () => {
    const threatenedWarrior = unit("warrior", "a", {
      combatClass: "Guerreiro",
      passives: ["equipment-trofeu-torneio"],
      startingEffects: [{ kind: "threat", turns: 2 }],
    });
    const attacker = unit("attacker", "b", {
      abilities: [{
        id: "hit",
        name: "Hit",
        target: "enemy",
        power: "physical",
        multiplier: 1,
        hits: 2,
      }],
    });
    const threatState = battle(threatenedWarrior, attacker);
    activate(threatState, "attacker");
    applyAction(threatState, {
      combatantId: "attacker",
      kind: "ability",
      abilityId: "hit",
      targetId: "warrior",
    });
    expect(stat(threatState.combatants[0]!, "attack")).toBe(60);
    expect(threatState.combatants[0]!.effects.find((effect) =>
      effect.kind === "stat" && effect.sourceId === "equipment-trofeu-torneio",
    )?.amount).toBe(30);

    const mage = unit("mage", "a", {
      combatClass: "Mago",
      passives: ["equipment-chapeu-fantasia"],
      imagination: 50,
    });
    const mageState = battle(mage, unit("enemy", "b"));
    const mageStateCombatant = mageState.combatants[0]!;
    expect(stat(mageStateCombatant, "imagination")).toBe(80);
    mageStateCombatant.hp -= 1;
    expect(stat(mageStateCombatant, "imagination")).toBe(50);
  });

  it("removes Old Sage's failed-critical stun and applies the Skull Mask's Rogue trigger", () => {
    const pip = pipSetup("pip-old-sage", "chapeu-fantasia");
    const protectedTarget = unit("protected-target", "b", {
      startingEffects: [{ kind: "critical-immunity" }],
    });
    const pipState = battle(pip, protectedTarget);
    activate(pipState, "pip");
    applyAction(pipState, {
      combatantId: "pip",
      kind: "ability",
      abilityId: "explosao-instavel",
      targetId: "protected-target",
    });
    expect(pipState.combatants[0]!.effects.some((effect) => effect.kind === "stun")).toBe(false);

    const wearer = unit("mask-wearer", "a", {
      combatClass: "Ladino",
      passives: ["equipment-mascara-caveira"],
      abilities: [{
        id: "hide",
        name: "Hide",
        target: "self",
        selfEffects: [{ kind: "hidden", turns: 1 }],
      }],
    });
    const hiddenRogues = [
      "hidden-rogue-1",
      "hidden-rogue-2",
      "hidden-rogue-3",
      "hidden-rogue-4",
    ].map((id) =>
      unit(id, "a", {
        combatClass: "Ladino",
        abilities: [{
          id: "hide",
          name: "Hide",
          target: "self",
          selfEffects: [{ kind: "hidden", turns: 1 }],
        }],
      }),
    );
    const maskState = battle(wearer, ...hiddenRogues, unit("enemy", "b"));
    for (const [index, rogue] of hiddenRogues.slice(0, 3).entries()) {
      activate(maskState, rogue.id);
      applyAction(maskState, { combatantId: rogue.id, kind: "ability", abilityId: "hide" });
      expect(stat(maskState.combatants[0]!, "attack")).toBe(30 + (index + 1) * 10);
    }
    expect(maskState.combatants[0]!.effects.find((effect) =>
      effect.kind === "stat" && effect.sourceId === "equipment-mascara-caveira",
    )?.amount).toBe(30);

    activate(maskState, "mask-wearer");
    applyAction(maskState, { combatantId: "mask-wearer", kind: "ability", abilityId: "hide" });
    expect(stat(maskState.combatants[0]!, "attack")).toBe(30);
    expect(maskState.combatants[0]!.effects.some((effect) =>
      effect.sourceId === "equipment-mascara-caveira",
    )).toBe(false);

    const hiddenAlly = hiddenRogues[3]!;
    activate(maskState, hiddenAlly.id);
    applyAction(maskState, { combatantId: hiddenAlly.id, kind: "ability", abilityId: "hide" });
    expect(stat(maskState.combatants[0]!, "attack")).toBe(30);
    expect(maskState.combatants[0]!.effects.some((effect) =>
      effect.sourceId === "equipment-mascara-caveira",
    )).toBe(false);
  });

  it("copies an opponent's form and active skills, then returns to Justiceiro after direct damage", () => {
    const target = unit("bartholomew", "b", {
      spriteId: "bartholomew",
      name: "Bartholomew",
      combatClass: "Bardo",
      passives: ["identidade-secreta"],
      abilities: [{
        id: "bartholomew-strike",
        name: "Strike",
        target: "enemy",
        power: "physical",
        multiplier: 1,
      }],
    });
    const state = battle(
      pipSetup("pip-fool", "mascara-caveira"),
      target,
    );
    activate(state, "pip");

    applyAction(state, {
      combatantId: "pip",
      kind: "ability",
      abilityId: "roubo-taticas",
      targetId: "bartholomew",
    });

    const pip = state.combatants.find(({ id }) => id === "pip")!;
    expect(pip.spriteId).toBe("bartholomew");
    expect(pip.abilities.map(({ id }) => id)).toContain("bartholomew-strike");
    expect(pip.borrowedPassives).toContain("identidade-secreta");
    pip.effects = pip.effects.filter((effect) => effect.kind !== "hidden");

    activate(state, "bartholomew");
    applyAction(state, {
      combatantId: "bartholomew",
      kind: "ability",
      abilityId: "bartholomew-strike",
      targetId: "pip",
    });

    expect(pip.spriteId).toBe("pip-justiceiro");
    expect(pip.abilities.map(({ id }) => id)).toContain("roubo-taticas");
    expect(pip.borrowedPassives).toContain("identidade-secreta");
  });

  it("stacks Old Sage heat, grants critical chance, and stuns at eleven", () => {
    const state = battle(
      pipSetup("pip-old-sage", "chapeu-fantasia", {
        critRate: 100,
        startingEffects: [{
          kind: "heat",
          amount: 10,
          sourceId: "equipment-chapeu-fantasia",
        }],
      }),
      unit("enemy", "b"),
    );
    activate(state, "pip");

    applyAction(state, {
      combatantId: "pip",
      kind: "ability",
      abilityId: "bola-de-fogo",
      targetId: "enemy",
    });

    const pip = state.combatants.find(({ id }) => id === "pip")!;
    expect(pip.effects).toContainEqual(expect.objectContaining({ kind: "heat", amount: 11 }));
    expect(pip.effects).toContainEqual(expect.objectContaining({ kind: "stun", turnsLeft: 3 }));
    expect(stat(pip, "critRate")).toBe(150);
  });

  it("uses Rhythm for defense reduction and gives other Bard wearers speed after healing", () => {
    const pip = pipSetup("pip-melodies", "chapeu-aniversario");
    const otherBard = unit("other-bard", "a", {
      combatClass: "Bardo",
      abilities: [{ id: "bard-pass", name: "Pass", target: "self", passTurn: true }],
    });
    const state = battle(pip, otherBard, unit("enemy", "b"));

    activate(state, "other-bard");
    applyAction(state, { combatantId: "other-bard", kind: "pass" });
    const rhythm = state.combatants[0]!.effects.find((effect) => effect.kind === "rhythm");
    expect(rhythm?.amount).toBe(1);

    activate(state, "pip");
    applyAction(state, {
      combatantId: "pip",
      kind: "ability",
      abilityId: "mudanca-ritmo",
    });
    expect(state.combatants.find(({ id }) => id === "enemy")!.effects).toContainEqual(
      expect.objectContaining({ kind: "stat", stat: "defense", amount: -3, turnsLeft: 2 }),
    );
    expect(state.combatants[0]!.effects.some((effect) => effect.kind === "rhythm")).toBe(false);

    const healer = unit("healer", "a", {
      combatClass: "Bardo",
      speed: 4,
      passives: ["equipment-chapeu-aniversario"],
      abilities: [{
        id: "heal-ally",
        name: "Heal",
        target: "ally",
        heal: { flat: 10 },
      }],
    });
    const ally = unit("wounded-ally", "a", { hp: 100 });
    const healState = battle(healer, ally, unit("enemy", "b"));
    activate(healState, "healer");
    applyAction(healState, {
      combatantId: "healer",
      kind: "ability",
      abilityId: "heal-ally",
      targetId: "wounded-ally",
    });
    expect(stat(healState.combatants[0]!, "speed")).toBe(6);
  });
});
