import { describe, expect, it } from "vitest";
import { applyAction, createBattle, startRound, stat } from "../packages/combat-engine/src/index.js";
import { battleEncounters, companions, enemies, pipVariations, weapons } from "../packages/game-data/src/index.js";
import { chooseEnemyAction } from "../apps/web/src/combatAI.js";
import { toCombatAbility, toEquipmentCombatAbility } from "../apps/web/src/combatAbilities.js";
import { corvusHiringSummon } from "../packages/combat-engine/src/teamSetup.js";

describe("catalog combat ability mapping", () => {
  it("maps the updated abilities and equipment effects", () => {
    const mapped = (characterId: string, abilityId: string) => {
      const character = [...pipVariations, ...companions].find((entry) => entry.id === characterId)!;
      return toCombatAbility(character.abilities.find((ability) => ability.id === abilityId)!);
    };

    expect(companions.find((entry) => entry.id === "dazy")?.abilities.some((ability) =>
      ability.id === "acao-suporte",
    )).toBe(true);
    expect(mapped("dazy", "golpe-iluminado")).toMatchObject({
      power: "physical",
      selfEffects: [{ kind: "stat", stat: "imagination", amount: 10 }],
    });
    expect(mapped("louise", "grito-guerra")).toMatchObject({
      effects: [{ kind: "threat", turns: 4 }],
    });
    expect(mapped("hazard", "perseguidor")).toMatchObject({
      target: "enemy",
      power: "physical",
      multiplier: 1.5,
      ignoreThreat: true,
    });
    expect(mapped("rufus", "guardian-fiel")).toMatchObject({
      selfEffects: [
        { kind: "threat", turns: 3 },
        { kind: "guardian-counter", turns: 3 },
      ],
    });

    expect(companions.find((entry) => entry.id === "dazy")?.abilities.some((ability) =>
      ability.id === "acao-imediata",
    )).toBe(false);
    expect(mapped("toby", "farejar")).toMatchObject({
      canTargetHidden: true,
      removeTargetEffect: "hidden",
      effects: [{ kind: "stat", stat: "defense", amount: -20, turns: 2 }],
      conditionalEffects: {
        targetEffect: "hidden",
        effects: [{ kind: "stat", stat: "defense", amount: -20, turns: 2 }],
      },
    });
    expect(mapped("toby", "latido-motivacional")?.heal).toEqual({
      stat: "speed",
      targetStat: "speed",
      multiplier: 10,
    });
    expect(mapped("chirp", "melodia-graca")?.heal).toEqual({
      stat: "speed",
      multiplier: 15,
    });
    expect(mapped("pip-trash-knight", "alta-protecao")?.selfEffects).toEqual([
      { kind: "imagination-defense", turns: 3 },
    ]);
    expect(mapped("henrietta", "chocar-estrategia")).toMatchObject({
      passTurn: true,
      selfEffects: [
        { kind: "hidden", turns: 1 },
        { kind: "egg-strategy", turns: 1 },
      ],
    });
    expect(mapped("henrietta", "ovo-explosivo")).toMatchObject({
      multiplier: 2,
      conditionalMultiplier: { actorEffect: "egg-strategy", amount: 2 },
      conditionalCritBonus: { actorEffect: "egg-strategy", amount: 40 },
      consumeActorEffect: "egg-strategy",
    });
    expect(mapped("clare", "canto-coral")).toMatchObject({
      target: "enemies",
      power: "imaginary",
      multiplier: 0.5,
      classConditionalEffects: {
        targetClass: "Demônio",
        effects: [{ kind: "stun", chance: 0.5, turns: 1 }],
      },
    });
    expect(companions.find((entry) => entry.id === "rufus")?.abilities).toContainEqual(
      expect.objectContaining({ id: "cacador-demonios", kind: "passive" }),
    );
    expect(toEquipmentCombatAbility("megafone", "Clamor Amplificado")?.effects)
      .toEqual(expect.arrayContaining([
        { kind: "stat", stat: "attack", amount: 20, rounds: 2 },
        { kind: "stat", stat: "imagination", amount: 20, rounds: 2 },
      ]));
    expect(mapped("falso-profeta", "barreira-destino")?.selfEffects)
      .toEqual(expect.arrayContaining([
        { kind: "stat", stat: "defense", amount: 20, turns: 2 },
        { kind: "critical-immunity", turns: 2 },
      ]));
  });

  it("uses Alta proteção's combined Imagination and Defense for three turns", () => {
    const pipRecord = pipVariations.find((character) => character.id === "pip-trash-knight")!;
    const protection = toCombatAbility(pipRecord.abilities.find((ability) => ability.id === "alta-protecao")!)!;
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
          abilities: [protection],
        },
        {
          id: "enemy",
          name: "Enemy",
          side: "b",
          maxHp: 100,
          attack: 20,
          imagination: 0,
          defense: 0,
          speed: 1,
          precision: 100,
          critRate: 0,
          abilities: [{ id: "hit", name: "Hit", target: "enemy", power: "physical", multiplier: 1 }],
        },
      ],
    });
    startRound(state);
    state.combatants[0]!.pa = 10;
    state.queue = ["pip"];
    state.queueIndex = 0;
    state.activeId = "pip";
    applyAction(state, { combatantId: "pip", kind: "ability", abilityId: protection.id, targetId: "pip" });

    expect(state.combatants[0]!.effects).toContainEqual(
      expect.objectContaining({ kind: "imagination-defense", turnsLeft: 3 }),
    );

    state.combatants[1]!.pa = 10;
    state.queue = ["enemy"];
    state.queueIndex = 0;
    state.activeId = "enemy";
    applyAction(state, { combatantId: "enemy", kind: "ability", abilityId: "hit", targetId: "pip" });

    expect(state.events.find((event) => event.type === "damage" && event.attackerId === "enemy"))
      .toMatchObject({ amount: 10 });
    expect(state.combatants[0]!.effects).toContainEqual(
      expect.objectContaining({ kind: "imagination-defense", turnsLeft: 3 }),
    );
  });

  it("allows Hazard to target a non-threatened opponent with Perseguidor", () => {
    const hazard = companions.find((character) => character.id === "hazard")!;
    const ability = toCombatAbility(hazard.abilities.find((entry) => entry.id === "perseguidor")!)!;
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "hazard",
          side: "a",
          maxHp: 600,
          attack: 40,
          imagination: 20,
          defense: 40,
          speed: 4,
          abilities: [ability],
        },
        {
          id: "threatened",
          side: "b",
          maxHp: 500,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
          startingEffects: [{ kind: "threat" }],
        },
        {
          id: "other",
          side: "b",
          maxHp: 500,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
      ],
    });
    state.activeId = "hazard";
    state.queue = ["hazard"];
    state.combatants[0]!.pa = 10;

    applyAction(state, {
      combatantId: "hazard",
      kind: "ability",
      abilityId: "perseguidor",
      targetId: "other",
    });

    expect(state.events).toContainEqual(expect.objectContaining({
      type: "damage",
      attackerId: "hazard",
      targetId: "other",
      abilityId: "perseguidor",
    }));
    expect(state.combatants.find((character) => character.id === "threatened")!.hp).toBe(500);
  });

  it("gives Clare a 50% chance to stun Demons and doubles Rufus's damage against them", () => {
    const clare = companions.find((entry) => entry.id === "clare")!;
    const coral = toCombatAbility(clare.abilities.find((ability) => ability.id === "canto-coral")!)!;
    const hasStun = (seed: number, targetClass: string) => {
      const state = createBattle({
        seed,
        combatants: [
          {
            id: "clare",
            name: clare.name,
            side: "a",
            combatClass: clare.class,
            maxHp: 500,
            attack: 10,
            imagination: 60,
            defense: 20,
            speed: 4,
            abilities: [coral],
          },
          {
            id: "target",
            name: "Target",
            side: "b",
            combatClass: targetClass,
            maxHp: 10000,
            attack: 10,
            imagination: 10,
            defense: 0,
            speed: 1,
            abilities: [],
          },
        ],
      });
      const actor = state.combatants[0]!;
      actor.pa = 10;
      state.queue = [actor.id];
      state.activeId = actor.id;
      applyAction(state, { combatantId: actor.id, kind: "ability", abilityId: coral.id });
      return state.combatants[1]!.effects.some((effect) => effect.kind === "stun");
    };

    const stunnedDemonCount = Array.from({ length: 100 }, (_, index) =>
      hasStun(index + 1, "Demônio"),
    ).filter(Boolean).length;
    expect(stunnedDemonCount).toBeGreaterThanOrEqual(35);
    expect(stunnedDemonCount).toBeLessThanOrEqual(65);
    expect(Array.from({ length: 20 }, (_, index) => hasStun(index + 1, "Guerreiro")).some(Boolean)).toBe(false);

    const rufus = companions.find((entry) => entry.id === "rufus")!;
    const bite = toCombatAbility(rufus.abilities.find((ability) => ability.id === "mordida-sagrada")!)!;
    const damageAgainst = (targetClass: string) => {
      const state = createBattle({
        seed: 1,
        combatants: [
          {
            id: "rufus",
            name: rufus.name,
            side: "a",
            combatClass: rufus.class,
            maxHp: rufus.stats.hp,
            attack: rufus.stats.attack,
            imagination: rufus.stats.imagination,
            defense: rufus.stats.defense,
            speed: rufus.stats.speed,
            abilities: [bite],
            passives: ["cacador-demonios"],
          },
          {
            id: "target",
            name: "Target",
            side: "b",
            combatClass: targetClass,
            maxHp: 10000,
            attack: 10,
            imagination: 10,
            defense: 0,
            speed: 1,
            abilities: [],
          },
        ],
      });
      const actor = state.combatants[0]!;
      actor.pa = 10;
      state.queue = [actor.id];
      state.activeId = actor.id;
      applyAction(state, {
        combatantId: actor.id,
        kind: "ability",
        abilityId: bite.id,
        targetId: "target",
      });
      return state.events.find((event) => event.type === "damage" && event.attackerId === actor.id)?.amount;
    };

    expect(damageAgainst("Demônio")).toBe(damageAgainst("Guerreiro")! * 2);
  });

  it("reduces defense with Farejar and applies its extra reduction to Hidden targets", () => {
    const tobyAbility = toCombatAbility(
      companions.find((entry) => entry.id === "toby")!.abilities.find((ability) => ability.id === "farejar")!,
    )!;
    const runFarejar = (targetHidden: boolean) => {
      const state = startRound(createBattle({
        seed: 1,
        combatants: [
          {
            id: "toby",
            name: "Toby",
            side: "a",
            maxHp: 100,
            attack: 10,
            imagination: 10,
            defense: 10,
            speed: 5,
            abilities: [tobyAbility],
          },
          {
            id: "target",
            name: "Target",
            side: "b",
            maxHp: 100,
            attack: 10,
            imagination: 10,
            defense: 50,
            speed: 1,
            abilities: [],
          },
        ],
      }));
      const toby = state.combatants[0]!;
      const target = state.combatants[1]!;
      toby.pa = 10;
      if (targetHidden) target.effects.push({ id: "hidden", kind: "hidden", turnsLeft: 1 });
      state.queue = [toby.id];
      state.queueIndex = 0;
      state.activeId = toby.id;
      applyAction(state, {
        combatantId: toby.id,
        kind: "ability",
        abilityId: "farejar",
        targetId: target.id,
      });
      return target.effects
        .filter((effect) => effect.kind === "stat" && effect.stat === "defense")
        .reduce((total, effect) => total + (effect.amount ?? 0), 0);
    };

    expect(runFarejar(false)).toBe(-20);
    expect(runFarejar(true)).toBe(-40);
  });

  it("grants Dazy rounded-down PA for support and permanently caps Golpe Iluminado at +50 imagination", () => {
    const dazy = companions.find((entry) => entry.id === "dazy")!;
    const support = toCombatAbility(dazy.abilities.find((ability) => ability.id === "compartilhar-pocoes")!)!;
    const lightStrike = toCombatAbility(dazy.abilities.find((ability) => ability.id === "golpe-iluminado")!)!;
    const state = startRound(createBattle({
      seed: 1,
      combatants: [
        {
          id: "dazy",
          name: "Dazy",
          side: "a",
          maxHp: 200,
          attack: 30,
          imagination: 47,
          defense: 10,
          speed: 5,
          passives: ["acao-suporte"],
          abilities: [support, lightStrike],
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
          abilities: [],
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
          abilities: [],
        },
      ],
    }));
    const actor = state.combatants[0]!;
    actor.pa = 10;
    state.queue = [actor.id];
    state.queueIndex = 0;
    state.activeId = actor.id;
    applyAction(state, {
      combatantId: actor.id,
      kind: "ability",
      abilityId: "compartilhar-pocoes",
      targetId: "ally",
    });
    expect(actor.pa).toBe(4);
    expect(state.combatants[1]!.hp).toBe(147);

    for (let use = 0; use < 6; use += 1) {
      actor.pa = 10;
      state.queue = [actor.id];
      state.queueIndex = 0;
      state.activeId = actor.id;
      applyAction(state, {
        combatantId: actor.id,
        kind: "ability",
        abilityId: "golpe-iluminado",
        targetId: "enemy",
      });
    }
    expect(stat(actor, "imagination")).toBe(97);

    actor.pa = 10;
    state.queue = [actor.id];
    state.queueIndex = 0;
    state.activeId = actor.id;
    applyAction(state, {
      combatantId: actor.id,
      kind: "ability",
      abilityId: "compartilhar-pocoes",
      targetId: "ally",
    });
    expect(actor.pa).toBe(8);
  });

  it("makes the Falso Profeta immune to critical hits for Barreira do Destino's duration", () => {
    const profeta = companions.find((entry) => entry.id === "falso-profeta")!;
    const barrier = toCombatAbility(profeta.abilities.find((ability) => ability.id === "barreira-destino")!)!;
    const state = startRound(createBattle({
      seed: 1,
      combatants: [
        {
          id: "attacker",
          name: "Attacker",
          side: "a",
          maxHp: 200,
          attack: 30,
          imagination: 10,
          defense: 0,
          speed: 5,
          critRate: 100,
          abilities: [{ id: "hit", name: "Hit", target: "enemy", power: "physical", multiplier: 1 }],
        },
        {
          id: "profeta",
          name: profeta.name,
          side: "b",
          maxHp: 200,
          attack: 10,
          imagination: 10,
          defense: 10,
          speed: 1,
          abilities: [barrier],
        },
      ],
    }));
    const boss = state.combatants[1]!;
    boss.pa = 10;
    state.queue = [boss.id];
    state.queueIndex = 0;
    state.activeId = boss.id;
    applyAction(state, { combatantId: boss.id, kind: "ability", abilityId: "barreira-destino" });

    const attacker = state.combatants[0]!;
    attacker.pa = 10;
    state.queue = [attacker.id];
    state.queueIndex = 0;
    state.activeId = attacker.id;
    applyAction(state, { combatantId: attacker.id, kind: "ability", abilityId: "hit", targetId: boss.id });

    expect(state.events).toContainEqual(expect.objectContaining({
      type: "damage",
      attackerId: attacker.id,
      targetId: boss.id,
      critical: false,
    }));
    expect(boss.effects.some((effect) => effect.kind === "critical-immunity")).toBe(true);
  });

  it("makes Guardião Fiel counter physical damage while its effect is active", () => {
    const rufus = companions.find((entry) => entry.id === "rufus")!;
    const guardianAbility = toCombatAbility(rufus.abilities.find((ability) => ability.id === "guardian-fiel")!)!;
    const state = startRound(createBattle({
      seed: 1,
      combatants: [
        {
          id: "rufus",
          name: rufus.name,
          side: "a",
          maxHp: 200,
          attack: 30,
          imagination: 10,
          defense: 0,
          speed: 5,
          abilities: [guardianAbility],
        },
        {
          id: "attacker",
          name: "Attacker",
          side: "b",
          maxHp: 200,
          attack: 20,
          imagination: 10,
          defense: 0,
          speed: 1,
          abilities: [{ id: "hit", name: "Hit", target: "enemy", power: "physical", multiplier: 1 }],
        },
      ],
    }));
    const guard = state.combatants[0]!;
    const attacker = state.combatants[1]!;
    guard.pa = 10;
    state.queue = [guard.id];
    state.queueIndex = 0;
    state.activeId = guard.id;
    applyAction(state, { combatantId: guard.id, kind: "ability", abilityId: "guardian-fiel" });

    attacker.pa = 10;
    state.queue = [attacker.id];
    state.queueIndex = 0;
    state.activeId = attacker.id;
    applyAction(state, { combatantId: attacker.id, kind: "ability", abilityId: "hit", targetId: guard.id });

    expect(state.events).toContainEqual(expect.objectContaining({
      type: "damage",
      attackerId: guard.id,
      targetId: attacker.id,
      abilityId: "guardian-fiel",
      amount: 30,
    }));
  });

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

  it("makes Canção Sobre Coragem cost half of Bartholomew's max HP for +4 speed over 10 turns", () => {
    const barth = companions.find((character) => character.id === "bartholomew")!;
    const courageSong = toCombatAbility(barth.abilities.find((ability) =>
      ability.id === "cancao-sobre-coragem",
    )!)!;
    const state = createBattle({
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
          defense: 10,
          speed: 4,
          precision: 100,
          critRate: 0,
          abilities: [courageSong],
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
    state.queue = ["barth"];
    state.activeId = "barth";
    state.combatants[0]!.pa = 10;
    applyAction(state, {
      combatantId: "barth",
      kind: "ability",
      abilityId: courageSong.id,
      targetId: "barth",
    });

    expect(state.combatants[0]!.hp).toBe(500);
    expect(state.combatants[0]!.effects).toContainEqual(
      expect.objectContaining({ kind: "stat", stat: "speed", amount: 4, turnsLeft: 10 }),
    );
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
    expect(trap).toMatchObject({
      target: "enemy",
      power: "physical",
      multiplier: 0.5,
      effects: [{ kind: "stun", chance: 0.5, turns: 1 }],
    });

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
      stunnedTurnHealingFractions: [0, 0.5],
    });
    expect(ability("cao-guarda", "latido-intimidador")).toMatchObject({
      target: "self",
      selfEffects: [
        { kind: "threat", turns: 2 },
        { kind: "stat", stat: "critRate", amount: 60, turns: 2 },
      ],
    });
    expect(ability("cao-guarda", "mordida-defesa")).toMatchObject({
      conditionalMultiplier: { actorEffect: "threat", amount: 0.3 },
      criticalHealFractionOfMaxHp: 0.1,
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
      expect.objectContaining({ id: "condenacao", target: "enemy", condemnation: true }),
    ]));
  });

  it("adds two distinct Corvus-company crows whose multihit attacks feed his economy", () => {
    const collector = enemies.find((enemy) => enemy.id === "corvo-cobrador")!;
    const investor = enemies.find((enemy) => enemy.id === "corvo-investidor")!;
    const collectionAttack = toCombatAbility(collector.abilities[0]!)!;
    const investmentAttack = toCombatAbility(investor.abilities[0]!)!;

    expect(collector.chapter).toBe("Floresta");
    expect(investor.chapter).toBe("Floresta");
    expect(collectionAttack).toMatchObject({
      power: "physical",
      multiplier: 0.5,
      hits: 5,
    });
    expect(investmentAttack).toMatchObject({
      power: "imaginary",
      multiplier: 0.35,
      hits: 5,
    });
    expect(battleEncounters.find((encounter) => encounter.id === "compahia-transportadora")
      ?.opponentIds).toContain(collector.id);
    expect(battleEncounters.find((encounter) => encounter.id === "compahia-transportadora")
      ?.opponentIds).toContain(investor.id);

    const state = createBattle({
      seed: 104,
      combatants: [
        {
          id: "corvus",
          name: "Corvus",
          side: "a",
          maxHp: 400,
          attack: 30,
          imagination: 55,
          defense: 30,
          speed: 3,
          passives: ["asa-invisivel-mercado"],
        },
        {
          id: collector.id,
          name: collector.name,
          side: "a",
          combatClass: collector.class,
          maxHp: collector.stats.hp,
          attack: collector.stats.attack,
          imagination: collector.stats.imagination,
          defense: collector.stats.defense,
          speed: collector.stats.speed,
          abilities: [collectionAttack],
        },
        {
          id: investor.id,
          name: investor.name,
          side: "a",
          combatClass: investor.class,
          maxHp: investor.stats.hp,
          attack: investor.stats.attack,
          imagination: investor.stats.imagination,
          defense: investor.stats.defense,
          speed: investor.stats.speed,
          abilities: [investmentAttack],
        },
        {
          id: "target",
          name: "Target",
          side: "b",
          maxHp: 2000,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
      ],
    });
    const corvusState = state.combatants[0]!;
    const attackWith = (actorId: string, abilityId: string) => {
      const actor = state.combatants.find((combatant) => combatant.id === actorId)!;
      actor.pa = 10;
      state.queue = [actor.id];
      state.queueIndex = 0;
      state.activeId = actor.id;
      applyAction(state, { combatantId: actor.id, kind: "ability", abilityId, targetId: "target" });
    };

    attackWith(collector.id, collectionAttack.id);
    expect(corvusState.marketGems).toBe(5);
    attackWith(investor.id, investmentAttack.id);
    expect(corvusState.marketCoins).toBe(5);
  });

  it("uses Corvus's market AI and hires both employees as an enemy", () => {
    const record = enemies.find((enemy) => enemy.id === "corvus-chefe")!;
    const abilities = record.abilities.flatMap((source) => {
      const combatAbility = toCombatAbility(source);
      if (!combatAbility) return [];
      if (source.id === "contratacao") combatAbility.summon = corvusHiringSummon("b");
      return [combatAbility];
    });
    const state = createBattle({
      seed: 101,
      combatants: [
        {
          id: "target",
          name: "Target",
          side: "a",
          maxHp: 2000,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
        },
        {
          id: record.id,
          spriteId: record.spriteId,
          name: record.name,
          side: "b",
          maxHp: record.stats.hp,
          attack: record.stats.attack,
          imagination: record.stats.imagination,
          defense: record.stats.defense,
          speed: record.stats.speed,
          abilities,
          passives: record.abilities.filter((ability) => ability.kind === "passive").map((ability) => ability.id),
          marketGems: 10,
          marketCoins: 10,
        },
      ],
    });
    const corvus = state.combatants.find((combatant) => combatant.id === record.id)!;
    const action = chooseEnemyAction(state, corvus);

    expect(action).toMatchObject({
      combatantId: corvus.id,
      kind: "ability",
      abilityId: "contratacao",
      targetId: corvus.id,
    });
    corvus.pa = 10;
    state.queue = [corvus.id];
    state.queueIndex = 0;
    state.activeId = corvus.id;
    applyAction(state, action);

    expect(state.combatants.filter((combatant) => combatant.summonOwnerId === corvus.id))
      .toHaveLength(2);
    expect(state.events.filter((event) =>
      event.type === "resource-spent" && event.combatantId === corvus.id,
    )).toEqual(expect.arrayContaining([
      expect.objectContaining({ resource: "gemas-preciosas", amount: 10 }),
      expect.objectContaining({ resource: "moedas-valiosas", amount: 10 }),
    ]));
  });

  it("applies the Rat King's pressure and shares his attack bonus with allied Rogues", () => {
    const ratKing = companions.find((character) => character.id === "rei-rato")!;
    const bass = companions.find((character) => character.id === "bass")!;
    const pressure = toCombatAbility(ratKing.abilities.find((ability) =>
      ability.id === "pressao-submundo",
    )!)!;
    const pickpocket = toCombatAbility(bass.abilities.find((ability) =>
      ability.id === "batedor-carteiras",
    )!)!;
    const smokeBomb = toCombatAbility(bass.abilities.find((ability) =>
      ability.id === "bomba-fumaca",
    )!)!;
    const tacticalEscape = toCombatAbility(bass.abilities.find((ability) =>
      ability.id === "fuga-tatica",
    )!)!;
    const state = startRound(createBattle({
      seed: 919,
      combatants: [
        {
          id: "rat-king",
          name: ratKing.name,
          side: "a",
          combatClass: ratKing.class,
          maxHp: ratKing.stats.hp,
          attack: ratKing.stats.attack,
          imagination: ratKing.stats.imagination,
          defense: ratKing.stats.defense,
          speed: ratKing.stats.speed,
          passives: ["mestre-ruas"],
          abilities: [pressure],
        },
        {
          id: "bass",
          name: bass.name,
          side: "a",
          combatClass: bass.class,
          maxHp: bass.stats.hp,
          attack: bass.stats.attack,
          imagination: bass.stats.imagination,
          defense: bass.stats.defense,
          speed: bass.stats.speed,
          abilities: [pickpocket, smokeBomb, tacticalEscape],
        },
        {
          id: "ally-rogue",
          name: "Ally Rogue",
          side: "a",
          combatClass: "Ladino",
          maxHp: 300,
          hp: 100,
          attack: 12,
          imagination: 10,
          defense: 10,
          speed: 4,
        },
        {
          id: "enemy",
          name: "Enemy",
          side: "b",
          maxHp: 1000,
          attack: 20,
          imagination: 10,
          defense: 20,
          speed: 2,
          precision: 100,
        },
      ],
    }));
    const king = state.combatants[0]!;
    const bassState = state.combatants[1]!;
    const rogue = state.combatants[2]!;
    const enemy = state.combatants[3]!;

    expect(stat(king, "attack")).toBe(50);
    expect(stat(bassState, "attack")).toBe(85);
    expect(stat(rogue, "attack")).toBe(32);

    king.pa = 10;
    state.activeId = king.id;
    state.queue = [king.id];
    state.queueIndex = 0;
    applyAction(state, { combatantId: king.id, kind: "ability", abilityId: pressure.id });
    expect(king.effects.some((effect) => effect.kind === "threat")).toBe(true);
    expect(stat(enemy, "precision")).toBe(80);

    bassState.pa = 10;
    state.activeId = bassState.id;
    state.queue = [bassState.id];
    state.queueIndex = 0;
    applyAction(state, {
      combatantId: bassState.id,
      kind: "ability",
      abilityId: pickpocket.id,
      targetId: enemy.id,
    });
    expect(stat(enemy, "defense")).toBe(10);

    bassState.pa = 10;
    state.activeId = bassState.id;
    state.queue = [bassState.id];
    state.queueIndex = 0;
    applyAction(state, {
      combatantId: bassState.id,
      kind: "ability",
      abilityId: smokeBomb.id,
      targetId: rogue.id,
    });
    expect(rogue.hp).toBe(227.5);
    expect(rogue.effects.some((effect) => effect.kind === "hidden")).toBe(true);

    bassState.pa = 10;
    state.activeId = bassState.id;
    state.queue = [bassState.id];
    state.queueIndex = 0;
    applyAction(state, {
      combatantId: bassState.id,
      kind: "ability",
      abilityId: tacticalEscape.id,
      targetId: bassState.id,
    });
    expect(bassState.effects.some((effect) => effect.kind === "hidden")).toBe(true);
    expect(bassState.effects.some((effect) =>
      effect.kind === "stat"
      && effect.stat === "critRate"
      && effect.amount === 100
      && effect.turnsLeft === 2,
    )).toBe(true);
    expect(state.events.some((event) =>
      event.type === "turn-passed" && event.combatantId === bassState.id,
    )).toBe(true);
  });

  it("heals the Rat King for 50% of his maximum health on the second sleep turn", () => {
    const ratKing = companions.find((character) => character.id === "rei-rato")!;
    const sleep = toCombatAbility(ratKing.abilities.find((ability) =>
      ability.id === "dormir-rei-rato",
    )!)!;
    const state = startRound(createBattle({
      seed: 920,
      combatants: [
        {
          id: "rat-king",
          name: ratKing.name,
          side: "a",
          maxHp: 500,
          hp: 100,
          attack: 30,
          imagination: 10,
          defense: 40,
          speed: 16,
          abilities: [sleep],
        },
        {
          id: "enemy",
          name: "Enemy",
          side: "b",
          maxHp: 500,
          attack: 20,
          imagination: 10,
          defense: 10,
          speed: 1,
        },
      ],
    }));
    const king = state.combatants[0]!;
    king.pa = 30;
    state.activeId = king.id;
    state.queue = [king.id];
    state.queueIndex = 0;
    applyAction(state, { combatantId: king.id, kind: "ability", abilityId: sleep.id, targetId: king.id });
    state.activeId = king.id;
    state.queue = [king.id];
    state.queueIndex = 0;
    applyAction(state, { combatantId: king.id, kind: "pass" });
    state.activeId = king.id;
    state.queueIndex = 0;
    applyAction(state, { combatantId: king.id, kind: "pass" });

    expect(king.hp).toBe(350);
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
        chainMultiplier: 0.5,
        defenseReduction: 5,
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
      stunnedTurnHealingFractions: [0, 0.5],
    });
    expect(mapped("rei-rato", "pressao-submundo")).toMatchObject({
      target: "enemies",
      effects: [{ kind: "stat", stat: "precision", amount: -20, percentage: true, turns: 3 }],
      selfEffects: [{ kind: "threat", turns: 3 }],
    });
    expect(mapped("bass", "batedor-carteiras")).toMatchObject({
      power: "physical",
      effects: [{ kind: "stat", stat: "defense", amount: -10, turns: 2 }],
    });
    expect(mapped("bass", "bomba-fumaca")).toMatchObject({
      target: "ally",
      targetMustHaveClass: "Ladino",
      heal: { stat: "attack", multiplier: 1.5 },
      effects: [{ kind: "hidden", turns: 1 }],
    });
    expect(mapped("bass", "fuga-tatica")).toMatchObject({
      target: "self",
      passTurn: true,
      selfEffects: [
        { kind: "hidden" },
        { kind: "stat", stat: "critRate", amount: 100, turns: 2 },
      ],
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
    state.queue = [enemy.id];
    state.queueIndex = 0;
    state.activeId = enemy.id;

    const curse = chooseEnemyAction(state, enemy);
    expect(curse).toMatchObject({ abilityId: "maldicao", targetId: player.id });
    applyAction(state, curse);
    expect(player.effects.some((effect) =>
      effect.kind === "healing-reduction" && effect.amount === 50,
    )).toBe(true);
    expect(player.effects.some((effect) =>
      effect.kind === "stat" && effect.stat === "attack" && effect.amount === -30,
    )).toBe(true);
    expect(player.effects.some((effect) =>
      effect.kind === "stat" && effect.stat === "precision" && effect.amount === -20,
    )).toBe(true);

    enemy.pa = 10;
    state.queue = [enemy.id];
    state.queueIndex = 0;
    state.activeId = enemy.id;
    const barrier = chooseEnemyAction(state, enemy);
    expect(barrier).toMatchObject({ abilityId: "barreira-magica" });
    applyAction(state, barrier);
    expect(enemy.effects.some((effect) => effect.kind === "imaginary-barrier" && effect.amount === 40)).toBe(true);
    expect(state.combatants[2]!.effects.some((effect) =>
      effect.kind === "imaginary-barrier" && effect.amount === 40,
    )).toBe(true);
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

  it("Rufus uses his support abilities before Sacred Bite", () => {
    const rufus = companions.find((character) => character.id === "rufus")!;
    const abilities = rufus.abilities
      .map((ability) => toCombatAbility(ability))
      .filter((ability) => ability !== null);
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
          speed: 5,
        },
        {
          id: "rufus",
          spriteId: "rufus",
          name: "Rufus",
          side: "b",
          maxHp: rufus.stats.hp,
          attack: rufus.stats.attack,
          imagination: rufus.stats.imagination,
          defense: rufus.stats.defense,
          speed: rufus.stats.speed,
          abilities,
        },
        {
          id: "ally",
          name: "Ally",
          side: "b",
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 2,
        },
      ],
    });
    const rufusState = state.combatants.find((combatant) => combatant.id === "rufus")!;
    rufusState.pa = 100;

    const aura = chooseEnemyAction(state, rufusState);
    expect(aura.abilityId).toBe("aura-inspiracao");
    state.activeId = rufusState.id;
    applyAction(state, aura);

    const guardian = chooseEnemyAction(state, rufusState);
    expect(guardian.abilityId).toBe("guardian-fiel");
    state.activeId = rufusState.id;
    applyAction(state, guardian);

    expect(chooseEnemyAction(state, rufusState).abilityId).toBe("mordida-sagrada");
  });

  it("Chirp gives PA to the strongest damage dealer and saves his heal for low health", () => {
    const chirp = companions.find((character) => character.id === "chirp")!;
    const abilities = chirp.abilities.flatMap((ability) => {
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
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 5,
        },
        {
          id: "chirp",
          spriteId: "chirp",
          name: chirp.name,
          side: "b",
          maxHp: chirp.stats.hp,
          attack: chirp.stats.attack,
          imagination: chirp.stats.imagination,
          defense: chirp.stats.defense,
          speed: chirp.stats.speed,
          abilities,
        },
        {
          id: "striker",
          name: "Striker",
          side: "b",
          maxHp: 100,
          attack: 40,
          imagination: 10,
          defense: 0,
          speed: 3,
          abilities: [{ id: "heavy-hit", name: "Heavy Hit", target: "enemy", power: "physical", multiplier: 3 }],
        },
        {
          id: "ally",
          name: "Ally",
          side: "b",
          maxHp: 100,
          attack: 20,
          imagination: 10,
          defense: 0,
          speed: 2,
          abilities: [{ id: "light-hit", name: "Light Hit", target: "enemy", power: "physical", multiplier: 1 }],
        },
      ],
    });
    const chirpState = state.combatants.find((combatant) => combatant.id === "chirp")!;
    const striker = state.combatants.find((combatant) => combatant.id === "striker")!;
    chirpState.pa = 100;
    striker.pa = 0;
    state.combatants.find((combatant) => combatant.id === "ally")!.pa = 0;

    expect(chooseEnemyAction(state, chirpState)).toMatchObject({
      abilityId: "melodia-acao",
      targetId: "striker",
    });

    striker.pa = 10;
    state.combatants.find((combatant) => combatant.id === "ally")!.pa = 10;
    expect(chooseEnemyAction(state, chirpState).abilityId).toBe("bico-rapido");

    striker.hp = 20;
    const healingAction = chooseEnemyAction(state, chirpState);
    expect(healingAction).toMatchObject({
      abilityId: "melodia-graca",
      targetId: "striker",
    });
    state.activeId = chirpState.id;
    applyAction(state, healingAction);
    expect(state.combatants.find((combatant) => combatant.id === "striker")!.hp).toBe(95);
  });

  it("Clare uses overhealing to empower the strongest ally", () => {
    const clare = companions.find((character) => character.id === "clare")!;
    const abilities = clare.abilities.flatMap((ability) => {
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
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 5,
        },
        {
          id: "clare",
          spriteId: "clare",
          name: clare.name,
          side: "b",
          maxHp: clare.stats.hp,
          attack: clare.stats.attack,
          imagination: clare.stats.imagination,
          defense: clare.stats.defense,
          speed: clare.stats.speed,
          abilities,
          passives: clare.abilities.filter((ability) => ability.kind === "passive").map((ability) => ability.id),
        },
        {
          id: "striker",
          name: "Striker",
          side: "b",
          maxHp: 100,
          attack: 40,
          imagination: 10,
          defense: 0,
          speed: 3,
          abilities: [{ id: "heavy-hit", name: "Heavy Hit", target: "enemy", power: "physical", multiplier: 3 }],
        },
        {
          id: "ally",
          name: "Ally",
          side: "b",
          maxHp: 100,
          attack: 20,
          imagination: 10,
          defense: 0,
          speed: 2,
          abilities: [{ id: "light-hit", name: "Light Hit", target: "enemy", power: "physical", multiplier: 1 }],
        },
      ],
    });
    const clareState = state.combatants.find((combatant) => combatant.id === "clare")!;
    clareState.pa = 100;

    const hymn = chooseEnemyAction(state, clareState);
    expect(hymn.abilityId).toBe("hino-protecao");
    state.activeId = clareState.id;
    applyAction(state, hymn);
    expect(state.combatants.find((combatant) => combatant.id === "striker")!.effects)
      .toContainEqual(expect.objectContaining({ kind: "stat", stat: "attack", sourceId: "fe-transbordante" }));

    expect(chooseEnemyAction(state, clareState)).toMatchObject({
      abilityId: "cancao-cura",
      targetId: "striker",
    });
  });

  it("Toby heals the most injured allies before using his attack", () => {
    const toby = companions.find((character) => character.id === "toby")!;
    const abilities = toby.abilities.flatMap((ability) => {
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
          maxHp: 100,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 5,
        },
        {
          id: "toby",
          spriteId: "toby",
          name: toby.name,
          side: "b",
          maxHp: toby.stats.hp,
          attack: toby.stats.attack,
          imagination: toby.stats.imagination,
          defense: toby.stats.defense,
          speed: toby.stats.speed,
          abilities,
        },
        {
          id: "striker",
          name: "Striker",
          side: "b",
          maxHp: 100,
          attack: 40,
          imagination: 10,
          defense: 0,
          speed: 3,
          abilities: [{ id: "heavy-hit", name: "Heavy Hit", target: "enemy", power: "physical", multiplier: 3 }],
        },
        {
          id: "ally",
          name: "Ally",
          side: "b",
          maxHp: 100,
          attack: 20,
          imagination: 10,
          defense: 0,
          speed: 2,
          abilities: [{ id: "light-hit", name: "Light Hit", target: "enemy", power: "physical", multiplier: 1 }],
        },
      ],
    });
    const tobyState = state.combatants.find((combatant) => combatant.id === "toby")!;
    const striker = state.combatants.find((combatant) => combatant.id === "striker")!;
    const ally = state.combatants.find((combatant) => combatant.id === "ally")!;
    tobyState.pa = 100;
    striker.hp = 30;
    ally.hp = 20;

    const firstHeal = chooseEnemyAction(state, tobyState);
    expect(firstHeal).toMatchObject({ abilityId: "latido-motivacional", targetId: "ally" });
    state.activeId = tobyState.id;
    applyAction(state, firstHeal);
    expect(ally.hp).toBe(80);

    const secondHeal = chooseEnemyAction(state, tobyState);
    expect(secondHeal).toMatchObject({ abilityId: "latido-motivacional", targetId: "striker" });
    state.activeId = tobyState.id;
    applyAction(state, secondHeal);
    expect(striker.hp).toBe(100);

    const thirdHeal = chooseEnemyAction(state, tobyState);
    expect(thirdHeal).toMatchObject({ abilityId: "latido-motivacional", targetId: "ally" });
    state.activeId = tobyState.id;
    applyAction(state, thirdHeal);
    expect(ally.hp).toBe(100);

    expect(chooseEnemyAction(state, tobyState).abilityId).toBe("avanco-rapido");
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

  it("nullifies marked imaginary damage to the Serpent while the AI avoids wasting an attack", () => {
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
    const serpent = state.combatants[0]!;
    const serpentHp = serpent.hp;
    applyAction(state, {
      combatantId: enemy.id,
      kind: "ability",
      abilityId: "imaginary",
      targetId: serpent.id,
    });
    expect(serpent.hp).toBe(serpentHp);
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
    state.activeId = enemy.id;

    expect(chooseEnemyAction(state, enemy)).toMatchObject({
      abilityId: "frasco-solvente",
      targetId: hero.id,
    });

    hero.effects.push({ id: "corrosion", kind: "corrosion" });
    state.activeId = enemy.id;
    expect(chooseEnemyAction(state, enemy)).toMatchObject({
      abilityId: "catalisador-instavel",
      targetId: hero.id,
    });

    hero.effects.push({ id: "instability", kind: "instability" });
    state.activeId = enemy.id;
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

    state.activeId = unstableRabbit.id;
    expect(chooseEnemyAction(state, unstableRabbit)).toMatchObject({
      abilityId: "catalisador-coelho",
      targetId: hero.id,
    });
    hero.effects.push({ id: "instability", kind: "instability" });
    state.activeId = unstableRabbit.id;
    expect(chooseEnemyAction(state, unstableRabbit)).toMatchObject({
      abilityId: "reacao-coelho",
      targetId: hero.id,
    });
    state.activeId = allySkunk.id;
    expect(chooseEnemyAction(state, allySkunk)).toMatchObject({
      abilityId: "frasco-gamba",
      targetId: hero.id,
    });
    hero.effects.push({ id: "corrosion", kind: "corrosion" });
    state.activeId = allySkunk.id;
    expect(chooseEnemyAction(state, allySkunk)).toMatchObject({
      abilityId: "neblina-toxica",
      targetId: hero.id,
    });
  });

  it("maps the requested Misty Skunk, rabbit, and dog abilities", () => {
    const ability = (enemyId: string, abilityId: string) => {
      const enemy = enemies.find((entry) => entry.id === enemyId)!;
      return toCombatAbility(enemy.abilities.find((entry) => entry.id === abilityId)!);
    };

    expect(enemies.find((entry) => entry.id === "gamba-nebuloso")?.abilities)
      .toContainEqual(expect.objectContaining({ id: "alquimia-avancada", kind: "passive" }));
    expect(ability("gamba-nebuloso", "neblina-toxica")).toMatchObject({
      target: "enemy",
      power: "imaginary",
      multiplier: 1,
      conditionalPAGain: { targetEffect: "corrosion", amount: 8 },
    });
    expect(ability("coelho-instavel", "reacao-coelho")).toMatchObject({
      multiplier: 1,
      conditionalAreaHit: {
        targetEffect: "instability",
        power: "imaginary",
        multiplier: 0.5,
        effects: [{ kind: "stun", turns: 1 }],
      },
    });
    expect(ability("coelho-domestico", "chute-duplo")).toMatchObject({
      power: "physical",
      multiplier: 0.5,
      hits: 2,
    });
    expect(ability("coelho-marcado", "chute-duplo-marcado")).toMatchObject({
      power: "physical",
      multiplier: 0.5,
      hits: 2,
    });
    expect(ability("coelho-domestico", "girassol-furia")).toMatchObject({
      target: "enemies",
      power: "physical",
      multiplier: 0.5,
      precisionDelta: -10,
    });
    expect(ability("cao-raivoso", "mordida-profunda-cao")).toMatchObject({
      effects: [{ kind: "bleed", chance: 0.5, turns: 1 }],
    });
    expect(ability("cao-marcado", "mordida-profunda-marcado")).toMatchObject({
      effects: [{ kind: "bleed", chance: 0.5, turns: 1 }],
    });
    expect(enemies.find((entry) => entry.id === "cao-raivoso")?.abilities)
      .not.toContainEqual(expect.objectContaining({ id: "furia-cao", kind: "passive" }));
    expect(ability("cao-marcado", "assumir-ameaca-cao")).toMatchObject({
      target: "self",
      selfDamageFraction: 0.25,
      selfEffects: [{ kind: "threat", turns: 3 }],
    });
    expect(ability("cao-raivoso", "furia-desesperada-cao")).toMatchObject({
      target: "self",
      selfDamageFraction: 0.25,
      selfEffects: [{ kind: "stat", stat: "attack", amount: 20, turns: 3 }],
    });
  });

  it("chooses the Domestic Rabbit's area attack when it can hit several opponents", () => {
    const rabbit = enemies.find((entry) => entry.id === "coelho-domestico")!;
    const abilities = rabbit.abilities.flatMap((entry) => {
      const mapped = toCombatAbility(entry);
      return mapped ? [mapped] : [];
    });
    const state = createBattle({
      seed: 11,
      combatants: [
        { id: "hero-1", side: "a", maxHp: 1000, attack: 10, imagination: 10, defense: 0, speed: 1 },
        { id: "hero-2", side: "a", maxHp: 1000, attack: 10, imagination: 10, defense: 0, speed: 1 },
        { id: "hero-3", side: "a", maxHp: 1000, attack: 10, imagination: 10, defense: 0, speed: 1 },
        {
          id: rabbit.id,
          side: "b",
          maxHp: rabbit.stats.hp,
          attack: rabbit.stats.attack,
          imagination: rabbit.stats.imagination,
          defense: rabbit.stats.defense,
          speed: rabbit.stats.speed,
          abilities,
        },
      ],
    });
    const actor = state.combatants[3]!;
    actor.pa = 100;
    state.activeId = actor.id;

    expect(chooseEnemyAction(state, actor).abilityId).toBe("girassol-furia");
  });

  it("grants the Misty Skunk PA on a corroded hit and lets the Unstable Rabbit explode in area", () => {
    const mistySkunk = enemies.find((entry) => entry.id === "gamba-nebuloso")!;
    const skunkAbilities = mistySkunk.abilities.flatMap((entry) => {
      const mapped = toCombatAbility(entry);
      return mapped ? [mapped] : [];
    });
    const skunkState = createBattle({
      seed: 3,
      combatants: [
        { id: "hero", side: "a", maxHp: 1000, attack: 10, imagination: 10, defense: 0, speed: 1 },
        {
          id: mistySkunk.id,
          side: "b",
          maxHp: mistySkunk.stats.hp,
          attack: mistySkunk.stats.attack,
          imagination: mistySkunk.stats.imagination,
          defense: mistySkunk.stats.defense,
          speed: mistySkunk.stats.speed,
          precision: 100,
          critRate: 0,
          abilities: skunkAbilities,
          passives: mistySkunk.abilities
            .filter((entry) => entry.kind === "passive")
            .map((entry) => entry.id),
        },
      ],
    });
    startRound(skunkState);
    const skunk = skunkState.combatants[1]!;
    skunk.pa = 20;
    skunkState.queue = [skunk.id];
    skunkState.queueIndex = 0;
    skunkState.activeId = skunk.id;
    skunkState.combatants[0]!.effects.push({ id: "corrosion", kind: "corrosion" });
    applyAction(skunkState, {
      combatantId: skunk.id,
      kind: "ability",
      abilityId: "neblina-toxica",
      targetId: "hero",
    });
    expect(skunk.pa).toBe(18);
    expect(skunkState.events.filter((event) =>
      event.type === "pa-gained" && event.sourceId === "neblina-toxica",
    )).toHaveLength(1);

    const unstableRabbit = enemies.find((entry) => entry.id === "coelho-instavel")!;
    const rabbitAbilities = unstableRabbit.abilities.flatMap((entry) => {
      const mapped = toCombatAbility(entry);
      return mapped ? [mapped] : [];
    });
    const rabbitState = createBattle({
      seed: 5,
      combatants: [
        { id: "marked", side: "a", maxHp: 1000, attack: 10, imagination: 10, defense: 0, speed: 1 },
        { id: "other", side: "a", maxHp: 1000, attack: 10, imagination: 10, defense: 0, speed: 1 },
        {
          id: unstableRabbit.id,
          side: "b",
          maxHp: unstableRabbit.stats.hp,
          attack: unstableRabbit.stats.attack,
          imagination: unstableRabbit.stats.imagination,
          defense: unstableRabbit.stats.defense,
          speed: unstableRabbit.stats.speed,
          precision: 100,
          critRate: 0,
          abilities: rabbitAbilities,
        },
      ],
    });
    startRound(rabbitState);
    const rabbit = rabbitState.combatants[2]!;
    rabbit.pa = 10;
    rabbitState.queue = [rabbit.id];
    rabbitState.queueIndex = 0;
    rabbitState.activeId = rabbit.id;
    rabbitState.combatants[0]!.effects.push({ id: "instability", kind: "instability" });
    applyAction(rabbitState, {
      combatantId: rabbit.id,
      kind: "ability",
      abilityId: "reacao-coelho",
      targetId: "marked",
    });
    expect(rabbitState.events.filter((event) =>
      event.type === "damage" && event.abilityId === "reacao-coelho",
    )).toHaveLength(3);
    expect(rabbitState.combatants[0]!.effects).toContainEqual(
      expect.objectContaining({ kind: "stun" }),
    );
    expect(rabbitState.combatants[1]!.hp).toBeLessThan(rabbitState.combatants[1]!.maxHp);
    expect(rabbitState.combatants[1]!.effects).not.toContainEqual(
      expect.objectContaining({ kind: "stun" }),
    );
  });

  it("uses each marked dog's HP-cost skill only when strategically useful", () => {
    const runDog = (dogId: string) => {
      const dog = enemies.find((entry) => entry.id === dogId)!;
      const abilities = dog.abilities.flatMap((entry) => {
        const mapped = toCombatAbility(entry);
        return mapped ? [mapped] : [];
      });
      const state = createBattle({
        seed: 7,
        combatants: [
          { id: "hero", side: "a", maxHp: 1000, attack: 10, imagination: 10, defense: 0, speed: 1 },
          {
            id: dog.id,
            side: "b",
            maxHp: dog.stats.hp,
            attack: dog.stats.attack,
            imagination: dog.stats.imagination,
            defense: dog.stats.defense,
            speed: dog.stats.speed,
            abilities,
            passives: dog.abilities
              .filter((entry) => entry.kind === "passive")
              .map((entry) => entry.id),
          },
        ],
      });
      startRound(state);
      const actor = state.combatants[1]!;
      actor.pa = 100;
      state.queue = [actor.id];
      state.queueIndex = 0;
      state.activeId = actor.id;
      return { state, actor };
    };

    const { state: markedState, actor: markedDog } = runDog("cao-marcado");
    expect(chooseEnemyAction(markedState, markedDog).abilityId).toBe("assumir-ameaca-cao");
    applyAction(markedState, {
      combatantId: markedDog.id,
      kind: "ability",
      abilityId: "assumir-ameaca-cao",
      targetId: markedDog.id,
    });
    expect(markedDog.hp).toBe(markedDog.maxHp * 0.75);
    expect(markedDog.effects).toContainEqual(expect.objectContaining({ kind: "threat", turnsLeft: 3 }));
    markedDog.pa = 100;
    markedState.queue = [markedDog.id];
    markedState.queueIndex = 0;
    markedState.activeId = markedDog.id;
    expect(chooseEnemyAction(markedState, markedDog).abilityId).toBe("mordida-profunda-marcado");

    const { state: rabidState, actor: rabidDog } = runDog("cao-raivoso");
    expect(chooseEnemyAction(rabidState, rabidDog).abilityId).toBe("furia-desesperada-cao");
    applyAction(rabidState, {
      combatantId: rabidDog.id,
      kind: "ability",
      abilityId: "furia-desesperada-cao",
      targetId: rabidDog.id,
    });
    expect(rabidDog.hp).toBe(rabidDog.maxHp * 0.75);
    expect(stat(rabidDog, "attack")).toBe(rabidDog.base.attack + 20);
    rabidDog.pa = 100;
    rabidState.queue = [rabidDog.id];
    rabidState.queueIndex = 0;
    rabidState.activeId = rabidDog.id;
    expect(chooseEnemyAction(rabidState, rabidDog).abilityId).toBe("mordida-profunda-cao");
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

  it("adds 10% or 15% bleed damage with two or three Adventurers", () => {
    for (const [adventurerCount, expectedBonus] of [[2, 10], [3, 15]] as const) {
      const adventurers = Array.from({ length: adventurerCount - 1 }, (_, index) => ({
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
          ...adventurers,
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
      const sophie = state.combatants[0]!;
      const enemy = state.combatants.at(-1)!;
      sophie.pa = 10;
      enemy.effects.push({ id: "existing-bleed", kind: "bleed", turnsLeft: 2 });
      state.queue = [sophie.id];
      state.activeId = sophie.id;

      applyAction(state, {
        combatantId: sophie.id,
        kind: "ability",
        abilityId: "bleed",
        targetId: enemy.id,
      });

      expect(enemy.effects.find((effect) => effect.kind === "bleed")?.amount).toBe(expectedBonus);
      enemy.pa = 10;
      state.queue = [enemy.id];
      state.queueIndex = 0;
      state.activeId = enemy.id;
      applyAction(state, { combatantId: enemy.id, kind: "pass" });

      const bleedDamage = state.events.find((event) =>
        event.type === "bleed-damage" && event.combatantId === enemy.id,
      );
      expect(Number(bleedDamage?.amount)).toBeCloseTo(500 * (0.05 + expectedBonus / 100));
    }
  });
});
