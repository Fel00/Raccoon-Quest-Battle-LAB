import { describe, expect, it } from "vitest";
import {
  applyAction,
  availableSummonSlots,
  chooseEnemyAction,
  createBattle,
  defenseMultiplier,
  getProofSources,
  nextRandom,
  paGain,
  previewNextTurns,
  settleRound,
  stat,
  startRound,
  strikeDamage,
} from "../packages/combat-engine/src/index.js";

function setup(combatantOverrides: Record<string, unknown> = {}) {
  return {
    seed: 1234,
    combatants: [
      {
        id: "pip",
        name: "Pip",
        side: "a" as const,
        maxHp: 600,
        attack: 30,
        imagination: 40,
        defense: 30,
        speed: 6,
        precision: 100,
        critRate: 10,
        abilities: [
          {
            id: "hit",
            name: "Hit",
            target: "enemy" as const,
            power: "physical" as const,
            multiplier: 1,
          },
        ],
        ...combatantOverrides,
      },
      {
        id: "enemy",
        name: "Enemy",
        side: "b" as const,
        maxHp: 400,
        attack: 20,
        imagination: 20,
        defense: 20,
        speed: 2,
        precision: 100,
        critRate: 10,
        abilities: [],
      },
    ],
  };
}

describe("combat engine core", () => {
  it("gains speed plus four PA and requires ten to act", () => {
    expect(paGain(3)).toBe(7);
    expect(paGain(6)).toBe(10);
    expect(paGain(6.9)).toBe(10);

    const state = createBattle(setup({ speed: 6.9 }));
    expect(stat(state.combatants[0]!, "speed")).toBe(6);
  });

  it("gives a fast character repeated turns until its PA is below ten", () => {
    const state = startRound(createBattle(setup({ speed: 16 })));
    expect(state.queue).toEqual(["pip"]);
    expect(state.activeId).toBe("pip");

    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "hit", targetId: "enemy" });
    expect(state.activeId).toBe("pip");
  });

  it("adds summoned combatants dynamically and enforces their living limit", () => {
    const state = startRound(createBattle(setup({
      speed: 16,
      abilities: [{
        id: "call-helper",
        name: "Call helper",
        target: "none" as const,
        summon: {
          templates: [{
            id: "helper",
            name: "Helper",
            side: "a" as const,
            maxHp: 80,
            attack: 10,
            imagination: 0,
            defense: 5,
            speed: 3,
          }],
          maxAlive: 1,
        },
      }],
    })));

    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "call-helper" });

    const helper = state.combatants.find((combatant) => combatant.name === "Helper")!;
    expect(helper).toMatchObject({ side: "a", alive: true, summonSourceId: "pip:call-helper" });
    expect(state.activeId).toBe("pip");
    const pip = state.combatants.find((combatant) => combatant.id === "pip")!;
    const callAbility = pip.abilities.find((ability) => ability.id === "call-helper")!;
    expect(availableSummonSlots(state, pip, callAbility)).toBe(0);
    helper.alive = false;
    expect(availableSummonSlots(state, pip, callAbility)).toBe(1);
    helper.alive = true;
    expect(() => applyAction(state, {
      combatantId: "pip",
      kind: "ability",
      abilityId: "call-helper",
    })).toThrow("cannot summon any more combatants");
  });

  it("uses five gems for the base hit plus six extra hits and earns one coin per imaginary damage instance", () => {
    const state = createBattle({
      seed: 9,
      combatants: [
        {
          id: "corvus",
          spriteId: "corvus",
          name: "Corvus",
          side: "a",
          maxHp: 400,
          attack: 30,
          imagination: 60,
          defense: 30,
          speed: 16,
          passives: ["asa-invisivel-mercado"],
          marketGems: 5,
          abilities: [{
            id: "lanca-da-oferta",
            name: "Lança da Oferta",
            target: "enemy",
            power: "imaginary",
            multiplier: 1,
          }],
        },
        {
          id: "target",
          name: "Target",
          side: "b",
          maxHp: 5000,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
      ],
    });
    startRound(state);

    applyAction(state, {
      combatantId: "corvus",
      kind: "ability",
      abilityId: "lanca-da-oferta",
      targetId: "target",
    });

    const corvus = state.combatants.find((combatant) => combatant.id === "corvus")!;
    expect(state.events.filter((event) =>
      event.type === "damage" && event.abilityId === "lanca-da-oferta",
    )).toHaveLength(7);
    expect(state.events.filter((event) =>
      event.type === "damage" && event.abilityId === "lanca-da-oferta",
    ).map((event) => event.amount)).toEqual([60, 12, 12, 12, 12, 12, 12]);
    expect(corvus.marketGems).toBe(0);
    expect(corvus.marketCoins).toBe(7);
  });

  it("lets crowned Corvus spend fifty of each resource to hit every opponent with Offer Spear", () => {
    const state = createBattle({
      seed: 33,
      combatants: [
        {
          id: "corvus",
          spriteId: "corvus",
          name: "Corvus",
          side: "a",
          maxHp: 500,
          attack: 30,
          imagination: 10,
          defense: 30,
          speed: 16,
          precision: 100,
          critRate: 0,
          passives: ["asa-invisivel-mercado"],
          marketCrown: true,
          marketGems: 50,
          marketCoins: 50,
          abilities: [{
            id: "lanca-da-oferta",
            name: "Lança da Oferta",
            target: "enemy",
            power: "imaginary",
            multiplier: 1,
          }],
        },
        {
          id: "target-one",
          name: "Target One",
          side: "b",
          maxHp: 1000,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
        {
          id: "target-two",
          name: "Target Two",
          side: "b",
          maxHp: 1000,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
      ],
    });
    startRound(state);
    state.queue = ["corvus"];
    state.queueIndex = 0;
    state.activeId = "corvus";
    state.combatants[0]!.pa = 10;

    applyAction(state, {
      combatantId: "corvus",
      kind: "ability",
      abilityId: "lanca-da-oferta",
      targetId: "corvus",
    });

    const damage = state.events.filter((event) =>
      event.type === "damage" && event.abilityId === "lanca-da-oferta",
    );
    expect(damage).toHaveLength(2);
    expect(damage.map((event) => [event.targetId, event.amount])).toEqual([
      ["target-one", 40],
      ["target-two", 40],
    ]);
    expect(state.events.filter((event) =>
      event.type === "resource-spent" && event.combatantId === "corvus",
    )).toEqual(expect.arrayContaining([
      expect.objectContaining({ resource: "gemas-preciosas", amount: 50 }),
      expect.objectContaining({ resource: "moedas-valiosas", amount: 50 }),
    ]));
    expect(state.combatants[0]!.marketGems).toBe(0);
    expect(state.combatants[0]!.marketCoins).toBe(2);
  });

  it("does not allow crowned Offer Spear self-aim without fifty of each resource", () => {
    const state = createBattle({
      seed: 34,
      combatants: [
        {
          id: "corvus",
          spriteId: "corvus",
          name: "Corvus",
          side: "a",
          maxHp: 600,
          attack: 30,
          imagination: 10,
          defense: 30,
          speed: 16,
          passives: ["asa-invisivel-mercado"],
          marketCrown: true,
          marketGems: 50,
          marketCoins: 49,
          abilities: [{
            id: "lanca-da-oferta",
            name: "Lança da Oferta",
            target: "enemy",
            power: "imaginary",
            multiplier: 1,
          }],
        },
        {
          id: "target",
          name: "Target",
          side: "b",
          maxHp: 1000,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
      ],
    });
    startRound(state);
    const corvus = state.combatants[0]!;
    corvus.pa = 10;
    state.queue = ["corvus"];
    state.queueIndex = 0;
    state.activeId = "corvus";

    expect(() => applyAction(state, {
      combatantId: "corvus",
      kind: "ability",
      abilityId: "lanca-da-oferta",
      targetId: "corvus",
    })).toThrow("50 gems and 50 coins");
    expect(corvus.marketGems).toBe(50);
    expect(corvus.marketCoins).toBe(49);
    expect(corvus.pa).toBe(10);
  });

  it("keeps Corvus's gems when Offer Spear has an invalid target", () => {
    const state = createBattle({
      seed: 10,
      combatants: [
        {
          id: "corvus",
          spriteId: "corvus",
          name: "Corvus",
          side: "a",
          maxHp: 600,
          attack: 30,
          imagination: 60,
          defense: 30,
          speed: 16,
          passives: ["asa-invisivel-mercado"],
          marketGems: 5,
          abilities: [{
            id: "lanca-da-oferta",
            name: "Lança da Oferta",
            target: "enemy",
            power: "imaginary",
            multiplier: 1,
          }],
        },
        {
          id: "defeated-target",
          name: "Defeated target",
          side: "b",
          maxHp: 100,
          attack: 0,
          imagination: 0,
          defense: 0,
          speed: 1,
        },
      ],
    });
    startRound(state);
    const defeatedTarget = state.combatants.find((combatant) => combatant.id === "defeated-target")!;
    defeatedTarget.hp = 0;
    defeatedTarget.alive = false;

    expect(() => applyAction(state, {
      combatantId: "corvus",
      kind: "ability",
      abilityId: "lanca-da-oferta",
      targetId: "defeated-target",
    })).toThrow("Defeated combatants cannot be targeted.");
    expect(state.combatants.find((combatant) => combatant.id === "corvus")?.marketGems).toBe(5);
  });

  it("permanently doubles Corvus's listed stats when both resource stores reach one hundred", () => {
    const state = createBattle({
      seed: 13,
      combatants: [
        {
          id: "corvus",
          spriteId: "corvus",
          name: "Corvus",
          side: "a",
          maxHp: 600,
          attack: 30,
          imagination: 60,
          defense: 30,
          speed: 16,
          passives: ["asa-invisivel-mercado"],
          marketGems: 99,
          marketCoins: 99,
          abilities: [
            { id: "physical-hit", name: "Physical hit", target: "enemy", power: "physical", multiplier: 1 },
            { id: "imaginary-hit", name: "Imaginary hit", target: "enemy", power: "imaginary", multiplier: 1 },
          ],
        },
        {
          id: "target",
          name: "Target",
          side: "b",
          maxHp: 5000,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
      ],
    });
    startRound(state);
    applyAction(state, { combatantId: "corvus", kind: "ability", abilityId: "physical-hit", targetId: "target" });
    expect(state.combatants.find((combatant) => combatant.id === "corvus")).toMatchObject({
      marketGems: 100,
      marketCoins: 99,
      marketCrown: false,
    });
    applyAction(state, { combatantId: "corvus", kind: "ability", abilityId: "imaginary-hit", targetId: "target" });

    const corvus = state.combatants.find((combatant) => combatant.id === "corvus")!;
    expect(corvus).toMatchObject({
      marketGems: 100,
      marketCoins: 100,
      marketCrown: true,
      maxHp: 900,
      hp: 900,
      base: { attack: 45, imagination: 120, defense: 45, speed: 32 },
    });
  });

  it("adds 0.5x Corvus's Imagination and spends ten coins on three teamwide healing instances", () => {
    const state = createBattle({
      seed: 21,
      combatants: [
        {
          id: "corvus",
          spriteId: "corvus",
          name: "Corvus",
          side: "a",
          maxHp: 600,
          hp: 500,
          attack: 30,
          imagination: 60,
          defense: 30,
          speed: 16,
          passives: ["asa-invisivel-mercado"],
          marketCoins: 10,
          abilities: [{ id: "braco-da-demanda", name: "Braço da Demanda", target: "ally" }],
        },
        {
          id: "ally",
          name: "Ally",
          side: "a",
          maxHp: 200,
          hp: 100,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 1,
        },
        {
          id: "enemy",
          name: "Enemy",
          side: "b",
          maxHp: 5000,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
      ],
    });
    startRound(state);

    applyAction(state, {
      combatantId: "corvus",
      kind: "ability",
      abilityId: "braco-da-demanda",
      targetId: "ally",
    });

    const corvus = state.combatants.find((combatant) => combatant.id === "corvus")!;
    const ally = state.combatants.find((combatant) => combatant.id === "ally")!;
    expect(corvus.marketCoins).toBe(0);
    expect(corvus.hp).toBe(554);
    expect(ally.hp).toBe(154);
    expect(ally.effects).toContainEqual(expect.objectContaining({
      kind: "stat",
      stat: "imagination",
      amount: 30,
      turnsLeft: 2,
    }));
    expect(state.events.filter((event) => event.type === "healed")).toHaveLength(6);
  });

  it("spends ten coins to promote and heal Corvus's summons in eight instances", () => {
    const state = createBattle({
      seed: 22,
      combatants: [
        {
          id: "corvus",
          spriteId: "corvus",
          name: "Corvus",
          side: "a",
          maxHp: 600,
          attack: 30,
          imagination: 60,
          defense: 30,
          speed: 16,
          passives: ["asa-invisivel-mercado"],
          marketCoins: 20,
          abilities: [{ id: "braco-da-demanda", name: "Braço da Demanda", target: "ally" }],
        },
        {
          id: "manager",
          name: "Gerente Alado",
          side: "a",
          maxHp: 200,
          hp: 100,
          attack: 0,
          imagination: 0,
          defense: 0,
          speed: 5,
          summonOwnerId: "corvus",
        },
        {
          id: "enemy",
          name: "Enemy",
          side: "b",
          maxHp: 5000,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
      ],
    });
    startRound(state);

    for (let use = 0; use < 2; use += 1) {
      if (use > 0) {
        state.activeId = "corvus";
        state.combatants.find((combatant) => combatant.id === "corvus")!.pa = 10;
      }
      applyAction(state, {
        combatantId: "corvus",
        kind: "ability",
        abilityId: "braco-da-demanda",
        targetId: "manager",
      });
    }

    const manager = state.combatants.find((combatant) => combatant.id === "manager")!;
    expect(manager.base.speed).toBe(5);
    expect(manager.effects.filter((effect) =>
      effect.kind === "stat" && effect.sourceId === "corvus-promotion",
    )).toEqual([expect.objectContaining({ stat: "speed", amount: 6 })]);
    expect(manager.hp).toBe(196);
    expect(state.combatants.find((combatant) => combatant.id === "corvus")?.marketCoins).toBe(0);
    expect(state.events.filter((event) =>
      event.type === "healed" && event.targetId === "manager" && event.healerId === "corvus",
    )).toHaveLength(16);
    expect(state.events.filter((event) => event.type === "healed")).toHaveLength(16);
  });

  it("does not promote or specially heal Corvus's summon without ten coins", () => {
    const state = createBattle({
      seed: 23,
      combatants: [
        {
          id: "corvus",
          spriteId: "corvus",
          name: "Corvus",
          side: "a",
          maxHp: 600,
          attack: 30,
          imagination: 60,
          defense: 30,
          speed: 16,
          passives: ["asa-invisivel-mercado"],
          marketCoins: 9,
          abilities: [{ id: "braco-da-demanda", name: "Braço da Demanda", target: "ally" }],
        },
        {
          id: "manager",
          name: "Gerente Alado",
          side: "a",
          maxHp: 200,
          hp: 100,
          attack: 0,
          imagination: 0,
          defense: 0,
          speed: 5,
          summonOwnerId: "corvus",
        },
        {
          id: "enemy",
          name: "Enemy",
          side: "b",
          maxHp: 5000,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
      ],
    });
    startRound(state);

    applyAction(state, {
      combatantId: "corvus",
      kind: "ability",
      abilityId: "braco-da-demanda",
      targetId: "manager",
    });

    const manager = state.combatants.find((combatant) => combatant.id === "manager")!;
    expect(manager.hp).toBe(100);
    expect(manager.effects.some((effect) => effect.sourceId === "corvus-promotion")).toBe(false);
    expect(state.events.some((event) => event.type === "healed" && event.targetId === "manager")).toBe(false);
    expect(state.combatants.find((combatant) => combatant.id === "corvus")?.marketCoins).toBe(9);
  });

  it("summons one of each Corvus employee, caps each at two, and preserves their exact owner", () => {
    const state = createBattle({
      seed: 34,
      combatants: [
        {
          id: "corvus",
          spriteId: "corvus",
          name: "Corvus",
          side: "a",
          maxHp: 600,
          attack: 30,
          imagination: 60,
          defense: 30,
          speed: 26,
          passives: ["asa-invisivel-mercado"],
          marketGems: 100,
          marketCoins: 100,
          abilities: [{
            id: "contratacao",
            name: "Contratação",
            target: "self",
            heal: { stat: "imagination", multiplier: 2 },
            summon: {
              templates: [
                {
                  id: "gerente",
                  spriteId: "gerente",
                  name: "Gerente Alado",
                  side: "a",
                  maxHp: 150,
                  attack: 0,
                  imagination: 0,
                  defense: 0,
                  speed: 5,
                  passives: ["corvus-automatic-summon", "corvus-manager"],
                },
                {
                  id: "contador",
                  spriteId: "contador",
                  name: "Contador Aviano",
                  side: "a",
                  maxHp: 150,
                  attack: 0,
                  imagination: 0,
                  defense: 0,
                  speed: 5,
                  passives: ["corvus-automatic-summon", "corvus-counter"],
                },
              ],
              count: 2,
              maxAlive: 4,
              maxAlivePerTemplate: 2,
              summonEachTemplate: true,
            },
          }],
        },
        {
          id: "enemy",
          name: "Enemy",
          side: "b",
          maxHp: 5000,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
      ],
    });
    startRound(state);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      applyAction(state, {
        combatantId: "corvus",
        kind: "ability",
        abilityId: "contratacao",
        targetId: "corvus",
      });
      if (attempt === 0) {
        const firstHiring = state.combatants.filter((combatant) =>
          combatant.summonOwnerId === "corvus",
        );
        expect(firstHiring.filter((combatant) => combatant.summonTemplateId === "gerente")).toHaveLength(1);
        expect(firstHiring.filter((combatant) => combatant.summonTemplateId === "contador")).toHaveLength(1);
      }
    }

    const employees = state.combatants.filter((combatant) => combatant.summonOwnerId === "corvus");
    expect(employees.filter((combatant) => combatant.summonTemplateId === "gerente")).toHaveLength(2);
    expect(employees.filter((combatant) => combatant.summonTemplateId === "contador")).toHaveLength(2);
    expect(employees.every((combatant) =>
      combatant.summonSourceId === "corvus:contratacao" && combatant.maxHp === 200 && combatant.base.speed === 5,
    )).toBe(true);
  });

  it("runs each employee's economy action against only its owning Corvus", () => {
    const state = createBattle({
      seed: 55,
      combatants: [
        {
          id: "corvus-one",
          spriteId: "corvus",
          name: "Corvus One",
          side: "a",
          maxHp: 600,
          attack: 30,
          imagination: 60,
          defense: 30,
          speed: 0,
          passives: ["asa-invisivel-mercado"],
          marketGems: 20,
          marketCoins: 5,
        },
        {
          id: "corvus-two",
          spriteId: "corvus",
          name: "Corvus Two",
          side: "a",
          maxHp: 600,
          attack: 30,
          imagination: 60,
          defense: 30,
          speed: 0,
          passives: ["asa-invisivel-mercado"],
          marketGems: 40,
          marketCoins: 30,
        },
        {
          id: "manager",
          spriteId: "gerente",
          name: "Manager",
          side: "a",
          maxHp: 200,
          attack: 0,
          imagination: 0,
          defense: 0,
          speed: 5,
          summonOwnerId: "corvus-one",
          passives: ["corvus-automatic-summon", "corvus-manager"],
        },
        {
          id: "counter",
          spriteId: "contador",
          name: "Counter",
          side: "a",
          maxHp: 200,
          attack: 0,
          imagination: 0,
          defense: 0,
          speed: 5,
          summonOwnerId: "corvus-one",
          passives: ["corvus-automatic-summon", "corvus-counter"],
        },
        {
          id: "enemy",
          name: "Enemy",
          side: "b",
          maxHp: 5000,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
      ],
    });
    startRound(state);
    state.queue = ["manager", "counter"];
    state.queueIndex = 0;
    state.activeId = "manager";
    expect(state.combatants.find((combatant) => combatant.id === "manager")?.pa).toBe(10);
    expect(state.combatants.find((combatant) => combatant.id === "counter")?.pa).toBe(10);
    expect(state.activeId).toBe("manager");
    applyAction(state, { combatantId: "manager", kind: "pass" });
    expect(state.activeId).toBe("counter");
    applyAction(state, { combatantId: "counter", kind: "pass" });

    expect(state.combatants.find((combatant) => combatant.id === "corvus-one"))
      .toMatchObject({ marketGems: 20, marketCoins: 20 });
    expect(state.combatants.find((combatant) => combatant.id === "corvus-two"))
      .toMatchObject({ marketGems: 40, marketCoins: 30 });
  });

  it("forecasts repeated actions from 20 PA across a round boundary without mutating battle state", () => {
    const state = startRound(createBattle(setup({ speed: 16 })));
    const rngBeforePreview = state.rng;

    const forecast = previewNextTurns(state, 3);

    expect(forecast.map((entry) => entry.combatantId)).toEqual(["pip", "pip", "pip"]);
    expect(forecast.map((entry) => entry.round)).toEqual([1, 1, 2]);
    expect(forecast.map((entry) => entry.roundBoundaryBefore)).toEqual([false, false, true]);
    expect(state.combatants[0].pa).toBe(20);
    expect(state.rng).toBe(rngBeforePreview);
  });

  it("rolls a critical per hit and ignores defense", () => {
    expect(strikeDamage(100, 1, 90, false)).toBeCloseTo(55);
    expect(strikeDamage(100, 1, 90, true)).toBe(100);
  });

  it("applies the Adaga da Peste's 40% bleed chance on direct physical hits", () => {
    const seedForBleedRoll = (min: number, max: number) => {
      const seed = Array.from({ length: 1000 }, (_, value) => value)
        .find((value) => {
          const chance = nextRandom(value).value;
          return chance >= min && chance < max;
        });
      if (seed === undefined) throw new Error("Could not find a deterministic bleed-chance seed.");
      return seed;
    };
    const causesBleed = (seed: number) => {
      const state = createBattle(setup({
        passives: ["equipment-estilete-escritorio"],
        critRate: 0,
      }));
      const attacker = state.combatants[0]!;
      const target = state.combatants[1]!;
      state.rng = seed;
      attacker.pa = 10;
      state.activeId = attacker.id;
      state.queue = [attacker.id];

      applyAction(state, {
        combatantId: attacker.id,
        kind: "ability",
        abilityId: "hit",
        targetId: target.id,
      });

      return target.effects.some((effect) => effect.kind === "bleed");
    };

    expect(causesBleed(seedForBleedRoll(0.15, 0.4))).toBe(true);
    expect(causesBleed(seedForBleedRoll(0.4, 0.8))).toBe(false);
  });

  it("applies the progressive defense tiers and caps at zero damage", () => {
    expect(defenseMultiplier(100)).toBeCloseTo(0.5);
    expect(defenseMultiplier(150)).toBeCloseTo(0.375); // 100*0.5 + 50*0.25 -> 62.5%
    expect(defenseMultiplier(200)).toBeCloseTo(0.25);
    expect(defenseMultiplier(201)).toBeCloseTo(0.249);
    expect(defenseMultiplier(450)).toBeCloseTo(0);
    expect(defenseMultiplier(500)).toBeCloseTo(0);
    expect(defenseMultiplier(-20)).toBeCloseTo(1.1);
  });

  it("passes and consumes ten PA", () => {
    const state = startRound(createBattle(setup()));
    applyAction(state, { combatantId: "pip", kind: "pass" });
    expect(state.combatants[0].pa).toBe(0);
  });

  it("refreshes Ameaça without stacking duplicate status markers", () => {
    const state = createBattle(setup({
      speed: 20,
      abilities: [{
        id: "threat",
        name: "Threat",
        target: "self",
        effects: [{ kind: "threat", turns: 3 }],
      }],
    }));
    state.combatants[0].pa = 20;
    state.queue = ["pip"];
    state.activeId = "pip";

    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "threat", targetId: "pip" });
    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "threat", targetId: "pip" });

    expect(state.combatants[0].effects.filter((effect) => effect.kind === "threat")).toHaveLength(1);
    expect(state.combatants[0].effects.find((effect) => effect.kind === "threat")?.turnsLeft).toBe(3);
  });

  it("keeps a self-applied Hidden effect until the character's next action", () => {
    const state = createBattle(setup({
      speed: 6,
      abilities: [{
        id: "hide",
        name: "Hide",
        target: "self",
        selfEffects: [{ kind: "hidden", turns: 1 }],
      }],
    }));
    state.combatants[0].pa = 10;
    state.queue = ["pip"];
    state.activeId = "pip";

    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "hide", targetId: "pip" });

    expect(state.combatants[0].effects.some((effect) => effect.kind === "hidden")).toBe(true);
  });

  it("nullifies marked imaginary area damage to both Serpent passives without blocking other targets", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "serpent",
          name: "Serpent",
          side: "a",
          maxHp: 500,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 5,
          passives: ["enganadora"],
        },
        {
          id: "serpent-boss",
          name: "Serpent Boss",
          side: "a",
          maxHp: 500,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 5,
          passives: ["enganadora-chefe"],
        },
        {
          id: "ally",
          name: "Ally",
          side: "a",
          maxHp: 500,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 5,
        },
        {
          id: "marked-attacker",
          name: "Marked Attacker",
          side: "b",
          maxHp: 500,
          attack: 10,
          imagination: 30,
          defense: 0,
          speed: 5,
          abilities: [{
            id: "imaginary-area",
            name: "Imaginary Area",
            target: "enemies",
            power: "imaginary",
            multiplier: 3,
          }],
        },
      ],
    });
    const attacker = state.combatants[3]!;
    const serpent = state.combatants[0]!;
    const serpentBoss = state.combatants[1]!;
    const ally = state.combatants[2]!;
    attacker.effects.push({ id: "mark", kind: "serpent-mark", turnsLeft: 2 });
    attacker.pa = 100;
    state.activeId = attacker.id;
    state.queue = [attacker.id];
    state.queueIndex = 0;

    applyAction(state, { combatantId: attacker.id, kind: "ability", abilityId: "imaginary-area" });

    expect(serpent.hp).toBe(serpent.maxHp);
    expect(serpentBoss.hp).toBe(serpentBoss.maxHp);
    expect(ally.hp).toBeLessThan(ally.maxHp);
  });

  it("makes Oliver leave Hidden when his pass passive triggers or he passes his next turn", () => {
    const createOliverState = () => createBattle({
      seed: 2,
      combatants: [
        {
          id: "oliver",
          name: "Oliver",
          side: "a",
          maxHp: 800,
          hp: 400,
          attack: 20,
          imagination: 20,
          defense: 50,
          speed: 1,
          passives: ["devagar-sempre"],
          abilities: [{
            id: "casco",
            name: "Casco",
            target: "self",
            selfEffects: [{ kind: "hidden", turns: 1 }],
            healFractionOfMaxHp: 0.35,
          }],
        },
        {
          id: "ally",
          name: "Ally",
          side: "a",
          maxHp: 300,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 3,
        },
        {
          id: "enemy",
          name: "Enemy",
          side: "b",
          maxHp: 300,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 3,
        },
      ],
    });
    const activate = (state: ReturnType<typeof createBattle>, combatantId: string) => {
      state.activeId = combatantId;
      state.queue = [combatantId];
      state.queueIndex = 0;
      state.combatants.find((combatant) => combatant.id === combatantId)!.pa = 100;
    };

    const allyPassState = createOliverState();
    const hiddenOliver = allyPassState.combatants[0]!;
    activate(allyPassState, hiddenOliver.id);
    applyAction(allyPassState, {
      combatantId: hiddenOliver.id,
      kind: "ability",
      abilityId: "casco",
      targetId: hiddenOliver.id,
    });
    expect(hiddenOliver.effects.some((effect) => effect.kind === "hidden")).toBe(true);
    activate(allyPassState, "ally");
    applyAction(allyPassState, { combatantId: "ally", kind: "pass" });
    expect(hiddenOliver.effects.some((effect) => effect.kind === "hidden")).toBe(false);
    expect(hiddenOliver.slowSteadyPassCount).toBe(1);

    const ownPassState = createOliverState();
    const passingOliver = ownPassState.combatants[0]!;
    activate(ownPassState, passingOliver.id);
    applyAction(ownPassState, {
      combatantId: passingOliver.id,
      kind: "ability",
      abilityId: "casco",
      targetId: passingOliver.id,
    });
    activate(ownPassState, passingOliver.id);
    applyAction(ownPassState, { combatantId: passingOliver.id, kind: "pass" });
    expect(passingOliver.effects.some((effect) => effect.kind === "hidden")).toBe(false);
  });

  it("blocks Hidden gains in the round it was gained or left", () => {
    const state = createBattle(setup({
      speed: 16,
      abilities: [{
        id: "hide",
        name: "Hide",
        target: "self",
        selfEffects: [{ kind: "hidden", turns: 1 }],
      }],
    }));
    state.round = 1;
    state.combatants[0]!.pa = 20;
    state.queue = ["pip"];
    state.activeId = "pip";

    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "hide", targetId: "pip" });
    expect(state.combatants[0]!.effects.some((effect) => effect.kind === "hidden")).toBe(true);

    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "hide", targetId: "pip" });
    expect(state.combatants[0]!.effects.some((effect) => effect.kind === "hidden")).toBe(false);
    expect(state.combatants[0]!.lastHiddenGainRound).toBe(1);
    expect(state.combatants[0]!.lastHiddenExitRound).toBe(1);

    state.round = 2;
    state.combatants[0]!.pa = 20;
    state.queue = ["pip"];
    state.queueIndex = 0;
    state.activeId = "pip";
    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "hide", targetId: "pip" });
    expect(state.combatants[0]!.effects.some((effect) => effect.kind === "hidden")).toBe(true);
    expect(state.combatants[0]!.lastHiddenGainRound).toBe(2);

    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "hide", targetId: "pip" });
    expect(state.combatants[0]!.effects.some((effect) => effect.kind === "hidden")).toBe(false);
    expect(state.combatants[0]!.lastHiddenExitRound).toBe(2);

    state.round = 3;
    state.combatants[0]!.pa = 10;
    state.queue = ["pip"];
    state.queueIndex = 0;
    state.activeId = "pip";
    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "hide", targetId: "pip" });
    expect(state.combatants[0]!.effects.some((effect) => effect.kind === "hidden")).toBe(true);
    expect(state.combatants[0]!.lastHiddenGainRound).toBe(3);
  });

  it("locks a prepared Hazard attack to the originally selected target", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "hazard",
          name: "Hazard",
          side: "a",
          maxHp: 100,
          attack: 20,
          imagination: 10,
          defense: 0,
          speed: 4,
          abilities: [
            {
              id: "sombra-hazard",
              name: "Aquele que jaz nas sombras",
              target: "enemy",
              prepareNextAttackMultiplier: 3,
              selfEffects: [{ kind: "hidden", turns: 1 }],
            },
            { id: "other", name: "Other", target: "enemy", power: "physical", multiplier: 1 },
          ],
        },
        {
          id: "enemy",
          name: "Enemy",
          side: "b",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
        {
          id: "other-enemy",
          name: "Other Enemy",
          side: "b",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
      ],
    });
    const hazard = state.combatants[0];
    hazard.pa = 20;
    state.queue = ["hazard"];
    state.activeId = "hazard";

    applyAction(state, {
      combatantId: "hazard",
      kind: "ability",
      abilityId: "sombra-hazard",
      targetId: "enemy",
    });
    expect(hazard.hp).toBe(100);
    expect(state.combatants[1].hp).toBe(100);
    expect(hazard.pendingAttack).toEqual({ abilityId: "sombra-hazard", targetId: "enemy", multiplier: 3 });
    expect(() => applyAction(state, { combatantId: "hazard", kind: "ability", abilityId: "other", targetId: "other-enemy" }))
      .toThrow("must complete its prepared attack");

    applyAction(state, {
      combatantId: "hazard",
      kind: "ability",
      abilityId: "sombra-hazard",
      targetId: "enemy",
    });
    expect(state.combatants[1].hp).toBeLessThan(100);
    expect(hazard.hp).toBe(100);
    expect(hazard.pendingAttack).toBeUndefined();
  });

  it("charges Derrubar Árvore for a turn before hitting every opponent", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "engineer",
          name: "Castor Engenheiro",
          side: "b",
          maxHp: 100,
          attack: 20,
          imagination: 10,
          defense: 0,
          speed: 4,
          precision: 100,
          critRate: 0,
          abilities: [{
            id: "derrubar-arvore",
            name: "Derrubar Árvore",
            target: "enemies",
            prepareNextAttackMultiplier: 1.5,
            prepareNextAttackArea: true,
            passTurn: true,
          }],
        },
        {
          id: "hero",
          name: "Hero",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 0,
          defense: 0,
          speed: 2,
        },
        {
          id: "ally",
          name: "Ally",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 0,
          defense: 0,
          speed: 1,
        },
      ],
    });
    const engineer = state.combatants[0];
    engineer.pa = 10;
    state.queue = ["engineer"];
    state.activeId = "engineer";

    applyAction(state, { combatantId: engineer.id, kind: "ability", abilityId: "derrubar-arvore" });
    expect(engineer.pendingAttack).toMatchObject({ abilityId: "derrubar-arvore", multiplier: 1.5, area: true });

    engineer.pa = 10;
    state.activeId = engineer.id;
    state.queue = [engineer.id];
    state.queueIndex = 0;
    applyAction(state, { combatantId: engineer.id, kind: "ability", abilityId: "derrubar-arvore" });

    expect(state.events.filter((event) => event.type === "damage" && event.attackerId === engineer.id)).toHaveLength(2);
    expect(state.combatants[1].hp).toBe(70);
    expect(state.combatants[2].hp).toBe(70);
  });

  it("retargets a prepared attack when a new threat makes its locked target illegal", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "hazard",
          name: "Hazard",
          side: "b",
          maxHp: 100,
          attack: 20,
          imagination: 10,
          defense: 0,
          speed: 2,
          abilities: [{
            id: "prepared-hit",
            name: "Prepared Hit",
            target: "enemy",
            prepareNextAttackMultiplier: 2,
          }],
        },
        {
          id: "target",
          name: "Target",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
        {
          id: "threatened",
          name: "Threatened",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
      ],
    });
    const hazard = state.combatants[0]!;
    hazard.pa = 20;
    state.queue = [hazard.id];
    state.activeId = hazard.id;
    applyAction(state, {
      combatantId: hazard.id,
      kind: "ability",
      abilityId: "prepared-hit",
      targetId: "target",
    });

    state.combatants[2]!.effects.push({ id: "new-threat", kind: "threat", turnsLeft: 1 });
    hazard.pa = 10;
    state.queue = [hazard.id];
    state.queueIndex = 0;
    state.activeId = hazard.id;
    applyAction(state, {
      combatantId: hazard.id,
      kind: "ability",
      abilityId: "prepared-hit",
      targetId: "target",
    });

    expect(state.combatants[1]!.hp).toBe(100);
    expect(state.combatants[2]!.hp).toBe(60);
    expect(hazard.pendingAttack).toBeUndefined();
    expect(state.actions[state.actions.length - 1]).toMatchObject({
      kind: "ability",
      targetId: "threatened",
    });
  });

  it("applies marked mob passives when they spawn", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "summoner",
          name: "Summoner",
          side: "b",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
          abilities: [
            {
              id: "summon-marked",
              name: "Summon Marked",
              target: "none",
              summon: {
                templates: [{
                  id: "cao-marcado",
                  name: "Cão Marcado",
                  side: "b",
                  maxHp: 600,
                  attack: 38,
                  imagination: 18,
                  defense: 32,
                  speed: 3,
                  passives: ["portador-marca-cao"],
                }],
              },
            },
            {
              id: "beijo-chefe",
              name: "O Beijo de Judas",
              target: "any",
              power: "imaginary",
              multiplier: 3.5,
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
          ],
        },
        {
          id: "hero",
          name: "Hero",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
      ],
    });
    const summoner = state.combatants[0]!;
    summoner.pa = 10;
    state.queue = [summoner.id];
    state.activeId = summoner.id;

    applyAction(state, { combatantId: summoner.id, kind: "ability", abilityId: "summon-marked" });

    const summoned = state.combatants.find((combatant) => combatant.spriteId === "cao-marcado")!;
    expect(stat(summoned, "attack")).toBe(58);
    expect(stat(summoned, "defense")).toBe(92);
    expect(summoned.effects.some((effect) => effect.kind === "serpent-mark")).toBe(true);

    summoner.pa = 10;
    state.queue = [summoner.id];
    state.queueIndex = 0;
    state.activeId = summoner.id;
    applyAction(state, {
      combatantId: summoner.id,
      kind: "ability",
      abilityId: "beijo-chefe",
      targetId: summoned.id,
    });

    expect(summoned.effects.some((effect) => effect.kind === "serpent-mark")).toBe(false);
    expect(stat(summoned, "attack")).toBe(38);
    expect(stat(summoned, "defense")).toBe(32);
    expect(summoner.effects.some((effect) => effect.kind === "serpent-mark")).toBe(true);
  });

  it("removes marked mob bonuses when their mark is cleansed by healing", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "healer",
          name: "Healer",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
          abilities: [{
            id: "heal",
            name: "Heal",
            target: "ally",
            heal: { flat: 10 },
          }],
        },
        {
          id: "cao-marcado",
          name: "Cão Marcado",
          side: "a",
          maxHp: 600,
          attack: 38,
          imagination: 18,
          defense: 32,
          speed: 3,
          passives: ["portador-marca-cao"],
        },
        {
          id: "enemy",
          name: "Enemy",
          side: "b",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
      ],
    });
    const healer = state.combatants[0]!;
    const marked = state.combatants[1]!;
    expect(marked.effects.some((effect) => effect.kind === "serpent-mark")).toBe(true);
    expect(stat(marked, "attack")).toBe(58);
    expect(stat(marked, "defense")).toBe(92);
    healer.pa = 10;
    state.queue = [healer.id];
    state.activeId = healer.id;

    applyAction(state, { combatantId: healer.id, kind: "ability", abilityId: "heal", targetId: marked.id });

    expect(marked.effects.some((effect) => effect.kind === "serpent-mark")).toBe(false);
    expect(stat(marked, "attack")).toBe(38);
    expect(stat(marked, "defense")).toBe(32);
  });

  it("retains marked mob bonuses when the Serpent mark resists healing", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "healer",
          name: "Healer",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
          abilities: [{
            id: "heal",
            name: "Heal",
            target: "ally",
            heal: { flat: 10 },
          }],
        },
        {
          id: "cao-marcado",
          name: "Cão Marcado",
          side: "a",
          maxHp: 600,
          attack: 38,
          imagination: 18,
          defense: 32,
          speed: 3,
          passives: ["portador-marca-cao"],
        },
        {
          id: "serpente",
          name: "A Serpente",
          side: "b",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
          passives: ["siege-serpent-mark-retention"],
        },
      ],
    });
    const healer = state.combatants[0]!;
    const marked = state.combatants[1]!;
    const retentionSeed = Array.from({ length: 1000 }, (_, seed) => seed)
      .find((seed) => {
        const chance = nextRandom(seed).value;
        return chance >= 0.33 && chance < 0.7;
      })!;
    state.rng = retentionSeed;
    healer.pa = 10;
    state.queue = [healer.id];
    state.activeId = healer.id;

    applyAction(state, { combatantId: healer.id, kind: "ability", abilityId: "heal", targetId: marked.id });

    expect(marked.effects.some((effect) => effect.kind === "serpent-mark")).toBe(true);
    expect(stat(marked, "attack")).toBe(58);
    expect(stat(marked, "defense")).toBe(92);
  });

  it("uses the highest configured Serpent mark retention chance", () => {
    const seedFor = (matches: (chance: number) => boolean) => {
      const seed = Array.from({ length: 1000 }, (_, value) => value)
        .find((value) => matches(nextRandom(value).value));
      if (seed === undefined) throw new Error("Could not find a deterministic mark-retention seed.");
      return seed;
    };
    const retainsMark = (passives: string[], matches: (chance: number) => boolean) => {
      const state = createBattle({
        seed: 1,
        combatants: [
          {
            id: "healer",
            name: "Healer",
            side: "a",
            maxHp: 100,
            attack: 10,
            imagination: 10,
            defense: 0,
            speed: 1,
            abilities: [{
              id: "heal",
              name: "Heal",
              target: "ally",
              heal: { flat: 10 },
            }],
          },
          {
            id: "marked",
            name: "Marked",
            side: "a",
            maxHp: 100,
            attack: 10,
            imagination: 10,
            defense: 0,
            speed: 1,
            startingEffects: [{ kind: "serpent-mark" }],
          },
          {
            id: "serpente",
            name: "A Serpente",
            side: "b",
            maxHp: 100,
            attack: 10,
            imagination: 10,
            defense: 0,
            speed: 1,
            passives,
          },
        ],
      });
      const healer = state.combatants[0]!;
      const marked = state.combatants[1]!;
      state.rng = seedFor(matches);
      healer.pa = 10;
      state.queue = [healer.id];
      state.activeId = healer.id;

      applyAction(state, { combatantId: healer.id, kind: "ability", abilityId: "heal", targetId: marked.id });

      return marked.effects.some((effect) => effect.kind === "serpent-mark");
    };

    expect(retainsMark(["siege-serpent-mark-retention-30"], (chance) => chance < 0.3)).toBe(true);
    expect(retainsMark(["siege-serpent-mark-retention-30"], (chance) => chance >= 0.3 && chance < 0.7)).toBe(false);
    expect(retainsMark(["siege-serpent-mark-retention-30"], (chance) => chance >= 0.7)).toBe(false);
    expect(retainsMark(
      ["siege-serpent-mark-retention-30", "siege-serpent-mark-retention"],
      (chance) => chance >= 0.3 && chance < 0.7,
    )).toBe(true);
    expect(retainsMark(
      ["siege-serpent-mark-retention-30", "siege-serpent-mark-retention"],
      (chance) => chance >= 0.7,
    )).toBe(false);
  });

  it("lets the Serpent reapply marks without granting Fruit bonuses at ascension 13", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "serpente",
          name: "A Serpente",
          side: "b",
          maxHp: 100,
          attack: 20,
          imagination: 50,
          defense: 20,
          speed: 4,
          passives: ["siege-no-fruit-status"],
          abilities: [{
            id: "fruto-tentacao",
            name: "Fruto da Tentação",
            target: "enemy",
            effects: [
              { kind: "serpent-mark" },
              { kind: "stat", stat: "attack", amount: 20 },
              { kind: "stat", stat: "imagination", amount: 20 },
            ],
          }],
        },
        {
          id: "hero",
          name: "Hero",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
      ],
    });
    const serpent = state.combatants[0]!;
    const hero = state.combatants[1]!;
    serpent.pa = 10;
    state.queue = [serpent.id];
    state.activeId = serpent.id;

    applyAction(state, {
      combatantId: serpent.id,
      kind: "ability",
      abilityId: "fruto-tentacao",
      targetId: hero.id,
    });

    expect(hero.effects.some((effect) => effect.kind === "serpent-mark")).toBe(true);
    expect(stat(hero, "attack")).toBe(10);
    expect(stat(hero, "imagination")).toBe(10);
  });

  it("allows the Patriarch castors' shared defense reduction to stack without a cap", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "hero",
          name: "Hero",
          side: "a",
          maxHp: 1000,
          attack: 10,
          imagination: 10,
          defense: 100,
          speed: 1,
        },
        {
          id: "castor-serrador",
          name: "Castor Serrador",
          side: "b",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 3,
          passives: ["siege-beaver-defense-break"],
          abilities: [{
            id: "hit",
            name: "Hit",
            target: "enemy",
            power: "physical",
            multiplier: 1,
          }],
        },
      ],
    });
    const castor = state.combatants[1]!;
    const hero = state.combatants[0]!;
    castor.pa = 60;
    for (let attack = 0; attack < 6; attack += 1) {
      state.queue = [castor.id];
      state.queueIndex = 0;
      state.activeId = castor.id;
      applyAction(state, { combatantId: castor.id, kind: "ability", abilityId: "hit", targetId: hero.id });
    }

    expect(stat(hero, "defense")).toBe(40);
    expect(hero.effects.find((effect) =>
      effect.kind === "stat" && effect.stat === "defense" && effect.sourceId === "siege-beaver-defense-break",
    )).toMatchObject({ amount: -60, turnsLeft: 3 });
  });

  it("grants the Patriarch two PA for each successful allied beaver attack", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "castor-patriarca",
          name: "Castor Patriarca",
          side: "b",
          maxHp: 1000,
          attack: 10,
          imagination: 0,
          defense: 10,
          speed: 1,
          passives: ["siege-beaver-pa-on-hit"],
        },
        {
          id: "castor-serrador",
          name: "Castor Serrador",
          side: "b",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 3,
          abilities: [{
            id: "hit",
            name: "Hit",
            target: "enemy",
            power: "physical",
            multiplier: 1,
          }],
        },
        {
          id: "hero",
          name: "Hero",
          side: "a",
          maxHp: 1000,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
      ],
    });
    const castor = state.combatants.find((combatant) => combatant.id === "castor-serrador")!;
    const patriarch = state.combatants.find((combatant) => combatant.id === "castor-patriarca")!;
    castor.pa = 20;

    for (let attack = 0; attack < 2; attack += 1) {
      state.queue = [castor.id];
      state.queueIndex = 0;
      state.activeId = castor.id;
      applyAction(state, { combatantId: castor.id, kind: "ability", abilityId: "hit", targetId: "hero" });
    }

    expect(patriarch.pa).toBe(4);
    expect(state.events.filter((event) =>
      event.type === "pa-gained" && event.sourceId === "siege-beaver-pa-on-hit",
    )).toHaveLength(2);
  });

  it("heals the Patriarch when a siege barricade is summoned", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "hero",
          name: "Hero",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
        {
          id: "patriarch",
          name: "Castor Patriarca",
          side: "b",
          maxHp: 100,
          hp: 50,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
          passives: ["siege-beaver-barricade-heal"],
          abilities: [{
            id: "barricada-troncos",
            name: "Barricade",
            target: "none",
            summon: {
              templates: [{
                id: "barricada-troncos",
                name: "Barricade",
                side: "b",
                maxHp: 100,
                attack: 0,
                imagination: 0,
                defense: 0,
                speed: 0,
              }],
              maxAlive: 1,
            },
          }],
        },
      ],
    });
    const patriarch = state.combatants[1]!;
    patriarch.pa = 10;
    state.queue = [patriarch.id];
    state.activeId = patriarch.id;

    applyAction(state, { combatantId: patriarch.id, kind: "ability", abilityId: "barricada-troncos" });

    expect(patriarch.hp).toBe(70);
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "passive-triggered",
      passiveId: "siege-beaver-barricade-heal",
    }));
  });

  it("hides the Rat King whenever an allied rat is knocked out", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "attacker",
          name: "Attacker",
          side: "a",
          maxHp: 100,
          attack: 100,
          imagination: 10,
          defense: 0,
          speed: 3,
          precision: 100,
          critRate: 0,
          abilities: [{
            id: "hit",
            name: "Hit",
            target: "enemy",
            power: "physical",
            multiplier: 1,
            cannotMiss: true,
          }],
        },
        {
          id: "rat-king",
          name: "Rat King",
          side: "b",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
          passives: ["siege-rat-hidden-on-ko"],
        },
        {
          id: "rato-esfomeado",
          name: "Hungry Rat",
          side: "b",
          maxHp: 10,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
      ],
    });
    const attacker = state.combatants[0]!;
    const king = state.combatants[1]!;
    const rat = state.combatants[2]!;
    attacker.pa = 10;
    state.queue = [attacker.id];
    state.activeId = attacker.id;

    applyAction(state, { combatantId: attacker.id, kind: "ability", abilityId: "hit", targetId: rat.id });

    expect(king.effects).toContainEqual(expect.objectContaining({
      kind: "hidden",
      sourceId: "siege-rat-hidden-on-ko",
    }));
  });

  it("heals the Besta when bleeding is cleansed", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "cleanser",
          name: "Cleanser",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
          abilities: [{
            id: "remove-bleed",
            name: "Remove Bleed",
            target: "enemy",
            removeTargetEffect: "bleed",
          }],
        },
        {
          id: "besta",
          name: "Besta",
          side: "b",
          maxHp: 100,
          hp: 50,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
          passives: ["siege-beast-bleed-cleanse-heal"],
        },
      ],
    });
    const cleanser = state.combatants[0]!;
    const beast = state.combatants[1]!;
    cleanser.pa = 10;
    beast.effects.push({ id: "bleed", kind: "bleed" });
    state.queue = [cleanser.id];
    state.activeId = cleanser.id;

    applyAction(state, { combatantId: cleanser.id, kind: "ability", abilityId: "remove-bleed", targetId: beast.id });

    expect(beast.hp).toBe(52);
    expect(beast.effects).not.toContainEqual(expect.objectContaining({ kind: "bleed" }));
  });

  for (const passiveId of ["siege-rat-damage-heal", "siege-serpent-damage-heal"]) {
    const healingRate = passiveId === "siege-serpent-damage-heal" ? 0.05 : 0.01;
    it(`heals for ${healingRate * 100}% of damage dealt with ${passiveId}`, () => {
      const state = createBattle({
        seed: 1,
        combatants: [
          {
            id: "attacker",
            name: "Attacker",
            side: "a",
            maxHp: 100,
            attack: 50,
            imagination: 10,
            defense: 0,
            speed: 1,
            precision: 100,
            critRate: 0,
            abilities: [{
              id: "hit",
              name: "Hit",
              target: "enemy",
              power: "physical",
              multiplier: 1,
            }],
          },
          {
            id: "healer",
            name: "Healer",
            side: "b",
            maxHp: 100,
            hp: 50,
            attack: 10,
            imagination: 10,
            defense: 0,
            speed: 1,
            passives: [passiveId],
          },
        ],
      });
      const attacker = state.combatants[0]!;
      const healer = state.combatants[1]!;
      attacker.pa = 10;
      state.queue = [attacker.id];
      state.activeId = attacker.id;

      applyAction(state, { combatantId: attacker.id, kind: "ability", abilityId: "hit", targetId: healer.id });

      expect(healer.hp).toBe(50 + Math.round(50 * healingRate));
    });
  }

  it("lets the Serpent reapply marks without granting Fruit bonuses at ascension 13", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "serpente",
          name: "A Serpente",
          side: "b",
          maxHp: 100,
          attack: 20,
          imagination: 50,
          defense: 20,
          speed: 4,
          passives: ["siege-no-fruit-status"],
          abilities: [{
            id: "fruto-tentacao",
            name: "Fruto da Tentação",
            target: "enemy",
            effects: [
              { kind: "serpent-mark" },
              { kind: "stat", stat: "attack", amount: 20 },
              { kind: "stat", stat: "imagination", amount: 20 },
            ],
          }],
        },
        {
          id: "hero",
          name: "Hero",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
      ],
    });
    const serpent = state.combatants[0]!;
    const hero = state.combatants[1]!;
    serpent.pa = 10;
    state.queue = [serpent.id];
    state.activeId = serpent.id;

    applyAction(state, {
      combatantId: serpent.id,
      kind: "ability",
      abilityId: "fruto-tentacao",
      targetId: hero.id,
    });

    expect(hero.effects.some((effect) => effect.kind === "serpent-mark")).toBe(true);
    expect(stat(hero, "attack")).toBe(10);
    expect(stat(hero, "imagination")).toBe(10);
  });

  it("lets the Serpent reapply marks without granting Fruit bonuses at ascension 13", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "serpente",
          name: "A Serpente",
          side: "b",
          maxHp: 100,
          attack: 20,
          imagination: 50,
          defense: 20,
          speed: 4,
          passives: ["siege-no-fruit-status"],
          abilities: [{
            id: "fruto-tentacao",
            name: "Fruto da Tentação",
            target: "enemy",
            effects: [
              { kind: "serpent-mark" },
              { kind: "stat", stat: "attack", amount: 20 },
              { kind: "stat", stat: "imagination", amount: 20 },
            ],
          }],
        },
        {
          id: "hero",
          name: "Hero",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
      ],
    });
    const serpent = state.combatants[0]!;
    const hero = state.combatants[1]!;
    serpent.pa = 10;
    state.queue = [serpent.id];
    state.activeId = serpent.id;

    applyAction(state, {
      combatantId: serpent.id,
      kind: "ability",
      abilityId: "fruto-tentacao",
      targetId: hero.id,
    });

    expect(hero.effects.some((effect) => effect.kind === "serpent-mark")).toBe(true);
    expect(stat(hero, "attack")).toBe(10);
    expect(stat(hero, "imagination")).toBe(10);
  });
});