import { describe, expect, it } from "vitest";
import { applyAction, chooseEnemyAction, createBattle, stat } from "../packages/combat-engine/src/index.js";
import { getDailyExpedition, enemies } from "../packages/game-data/src/index.js";
import { toCombatAbility } from "../packages/combat-engine/src/catalogAdapter.js";

describe("daily expeditions", () => {
  it("keeps two consecutive two-day challenges active and varies modifiers by weekday", () => {
    const dates = Array.from({ length: 7 }, (_, weekday) => new Date(2026, 11, 6 + weekday));
    const expeditions = dates.map(getDailyExpedition);
    const challengeIds = (day: typeof expeditions[number]) => day.challenges.map((challenge) => challenge.id);

    expect(expeditions.every((expedition) => expedition.challenges.length === 2)).toBe(true);
    expect(new Set(challengeIds(expeditions[0]).filter((id) => challengeIds(expeditions[1]).includes(id))).size)
      .toBe(1);
    expect(new Set(challengeIds(expeditions[1]).filter((id) => challengeIds(expeditions[2]).includes(id))).size)
      .toBe(1);
    const sundayChallengeSunday = expeditions[0].challenges.find((challenge) => challenge.id.endsWith("domingo"));
    const sundayChallengeMonday = expeditions[1].challenges.find((challenge) => challenge.id.endsWith("domingo"));
    expect(sundayChallengeSunday?.statusMultipliers).not.toEqual(sundayChallengeMonday?.statusMultipliers);

    expect(expeditions.every((expedition) => expedition.featuredEncounters.length === 8)).toBe(true);
    expect(new Set(expeditions.map((expedition) =>
      expedition.featuredEncounters.map((featured) => featured.encounterId).join(","),
    )).size).toBeGreaterThan(1);
    expect(expeditions.every((expedition) =>
      expedition.challenges.every((challenge) =>
        challenge.dailyChallenge
        && Object.values(challenge.statusMultipliers ?? {}).some((multiplier) => multiplier > 1),
      )
      && expedition.featuredEncounters.every((featured) =>
        Object.keys(featured.multipliers).length >= 1
        && Object.keys(featured.multipliers).length <= 3
        && Object.values(featured.multipliers).every((multiplier) => multiplier >= 0.8 && multiplier <= 1.6),
      ),
    )).toBe(true);
    expect(getDailyExpedition(dates[0])).toEqual(expeditions[0]);
  });

  it("does not generate featured modifiers that round to zero percent", () => {
    const dates = Array.from({ length: 7 }, (_, weekday) => new Date(2026, 11, 6 + weekday));
    const multipliers = dates.flatMap((date) =>
      getDailyExpedition(date).featuredEncounters.flatMap((featured) => Object.values(featured.multipliers)),
    );

    expect(multipliers.every((multiplier) => Math.round((multiplier - 1) * 100) !== 0)).toBe(true);
  });

  it("uses the enemy Corvus in the Friday daily encounter", () => {
    const friday = getDailyExpedition(new Date(2026, 11, 11));
    const encounter = friday.challenges.find((challenge) => challenge.id === "desafio-diario-sexta");

    expect(encounter?.opponentIds).toContain("corvus-chefe");
    expect(encounter?.opponentIds).not.toContain("corvus");
  });

  it("makes the guard dog bark first, then use its empowered bite", () => {
    const record = enemies.find((enemy) => enemy.id === "cao-guarda")!;
    const abilities = record.abilities
      .filter((ability) => ability.kind === "active")
      .map(toCombatAbility)
      .filter((ability): ability is NonNullable<typeof ability> => ability !== null);
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "cao-guarda",
          spriteId: "cao-guarda",
          name: record.name,
          side: "b",
          maxHp: record.stats.hp,
          attack: record.stats.attack,
          imagination: record.stats.imagination,
          defense: record.stats.defense,
          speed: record.stats.speed,
          abilities,
        },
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
      ],
    });
    const dog = state.combatants.find((combatant) => combatant.id === "cao-guarda")!;
    dog.pa = 20;
    state.activeId = dog.id;
    state.queue = [dog.id];

    const bark = chooseEnemyAction(state, dog);
    expect(bark.abilityId).toBe("latido-intimidador");
    applyAction(state, bark);
    expect(stat(dog, "critRate")).toBe(70);
    expect(dog.effects).toContainEqual(expect.objectContaining({
      kind: "stat",
      stat: "critRate",
      amount: 60,
      turnsLeft: 2,
    }));

    dog.pa = 20;
    state.activeId = dog.id;
    state.queue = [dog.id];
    expect(chooseEnemyAction(state, dog)).toMatchObject({
      kind: "ability",
      abilityId: "mordida-defesa",
      targetId: "hero",
    });
  });

  it("heals the guard dog for 10% of max HP when its bite is critical", () => {
    const record = enemies.find((enemy) => enemy.id === "cao-guarda")!;
    const bite = toCombatAbility(record.abilities.find((ability) => ability.id === "mordida-defesa")!)!;
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "cao-guarda",
          spriteId: "cao-guarda",
          name: record.name,
          side: "b",
          maxHp: 800,
          hp: 400,
          attack: record.stats.attack,
          imagination: record.stats.imagination,
          defense: record.stats.defense,
          speed: record.stats.speed,
          abilities: [bite],
        },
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
      ],
    });
    const dog = state.combatants.find((combatant) => combatant.id === "cao-guarda")!;
    dog.pa = 10;
    dog.effects.push({
      id: "test-critical",
      kind: "stat",
      stat: "critRate",
      amount: 100,
      turnsLeft: 2,
    });
    state.activeId = dog.id;
    state.queue = [dog.id];

    applyAction(state, {
      combatantId: dog.id,
      kind: "ability",
      abilityId: bite.id,
      targetId: "hero",
    });

    expect(state.events).toContainEqual(expect.objectContaining({
      type: "damage",
      attackerId: dog.id,
      abilityId: bite.id,
      critical: true,
    }));
    expect(dog.hp).toBe(480);
  });

  it("allows bleeding but still blocks stun on the Patriarch at ascension 9", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "attacker",
          name: "Attacker",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 0,
          defense: 0,
          speed: 5,
          abilities: [{
            id: "status-hit",
            name: "Status Hit",
            target: "enemy",
            power: "physical",
            multiplier: 0.1,
            effects: [{ kind: "bleed", turns: 2 }, { kind: "stun", turns: 1 }],
          }],
        },
        {
          id: "patriarch",
          name: "Castor Patriarca",
          side: "b",
          maxHp: 1000,
          attack: 10,
          imagination: 0,
          defense: 0,
          speed: 1,
          passives: ["siege-stun-immunity"],
          abilities: [],
        },
      ],
    });
    state.combatants[0]!.pa = 10;
    state.queue = ["attacker"];
    state.activeId = "attacker";

    applyAction(state, { combatantId: "attacker", kind: "ability", abilityId: "status-hit", targetId: "patriarch" });

    expect(state.combatants[1]!.effects.some((effect) => effect.kind === "bleed")).toBe(true);
    expect(state.combatants[1]!.effects.some((effect) => effect.kind === "stun")).toBe(false);
  });
});
