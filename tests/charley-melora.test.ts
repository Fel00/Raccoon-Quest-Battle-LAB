import { describe, expect, it } from "vitest";
import {
  applyAction,
  chooseEnemyAction,
  createBattle,
  startRound,
  stat,
} from "../packages/combat-engine/src/index.js";
import { companions } from "../packages/game-data/src/index.js";
import { toCombatAbility } from "../packages/combat-engine/src/catalogAdapter.js";

function companionSetup(characterId: "charley" | "melora", id: string) {
  const character = companions.find((entry) => entry.id === characterId)!;
  return {
    id,
    spriteId: characterId,
    name: character.name,
    side: "a" as const,
    maxHp: character.stats.hp,
    attack: character.stats.attack,
    imagination: character.stats.imagination,
    defense: character.stats.defense,
    speed: character.stats.speed,
    precision: 100,
    critRate: 0,
    abilities: character.abilities.flatMap((ability) => {
      const mapped = toCombatAbility(ability);
      return mapped ? [mapped] : [];
    }),
    passives: character.abilities
      .filter((ability) => ability.kind === "passive")
      .map((ability) => ability.id),
  };
}

function activate(state: ReturnType<typeof createBattle>, combatantId: string): void {
  const combatant = state.combatants.find((entry) => entry.id === combatantId)!;
  combatant.pa = 10;
  state.queue = [combatantId];
  state.queueIndex = 0;
  state.activeId = combatantId;
}

describe("Charley and Melora", () => {
  it("places both companions between Clare and Skunk in the farm roster", () => {
    const ids = companions.map((character) => character.id);
    expect(ids.slice(ids.indexOf("clare"), ids.indexOf("skunk") + 1))
      .toEqual(["clare", "charley", "melora", "skunk"]);
  });

  it("preserves Charley's hidden depth while tunneling, then resets it on emergence", () => {
    const state = startRound(createBattle({
      seed: 11,
      combatants: [
        companionSetup("charley", "charley"),
        {
          id: "enemy",
          side: "b",
          maxHp: 5000,
          attack: 1,
          imagination: 1,
          defense: 0,
          speed: 1,
        },
      ],
    }));
    const charley = state.combatants.find((entry) => entry.id === "charley")!;
    const enemy = state.combatants.find((entry) => entry.id === "enemy")!;
    const startingHp = enemy.hp;

    expect(charley.charleyDepth).toBe(1);
    expect(charley.effects.some((effect) => effect.kind === "hidden")).toBe(true);

    activate(state, "charley");
    applyAction(state, {
      combatantId: "charley",
      kind: "ability",
      abilityId: "cavar-tunel",
    });
    expect(enemy.hp).toBe(startingHp);
    expect(charley.charleyDepth).toBe(2);
    expect(charley.effects.some((effect) => effect.kind === "hidden")).toBe(true);
    expect(stat(charley, "defense")).toBe(charley.base.defense + 10);
    expect(charley.effects.find((effect) =>
      effect.kind === "stat" && effect.stat === "defense" && effect.sourceId === "cavar-tunel",
    )?.turnsLeft).toBe(4);

    activate(state, "charley");
    applyAction(state, {
      combatantId: "charley",
      kind: "ability",
      abilityId: "emergir",
      targetId: "enemy",
    });
    expect(state.events.filter((event) =>
      event.type === "damage" && event.attackerId === "charley" && event.abilityId === "emergir",
    )).toHaveLength(2);
    expect(charley.charleyDepth).toBe(0);
    expect(charley.effects.some((effect) => effect.kind === "hidden")).toBe(false);
  });

  it("auto-targets Charley while tunneling and caps the four-turn defense stacks at four", () => {
    const state = startRound(createBattle({
      seed: 15,
      combatants: [
        { ...companionSetup("charley", "charley"), side: "b" as const },
        {
          id: "enemy",
          side: "a",
          maxHp: 5000,
          attack: 1,
          imagination: 1,
          defense: 0,
          speed: 1,
        },
      ],
    }));
    const charley = state.combatants.find((entry) => entry.id === "charley")!;
    const enemy = state.combatants.find((entry) => entry.id === "enemy")!;
    const startingHp = enemy.hp;

    activate(state, "charley");
    const action = chooseEnemyAction(state, charley);
    expect(action).toMatchObject({
      abilityId: "cavar-tunel",
      targetId: "charley",
    });
    applyAction(state, action);

    for (let use = 1; use < 4; use += 1) {
      activate(state, "charley");
      applyAction(state, {
        combatantId: "charley",
        kind: "ability",
        abilityId: "cavar-tunel",
      });
    }

    const defenseStacks = () => charley.effects.filter((effect) =>
      effect.kind === "stat" && effect.stat === "defense" && effect.sourceId === "cavar-tunel",
    );
    expect(defenseStacks()).toHaveLength(4);
    expect(defenseStacks().every((effect) => effect.turnsLeft !== undefined && effect.turnsLeft > 0)).toBe(true);
    expect(defenseStacks().reduce((total, effect) => total + (effect.amount ?? 0), 0)).toBe(40);
    expect(stat(charley, "defense")).toBe(charley.base.defense + 40);
    expect(enemy.hp).toBe(startingHp);

    activate(state, "charley");
    applyAction(state, {
      combatantId: "charley",
      kind: "ability",
      abilityId: "cavar-tunel",
    });
    expect(defenseStacks()).toHaveLength(3);
    expect(stat(charley, "defense")).toBe(charley.base.defense + 30);
  });

  it("lets Emergir target past Ameaça and makes Charley's AI choose an unthreatened target", () => {
    const state = startRound(createBattle({
      seed: 11,
      combatants: [
        {
          ...companionSetup("charley", "charley"),
          side: "b" as const,
        },
        {
          id: "unthreatened",
          side: "a",
          maxHp: 5000,
          attack: 1,
          imagination: 1,
          defense: 0,
          speed: 1,
        },
        {
          id: "threatened",
          side: "a",
          maxHp: 5000,
          attack: 1,
          imagination: 1,
          defense: 0,
          speed: 1,
          startingEffects: [{ kind: "threat" }],
        },
      ],
    }));
    const charley = state.combatants.find((entry) => entry.id === "charley")!;
    charley.effects = charley.effects.filter((effect) => effect.kind !== "hidden");
    charley.charleyDepth = 2;
    state.rng = 1;
    activate(state, "charley");

    const action = chooseEnemyAction(state, charley);
    expect(action).toMatchObject({
      abilityId: "emergir",
      targetId: "unthreatened",
    });
    applyAction(state, action);
    expect(state.events.some((event) =>
      event.type === "damage" && event.attackerId === "charley" && event.targetId === "unthreatened",
    )).toBe(true);
  });

  it("lets the hive summon swarms automatically and keeps the Sting Mark unique", () => {
    const state = startRound(createBattle({
      seed: 13,
      combatants: [
        companionSetup("melora", "melora-one"),
        { ...companionSetup("melora", "melora-two"), side: "a" as const },
        {
          id: "enemy",
          side: "b",
          maxHp: 10000,
          attack: 1,
          imagination: 1,
          defense: 0,
          speed: 1,
        },
        {
          id: "enemy-low-hp",
          side: "b",
          maxHp: 1000,
          attack: 1,
          imagination: 1,
          defense: 0,
          speed: 1,
        },
      ],
    }));

    activate(state, "melora-one");
    applyAction(state, { combatantId: "melora-one", kind: "ability", abilityId: "conjurar-colmeia" });
    let living = state.combatants.filter((entry) => entry.alive && entry.side === "a");
    expect(living.filter((entry) => entry.spriteId === "colmeia-real")).toHaveLength(1);
    expect(living.filter((entry) =>
      entry.spriteId === "enxame-operarios" || entry.spriteId === "enxame-zangoes",
    )).toHaveLength(0);
    activate(state, "melora-two");
    expect(() => applyAction(state, {
      combatantId: "melora-two",
      kind: "ability",
      abilityId: "conjurar-colmeia",
    })).toThrow();

    const hive = state.combatants.find((entry) => entry.spriteId === "colmeia-real")!;
    const actWithHive = () => {
      activate(state, hive.id);
      const action = chooseEnemyAction(state, hive);
      expect(action.abilityId).toBe("gerar-polen");
      applyAction(state, action);
    };
    actWithHive();
    expect(state.combatants.find((entry) => entry.id === "melora-one")?.meloraPollen).toBe(2);
    actWithHive();
    living = state.combatants.filter((entry) => entry.alive && entry.side === "a");
    expect(living.filter((entry) => entry.spriteId === "enxame-operarios")).toHaveLength(1);
    expect(living.filter((entry) => entry.spriteId === "enxame-zangoes")).toHaveLength(1);
    expect(state.combatants.find((entry) => entry.id === "melora-one")?.meloraPollen).toBe(0);

    state.combatants.find((entry) => entry.id === "melora-one")!.meloraPollen = 1;
    actWithHive();
    living = state.combatants.filter((entry) => entry.alive && entry.side === "a");
    expect(living.filter((entry) => entry.spriteId === "enxame-operarios")).toHaveLength(2);
    expect(living.filter((entry) => entry.spriteId === "enxame-zangoes")).toHaveLength(1);
    expect(state.combatants.find((entry) => entry.id === "melora-one")?.meloraPollen).toBe(0);

    state.combatants.find((entry) => entry.id === "melora-one")!.meloraPollen = 1;
    actWithHive();
    living = state.combatants.filter((entry) => entry.alive && entry.side === "a");
    expect(living.filter((entry) => entry.spriteId === "enxame-operarios")).toHaveLength(2);
    expect(living.filter((entry) => entry.spriteId === "enxame-zangoes")).toHaveLength(2);
    expect(state.combatants.find((entry) => entry.id === "melora-one")?.meloraPollen).toBe(0);

    actWithHive();
    expect(state.combatants.find((entry) => entry.id === "melora-one")?.meloraPollen).toBe(2);

    const firstMeloraDrones = living.filter((entry) =>
      entry.spriteId === "enxame-zangoes" && entry.summonOwnerId === "melora-one",
    );
    expect(firstMeloraDrones).toHaveLength(2);
    activate(state, firstMeloraDrones[0]!.id);
    expect(chooseEnemyAction(state, firstMeloraDrones[0]!).targetId).toBe("enemy-low-hp");

    activate(state, "melora-one");
    applyAction(state, {
      combatantId: "melora-one",
      kind: "ability",
      abilityId: "lanca-da-rainha",
      targetId: "enemy",
    });
    expect(state.combatants.find((entry) => entry.id === "enemy")?.effects)
      .toContainEqual(expect.objectContaining({ kind: "ferron-mark" }));
    expect(state.events.filter((event) =>
      event.type === "damage" && event.attackerId === "melora-one" && event.abilityId === "lanca-da-rainha",
    )).toHaveLength(3);
    expect(state.combatants.find((entry) => entry.id === "melora-one")?.meloraPollen).toBe(0);
    activate(state, firstMeloraDrones[0]!.id);
    expect(chooseEnemyAction(state, firstMeloraDrones[0]!).targetId).toBe("enemy");

    activate(state, "melora-one");
    applyAction(state, {
      combatantId: "melora-one",
      kind: "ability",
      abilityId: "lanca-da-rainha",
      targetId: "enemy-low-hp",
    });
    expect(state.combatants.find((entry) => entry.id === "enemy")?.effects)
      .not.toContainEqual(expect.objectContaining({ kind: "ferron-mark" }));
    expect(state.combatants.find((entry) => entry.id === "enemy-low-hp")?.effects)
      .toContainEqual(expect.objectContaining({ kind: "ferron-mark" }));
    expect(state.combatants.find((entry) => entry.id === "melora-two")?.meloraPollen).toBe(0);

    const appliedMarkEvents = state.events.filter((event) =>
      event.type === "effect-applied" && event.effect === "ferron-mark",
    ).length;
    activate(state, "melora-one");
    applyAction(state, {
      combatantId: "melora-one",
      kind: "ability",
      abilityId: "lanca-da-rainha",
      targetId: "enemy-low-hp",
    });
    expect(state.events.filter((event) =>
      event.type === "effect-applied" && event.effect === "ferron-mark",
    )).toHaveLength(appliedMarkEvents);
  });
});
