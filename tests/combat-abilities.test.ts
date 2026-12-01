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
      effects: [{ kind: "bleed", turns: 3 }],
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
      targetId: "ally",
    });

    ally.effects.push({ id: "ally-mark", kind: "serpent-mark", turnsLeft: 4 });
    hero.effects.push({ id: "hero-mark", kind: "serpent-mark", turnsLeft: 4 });
    const kissAction = chooseEnemyAction(state, boss);
    expect(kissAction).toMatchObject({
      abilityId: "beijo-chefe",
      targetId: "hero",
    });
    const heroHp = hero.hp;
    boss.pa = 10;
    state.queue = [boss.id];
    state.queueIndex = 0;
    state.activeId = boss.id;
    applyAction(state, kissAction);
    expect(hero.hp).toBeLessThan(heroHp);

    ally.effects = ally.effects.filter((effect) => effect.kind !== "serpent-mark");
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

    expect(beast.stats.attack).toBe(60);
    expect(beastBoss.stats.attack).toBe(60);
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
});
