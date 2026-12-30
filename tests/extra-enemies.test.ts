import { describe, expect, it } from "vitest";
import {
  applyAction,
  chooseEnemyAction,
  createBattle,
  startRound,
  stat,
  toCombatAbility,
  type CombatantSetup,
} from "../packages/combat-engine/src/index.js";
import { enemies } from "../packages/game-data/src/index.js";
import { transformationSetup } from "../packages/combat-engine/src/teamSetup.js";

function enemyRecord(id: string) {
  const record = enemies.find((candidate) => candidate.id === id);
  if (!record) throw new Error(`Missing enemy catalog entry: ${id}`);
  return record;
}

function activeAbilities(id: string) {
  return enemyRecord(id).abilities.flatMap((source) => {
    const ability = toCombatAbility(source);
    return ability ? [ability] : [];
  });
}

function ability(id: string, abilityId: string) {
  const mapped = activeAbilities(id).find((candidate) => candidate.id === abilityId);
  if (!mapped) throw new Error(`Missing active ability mapping: ${id}/${abilityId}`);
  return mapped;
}

function combatant(
  id: string,
  side: "a" | "b",
  options: {
    hp?: number;
    passives?: string[];
    startingEffects?: CombatantSetup["startingEffects"];
    spriteFolder?: CombatantSetup["spriteFolder"];
  } = {},
): CombatantSetup {
  const record = enemyRecord(id);
  return {
    id,
    spriteId: id,
    spriteFolder: options.spriteFolder ?? "enemies",
    name: record.name,
    side,
    combatClass: record.class,
    maxHp: record.stats.hp,
    hp: options.hp,
    attack: record.stats.attack,
    imagination: record.stats.imagination,
    defense: record.stats.defense,
    speed: record.stats.speed,
    abilities: activeAbilities(id),
    passives: options.passives ?? record.abilities
      .filter((ability) => ability.kind === "passive")
      .map((ability) => ability.id),
    startingEffects: options.startingEffects,
    transformation: transformationSetup(record),
  };
}

function makeActive(state: ReturnType<typeof createBattle>, combatantId: string): void {
  state.activeId = combatantId;
  state.queue = [combatantId];
  state.queueIndex = 0;
  state.combatants.find((candidate) => candidate.id === combatantId)!.pa = 100;
}

function plainCombatant(
  id: string,
  side: "a" | "b",
  attack = 0,
  startingEffects?: CombatantSetup["startingEffects"],
): CombatantSetup {
  return {
    id,
    name: id,
    side,
    maxHp: 1000,
    attack,
    imagination: 0,
    defense: 0,
    speed: 5,
    precision: 100,
    critRate: 0,
    startingEffects,
    abilities: attack > 0
      ? [{
        id: "hit",
        name: "Hit",
        target: "enemy",
        power: "physical",
        multiplier: 1,
        cannotMiss: true,
        ignoreThreat: true,
      }]
      : [],
  };
}

describe("extra enemy implementations", () => {
  it("maps every active ability in the enemy catalog", () => {
    const unmapped = enemies.flatMap((record) =>
      record.abilities
        .filter((candidate) => candidate.kind === "active" && !toCombatAbility(candidate))
        .map((candidate) => `${record.id}/${candidate.id}`),
    );

    expect(unmapped).toEqual([]);
  });

  it("buffs the Camundongo while allies remain and attacks only when it is alone", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        plainCombatant("hero", "a"),
        combatant("camundongo-domestico", "b"),
        combatant("rato-capanga", "b"),
      ],
    });
    const mouse = state.combatants.find((candidate) =>
      candidate.spriteId === "camundongo-domestico",
    )!;
    const capanga = state.combatants.find((candidate) =>
      candidate.spriteId === "rato-capanga",
    )!;
    makeActive(state, mouse.id);

    expect(chooseEnemyAction(state, mouse)).toMatchObject({
      kind: "ability",
      abilityId: "comer-queijo",
      targetId: mouse.id,
    });

    mouse.pa = 0;
    expect(chooseEnemyAction(state, mouse)).toMatchObject({ kind: "pass" });

    capanga.alive = false;
    capanga.hp = 0;
    mouse.pa = 100;
    expect(chooseEnemyAction(state, mouse)).toMatchObject({
      kind: "ability",
      abilityId: "mao-leve",
      targetId: "hero",
    });
  });

  it("maps the new enemies' healing, bleed, PA-drain, and prepared attacks", () => {
    expect(ability("camundongo-domestico", "mao-leve")).toMatchObject({
      power: "physical",
      multiplier: 0.5,
      paDrain: 5,
    });
    expect(ability("camundongo-domestico", "comer-queijo")).toMatchObject({
      target: "self",
      healFractionOfMaxHp: 0.05,
      selfEffects: [
        { kind: "stat", stat: "attack", amount: 10 },
        { kind: "stat", stat: "defense", amount: 10 },
      ],
    });
    expect(ability("gato-domestico-s", "arranhao-sphynx")).toMatchObject({
      effects: [{ kind: "bleed", chance: 0.8, turns: 1 }],
    });
    expect(ability("gato-domestico-s", "lamber-feridas")).toMatchObject({
      target: "self",
      healFractionOfMaxHp: 0.15,
    });
    expect(ability("gato-domestico-p", "ataque-sorrateiro-persian")).toMatchObject({
      prepareNextAttackMultiplier: 2,
      selfEffects: [{ kind: "hidden", turns: 1 }],
      effects: [{ kind: "bleed", turns: 1 }],
    });
  });

  it("transforms the Camundongo into a Rato Capanga without losing permanent buffs", () => {
    const transformation = enemyRecord("camundongo-domestico").transformation;
    if (!transformation) throw new Error("Missing Camundongo transformation data");
    const state = createBattle({
      seed: 1,
      combatants: [
        plainCombatant("attacker", "a", 2000),
        combatant("camundongo-domestico", "b", { hp: 100, spriteFolder: "characters" }),
      ],
    });
    const mouse = state.combatants.find((candidate) => candidate.id === "camundongo-domestico")!;
    makeActive(state, mouse.id);
    applyAction(state, {
      combatantId: mouse.id,
      kind: "ability",
      abilityId: "comer-queijo",
      targetId: mouse.id,
    });
    expect(mouse.hp).toBe(114);
    expect(stat(mouse, "attack")).toBe(74);
    expect(stat(mouse, "defense")).toBe(44);

    makeActive(state, "attacker");
    applyAction(state, {
      combatantId: "attacker",
      kind: "ability",
      abilityId: "hit",
      targetId: mouse.id,
    });

    expect(mouse).toMatchObject({
      name: "Rato Capanga",
      spriteId: "rato-capanga",
      spriteFolder: "enemies",
      maxHp: transformation.stats.hp,
      hp: transformation.stats.hp,
      alive: true,
    });
    expect(stat(mouse, "attack")).toBe(transformation.stats.attack + 10);
    expect(stat(mouse, "defense")).toBe(transformation.stats.defense + 10);
    expect(mouse.effects.some((effect) => effect.kind === "hidden")).toBe(false);
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "passive-triggered",
      combatantId: mouse.id,
      passiveId: "traidor-camundongo",
    }));
  });

  it("gives the Sphynx one extra hit and bleed after an ally attacks from Hidden", () => {
    const sphynx = combatant("gato-domestico-s", "a");
    const hiddenAlly = {
      ...plainCombatant("hidden-ally", "a", 10, [{ kind: "hidden", turns: 1 }]),
      abilities: [{
        id: "hit",
        name: "Hit",
        target: "enemy" as const,
        power: "physical" as const,
        multiplier: 0.1,
        hits: 3,
        cannotMiss: true,
      }],
    };
    const target = plainCombatant("target", "b");
    const state = createBattle({ seed: 1, combatants: [hiddenAlly, target, sphynx] });
    makeActive(state, hiddenAlly.id);
    const targetState = state.combatants.find((candidate) => candidate.id === target.id)!;

    applyAction(state, {
      combatantId: hiddenAlly.id,
      kind: "ability",
      abilityId: "hit",
      targetId: target.id,
    });

    expect(state.events).toContainEqual(expect.objectContaining({
      type: "damage",
      attackerId: sphynx.id,
      targetId: target.id,
      abilityId: "trabalho-sombras-sphynx",
    }));
    expect(state.events.filter((event) =>
      event.type === "damage" && event.attackerId === sphynx.id,
    )).toHaveLength(1);
    expect(targetState.effects).toContainEqual(expect.objectContaining({
      kind: "bleed",
      turnsLeft: 1,
      sourceId: "trabalho-sombras-sphynx",
    }));
  });

  it("prepares the Persian's hidden strike and grants PA for actual enemy bleed damage", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        combatant("gato-domestico-p", "a"),
        plainCombatant("bleeding-opponent", "b", 0, [{ kind: "bleed", turns: 2 }]),
      ],
    });
    const persian = state.combatants.find((candidate) => candidate.id === "gato-domestico-p")!;
    const opponent = state.combatants.find((candidate) => candidate.id === "bleeding-opponent")!;
    makeActive(state, persian.id);

    applyAction(state, {
      combatantId: persian.id,
      kind: "ability",
      abilityId: "ataque-sorrateiro-persian",
      targetId: opponent.id,
    });
    expect(persian.pendingAttack).toMatchObject({
      abilityId: "ataque-sorrateiro-persian",
      targetId: opponent.id,
      multiplier: 2,
    });
    expect(persian.effects.some((effect) => effect.kind === "hidden")).toBe(true);
    expect(state.events.some((event) => event.type === "damage" && event.attackerId === persian.id))
      .toBe(false);

    makeActive(state, persian.id);
    applyAction(state, {
      combatantId: persian.id,
      kind: "ability",
      abilityId: "ataque-sorrateiro-persian",
      targetId: opponent.id,
    });
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "damage",
      attackerId: persian.id,
      targetId: opponent.id,
      abilityId: "ataque-sorrateiro-persian",
    }));
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "effect-applied",
      targetId: opponent.id,
      effect: "bleed",
    }));

    makeActive(state, opponent.id);
    const paBeforeBleed = persian.pa;
    applyAction(state, { combatantId: opponent.id, kind: "pass" });
    expect(persian.pa).toBe(paBeforeBleed + 1);
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "passive-triggered",
      combatantId: persian.id,
      passiveId: "oportunista-persiano",
      targetId: opponent.id,
    }));

    const guardedState = createBattle({
      seed: 1,
      combatants: [
        combatant("gato-domestico-p", "a"),
        plainCombatant("guarded-opponent", "b", 0, [
          { kind: "bleed", turns: 2 },
          { kind: "guard", turns: 1 },
        ]),
      ],
    });
    const guardedPersian = guardedState.combatants.find((candidate) =>
      candidate.id === "gato-domestico-p",
    )!;
    const guardedOpponent = guardedState.combatants.find((candidate) =>
      candidate.id === "guarded-opponent",
    )!;
    makeActive(guardedState, guardedOpponent.id);
    applyAction(guardedState, { combatantId: guardedOpponent.id, kind: "pass" });
    expect(guardedPersian.pa).toBe(0);
  });

  it("places the Four Horsemen in the Fim do Mundo category", () => {
    expect(["morte", "guerra", "peste", "fome"].map((id) => enemyRecord(id).chapter))
      .toEqual(["Fim do Mundo", "Fim do Mundo", "Fim do Mundo", "Fim do Mundo"]);
  });

  it("summons the A13 Patriarch barricade with 100 HP and Threat", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "attacker",
          name: "Attacker",
          side: "a",
          maxHp: 1000,
          attack: 1000,
          imagination: 0,
          defense: 0,
          speed: 5,
          abilities: [{
            id: "hit",
            name: "Hit",
            target: "enemy",
            power: "physical",
            multiplier: 100,
            cannotMiss: true,
          }],
        },
        combatant("castor-patriarca", "b", {
          passives: ["siege-beaver-threshold", "siege-beaver-threshold-barricade"],
        }),
      ],
    });
    makeActive(state, "attacker");

    applyAction(state, {
      combatantId: "attacker",
      kind: "ability",
      abilityId: "hit",
      targetId: "castor-patriarca",
    });

    const barricade = state.combatants.find((candidate) =>
      candidate.spriteId === "barricada-troncos",
    );
    expect(barricade).toMatchObject({ maxHp: 100, hp: 100, alive: true });
    expect(barricade?.effects).toContainEqual(expect.objectContaining({ kind: "threat" }));
  });

  it("keeps the document's identity and base stats for the new opponents", () => {
    expect(enemyRecord("morte")).toMatchObject({
      race: "Abutre",
      class: "Demônio",
      stats: { hp: 1000, attack: 50, imagination: 100, defense: 30, speed: 6 },
    });
    expect(enemyRecord("guerra")).toMatchObject({
      race: "Coelho",
      class: "Demônio",
      stats: { hp: 1000, attack: 100, imagination: 50, defense: 30, speed: 6 },
    });
    expect(enemyRecord("peste")).toMatchObject({
      race: "Enxame de Mariposas",
      class: "Demônio",
      stats: { hp: 1000, attack: 50, imagination: 100, defense: 30, speed: 6 },
    });
    expect(enemyRecord("fome")).toMatchObject({
      race: "Cervo",
      class: "Demônio",
      stats: { hp: 1000, attack: 50, imagination: 50, defense: 80, speed: 6 },
    });
    expect(enemyRecord("guardia-lago")).toMatchObject({
      race: "Cisne",
      class: "Anjo",
      stats: { hp: 1000, attack: 50, imagination: 100, defense: 30, speed: 6 },
    });
    expect(enemyRecord("raposa-sorrateira")).toMatchObject({
      race: "Raposa",
      class: "Ladino",
      stats: { hp: 700, attack: 70, imagination: 12, defense: 26, speed: 7 },
    });
  });

  it("adds the Crocodile and Pig Brothers with their documented stats and mapped abilities", () => {
    expect(enemyRecord("crocodilo-esgoto")).toMatchObject({
      boss: "area",
      chapter: "Cidade",
      race: "Crocodilo",
      class: "Guerreiro",
      stats: { hp: 3000, attack: 70, imagination: 5, defense: 90, speed: 2 },
    });
    expect(enemyRecord("porco-primogenito")).toMatchObject({
      boss: "area",
      chapter: "Fazenda",
      stats: { hp: 1500, speed: 4 },
    });
    expect(enemyRecord("porco-meio")).toMatchObject({
      boss: "area",
      chapter: "Fazenda",
      stats: { hp: 700, speed: 3 },
    });
    expect(enemyRecord("porco-cacula")).toMatchObject({
      boss: "area",
      chapter: "Fazenda",
      stats: { hp: 500, speed: 6 },
    });
    for (const id of ["crocodilo-esgoto", "porco-primogenito", "porco-meio", "porco-cacula"]) {
      expect(enemyRecord(id).abilities.filter((source) => source.kind === "active")
        .every((source) => toCombatAbility(source) !== null)).toBe(true);
    }
    expect(ability("crocodilo-esgoto", "golpe-de-cauda-crocodilo")).toMatchObject({
      target: "enemies",
      power: "physical",
      multiplier: 1,
    });
    expect(ability("porco-primogenito", "dormir-porco-primogenito").stunnedTurnHealingFractions)
      .toEqual([0.15, 0.25]);
    expect(ability("porco-meio", "barricada-porco").summon?.templates[0]).toMatchObject({
      id: "barricada-troncos",
      maxHp: 200,
      defense: 0,
    });
  });

  it("reduces physical damage to the Crocodile by 20 percent", () => {
    const damageAgainstCrocodile = (passives: string[]) => {
      const target = combatant("crocodilo-esgoto", "b", { passives });
      target.defense = 0;
      const state = createBattle({
        seed: 2,
        combatants: [plainCombatant("attacker", "a", 100), target],
      });
      makeActive(state, "attacker");
      applyAction(state, {
        combatantId: "attacker",
        kind: "ability",
        abilityId: "hit",
        targetId: "crocodilo-esgoto",
      });
      return 3000 - state.combatants.find((candidate) => candidate.id === "crocodilo-esgoto")!.hp;
    };

    expect(damageAgainstCrocodile([])).toBe(100);
    expect(damageAgainstCrocodile(["pele-grossa-crocodilo"])).toBe(80);
  });

  it("updates Pig Brother passives when siblings are defeated", () => {
    const state = createBattle({
      seed: 3,
      combatants: [
        plainCombatant("attacker", "a", 10000),
        combatant("porco-primogenito", "b"),
        combatant("porco-meio", "b"),
        combatant("porco-cacula", "b"),
      ],
    });
    const oldest = state.combatants.find((candidate) => candidate.spriteId === "porco-primogenito")!;
    const middle = state.combatants.find((candidate) => candidate.spriteId === "porco-meio")!;
    const youngest = state.combatants.find((candidate) => candidate.spriteId === "porco-cacula")!;
    const oldestBase = enemyRecord("porco-primogenito").stats;
    const middleBase = enemyRecord("porco-meio").stats;
    const youngestBase = enemyRecord("porco-cacula").stats;

    expect(stat(youngest, "attack")).toBe(youngestBase.attack + 40);
    expect(stat(youngest, "defense")).toBe(youngestBase.defense + 40);
    expect(stat(middle, "speed")).toBe(middleBase.speed + 1);

    makeActive(state, "attacker");
    applyAction(state, {
      combatantId: "attacker",
      kind: "ability",
      abilityId: "hit",
      targetId: youngest.id,
    });
    expect(stat(oldest, "attack")).toBe(oldestBase.attack + 80);
    expect(stat(oldest, "speed")).toBe(oldestBase.speed + 3);
    expect(stat(oldest, "defense")).toBe(oldestBase.defense + 20);
    expect(stat(middle, "attack")).toBe(middleBase.attack + 80);
    expect(oldest.effects.some((effect) => effect.kind === "critical-immunity")).toBe(true);
    expect(middle.effects.some((effect) => effect.kind === "threat" && effect.sourceId === "irmao-do-meio"))
      .toBe(true);

    makeActive(state, "attacker");
    applyAction(state, {
      combatantId: "attacker",
      kind: "ability",
      abilityId: "hit",
      targetId: oldest.id,
    });
    expect(stat(middle, "speed")).toBe(middleBase.speed);
  });

  it("stacks the Firstborn's bonus for each younger sibling defeated", () => {
    const state = createBattle({
      seed: 4,
      combatants: [
        plainCombatant("attacker", "a", 10000),
        combatant("porco-primogenito", "b"),
        combatant("porco-meio", "b"),
        combatant("porco-cacula", "b"),
      ],
    });
    const oldest = state.combatants.find((candidate) => candidate.spriteId === "porco-primogenito")!;
    const middle = state.combatants.find((candidate) => candidate.spriteId === "porco-meio")!;
    const oldestBase = enemyRecord("porco-primogenito").stats;

    for (const target of ["porco-cacula", "porco-meio"]) {
      makeActive(state, "attacker");
      applyAction(state, {
        combatantId: "attacker",
        kind: "ability",
        abilityId: "hit",
        targetId: target,
      });
    }

    expect(stat(oldest, "attack")).toBe(oldestBase.attack + 160);
    expect(stat(oldest, "speed")).toBe(oldestBase.speed + 6);
    expect(stat(oldest, "defense")).toBe(oldestBase.defense + 40);
    expect(middle.alive).toBe(false);
  });

  it("uses the Pig Brothers' barricade and construction abilities strategically", () => {
    const state = createBattle({
      seed: 5,
      combatants: [
        plainCombatant("hero", "a"),
        combatant("porco-primogenito", "b"),
        combatant("porco-meio", "b"),
        combatant("porco-cacula", "b"),
        plainCombatant("other-ally", "b"),
      ],
    });
    const oldest = state.combatants.find((candidate) => candidate.spriteId === "porco-primogenito")!;
    const middle = state.combatants.find((candidate) => candidate.spriteId === "porco-meio")!;
    const youngest = state.combatants.find((candidate) => candidate.spriteId === "porco-cacula")!;

    makeActive(state, middle.id);
    const barricadeAction = chooseEnemyAction(state, middle);
    expect(barricadeAction).toMatchObject({ abilityId: "barricada-porco" });
    applyAction(state, barricadeAction);
    expect(state.combatants.find((candidate) => candidate.spriteId === "barricada-troncos"))
      .toMatchObject({ maxHp: 200, hp: 200, alive: true, base: { defense: 0 } });
    expect(state.combatants.find((candidate) => candidate.spriteId === "barricada-troncos")?.effects)
      .toContainEqual(expect.objectContaining({ kind: "threat" }));

    makeActive(state, youngest.id);
    const constructionAction = chooseEnemyAction(state, youngest);
    expect(constructionAction).toMatchObject({ abilityId: "construcao-porco" });
    applyAction(state, constructionAction);
    expect([oldest, middle, youngest].every((pig) => pig.effects.some((effect) =>
      effect.kind === "stat"
      && effect.stat === "defense"
      && effect.sourceId === "construcao-porco"
      && effect.amount === 50,
    ))).toBe(true);
    expect(state.combatants.find((candidate) => candidate.id === "other-ally")!.effects
      .some((effect) => effect.sourceId === "construcao-porco")).toBe(false);

    makeActive(state, youngest.id);
    expect(chooseEnemyAction(state, youngest).abilityId).toBe("arremessar-tijolo");
    applyAction(state, {
      combatantId: youngest.id,
      kind: "ability",
      abilityId: "construcao-porco",
    });
    expect([oldest, middle, youngest].every((pig) => pig.effects.filter((effect) =>
      effect.kind === "stat"
      && effect.stat === "defense"
      && effect.sourceId === "construcao-porco"
      && effect.amount === 50,
    ).length === 1)).toBe(true);
  });

  it("keeps Pig Brother AI attacks on a threatened player", () => {
    const state = createBattle({
      seed: 6,
      combatants: [
        plainCombatant("threatened-hero", "a", 0, [{ kind: "threat" }]),
        plainCombatant("other-hero", "a"),
        combatant("porco-cacula", "b"),
      ],
    });
    const youngest = state.combatants.find((candidate) => candidate.spriteId === "porco-cacula")!;
    makeActive(state, youngest.id);
    const constructionAction = chooseEnemyAction(state, youngest);
    expect(constructionAction).toMatchObject({ abilityId: "construcao-porco" });
    applyAction(state, constructionAction);
    expect(state.combatants.find((candidate) => candidate.id === "threatened-hero")?.effects)
      .toContainEqual(expect.objectContaining({ kind: "threat" }));

    makeActive(state, youngest.id);
    const attackAction = chooseEnemyAction(state, youngest);
    expect(attackAction.abilityId).toBe("arremessar-tijolo");
    expect(attackAction.targetId).toBe("threatened-hero");
    expect(() => applyAction(state, attackAction)).not.toThrow();
  });

  it("uses the Crocodile's tail attack against multiple opponents", () => {
    const state = createBattle({
      seed: 4,
      combatants: [
        plainCombatant("first-hero", "a"),
        plainCombatant("second-hero", "a"),
        combatant("crocodilo-esgoto", "b"),
      ],
    });
    const crocodile = state.combatants.find((candidate) => candidate.spriteId === "crocodilo-esgoto")!;
    makeActive(state, crocodile.id);

    expect(chooseEnemyAction(state, crocodile)).toMatchObject({
      abilityId: "golpe-de-cauda-crocodilo",
    });
  });

  it("maps every active ability for the extra opponents to its intended combat behavior", () => {
    expect(ability("morte", "pressagio")).toMatchObject({
      target: "enemy",
      effects: [{ kind: "death-omen", turns: 3 }],
    });
    expect(ability("morte", "corte-do-ceifador")).toMatchObject({
      power: "physical",
      multiplier: 1,
      conditionalHit: {
        targetEffect: "death-omen",
        multiplier: 2,
        power: "imaginary",
        guaranteeCriticalBelowHealthFraction: 0.5,
        gainPAOnHit: 4,
      },
    });
    expect(ability("guerra", "corte-lendario")).toMatchObject({
      power: "physical",
      multiplier: 0.5,
    });
    expect(ability("guerra", "golpe-furia")).toMatchObject({ power: "physical", multiplier: 2 });
    expect(ability("guerra", "arte-guerra")).toMatchObject({ power: "physical", multiplier: 0.4 });
    expect(ability("peste", "enxame")).toMatchObject({
      target: "enemies",
      power: "imaginary",
      multiplier: 0.5,
      conditionalHit: { targetEffect: "plague", multiplier: 0.5, power: "imaginary" },
    });
    expect(ability("peste", "plantar-praga")).toMatchObject({
      target: "enemy",
      effects: [{ kind: "plague", amount: 1 }],
    });
    expect(ability("fome", "dar-parte")).toMatchObject({
      target: "ally",
      heal: { flat: 200 },
    });
    expect(ability("guardia-lago", "beijo-amor")).toMatchObject({
      target: "ally",
      heal: { stat: "imagination", multiplier: 0.5 },
      healingHits: 4,
    });
    expect(ability("guardia-lago", "fruto-compaixao")).toMatchObject({
      target: "allies",
      heal: { stat: "imagination", multiplier: 0.25 },
      healingHits: 1,
    });
    expect(ability("raposa-sorrateira", "golpe-rapido-raposa")).toMatchObject({
      power: "physical",
      multiplier: 1,
      effects: [{ kind: "stun", turns: 1 }],
    });
    expect(ability("raposa-sorrateira", "avancar-predar")).toMatchObject({
      power: "physical",
      multiplier: 1,
      conditionalHit: { targetHealthBelowFraction: 0.25, multiplier: 2, power: "physical" },
    });
  });

  it("uses Maple's and the Flying Squirrel's area attacks against every opponent, including Threat", () => {
    for (const [enemyId, abilityId] of [
      ["maple", "maple-chuva-nozes"],
      ["esquilo-voador", "noz-explosiva"],
    ] as const) {
      const state = createBattle({
        seed: 7,
        combatants: [
          plainCombatant("hero-1", "a"),
          plainCombatant("hero-threatened", "a", 0, [{ kind: "threat", turns: 2 }]),
          plainCombatant("hero-3", "a"),
          combatant(enemyId, "b"),
        ],
      });
      const enemy = state.combatants.find((candidate) => candidate.id === enemyId)!;
      makeActive(state, enemy.id);

      const action = chooseEnemyAction(state, enemy);
      expect(action).toMatchObject({ kind: "ability", abilityId });
      expect(action.targetId).toBeUndefined();

      applyAction(state, action);
      const hits = state.events.filter((event) =>
        event.type === "damage" && event.attackerId === enemy.id && event.abilityId === abilityId,
      );
      expect(hits.map((event) => event.targetId).sort()).toEqual([
        "hero-1",
        "hero-3",
        "hero-threatened",
      ]);
    }
  });

  it("charges Derrubar Árvore, passes the turn, and hits all opponents next turn", () => {
    const state = createBattle({
      seed: 8,
      combatants: [
        plainCombatant("hero-1", "a"),
        plainCombatant("hero-2", "a"),
        plainCombatant("hero-3", "a"),
        combatant("castor-engenheiro", "b"),
      ],
    });
    const engineer = state.combatants.find((candidate) => candidate.id === "castor-engenheiro")!;
    makeActive(state, engineer.id);

    const charge = chooseEnemyAction(state, engineer);
    expect(charge).toMatchObject({ kind: "ability", abilityId: "derrubar-arvore" });
    expect(charge.targetId).toBeUndefined();
    applyAction(state, charge);
    expect(engineer.pendingAttack).toMatchObject({ abilityId: "derrubar-arvore", area: true });
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "turn-passed",
      combatantId: engineer.id,
    }));

    makeActive(state, engineer.id);
    const strike = chooseEnemyAction(state, engineer);
    expect(strike).toMatchObject({ kind: "ability", abilityId: "derrubar-arvore" });
    expect(strike.targetId).toBeUndefined();
    applyAction(state, strike);

    const hits = state.events.filter((event) =>
      event.type === "damage" && event.attackerId === engineer.id && event.abilityId === "derrubar-arvore",
    );
    expect(hits.map((event) => event.targetId).sort()).toEqual(["hero-1", "hero-2", "hero-3"]);
  });

  it("gives the Mimic the Parrot's Repetição and its speed-based support ability", () => {
    expect(ability("passaro-imitador", "repeticao")).toMatchObject({
      target: "enemy",
      copyLastAbility: true,
    });
    expect(ability("papagaio-falante", "repeticao")).toMatchObject({
      target: "enemy",
      copyLastAbility: true,
    });
    expect(ability("passaro-imitador", "canto-veloz")).toMatchObject({
      target: "ally",
      heal: { stat: "speed", multiplier: 20 },
      effects: [{ kind: "stat", stat: "speed", amount: 5, turns: 1 }],
    });

    const state = createBattle({
      seed: 9,
      combatants: [
        plainCombatant("hero", "a"),
        combatant("passaro-imitador", "b", { startingEffects: [{ kind: "hidden", turns: 1 }] }),
        combatant("guerra", "b", { hp: 850 }),
      ],
    });
    const bird = state.combatants.find((candidate) => candidate.id === "passaro-imitador")!;
    const war = state.combatants.find((candidate) => candidate.id === "guerra")!;
    makeActive(state, bird.id);

    const action = chooseEnemyAction(state, bird);
    expect(action).toMatchObject({ abilityId: "canto-veloz", targetId: war.id });
    applyAction(state, action);

    expect(war.hp).toBe(war.maxHp);
    expect(stat(war, "speed")).toBe(9);
  });

  it("hits a second random opponent with the Porco Obeso's Investida", () => {
    expect(ability("porco-obeso", "investida")).toMatchObject({
      target: "enemy",
      power: "physical",
      multiplier: 1.5,
      randomSecondaryTargetMultiplier: 0.5,
    });
    const state = createBattle({
      seed: 10,
      combatants: [
        plainCombatant("hero-1", "a"),
        plainCombatant("hero-2", "a"),
        combatant("porco-obeso", "b"),
      ],
    });
    const pig = state.combatants.find((candidate) => candidate.id === "porco-obeso")!;
    pig.critRate = 0;
    makeActive(state, pig.id);

    const action = chooseEnemyAction(state, pig);
    expect(action.abilityId).toBe("investida");
    expect(action.targetId).toBeDefined();
    applyAction(state, action);

    const hits = state.events.filter((event) =>
      event.type === "damage" && event.attackerId === pig.id && event.abilityId === "investida",
    );
    expect(hits).toHaveLength(2);
    expect(hits.map((event) => event.targetId)).toContain(action.targetId);
    expect(hits.some((event) => event.targetId !== action.targetId)).toBe(true);
    expect(hits.find((event) => event.targetId === action.targetId)?.amount).toBe(57);
    expect(hits.find((event) => event.targetId !== action.targetId)?.amount).toBe(19);
  });

  it("makes Fome use Dar Parte on a different injured ally", () => {
    const state = createBattle({
      seed: 5,
      combatants: [
        plainCombatant("hero", "a"),
        combatant("fome", "b", { hp: 400 }),
        combatant("guerra", "b", { hp: 700 }),
      ],
    });
    const famine = state.combatants.find((candidate) => candidate.id === "fome")!;
    const war = state.combatants.find((candidate) => candidate.id === "guerra")!;
    makeActive(state, famine.id);

    const action = chooseEnemyAction(state, famine);
    expect(action).toMatchObject({
      kind: "ability",
      abilityId: "dar-parte",
      targetId: war.id,
    });

    applyAction(state, action);
    expect(war.hp).toBe(900);
  });

  it("does not choose Dar Parte when Fome has no other ally", () => {
    const state = createBattle({
      seed: 6,
      combatants: [
        plainCombatant("hero", "a"),
        combatant("fome", "b", { hp: 400 }),
      ],
    });
    const famine = state.combatants.find((candidate) => candidate.id === "fome")!;
    makeActive(state, famine.id);

    const action = chooseEnemyAction(state, famine);
    expect(action.abilityId).not.toBe("dar-parte");
    expect(() => applyAction(state, action)).not.toThrow();
  });

  it("removes positive stat bonuses and Fury when Fome uses Grito do Vazio", () => {
    const state = startRound(createBattle({
      seed: 4,
      combatants: [
        combatant("fome", "a"),
        combatant("guerra", "b", {
          passives: ["progressao-conflito"],
          startingEffects: [
            { kind: "fury", amount: 4 },
            { kind: "stat", stat: "attack", amount: 20, turns: 2 },
            { kind: "stat", stat: "defense", amount: -10, turns: 2 },
          ],
        }),
      ],
    }));
    makeActive(state, "fome");

    applyAction(state, {
      combatantId: "fome",
      kind: "ability",
      abilityId: "grito-vazio",
      targetId: "guerra",
    });

    const war = state.combatants.find((candidate) => candidate.id === "guerra")!;
    expect(war.effects.some((effect) => effect.kind === "fury")).toBe(false);
    expect(war.effects.some((effect) =>
      effect.kind === "stat" && (effect.amount ?? 0) > 0,
    )).toBe(false);
    expect(war.effects).toContainEqual(expect.objectContaining({
      kind: "stat",
      stat: "defense",
      amount: -10,
    }));
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "resource-spent",
      combatantId: "guerra",
      resource: "fury",
      total: 0,
    }));
  });

  it("grants Guerra Fury for a defeated Horseman, not for a player ally", () => {
    const finisher = {
      id: "finish",
      name: "Finalizar",
      target: "enemy" as const,
      power: "physical" as const,
      multiplier: 100,
    };
    const playerAlly: CombatantSetup = {
      id: "ally",
      spriteId: "pato-bravo",
      name: "Aliado",
      side: "a",
      maxHp: 100,
      hp: 10,
      attack: 20,
      imagination: 20,
      defense: 0,
      speed: 5,
      abilities: [],
    };
    const war = combatant("guerra", "b");
    war.abilities = [finisher];
    const allyBattle = startRound(createBattle({
      seed: 2,
      combatants: [playerAlly, war],
    }));
    makeActive(allyBattle, "guerra");
    applyAction(allyBattle, {
      combatantId: "guerra",
      kind: "ability",
      abilityId: "finish",
      targetId: "ally",
    });

    expect(allyBattle.combatants.find((candidate) => candidate.id === "guerra")?.effects)
      .not.toContainEqual(expect.objectContaining({ kind: "fury" }));
    expect(allyBattle.events).not.toContainEqual(expect.objectContaining({
      type: "resource-gained",
      combatantId: "guerra",
      resource: "fury",
    }));

    const hero = combatant("pato-bravo", "a");
    hero.abilities = [finisher];
    const horsemanBattle = startRound(createBattle({
      seed: 3,
      combatants: [hero, combatant("guerra", "b"), combatant("morte", "b", { hp: 10 })],
    }));
    makeActive(horsemanBattle, "pato-bravo");
    applyAction(horsemanBattle, {
      combatantId: "pato-bravo",
      kind: "ability",
      abilityId: "finish",
      targetId: "morte",
    });

    expect(horsemanBattle.combatants.find((candidate) => candidate.id === "guerra")?.effects)
      .toContainEqual(expect.objectContaining({ kind: "fury", amount: 5 }));
    expect(horsemanBattle.events).toContainEqual(expect.objectContaining({
      type: "resource-gained",
      combatantId: "guerra",
      resource: "fury",
      amount: 5,
      total: 5,
    }));
  });

  it("tracks the Touro Furioso's attack stacks as capped Fury", () => {
    const attacker = plainCombatant("attacker", "a", 100);
    attacker.abilities[0]!.hits = 2;
    const state = startRound(createBattle({
      seed: 3,
      combatants: [
        attacker,
        combatant("touro-furioso", "b", {
          startingEffects: [{ kind: "fury", amount: 24 }],
        }),
      ],
    }));
    makeActive(state, "attacker");

    applyAction(state, {
      combatantId: "attacker",
      kind: "ability",
      abilityId: "hit",
      targetId: "touro-furioso",
    });

    const bull = state.combatants.find((candidate) => candidate.id === "touro-furioso")!;
    expect(bull.effects).toContainEqual(expect.objectContaining({ kind: "fury", amount: 26 }));
    expect(stat(bull, "attack")).toBe(400);
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "resource-gained",
      combatantId: "touro-furioso",
      resource: "fury",
      amount: 1,
      total: 26,
      maximum: 26,
    }));
  });

  it("records the amount of healing that overflowed a full target's health", () => {
    const healer: CombatantSetup = {
      id: "healer",
      spriteId: "pato-bravo",
      name: "Curandeiro",
      side: "a",
      maxHp: 100,
      hp: 100,
      attack: 10,
      imagination: 10,
      defense: 10,
      speed: 5,
      abilities: [{
        id: "heal",
        name: "Cura",
        target: "ally",
        heal: { flat: 40 },
      }],
    };
    const target: CombatantSetup = {
      ...healer,
      id: "target",
      name: "Alvo",
      abilities: [],
    };
    const state = startRound(createBattle({
      seed: 4,
      combatants: [healer, target, combatant("guerra", "b")],
    }));
    makeActive(state, "healer");
    applyAction(state, {
      combatantId: "healer",
      kind: "ability",
      abilityId: "heal",
      targetId: "target",
    });

    expect(state.combatants.find((candidate) => candidate.id === "target")?.hp).toBe(100);
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "healed",
      healerId: "healer",
      targetId: "target",
      amount: 0,
      overflow: 40,
    }));
  });

  it("eliminates the Presságio target when Morte is defeated", () => {
    const hero: CombatantSetup = {
      id: "hero",
      spriteId: "pato-bravo",
      name: "Herói",
      side: "a",
      maxHp: 500,
      attack: 1000,
      imagination: 20,
      defense: 0,
      speed: 5,
      abilities: [{ id: "finish", name: "Finalizar", target: "enemy", power: "physical", multiplier: 10 }],
    };
    const state = startRound(createBattle({
      seed: 2,
      combatants: [hero, combatant("morte", "b", { hp: 10 })],
    }));
    makeActive(state, "morte");
    applyAction(state, {
      combatantId: "morte",
      kind: "ability",
      abilityId: "pressagio",
      targetId: "hero",
    });

    expect(state.combatants.find((candidate) => candidate.id === "hero")?.effects)
      .toContainEqual(expect.objectContaining({ kind: "death-omen", turnsLeft: 3 }));
    makeActive(state, "hero");
    applyAction(state, {
      combatantId: "hero",
      kind: "ability",
      abilityId: "finish",
      targetId: "morte",
    });

    expect(state).toMatchObject({ phase: "ended", winner: "b" });
    expect(state.combatants.find((candidate) => candidate.id === "hero")?.alive).toBe(false);
  });

  it("increases Praga only when its carrier takes an action instead of passing", () => {
    const carrier = combatant("pato-bravo", "a", {
      passives: [],
      startingEffects: [{ kind: "plague", amount: 1 }],
    });
    carrier.abilities = [{
      id: "basic-hit",
      name: "Golpe",
      target: "enemy",
      power: "physical",
      multiplier: 1,
    }];
    const state = startRound(createBattle({
      seed: 7,
      combatants: [carrier, combatant("peste", "b")],
    }));
    makeActive(state, "pato-bravo");
    applyAction(state, { combatantId: "pato-bravo", kind: "pass" });

    const hero = state.combatants.find((candidate) => candidate.id === "pato-bravo")!;
    expect(hero.effects.find((effect) => effect.kind === "plague")?.amount).toBe(1);
    makeActive(state, "pato-bravo");
    applyAction(state, {
      combatantId: "pato-bravo",
      kind: "ability",
      abilityId: "basic-hit",
      targetId: "peste",
    });

    expect(hero.effects.find((effect) => effect.kind === "plague")?.amount).toBe(2);
    expect(stat(hero, "attack")).toBeCloseTo(hero.base.attack * 0.6);
  });

  it("uses a fixed 30% contagion chance on both plague level-ups", () => {
    const contagionHits = (level: number, rng: number) => {
      const carrier = combatant("pato-bravo", "a", {
        passives: [],
        startingEffects: [{ kind: "plague", amount: level }],
      });
      carrier.abilities = [{ id: "wait", name: "Wait", target: "self" }];
      const ally = combatant("guardia-lago", "a", { passives: [] });
      const state = startRound(createBattle({
        seed: 1,
        combatants: [carrier, ally, combatant("guerra", "b")],
      }));
      makeActive(state, carrier.id);
      state.rng = rng;
      applyAction(state, {
        combatantId: carrier.id,
        kind: "ability",
        abilityId: "wait",
        targetId: carrier.id,
      });
      return state.combatants.find((candidate) => candidate.id === ally.id)!
        .effects.some((effect) => effect.kind === "plague");
    };

    expect(contagionHits(1, 0)).toBe(true);
    expect(contagionHits(2, 18)).toBe(false);
  });

  it("removes Plague with a 50% chance on each healing instance", () => {
    const healer: CombatantSetup = {
      id: "healer",
      spriteId: "pato-bravo",
      name: "Curandeiro",
      side: "a",
      maxHp: 100,
      hp: 100,
      attack: 10,
      imagination: 10,
      defense: 10,
      speed: 5,
      abilities: [{
        id: "heal",
        name: "Cura",
        target: "ally",
        heal: { flat: 20 },
      }],
    };
    const target = combatant("pato-bravo", "a", {
      hp: 80,
      passives: [],
      startingEffects: [{ kind: "plague", amount: 1 }],
    });
    const state = startRound(createBattle({
      seed: 2,
      combatants: [healer, target, combatant("guerra", "b")],
    }));
    makeActive(state, healer.id);
    state.rng = 0;
    applyAction(state, {
      combatantId: healer.id,
      kind: "ability",
      abilityId: "heal",
      targetId: target.id,
    });

    expect(state.combatants.find((candidate) => candidate.id === target.id)?.effects)
      .not.toContainEqual(expect.objectContaining({ kind: "plague" }));
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "effect-ended",
      combatantId: target.id,
      effect: "plague",
    }));
  });

  it("grants the Fox its hidden status and PA when an opponent passes", () => {
    const state = startRound(createBattle({
      seed: 9,
      combatants: [combatant("pato-bravo", "a"), combatant("raposa-sorrateira", "b")],
    }));
    const fox = state.combatants.find((candidate) => candidate.id === "raposa-sorrateira")!;
    const previousPa = fox.pa;
    makeActive(state, "pato-bravo");
    applyAction(state, { combatantId: "pato-bravo", kind: "pass" });

    expect(fox.pa).toBe(previousPa + 10);
    expect(fox.effects.some((effect) => effect.kind === "hidden")).toBe(true);
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "passive-triggered",
      combatantId: fox.id,
      passiveId: "oportunista-raposa",
    }));
  });

  it("cycles Horsemen bonuses in order and withholds the bonus from the last survivor", () => {
    const state = startRound(createBattle({
      seed: 5,
      combatants: [
        combatant("pato-bravo", "a"),
        combatant("morte", "b"),
        combatant("guerra", "b"),
        combatant("peste", "b"),
        combatant("fome", "b"),
      ],
    }));
    const war = state.combatants.find((candidate) => candidate.id === "guerra")!;
    const death = state.combatants.find((candidate) => candidate.id === "morte")!;
    expect(death.effects).toContainEqual(expect.objectContaining({ kind: "threat", roundsLeft: 1 }));
    expect(war.effects.some((effect) => effect.kind === "threat")).toBe(false);
    startRound(state);
    expect(war.effects).toContainEqual(expect.objectContaining({ kind: "threat" }));
    expect(death.effects.some((effect) => effect.kind === "threat")).toBe(false);

    const famine = state.combatants.find((candidate) => candidate.id === "fome")!;
    const previousPa = famine.pa;
    for (const rider of state.combatants.filter((candidate) =>
      ["morte", "guerra", "peste"].includes(candidate.id),
    )) {
      rider.hp = 0;
      rider.alive = false;
    }
    startRound(state);

    expect(famine.pa).toBe(previousPa + 10);
    expect(famine.effects.some((effect) => effect.kind === "threat")).toBe(false);
  });

  it("eliminates all opposing Guardians at 50 Provas without activating Amor Puro", () => {
    const healer: CombatantSetup = {
      id: "healer",
      spriteId: "pato-bravo",
      name: "Curandeiro",
      side: "a",
      maxHp: 100,
      hp: 50,
      attack: 10,
      imagination: 10,
      defense: 10,
      speed: 5,
      abilities: [{ id: "heal", name: "Cura", target: "ally", heal: { flat: 1 } }],
      passives: [],
    };
    const secondGuardian = combatant("guardia-lago", "b");
    secondGuardian.id = "guardia-lago-2";
    const survivingOpponent = combatant("pato-bravo", "b");
    survivingOpponent.id = "opponent";
    const state = startRound(createBattle({
      seed: 8,
      combatants: [
        healer,
        combatant("guardia-lago", "b"),
        secondGuardian,
        survivingOpponent,
      ],
    }));
    state.loveProof!.a = 49;
    makeActive(state, healer.id);
    applyAction(state, {
      combatantId: healer.id,
      kind: "ability",
      abilityId: "heal",
      targetId: healer.id,
    });

    expect(state.loveProof).toEqual({ a: 50, b: 0 });
    expect(state.winner).toBeNull();
    expect(state.phase).not.toBe("ended");
    expect(state.combatants.filter((candidate) =>
      candidate.side === "b" && candidate.id.startsWith("guardia-lago"),
    ).every((guardian) => !guardian.alive)).toBe(true);
    expect(state.combatants.find((candidate) => candidate.id === "opponent")?.alive).toBe(true);
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "combatant-defeated",
      combatantId: "guardia-lago",
      sourceId: "love-proof-limit",
    }));
    expect(state.events).not.toContainEqual(expect.objectContaining({
      type: "battle-ended",
      endReason: "guardian-eliminated",
    }));
  });

  it("eliminates one random opponent and resets a Guardian team's counter at 50", () => {
    const playerMember = (id: string, name: string): CombatantSetup => ({
      id,
      spriteId: "pato-bravo",
      name,
      side: "a",
      maxHp: 100,
      hp: 100,
      attack: 10,
      imagination: 10,
      defense: 10,
      speed: 5,
      abilities: [],
      passives: [],
    });
    const guardian = combatant("guardia-lago", "b");
    guardian.abilities = [{
      id: "single-heal",
      name: "Cura única",
      target: "ally",
      heal: { flat: 1 },
    }];
    const state = startRound(createBattle({
      seed: 9,
      combatants: [
        playerMember("player-1", "Jogador 1"),
        playerMember("player-2", "Jogador 2"),
        guardian,
        combatant("pato-bravo", "b"),
      ],
    }));
    state.loveProof!.b = 49;
    makeActive(state, guardian.id);
    applyAction(state, {
      combatantId: guardian.id,
      kind: "ability",
      abilityId: "single-heal",
      targetId: guardian.id,
    });

    expect(state.loveProof!.b).toBe(0);
    expect(state.combatants.filter((candidate) =>
      candidate.side === "a" && !candidate.alive,
    )).toHaveLength(1);
    expect(state.combatants.some((candidate) =>
      candidate.side === "a" && candidate.alive,
    )).toBe(true);
    expect(state.winner).toBeNull();
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "love-proof-reset",
      side: "b",
      amount: 0,
    }));
  });
});
