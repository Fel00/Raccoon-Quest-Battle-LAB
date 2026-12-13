import { describe, expect, it } from "vitest";
import {
  applyAction,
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

    const helper = state.combatants.find((combatant) => combatant.name === "Helper");
    expect(helper).toMatchObject({ side: "a", alive: true, summonSourceId: "pip:call-helper" });
    expect(state.activeId).toBe("pip");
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

  it("retains marked mob bonuses when the Serpent mark resists healing at ascension thirteen", () => {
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

  it("uses A6's thirty-percent mark retention and replaces it with A13's seventy-percent chance", () => {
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
            side: "b",
            maxHp: 1000,
            hp: 500,
            attack: 100,
            imagination: 10,
            defense: 0,
            speed: 3,
            precision: 100,
            critRate: 0,
            passives: [passiveId],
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
            id: "target",
            name: "Target",
            side: "a",
            maxHp: 1000,
            attack: 10,
            imagination: 10,
            defense: 0,
            speed: 1,
          },
        ],
      });
      const attacker = state.combatants[0]!;
      attacker.pa = 10;
      state.queue = [attacker.id];
      state.activeId = attacker.id;

      applyAction(state, { combatantId: attacker.id, kind: "ability", abilityId: "hit", targetId: "target" });

      const damage = state.events.find((event) => event.type === "damage" && event.attackerId === attacker.id);
      const healing = state.events.find((event) => event.type === "healed" && event.targetId === attacker.id);
      expect(healing?.amount).toBe((damage?.amount as number) * healingRate);
      expect(attacker.hp).toBe(500 + (healing?.amount as number));
    });
  }

  it("stacks Rat King healing reduction per rat attack up to sixty percent", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "hero",
          name: "Hero",
          side: "a",
          maxHp: 10000,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
        {
          id: "rei-rato-chefe",
          name: "O Rei Rato",
          side: "b",
          maxHp: 800,
          attack: 30,
          imagination: 10,
          defense: 40,
          speed: 3,
          passives: ["siege-rat-healing-reduction"],
        },
        {
          id: "rato-esfomeado",
          name: "Rato Esfomeado",
          side: "b",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 2,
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
    const hero = state.combatants[0]!;
    const rat = state.combatants[2]!;
    rat.pa = 120;
    for (let attack = 0; attack < 12; attack += 1) {
      state.queue = [rat.id];
      state.queueIndex = 0;
      state.activeId = rat.id;
      applyAction(state, { combatantId: rat.id, kind: "ability", abilityId: "hit", targetId: hero.id });
    }

    expect(hero.effects.find((effect) => effect.kind === "healing-reduction")).toMatchObject({
      amount: 60,
      turnsLeft: 2,
      sourceId: "siege-rat-healing-reduction",
    });
  });

  it("reduces healing by thirty percent for bleeding targets at Besta ascension ten", () => {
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
            heal: { flat: 100 },
          }],
        },
        {
          id: "patient",
          name: "Patient",
          side: "a",
          maxHp: 200,
          hp: 50,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
        {
          id: "besta-chefe",
          name: "A Besta",
          side: "b",
          maxHp: 1966,
          attack: 60,
          imagination: 146,
          defense: 50,
          speed: 3,
          passives: ["siege-beast-bleed-heal-reduction"],
        },
      ],
    });
    const healer = state.combatants[0]!;
    const patient = state.combatants[1]!;
    patient.effects.push({ id: "bleed", kind: "bleed", turnsLeft: 2 });
    healer.pa = 10;
    state.queue = [healer.id];
    state.activeId = healer.id;

    applyAction(state, { combatantId: healer.id, kind: "ability", abilityId: "heal", targetId: patient.id });

    expect(patient.hp).toBe(120);
  });

  it("expires the Besta do Sonho after two of its turns", () => {
    const state = startRound(createBattle({
      seed: 1,
      combatants: [
        {
          id: "besta",
          name: "A Besta",
          side: "a",
          maxHp: 1000,
          attack: 100,
          imagination: 0,
          defense: 30,
          speed: 6,
          abilities: [{
            id: "manifestar-sonho",
            name: "Manifestar Sonho",
            target: "self",
            summon: {
              templates: [{
                id: "dream-besta",
                spriteId: "dream-besta",
                name: "Besta do Sonho",
                side: "a",
                maxHp: 200,
                attack: 0,
                imagination: 80,
                defense: 30,
                speed: 3,
              }],
              maxAlive: 1,
              teamMaxAlive: 1,
              durationTurns: 2,
            },
          }],
        },
        {
          id: "opponent",
          name: "Oponente",
          side: "b",
          maxHp: 1000,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
      ],
    }));
    const beast = state.combatants.find((combatant) => combatant.id === "besta")!;
    beast.pa = 10;
    state.queue = [beast.id];
    state.queueIndex = 0;
    state.activeId = beast.id;
    applyAction(state, { combatantId: beast.id, kind: "ability", abilityId: "manifestar-sonho" });

    const dream = state.combatants.find((combatant) => combatant.spriteId === "dream-besta")!;
    expect(dream.summonTurnsRemaining).toBe(2);
    for (let turn = 0; turn < 2; turn += 1) {
      dream.pa = 10;
      state.queue = [dream.id];
      state.queueIndex = 0;
      state.activeId = dream.id;
      applyAction(state, { combatantId: dream.id, kind: "pass" });
      expect(dream.alive).toBe(turn === 0);
    }
    expect(state.events.some((event) =>
      event.type === "combatant-expired" && event.combatantId === dream.id,
    )).toBe(true);
  });

  it("heals for the combined imagination of the dream summon and its owner", () => {
    const state = startRound(createBattle({
      seed: 1,
      combatants: [
        {
          id: "besta",
          name: "A Besta",
          side: "a",
          maxHp: 1000,
          attack: 100,
          imagination: 40,
          defense: 30,
          speed: 1,
        },
        {
          id: "dream",
          spriteId: "dream-besta",
          name: "Besta do Sonho",
          side: "a",
          maxHp: 200,
          attack: 0,
          imagination: 80,
          defense: 30,
          speed: 6,
          summonOwnerId: "besta",
          abilities: [{
            id: "abraco-onirico",
            name: "Abraço Onírico",
            target: "ally",
            heal: { stat: "imagination", ownerStat: "imagination", multiplier: 1.5 },
          }],
        },
        {
          id: "ally",
          name: "Aliado",
          side: "a",
          maxHp: 500,
          hp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
        {
          id: "opponent",
          name: "Oponente",
          side: "b",
          maxHp: 1000,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
      ],
    }));
    const dream = state.combatants.find((combatant) => combatant.id === "dream")!;
    const ally = state.combatants.find((combatant) => combatant.id === "ally")!;
    dream.pa = 10;
    state.queue = [dream.id];
    state.queueIndex = 0;
    state.activeId = dream.id;

    applyAction(state, { combatantId: dream.id, kind: "ability", abilityId: "abraco-onirico", targetId: ally.id });

    expect(ally.hp).toBe(280);
  });

  it.each(["sono-eterno", "sono-eterno-chefe"])(
    "does not have %s AI attempt a second dream manifestation",
    (passiveId) => {
      const state = startRound(createBattle({
        seed: 1,
        combatants: [
          {
            id: "hero",
            name: "Herói",
            side: "a",
            maxHp: 1000,
            attack: 10,
            imagination: 10,
            defense: 0,
            speed: 1,
          },
          {
            id: "besta",
            name: "A Besta",
            side: "b",
            maxHp: 1000,
            attack: 100,
            imagination: 0,
            defense: 30,
            speed: 6,
            passives: [passiveId],
            abilities: [{
              id: "manifestar-sonho-chefe",
              name: "Manifestar Sonho",
              target: "self",
              summon: {
                templates: [{
                  id: "dream-besta",
                  spriteId: "dream-besta",
                  name: "Besta do Sonho",
                  side: "b",
                  maxHp: 200,
                  attack: 0,
                  imagination: 80,
                  defense: 30,
                  speed: 3,
                }],
                maxAlive: 1,
                teamMaxAlive: 1,
                durationTurns: 2,
              },
            }],
          },
          {
            id: "dream-existing",
            spriteId: "dream-besta",
            name: "Besta do Sonho",
            side: "b",
            maxHp: 200,
            attack: 0,
            imagination: 80,
            defense: 30,
            speed: 3,
            summonOwnerId: "besta",
            summonTemplateId: "dream-besta",
          },
        ],
      }));
      const beast = state.combatants.find((combatant) => combatant.id === "besta")!;

      expect(chooseEnemyAction(state, beast).kind).toBe("pass");
    },
  );

  it("can invoke up to two dream manifestations when Besta receives siege damage", () => {
    let maximumSummons = 0;
    for (let seed = 1; seed <= 30; seed += 1) {
      const state = startRound(createBattle({
        seed,
        combatants: [
          {
            id: "hero",
            name: "Herói",
            side: "a",
            maxHp: 2000,
            attack: 10,
            imagination: 10,
            defense: 0,
            speed: 1,
            abilities: [{
              id: "hit",
              name: "Ataque",
              target: "enemy",
              power: "physical",
              multiplier: 1,
              hits: 8,
              cannotMiss: true,
            }],
          },
          {
            id: "besta",
            name: "A Besta",
            side: "b",
            maxHp: 2000,
            attack: 20,
            imagination: 0,
            defense: 30,
            speed: 6,
            passives: ["siege-beast-dream-summon"],
            abilities: [{
              id: "manifestar-sonho-chefe",
              name: "Manifestar Sonho",
              target: "self",
              summon: {
                templates: [{
                  id: "dream-besta",
                  spriteId: "dream-besta",
                  name: "Besta do Sonho",
                  side: "b",
                  maxHp: 200,
                  attack: 0,
                  imagination: 80,
                  defense: 30,
                  speed: 3,
                }],
                maxAlive: 2,
                teamMaxAlive: 2,
                durationTurns: 2,
              },
            }],
          },
        ],
      }));
      const beast = state.combatants.find((combatant) => combatant.id === "besta")!;
      const hero = state.combatants.find((combatant) => combatant.id === "hero")!;
      hero.pa = 10;
      state.queue = [hero.id];
      state.queueIndex = 0;
      state.activeId = hero.id;
      applyAction(state, { combatantId: hero.id, kind: "ability", abilityId: "hit", targetId: beast.id });
      maximumSummons = Math.max(
        maximumSummons,
        state.combatants.filter((combatant) =>
          combatant.spriteId === "dream-besta" && combatant.alive,
        ).length,
      );
    }

    expect(maximumSummons).toBe(2);
  });

  it("does not invoke a dream manifestation when Besta deals damage", () => {
    const state = startRound(createBattle({
      seed: 1,
      combatants: [
        {
          id: "hero",
          name: "Herói",
          side: "a",
          maxHp: 2000,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
        {
          id: "besta",
          name: "A Besta",
          side: "b",
          maxHp: 2000,
          attack: 20,
          imagination: 0,
          defense: 30,
          speed: 6,
          passives: ["siege-beast-dream-summon"],
          abilities: [
            {
              id: "hit",
              name: "Ataque",
              target: "enemy",
              power: "physical",
              multiplier: 1,
              cannotMiss: true,
            },
            {
              id: "manifestar-sonho-chefe",
              name: "Manifestar Sonho",
              target: "self",
              summon: {
                templates: [{
                  id: "dream-besta",
                  spriteId: "dream-besta",
                  name: "Besta do Sonho",
                  side: "b",
                  maxHp: 200,
                  attack: 0,
                  imagination: 80,
                  defense: 30,
                  speed: 3,
                }],
                maxAlive: 2,
                teamMaxAlive: 2,
                durationTurns: 2,
              },
            },
          ],
        },
      ],
    }));
    const beast = state.combatants.find((combatant) => combatant.id === "besta")!;
    beast.pa = 10;
    state.queue = [beast.id];
    state.queueIndex = 0;
    state.activeId = beast.id;

    applyAction(state, { combatantId: beast.id, kind: "ability", abilityId: "hit", targetId: "hero" });

    expect(state.combatants.some((combatant) =>
      combatant.spriteId === "dream-besta" && combatant.alive,
    )).toBe(false);
  });

  it("adds Besta's ascension-ten damage bonus to later summons", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "besta-chefe",
          name: "A Besta",
          side: "b",
          maxHp: 1966,
          attack: 60,
          imagination: 146,
          defense: 50,
          speed: 3,
          passives: ["siege-beast-team-damage"],
          abilities: [{
            id: "summon-bat",
            name: "Summon Bat",
            target: "none",
            summon: {
              templates: [{
                id: "morcego-vampiro",
                name: "Morcego Vampiro",
                side: "b",
                maxHp: 580,
                attack: 62,
                imagination: 18,
                defense: 20,
                speed: 6,
              }],
            },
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
    const beast = state.combatants[0]!;
    beast.pa = 10;
    state.queue = [beast.id];
    state.activeId = beast.id;

    applyAction(state, { combatantId: beast.id, kind: "ability", abilityId: "summon-bat" });

    expect(state.combatants.find((combatant) => combatant.spriteId === "morcego-vampiro")?.base.attack).toBe(82);
  });

  it("deals minimum siege damage and makes every allied hit apply bleed at ascension eleven", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "besta-chefe",
          name: "A Besta",
          side: "b",
          maxHp: 1966,
          attack: 100,
          imagination: 0,
          defense: 50,
          speed: 3,
          precision: 100,
          critRate: 0,
          passives: ["siege-beast-team-bleed"],
          abilities: [{
            id: "besta-hit",
            name: "Besta Hit",
            target: "enemy",
            power: "physical",
            multiplier: 1,
            cannotMiss: true,
          }],
        },
        {
          id: "morcego-vampiro",
          name: "Morcego Vampiro",
          side: "b",
          maxHp: 580,
          attack: 10,
          imagination: 10,
          defense: 20,
          speed: 6,
          precision: 100,
          critRate: 0,
          abilities: [
            {
              id: "physical-hit",
              name: "Physical Hit",
              target: "enemy",
              power: "physical",
              multiplier: 1,
              cannotMiss: true,
            },
            {
              id: "imaginary-hit",
              name: "Imaginary Hit",
              target: "enemy",
              power: "imaginary",
              multiplier: 1,
              cannotMiss: true,
            },
          ],
        },
        {
          id: "hero",
          name: "Hero",
          side: "a",
          maxHp: 1000,
          attack: 10,
          imagination: 10,
          defense: 500,
          speed: 1,
          precision: 100,
          critRate: 0,
        },
      ],
    });
    const beast = state.combatants.find((combatant) => combatant.id === "besta-chefe")!;
    const bat = state.combatants.find((combatant) => combatant.id === "morcego-vampiro")!;
    const hero = state.combatants.find((combatant) => combatant.id === "hero")!;

    beast.pa = 10;
    state.queue = [beast.id];
    state.activeId = beast.id;
    applyAction(state, { combatantId: beast.id, kind: "ability", abilityId: "besta-hit", targetId: hero.id });
    expect(state.events.find((event) => event.type === "damage" && event.attackerId === beast.id)?.amount).toBe(1);
    expect(hero.effects.some((effect) => effect.kind === "bleed")).toBe(true);

    for (const abilityId of ["physical-hit", "imaginary-hit"]) {
      bat.pa = 10;
      state.queue = [bat.id];
      state.queueIndex = 0;
      state.activeId = bat.id;
      applyAction(state, { combatantId: bat.id, kind: "ability", abilityId, targetId: hero.id });
      expect(hero.effects.some((effect) => effect.kind === "bleed")).toBe(true);
    }
  });

  it("reapplies the beaver mob damage threshold after healing above it", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "attacker",
          name: "Attacker",
          side: "a",
          maxHp: 100,
          attack: 1000,
          imagination: 0,
          defense: 0,
          speed: 2,
          precision: 100,
          critRate: 0,
          abilities: [{
            id: "heavy-hit",
            name: "Heavy Hit",
            target: "enemy",
            power: "physical",
            multiplier: 1,
          }],
        },
        {
          id: "engineer",
          name: "Castor Engenheiro",
          side: "b",
          maxHp: 620,
          attack: 78,
          imagination: 28,
          defense: 0,
          speed: 1,
          passives: ["estrutura-reforcada"],
        },
        {
          id: "sawyer",
          name: "Castor Serrador",
          side: "b",
          maxHp: 500,
          attack: 92,
          imagination: 18,
          defense: 0,
          speed: 1,
          passives: ["casca-resistente"],
        },
      ],
    });
    const attacker = state.combatants[0]!;
    attacker.pa = 10;
    state.queue = [attacker.id];
    state.activeId = attacker.id;
    applyAction(state, {
      combatantId: attacker.id,
      kind: "ability",
      abilityId: "heavy-hit",
      targetId: "engineer",
    });
    expect(state.combatants[1]!.hp).toBe(62);

    state.combatants[1]!.hp = state.combatants[1]!.maxHp;
    attacker.pa = 10;
    state.queue = [attacker.id];
    state.queueIndex = 0;
    state.activeId = attacker.id;
    applyAction(state, {
      combatantId: attacker.id,
      kind: "ability",
      abilityId: "heavy-hit",
      targetId: "sawyer",
    });
    expect(state.combatants[2]!.hp).toBe(250);

    state.combatants[2]!.hp = state.combatants[2]!.maxHp;
    attacker.pa = 10;
    state.queue = [attacker.id];
    state.queueIndex = 0;
    state.activeId = attacker.id;
    applyAction(state, {
      combatantId: attacker.id,
      kind: "ability",
      abilityId: "heavy-hit",
      targetId: "sawyer",
    });
    expect(state.combatants[2]!.hp).toBe(250);
  });

  it("keeps Harold's Meditation bonus until the end of his next turn", () => {
    const state = createBattle(setup({
      speed: 16,
      critRate: 50,
      abilities: [
        {
          id: "meditacao-harold",
          name: "Meditação",
          target: "self",
          selfEffects: [{ kind: "stat", stat: "critRate", amount: 50, turns: 1 }],
        },
        { id: "hit", name: "Hit", target: "enemy", power: "physical", multiplier: 1 },
      ],
    }));
    state.combatants[0].pa = 20;
    state.queue = ["pip"];
    state.activeId = "pip";

    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "meditacao-harold", targetId: "pip" });
    expect(stat(state.combatants[0], "critRate")).toBe(100);
    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "hit", targetId: "enemy" });

    expect(stat(state.combatants[0], "critRate")).toBe(50);
    expect(state.events.find((event) => event.type === "damage")).toMatchObject({ critical: true });
  });

  it("uses Harold's low Thunder multiplier unless the strike is critical", () => {
    const damageForCritRate = (critRate: number) => {
      const state = createBattle({
        seed: 1,
        combatants: [
          {
            id: "harold",
            name: "Harold",
            side: "a",
            maxHp: 400,
            attack: 10,
            imagination: 100,
            defense: 0,
            speed: 4,
            precision: 100,
            critRate,
            abilities: [{
              id: "trovao",
              name: "Trovão!",
              target: "enemy",
              power: "imaginary",
              multiplier: 1,
              criticalMultiplier: 3,
            }],
          },
          {
            id: "enemy",
            name: "Enemy",
            side: "b",
            maxHp: 1000,
            attack: 10,
            imagination: 10,
            defense: 0,
            speed: 1,
          },
        ],
      });
      state.combatants[0]!.pa = 10;
      state.queue = ["harold"];
      state.activeId = "harold";
      applyAction(state, {
        combatantId: "harold",
        kind: "ability",
        abilityId: "trovao",
        targetId: "enemy",
      });
      return state.events.find((event) => event.type === "damage")?.amount;
    };

    expect(damageForCritRate(0)).toBe(100);
    expect(damageForCritRate(100)).toBe(300);
  });

  it("activates Pip's rules passive after a critical and consumes it on the next attack", () => {
    const state = createBattle(setup({
      speed: 16,
      critRate: 100,
      passives: ["inventando-regras"],
      abilities: [{ id: "hit", name: "Hit", target: "enemy", power: "physical", multiplier: 1 }],
    }));
    const pip = state.combatants[0];
    pip.pa = 30;
    state.queue = ["pip"];
    state.activeId = "pip";

    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "hit", targetId: "enemy" });
    expect(pip.effects.some((effect) => effect.kind === "rules-of-pip")).toBe(true);

    pip.base.precision = 0;
    pip.base.critRate = 0;
    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "hit", targetId: "enemy" });

    const pipDamage = state.events.filter((event) => event.type === "damage" && event.attackerId === "pip");
    expect(pipDamage[1]).toMatchObject({ critical: true });
    expect(state.events.some((event) => event.type === "attack-missed")).toBe(false);
    expect(pip.effects.some((effect) => effect.kind === "rules-of-pip")).toBe(false);
  });

  it("applies Uma banda grandiosa's permanent team speed and stun immunity", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "pip",
          name: "Pip",
          side: "a",
          combatClass: "Bardo",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 3,
          passives: ["uma-banda-grandiosa"],
          abilities: [{ id: "support", name: "Support", target: "self" }],
        },
        {
          id: "chirp",
          name: "Chirp",
          side: "a",
          combatClass: "Bardo",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 4,
          passives: ["duetos-amigaveis"],
          abilities: [],
        },
        {
          id: "bard-three",
          name: "Bard Three",
          side: "a",
          combatClass: "Bardo",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 5,
          abilities: [],
        },
        {
          id: "enemy",
          name: "Enemy",
          side: "b",
          maxHp: 500,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 2,
          abilities: [],
        },
      ],
    });
    expect(state.combatants.slice(0, 3).map((combatant) => stat(combatant, "speed"))).toEqual([4, 7, 6]);
    state.combatants[0].pa = 10;
    state.queue = ["pip"];
    state.activeId = "pip";

    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "support", targetId: "pip" });

    expect(state.combatants.slice(0, 3).every((combatant) =>
      combatant.effects.some((effect) => effect.kind === "stun-immunity"),
    )).toBe(true);
    expect(state.events.some((event) =>
      event.type === "pa-gained" && event.sourceId === "uma-banda-grandiosa" && event.amount === 3,
    )).toBe(true);

    const enemy = state.combatants[3];
    enemy.abilities = [{
      id: "stun-hit",
      name: "Stun Hit",
      target: "enemy",
      effects: [{ kind: "stun", turns: 1 }],
    }];
    enemy.pa = 10;
    state.queue = [enemy.id];
    state.queueIndex = 0;
    state.activeId = enemy.id;
    applyAction(state, { combatantId: enemy.id, kind: "ability", abilityId: "stun-hit", targetId: "pip" });
    expect(state.combatants[0].effects.some((effect) => effect.kind === "stun")).toBe(false);
  });

  it("upgrades cooperative bleed damage while refreshing only its duration", () => {
    for (const [adventurerCount, bonus] of [[2, 10], [3, 15]] as const) {
      const allies = Array.from({ length: adventurerCount - 1 }, (_, index) => ({
        id: `adventurer-${index}`,
        name: `Adventurer ${index}`,
        side: "a" as const,
        combatClass: "Aventureiro",
        maxHp: 100,
        attack: 10,
        imagination: 10,
        defense: 0,
        speed: 2,
        abilities: [],
      }));
      const state = createBattle({
        seed: 1,
        combatants: [
          {
            id: "sophie",
            name: "Sophie",
            side: "a",
            combatClass: "Aventureiro",
            maxHp: 100,
            attack: 10,
            imagination: 10,
            defense: 0,
            speed: 6,
            critRate: 0,
            passives: ["cooperacao-aditiva"],
            abilities: [
              { id: "bleed", name: "Bleed", target: "enemy", power: "physical", multiplier: 0.1, effects: [{ kind: "bleed", turns: 2 }] },
              { id: "refresh", name: "Refresh", target: "enemy", power: "physical", multiplier: 0.1, effects: [{ kind: "bleed", turns: 4 }] },
            ],
          },
          ...allies,
          {
            id: "enemy",
            name: "Enemy",
            side: "b",
            maxHp: 500,
            attack: 10,
            imagination: 10,
            defense: 0,
            speed: 2,
            abilities: [],
          },
        ],
      });
      state.combatants[0].pa = 20;
      state.queue = ["sophie"];
      state.activeId = "sophie";

      applyAction(state, { combatantId: "sophie", kind: "ability", abilityId: "bleed", targetId: "enemy" });
      applyAction(state, { combatantId: "sophie", kind: "ability", abilityId: "refresh", targetId: "enemy" });

      const bleed = state.combatants.find((combatant) => combatant.id === "enemy")!
        .effects.find((effect) => effect.kind === "bleed");
      expect(bleed).toMatchObject({ amount: bonus, turnsLeft: 4 });

      const enemy = state.combatants.find((combatant) => combatant.id === "enemy")!;
      enemy.pa = 10;
      state.queue = [enemy.id];
      state.queueIndex = 0;
      state.activeId = enemy.id;
      applyAction(state, { combatantId: enemy.id, kind: "pass" });
      const bleedDamage = state.events.find((event) => event.type === "bleed-damage" && event.combatantId === enemy.id);
      expect(Number(bleedDamage?.amount)).toBeCloseTo(500 * (0.05 + bonus / 100));
    }
  });

  it("triggers Dazy's healing and Hazard's PA bonuses when an ally passes", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "pip",
          name: "Pip",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 6,
          abilities: [],
        },
        {
          id: "dazy",
          name: "Dazy",
          side: "a",
          maxHp: 100,
          hp: 50,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 3,
          passives: ["momento-paz"],
          abilities: [],
        },
        {
          id: "hazard",
          name: "Hazard",
          side: "b",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 4,
          passives: ["oportunista-hazard"],
          abilities: [],
        },
      ],
    });
    state.combatants[0].pa = 10;
    state.queue = ["pip"];
    state.activeId = "pip";

    applyAction(state, { combatantId: "pip", kind: "pass" });

    expect(state.combatants[1].hp).toBe(65);
    expect(state.combatants[2].pa).toBe(10);
  });

  it("gives Hazard 10 PA and the immediate next turn when an opponent misses", () => {
    const stateAfterMiss = (attackerPa: number) => {
      const state = createBattle({
        seed: 1,
        combatants: [
          {
            id: "attacker",
            name: "Attacker",
            side: "a",
            maxHp: 100,
            attack: 10,
            imagination: 10,
            defense: 10,
            speed: 4,
            precision: 0,
            abilities: [{
              id: "miss",
              name: "Miss",
              target: "enemy",
              power: "physical",
              multiplier: 1,
            }],
          },
          {
            id: "hazard",
            name: "Hazard",
            side: "b",
            maxHp: 100,
            attack: 10,
            imagination: 10,
            defense: 10,
            speed: 4,
            passives: ["oportunista-hazard"],
          },
        ],
      });
      state.round = 1;
      state.combatants[0]!.pa = attackerPa;
      state.queue = ["attacker", "hazard"];
      state.activeId = "attacker";

      applyAction(state, {
        combatantId: "attacker",
        kind: "ability",
        abilityId: "miss",
        targetId: "hazard",
      });
      return state;
    };

    const spentTurn = stateAfterMiss(10);
    expect(spentTurn.combatants[1]!.pa).toBe(10);
    expect(spentTurn.activeId).toBe("hazard");
    expect(spentTurn.queue.slice(spentTurn.queueIndex)).toEqual(["hazard"]);
    expect(spentTurn.events.some((event) =>
      event.type === "pa-gained" && event.targetId === "hazard" && event.amount === 10,
    )).toBe(true);

    const remainingAction = stateAfterMiss(20);
    expect(remainingAction.activeId).toBe("hazard");
    expect(remainingAction.queue.slice(remainingAction.queueIndex)).toEqual(["hazard", "attacker"]);
  });

  it("reduces accuracy against Toby by forty percentage points", () => {
    const state = createBattle({
      seed: 2,
      combatants: [
        {
          id: "toby",
          name: "Toby",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 3,
          passives: ["dancinha"],
          abilities: [],
        },
        {
          id: "enemy",
          name: "Enemy",
          side: "b",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 4,
          precision: 100,
          critRate: 0,
          abilities: [{ id: "hit", name: "Hit", target: "enemy", power: "physical", multiplier: 1 }],
        },
      ],
    });
    state.combatants[1].pa = 10;
    state.queue = ["enemy"];
    state.activeId = "enemy";

    applyAction(state, { combatantId: "enemy", kind: "ability", abilityId: "hit", targetId: "toby" });

    expect(state.events.some((event) => event.type === "attack-missed" && event.targetId === "toby")).toBe(true);
  });

  it("grants Harold's team a temporary critical-rate buff on his critical hits", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "harold",
          name: "Harold",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 6,
          critRate: 100,
          passives: ["poder-excesso"],
          abilities: [{ id: "hit", name: "Hit", target: "enemy", power: "physical", multiplier: 1 }],
        },
        {
          id: "ally",
          name: "Ally",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 3,
          critRate: 20,
          abilities: [],
        },
        {
          id: "enemy",
          name: "Enemy",
          side: "b",
          maxHp: 500,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 2,
          abilities: [],
        },
      ],
    });
    state.combatants[0].pa = 10;
    state.queue = ["harold"];
    state.activeId = "harold";

    applyAction(state, { combatantId: "harold", kind: "ability", abilityId: "hit", targetId: "enemy" });

    expect(stat(state.combatants[1], "critRate")).toBe(30);
    expect(state.combatants[1].effects.find((effect) => effect.stat === "critRate"))
      .toMatchObject({ amount: 10, turnsLeft: 2 });
  });

  it("gives Dazy PA for support actions and still ends her turn after using an item", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "dazy",
          name: "Dazy",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 47,
          defense: 10,
          speed: 6,
          passives: ["acao-suporte"],
          items: [{ id: "potion", name: "Potion", charges: 2, target: "self", heal: { flat: 1 } }],
          abilities: [{ id: "support", name: "Support", target: "ally", heal: { flat: 1 } }],
        },
        {
          id: "enemy",
          name: "Enemy",
          side: "b",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 2,
          abilities: [],
        },
      ],
    });
    state.combatants[0].pa = 10;
    state.queue = ["dazy", "enemy"];
    state.activeId = "dazy";

    applyAction(state, { combatantId: "dazy", kind: "ability", abilityId: "support", targetId: "dazy" });
    expect(state.combatants[0].pa).toBe(4);
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "pa-gained",
      targetId: "dazy",
      amount: 4,
      sourceId: "acao-suporte",
    }));

    state.combatants[0].pa = 20;
    state.queue = ["dazy", "enemy"];
    state.queueIndex = 0;
    state.activeId = "dazy";
    applyAction(state, { combatantId: "dazy", kind: "item", itemId: "potion", targetId: "dazy" });
    expect(state.activeId).toBe("enemy");
    expect(state.combatants[0].items[0].charges).toBe(1);

    const ordinary = createBattle(setup({
      items: [{ id: "potion", name: "Potion", charges: 1, target: "self", heal: { flat: 1 } }],
    }));
    ordinary.combatants[0].pa = 20;
    ordinary.queue = ["pip", "enemy"];
    ordinary.activeId = "pip";
    applyAction(ordinary, { combatantId: "pip", kind: "item", itemId: "potion", targetId: "pip" });
    expect(ordinary.activeId).toBe("enemy");
  });

  it("keeps Pip threatened only while above seventy-five percent health", () => {
    const state = createBattle(setup({
      hp: 480,
      passives: ["constante-ameaca"],
    }));
    const pip = state.combatants[0];
    expect(pip.effects.some((effect) => effect.kind === "threat")).toBe(true);

    const enemy = state.combatants[1];
    enemy.base.attack = 100;
    enemy.base.critRate = 0;
    enemy.abilities = [{ id: "hit", name: "Hit", target: "enemy", power: "physical", multiplier: 1 }];
    enemy.pa = 10;
    state.queue = [enemy.id];
    state.activeId = enemy.id;
    applyAction(state, { combatantId: enemy.id, kind: "ability", abilityId: "hit", targetId: pip.id });

    expect(pip.hp / pip.maxHp).toBeLessThan(0.75);
    expect(pip.effects.some((effect) => effect.kind === "threat")).toBe(false);
  });

  it("counterattacks a physical attacker with Sophie's defense passive", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "sophie",
          name: "Sophie",
          side: "a",
          maxHp: 100,
          attack: 40,
          imagination: 10,
          defense: 10,
          speed: 2,
          passives: ["sistema-defesa"],
          abilities: [],
        },
        {
          id: "enemy",
          name: "Enemy",
          side: "b",
          maxHp: 200,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 6,
          critRate: 0,
          abilities: [{ id: "hit", name: "Hit", target: "enemy", power: "physical", multiplier: 1 }],
        },
      ],
    });
    state.combatants[1].pa = 10;
    state.queue = ["enemy"];
    state.activeId = "enemy";

    applyAction(state, { combatantId: "enemy", kind: "ability", abilityId: "hit", targetId: "sophie" });

    expect(state.events.find((event) => event.type === "damage" && event.abilityId === "sistema-defesa"))
      .toMatchObject({ attackerId: "sophie", targetId: "enemy", amount: 19 });
  });

  it("seals an attacker's ability after Oswaldo is hit", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "oswaldo",
          name: "Oswaldo",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 2,
          passives: ["corpo-amaldicoado"],
          abilities: [],
        },
        {
          id: "enemy",
          name: "Enemy",
          side: "b",
          maxHp: 200,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 6,
          critRate: 0,
          abilities: [{ id: "hit", name: "Hit", target: "enemy", power: "physical", multiplier: 1 }],
        },
      ],
    });
    state.combatants[1].pa = 10;
    state.queue = ["enemy"];
    state.activeId = "enemy";
    applyAction(state, { combatantId: "enemy", kind: "ability", abilityId: "hit", targetId: "oswaldo" });

    expect(state.combatants[1].effects).toContainEqual(expect.objectContaining({
      kind: "ability-seal",
      abilityId: "hit",
      turnsLeft: 1,
    }));
    state.combatants[1].pa = 10;
    state.queue = ["enemy"];
    state.queueIndex = 0;
    state.activeId = "enemy";
    expect(() => applyAction(state, {
      combatantId: "enemy",
      kind: "ability",
      abilityId: "hit",
      targetId: "oswaldo",
    })).toThrow("This ability is disabled for this turn.");
  });

  it("allows a prepared attack to resolve after its ability is sealed", () => {
    const state = createBattle(setup({
      abilities: [{
        id: "prepared-hit",
        name: "Prepared Hit",
        target: "enemy",
        power: "physical",
        multiplier: 1,
        prepareNextAttackMultiplier: 2,
      }],
    }));
    state.combatants[1]!.passives.push("corpo-amaldicoado");
    state.combatants[0]!.pa = 10;
    state.queue = ["pip"];
    state.queueIndex = 0;
    state.activeId = "pip";

    applyAction(state, {
      combatantId: "pip",
      kind: "ability",
      abilityId: "prepared-hit",
      targetId: "enemy",
    });
    expect(state.combatants[0]!.pendingAttack).toBeDefined();
    expect(state.combatants[0]!.effects).toContainEqual(expect.objectContaining({
      kind: "ability-seal",
      abilityId: "prepared-hit",
    }));

    state.combatants[0]!.pa = 10;
    state.queue = ["pip"];
    state.queueIndex = 0;
    state.activeId = "pip";
    expect(() => applyAction(state, {
      combatantId: "pip",
      kind: "ability",
      abilityId: "prepared-hit",
      targetId: "enemy",
    })).not.toThrow();
    expect(state.combatants[0]!.pendingAttack).toBeUndefined();
  });

  it("passes the turn when a prepared attack's target was defeated", () => {
    const state = createBattle(setup({
      abilities: [{
        id: "prepared-hit",
        name: "Prepared Hit",
        target: "enemy",
        power: "physical",
        multiplier: 1,
        prepareNextAttackMultiplier: 2,
      }],
    }));
    state.combatants[0]!.pa = 10;
    state.queue = ["pip"];
    state.queueIndex = 0;
    state.activeId = "pip";

    applyAction(state, {
      combatantId: "pip",
      kind: "ability",
      abilityId: "prepared-hit",
      targetId: "enemy",
    });
    state.combatants[1]!.hp = 0;
    state.combatants[1]!.alive = false;
    state.combatants[0]!.pa = 10;
    state.queue = ["pip"];
    state.queueIndex = 0;
    state.activeId = "pip";

    expect(() => applyAction(state, {
      combatantId: "pip",
      kind: "ability",
      abilityId: "prepared-hit",
      targetId: "enemy",
    })).not.toThrow();
    expect(state.combatants[0]!.pendingAttack).toBeUndefined();
    expect(state.actions[state.actions.length - 1]).toEqual({
      combatantId: "pip",
      kind: "pass",
    });
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "turn-passed",
      combatantId: "pip",
    }));
  });

  it("gives Bass a free attack when an ally hits from Hidden", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "pip",
          name: "Pip",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 6,
          critRate: 0,
          abilities: [{ id: "hit", name: "Hit", target: "enemy", power: "physical", multiplier: 1 }],
        },
        {
          id: "bass",
          name: "Bass",
          side: "a",
          maxHp: 100,
          attack: 40,
          imagination: 10,
          defense: 10,
          speed: 2,
          passives: ["trabalho-sombras"],
          abilities: [],
        },
        {
          id: "enemy",
          name: "Enemy",
          side: "b",
          maxHp: 200,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 2,
          abilities: [],
        },
      ],
    });
    const pip = state.combatants[0];
    pip.effects.push({ id: "hidden", kind: "hidden", turnsLeft: 1 });
    pip.pa = 10;
    state.queue = ["pip"];
    state.activeId = "pip";

    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "hit", targetId: "enemy" });

    expect(state.events.find((event) => event.type === "damage" && event.abilityId === "trabalho-sombras"))
      .toMatchObject({ attackerId: "bass", targetId: "enemy", amount: 38 });
  });

  it("turns Clare's critical-heal overflow into a round-long Attack bonus", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "clare",
          name: "Clare",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 6,
          critRate: 100,
          passives: ["voz-divina", "fe-transbordante"],
          abilities: [{ id: "heal", name: "Heal", target: "ally", heal: { flat: 20 } }],
        },
        {
          id: "ally",
          name: "Ally",
          side: "a",
          maxHp: 100,
          hp: 90,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 2,
          abilities: [],
        },
        {
          id: "enemy",
          name: "Enemy",
          side: "b",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 2,
          abilities: [],
        },
      ],
    });
    state.combatants[0].pa = 10;
    state.queue = ["clare"];
    state.activeId = "clare";

    applyAction(state, { combatantId: "clare", kind: "ability", abilityId: "heal", targetId: "ally" });

    expect(state.combatants[1].hp).toBe(100);
    expect(stat(state.combatants[1], "attack")).toBe(16);
    expect(state.events.find((event) => event.type === "healed" && event.healerId === "clare"))
      .toMatchObject({ critical: true, overflow: 30 });
  });

  it("heals Rufus after a teammate lands a critical hit", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "pip",
          name: "Pip",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 6,
          critRate: 100,
          abilities: [{ id: "hit", name: "Hit", target: "enemy", power: "physical", multiplier: 1 }],
        },
        {
          id: "rufus",
          name: "Rufus",
          side: "a",
          maxHp: 100,
          hp: 50,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 2,
          passives: ["luz-guia"],
          abilities: [],
        },
        {
          id: "enemy",
          name: "Enemy",
          side: "b",
          maxHp: 200,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 2,
          abilities: [],
        },
      ],
    });
    state.combatants[0].pa = 10;
    state.queue = ["pip"];
    state.activeId = "pip";

    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "hit", targetId: "enemy" });

    expect(state.combatants[1].hp).toBe(60);
  });

  it("grants Henrietta critical chance after an ally falls below thirty percent health", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "henrietta",
          name: "Henrietta",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 2,
          passives: ["mae-furiosa"],
          abilities: [],
        },
        {
          id: "ally",
          name: "Ally",
          side: "a",
          maxHp: 100,
          hp: 40,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 2,
          abilities: [],
        },
        {
          id: "enemy",
          name: "Enemy",
          side: "b",
          maxHp: 200,
          attack: 20,
          imagination: 10,
          defense: 0,
          speed: 6,
          critRate: 0,
          abilities: [{ id: "hit", name: "Hit", target: "enemy", power: "physical", multiplier: 1 }],
        },
      ],
    });
    state.combatants[2].pa = 10;
    state.queue = ["enemy"];
    state.activeId = "enemy";

    applyAction(state, { combatantId: "enemy", kind: "ability", abilityId: "hit", targetId: "ally" });

    expect(state.combatants[1].hp).toBe(20);
    expect(stat(state.combatants[0], "critRate")).toBe(30);
    expect(stat(state.combatants[0], "precision")).toBe(100);
  });

  it("lets the Rat King borrow allied Rogues' active abilities and gain their attack bonus", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "rei-rato",
          name: "O Rei Rato",
          side: "a",
          combatClass: "Ladino",
          maxHp: 100,
          attack: 30,
          imagination: 10,
          defense: 0,
          speed: 4,
          passives: ["mestre-ruas"],
          abilities: [],
        },
        {
          id: "bass",
          name: "Bass",
          side: "a",
          combatClass: "Ladino",
          maxHp: 100,
          attack: 40,
          imagination: 10,
          defense: 0,
          speed: 4,
          abilities: [{
            id: "batedor-carteiras",
            name: "Batedor",
            description: "Causa 1x de dano físico.",
            target: "enemy",
            power: "physical",
            multiplier: 1,
          }],
        },
        {
          id: "chirp",
          name: "Chirp",
          side: "a",
          combatClass: "Bardo",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 4,
          abilities: [{ id: "melodia-acao", name: "Melodia", target: "ally", gainPA: 7 }],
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

    const ratKing = state.combatants[0];
    expect(stat(ratKing, "attack")).toBe(40);
    expect(ratKing.abilities.map((ability) => ability.id)).toContain("batedor-carteiras");
    expect(ratKing.abilities.find((ability) => ability.id === "batedor-carteiras")?.description)
      .toBe("Causa 1x de dano físico.");
    expect(ratKing.abilities.map((ability) => ability.id)).not.toContain("melodia-acao");
  });

  it("stuns Sophie for two turns and heals only on the second", () => {
    const state = createBattle(setup({
      id: "sophie",
      name: "Sophie",
      hp: 50,
      maxHp: 100,
      speed: 16,
      abilities: [{
        id: "dormir-sophie",
        name: "Dormir",
        target: "self",
        selfEffects: [{ kind: "stun", turns: 2 }],
        stunnedTurnHealingFractions: [0, 0.25],
      }],
    }));
    const sophie = state.combatants[0];
    sophie.pa = 30;
    state.queue = ["sophie"];
    state.activeId = "sophie";

    applyAction(state, { combatantId: "sophie", kind: "ability", abilityId: "dormir-sophie", targetId: "sophie" });
    expect(sophie.hp).toBe(50);
    expect(sophie.effects.find((effect) => effect.kind === "stun")?.turnsLeft).toBe(2);

    applyAction(state, { combatantId: "sophie", kind: "pass" });
    expect(sophie.hp).toBe(50);
    expect(sophie.effects.find((effect) => effect.kind === "stun")?.turnsLeft).toBe(1);
    state.activeId = "sophie";
    state.queueIndex = 0;
    applyAction(state, { combatantId: "sophie", kind: "pass" });
    expect(sophie.hp).toBe(75);
    expect(sophie.effects.some((effect) => effect.kind === "stun")).toBe(false);
  });

  it("uses the same two-turn sleep sequence for the Rat King", () => {
    const state = createBattle(setup({
      id: "rei-rato",
      name: "O Rei Rato",
      hp: 50,
      maxHp: 100,
      speed: 16,
      abilities: [{
        id: "dormir-rei-rato",
        name: "Dormir",
        target: "self",
        selfEffects: [{ kind: "stun", turns: 2 }],
        stunnedTurnHealingFractions: [0, 0.3],
      }],
    }));
    const ratKing = state.combatants[0];
    ratKing.pa = 30;
    state.queue = ["rei-rato"];
    state.activeId = "rei-rato";

    applyAction(state, { combatantId: "rei-rato", kind: "ability", abilityId: "dormir-rei-rato", targetId: "rei-rato" });
    expect(ratKing.hp).toBe(50);
    applyAction(state, { combatantId: "rei-rato", kind: "pass" });
    expect(ratKing.hp).toBe(50);
    state.activeId = "rei-rato";
    state.queueIndex = 0;
    applyAction(state, { combatantId: "rei-rato", kind: "pass" });
    expect(ratKing.hp).toBe(80);
    expect(ratKing.effects.some((effect) => effect.kind === "stun")).toBe(false);
  });

  it("lets Bass pass and keep a critical-rate bonus through his next action", () => {
    let state = startRound(createBattle(setup({
      id: "bass",
      name: "Bass",
      speed: 16,
      critRate: 0,
      abilities: [
        {
          id: "fuga-tatica",
          name: "Fuga Tática",
          target: "self",
          passTurn: true,
          selfEffects: [{ kind: "stat", stat: "critRate", amount: 100, turns: 1 }],
        },
        { id: "hit", name: "Hit", target: "enemy", power: "physical", multiplier: 1 },
      ],
    })));
    const bass = state.combatants[0];
    expect(state.activeId).toBe("bass");

    applyAction(state, { combatantId: "bass", kind: "ability", abilityId: "fuga-tatica", targetId: "bass" });
    expect(bass.pa).toBe(10);
    expect(state.events.some((event) => event.type === "turn-passed" && event.combatantId === "bass")).toBe(true);
    expect(stat(bass, "critRate")).toBe(100);
    expect(state.activeId).toBeNull();

    startRound(state);
    expect(state.activeId).toBe("bass");
    applyAction(state, { combatantId: "bass", kind: "ability", abilityId: "hit", targetId: "enemy" });
    expect(state.events.find((event) => event.type === "damage" && event.attackerId === "bass"))
      .toMatchObject({ critical: true });
    expect(stat(bass, "critRate")).toBe(0);
  });

  it("only lets Bass's smoke bomb hide a selected Rogue", () => {
    const makeState = () => createBattle({
      seed: 1,
      combatants: [
        {
          id: "bass",
          name: "Bass",
          side: "a",
          combatClass: "Ladino",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 4,
          abilities: [{
            id: "bomba-fumaca",
            name: "Bomba de Fumaça",
            target: "ally",
            targetMustHaveClass: "Ladino",
            effects: [{ kind: "hidden", turns: 1 }],
          }],
        },
        {
          id: "rogue",
          name: "Rogue",
          side: "a",
          combatClass: "Ladino",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 4,
        },
        {
          id: "bard",
          name: "Bard",
          side: "a",
          combatClass: "Bardo",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 4,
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

    const state = makeState();
    state.combatants[0].pa = 10;
    state.activeId = "bass";
    state.queue = ["bass"];

    applyAction(state, { combatantId: "bass", kind: "ability", abilityId: "bomba-fumaca", targetId: "rogue" });
    expect(state.combatants[1].effects.some((effect) => effect.kind === "hidden")).toBe(true);
    expect(state.combatants[2].effects.some((effect) => effect.kind === "hidden")).toBe(false);

    const invalidTargetState = makeState();
    invalidTargetState.combatants[0].pa = 10;
    invalidTargetState.activeId = "bass";
    invalidTargetState.queue = ["bass"];
    expect(() => applyAction(invalidTargetState, {
      combatantId: "bass",
      kind: "ability",
      abilityId: "bomba-fumaca",
      targetId: "bard",
    })).toThrow("only target a Ladino");
  });

  it("lets Skunk act with an extra flask at low PA, while passing preserves it", () => {
    const makeState = () => createBattle(setup({
      id: "skunk",
      name: "Skunk",
      speed: 0,
      extraFlasks: 1,
      passives: ["setup-laboratorio"],
      abilities: [{ id: "hit", name: "Hit", target: "enemy", power: "physical", multiplier: 1 }],
    }));

    const flaskAction = startRound(makeState());
    const skunk = flaskAction.combatants[0];
    expect(flaskAction.activeId).toBe("skunk");
    const paBeforeAttack = skunk.pa;
    applyAction(flaskAction, { combatantId: "skunk", kind: "ability", abilityId: "hit", targetId: "enemy" });
    expect(skunk.extraFlasks).toBe(0);
    expect(skunk.pa).toBe(paBeforeAttack);
    expect(flaskAction.events.some((event) => event.type === "resource-spent")).toBe(true);

    const savedFlask = startRound(makeState());
    const savedSkunk = savedFlask.combatants[0];
    applyAction(savedFlask, { combatantId: "skunk", kind: "pass" });
    expect(savedSkunk.extraFlasks).toBe(1);
    expect(savedSkunk.pa).toBe(0);
  });

  it("applies Leonard's attack modifiers and clears them after his next action", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "leonard",
          name: "Leonard",
          side: "a",
          maxHp: 100,
          attack: 80,
          imagination: 30,
          defense: 30,
          speed: 4,
          abilities: [
            {
              id: "estocada",
              name: "Estocada",
              target: "enemy",
              power: "physical",
              multiplier: 1,
              selfEffects: [{ kind: "stat", stat: "attack", amount: 10 }],
            },
            {
              id: "golpe-surdina",
              name: "Golpe na surdina",
              target: "enemy",
              power: "physical",
              multiplier: 2,
              selfEffects: [{ kind: "stat", stat: "attack", amount: -20 }],
            },
          ],
        },
        {
          id: "enemy",
          name: "Enemy",
          side: "b",
          maxHp: 500,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
          abilities: [],
        },
      ],
    });
    const leonard = state.combatants[0];
    leonard.pa = 30;
    state.queue = ["leonard"];
    state.activeId = "leonard";

    applyAction(state, { combatantId: "leonard", kind: "ability", abilityId: "estocada", targetId: "enemy" });
    expect(stat(leonard, "attack")).toBe(90);
    applyAction(state, { combatantId: "leonard", kind: "ability", abilityId: "golpe-surdina", targetId: "enemy" });
    expect(stat(leonard, "attack")).toBe(70);
  });

  it("activates Oliver's pass-stage defense, threat, reflection, and reset", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "oliver",
          name: "Oliver",
          side: "a",
          maxHp: 300,
          attack: 20,
          imagination: 20,
          defense: 10,
          speed: 1,
          passives: ["devagar-sempre"],
          abilities: [{ id: "hit", name: "Hit", target: "enemy", power: "physical", multiplier: 1 }],
        },
        {
          id: "ally",
          name: "Ally",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 5,
          speed: 1,
          abilities: [],
        },
        {
          id: "enemy",
          name: "Enemy",
          side: "b",
          maxHp: 200,
          attack: 100,
          imagination: 10,
          defense: 0,
          speed: 1,
          abilities: [{ id: "hit", name: "Hit", target: "enemy", power: "physical", multiplier: 1 }],
        },
      ],
    });
    const oliver = state.combatants[0];
    const ally = state.combatants[1];
    const enemy = state.combatants[2];
    oliver.pa = 40;
    state.queue = ["oliver"];
    state.activeId = "oliver";

    applyAction(state, { combatantId: "oliver", kind: "pass" });
    expect(stat(oliver, "defense")).toBe(30);
    applyAction(state, { combatantId: "oliver", kind: "pass" });
    expect(oliver.effects.some((effect) => effect.kind === "threat")).toBe(true);
    applyAction(state, { combatantId: "oliver", kind: "pass" });
    expect(stat(ally, "defense")).toBe(25);

    enemy.pa = 10;
    state.queue = ["enemy"];
    state.queueIndex = 0;
    state.activeId = "enemy";
    applyAction(state, { combatantId: "enemy", kind: "ability", abilityId: "hit", targetId: "oliver" });
    expect(state.events.some((event) => event.abilityId === "devagar-sempre" && event.type === "damage")).toBe(true);

    oliver.pa = 10;
    state.queue = ["oliver"];
    state.queueIndex = 0;
    state.activeId = "oliver";
    applyAction(state, { combatantId: "oliver", kind: "ability", abilityId: "hit", targetId: "enemy" });
    expect(oliver.slowSteadyPassCount).toBe(0);
    expect(state.combatants.every((combatant) =>
      combatant.effects.every((effect) => effect.sourceId !== "devagar-sempre"),
    )).toBe(true);
  });

  it("applies Fofoqueiro Vulnerável after Leonard takes a single-target hit", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "leonard",
          name: "Leonard",
          side: "a",
          maxHp: 100,
          attack: 80,
          imagination: 30,
          defense: 0,
          speed: 4,
          passives: ["fofoqueiro-vulneravel"],
          abilities: [{ id: "hit", name: "Hit", target: "enemy", power: "physical", multiplier: 1 }],
        },
        {
          id: "enemy",
          name: "Enemy",
          side: "b",
          maxHp: 500,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
          abilities: [{ id: "hit", name: "Hit", target: "enemy", power: "physical", multiplier: 1 }],
        },
      ],
    });
    const leonard = state.combatants[0];
    state.combatants[1].pa = 10;
    state.queue = ["enemy"];
    state.activeId = "enemy";

    applyAction(state, { combatantId: "enemy", kind: "ability", abilityId: "hit", targetId: "leonard" });
    expect(stat(leonard, "attack")).toBe(60);
    expect(leonard.effects.some((effect) => effect.kind === "hidden")).toBe(true);

    leonard.pa = 10;
    state.queue = ["leonard"];
    state.queueIndex = 0;
    state.activeId = "leonard";
    applyAction(state, { combatantId: "leonard", kind: "ability", abilityId: "hit", targetId: "enemy" });
    expect(stat(leonard, "attack")).toBe(80);
    expect(leonard.effects.some((effect) => effect.kind === "stat" && effect.stat === "attack")).toBe(false);
  });

  it("hands an exhausted enemy queue to the UI round-start state", () => {
    const state = startRound(createBattle(setup()));
    state.combatants[0].pa = 0;
    state.combatants[1].pa = 10;
    state.queue = ["enemy"];
    state.queueIndex = 0;
    state.activeId = "enemy";

    applyAction(state, { combatantId: "enemy", kind: "pass" });

    expect(state.phase).toBe("round-start");
    expect(state.queueIndex).toBe(1);
    expect(state.activeId).toBeNull();
  });

  it("charges written ability costs instead of ten PA", () => {
    const state = createBattle(setup({
      speed: 6,
      abilities: [{
        id: "costly",
        name: "Costly",
        cost: 15,
        target: "enemy",
        power: "physical",
        multiplier: 1,
      }],
    }));
    state.combatants[0].pa = 11;
    state.queue = ["pip"];
    state.queueIndex = 0;
    state.activeId = "pip";
    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "costly", targetId: "enemy" });
    expect(state.combatants[0].pa).toBe(-4);
  });

  it("applies bleed after the carrier acts", () => {
    const state = createBattle(setup({
      speed: 6,
      abilities: [{
        id: "bleed",
        name: "Bleed",
        target: "enemy",
        power: "physical",
        multiplier: 1,
        effects: [{ kind: "bleed", chance: 1, turns: 2 }],
      }],
    }));
    state.combatants[0].pa = 10;
    state.queue = ["pip"];
    state.queueIndex = 0;
    state.activeId = "pip";
    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "bleed", targetId: "enemy" });
    expect(state.combatants[1].effects.some((effect) => effect.kind === "bleed")).toBe(true);

    state.activeId = "enemy";
    state.queue = ["enemy"];
    state.queueIndex = 0;
    state.combatants[1].pa = 10;
    applyAction(state, { combatantId: "enemy", kind: "pass" });
    expect(state.combatants[1].effects.some((effect) => effect.kind === "bleed")).toBe(true);
  });

  it("applies stun as a skipped turn and removes the effect", () => {
    const state = createBattle(setup({
      speed: 6,
      abilities: [{
        id: "stun",
        name: "Stun",
        target: "enemy",
        effects: [{ kind: "stun", chance: 1, turns: 1 }],
      }],
    }));
    state.combatants[0].pa = 10;
    state.queue = ["pip"];
    state.queueIndex = 0;
    state.activeId = "pip";
    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "stun", targetId: "enemy" });
    expect(state.combatants[1].effects.some((effect) => effect.kind === "stun")).toBe(true);

    state.queue = ["enemy"];
    state.queueIndex = 0;
    state.activeId = "enemy";
    state.combatants[1].pa = 10;
    applyAction(state, { combatantId: "enemy", kind: "pass" });
    expect(state.combatants[1].effects.some((effect) => effect.kind === "stun")).toBe(false);
  });

  it("prevents a combatant stunned last round from being stunned again", () => {
    const state = createBattle(setup({
      abilities: [{
        id: "stun",
        name: "Stun",
        target: "enemy",
        effects: [{ kind: "stun", chance: 1, turns: 1 }],
      }],
    }));
    const target = state.combatants[1];
    const stunTarget = (round: number) => {
      state.round = round;
      state.combatants[0].pa = 10;
      state.queue = ["pip"];
      state.queueIndex = 0;
      state.activeId = "pip";
      applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "stun", targetId: "enemy" });
    };

    stunTarget(1);
    expect(target.lastStunnedRound).toBe(1);
    expect(target.effects.some((effect) => effect.kind === "stun")).toBe(true);

    target.effects = target.effects.filter((effect) => effect.kind !== "stun");
    stunTarget(2);
    expect(target.effects.some((effect) => effect.kind === "stun")).toBe(false);
    expect(target.lastStunnedRound).toBe(1);

    stunTarget(3);
    expect(target.effects.some((effect) => effect.kind === "stun")).toBe(true);
    expect(target.lastStunnedRound).toBe(3);
  });

  it("copies the last offensive ability at half its multiplier", () => {
    const state = createBattle(setup({
      critRate: 0,
    }));
    state.lastAbility = {
      id: "copied",
      name: "Copied",
      target: "enemy",
      power: "physical",
      multiplier: 2,
    };
    state.combatants[1].base.critRate = 0;
    state.combatants[1].abilities = [{
      id: "imitar",
      name: "Imitar",
      target: "enemy",
      copyLastAbility: true,
    }];
    state.combatants[1].pa = 10;
    state.queue = ["enemy"];
    state.queueIndex = 0;
    state.activeId = "enemy";

    applyAction(state, {
      combatantId: "enemy",
      kind: "ability",
      abilityId: "imitar",
      targetId: "pip",
    });

    expect(state.events.find((event) => event.type === "damage")).toMatchObject({
      abilityId: "imitar",
      amount: 17,
    });
  });

  it("uses Imagination as defense while Alta proteção is active", () => {
    const state = createBattle(setup({
      abilities: [{
        id: "alta-protecao",
        name: "Alta proteção",
        target: "self",
        selfEffects: [{ kind: "imagination-defense", turns: 1 }],
      }],
    }));
    state.combatants[0].pa = 10;
    state.queue = ["pip"];
    state.activeId = "pip";
    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "alta-protecao", targetId: "pip" });

    const enemy = state.combatants[1];
    enemy.base.critRate = 0;
    enemy.abilities = [{ id: "hit", name: "Hit", target: "enemy", power: "physical", multiplier: 1 }];
    enemy.pa = 10;
    state.queue = [enemy.id];
    state.queueIndex = 0;
    state.activeId = enemy.id;
    applyAction(state, { combatantId: enemy.id, kind: "ability", abilityId: "hit", targetId: "pip" });

    expect(state.events.find((event) => event.type === "damage" && event.attackerId === enemy.id))
      .toMatchObject({ amount: 16 });
  });

  it("applies Camuflar's accuracy penalty to attacks against its recipients", () => {
    const state = createBattle({
      seed: 2,
      combatants: [
        {
          id: "leonard",
          name: "Leonard",
          side: "a",
          maxHp: 400,
          attack: 30,
          imagination: 30,
          defense: 30,
          speed: 6,
          abilities: [{
            id: "camuflar",
            name: "Camuflar",
            target: "self",
            camouflage: { amount: 35, turns: 3, alliesBelowHealthFraction: 0.3 },
          }],
        },
        {
          id: "enemy",
          name: "Enemy",
          side: "b",
          maxHp: 400,
          attack: 20,
          imagination: 20,
          defense: 20,
          speed: 2,
          abilities: [],
        },
      ],
    });
    state.combatants[0].pa = 10;
    state.queue = ["leonard"];
    state.activeId = "leonard";
    applyAction(state, { combatantId: "leonard", kind: "ability", abilityId: "camuflar", targetId: "leonard" });

    const enemy = state.combatants[1];
    enemy.abilities = [{ id: "hit", name: "Hit", target: "enemy", power: "physical", multiplier: 1 }];
    enemy.pa = 10;
    state.queue = [enemy.id];
    state.queueIndex = 0;
    state.activeId = enemy.id;
    applyAction(state, { combatantId: enemy.id, kind: "ability", abilityId: "hit", targetId: "leonard" });

    expect(state.events.some((event) => event.type === "attack-missed" && event.targetId === "leonard")).toBe(true);
  });

  it("reduces imaginary damage with Barreira mágica", () => {
    const state = createBattle(setup({
      abilities: [{
        id: "barreira-magica",
        name: "Barreira mágica",
        target: "allies",
        effects: [{ kind: "imaginary-barrier", amount: 20, turns: 4 }],
      }],
    }));
    state.combatants[0].pa = 10;
    state.queue = ["pip"];
    state.activeId = "pip";
    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "barreira-magica" });

    const enemy = state.combatants[1];
    enemy.base.critRate = 0;
    enemy.abilities = [{ id: "imaginary-hit", name: "Imaginary Hit", target: "enemy", power: "imaginary", multiplier: 1 }];
    enemy.pa = 10;
    state.queue = [enemy.id];
    state.queueIndex = 0;
    state.activeId = enemy.id;
    applyAction(state, { combatantId: enemy.id, kind: "ability", abilityId: "imaginary-hit", targetId: "pip" });

    const damage = state.events.find((event) => event.type === "damage" && event.attackerId === enemy.id);
    expect(Number(damage?.amount)).toBeCloseTo(13.6);
  });

  it("supports abilities powered by Speed or by Attack plus Imagination", () => {
    const state = createBattle(setup({
      attack: 30,
      imagination: 40,
      critRate: 0,
      abilities: [{
        id: "combined-hit",
        name: "Combined Hit",
        target: "enemy",
        power: "imaginary",
        multiplier: 1,
        combineAttackAndImagination: true,
        selfEffects: [{ kind: "stat", stat: "attack", amount: -10 }],
      }],
    }));
    state.combatants[0].pa = 10;
    state.queue = ["pip"];
    state.activeId = "pip";
    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "combined-hit", targetId: "enemy" });

    expect(state.events.find((event) => event.type === "damage" && event.attackerId === "pip"))
      .toMatchObject({ amount: 63 });
    expect(stat(state.combatants[0], "attack")).toBe(20);

    const speedState = createBattle(setup({
      speed: 4,
      critRate: 0,
      abilities: [{
        id: "speed-hit",
        name: "Speed Hit",
        target: "enemy",
        power: "physical",
        powerStat: "speed",
        multiplier: 10,
      }],
    }));
    speedState.combatants[0].pa = 10;
    speedState.queue = ["pip"];
    speedState.activeId = "pip";
    applyAction(speedState, { combatantId: "pip", kind: "ability", abilityId: "speed-hit", targetId: "enemy" });
    expect(speedState.events.find((event) => event.type === "damage" && event.attackerId === "pip"))
      .toMatchObject({ amount: 36 });
  });

  it("copies an ally's passive list with Roubo de táticas", () => {
    const state = createBattle(setup({
      abilities: [{ id: "roubo-taticas", name: "Roubo de táticas", target: "any", copyTargetPassives: true }],
    }));
    state.combatants[0].pa = 10;
    state.combatants[1].passives = ["inventando-regras"];
    state.queue = ["pip"];
    state.activeId = "pip";
    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "roubo-taticas", targetId: "enemy" });

    expect(state.combatants[0].borrowedPassives).toEqual(["inventando-regras"]);
  });

  it("applies corrosive defense reduction over its two turns and then clears it", () => {
    const state = createBattle(setup({
      abilities: [{
        id: "corrode",
        name: "Corrode",
        target: "enemy",
        power: "imaginary",
        multiplier: 0.5,
        effects: [{ kind: "corrosion", turns: 2 }],
      }],
    }));
    state.combatants[0].pa = 10;
    state.queue = ["pip"];
    state.queueIndex = 0;
    state.activeId = "pip";

    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "corrode", targetId: "enemy" });
    expect(stat(state.combatants[1], "defense")).toBe(10);

    state.combatants[1].pa = 10;
    state.queue = ["enemy"];
    state.queueIndex = 0;
    state.activeId = "enemy";
    applyAction(state, { combatantId: "enemy", kind: "pass" });
    expect(stat(state.combatants[1], "defense")).toBe(0);

    state.combatants[1].pa = 10;
    state.queue = ["enemy"];
    state.queueIndex = 0;
    state.activeId = "enemy";
    applyAction(state, { combatantId: "enemy", kind: "pass" });
    expect(stat(state.combatants[1], "defense")).toBe(20);
  });

  it("chains Skunk's unstable target into other enemies and reduces unstable defenses per damage instance", () => {
    const state = createBattle({
      seed: 1234,
      combatants: [
        {
          id: "skunk",
          name: "Skunk",
          side: "a",
          maxHp: 600,
          attack: 30,
          imagination: 40,
          defense: 30,
          speed: 6,
          precision: 100,
          critRate: 0,
          abilities: [{
            id: "reacao-explosiva",
            name: "Reação Explosiva",
            target: "enemy",
            power: "imaginary",
            multiplier: 1,
            instabilityReaction: {
              initialMultiplier: 0.2,
              chainMultiplier: 0.1,
              defenseReduction: 5,
              maxDefenseReduction: 40,
            },
          }],
        },
        ...["unstable-main", "unstable-chain", "stable"].map((id) => ({
          id,
          name: id,
          side: "b" as const,
          maxHp: 400,
          attack: 20,
          imagination: 20,
          defense: 20,
          speed: 2,
          precision: 100,
          critRate: 0,
        })),
      ],
    });
    state.combatants[0]!.pa = 10;
    state.combatants[1]!.effects.push({ id: "unstable-main", kind: "instability", turnsLeft: 1 });
    state.combatants[2]!.effects.push({ id: "unstable-chain", kind: "instability", turnsLeft: 1 });
    state.queue = ["skunk"];
    state.queueIndex = 0;
    state.activeId = "skunk";

    applyAction(state, {
      combatantId: "skunk",
      kind: "ability",
      abilityId: "reacao-explosiva",
      targetId: "unstable-main",
    });

    const reactionDamage = state.events.filter((event) =>
      event.type === "damage" && event.abilityId === "reacao-explosiva",
    );
    expect(reactionDamage).toHaveLength(6);
    expect(reactionDamage.map((event) => event.targetId)).toEqual([
      "unstable-main",
      "unstable-chain",
      "stable",
      "unstable-main",
      "unstable-chain",
      "stable",
    ]);
    expect(state.combatants[1]!.effects.some((effect) => effect.kind === "stun")).toBe(false);
    expect(state.combatants[2]!.effects.some((effect) => effect.kind === "stun")).toBe(false);
    expect(stat(state.combatants[1]!, "defense")).toBe(-10);
    expect(stat(state.combatants[2]!, "defense")).toBe(-10);
  });

  it("caps Skunk's instability defense reduction at forty", () => {
    const state = createBattle(setup({
      abilities: [{
        id: "reacao-explosiva",
        name: "Reação Explosiva",
        target: "enemy",
        power: "imaginary",
        multiplier: 1,
        instabilityReaction: {
          initialMultiplier: 0.2,
          chainMultiplier: 0.1,
          defenseReduction: 5,
          maxDefenseReduction: 40,
        },
      }],
    }));
    const target = state.combatants[1]!;
    target.effects.push(
      { id: "instability", kind: "instability", turnsLeft: 1 },
      {
        id: "existing-reaction-defense",
        kind: "stat",
        stat: "defense",
        amount: -38,
        turnsLeft: 1,
        sourceId: "reacao-explosiva",
      },
    );
    state.combatants[0]!.pa = 10;
    state.queue = ["pip"];
    state.queueIndex = 0;
    state.activeId = "pip";

    applyAction(state, {
      combatantId: "pip",
      kind: "ability",
      abilityId: "reacao-explosiva",
      targetId: target.id,
    });

    const reactionReduction = target.effects
      .filter((effect) =>
        effect.kind === "stat" && effect.stat === "defense" && effect.sourceId === "reacao-explosiva",
      )
      .reduce((total, effect) => total + (effect.amount ?? 0), 0);
    expect(reactionReduction).toBe(-40);
  });

  it("grants Skunk's conditional critical bonus and caps extra flasks at three", () => {
    const state = createBattle(setup({
      critRate: 100,
      passives: ["alquimia-avancada", "setup-laboratorio"],
      extraFlasks: 2,
      abilities: [{
        id: "hit",
        name: "Hit",
        target: "enemy",
        power: "imaginary",
        multiplier: 1,
      }],
    }));
    state.combatants[1].effects.push(
      { id: "corrosion", kind: "corrosion", stat: "defense", amount: -10, turnsLeft: 1 },
      { id: "instability", kind: "instability", turnsLeft: 1 },
    );
    state.combatants[0].pa = 10;
    state.queue = ["pip"];
    state.queueIndex = 0;
    state.activeId = "pip";

    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "hit", targetId: "enemy" });

    expect(state.combatants[0].extraFlasks).toBe(3);
    expect(state.events.find((event) => event.type === "damage")).toMatchObject({ critical: true });
  });

  it("applies the Serpent mark's bonuses and removes them on any healing action", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "serpente",
          name: "A Serpente",
          side: "a",
          maxHp: 100,
          attack: 20,
          imagination: 50,
          defense: 20,
          speed: 4,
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
          id: "enemy",
          name: "Enemy",
          side: "b",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
          abilities: [{
            id: "heal",
            name: "Heal",
            target: "self",
            heal: { flat: 10 },
          }],
        },
      ],
    });
    state.combatants[0].pa = 10;
    state.queue = ["serpente"];
    state.queueIndex = 0;
    state.activeId = "serpente";

    applyAction(state, { combatantId: "serpente", kind: "ability", abilityId: "fruto-tentacao", targetId: "enemy" });
    expect(stat(state.combatants[1], "attack")).toBe(30);
    expect(stat(state.combatants[1], "imagination")).toBe(30);
    expect(state.combatants[1].effects.some((effect) => effect.kind === "serpent-mark")).toBe(true);

    state.combatants[1].pa = 10;
    state.queue = ["enemy"];
    state.queueIndex = 0;
    state.activeId = "enemy";
    applyAction(state, { combatantId: "enemy", kind: "ability", abilityId: "heal", targetId: "enemy" });
    expect(state.combatants[1].effects.some((effect) => effect.kind === "serpent-mark")).toBe(false);
    expect(stat(state.combatants[1], "attack")).toBe(10);
    expect(stat(state.combatants[1], "imagination")).toBe(10);
  });

  it("uses the documented allied Judas Kiss effects", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "serpente",
          name: "A Serpente",
          side: "a",
          maxHp: 100,
          hp: 50,
          attack: 20,
          imagination: 50,
          defense: 20,
          speed: 4,
          abilities: [{
            id: "beijo-judas",
            name: "O Beijo de Judas",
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
          }],
        },
        {
          id: "marked-ally",
          name: "Marked Ally",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 20,
          speed: 1,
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
    const serpent = state.combatants[0];
    const ally = state.combatants[1];
    serpent.pa = 10;
    state.queue = ["serpente"];
    state.queueIndex = 0;
    state.activeId = "serpente";
    ally.effects.push({
      id: "serpent-mark",
      kind: "serpent-mark",
      sourceId: "fruto-tentacao",
      sequence: 1,
    });

    applyAction(state, {
      combatantId: "serpente",
      kind: "ability",
      abilityId: "beijo-judas",
      targetId: "marked-ally",
    });

    expect(ally.hp).toBeLessThan(100);
    expect(ally.effects.some((effect) => effect.kind === "serpent-mark")).toBe(false);
    expect(stat(ally, "defense")).toBe(0);
    expect(serpent.hp).toBe(55);
    expect(serpent.effects.some((effect) => effect.kind === "serpent-mark")).toBe(true);
    expect(stat(serpent, "attack")).toBe(40);
    expect(stat(serpent, "imagination")).toBe(70);
  });

  it("keeps at most two Serpent marks and removes the oldest target's linked bonuses", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "serpente",
          name: "A Serpente",
          side: "a",
          maxHp: 100,
          attack: 20,
          imagination: 50,
          defense: 20,
          speed: 4,
          abilities: [{
            id: "fruto-tentacao",
            name: "Fruto da Tentação",
            target: "any",
            effects: [
              { kind: "serpent-mark" },
              { kind: "stat", stat: "attack", amount: 20 },
              { kind: "stat", stat: "imagination", amount: 20 },
            ],
          }],
        },
        ...["one", "two", "three", "four"].map((id) => ({
          id,
          spriteId: id === "one" ? "cao-marcado" : id,
          name: id,
          side: "b" as const,
          maxHp: id === "one" ? 600 : 100,
          attack: id === "one" ? 38 : 10,
          imagination: id === "one" ? 18 : 10,
          defense: id === "one" ? 32 : 0,
          speed: 1,
          passives: id === "one" ? ["portador-marca-cao"] : [],
<<<<<<< HEAD
          startingEffects: id === "two" ? [
=======
          startingEffects: id === "one" ? [
>>>>>>> f53a0486fdf9e068532f25dec526da0ca41cc307
            { kind: "serpent-mark", sourceId: "serpent-siege-start-mark" },
            { kind: "stat", stat: "attack", amount: 20, sourceId: "serpent-siege-start-mark" },
            { kind: "stat", stat: "imagination", amount: 20, sourceId: "serpent-siege-start-mark" },
          ] : [],
        })),
      ],
    });
    state.combatants[0].pa = 30;
    state.queue = ["serpente"];
    state.queueIndex = 0;
    state.activeId = "serpente";

<<<<<<< HEAD
    for (const id of ["three", "four"]) {
=======
    for (const id of ["two", "three"]) {
>>>>>>> f53a0486fdf9e068532f25dec526da0ca41cc307
      applyAction(state, {
        combatantId: "serpente",
        kind: "ability",
        abilityId: "fruto-tentacao",
        targetId: id,
      });
    }

    expect(state.combatants.slice(1).map((combatant) =>
      combatant.effects.some((effect) => effect.kind === "serpent-mark"),
<<<<<<< HEAD
    )).toEqual([true, false, true, true]);
    expect(stat(state.combatants[1], "attack")).toBe(58);
    expect(stat(state.combatants[1], "imagination")).toBe(18);
    expect(stat(state.combatants[1], "defense")).toBe(92);
    expect(stat(state.combatants[2], "attack")).toBe(10);
    expect(stat(state.combatants[2], "imagination")).toBe(10);
=======
    )).toEqual([false, true, true]);
    expect(stat(state.combatants[1], "attack")).toBe(38);
    expect(stat(state.combatants[1], "imagination")).toBe(18);
    expect(stat(state.combatants[1], "defense")).toBe(32);
    expect(stat(state.combatants[2], "attack")).toBe(30);
>>>>>>> f53a0486fdf9e068532f25dec526da0ca41cc307
    expect(stat(state.combatants[3], "attack")).toBe(30);
    expect(stat(state.combatants[4], "attack")).toBe(30);
  });

  it("uses Condemnation once per living status removed and heals per removed effect", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "serpente",
          name: "A Serpente",
          side: "a",
          maxHp: 100,
          hp: 50,
          attack: 20,
          imagination: 50,
          defense: 20,
          speed: 4,
          abilities: [{
            id: "condenacao",
            name: "Condenação",
            target: "enemies",
            power: "imaginary",
            multiplier: 0.5,
            condemnation: true,
          }],
        },
        {
          id: "ally",
          name: "Ally",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 2,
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
    const serpent = state.combatants[0];
    const ally = state.combatants[1];
    const enemy = state.combatants[2];
    serpent.pa = 10;
    state.queue = ["serpente"];
    state.queueIndex = 0;
    state.activeId = "serpente";
    enemy.effects.push(
      { id: "buff", kind: "stat", stat: "attack", amount: 10 },
      { id: "bleed", kind: "bleed" },
    );
    serpent.effects.push({ id: "self-buff", kind: "stat", stat: "attack", amount: 10 });
    ally.effects.push({ id: "ally-buff", kind: "stat", stat: "defense", amount: 10 });

    applyAction(state, { combatantId: "serpente", kind: "ability", abilityId: "condenacao" });

    expect(enemy.effects).toHaveLength(0);
    expect(serpent.effects).toHaveLength(1);
    expect(ally.effects).toHaveLength(1);
    expect(serpent.hp).toBe(70);
    expect(state.events.filter((event) => event.type === "damage")).toHaveLength(2);
  });

  it("increments the shared Prova counter once per round for any number of living users", () => {
    const battleSetup = setup();
    Object.assign(battleSetup.combatants[0], { passives: ["provacao-menor"] });
    Object.assign(battleSetup.combatants[1], { passives: ["provacao-media"] });
    const state = startRound(createBattle(battleSetup));

    expect(state.proof).toBe(0);
    expect(state.events.filter((event) => event.type === "proof-increased")).toHaveLength(0);

    startRound(state);

    expect(state.proof).toBe(1);
    expect(state.events.filter((event) => event.type === "proof-increased")).toHaveLength(1);
  });

  it("reduces only the next incoming damage by the configured percentage", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "attacker",
          name: "Attacker",
          side: "a",
          maxHp: 1000,
          attack: 100,
          imagination: 0,
          defense: 0,
          speed: 2,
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
          id: "prophet",
          name: "Falso Profeta",
          side: "b",
          maxHp: 1000,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
          abilities: [{
            id: "prayer",
            name: "Prayer",
            target: "self",
            selfEffects: [{ kind: "next-damage-reduction", amount: 20 }],
          }],
        },
      ],
    });
    const attacker = state.combatants[0]!;
    const prophet = state.combatants[1]!;
    prophet.pa = 10;
    state.queue = [prophet.id];
    state.activeId = prophet.id;
    applyAction(state, { combatantId: prophet.id, kind: "ability", abilityId: "prayer" });

    attacker.pa = 10;
    state.queue = [attacker.id];
    state.queueIndex = 0;
    state.activeId = attacker.id;
    applyAction(state, { combatantId: attacker.id, kind: "ability", abilityId: "hit", targetId: prophet.id });
    expect(prophet.maxHp - prophet.hp).toBe(80);
    expect(prophet.effects.some((effect) => effect.kind === "next-damage-reduction")).toBe(false);

    attacker.pa = 10;
    state.queue = [attacker.id];
    state.queueIndex = 0;
    state.activeId = attacker.id;
    applyAction(state, { combatantId: attacker.id, kind: "ability", abilityId: "hit", targetId: prophet.id });
    expect(prophet.maxHp - prophet.hp).toBe(180);
  });

  it("does not grant Prova when an opponent heals at ascension 13", () => {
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
          speed: 2,
          abilities: [{
            id: "heal-ally",
            name: "Heal Ally",
            target: "ally",
            heal: { flat: 20 },
          }],
        },
        {
          id: "ally",
          name: "Ally",
          side: "a",
          maxHp: 100,
          hp: 50,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
        {
          id: "prophet",
          name: "Falso Profeta",
          side: "b",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
          passives: ["siege-proof-reactions"],
        },
      ],
    });
    state.combatants[0]!.pa = 10;
    state.queue = ["healer"];
    state.activeId = "healer";

    applyAction(state, {
      combatantId: "healer",
      kind: "ability",
      abilityId: "heal-ally",
      targetId: "ally",
    });

    expect(state.proof).toBe(0);
    expect(state.events.filter((event) => event.type === "proof-increased")).toHaveLength(0);
  });

  it("keeps shared Prova active when the prophet falls but other passive users remain", () => {
    const state = startRound(createBattle({
      seed: 8,
      combatants: [
        {
          id: "prophet",
          name: "Falso Profeta",
          side: "b",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 5,
          speed: 2,
          passives: ["profecia-inevitavel"],
        },
        {
          id: "devoto",
          name: "Devoto Cabra",
          side: "b",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 5,
          speed: 2,
          passives: ["provacao-menor"],
        },
        {
          id: "fanatico",
          name: "Fanático da Colheita",
          side: "b",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 5,
          speed: 2,
          passives: ["provacao-media"],
        },
        {
          id: "acolita",
          name: "Acólita do Leite",
          side: "b",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 5,
          speed: 2,
          passives: ["protecao-profeta"],
        },
        {
          id: "hero",
          name: "Hero",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 5,
          speed: 1,
        },
      ],
    }));

    expect(getProofSources(state).map((source) => source.combatant.id))
      .toEqual(["prophet", "devoto", "fanatico", "acolita"]);

    state.combatants[0].alive = false;
    state.combatants[0].hp = 0;
    startRound(state);

    expect(state.proof).toBe(1);
    expect(getProofSources(state).map((source) => source.combatant.id))
      .toEqual(["devoto", "fanatico", "acolita"]);
    expect(state.events.filter((event) => event.type === "proof-increased")).toHaveLength(1);
  });

  it("applies the Provação passives to the shared counter at five stacks", () => {
    const state = createBattle({
      seed: 8,
      combatants: [
        {
          id: "fanatico",
          name: "Fanático da Colheita",
          side: "b",
          maxHp: 100,
          hp: 10,
          attack: 20,
          imagination: 10,
          defense: 5,
          speed: 2,
          passives: ["provacao-media", "protecao-profeta"],
        },
        {
          id: "hero",
          name: "Hero",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 5,
          speed: 1,
        },
      ],
    });
    startRound(state);
    state.proof = 4;
    state.round = 1;

    startRound(state);

    expect(state.proof).toBe(5);
    expect(state.combatants[0].hp).toBe(100);
    expect(stat(state.combatants[0], "attack")).toBe(25);
    expect(stat(state.combatants[0], "defense")).toBe(10);
    expect(stat(state.combatants[1], "attack")).toBe(-3);
    expect(stat(state.combatants[1], "imagination")).toBe(-3);
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "passive-triggered",
      passiveId: "protecao-profeta",
    }));
  });

  it("triples the Devoto's damage permanently once shared Prova reaches five", () => {
    const state = createBattle({
      seed: 8,
      combatants: [
        {
          id: "devoto",
          name: "Devoto Cabra",
          side: "a",
          maxHp: 100,
          attack: 20,
          imagination: 0,
          defense: 0,
          speed: 5,
          precision: 100,
          critRate: 0,
          passives: ["provacao-menor"],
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
          side: "b",
          maxHp: 100,
          attack: 1,
          imagination: 0,
          defense: 0,
          speed: 1,
          precision: 100,
          critRate: 0,
        },
      ],
    });
    startRound(state);
    for (let round = 0; round < 5; round += 1) startRound(state);
    expect(state.proof).toBe(5);
    state.activeId = "devoto";
    state.queue = ["devoto"];
    state.queueIndex = 0;
    state.combatants[0].pa = 10;

    applyAction(state, { combatantId: "devoto", kind: "ability", abilityId: "hit", targetId: "hero" });

    expect(state.events).toContainEqual(expect.objectContaining({ type: "damage", amount: 60 }));
  });

  it("applies the Rat King's revive and summons two bodyguards once", () => {
    const state = createBattle({
      seed: 8,
      combatants: [
        {
          id: "hero",
          name: "Hero",
          side: "a",
          maxHp: 100,
          attack: 20,
          imagination: 0,
          defense: 0,
          speed: 5,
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
          id: "rei-rato-chefe",
          name: "O Rei Rato",
          side: "b",
          maxHp: 100,
          hp: 10,
          attack: 10,
          imagination: 0,
          defense: 0,
          speed: 1,
          passives: ["morte-submundo"],
        },
      ],
    });
    startRound(state);
    state.activeId = "hero";
    state.queue = ["hero"];
    state.queueIndex = 0;
    state.combatants[0].pa = 10;

    applyAction(state, { combatantId: "hero", kind: "ability", abilityId: "hit", targetId: "rei-rato-chefe" });

    expect(state.combatants[1]).toMatchObject({ alive: true, hp: 50, underworldReviveUsed: true });
    expect(state.combatants.filter((combatant) => combatant.summonTemplateId === "rato-guarda-costas"))
      .toHaveLength(2);
  });

  it("updates rat-group attack and leadership passives from living allies", () => {
    const state = createBattle({
      seed: 8,
      combatants: [
        {
          id: "hero",
          name: "Hero",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 0,
          defense: 0,
          speed: 1,
        },
        {
          id: "rei-rato-chefe",
          name: "O Rei Rato",
          spriteId: "rei-rato-chefe",
          side: "b",
          maxHp: 100,
          attack: 10,
          imagination: 0,
          defense: 0,
          speed: 2,
          passives: ["lideranca-sombria"],
        },
        {
          id: "rato-celeiro",
          name: "Rato de Celeiro",
          spriteId: "rato-celeiro",
          side: "b",
          maxHp: 100,
          attack: 20,
          imagination: 0,
          defense: 0,
          speed: 2,
          passives: ["infestacao"],
        },
      ],
    });

    expect(stat(state.combatants[1], "speed")).toBe(4);
    expect(stat(state.combatants[2], "attack")).toBe(24);
  });

  it("fulfills the False Prophet passive on its next turn at thirteen Prova", () => {
    const state = createBattle({
      seed: 8,
      combatants: [
        {
          id: "pip",
          name: "Pip",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
        {
          id: "falso-profeta",
          name: "O Falso Profeta",
          side: "b",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 20,
          passives: ["profecia-inevitavel"],
        },
      ],
    });
    state.proof = 12;
    state.round = 1;

    startRound(state);

    expect(state.proof).toBe(13);
    expect(state.winner).toBe("b");
    expect(state.phase).toBe("ended");
  });

  it("resolves the farm False Prophet's prophecy from the same shared counter", () => {
    const state = createBattle({
      seed: 8,
      combatants: [
        {
          id: "pip",
          name: "Pip",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
        {
          id: "falso-profeta-fazenda",
          name: "Falso Profeta",
          side: "b",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 20,
          passives: ["profecia-fazenda"],
        },
      ],
    });
    state.proof = 12;
    state.round = 1;

    startRound(state);

    expect(state.proof).toBe(13);
    expect(state.winner).toBe("b");
    expect(state.phase).toBe("ended");
  });

  it("cannot directly target hidden combatants", () => {
    const state = createBattle(setup());
    state.combatants[1].effects.push({ id: "hidden-1", kind: "hidden", turnsLeft: 1 });
    state.combatants[0].pa = 10;
    state.queue = ["pip"];
    state.queueIndex = 0;
    state.activeId = "pip";
    expect(() => applyAction(state, {
      combatantId: "pip",
      kind: "ability",
      abilityId: "hit",
      targetId: "enemy",
    })).toThrow("Hidden combatants");
  });

  it("protects the Serpent boss from marked attackers' imaginary attacks", () => {
    const state = createBattle(setup());
    const attacker = state.combatants[0]!;
    const serpent = state.combatants[1]!;
    attacker.abilities = [{
      id: "imaginary-hit",
      name: "Imaginary Hit",
      target: "enemy",
      power: "imaginary",
      multiplier: 1,
    }];
    attacker.effects.push({ id: "serpent-mark", kind: "serpent-mark", turnsLeft: 1 });
    serpent.passives.push("enganadora-chefe");
    attacker.pa = 10;
    state.queue = [attacker.id];
    state.activeId = attacker.id;

    expect(() => applyAction(state, {
      combatantId: attacker.id,
      kind: "ability",
      abilityId: "imaginary-hit",
      targetId: serpent.id,
    })).toThrow("passive prevents this marked attacker");
  });

  it("rejects defeated targets without consuming PA or recording the action", () => {
    const state = createBattle(setup());
    state.combatants[0].pa = 10;
    state.combatants[1].hp = 0;
    state.combatants[1].alive = false;
    state.queue = ["pip"];
    state.queueIndex = 0;
    state.activeId = "pip";

    expect(() => applyAction(state, {
      combatantId: "pip",
      kind: "ability",
      abilityId: "hit",
      targetId: "enemy",
    })).toThrow("Defeated combatants cannot be targeted");
    expect(state.combatants[0].pa).toBe(10);
    expect(state.actions).toHaveLength(0);
  });

  it("forces direct attacks toward threatened enemies", () => {
    const combatSetup = setup();
    const state = createBattle({
      ...combatSetup,
      combatants: [
        ...combatSetup.combatants,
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
    state.combatants[1].effects.push({ id: "threat-1", kind: "threat", turnsLeft: 1 });
    state.combatants[0].pa = 10;
    state.queue = ["pip"];
    state.queueIndex = 0;
    state.activeId = "pip";
    expect(() => applyAction(state, {
      combatantId: "pip",
      kind: "ability",
      abilityId: "hit",
      targetId: "other-enemy",
    })).toThrow("threatened combatant");
  });

  it("settles round effects and ends the battle when one team is defeated", () => {
    const state = createBattle(setup());
    state.combatants[1].hp = 1;
    state.combatants[1].effects.push({ id: "round-1", kind: "stat", roundsLeft: 1, stat: "attack", amount: 5 });
    startRound(state);
    settleRound(state);
    expect(state.combatants[1].effects).toHaveLength(0);

    state.combatants[1].hp = 0;
    state.combatants[1].alive = false;
    state.combatants[0].hp = 100;
    state.combatants[0].alive = true;
    state.phase = "awaiting";
    state.queue = [];
    startRound(state);
    expect(state.phase).toBe("ended");
  });

  it("does not restart turn processing or gain PA after the final opponent is defeated", () => {
    const state = createBattle(setup({
      critRate: 100,
      abilities: [{
        id: "finisher",
        name: "Finisher",
        target: "enemy",
        power: "physical",
        multiplier: 10,
        cannotMiss: true,
      }],
    }));
    state.combatants[1].hp = 1;
    state.combatants[0].pa = 10;
    state.queue = ["pip"];
    state.queueIndex = 0;
    state.activeId = "pip";

    applyAction(state, {
      combatantId: "pip",
      kind: "ability",
      abilityId: "finisher",
      targetId: "enemy",
    });

    expect(state.phase).toBe("ended");
    expect(state.winner).toBe("a");
    expect(state.activeId).toBeNull();
    expect(state.round).toBe(0);
    startRound(state);
    expect(state.round).toBe(0);
    expect(state.combatants[0].pa).toBe(0);
  });

  it("survives one lethal hit with one HP when configured", () => {
    const state = createBattle(setup({
      surviveLethalOnce: true,
      hp: 20,
    }));
    state.combatants[1].abilities = [{
      id: "hit",
      name: "Hit",
      target: "enemy",
      power: "physical",
      multiplier: 10,
    }];
    state.combatants[1].pa = 10;
    state.queue = ["enemy"];
    state.queueIndex = 0;
    state.activeId = "enemy";
    applyAction(state, {
      combatantId: "enemy",
      kind: "ability",
      abilityId: "hit",
      targetId: "pip",
    });
    expect(state.combatants[0].hp).toBe(1);
    expect(state.combatants[0].effects.some((effect) => effect.kind === "hidden")).toBe(true);
  });

  it("transforms Bartholomew on lethal damage while preserving effects and equipment abilities", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "attacker",
          name: "Attacker",
          side: "a",
          maxHp: 500,
          attack: 1000,
          imagination: 0,
          defense: 0,
          speed: 10,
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
          id: "barth",
          spriteId: "bartholomew",
          name: "Bartholomew",
          side: "b",
          combatClass: "Bardo",
          maxHp: 300,
          hp: 20,
          attack: 30,
          imagination: 30,
          defense: 5,
          speed: 4,
          abilities: [
            { id: "cancao-sobre-justica", name: "Canção", target: "enemy" },
            { id: "equip-test", name: "Equipment", target: "self" },
          ],
          passives: ["identidade-secreta", "equipment-test"],
          startingEffects: [{ kind: "stat", stat: "attack", amount: 5, turns: 2 }],
          transformation: {
            name: "Justiceiro da Noite",
            spriteId: "justiceiro",
            combatClass: "Ladino",
            maxHpDelta: 200,
            statDeltas: { defense: 25, speed: 1 },
            abilities: [{ id: "golpe-final", name: "Golpe Final", target: "enemy" }],
            passives: ["o-medo-que-impoe"],
          },
        },
        {
          id: "rat-king",
          name: "O Rei Rato",
          side: "b",
          combatClass: "Ladino",
          maxHp: 500,
          attack: 30,
          imagination: 10,
          defense: 10,
          speed: 3,
          passives: ["mestre-ruas"],
          abilities: [{ id: "rat-bite", name: "Rat Bite", target: "enemy" }],
        },
      ],
    });
    startRound(state);
    state.queue = ["attacker"];
    state.queueIndex = 0;
    state.activeId = "attacker";
    state.combatants[0]!.pa = 10;

    applyAction(state, {
      combatantId: "attacker",
      kind: "ability",
      abilityId: "hit",
      targetId: "barth",
    });

    const transformed = state.combatants.find((combatant) => combatant.id === "barth")!;
    expect(transformed).toMatchObject({
      name: "Justiceiro da Noite",
      spriteId: "justiceiro",
      combatClass: "Ladino",
      maxHp: 500,
      hp: 500,
      alive: true,
      base: { defense: 30, speed: 5 },
    });
    expect(transformed.abilities.map((ability) => ability.id)).toEqual(["golpe-final", "equip-test"]);
    expect(transformed.passives).toEqual(["equipment-test", "o-medo-que-impoe"]);
    expect(transformed.effects).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "stat", stat: "attack", amount: 5 }),
      expect.objectContaining({ kind: "hidden" }),
    ]));
    const ratKing = state.combatants.find((combatant) => combatant.id === "rat-king")!;
    expect(stat(ratKing, "attack")).toBe(40);
    expect(ratKing.abilities.map((ability) => ability.id)).toContain("golpe-final");
    expect(state.events.some((event) => event.type === "combatant-transformed")).toBe(true);
  });

  it("transforms Pip Fool immediately after stealing Bartholomew's passive and only once", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "pip-fool",
          spriteId: "pip-fool",
          name: "Pip (The Fool)",
          side: "a",
          combatClass: "Ladino",
          maxHp: 600,
          attack: 40,
          imagination: 50,
          defense: 25,
          speed: 3,
          precision: 100,
          critRate: 10,
          abilities: [
            { id: "roubo-taticas", name: "Roubo de táticas", target: "any", copyTargetPassives: true },
            { id: "arremesso-adaga", name: "Arremesso de adaga", target: "enemy", power: "physical", multiplier: 1 },
          ],
        },
        {
          id: "bartholomew",
          spriteId: "bartholomew",
          name: "Bartholomew",
          side: "b",
          combatClass: "Bardo",
          maxHp: 100,
          attack: 1000,
          imagination: 10,
          defense: 0,
          speed: 1,
          passives: ["identidade-secreta"],
          abilities: [{
            id: "fatal-hit",
            name: "Fatal Hit",
            target: "enemy",
            power: "physical",
            multiplier: 10,
          }],
        },
        {
          id: "other",
          name: "Other",
          side: "b",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
          passives: ["another-passive"],
        },
      ],
    });
    startRound(state);
    state.queue = ["pip-fool"];
    state.queueIndex = 0;
    state.activeId = "pip-fool";
    state.combatants[0]!.pa = 10;

    applyAction(state, {
      combatantId: "pip-fool",
      kind: "ability",
      abilityId: "roubo-taticas",
      targetId: "bartholomew",
    });

    const pip = state.combatants[0]!;
    expect(pip.borrowedPassives).toContain("identidade-secreta");
    expect(pip.transformation).toBeUndefined();
    expect(pip).toMatchObject({
      name: "Pip Justiceiro",
      spriteId: "pip-justiceiro",
      maxHp: 610,
      hp: 610,
      alive: true,
    });
    expect(pip.effects).toContainEqual(expect.objectContaining({ kind: "hidden" }));
    expect(pip.abilities.map((ability) => ability.id)).toEqual(["roubo-taticas", "arremesso-adaga"]);

    pip.pa = 10;
    state.queue = ["pip-fool"];
    state.queueIndex = 0;
    state.activeId = "pip-fool";
    applyAction(state, {
      combatantId: "pip-fool",
      kind: "ability",
      abilityId: "roubo-taticas",
      targetId: "other",
    });
    expect(pip.borrowedPassives).toEqual(["another-passive"]);
    expect(pip.spriteId).toBe("pip-justiceiro");
    expect(pip.transformation).toBeUndefined();

    pip.hp = 50;
    state.queue = ["bartholomew"];
    state.queueIndex = 0;
    state.activeId = "bartholomew";
    state.combatants[1]!.pa = 10;

    applyAction(state, {
      combatantId: "bartholomew",
      kind: "ability",
      abilityId: "fatal-hit",
      targetId: "pip-fool",
    });

    expect(pip).toMatchObject({
      name: "Pip Justiceiro",
      spriteId: "pip-justiceiro",
      combatClass: "Ladino",
      maxHp: 610,
      hp: 0,
      alive: false,
      base: {
        attack: 50,
        imagination: 60,
        defense: 35,
        speed: 14,
        precision: 110,
        critRate: 20,
      },
    });
    expect(pip.abilities.map((ability) => ability.id)).toEqual(["roubo-taticas", "arremesso-adaga"]);
    expect(state.events.filter((event) => event.type === "combatant-transformed")).toHaveLength(1);
  });

  it("resolves witness-conditioned hits and grants Hidden on a critical hit", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "justiceiro",
          name: "Justiceiro",
          side: "a",
          maxHp: 500,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 5,
          precision: 100,
          critRate: 70,
          passives: ["o-medo-que-impoe"],
          abilities: [{
            id: "golpe-final",
            name: "Golpe Final",
            target: "enemy",
            power: "physical",
            powerStat: "speed",
            multiplier: 1,
            conditionalHit: { targetEffect: "witness", multiplier: 14 },
            consumeTargetEffect: "witness",
            consumeTargetEffectGainPA: 10,
          }],
        },
        {
          id: "target",
          name: "Witness",
          side: "b",
          maxHp: 1000,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
          startingEffects: [{ kind: "witness" }],
        },
      ],
    });
    startRound(state);
    state.queue = ["justiceiro"];
    state.queueIndex = 0;
    state.activeId = "justiceiro";
    state.combatants[0]!.pa = 10;

    applyAction(state, {
      combatantId: "justiceiro",
      kind: "ability",
      abilityId: "golpe-final",
      targetId: "target",
    });

    const hits = state.events.filter((event) =>
      event.type === "damage" && event.abilityId === "golpe-final",
    );
    expect(hits).toHaveLength(2);
    expect(hits.every((event) => event.critical === true)).toBe(true);
    expect(state.combatants[0]!.effects.some((effect) => effect.kind === "hidden")).toBe(true);
    expect(state.combatants[1]!.effects.some((effect) => effect.kind === "witness")).toBe(false);
    expect(state.combatants[0]!.pa).toBe(10);
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "pa-gained",
      targetId: "justiceiro",
      amount: 10,
      sourceId: "golpe-final",
    }));
  });

  it("does not restore PA from Final Blow without Witness", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "justiceiro",
          name: "Justiceiro",
          side: "a",
          maxHp: 500,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 5,
          abilities: [{
            id: "golpe-final",
            name: "Golpe Final",
            target: "enemy",
            power: "physical",
            powerStat: "speed",
            multiplier: 1,
            conditionalHit: { targetEffect: "witness", multiplier: 17 },
            consumeTargetEffect: "witness",
            consumeTargetEffectGainPA: 10,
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
    state.queue = ["justiceiro"];
    state.queueIndex = 0;
    state.activeId = "justiceiro";
    state.combatants[0]!.pa = 10;

    applyAction(state, {
      combatantId: "justiceiro",
      kind: "ability",
      abilityId: "golpe-final",
      targetId: "target",
    });

    expect(state.combatants[0]!.pa).toBe(0);
    expect(state.events).not.toContainEqual(expect.objectContaining({
      type: "pa-gained",
      targetId: "justiceiro",
      sourceId: "golpe-final",
    }));
  });

  it("applies Investida da Noite's speed bonus when used from Hidden", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "justiceiro",
          name: "Justiceiro",
          side: "a",
          maxHp: 500,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 5,
          precision: 100,
          critRate: 0,
          startingEffects: [{ kind: "hidden" }],
          abilities: [{
            id: "investida-da-noite",
            name: "Investida da Noite",
            target: "enemy",
            power: "physical",
            powerStat: "speed",
            multiplier: 5,
            conditionalMultiplier: { actorEffect: "hidden", amount: 9 },
            onHiddenSelfEffects: [{ kind: "stat", stat: "speed", amount: 1, turns: 1 }],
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
    state.queue = ["justiceiro"];
    state.queueIndex = 0;
    state.activeId = "justiceiro";
    state.combatants[0]!.pa = 10;

    applyAction(state, {
      combatantId: "justiceiro",
      kind: "ability",
      abilityId: "investida-da-noite",
      targetId: "target",
    });

    expect(state.combatants[0]!.effects).toContainEqual(
      expect.objectContaining({ kind: "stat", stat: "speed", amount: 1, turnsLeft: 1 }),
    );
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "damage",
      targetId: "target",
      abilityId: "investida-da-noite",
      amount: 70,
    }));
  });

  it("deals only 5x Speed with Investida da Noite when Justiceiro is not Hidden", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "justiceiro",
          name: "Justiceiro",
          side: "a",
          maxHp: 500,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 5,
          precision: 100,
          critRate: 0,
          abilities: [{
            id: "investida-da-noite",
            name: "Investida da Noite",
            target: "enemy",
            power: "physical",
            powerStat: "speed",
            multiplier: 5,
            conditionalMultiplier: { actorEffect: "hidden", amount: 9 },
            onHiddenSelfEffects: [{ kind: "stat", stat: "speed", amount: 1, turns: 1 }],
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
    state.queue = ["justiceiro"];
    state.queueIndex = 0;
    state.activeId = "justiceiro";
    state.combatants[0]!.pa = 10;

    applyAction(state, {
      combatantId: "justiceiro",
      kind: "ability",
      abilityId: "investida-da-noite",
      targetId: "target",
    });

    expect(state.events).toContainEqual(expect.objectContaining({
      type: "damage",
      targetId: "target",
      abilityId: "investida-da-noite",
      amount: 25,
    }));
    expect(state.combatants[0]!.effects).not.toContainEqual(
      expect.objectContaining({ kind: "stat", stat: "speed", amount: 1 }),
    );
  });

  it("allows Farejar to target and remove Escondido", () => {
    const state = createBattle(setup({
      speed: 20,
      abilities: [{
        id: "farejar",
        name: "Farejar",
        target: "enemy",
        canTargetHidden: true,
        targetMustHaveEffect: "hidden",
        removeTargetEffect: "hidden",
      }],
    }));
    state.combatants[0].pa = 10;
    state.combatants[1].effects.push({ id: "hidden-target", kind: "hidden", turnsLeft: 1 });
    state.queue = ["pip"];
    state.activeId = "pip";

    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "farejar", targetId: "enemy" });

    expect(state.combatants[1].effects.some((effect) => effect.kind === "hidden")).toBe(false);
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "effect-ended",
      combatantId: "enemy",
      effect: "hidden",
    }));
  });

  it("refreshes same-source speed and critical bonuses instead of stacking them", () => {
    const state = createBattle(setup({
      speed: 20,
      abilities: [{
        id: "motivation",
        name: "Motivation",
        target: "self",
        selfEffects: [
          { kind: "stat", stat: "speed", amount: 3, turns: 2 },
          { kind: "stat", stat: "critRate", amount: 50, turns: 2 },
        ],
      }],
    }));
    state.combatants[0].pa = 10;
    state.queue = ["pip"];
    state.activeId = "pip";

    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "motivation", targetId: "pip" });
    state.combatants[0].pa = 10;
    state.queue = ["pip"];
    state.queueIndex = 0;
    state.activeId = "pip";
    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "motivation", targetId: "pip" });

    expect(state.combatants[0].effects.filter((effect) => effect.kind === "stat" && effect.stat === "speed"))
      .toHaveLength(1);
    expect(state.combatants[0].effects.filter((effect) => effect.kind === "stat" && effect.stat === "critRate"))
      .toHaveLength(1);
  });

  it("makes Sala da brincadeira global, changing attacks to imaginary and ending on a knockout", () => {
    const roomAbility = {
      id: "sala-brincadeira",
      name: "Sala da brincadeira",
      target: "none" as const,
      fieldEffect: {
        kind: "sala-brincadeira" as const,
        rounds: 2,
        description: "Ataques imaginários.",
      },
    };
    const state = createBattle(setup({
      speed: 20,
      attack: 100,
      imagination: 40,
      critRate: 0,
      abilities: [
        roomAbility,
        { id: "hit", name: "Hit", target: "enemy", power: "physical", multiplier: 1 },
      ],
    }));
    state.combatants[1].base.defense = 0;
    state.combatants[0].pa = 20;
    state.queue = ["pip"];
    state.activeId = "pip";

    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "sala-brincadeira" });
    expect(state.fieldEffects).toHaveLength(1);
    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "hit", targetId: "enemy" });

    expect(state.events).toContainEqual(expect.objectContaining({ type: "damage", power: "imaginary" }));
    expect(state.events.find((event) => event.type === "damage")?.amount).toBe(50);

    state.fieldEffects = [{
      kind: "sala-brincadeira",
      roundsLeft: 2,
      description: "Ataques imaginários.",
    }];
    state.combatants[1].hp = 1;
    state.combatants[0].pa = 10;
    state.activeId = "pip";
    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "hit", targetId: "enemy" });
    expect(state.fieldEffects).toHaveLength(0);
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "field-effect-ended",
      reason: "combatant-defeated",
    }));
  });

  it("keeps Sala da brincadeira active after nonlethal damage when someone was already defeated", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "pip",
          name: "Pip",
          side: "a",
          maxHp: 600,
          attack: 100,
          imagination: 40,
          defense: 30,
          speed: 20,
          abilities: [
            {
              id: "sala-brincadeira",
              name: "Sala da brincadeira",
              target: "none",
              fieldEffect: {
                kind: "sala-brincadeira",
                rounds: 20,
                description: "Ataques imaginários.",
              },
            },
            { id: "hit", name: "Hit", target: "enemy", power: "physical", multiplier: 1 },
          ],
        },
        {
          id: "fallen-ally",
          name: "Fallen Ally",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 1,
        },
        {
          id: "enemy",
          name: "Enemy",
          side: "b",
          maxHp: 1000,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
      ],
    });
    state.combatants[0]!.pa = 20;
    state.queue = ["pip"];
    state.activeId = "pip";

    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "sala-brincadeira" });
    expect(state.fieldEffects).toHaveLength(1);

    state.combatants[1]!.hp = 0;
    state.combatants[1]!.alive = false;
    applyAction(state, {
      combatantId: "pip",
      kind: "ability",
      abilityId: "hit",
      targetId: "enemy",
    });

    expect(state.events).toContainEqual(expect.objectContaining({ type: "damage", power: "imaginary" }));
    expect(state.fieldEffects).toHaveLength(1);
    expect(state.events.some((event) =>
      event.type === "field-effect-ended" && event.reason === "combatant-defeated",
    )).toBe(false);
  });

  it("applies Maldição's stats and extra damage on Sangramento ticks", () => {
    const state = createBattle(setup({
      speed: 20,
      abilities: [{
        id: "maldicao",
        name: "Maldição",
        target: "enemy",
        effects: [
          { kind: "malediction", amount: 10, rounds: 4 },
          { kind: "stat", stat: "attack", amount: -10, rounds: 4 },
          { kind: "stat", stat: "precision", amount: -20, percentage: true, rounds: 4 },
        ],
      }],
    }));
    const enemy = state.combatants[1];
    enemy.effects.push({ id: "bleed", kind: "bleed", turnsLeft: 2 });
    state.combatants[0].pa = 10;
    state.queue = ["pip"];
    state.activeId = "pip";

    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "maldicao", targetId: "enemy" });

    expect(stat(enemy, "attack")).toBe(10);
    expect(stat(enemy, "precision")).toBe(80);
    enemy.pa = 10;
    state.queue = ["enemy"];
    state.queueIndex = 0;
    state.activeId = "enemy";
    applyAction(state, { combatantId: "enemy", kind: "pass" });
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "bleed-damage",
      combatantId: "enemy",
      amount: 30,
    }));
  });

  it("triggers Sophie’s Cooperação without creating an activation counter", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "sophie",
          name: "Sophie",
          side: "a",
          combatClass: "Aventureiro",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 5,
          passives: ["cooperacao-aditiva"],
          abilities: [{
            id: "bleed",
            name: "Bleed",
            target: "enemy",
            power: "physical",
            multiplier: 0.1,
            effects: [{ kind: "bleed", turns: 2 }],
          }],
        },
        {
          id: "adventurer",
          name: "Adventurer",
          side: "a",
          combatClass: "Aventureiro",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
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
    const sophie = state.combatants[0];
    const enemy = state.combatants[2];
    sophie.pa = 10;
    enemy.effects.push({ id: "existing-bleed", kind: "bleed", turnsLeft: 2 });
    state.queue = ["sophie"];
    state.activeId = "sophie";

    applyAction(state, { combatantId: "sophie", kind: "ability", abilityId: "bleed", targetId: "enemy" });

    expect(enemy.effects.find((effect) => effect.kind === "bleed")?.amount).toBe(10);
    expect(sophie.effects.some((effect) => effect.kind === "cooperation")).toBe(false);
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "passive-triggered",
      combatantId: "sophie",
      passiveId: "cooperacao-aditiva",
    }));
  });

  it("triggers Uma banda grandiosa without creating an activation counter", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "pip",
          name: "Pip",
          side: "a",
          combatClass: "Bardo",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 5,
          passives: ["uma-banda-grandiosa"],
          abilities: [{ id: "support", name: "Support", target: "allies" }],
        },
        {
          id: "bard-two",
          name: "Bard Two",
          side: "a",
          combatClass: "Bardo",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
        {
          id: "bard-three",
          name: "Bard Three",
          side: "a",
          combatClass: "Bardo",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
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
    state.combatants[0].pa = 10;
    state.queue = ["pip"];
    state.activeId = "pip";

    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "support" });

    expect(state.combatants[0].effects.some((effect) => effect.kind === "grand-band")).toBe(false);
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "passive-triggered",
      combatantId: "pip",
      passiveId: "uma-banda-grandiosa",
    }));
    expect(state.combatants.slice(0, 3).every((ally) =>
      ally.effects.some((effect) => effect.kind === "stun-immunity"),
    )).toBe(true);
  });

  it("keeps the Besta immune to Atordoamento through its passive", () => {
    const state = createBattle(setup());
    const attacker = state.combatants[0];
    const beast = state.combatants[1];
    beast.passives.push("sono-eterno-chefe");
    attacker.abilities = [{
      id: "stun",
      name: "Stun",
      target: "enemy",
      effects: [{ kind: "stun", turns: 1 }],
    }];
    attacker.pa = 10;
    state.queue = ["pip"];
    state.activeId = "pip";

    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "stun", targetId: "enemy" });

    expect(beast.effects.some((effect) => effect.kind === "stun")).toBe(false);
  });

  it("refreshes Hungry Rat bonuses and removes marked-animal bonuses when healed", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "healer",
          name: "Healer",
          side: "b",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 5,
          abilities: [{ id: "heal", name: "Heal", target: "ally", heal: { flat: 10 } }],
        },
        {
          id: "hungry-one",
          spriteId: "rato-esfomeado",
          name: "Rato Esfomeado",
          side: "b",
          maxHp: 100,
          attack: 28,
          imagination: 10,
          defense: 10,
          speed: 3,
          passives: ["roer-canos"],
        },
        {
          id: "hungry-two",
          spriteId: "rato-esfomeado",
          name: "Rato Esfomeado",
          side: "b",
          maxHp: 100,
          attack: 28,
          imagination: 10,
          defense: 10,
          speed: 3,
        },
        {
          id: "marked-dog",
          spriteId: "cao-marcado",
          name: "Cão Marcado",
          side: "b",
          maxHp: 100,
          hp: 50,
          attack: 38,
          imagination: 18,
          defense: 32,
          speed: 3,
          passives: ["portador-marca-cao"],
        },
        {
          id: "marked-rabbit",
          spriteId: "coelho-marcado",
          name: "Coelho Marcado",
          side: "b",
          maxHp: 100,
          hp: 50,
          attack: 24,
          imagination: 38,
          defense: 32,
          speed: 4,
          passives: ["portador-marca-coelho"],
        },
        {
          id: "opponent",
          name: "Opponent",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
      ],
    });

    expect(stat(state.combatants[1]!, "attack")).toBe(33);
    expect(stat(state.combatants[3]!, "attack")).toBe(58);
    expect(stat(state.combatants[3]!, "defense")).toBe(92);
    expect(state.combatants[3]!.effects.some((effect) => effect.kind === "serpent-mark")).toBe(true);
    expect(stat(state.combatants[4]!, "attack")).toBe(74);
    expect(stat(state.combatants[4]!, "defense")).toBe(62);
    expect(state.combatants[4]!.effects.some((effect) => effect.kind === "serpent-mark")).toBe(true);

    state.combatants[0]!.pa = 10;
    state.queue = ["healer"];
    state.activeId = "healer";
    applyAction(state, { combatantId: "healer", kind: "ability", abilityId: "heal", targetId: "marked-dog" });

    expect(stat(state.combatants[3]!, "attack")).toBe(38);
    expect(stat(state.combatants[3]!, "defense")).toBe(32);

    state.combatants[0]!.pa = 10;
    state.queue = ["healer"];
    state.activeId = "healer";
    applyAction(state, { combatantId: "healer", kind: "ability", abilityId: "heal", targetId: "marked-rabbit" });

    expect(stat(state.combatants[4]!, "attack")).toBe(24);
    expect(stat(state.combatants[4]!, "defense")).toBe(32);
  });

  it("applies the marked duck's surprise bonus and the barn cat's class damage bonus", () => {
    const createDamageState = (passives: string[], targetClass = "Aventureiro", hidden = false) => {
      const state = createBattle({
        seed: 17,
        combatants: [
          {
            id: "attacker",
            name: "Attacker",
            side: "a",
            maxHp: 100,
            attack: 30,
            imagination: 10,
            defense: 0,
            speed: 5,
            precision: 100,
            critRate: 0,
            passives,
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
            id: "target",
            name: "Target",
            side: "b",
            combatClass: targetClass,
            maxHp: 500,
            attack: 10,
            imagination: 10,
            defense: 30,
            speed: 1,
            precision: 100,
            critRate: 0,
          },
        ],
      });
      if (hidden) state.combatants[0]!.effects.push({ id: "hidden", kind: "hidden" });
      state.combatants[0]!.pa = 10;
      state.queue = ["attacker"];
      state.activeId = "attacker";
      applyAction(state, { combatantId: "attacker", kind: "ability", abilityId: "hit", targetId: "target" });
      return state.events.find((event) => event.type === "damage")?.amount as number;
    };

    const normalDamage = createDamageState([]);
    expect(createDamageState(["ataque-surpresa"], undefined, true)).toBeCloseTo(normalDamage * 1.5);
    expect(createDamageState(["predador-roedores"], "Ladino")).toBeCloseTo(normalDamage * 1.5);
    expect(createDamageState(["predador-roedores"], "Guerreiro")).toBeCloseTo(normalDamage);
  });

  it("reduces sheep's physical damage and rejects rural speed reductions", () => {
    const state = createBattle({
      seed: 2,
      combatants: [
        {
          id: "attacker",
          name: "Attacker",
          side: "a",
          maxHp: 100,
          attack: 30,
          imagination: 10,
          defense: 0,
          speed: 5,
          precision: 100,
          critRate: 0,
          abilities: [{
            id: "hit",
            name: "Hit",
            target: "enemy",
            power: "physical",
            multiplier: 1,
            cannotMiss: true,
            effects: [{ kind: "stat", stat: "speed", amount: -1, turns: 2 }],
          }],
        },
        {
          id: "sheep",
          name: "Ovelha Teimosa",
          side: "b",
          maxHp: 200,
          attack: 10,
          imagination: 10,
          defense: 20,
          speed: 2,
          passives: ["barreira-la", "resistencia-rural"],
        },
      ],
    });
    state.combatants[0]!.pa = 10;
    state.queue = ["attacker"];
    state.activeId = "attacker";

    applyAction(state, { combatantId: "attacker", kind: "ability", abilityId: "hit", targetId: "sheep" });

    expect(state.events.find((event) => event.type === "damage")?.amount)
      .toBeCloseTo(strikeDamage(30, 1, 20, false) * 0.8);
    expect(stat(state.combatants[1]!, "speed")).toBe(2);
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "passive-triggered",
      passiveId: "resistencia-rural",
    }));
  });

  it("uses the Batedor's Mão Leve to drain five PA on hit", () => {
    const state = createBattle(setup({
      abilities: [{
        id: "mao-leve",
        name: "Mão Leve",
        target: "enemy",
        power: "physical",
        multiplier: 0.5,
        paDrain: 5,
        cannotMiss: true,
      }],
    }));
    state.combatants[0]!.pa = 10;
    state.combatants[1]!.pa = 15;
    state.queue = ["pip"];
    state.activeId = "pip";

    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: "mao-leve", targetId: "enemy" });

    expect(state.combatants[1]!.pa).toBe(10);
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "resource-spent",
      combatantId: "enemy",
      resource: "pa",
      amount: 5,
      sourceId: "mao-leve",
    }));
  });

  it("reflects physical damage after the hedgehog uses Enrolar", () => {
    const state = createBattle(setup({
      abilities: [{
        id: "hit",
        name: "Hit",
        target: "enemy",
        power: "physical",
        multiplier: 1,
        cannotMiss: true,
      }],
    }));
    const attacker = state.combatants[0]!;
    const hedgehog = state.combatants[1]!;
    hedgehog.abilities = [{
      id: "enrolar",
      name: "Enrolar",
      target: "self",
      selfEffects: [{ kind: "physical-reflection", amount: 10, turns: 2 }],
    }];
    hedgehog.pa = 10;
    state.queue = [hedgehog.id];
    state.activeId = hedgehog.id;
    applyAction(state, { combatantId: hedgehog.id, kind: "ability", abilityId: "enrolar" });

    attacker.pa = 10;
    state.queue = [attacker.id];
    state.queueIndex = 0;
    state.activeId = attacker.id;
    applyAction(state, { combatantId: attacker.id, kind: "ability", abilityId: "hit", targetId: hedgehog.id });

    const incomingDamage = state.events.find((event) => event.type === "damage" && event.abilityId === "hit");
    const reflectedDamage = state.events.find((event) => event.type === "damage" && event.abilityId === "enrolar");
    expect(reflectedDamage?.amount).toBeCloseTo((incomingDamage?.amount as number) * 0.1);
    expect(attacker.hp).toBeLessThan(attacker.maxHp);
  });

  it("gives the stray cat its documented twenty-percent evasion chance", () => {
    let evasionOccurred = false;
    for (let seed = 1; seed <= 40 && !evasionOccurred; seed += 1) {
      const state = createBattle({
        seed,
        combatants: [
          {
            id: "attacker",
            name: "Attacker",
            side: "a",
            maxHp: 100,
            attack: 10,
            imagination: 10,
            defense: 0,
            speed: 5,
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
            id: "stray-cat",
            name: "Gato Vadio",
            side: "b",
            maxHp: 100,
            attack: 10,
            imagination: 10,
            defense: 0,
            speed: 1,
            passives: ["instinto-felino"],
          },
        ],
      });
      state.combatants[0]!.pa = 10;
      state.queue = ["attacker"];
      state.activeId = "attacker";
      applyAction(state, { combatantId: "attacker", kind: "ability", abilityId: "hit", targetId: "stray-cat" });
      evasionOccurred = state.events.some((event) =>
        event.type === "passive-triggered" && event.passiveId === "instinto-felino",
      );
    }

    expect(evasionOccurred).toBe(true);
  });

  it("triggers chicken alerts, sheep stun resistance, and guard-dog counters", () => {
    let chickenBonusApplied = false;
    for (let seed = 1; seed <= 30 && !chickenBonusApplied; seed += 1) {
      const state = createBattle({
        seed,
        combatants: [
          {
            id: "attacker",
            name: "Attacker",
            side: "a",
            maxHp: 100,
            attack: 10,
            imagination: 10,
            defense: 0,
            speed: 5,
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
            id: "chicken-target",
            spriteId: "galinha-frenetica",
            name: "Galinha",
            side: "b",
            maxHp: 100,
            attack: 10,
            imagination: 10,
            defense: 0,
            speed: 2,
          },
          {
            id: "chicken-ally",
            spriteId: "galinha-frenetica",
            name: "Outra Galinha",
            side: "b",
            maxHp: 100,
            attack: 10,
            imagination: 10,
            defense: 0,
            speed: 1,
            passives: ["cacarejo-alerta"],
          },
        ],
      });
      state.combatants[0]!.pa = 10;
      state.queue = ["attacker"];
      state.activeId = "attacker";
      applyAction(state, { combatantId: "attacker", kind: "ability", abilityId: "hit", targetId: "chicken-target" });
      chickenBonusApplied = stat(state.combatants[2]!, "attack") === 15;
    }
    expect(chickenBonusApplied).toBe(true);

    let sheepResisted = false;
    let sheepStunned = false;
    for (let seed = 1; seed <= 40; seed += 1) {
      const state = createBattle({
        seed,
        combatants: [
          {
            id: "attacker",
            name: "Attacker",
            side: "a",
            maxHp: 100,
            attack: 10,
            imagination: 10,
            defense: 0,
            speed: 5,
            abilities: [{ id: "stun", name: "Stun", target: "enemy", effects: [{ kind: "stun", turns: 1 }] }],
          },
          {
            id: "sheep",
            name: "Ovelha Teimosa",
            side: "b",
            maxHp: 100,
            attack: 10,
            imagination: 10,
            defense: 0,
            speed: 1,
            passives: ["teimosia"],
          },
        ],
      });
      state.combatants[0]!.pa = 10;
      state.queue = ["attacker"];
      state.activeId = "attacker";
      applyAction(state, { combatantId: "attacker", kind: "ability", abilityId: "stun", targetId: "sheep" });
      sheepResisted ||= !state.combatants[1]!.effects.some((effect) => effect.kind === "stun");
      sheepStunned ||= state.combatants[1]!.effects.some((effect) => effect.kind === "stun");
    }
    expect(sheepResisted).toBe(true);
    expect(sheepStunned).toBe(true);

    let counterattackOccurred = false;
    for (let seed = 1; seed <= 40 && !counterattackOccurred; seed += 1) {
      const state = createBattle({
        seed,
        combatants: [
          {
            id: "attacker",
            name: "Attacker",
            side: "b",
            maxHp: 100,
            attack: 10,
            imagination: 10,
            defense: 0,
            speed: 5,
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
            id: "victim",
            name: "Ally",
            side: "a",
            maxHp: 100,
            attack: 10,
            imagination: 10,
            defense: 0,
            speed: 2,
          },
          {
            id: "guardian",
            name: "Cão de Guarda",
            side: "a",
            maxHp: 100,
            attack: 20,
            imagination: 10,
            defense: 0,
            speed: 1,
            passives: ["reacao-protetora"],
          },
        ],
      });
      state.combatants[0]!.pa = 10;
      state.queue = ["attacker"];
      state.activeId = "attacker";
      applyAction(state, { combatantId: "attacker", kind: "ability", abilityId: "hit", targetId: "victim" });
      counterattackOccurred = state.events.some((event) =>
        event.type === "damage" && event.abilityId === "reacao-protetora",
      );
    }
    expect(counterattackOccurred).toBe(true);
  });

  it("stops a lethal hit at a Patriarch health threshold and grants PA", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "attacker",
          name: "Attacker",
          side: "a",
          maxHp: 100,
          attack: 100,
          imagination: 0,
          defense: 0,
          speed: 5,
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
          id: "patriarch",
          name: "Castor Patriarca",
          side: "b",
          maxHp: 100,
          attack: 10,
          imagination: 0,
          defense: 0,
          speed: 1,
          passives: [
            "siege-beaver-threshold",
            "siege-beaver-threshold-barricade",
            "siege-beaver-barricade-heal",
          ],
          abilities: [],
        },
      ],
    });
    state.combatants[0]!.pa = 10;
    state.queue = ["attacker"];
    state.activeId = "attacker";

    applyAction(state, { combatantId: "attacker", kind: "ability", abilityId: "hit", targetId: "patriarch" });

    expect(state.combatants[1]).toMatchObject({ hp: 95, pa: 10, alive: true });
    expect(state.combatants.some((combatant) =>
      combatant.spriteId === "barricada-troncos"
      && combatant.summonOwnerId === "patriarch"
      && combatant.base.defense === 80,
    )).toBe(true);
  });

  it("uses the Siege proof threshold and starting count for the False Prophet", () => {
    const battle = createBattle({
      seed: 1,
      startingProof: 10,
      proofVictoryThreshold: 10,
      combatants: [
        {
          id: "heroes",
          name: "Heroes",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 1,
        },
        {
          id: "prophet",
          name: "False Prophet",
          side: "b",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 10,
          passives: ["profecia-fazenda"],
        },
      ],
    });

    startRound(battle);

    expect(battle).toMatchObject({ proof: 10, winner: "b", phase: "ended" });
  });
});
