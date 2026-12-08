import { describe, expect, it } from "vitest";
import { applyAction, createBattle, startRound } from "../packages/combat-engine/src/index.js";
import { battleEncounters, companions, enemies, pipVariations, weapons } from "../packages/game-data/src/index.js";
import { chooseEnemyAction } from "../apps/web/src/combatAI.js";
import { toCombatAbility, toEquipmentCombatAbility } from "../apps/web/src/combatAbilities.js";

describe("catalog combat ability mapping", () => {
  it("maps Corvus's three resource abilities", () => {
    const corvus = companions.find((character) => character.id === "corvus")!;

    expect(toCombatAbility(corvus.abilities.find((ability) => ability.id === "lanca-da-oferta")!)).toMatchObject({
      target: "enemy",
      power: "imaginary",
      multiplier: 1,
    });
    expect(toCombatAbility(corvus.abilities.find((ability) => ability.id === "braco-da-demanda")!))
      .toMatchObject({ target: "ally" });
    expect(toCombatAbility(corvus.abilities.find((ability) => ability.id === "contratacao")!))
      .toMatchObject({ target: "self", heal: { stat: "imagination", multiplier: 2 } });
  });

  it("maps Clare's area heal and its two-turn imagination cost", () => {
    const clare = companions.find((character) => character.id === "clare")!;
    const hymn = toCombatAbility(clare.abilities.find((ability) => ability.id === "hino-protecao")!);

    expect(hymn).toMatchObject({
      target: "allies",
      heal: { stat: "imagination", multiplier: 1 },
      selfEffects: [{ kind: "stat", stat: "imagination", amount: -15, turns: 2 }],
    });

    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "clare",
          name: clare.name,
          side: "a",
          maxHp: clare.stats.hp,
          attack: clare.stats.attack,
          imagination: clare.stats.imagination,
          defense: clare.stats.defense,
          speed: clare.stats.speed,
          abilities: hymn ? [hymn] : [],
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
    const clareState = state.combatants.find((combatant) => combatant.id === "clare")!;
    clareState.pa = 10;
    state.queue = [clareState.id];
    state.activeId = clareState.id;
    applyAction(state, { combatantId: clareState.id, kind: "ability", abilityId: "hino-protecao" });

    expect(state.combatants.find((combatant) => combatant.id === "ally")?.hp).toBe(100);
    expect(clareState.effects).toContainEqual(expect.objectContaining({
      kind: "stat",
      stat: "imagination",
      amount: -15,
      turnsLeft: 2,
    }));
  });

  it("makes Louise's dangerous strike hit three times and cost five percent of max HP per hit", () => {
    const louise = companions.find((character) => character.id === "louise")!;
    const dangerousStrike = toCombatAbility(louise.abilities.find((ability) =>
      ability.id === "golpe-perigoso",
    )!)!;

    expect(dangerousStrike).toMatchObject({
      multiplier: 1,
      hits: 3,
      selfDamagePerHitFraction: 0.05,
    });

    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "louise",
          name: louise.name,
          side: "a",
          maxHp: louise.stats.hp,
          attack: louise.stats.attack,
          imagination: louise.stats.imagination,
          defense: louise.stats.defense,
          speed: louise.stats.speed,
          precision: 100,
          critRate: 0,
          abilities: [dangerousStrike],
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
    const louiseState = state.combatants.find((combatant) => combatant.id === "louise")!;
    const enemy = state.combatants.find((combatant) => combatant.id === "enemy")!;
    louiseState.pa = 10;
    state.queue = [louiseState.id];
    state.activeId = louiseState.id;
    applyAction(state, {
      combatantId: louiseState.id,
      kind: "ability",
      abilityId: dangerousStrike.id,
      targetId: enemy.id,
    });

    const attackDamage = state.events.filter((event) =>
      event.type === "damage" && event.attackerId === louiseState.id && event.targetId === enemy.id,
    );
    const selfDamage = state.events.filter((event) =>
      event.type === "damage" && event.attackerId === louiseState.id && event.targetId === louiseState.id,
    );
    expect(attackDamage).toHaveLength(3);
    expect(attackDamage.map((event) => event.amount)).toEqual([
      louise.stats.attack,
      louise.stats.attack,
      louise.stats.attack,
    ]);
    expect(selfDamage.map((event) => event.amount)).toEqual([louise.stats.hp * 0.05, louise.stats.hp * 0.05, louise.stats.hp * 0.05]);
    expect(enemy.hp).toBe(1000 - louise.stats.attack * 3);
    expect(louiseState.hp).toBe(louise.stats.hp * 0.85);
  });

  it("redirects a marked opponent's next single-target attack with a fifty-percent chance", () => {
    const pip = pipVariations.find((character) => character.id === "pip-fool")!;
    const sceneSwap = toCombatAbility(pip.abilities.find((ability) =>
      ability.id === "troca-de-cena",
    )!)!;
    const enemyStrike = {
      id: "single-target-strike",
      name: "Single-target strike",
      target: "enemy" as const,
      power: "physical" as const,
      multiplier: 1,
    };

    expect(sceneSwap).toMatchObject({
      target: "any",
      effects: [{ kind: "scene-swap-tragedy" }],
    });

    const runMarkedAttack = (seed: number) => {
      const state = createBattle({
        seed,
        combatants: [
          {
            id: "pip",
            name: "Pip",
            side: "a",
            maxHp: 1000,
            attack: 10,
            imagination: 10,
            defense: 0,
            speed: 5,
            precision: 100,
            critRate: 0,
            abilities: [sceneSwap],
          },
          {
            id: "ally",
            name: "Pip's ally",
            side: "a",
            maxHp: 1000,
            attack: 10,
            imagination: 10,
            defense: 0,
            speed: 1,
          },
          {
            id: "marked-opponent",
            name: "Marked opponent",
            side: "b",
            maxHp: 1000,
            attack: 40,
            imagination: 10,
            defense: 0,
            speed: 5,
            precision: 100,
            critRate: 0,
            abilities: [enemyStrike],
          },
          {
            id: "opponent-ally",
            name: "Opponent's ally",
            side: "b",
            maxHp: 1000,
            attack: 10,
            imagination: 10,
            defense: 0,
            speed: 1,
          },
        ],
      });
      const pipState = state.combatants.find((combatant) => combatant.id === "pip")!;
      const markedOpponent = state.combatants.find((combatant) => combatant.id === "marked-opponent")!;
      const opponentAlly = state.combatants.find((combatant) => combatant.id === "opponent-ally")!;
      pipState.pa = 10;
      state.queue = [pipState.id];
      state.activeId = pipState.id;
      applyAction(state, {
        combatantId: pipState.id,
        kind: "ability",
        abilityId: sceneSwap.id,
        targetId: markedOpponent.id,
      });

      markedOpponent.pa = 10;
      state.queue = [markedOpponent.id];
      state.queueIndex = 0;
      state.activeId = markedOpponent.id;
      applyAction(state, {
        combatantId: markedOpponent.id,
        kind: "ability",
        abilityId: enemyStrike.id,
        targetId: pipState.id,
      });

      const damage = state.events.find((event) =>
        event.type === "damage"
        && event.attackerId === markedOpponent.id
        && event.abilityId === enemyStrike.id,
      )!;
      return { damage, markedOpponent, opponentAlly, pipState };
    };

    let redirected: ReturnType<typeof runMarkedAttack> | undefined;
    let notRedirected: ReturnType<typeof runMarkedAttack> | undefined;
    for (let seed = 1; seed <= 40 && (!redirected || !notRedirected); seed += 1) {
      const result = runMarkedAttack(seed);
      if (result.damage.targetId === result.opponentAlly.id) redirected = result;
      else if (result.damage.targetId === result.pipState.id) notRedirected = result;
    }

    expect(redirected?.damage.amount).toBe(20);
    expect(redirected?.markedOpponent.effects.some((effect) => effect.kind === "scene-swap-tragedy")).toBe(false);
    expect(notRedirected?.damage.amount).toBe(40);
    expect(notRedirected?.markedOpponent.effects.some((effect) => effect.kind === "scene-swap-tragedy")).toBe(true);
  });

  it("applies Comedy to an ally and redirects an incoming attack at full damage", () => {
    const pip = pipVariations.find((character) => character.id === "pip-fool")!;
    const sceneSwap = toCombatAbility(pip.abilities.find((ability) =>
      ability.id === "troca-de-cena",
    )!)!;
    const enemyStrike = {
      id: "single-target-strike",
      name: "Single-target strike",
      target: "enemy" as const,
      power: "physical" as const,
      multiplier: 1,
    };

    const runMarkedAttack = (seed: number) => {
      const state = createBattle({
        seed,
        combatants: [
          {
            id: "pip",
            name: "Pip",
            side: "a",
            maxHp: 1000,
            attack: 10,
            imagination: 10,
            defense: 0,
            speed: 5,
            precision: 100,
            critRate: 0,
            abilities: [sceneSwap],
          },
          {
            id: "protected-ally",
            name: "Protected ally",
            side: "a",
            maxHp: 1000,
            attack: 10,
            imagination: 10,
            defense: 0,
            speed: 1,
          },
          {
            id: "attacker",
            name: "Attacker",
            side: "b",
            maxHp: 1000,
            attack: 40,
            imagination: 10,
            defense: 0,
            speed: 5,
            precision: 100,
            critRate: 0,
            abilities: [enemyStrike],
          },
          {
            id: "attacker-ally",
            name: "Attacker's ally",
            side: "b",
            maxHp: 1000,
            attack: 10,
            imagination: 10,
            defense: 0,
            speed: 1,
          },
        ],
      });
      const pipState = state.combatants.find((combatant) => combatant.id === "pip")!;
      const protectedAlly = state.combatants.find((combatant) => combatant.id === "protected-ally")!;
      const attacker = state.combatants.find((combatant) => combatant.id === "attacker")!;
      const attackerAlly = state.combatants.find((combatant) => combatant.id === "attacker-ally")!;
      pipState.pa = 10;
      state.queue = [pipState.id];
      state.activeId = pipState.id;
      applyAction(state, {
        combatantId: pipState.id,
        kind: "ability",
        abilityId: sceneSwap.id,
        targetId: protectedAlly.id,
      });

      attacker.pa = 10;
      state.queue = [attacker.id];
      state.queueIndex = 0;
      state.activeId = attacker.id;
      applyAction(state, {
        combatantId: attacker.id,
        kind: "ability",
        abilityId: enemyStrike.id,
        targetId: protectedAlly.id,
      });

      const damage = state.events.find((event) =>
        event.type === "damage" && event.attackerId === attacker.id && event.abilityId === enemyStrike.id,
      )!;
      return { damage, protectedAlly, attackerAlly };
    };

    let redirected: ReturnType<typeof runMarkedAttack> | undefined;
    let notRedirected: ReturnType<typeof runMarkedAttack> | undefined;
    for (let seed = 1; seed <= 40 && (!redirected || !notRedirected); seed += 1) {
      const result = runMarkedAttack(seed);
      if (result.damage.targetId === result.attackerAlly.id) redirected = result;
      else if (result.damage.targetId === result.protectedAlly.id) notRedirected = result;
    }

    expect(redirected?.damage.amount).toBe(40);
    expect(redirected?.protectedAlly.effects.some((effect) => effect.kind === "scene-swap-comedy")).toBe(false);
    expect(notRedirected?.damage.amount).toBe(40);
    expect(notRedirected?.protectedAlly.effects.some((effect) => effect.kind === "scene-swap-comedy")).toBe(true);
  });

  it("makes Hazard's claws bleed or stun, never both", () => {
    const hazard = companions.find((character) => character.id === "hazard")!;
    const claws = toCombatAbility(hazard.abilities.find((ability) =>
      ability.id === "garras-rapidas",
    )!)!;
    expect(claws).toMatchObject({
      multiplier: 1,
      effects: [{
        kind: "bleed",
        chance: 0.5,
        turns: 2,
        fallbackOnFailure: { kind: "stun", turns: 1 },
      }],
    });

    const runClaws = (seed: number) => {
      const state = createBattle({
        seed,
        combatants: [
          {
            id: "hazard",
            name: hazard.name,
            side: "a",
            maxHp: 600,
            attack: 40,
            imagination: 20,
            defense: 0,
            speed: 4,
            precision: 100,
            critRate: 0,
            abilities: [claws],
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
      const hazardState = state.combatants.find((combatant) => combatant.id === "hazard")!;
      const target = state.combatants.find((combatant) => combatant.id === "target")!;
      hazardState.pa = 10;
      state.queue = [hazardState.id];
      state.activeId = hazardState.id;
      applyAction(state, {
        combatantId: hazardState.id,
        kind: "ability",
        abilityId: claws.id,
        targetId: target.id,
      });
      return target.effects.filter((effect) => effect.kind === "bleed" || effect.kind === "stun");
    };

    let bleedingEffects: ReturnType<typeof runClaws> | undefined;
    let stunningEffects: ReturnType<typeof runClaws> | undefined;
    for (let seed = 1; seed <= 40 && (!bleedingEffects || !stunningEffects); seed += 1) {
      const effects = runClaws(seed);
      if (effects[0]?.kind === "bleed") bleedingEffects = effects;
      if (effects[0]?.kind === "stun") stunningEffects = effects;
    }

    expect(bleedingEffects).toHaveLength(1);
    expect(bleedingEffects?.[0]).toMatchObject({ kind: "bleed", turnsLeft: 2 });
    expect(stunningEffects).toHaveLength(1);
    expect(stunningEffects?.[0]).toMatchObject({ kind: "stun", turnsLeft: 1 });
  });

  it("maps Bartholomew and Justiceiro abilities without making the transformation selectable", () => {
    const barth = companions.find((character) => character.id === "bartholomew")!;

    expect(barth.transformation).toMatchObject({
      name: "Justiceiro da Noite",
      class: "Ladino",
      spriteId: "justiceiro",
      stats: { hp: 500, defense: 30, speed: 5 },
    });
    expect(barth.abilities.some((ability) => ability.id === "o-medo-que-impoe")).toBe(false);
    expect(toCombatAbility(barth.transformation!.abilities.find((ability) =>
      ability.id === "golpe-final",
    )!)).toMatchObject({
      power: "physical",
      powerStat: "speed",
      multiplier: 1,
      conditionalHit: { targetEffect: "witness", multiplier: 14 },
    });
    expect(toCombatAbility(barth.abilities.find((ability) =>
      ability.id === "cancao-sobre-justica",
    )!)).toMatchObject({
      power: "imaginary",
      effects: [{ kind: "witness" }],
    });
    expect(toCombatAbility(barth.transformation!.abilities.find((ability) =>
      ability.id === "investida-da-noite",
    )!)).toMatchObject({
      onHiddenSelfEffects: [{ kind: "stat", stat: "speed", amount: 1, turns: 1 }],
    });
  });

  it("preserves descriptions on Justiceiro's transformed attacks", () => {
    const barth = companions.find((character) => character.id === "bartholomew")!;
    const finalBlow = barth.transformation!.abilities.find((ability) => ability.id === "golpe-final")!;

    expect(toCombatAbility(finalBlow)).toHaveProperty("description", finalBlow.description);
  });

  it("maps Justiceiro's final blow PA refund", () => {
    const barth = companions.find((character) => character.id === "bartholomew")!;
    const finalBlow = barth.transformation!.abilities.find((ability) => ability.id === "golpe-final")!;

    expect(toCombatAbility(finalBlow)).toMatchObject({
      consumeTargetEffect: "witness",
      consumeTargetEffectGainPA: 10,
    });
  });

  it("maps Investida da Noite's 14x multiplier only when Justiceiro is Hidden", () => {
    const barth = companions.find((character) => character.id === "bartholomew")!;
    const charge = barth.transformation!.abilities.find((ability) => ability.id === "investida-da-noite")!;

    expect(charge.description).toContain("5x");
    expect(charge.description).toContain("14x");
    expect(toCombatAbility(charge)).toMatchObject({
      multiplier: 5,
      conditionalMultiplier: { actorEffect: "hidden", amount: 9 },
      onHiddenSelfEffects: [{ kind: "stat", stat: "speed", amount: 1, turns: 1 }],
    });
  });

  it("applies Testemunha from Canção Sobre Justiça and lets any critical hit trigger the passive", () => {
    const barth = companions.find((character) => character.id === "bartholomew")!;
    const song = toCombatAbility(barth.abilities.find((ability) =>
      ability.id === "cancao-sobre-justica",
    )!)!;
    const transformation = barth.transformation!;
    const crossStrike = toCombatAbility(transformation.abilities.find((ability) =>
      ability.id === "golpe-cruzado",
    )!)!;
    const justiceiroPassives = transformation.abilities
      .filter((ability) => ability.kind === "passive")
      .map((ability) => ability.id);

    const songBattle = createBattle({
      seed: 1,
      combatants: [
        {
          id: "barth",
          name: barth.name,
          side: "a",
          combatClass: barth.class,
          maxHp: 1000,
          attack: 30,
          imagination: 30,
          defense: 5,
          speed: 4,
          precision: 100,
          critRate: 0,
          abilities: [song],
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
    startRound(songBattle);
    songBattle.queue = ["barth"];
    songBattle.activeId = "barth";
    songBattle.combatants[0]!.pa = 10;
    applyAction(songBattle, {
      combatantId: "barth",
      kind: "ability",
      abilityId: song.id,
      targetId: "target",
    });
    expect(songBattle.combatants[1]!.effects).toContainEqual(
      expect.objectContaining({ kind: "witness" }),
    );

    const justiceiroBattle = createBattle({
      seed: 1,
      combatants: [
        {
          id: "justiceiro",
          name: transformation.name,
          side: "a",
          combatClass: transformation.class,
          maxHp: transformation.stats.hp,
          attack: transformation.stats.attack,
          imagination: transformation.stats.imagination,
          defense: transformation.stats.defense,
          speed: transformation.stats.speed,
          precision: 100,
          critRate: 70,
          passives: justiceiroPassives,
          abilities: [crossStrike],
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
    startRound(justiceiroBattle);
    justiceiroBattle.queue = ["justiceiro"];
    justiceiroBattle.activeId = "justiceiro";
    justiceiroBattle.combatants[0]!.pa = 10;
    applyAction(justiceiroBattle, {
      combatantId: "justiceiro",
      kind: "ability",
      abilityId: crossStrike.id,
      targetId: "target",
    });
    expect(justiceiroBattle.events.some((event) =>
      event.type === "damage" && event.critical === true,
    )).toBe(true);
    expect(justiceiroBattle.combatants[0]!.effects).toContainEqual(
      expect.objectContaining({ kind: "hidden" }),
    );

    const unmarkedBattle = createBattle({
      seed: 1,
      combatants: [
        {
          id: "justiceiro",
          name: transformation.name,
          side: "a",
          combatClass: transformation.class,
          maxHp: transformation.stats.hp,
          attack: transformation.stats.attack,
          imagination: transformation.stats.imagination,
          defense: transformation.stats.defense,
          speed: transformation.stats.speed,
          precision: 100,
          critRate: 100,
          passives: justiceiroPassives,
          abilities: [crossStrike],
        },
        {
          id: "target",
          name: "Unmarked",
          side: "b",
          maxHp: 1000,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
      ],
    });
    startRound(unmarkedBattle);
    unmarkedBattle.queue = ["justiceiro"];
    unmarkedBattle.activeId = "justiceiro";
    unmarkedBattle.combatants[0]!.pa = 10;
    applyAction(unmarkedBattle, {
      combatantId: "justiceiro",
      kind: "ability",
      abilityId: crossStrike.id,
      targetId: "target",
    });
    expect(unmarkedBattle.events.some((event) =>
      event.type === "damage" && event.critical === true,
    )).toBe(true);
    expect(unmarkedBattle.combatants[0]!.effects).toContainEqual(
      expect.objectContaining({ kind: "hidden" }),
    );
  });

  it("resolves Pip (Trash Knight)'s multi-hit attacks and one-turn stat effects", () => {
    const pipRecord = pipVariations.find((character) => character.id === "pip-trash-knight")!;
    const cases = [
      {
        abilityId: "sequencia-golpes",
        hits: 5,
        damagePerHit: 20,
        effect: { stat: "attack", amount: -10 },
      },
      {
        abilityId: "golpe-vento",
        hits: 3,
        damagePerHit: 12,
        effect: { stat: "imagination", amount: 20 },
      },
    ];

    for (const testCase of cases) {
      const source = pipRecord.abilities.find((ability) => ability.id === testCase.abilityId)!;
      const ability = toCombatAbility(source)!;
      const state = createBattle({
        seed: 1,
        combatants: [
          {
            id: "pip",
            name: pipRecord.name,
            side: "a",
            maxHp: pipRecord.stats.hp,
            attack: pipRecord.stats.attack,
            imagination: pipRecord.stats.imagination,
            defense: pipRecord.stats.defense,
            speed: pipRecord.stats.speed,
            precision: 100,
            critRate: 0,
            abilities: [ability],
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
      state.queue = ["pip"];
      state.queueIndex = 0;
      state.activeId = "pip";
      state.combatants[0]!.pa = 10;

      applyAction(state, {
        combatantId: "pip",
        kind: "ability",
        abilityId: testCase.abilityId,
        targetId: "target",
      });

      const damage = state.events.filter((event) =>
        event.type === "damage" && event.abilityId === testCase.abilityId,
      );
      expect(damage).toHaveLength(testCase.hits);
      expect(damage.map((event) => event.amount)).toEqual(
        Array.from({ length: testCase.hits }, () => testCase.damagePerHit),
      );
      expect(state.combatants[0]!.effects).toContainEqual(
        expect.objectContaining({ kind: "stat", ...testCase.effect, turnsLeft: 1 }),
      );
    }
  });

  it("makes the Beaver Engineer's branch trap hit an opponent, not itself", () => {
    const engineerRecord = enemies.find((character) => character.id === "castor-engenheiro")!;
    const trap = toCombatAbility(engineerRecord.abilities.find((ability) => ability.id === "armadilha-galho")!)!;
    expect(trap).toMatchObject({ target: "enemy", power: "physical", multiplier: 0.5 });

    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "hero",
          name: "Hero",
          side: "a",
          maxHp: 500,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
          precision: 100,
        },
        {
          id: "engineer",
          name: engineerRecord.name,
          side: "b",
          maxHp: engineerRecord.stats.hp,
          attack: engineerRecord.stats.attack,
          imagination: engineerRecord.stats.imagination,
          defense: engineerRecord.stats.defense,
          speed: engineerRecord.stats.speed,
          precision: 100,
          abilities: [trap],
        },
      ],
    });
    startRound(state);
    const engineer = state.combatants.find((combatant) => combatant.id === "engineer")!;
    engineer.pa = 10;
    state.activeId = engineer.id;

    const action = chooseEnemyAction(state, engineer);
    expect(action).toMatchObject({ abilityId: "armadilha-galho", targetId: "hero" });
    applyAction(state, action);

    expect(state.combatants.find((combatant) => combatant.id === "hero")!.hp).toBeLessThan(500);
    expect(engineer.hp).toBe(engineer.maxHp);
  });

  it("maps Harold's critical-only Thunder damage and reduced PA cost", () => {
    const harold = companions.find((character) => character.id === "harold")!;
    const thunder = harold.abilities.find((ability) => ability.id === "trovao")!;

    expect(thunder.paCost).toBe(10);
    expect(toCombatAbility(thunder)).toMatchObject({
      target: "enemy",
      power: "imaginary",
      multiplier: 1,
      criticalMultiplier: 3,
      cost: 10,
    });
  });

  it("selects threatened combatants for direct enemy attacks", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "threatened",
          name: "Threatened",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
          startingEffects: [{ kind: "threat" }],
        },
        {
          id: "other",
          name: "Other",
          side: "a",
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
    const enemy = state.combatants.find((combatant) => combatant.id === "enemy")!;

    expect(chooseEnemyAction(state, enemy)).toMatchObject({
      combatantId: "enemy",
      kind: "ability",
      targetId: "threatened",
    });
  });

  it("maps the Patriarch's giant axe to an enemy and keeps its self-debuff", () => {
    const patriarch = enemies.find((enemy) => enemy.id === "castor-patriarca")!;
    const axe = patriarch.abilities.find((ability) => ability.id === "machado-gigante")!;
    const mappedAxe = toCombatAbility(axe)!;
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
          name: patriarch.name,
          side: "b",
          maxHp: patriarch.stats.hp,
          attack: patriarch.stats.attack,
          imagination: patriarch.stats.imagination,
          defense: patriarch.stats.defense,
          speed: patriarch.stats.speed,
          abilities: mappedAxe ? [mappedAxe] : [],
        },
      ],
    });
    const boss = state.combatants.find((combatant) => combatant.id === "patriarch")!;

    expect(mappedAxe).toMatchObject({
      target: "enemy",
      power: "physical",
      multiplier: 1.5,
      selfEffects: [{ kind: "stat", stat: "defense", amount: -10 }],
    });
    expect(chooseEnemyAction(state, boss)).toMatchObject({
      combatantId: boss.id,
      kind: "ability",
      abilityId: "machado-gigante",
      targetId: "hero",
    });
  });

  it("provides an executable mapping for every playable active ability", () => {
    const unmapped = [...pipVariations, ...companions].flatMap((character) =>
      character.abilities
        .filter((ability) => ability.kind === "active" && toCombatAbility(ability) === null)
        .map((ability) => `${character.name}: ${ability.name} (${ability.id})`),
    );

    expect(unmapped).toEqual([]);
  });

  it("maps every active weapon description to a combat action", () => {
    const activeWeapons = weapons.filter((weapon) => weapon.passiveOrActive.startsWith("Ativa"));
    const abilities = activeWeapons.map((weapon) =>
      toEquipmentCombatAbility(weapon.id, weapon.passiveOrActive),
    );

    expect(activeWeapons).toHaveLength(5);
    expect(abilities).not.toContain(null);
    expect(abilities).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "equip-espelho-mao", transferDebuff: true, cooldownRounds: 2 }),
      expect.objectContaining({ id: "equip-corrente-cadeado", cost: 5 }),
      expect.objectContaining({ id: "equip-megafone", target: "allies" }),
    ]));
  });

  it("provides executable active abilities for the default team and four test enemies", () => {
    const defaultRoster = [
      pipVariations.find((character) => character.id === "pip-adventure"),
      companions.find((character) => character.id === "chirp"),
      companions.find((character) => character.id === "louise"),
      companions.find((character) => character.id === "skunk"),
      ...enemies.slice(0, 4),
    ];

    for (const character of defaultRoster) {
      expect(character).toBeDefined();
      expect(character?.abilities.filter((ability) => ability.kind === "active").map(toCombatAbility))
        .not.toContain(null);
    }
  });

  it("maps every active ability used by the available encounter NPCs", () => {
    const unmapped = [...new Set(battleEncounters.flatMap((encounter) => encounter.opponentIds))]
      .flatMap((enemyId) => {
        const character = [...pipVariations, ...companions, ...enemies]
          .find((entry) => entry.id === enemyId);
        return character?.abilities
          .filter((ability) => ability.kind === "active" && toCombatAbility(ability) === null)
          .map((ability) => `${character.name}: ${ability.name} (${ability.id})`) ?? [`Missing enemy: ${enemyId}`];
      });

    expect(unmapped).toEqual([]);
  });

  it("provides executable active abilities for every catalog enemy", () => {
    const unmapped = enemies.flatMap((enemy) =>
      enemy.abilities
        .filter((ability) => ability.kind === "active" && toCombatAbility(ability) === null)
        .map((ability) => `${enemy.name}: ${ability.name} (${ability.id})`),
    );

    expect(unmapped).toEqual([]);
  });

  it("maps the new enemies' healing, PA-drain, and resource-gain actions", () => {
    const ability = (enemyId: string, abilityId: string) => {
      const enemy = enemies.find((entry) => entry.id === enemyId)!;
      return toCombatAbility(enemy.abilities.find((entry) => entry.id === abilityId)!);
    };

    expect(ability("passaro-tempestade", "refugio-altura")).toMatchObject({
      target: "self",
      healFractionOfMaxHp: 0.1,
      selfEffects: [{ kind: "hidden", turns: 1 }],
    });
    expect(ability("rato-batedor", "mao-leve")).toMatchObject({ paDrain: 5 });
    expect(ability("coelho-marcado", "estocada-marcada")).toMatchObject({ gainPA: 6 });
    expect(ability("esquilo-voador", "planar")).toMatchObject({
      selfEffects: [{ kind: "evasion", amount: 30, turns: 1 }],
    });
    expect(ability("ourico-espinhoso", "enrolar")).toMatchObject({
      target: "self",
      selfEffects: expect.arrayContaining([
        { kind: "stat", stat: "defense", amount: 15, turns: 2 },
        { kind: "physical-reflection", amount: 10, turns: 2 },
      ]),
    });
    expect(ability("hazard-chefe", "sombra-hazard-chefe")).toMatchObject({
      prepareNextAttackMultiplier: 2,
      selfEffects: [{ kind: "hidden", turns: 1 }],
    });
    expect(ability("hazard-chefe", "garras-hazard-chefe")).toMatchObject({
      effects: [{
        kind: "bleed",
        chance: 0.5,
        turns: 3,
        fallbackOnFailure: { kind: "stun", turns: 1 },
      }],
    });
    expect(ability("rei-rato-chefe", "dormir-rei-chefe")).toMatchObject({
      target: "self",
      selfEffects: [{ kind: "stun", turns: 2 }],
      stunnedTurnHealingFractions: [0, 0.3],
    });
    expect(ability("cao-guarda", "latido-intimidador")).toMatchObject({
      target: "self",
      selfEffects: [{ kind: "threat", turns: 2 }],
    });
    expect(ability("cao-guarda", "mordida-defesa")).toMatchObject({
      conditionalMultiplier: { actorEffect: "threat", amount: 0.3 },
    });
  });

  it("maps the Serpent's three documented active abilities", () => {
    const serpent = companions.find((character) => character.id === "serpente")!;
    const abilities = serpent.abilities.filter((ability) => ability.kind === "active").map(toCombatAbility);

    expect(abilities).not.toContain(null);
    expect(abilities).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "fruto-tentacao", target: "any" }),
      expect.objectContaining({
        id: "beijo-judas",
        target: "any",
        targetMustHaveEffect: "serpent-mark",
        allyTargetEffect: expect.objectContaining({ damageMultiplier: 0.5, actorGainPA: 10 }),
      }),
      expect.objectContaining({ id: "condenacao", condemnation: true }),
    ]));
  });

  it("maps the Serpent boss abilities and follows the Fruit-to-Kiss sequence", () => {
    const serpent = enemies.find((character) => character.id === "serpente-chefe")!;
    const abilities = serpent.abilities
      .filter((ability) => ability.kind === "active")
      .flatMap((ability) => {
        const mapped = toCombatAbility(ability);
        return mapped ? [mapped] : [];
      });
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
          defense: 0,
          speed: 5,
        },
        {
          id: "serpente",
          name: serpent.name,
          side: "b",
          maxHp: serpent.stats.hp,
          attack: serpent.stats.attack,
          imagination: serpent.stats.imagination,
          defense: serpent.stats.defense,
          speed: serpent.stats.speed,
          abilities,
        },
        {
          id: "ally",
          name: "Serpent Ally",
          side: "b",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 3,
        },
      ],
    });
    const hero = state.combatants[0];
    const boss = state.combatants[1];
    const ally = state.combatants[2];
    hero.effects.push({ id: "hero-buff", kind: "stat", stat: "attack", amount: 10 });

    expect(chooseEnemyAction(state, boss)).toMatchObject({
      abilityId: "fruto-chefe",
      targetId: "hero",
    });

    ally.effects.push({ id: "ally-mark", kind: "serpent-mark", turnsLeft: 4 });
    boss.effects.push({ id: "boss-mark-before-steal", kind: "serpent-mark", turnsLeft: 4 });
    expect(chooseEnemyAction(state, boss)).toMatchObject({
      abilityId: "fruto-chefe",
      targetId: "hero",
    });

    boss.effects = boss.effects.filter((effect) => effect.kind !== "serpent-mark");
    hero.effects.push({ id: "hero-mark", kind: "serpent-mark", turnsLeft: 4 });
    const kissAction = chooseEnemyAction(state, boss);
    expect(kissAction).toMatchObject({
      abilityId: "beijo-chefe",
      targetId: "ally",
    });
    const allyHp = ally.hp;
    boss.pa = 10;
    state.queue = [boss.id];
    state.queueIndex = 0;
    state.activeId = boss.id;
    applyAction(state, kissAction);
    expect(ally.hp).toBeLessThan(allyHp);
    expect(boss.pa).toBe(10);

    ally.effects.push({ id: "ally-mark-again", kind: "serpent-mark", turnsLeft: 4 });
    hero.effects = hero.effects.filter((effect) => effect.kind !== "serpent-mark");
    expect(chooseEnemyAction(state, boss)).toMatchObject({
      abilityId: "fruto-chefe",
      targetId: "hero",
    });

    hero.effects.push({ id: "hero-mark-again", kind: "serpent-mark", turnsLeft: 4 });
    boss.effects.push({ id: "boss-mark", kind: "serpent-mark", turnsLeft: 4 });
    expect(chooseEnemyAction(state, boss)).toMatchObject({
      abilityId: "beijo-chefe",
      targetId: "hero",
    });
  });

  it("keeps explicit attack multipliers, targets, costs, and conditional effects", () => {
    const unstableExplosion = toCombatAbility(
      pipVariations.find((character) => character.id === "pip-old-sage")!.abilities
        .find((ability) => ability.id === "explosao-instavel")!,
    );
    const ratBite = toCombatAbility(
      enemies.find((character) => character.id === "rato-madeira")!.abilities
        .find((ability) => ability.id === "roida")!,
    );

    expect(unstableExplosion).toMatchObject({
      power: "imaginary",
      multiplier: 1.5,
      critBonus: 40,
      onCriticalSelfEffects: [{ kind: "stat", stat: "imagination", amount: 30, turns: 2 }],
      onNonCriticalSelfEffects: [{ kind: "stun", turns: 1 }],
    });

    expect(ratBite).toMatchObject({
      power: "physical",
      multiplier: 0.5,
      effects: [{ kind: "bleed", chance: 0.2 }],
    });
  });

  it("maps the reported fixes to their documented targets, durations, and costs", () => {
    const mapped = (characterId: string, abilityId: string) => {
      const character = [...pipVariations, ...companions].find((entry) => entry.id === characterId)!;
      return toCombatAbility(character.abilities.find((ability) => ability.id === abilityId)!);
    };

    expect(mapped("skunk", "catalisador-instavel")).toMatchObject({
      target: "enemy",
      effects: [{ kind: "instability", turns: 3 }],
    });
    expect(mapped("skunk", "reacao-explosiva")).toMatchObject({
      power: "imaginary",
      multiplier: 1,
      instabilityReaction: {
        initialMultiplier: 0.5,
        chainMultiplier: 0.2,
        defenseReduction: 2,
        maxDefenseReduction: 40,
      },
    });
    expect(mapped("harold", "meditacao-harold")).toMatchObject({
      target: "self",
      selfEffects: [{ kind: "stat", stat: "critRate", amount: 50, turns: 1 }],
    });
    expect(mapped("leonard", "estocada")).toMatchObject({
      power: "physical",
      selfEffects: [{ kind: "stat", stat: "attack", amount: 10 }],
    });
    expect(mapped("hazard", "sombra-hazard")).toMatchObject({
      target: "enemy",
      prepareNextAttackMultiplier: 3,
      selfEffects: [{ kind: "hidden", turns: 1 }],
    });
    expect(mapped("oliver", "casco")).toMatchObject({
      target: "self",
      healFractionOfMaxHp: 0.35,
      selfEffects: [{ kind: "hidden", turns: 1 }],
    });
    expect(mapped("oliver", "ir-com-tudo")).toMatchObject({
      target: "enemy",
      selfEffects: [{ kind: "stun", turns: 1 }],
    });
    expect(mapped("sophie", "dormir-sophie")).toMatchObject({
      target: "self",
      selfEffects: [{ kind: "stun", turns: 2 }],
      stunnedTurnHealingFractions: [0, 0.25],
    });
    expect(mapped("rei-rato", "dormir-rei-rato")).toMatchObject({
      target: "self",
      selfEffects: [{ kind: "stun", turns: 2 }],
      stunnedTurnHealingFractions: [0, 0.3],
    });
    expect(mapped("bass", "bomba-fumaca")).toMatchObject({
      target: "ally",
      targetMustHaveClass: "Ladino",
      effects: [{ kind: "hidden", turns: 1 }],
    });
    expect(mapped("bass", "fuga-tatica")).toMatchObject({
      target: "self",
      passTurn: true,
      selfEffects: [{ kind: "stat", stat: "critRate", amount: 100, turns: 1 }],
    });
  });

  it("maps the rebalanced Old Sage, Henrietta, and Sophie attacks", () => {
    const mapped = (characterId: string, abilityId: string) => {
      const character = [...pipVariations, ...companions].find((entry) => entry.id === characterId)!;
      return toCombatAbility(character.abilities.find((ability) => ability.id === abilityId)!);
    };

    expect(mapped("pip-old-sage", "explosao-instavel")).toMatchObject({
      power: "imaginary",
      multiplier: 1.5,
    });
    expect(mapped("sophie", "explosao-espinhos")).toMatchObject({
      cost: 15,
      target: "enemies",
      power: "physical",
      multiplier: 1,
      effects: [{ kind: "bleed", chance: 0.4, turns: 3 }],
    });
    expect(mapped("henrietta", "estilhacos-casca")).toMatchObject({
      target: "enemies",
      power: "physical",
      multiplier: 1,
      effects: [{ kind: "bleed", chance: 0.3, turns: 2 }],
    });
    expect(mapped("henrietta", "ovo-explosivo")).toMatchObject({
      target: "enemy",
      power: "physical",
      multiplier: 2,
    });
    expect(mapped("henrietta", "ovo-explosivo")?.precisionDelta).toBeUndefined();
  });

  it("has Oswaldo curse first and use his barrier when needed", () => {
    const oswaldo = companions.find((character) => character.id === "oswaldo")!;
    const abilities = oswaldo.abilities.flatMap((ability) => {
      const mapped = toCombatAbility(ability);
      return mapped ? [mapped] : [];
    });
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "player",
          name: "Player",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
        {
          id: "oswaldo",
          name: oswaldo.name,
          side: "b",
          maxHp: oswaldo.stats.hp,
          attack: oswaldo.stats.attack,
          imagination: oswaldo.stats.imagination,
          defense: oswaldo.stats.defense,
          speed: oswaldo.stats.speed,
          abilities,
        },
        {
          id: "oswaldo-ally",
          name: "Oswaldo Ally",
          side: "b",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
      ],
    });
    const player = state.combatants[0]!;
    const enemy = state.combatants[1]!;
    enemy.pa = 10;

    const curse = chooseEnemyAction(state, enemy);
    expect(curse).toMatchObject({ abilityId: "maldicao", targetId: player.id });
    state.queue = [enemy.id];
    state.activeId = enemy.id;
    applyAction(state, curse);
    expect(player.effects.some((effect) =>
      effect.kind === "healing-reduction" && effect.amount === 20,
    )).toBe(true);

    enemy.pa = 10;
    state.queue = [enemy.id];
    state.activeId = enemy.id;
    const barrier = chooseEnemyAction(state, enemy);
    expect(barrier).toMatchObject({ abilityId: "barreira-magica" });
    applyAction(state, barrier);
    expect(enemy.effects.some((effect) => effect.kind === "imaginary-barrier")).toBe(true);
    expect(state.combatants[2]!.effects.some((effect) => effect.kind === "imaginary-barrier")).toBe(true);
  });

  it("chooses a documented heal when the enemy is below its health threshold", () => {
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
          defense: 0,
          speed: 5,
        },
        {
          id: "esquilo-coletor",
          name: "Esquilo Coletor",
          side: "b",
          maxHp: 80,
          hp: 35,
          attack: 12,
          imagination: 5,
          defense: 5,
          speed: 4,
          abilities: [
            { id: "casca", name: "Casca", target: "enemy", power: "physical", multiplier: 0.8 },
            {
              id: "fruta-curadora",
              name: "Fruta Curadora",
              target: "self",
              heal: { flat: 30 },
              useBelowHealthFraction: 0.5,
            },
          ],
        },
      ],
    });

    expect(chooseEnemyAction(state, state.combatants[1])).toMatchObject({
      combatantId: "esquilo-coletor",
      kind: "ability",
      abilityId: "fruta-curadora",
      targetId: "esquilo-coletor",
    });
  });

  it("uses a defensive buff instead of repeating it when already active", () => {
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
          defense: 0,
          speed: 5,
        },
        {
          id: "ladybug",
          name: "Joaninha Encouraçada",
          side: "b",
          maxHp: 100,
          attack: 5,
          imagination: 20,
          defense: 25,
          speed: 2,
          abilities: [
            { id: "bola-brilhante", name: "Bola Brilhante", target: "enemy", power: "imaginary", multiplier: 1 },
            {
              id: "encolher",
              name: "Encolher",
              target: "self",
              effects: [{ kind: "stat", stat: "defense", amount: 20, rounds: 2 }],
            },
          ],
        },
      ],
    });
    const action = chooseEnemyAction(state, state.combatants[1]);
    expect(action.abilityId).toBe("encolher");

    state.combatants[1].effects.push({
      id: "defense-buff",
      kind: "stat",
      stat: "defense",
      amount: 20,
      roundsLeft: 2,
    });
    expect(chooseEnemyAction(state, state.combatants[1]).abilityId).toBe("bola-brilhante");
  });

  it("chooses an available enemy action instead of using a sealed ability", () => {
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
          defense: 0,
          speed: 5,
        },
        {
          id: "enemy",
          name: "Enemy",
          side: "b",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 3,
          abilities: [
            { id: "sealed", name: "Sealed", target: "enemy", power: "imaginary", multiplier: 3 },
            { id: "physical", name: "Physical", target: "enemy", power: "physical", multiplier: 1 },
          ],
        },
      ],
    });
    const enemy = state.combatants[1]!;
    enemy.pa = 10;
    enemy.effects.push({ id: "seal", kind: "ability-seal", abilityId: "sealed", turnsLeft: 1 });
    state.activeId = enemy.id;
    state.queue = [enemy.id];
    state.queueIndex = 0;

    expect(chooseEnemyAction(state, enemy)).toMatchObject({
      kind: "ability",
      abilityId: "physical",
      targetId: "pip",
    });
  });

  it("Bartholomew marks unmarked targets and Justiceiro saves his finisher for low-health witnesses", () => {
    const barth = companions.find((character) => character.id === "bartholomew")!;
    const song = toCombatAbility(barth.abilities.find((ability) =>
      ability.id === "cancao-sobre-justica",
    )!)!;
    const barthState = createBattle({
      seed: 1,
      combatants: [
        {
          id: "witnessed",
          name: "Already Witnessed",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
          startingEffects: [{ kind: "witness" }],
        },
        {
          id: "unmarked",
          name: "Unmarked",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
          startingEffects: [{ kind: "threat" }],
        },
        {
          id: "bartholomew",
          spriteId: "bartholomew",
          name: barth.name,
          side: "b",
          maxHp: 100,
          attack: 30,
          imagination: 30,
          defense: 1,
          speed: 4,
          abilities: [song],
        },
      ],
    });
    const bartholomew = barthState.combatants[2]!;
    bartholomew.pa = 10;

    expect(chooseEnemyAction(barthState, bartholomew)).toMatchObject({
      abilityId: "cancao-sobre-justica",
      targetId: "unmarked",
    });

    const transformation = barth.transformation!;
    const finalBlow = toCombatAbility(transformation.abilities.find((ability) =>
      ability.id === "golpe-final",
    )!)!;
    const crossStrike = toCombatAbility(transformation.abilities.find((ability) =>
      ability.id === "golpe-cruzado",
    )!)!;
    const justiceiroState = createBattle({
      seed: 1,
      combatants: [
        {
          id: "witnessed",
          name: "Witnessed",
          side: "a",
          maxHp: 100,
          hp: 30,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
          startingEffects: [
            { kind: "witness" },
            { kind: "stat", stat: "attack", amount: -5, rounds: 2 },
          ],
        },
        {
          id: "unmarked",
          name: "Unmarked",
          side: "a",
          maxHp: 100,
          hp: 5,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
        {
          id: "justiceiro",
          spriteId: "justiceiro",
          name: transformation.name,
          side: "b",
          maxHp: transformation.stats.hp,
          attack: transformation.stats.attack,
          imagination: transformation.stats.imagination,
          defense: transformation.stats.defense,
          speed: transformation.stats.speed,
          abilities: [finalBlow, crossStrike],
        },
      ],
    });
    const justiceiro = justiceiroState.combatants[2]!;
    justiceiro.pa = 10;

    expect(chooseEnemyAction(justiceiroState, justiceiro)).toMatchObject({
      abilityId: "golpe-cruzado",
    });

    justiceiroState.combatants[0]!.hp = 20;
    expect(chooseEnemyAction(justiceiroState, justiceiro)).toMatchObject({
      abilityId: "golpe-final",
      targetId: "witnessed",
    });
  });

  it("Corvus hires employees when possible and chooses actions that balance his resources", () => {
    const corvus = companions.find((character) => character.id === "corvus")!;
    const abilities = corvus.abilities.flatMap((ability) => {
      const mapped = toCombatAbility(ability);
      return mapped ? [mapped] : [];
    });
    const hiring = abilities.find((ability) => ability.id === "contratacao")!;
    hiring.summon = {
      templates: [
        {
          id: "gerente",
          spriteId: "gerente",
          name: "Gerente Alado",
          side: "b",
          maxHp: 150,
          attack: 0,
          imagination: 0,
          defense: 0,
          speed: 5,
        },
        {
          id: "contador",
          spriteId: "contador",
          name: "Contador Aviano",
          side: "b",
          maxHp: 150,
          attack: 0,
          imagination: 0,
          defense: 0,
          speed: 5,
        },
      ],
      count: 2,
      maxAlive: 4,
      maxAlivePerTemplate: 2,
      summonEachTemplate: true,
    };
    const passives = corvus.abilities
      .filter((ability) => ability.kind === "passive")
      .map((ability) => ability.id);
    const createCorvusBattle = (marketGems: number, marketCoins: number) => {
      const state = createBattle({
        seed: 1,
        combatants: [
          {
            id: "player",
            name: "Player",
            side: "a",
            maxHp: 100,
            attack: 10,
            imagination: 10,
            defense: 0,
            speed: 1,
          },
          {
            id: "corvus",
            spriteId: "corvus",
            name: corvus.name,
            side: "b",
            maxHp: corvus.stats.hp,
            hp: corvus.stats.hp - 50,
            attack: corvus.stats.attack,
            imagination: corvus.stats.imagination,
            defense: corvus.stats.defense,
            speed: corvus.stats.speed,
            abilities,
            passives,
            marketGems,
            marketCoins,
          },
        ],
      });
      state.combatants[1]!.pa = 10;
      state.queue = ["corvus"];
      state.activeId = "corvus";
      return state;
    };

    const hiringState = createCorvusBattle(20, 20);
    const hiringAction = chooseEnemyAction(hiringState, hiringState.combatants[1]!);
    expect(hiringAction).toMatchObject({ abilityId: "contratacao", targetId: "corvus" });
    applyAction(hiringState, hiringAction);
    expect(hiringState.combatants.filter((combatant) =>
      combatant.summonOwnerId === "corvus",
    )).toHaveLength(2);

    const balancingState = createCorvusBattle(0, 10);
    expect(chooseEnemyAction(balancingState, balancingState.combatants[1]!)).toMatchObject({
      abilityId: "braco-da-demanda",
      targetId: "corvus",
    });
  });

  it("avoids a Serpent protected from imaginary attacks and only passes if no move remains", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "serpent",
          name: "Serpent",
          side: "a",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 5,
          passives: ["enganadora"],
        },
        {
          id: "enemy",
          name: "Enemy",
          side: "b",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 3,
          abilities: [
            { id: "imaginary", name: "Imaginary", target: "enemy", power: "imaginary", multiplier: 3 },
            { id: "physical", name: "Physical", target: "enemy", power: "physical", multiplier: 1 },
          ],
        },
      ],
    });
    const enemy = state.combatants[1]!;
    enemy.pa = 10;
    enemy.effects.push({ id: "mark", kind: "serpent-mark", turnsLeft: 1 });
    state.activeId = enemy.id;
    state.queue = [enemy.id];
    state.queueIndex = 0;

    expect(chooseEnemyAction(state, enemy)).toMatchObject({
      kind: "ability",
      abilityId: "physical",
      targetId: "serpent",
    });

    enemy.abilities = enemy.abilities.filter((ability) => ability.id === "imaginary");
    expect(chooseEnemyAction(state, enemy)).toMatchObject({ kind: "pass" });
  });

  it("maps the Besta's documented conditional attacks and lowered base attack", () => {
    const beast = companions.find((character) => character.id === "besta")!;
    const beastBoss = enemies.find((character) => character.id === "besta-chefe")!;
    const abilities = beast.abilities.filter((ability) => ability.kind === "active").map(toCombatAbility);
    const bossAbilities = beastBoss.abilities.filter((ability) => ability.kind === "active").map(toCombatAbility);

    expect(beast.stats.attack).toBe(96);
    expect(beastBoss.stats.attack).toBe(146);
    expect(abilities).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: "garra-fera",
        power: "physical",
        multiplier: 1,
        critBonus: 50,
        conditionalMultiplier: { targetEffect: "bleed", amount: 1 },
      }),
      expect.objectContaining({
        id: "abocanhar",
        power: "physical",
        multiplier: 3,
        cannotMissTargetEffect: "bleed",
      }),
    ]));
    expect(bossAbilities).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: "garra-fera-chefe",
        multiplier: 1,
        conditionalMultiplier: { targetEffect: "bleed", amount: 1 },
      }),
      expect.objectContaining({
        id: "abocanhar-chefe",
        multiplier: 1,
        conditionalMultiplier: { targetEffect: "bleed", amount: 2 },
      }),
    ]));
  });

  it("automates the Besta, prioritizes the lowest-health bleeding enemy, and skips alternate turns", () => {
    const beast = companions.find((character) => character.id === "besta")!;
    const state = createBattle({
      seed: 1234,
      combatants: [
        {
          id: beast.id,
          name: beast.name,
          side: "a",
          combatClass: beast.class,
          maxHp: beast.stats.hp,
          attack: beast.stats.attack,
          imagination: beast.stats.imagination,
          defense: beast.stats.defense,
          speed: beast.stats.speed,
          abilities: beast.abilities.flatMap((ability) => {
            const mapped = toCombatAbility(ability);
            return mapped ? [mapped] : [];
          }),
          passives: beast.abilities.filter((ability) => ability.kind === "passive").map((ability) => ability.id),
        },
        {
          id: "bleeding-high",
          name: "Bleeding High",
          side: "b",
          maxHp: 100,
          hp: 50,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
        {
          id: "bleeding-low",
          name: "Bleeding Low",
          side: "b",
          maxHp: 100,
          hp: 20,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
      ],
    });
    state.combatants[1].effects.push({ id: "bleed-high", kind: "bleed" });
    state.combatants[2].effects.push({ id: "bleed-low", kind: "bleed" });

    const firstAction = chooseEnemyAction(state, state.combatants[0]);
    expect(firstAction).toMatchObject({
      combatantId: "besta",
      kind: "ability",
      targetId: "bleeding-low",
    });
    state.actions.push(firstAction);
    expect(chooseEnemyAction(state, state.combatants[0])).toEqual({
      combatantId: "besta",
      kind: "pass",
    });
  });

  it("lets the Fera Imortal remove the Besta's alternate-turn skip", () => {
    const beast = companions.find((character) => character.id === "besta")!;
    const state = createBattle({
      seed: 56,
      combatants: [
        {
          id: beast.id,
          name: beast.name,
          side: "a",
          combatClass: beast.class,
          maxHp: beast.stats.hp,
          attack: beast.stats.attack,
          imagination: beast.stats.imagination,
          defense: beast.stats.defense,
          speed: beast.stats.speed,
          abilities: beast.abilities.flatMap((ability) => {
            const mapped = toCombatAbility(ability);
            return mapped ? [mapped] : [];
          }),
          passives: [
            ...beast.abilities.filter((ability) => ability.kind === "passive").map((ability) => ability.id),
            "equipment-pele-besta",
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
        },
      ],
    });
    state.actions.push({ combatantId: beast.id, kind: "ability", abilityId: "previous-turn" });

    expect(chooseEnemyAction(state, state.combatants[0]!)).toMatchObject({
      combatantId: beast.id,
      kind: "ability",
    });
  });

  it("maps the Rat King's and Wise Owl's active abilities", () => {
    const owl = enemies.find((enemy) => enemy.id === "coruja-sabia")!;
    const rat = companions.find((character) => character.id === "rei-rato")!;
    expect(toCombatAbility(rat.abilities.find((ability) => ability.id === "mordida-rei-rato")!)).toMatchObject({
      target: "enemy",
      power: "physical",
      multiplier: 0.5,
      canTargetHidden: true,
    });
    expect(toCombatAbility(owl.abilities.find((ability) => ability.id === "bote-sombras")!)).toMatchObject({
      target: "enemy",
      power: "imaginary",
      conditionalMultiplier: { actorEffect: "hidden", amount: 1 },
    });
  });

  it("uses the Skunk's corrosion, instability, and explosion combo in order", () => {
    const skunk = companions.find((character) => character.id === "skunk")!;
    const abilities = skunk.abilities.flatMap((ability) => {
      const mapped = toCombatAbility(ability);
      return mapped ? [mapped] : [];
    });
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
          defense: 0,
          speed: 1,
        },
        {
          id: "skunk",
          name: skunk.name,
          side: "b",
          maxHp: skunk.stats.hp,
          attack: skunk.stats.attack,
          imagination: skunk.stats.imagination,
          defense: skunk.stats.defense,
          speed: skunk.stats.speed,
          abilities,
        },
      ],
    });
    const hero = state.combatants[0]!;
    const enemy = state.combatants[1]!;
    enemy.pa = 100;

    expect(chooseEnemyAction(state, enemy)).toMatchObject({
      abilityId: "frasco-solvente",
      targetId: hero.id,
    });

    hero.effects.push({ id: "corrosion", kind: "corrosion" });
    expect(chooseEnemyAction(state, enemy)).toMatchObject({
      abilityId: "catalisador-instavel",
      targetId: hero.id,
    });

    hero.effects.push({ id: "instability", kind: "instability" });
    expect(chooseEnemyAction(state, enemy)).toMatchObject({
      abilityId: "reacao-explosiva",
      targetId: hero.id,
    });
  });

  it("has the Unstable Rabbit prime instability and the Misty Skunk exploit it", () => {
    const rabbit = enemies.find((character) => character.id === "coelho-instavel")!;
    const mistySkunk = enemies.find((character) => character.id === "gamba-nebuloso")!;
    const abilitiesFor = (character: typeof rabbit) => character.abilities.flatMap((ability) => {
      const mapped = toCombatAbility(ability);
      return mapped ? [mapped] : [];
    });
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
          defense: 0,
          speed: 1,
        },
        {
          id: rabbit.id,
          name: rabbit.name,
          side: "b",
          maxHp: rabbit.stats.hp,
          attack: rabbit.stats.attack,
          imagination: rabbit.stats.imagination,
          defense: rabbit.stats.defense,
          speed: rabbit.stats.speed,
          abilities: abilitiesFor(rabbit),
        },
        {
          id: mistySkunk.id,
          name: mistySkunk.name,
          side: "b",
          maxHp: mistySkunk.stats.hp,
          attack: mistySkunk.stats.attack,
          imagination: mistySkunk.stats.imagination,
          defense: mistySkunk.stats.defense,
          speed: mistySkunk.stats.speed,
          abilities: abilitiesFor(mistySkunk),
        },
      ],
    });
    const hero = state.combatants[0]!;
    const unstableRabbit = state.combatants[1]!;
    const allySkunk = state.combatants[2]!;
    unstableRabbit.pa = 100;
    allySkunk.pa = 100;

    expect(chooseEnemyAction(state, unstableRabbit)).toMatchObject({
      abilityId: "catalisador-coelho",
      targetId: hero.id,
    });
    hero.effects.push({ id: "instability", kind: "instability" });
    expect(chooseEnemyAction(state, unstableRabbit)).toMatchObject({
      abilityId: "reacao-coelho",
      targetId: hero.id,
    });
    expect(chooseEnemyAction(state, allySkunk)).toMatchObject({
      abilityId: "frasco-gamba",
      targetId: hero.id,
    });
    hero.effects.push({ id: "corrosion", kind: "corrosion" });
    expect(chooseEnemyAction(state, allySkunk)).toMatchObject({
      abilityId: "neblina-toxica",
    });
  });

  it("makes the Patriarch rebuild its barricade before choosing a damage attack", () => {
    const patriarch = enemies.find((character) => character.id === "castor-patriarca")!;
    const abilities = patriarch.abilities.flatMap((ability) => {
      const mapped = toCombatAbility(ability);
      if (!mapped) return [];
      if (mapped.id === "barricada-troncos") {
        mapped.summon = {
          templates: [{
            id: "barricada-troncos",
            name: "Barricada",
            side: "b",
            maxHp: 400,
            attack: 0,
            imagination: 0,
            defense: 0,
            speed: 0,
            abilities: [],
          }],
          maxAlive: 1,
        };
      }
      return [mapped];
    });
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
          defense: 0,
          speed: 1,
        },
        {
          id: patriarch.id,
          name: patriarch.name,
          side: "b",
          maxHp: patriarch.stats.hp,
          attack: patriarch.stats.attack,
          imagination: patriarch.stats.imagination,
          defense: patriarch.stats.defense,
          speed: patriarch.stats.speed,
          abilities,
        },
      ],
    });
    const enemy = state.combatants[1]!;
    enemy.pa = 100;

    expect(chooseEnemyAction(state, enemy)).toMatchObject({
      abilityId: "barricada-troncos",
    });
  });

  it("makes Oliver pass unless he needs his shell or a lethal finisher", () => {
    const oliver = companions.find((character) => character.id === "oliver")!;
    const abilities = oliver.abilities.flatMap((ability) => {
      const mapped = toCombatAbility(ability);
      return mapped ? [mapped] : [];
    });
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
          defense: 0,
          speed: 1,
        },
        {
          id: oliver.id,
          name: oliver.name,
          side: "b",
          maxHp: oliver.stats.hp,
          attack: oliver.stats.attack,
          imagination: oliver.stats.imagination,
          defense: oliver.stats.defense,
          speed: oliver.stats.speed,
          abilities,
        },
      ],
    });
    const target = state.combatants[0]!;
    const enemy = state.combatants[1]!;
    enemy.pa = 100;

    expect(chooseEnemyAction(state, enemy)).toMatchObject({ kind: "pass" });

    enemy.hp = enemy.maxHp * 0.35;
    expect(chooseEnemyAction(state, enemy)).toMatchObject({ abilityId: "casco" });

    enemy.hp = enemy.maxHp * 0.75;
    target.hp = 60;
    expect(chooseEnemyAction(state, enemy)).toMatchObject({ kind: "pass" });

    target.hp = 30;
    expect(chooseEnemyAction(state, enemy)).toMatchObject({
      abilityId: "ir-com-tudo",
      targetId: target.id,
    });
  });
});
