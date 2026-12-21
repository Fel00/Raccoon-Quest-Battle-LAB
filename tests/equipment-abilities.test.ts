import { describe, expect, it } from "vitest";
import {
  applyAction,
  buildTeamCombatants,
  createBattle,
  getProofSources,
  settleRound,
  startRound,
  stat,
  type CombatantSetup,
} from "../packages/combat-engine/src/index.js";
import { toEquipmentCombatAbility } from "../packages/combat-engine/src/catalogAdapter.js";
import { weapons } from "../packages/game-data/src/catalog.js";
import { createDefaultTeam } from "@raccoon/game-rules";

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
  it("scales critical chance with Proof and stacks with the Trash Knight wind-strike bonus", () => {
    const state = startRound(createBattle({
      seed: 1,
      startingProof: 2,
      combatants: [
        combatant("pip", "a", {
          spriteId: "pip-trash-knight",
          critRate: 0,
          passives: ["equipment-tridente-mare-lago"],
          abilities: [{
            id: "golpe-vento",
            name: "Golpe do vento cortante",
            target: "enemy",
            power: "physical",
            multiplier: 0.3,
            hits: 3,
            selfEffects: [{ kind: "stat", stat: "imagination", amount: 20, turns: 1 }],
          }],
        }),
        combatant("prophet", "b", {
          passives: ["profecia-fazenda"],
          defense: 0,
          maxHp: 1000,
        }),
      ],
    }));
    const pip = state.combatants.find(({ id }) => id === "pip")!;
    const prophet = state.combatants.find(({ id }) => id === "prophet")!;
    pip.pa = 10;
    state.queue = [pip.id];
    state.queueIndex = 0;
    state.activeId = pip.id;

    applyAction(state, {
      combatantId: pip.id,
      kind: "ability",
      abilityId: "golpe-vento",
      targetId: prophet.id,
    });

    expect(state.proof).toBe(2);
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "damage",
      attackerId: pip.id,
      targetId: prophet.id,
      critical: true,
    }));
    expect(pip.effects).toContainEqual(expect.objectContaining({
      kind: "stat",
      stat: "imagination",
      amount: 15,
      turnsLeft: 2,
    }));
    expect(pip.effects).toContainEqual(expect.objectContaining({
      kind: "stat",
      stat: "imagination",
      amount: 20,
      turnsLeft: 1,
    }));
    expect(stat(pip, "imagination")).toBe(65);
  });

  it("caps the Lake Guardian weapon's Proof-based critical chance bonus at 40 points", () => {
    const state = startRound(createBattle({
      seed: 35,
      startingProof: 20,
      combatants: [
        combatant("bearer", "a", {
          critRate: 0,
          passives: ["equipment-tridente-mare-lago"],
          abilities: [{
            id: "hit",
            name: "Ataque",
            target: "enemy",
            power: "physical",
            multiplier: 1,
          }],
        }),
        combatant("opponent", "b", { defense: 0 }),
      ],
    }));
    const bearer = state.combatants.find(({ id }) => id === "bearer")!;
    const opponent = state.combatants.find(({ id }) => id === "opponent")!;
    bearer.pa = 10;
    state.queue = [bearer.id];
    state.queueIndex = 0;
    state.activeId = bearer.id;

    applyAction(state, {
      combatantId: bearer.id,
      kind: "ability",
      abilityId: "hit",
      targetId: opponent.id,
    });

    expect(state.events).toContainEqual(expect.objectContaining({
      type: "damage",
      attackerId: bearer.id,
      targetId: opponent.id,
      critical: false,
    }));
  });

  it("does not count the Lake Guardian weapon as a source of Proof", () => {
    const state = createBattle({
      seed: 35,
      combatants: [
        combatant("bearer", "a", {
          passives: ["equipment-tridente-mare-lago"],
        }),
        combatant("opponent", "b"),
      ],
    });

    expect(getProofSources(state)).toHaveLength(0);
    for (let round = 0; round < 4; round += 1) startRound(state);
    expect(state.proof).toBe(0);
  });

  it("does not remove or expire Hidden when passing a turn", () => {
    const state = battleWith(
      combatant("sneaky", "a", {
        startingEffects: [{ kind: "hidden", turns: 1 }],
      }),
      combatant("opponent", "b"),
    );
    const sneaky = state.combatants.find((member) => member.id === "sneaky")!;
    sneaky.pa = 10;
    state.queue = [sneaky.id];
    state.queueIndex = 0;
    state.activeId = sneaky.id;

    applyAction(state, { combatantId: sneaky.id, kind: "pass" });

    expect(sneaky.effects).toContainEqual(expect.objectContaining({
      kind: "hidden",
      turnsLeft: 1,
    }));
  });

  it("keeps Pip's Supply Backpack buffs at +10 with the General's Beret, adding critical chance and healing", () => {
    const team = createDefaultTeam("Pip com Boina");
    team.members[0] = { characterId: "pip-adventure", hatId: "boina-vovo" };
    const pipSetup = buildTeamCombatants(team, "a", "team")
      .find((member) => member.spriteId === "pip-adventure")!;
    const targetSetup = combatant("target", "a", {
      maxHp: 500,
      hp: 100,
      attack: 20,
      defense: 20,
      imagination: 25,
      critRate: 10,
    });
    const state = startRound(createBattle({
      seed: 817,
      combatants: [pipSetup, targetSetup, combatant("opponent", "b")],
    }));
    const pip = state.combatants.find((member) => member.id === pipSetup.id)!;
    const target = state.combatants.find((member) => member.id === "target")!;
    const baseStats = {
      attack: stat(target, "attack"),
      defense: stat(target, "defense"),
      imagination: stat(target, "imagination"),
    };
    const expectedHealing = stat(pip, "imagination") * 2;
    pip.pa = 10;
    state.queue = [pip.id];
    state.queueIndex = 0;
    state.activeId = pip.id;

    applyAction(state, {
      combatantId: pip.id,
      kind: "ability",
      abilityId: "mochila-suprimentos",
      targetId: target.id,
    });

    expect(target.hp).toBe(100 + expectedHealing);
    expect(stat(target, "attack")).toBe(baseStats.attack + 10);
    expect(stat(target, "defense")).toBe(baseStats.defense + 10);
    expect(stat(target, "imagination")).toBe(baseStats.imagination + 10);
    expect(stat(target, "critRate")).toBe(50);
    expect(target.effects).toContainEqual(expect.objectContaining({
      kind: "stat",
      stat: "critRate",
      amount: 40,
      turnsLeft: 2,
    }));
  });

  it("does not keep the General's Beret bonuses after changing Pip's hat", () => {
    const team = createDefaultTeam("Pip sem Boina");
    team.members[0] = { characterId: "pip-adventure" };
    const pip = buildTeamCombatants(team, "a", "team")
      .find((member) => member.spriteId === "pip-adventure")!;
    const backpack = pip.abilities.find((ability) => ability.id === "mochila-suprimentos");

    expect(backpack?.effects?.filter((effect) => effect.kind === "stat").map((effect) => effect.amount))
      .toEqual([10, 10, 10]);
    expect(backpack?.heal).toBeUndefined();
  });

  it("makes the Elmo do Recruta de Ferro wearer immune until the end of their first turn", () => {
    const state = battleWith(
      combatant("wearer", "a", {
        maxHp: 1000,
        passives: ["equipment-caixa-papelao"],
      }),
      combatant("attacker", "b", {
        attack: 80,
        abilities: [{
          id: "hit",
          name: "Hit",
          target: "enemy",
          power: "physical",
          multiplier: 1,
          cannotMiss: true,
        }],
      }),
    );
    const wearer = state.combatants[0]!;
    const attacker = state.combatants[1]!;
    const initialHp = wearer.hp;

    expect(wearer.effects.some((effect) => effect.kind === "damage-immunity")).toBe(true);

    attacker.pa = 10;
    state.queue = [attacker.id];
    state.queueIndex = 0;
    state.activeId = attacker.id;
    applyAction(state, { combatantId: attacker.id, kind: "ability", abilityId: "hit", targetId: wearer.id });

    expect(wearer.hp).toBe(initialHp);
    expect(wearer.effects.some((effect) => effect.kind === "damage-immunity")).toBe(true);

    wearer.pa = 10;
    state.queue = [wearer.id];
    state.queueIndex = 0;
    state.activeId = wearer.id;
    applyAction(state, { combatantId: wearer.id, kind: "pass" });

    expect(wearer.effects.some((effect) => effect.kind === "damage-immunity")).toBe(false);

    attacker.pa = 10;
    state.queue = [attacker.id];
    state.queueIndex = 0;
    state.activeId = attacker.id;
    applyAction(state, { combatantId: attacker.id, kind: "ability", abilityId: "hit", targetId: wearer.id });

    expect(wearer.hp).toBeLessThan(initialHp);
  });

  it("reflects 50 damage when the Elmo do Rei do Alumínio wearer is critically hit", () => {
    const state = battleWith(
      combatant("attacker", "a", {
        critRate: 100,
        defense: 0,
        abilities: [{
          id: "hit",
          name: "Hit",
          target: "enemy",
          power: "physical",
          multiplier: 1,
          cannotMiss: true,
        }],
      }),
      combatant("wearer", "b", {
        defense: 0,
        passives: ["equipment-panela-pressao"],
      }),
    );
    const attacker = state.combatants[0]!;
    const wearer = state.combatants[1]!;

    attacker.pa = 10;
    state.queue = [attacker.id];
    state.queueIndex = 0;
    state.activeId = attacker.id;
    applyAction(state, { combatantId: attacker.id, kind: "ability", abilityId: "hit", targetId: wearer.id });

    expect(attacker.hp).toBe(450);
    expect(state.events.some((event) =>
      event.type === "damage"
      && event.abilityId === "equipment-panela-pressao"
      && event.amount === 50,
    )).toBe(true);
  });

  it("gives the Bandana do Foragido da Estrada 40% evasion against single-target and area attacks", () => {
    const runAttack = (seed: number, wearsBandana: boolean, target: "enemy" | "enemies") => {
      const state = startRound(createBattle({
        seed,
        combatants: [
          combatant("attacker", "a", {
            abilities: [{
              id: "hit",
              name: "Hit",
              target,
              power: "imaginary",
              multiplier: 1,
              cannotMiss: true,
            }],
          }),
          combatant("defender", "b", {
            maxHp: 1000,
            passives: wearsBandana ? ["equipment-lenco-pescoco"] : [],
          }),
        ],
      }));
      const attacker = state.combatants[0]!;
      attacker.pa = 10;
      state.queue = [attacker.id];
      state.queueIndex = 0;
      state.activeId = attacker.id;
      applyAction(state, {
        combatantId: attacker.id,
        kind: "ability",
        abilityId: "hit",
        ...(target === "enemy" ? { targetId: "defender" } : {}),
      });
      return state.events;
    };

    for (const target of ["enemy", "enemies"] as const) {
      const evasionCount = Array.from({ length: 500 }, (_, seed) => seed + 1)
        .filter((seed) => runAttack(seed, true, target)
          .some((event) => event.type === "attack-missed" && event.targetId === "defender"))
        .length;
      const evasionRate = evasionCount / 500;

      expect(evasionRate).toBeGreaterThanOrEqual(0.35);
      expect(evasionRate).toBeLessThanOrEqual(0.45);
    }
  });

  it("adds the Chapéu do Aprendiz de Magia Central's defense-ignoring damage", () => {
    const state = battleWith(
      combatant("wearer", "a", {
        imagination: 50,
        critRate: 0,
        passives: ["equipment-cone-transito"],
        abilities: [{
          id: "imaginary-hit",
          name: "Imaginary Hit",
          target: "enemy",
          power: "imaginary",
          multiplier: 1,
          cannotMiss: true,
        }],
      }),
      combatant("defender", "b", { defense: 1000 }),
    );
    const wearer = state.combatants[0]!;
    const defender = state.combatants[1]!;

    wearer.pa = 10;
    state.queue = [wearer.id];
    state.queueIndex = 0;
    state.activeId = wearer.id;
    applyAction(state, {
      combatantId: wearer.id,
      kind: "ability",
      abilityId: "imaginary-hit",
      targetId: defender.id,
    });

    expect(defender.hp).toBe(480);
  });

  it("grants imagination after support abilities and no longer enhances consumables with the Capuz do Alquimista", () => {
    const state = battleWith(
      combatant("wearer", "a", {
        hp: 200,
        passives: ["equipment-coador-pano"],
        items: [{ id: "healing-item", name: "Healing Item", charges: 1, target: "self", heal: { flat: 100 } }],
        abilities: [{
          id: "support",
          name: "Support",
          target: "self",
        }],
      }),
      combatant("opponent", "b"),
    );
    const wearer = state.combatants[0]!;

    wearer.pa = 10;
    state.queue = [wearer.id];
    state.queueIndex = 0;
    state.activeId = wearer.id;
    applyAction(state, { combatantId: wearer.id, kind: "item", itemId: "healing-item" });
    expect(wearer.hp).toBe(300);

    wearer.pa = 10;
    state.queue = [wearer.id];
    state.queueIndex = 0;
    state.activeId = wearer.id;
    applyAction(state, { combatantId: wearer.id, kind: "ability", abilityId: "support" });

    expect(stat(wearer, "imagination")).toBe(40);
    expect(wearer.effects.some((effect) =>
      effect.kind === "stat"
      && effect.stat === "imagination"
      && effect.amount === 10
      && effect.turnsLeft === 2,
    )).toBe(true);
  });

  it("increases imaginary damage and critical chance with the Cajado do Aprendiz Arcano", () => {
    const runImaginaryAttack = (seed: number, holdsStaff: boolean) => {
      const state = startRound(createBattle({
        seed,
        combatants: [
          combatant("attacker", "a", {
            imagination: 100,
            critRate: 0,
            passives: holdsStaff ? ["equipment-galho-retorcido"] : [],
            abilities: [{
              id: "imaginary-hit",
              name: "Imaginary Hit",
              target: "enemy",
              power: "imaginary",
              multiplier: 1,
              cannotMiss: true,
            }],
          }),
          combatant("defender", "b", { defense: 0 }),
        ],
      }));
      const attacker = state.combatants[0]!;
      attacker.pa = 10;
      state.queue = [attacker.id];
      state.queueIndex = 0;
      state.activeId = attacker.id;
      applyAction(state, {
        combatantId: attacker.id,
        kind: "ability",
        abilityId: "imaginary-hit",
        targetId: "defender",
      });
      return state.events.find((event) => event.type === "damage" && event.targetId === "defender");
    };

    const withStaff = Array.from({ length: 500 }, (_, seed) => runImaginaryAttack(seed + 1, true));
    const withoutStaff = Array.from({ length: 500 }, (_, seed) => runImaginaryAttack(seed + 1, false));
    expect(withStaff.some((event) => event?.critical)).toBe(true);
    expect(withoutStaff.every((event) => event?.critical === false)).toBe(true);
    expect(withStaff.some((event) =>
      typeof event?.amount === "number" && Math.abs(event.amount - 110) < 0.000001,
    )).toBe(true);
  });

  it("adds critical chance under Threat with the Elmo Vazado and ignores 20% defense with Rompe-Carapaças", () => {
    const runPhysicalAttack = (seed: number, holdsCrowbar: boolean) => {
      const state = startRound(createBattle({
        seed,
        combatants: [
          combatant("attacker", "a", {
            attack: 100,
            critRate: 0,
            passives: holdsCrowbar ? ["equipment-pe-cabra"] : [],
            abilities: [{
              id: "physical-hit",
              name: "Physical Hit",
              target: "enemy",
              power: "physical",
              multiplier: 1,
              cannotMiss: true,
            }],
          }),
          combatant("defender", "b", { defense: 100 }),
        ],
      }));
      const attacker = state.combatants[0]!;
      attacker.pa = 10;
      state.queue = [attacker.id];
      state.queueIndex = 0;
      state.activeId = attacker.id;
      applyAction(state, {
        combatantId: attacker.id,
        kind: "ability",
        abilityId: "physical-hit",
        targetId: "defender",
      });
      return state.events.find((event) => event.type === "damage" && event.targetId === "defender")?.amount;
    };

    expect(runPhysicalAttack(37, true)).toBeCloseTo(60);
    expect(runPhysicalAttack(37, false)).toBeCloseTo(50);

    const wearerState = createBattle({
      seed: 1,
      combatants: [
        combatant("wearer", "a", { passives: ["equipment-escorredor-macarrao"] }),
        combatant("opponent", "b"),
      ],
    });
    const wearer = wearerState.combatants[0]!;
    expect(stat(wearer, "critRate")).toBe(10);
    wearer.effects.push({ id: "threat", kind: "threat" });
    expect(stat(wearer, "critRate")).toBe(20);
  });

  it("adds imagination and PA to the Rapieira do Cavaleiro da Chuva active ability", () => {
    const ability = toEquipmentCombatAbility("guarda-chuva-velho", "Postura Defensiva");
    expect(ability).not.toBeNull();
    const state = battleWith(
      combatant("wearer", "a", { abilities: [ability!] }),
      combatant("opponent", "b"),
    );
    const wearer = state.combatants[0]!;
    wearer.pa = 20;
    state.queue = [wearer.id];
    state.queueIndex = 0;
    state.activeId = wearer.id;

    applyAction(state, { combatantId: wearer.id, kind: "ability", abilityId: ability!.id });

    expect(wearer.pa).toBe(15);
    expect(stat(wearer, "defense")).toBe(40);
    expect(stat(wearer, "imagination")).toBe(50);
    expect(weapons.find((weapon) => weapon.id === "guarda-chuva-velho")?.stats.attack).toBe(10);
  });

  it("increases the Arco Longo do Caçador Florestal's accuracy by 20 points", () => {
    const runAttack = (seed: number, holdsBow: boolean) => {
      const state = startRound(createBattle({
        seed,
        combatants: [
          combatant("attacker", "a", {
            precision: 70,
            passives: holdsBow ? ["equipment-estilingue-elastico"] : [],
            abilities: [{
              id: "hit",
              name: "Hit",
              target: "enemy",
              power: "physical",
              multiplier: 1,
            }],
          }),
          combatant("defender", "b", { defense: 0 }),
        ],
      }));
      const attacker = state.combatants[0]!;
      attacker.pa = 10;
      state.queue = [attacker.id];
      state.queueIndex = 0;
      state.activeId = attacker.id;
      applyAction(state, { combatantId: attacker.id, kind: "ability", abilityId: "hit", targetId: "defender" });
      return state.events;
    };

    const bowTurnsMissIntoHit = Array.from({ length: 500 }, (_, seed) => seed + 1).some((seed) => {
      const withBow = runAttack(seed, true);
      const withoutBow = runAttack(seed, false);
      return withBow.some((event) => event.type === "damage" && event.targetId === "defender")
        && withoutBow.some((event) => event.type === "attack-missed" && event.targetId === "defender");
    });

    expect(bowTurnsMissIntoHit).toBe(true);
  });

  it("adds speed and critical bonuses to Pip's melody and a speed-based area hit to Absurdo de Alto", () => {
    const state = startRound(createBattle({
      seed: 82,
      combatants: [
        combatant("pip", "a", {
          spriteId: "pip-melodies",
          speed: 4,
          imagination: 30,
          critRate: 0,
          passives: ["equipment-cartola-magico"],
          abilities: [
            {
              id: "melodia-criativa",
              name: "Melodia Criativa",
              target: "allies",
              effects: [{ kind: "stat", stat: "imagination", amount: 15, turns: 2 }],
            },
            {
              id: "absurdo-alto",
              name: "Absurdo de Alto",
              target: "enemies",
              power: "imaginary",
              multiplier: 1,
            },
          ],
        }),
        combatant("ally", "a", { speed: 2 }),
        combatant("enemy-one", "b", { defense: 0 }),
        combatant("enemy-two", "b", { defense: 0 }),
      ],
    }));
    const pip = state.combatants[0]!;
    const allies = state.combatants.filter((member) => member.side === "a");
    const enemies = state.combatants.filter((member) => member.side === "b");
    const useAbility = (abilityId: string) => {
      pip.pa = 10;
      state.queue = [pip.id];
      state.queueIndex = 0;
      state.activeId = pip.id;
      applyAction(state, { combatantId: pip.id, kind: "ability", abilityId });
    };

    useAbility("melodia-criativa");
    expect(allies.map((ally) => stat(ally, "speed"))).toEqual([6, 4]);
    expect(allies.every((ally) => ally.effects.some((effect) =>
      effect.kind === "stat"
      && effect.stat === "speed"
      && effect.amount === 2
      && effect.turnsLeft === 2,
    ))).toBe(true);
    expect(allies.every((ally) => !ally.effects.some((effect) =>
      effect.kind === "stat" && effect.stat === "critRate" && effect.amount === 20,
    ))).toBe(true);

    useAbility("absurdo-alto");
    for (const enemy of enemies) {
      const hits = state.events.filter((event) =>
        event.type === "damage"
        && event.attackerId === pip.id
        && event.targetId === enemy.id
        && event.abilityId === "absurdo-alto",
      );
      expect(hits.map((hit) => hit.amount).sort((left, right) => left - right)).toEqual([30, 45]);
    }
  });

  it("keeps the Cartola's ability bonuses exclusive to Pip", () => {
    const state = startRound(createBattle({
      seed: 82,
      combatants: [
        combatant("wearer", "a", {
          spriteId: "bartholomew",
          passives: ["equipment-cartola-magico"],
          abilities: [
            {
              id: "melodia-criativa",
              name: "Melodia Criativa",
              target: "allies",
              effects: [{ kind: "stat", stat: "imagination", amount: 15, turns: 2 }],
            },
            {
              id: "absurdo-alto",
              name: "Absurdo de Alto",
              target: "enemies",
              power: "imaginary",
              multiplier: 1,
            },
          ],
        }),
        combatant("ally", "a"),
        combatant("enemy", "b", { defense: 0 }),
      ],
    }));
    const wearer = state.combatants[0]!;
    const ally = state.combatants[1]!;
    const enemy = state.combatants[2]!;

    wearer.pa = 10;
    state.queue = [wearer.id];
    state.queueIndex = 0;
    state.activeId = wearer.id;
    applyAction(state, {
      combatantId: wearer.id,
      kind: "ability",
      abilityId: "melodia-criativa",
    });
    expect(stat(ally, "speed")).toBe(6);

    wearer.pa = 10;
    state.queue = [wearer.id];
    state.queueIndex = 0;
    state.activeId = wearer.id;
    applyAction(state, {
      combatantId: wearer.id,
      kind: "ability",
      abilityId: "absurdo-alto",
    });
    expect(state.events.filter((event) =>
      event.type === "damage"
      && event.attackerId === wearer.id
      && event.targetId === enemy.id
      && event.abilityId === "absurdo-alto",
    )).toHaveLength(1);
  });

  it("makes Pip's Quarantinary Helm reduce accuracy through Troca de Cena for two turns", () => {
    const state = battleWith(
      combatant("pip", "a", {
        spriteId: "pip-fool",
        passives: ["equipment-mascara-gas"],
        abilities: [
          {
            id: "roubo-taticas",
            name: "Roubo de Táticas",
            target: "any",
            copyTargetPassives: true,
          },
          {
            id: "troca-de-cena",
            name: "Troca de Cena",
            target: "enemy",
            effects: [{ kind: "scene-swap-tragedy" }],
          },
        ],
      }),
      combatant("enemy", "b", { precision: 100 }),
    );
    const pip = state.combatants[0]!;
    const enemy = state.combatants[1]!;
    const useAbility = (abilityId: string) => {
      pip.pa = 10;
      state.queue = [pip.id, enemy.id];
      state.queueIndex = 0;
      state.activeId = pip.id;
      applyAction(state, {
        combatantId: pip.id,
        kind: "ability",
        abilityId,
        targetId: enemy.id,
      });
    };

    useAbility("roubo-taticas");
    expect(enemy.effects.some((effect) => effect.sourceId === "equipment-mascara-gas")).toBe(false);

    useAbility("troca-de-cena");
    expect(stat(enemy, "precision")).toBe(70);
    expect(enemy.effects).toContainEqual(expect.objectContaining({
      kind: "stat",
      stat: "precision",
      amount: -30,
      percentage: true,
      turnsLeft: 2,
      sourceId: "equipment-mascara-gas",
    }));
  });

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

  it("grants the corruption visor PA bonus only once per action", () => {
    const state = startRound(createBattle({
      seed: 914,
      combatants: [
        combatant("wearer", "a", {
          passives: ["equipment-olhos-serpente"],
          critRate: 100,
          abilities: [{
            id: "area-hit",
            name: "Area Hit",
            target: "enemies",
            power: "physical",
            multiplier: 1,
          }],
        }),
        combatant("enemy-one", "b", { hp: 100 }),
        combatant("enemy-two", "b", { hp: 100 }),
      ],
    }));
    const wearer = state.combatants[0]!;
    wearer.pa = 10;
    state.activeId = wearer.id;
    state.queue = [wearer.id];
    state.queueIndex = 0;

    applyAction(state, {
      combatantId: wearer.id,
      kind: "ability",
      abilityId: "area-hit",
    });

    expect(wearer.pa).toBe(4);
    expect(state.events.filter((event) =>
      event.type === "pa-gained" && event.sourceId === "equipment-olhos-serpente",
    )).toHaveLength(1);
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

  it("lets Condenação consume all effects on its selected target, including the visor mark", () => {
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
    applyAction(state, {
      combatantId: serpent.id,
      kind: "ability",
      abilityId: "condenacao",
      targetId: wearer.id,
    });

    expect(wearer.effects).toHaveLength(0);
    expect(state.combatants[4]!.effects.some((effect) => effect.kind === "serpent-mark")).toBe(true);
  });

  it("heals 2% per removed status and caps Condenação at six 0.5x hits", () => {
    const state = startRound(createBattle({
      seed: 817,
      combatants: [
        combatant("serpent", "a", {
          hp: 100,
          maxHp: 1000,
          imagination: 50,
          critRate: 0,
          abilities: [{
            id: "condenacao",
            name: "Condenação",
            target: "enemy",
            power: "imaginary",
            multiplier: 0.5,
            condemnation: true,
            canTargetHidden: true,
          }],
        }),
        combatant("target", "b", { maxHp: 1000, defense: 0 }),
      ],
    }));
    const serpent = state.combatants[0]!;
    const target = state.combatants[1]!;
    target.effects = Array.from({ length: 8 }, (_, index) => ({
      id: `effect-${index}`,
      kind: "stat" as const,
      stat: "attack" as const,
      amount: 5,
    }));
    serpent.pa = 10;
    state.activeId = serpent.id;
    state.queue = [serpent.id];
    state.queueIndex = 0;

    applyAction(state, {
      combatantId: serpent.id,
      kind: "ability",
      abilityId: "condenacao",
      targetId: target.id,
    });

    expect(serpent.hp).toBe(260);
    expect(target.hp).toBe(850);
    expect(target.effects).toHaveLength(0);
    expect(state.events.filter((event) =>
      event.type === "damage" && event.abilityId === "condenacao" && event.targetId === target.id,
    )).toHaveLength(6);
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

  it("uses the Falso Soberano crown as Pip's hidden-state DPS specialization", () => {
    const team = createDefaultTeam("Pip Tiara");
    team.members[0] = { characterId: "pip-adventure", hatId: "coroa-fast-food" };
    const pipSetup = buildTeamCombatants(team, "a", "team")
      .find((member) => member.spriteId === "pip-adventure")!;
    const scratch = pipSetup.abilities?.find((ability) => ability.id === "arranhao-explorador");

    expect(scratch?.description).toContain("80%");
    expect(scratch?.selfEffects).toContainEqual(expect.objectContaining({
      kind: "hidden",
      chance: 0.8,
    }));
    expect(pipSetup.surviveLethalOnce).toBe(false);

    const state = startRound(createBattle({
      seed: 817,
      combatants: [pipSetup, combatant("enemy", "b", { maxHp: 5000, defense: 0 })],
    }));
    const pip = state.combatants.find((member) => member.id === pipSetup.id)!;
    pip.pa = 10;
    state.queue = [pip.id];
    state.queueIndex = 0;
    state.activeId = pip.id;

    applyAction(state, {
      combatantId: pip.id,
      kind: "ability",
      abilityId: "arranhao-explorador",
      targetId: "enemy",
    });

    expect(pip.effects).toContainEqual(expect.objectContaining({ kind: "hidden", turnsLeft: 1 }));
    expect(pip.pa).toBe(10);
    expect(pip.effects).toContainEqual(expect.objectContaining({
      kind: "stat",
      stat: "critRate",
      amount: 100,
      turnsLeft: 1,
      sourceId: "equipment-coroa-fast-food",
    }));
  });

  it("makes Pip's Winter Guardian Hood boost Alta Proteção damage without its common end-round passive", () => {
    const runWithHood = (wearsHood: boolean) => {
      const state = battleWith(
        combatant("pip-trash-knight", "a", {
          spriteId: "pip-trash-knight",
          attack: 100,
          passives: wearsHood ? ["equipment-gorro-la"] : [],
          abilities: [
            {
              id: "alta-protecao",
              name: "Alta proteção",
              target: "self",
              selfEffects: [{ kind: "imagination-defense", turns: 3 }],
            },
            { id: "hit", name: "Hit", target: "enemy", power: "physical", multiplier: 1 },
          ],
        }),
        combatant("enemy", "b", { defense: 0 }),
      );
      const pip = state.combatants[0]!;
      pip.pa = 10;
      state.queue = [pip.id];
      state.queueIndex = 0;
      state.activeId = pip.id;
      applyAction(state, { combatantId: pip.id, kind: "ability", abilityId: "alta-protecao", targetId: pip.id });

      pip.pa = 10;
      state.queue = [pip.id];
      state.queueIndex = 0;
      state.activeId = pip.id;
      applyAction(state, { combatantId: pip.id, kind: "ability", abilityId: "hit", targetId: "enemy" });
      return state;
    };

    const withoutHood = runWithHood(false);
    const withHood = runWithHood(true);
    const baseDamage = withoutHood.events.find((event) => event.type === "damage" && event.attackerId === "pip-trash-knight")!;
    const boostedDamage = withHood.events.find((event) => event.type === "damage" && event.attackerId === "pip-trash-knight")!;

    expect(boostedDamage.amount).toBe(baseDamage.amount * 1.5);

    const pipState = withHood.combatants[0]!;
    const commonWearer = combatant("common-wearer", "a", {
      hp: 100,
      passives: ["equipment-gorro-la"],
    });
    const roundState = startRound(createBattle({
      seed: 17,
      combatants: [
        combatant("pip-with-hood", "a", {
          spriteId: "pip-trash-knight",
          hp: 100,
          passives: ["equipment-gorro-la"],
        }),
        commonWearer,
        combatant("enemy", "b"),
      ],
    }));
    roundState.combatants[0]!.passedTurnThisRound = true;
    roundState.combatants[1]!.passedTurnThisRound = true;
    settleRound(roundState);
    expect(roundState.combatants[0]!.hp).toBe(100);
    expect(roundState.combatants[1]!.hp).toBe(140);
    expect(pipState.effects.some((effect) => effect.kind === "imagination-defense")).toBe(true);
  });

  it("adds +30 damage that ignores Defense with the Harvest Ronin's Straw Hat", () => {
    const runWithStrawHat = (wearsHat: boolean) => {
      const state = battleWith(
        combatant("wearer", "a", {
          attack: 100,
          passives: wearsHat ? ["equipment-chapeu-palha"] : [],
          abilities: [{ id: "hit", name: "Hit", target: "enemy", power: "physical", multiplier: 1 }],
        }),
        combatant("enemy", "b", { defense: 100 }),
      );
      const enemy = state.combatants[1]!;
      enemy.effects.push({ id: "bleed", kind: "bleed", turnsLeft: 2 });
      const wearer = state.combatants[0]!;
      wearer.pa = 10;
      state.queue = [wearer.id];
      state.queueIndex = 0;
      state.activeId = wearer.id;
      applyAction(state, { combatantId: wearer.id, kind: "ability", abilityId: "hit", targetId: enemy.id });
      return state.events.find((event) => event.type === "damage" && event.attackerId === wearer.id)!.amount;
    };

    expect(runWithStrawHat(true) - runWithStrawHat(false)).toBe(30);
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

  it("lets Louise survive a fatal hit once and remain immune through the end of her next turn", () => {
    const state = battleWith(
      combatant("louise", "a", {
        maxHp: 500,
        hp: 50,
        speed: 0,
        passives: ["rigido"],
      }),
      combatant("attacker", "b", {
        speed: 6,
        abilities: [{
          id: "finisher",
          name: "Finisher",
          target: "enemy",
          power: "physical",
          multiplier: 100,
          cannotMiss: true,
        }],
      }),
    );
    const louise = state.combatants.find((member) => member.id === "louise")!;
    const attacker = state.combatants.find((member) => member.id === "attacker")!;

    applyAction(state, {
      combatantId: attacker.id,
      kind: "ability",
      abilityId: "finisher",
      targetId: louise.id,
    });

    expect(louise.hp).toBe(100);
    expect(louise.alive).toBe(true);
    expect(louise.louiseLastStandUsed).toBe(true);
    expect(louise.effects).toContainEqual(expect.objectContaining({
      kind: "damage-immunity",
      turnsLeft: 1,
    }));
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "healed",
      targetId: louise.id,
      amount: 50,
    }));

    attacker.pa = 10;
    state.queue = [attacker.id];
    state.queueIndex = 0;
    state.activeId = attacker.id;
    applyAction(state, {
      combatantId: attacker.id,
      kind: "ability",
      abilityId: "finisher",
      targetId: louise.id,
    });
    expect(louise.hp).toBe(100);

    louise.pa = 10;
    state.queue = [louise.id];
    state.queueIndex = 0;
    state.activeId = louise.id;
    applyAction(state, { combatantId: louise.id, kind: "pass" });
    expect(louise.effects.some((effect) => effect.kind === "damage-immunity")).toBe(false);

    attacker.pa = 10;
    state.queue = [attacker.id];
    state.queueIndex = 0;
    state.activeId = attacker.id;
    applyAction(state, {
      combatantId: attacker.id,
      kind: "ability",
      abilityId: "finisher",
      targetId: louise.id,
    });
    expect(louise.alive).toBe(false);
  });

  it("triggers Louise's last stand before the fast-food crown on the same fatal hit", () => {
    const state = battleWith(
      combatant("louise", "a", {
        maxHp: 500,
        speed: 0,
        passives: ["rigido"],
        surviveLethalOnce: true,
      }),
      combatant("attacker", "b", {
        speed: 6,
        abilities: [{
          id: "finisher",
          name: "Finisher",
          target: "enemy",
          power: "physical",
          multiplier: 100,
          cannotMiss: true,
        }],
      }),
    );
    const louise = state.combatants.find((member) => member.id === "louise")!;
    const attacker = state.combatants.find((member) => member.id === "attacker")!;

    applyAction(state, {
      combatantId: attacker.id,
      kind: "ability",
      abilityId: "finisher",
      targetId: louise.id,
    });

    expect(louise.louiseLastStandUsed).toBe(true);
    expect(louise.surviveLethalUsed).toBe(true);
    expect(louise.hp).toBe(1);
    expect(louise.alive).toBe(true);
    expect(louise.effects).toContainEqual(expect.objectContaining({ kind: "damage-immunity" }));
    expect(louise.effects).toContainEqual(expect.objectContaining({
      kind: "hidden",
      roundsLeft: 1,
    }));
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
