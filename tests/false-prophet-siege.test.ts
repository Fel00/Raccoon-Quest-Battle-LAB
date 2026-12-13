import { describe, expect, it } from "vitest";
import { applyAction, createBattle, startRound } from "../packages/combat-engine/src/index.js";

describe("False Prophet siege ascensions", () => {
  it("adds one Proof stack each time the A3 Void Breath is used", () => {
    const state = startRound(createBattle({
      seed: 1,
      startingProof: 2,
      combatants: [
        {
          id: "prophet", name: "Falso Profeta", side: "b", maxHp: 666,
          attack: 10, imagination: 66, defense: 10, speed: 2,
          passives: ["siege-void-proof"],
          abilities: [{
            id: "sopro-vazio-chefe", name: "Sopro do Vazio", target: "enemy",
            power: "imaginary", multiplier: 0.5,
          }],
        },
        {
          id: "hero", name: "Herói", side: "a", maxHp: 1000,
          attack: 10, imagination: 10, defense: 0, speed: 1,
        },
      ],
    }));
    const prophet = state.combatants.find(({ id }) => id === "prophet")!;
    prophet.pa = 10;
    state.queue = [prophet.id];
    state.queueIndex = 0;
    state.activeId = prophet.id;

    applyAction(state, {
      combatantId: prophet.id,
      kind: "ability",
      abilityId: "sopro-vazio-chefe",
      targetId: "hero",
    });

    expect(state.proof).toBe(3);
    expect(state.events.filter((event) => event.type === "proof-increased")).toContainEqual(
      expect.objectContaining({ sourceId: "siege-void-proof", delta: 1 }),
    );
  });

  it("increases healing received by 20% for the A7 Prophet", () => {
    const state = startRound(createBattle({
      seed: 2,
      combatants: [
        {
          id: "healer", name: "Healer", side: "b", maxHp: 100,
          attack: 10, imagination: 10, defense: 0, speed: 2,
          abilities: [{ id: "heal", name: "Heal", target: "ally", heal: { flat: 100 } }],
        },
        {
          id: "prophet", name: "Falso Profeta", side: "b", maxHp: 200, hp: 50,
          attack: 10, imagination: 10, defense: 0, speed: 1,
          passives: ["siege-prophet-healing-bonus"],
        },
        {
          id: "enemy", name: "Enemy", side: "a", maxHp: 100,
          attack: 10, imagination: 10, defense: 0, speed: 0,
        },
      ],
    }));
    const healer = state.combatants.find(({ id }) => id === "healer")!;
    const prophet = state.combatants.find(({ id }) => id === "prophet")!;
    healer.pa = 10;
    state.queue = [healer.id];
    state.queueIndex = 0;
    state.activeId = healer.id;

    applyAction(state, {
      combatantId: healer.id,
      kind: "ability",
      abilityId: "heal",
      targetId: prophet.id,
    });

    expect(prophet.hp).toBe(170);
  });

  it("increases Fanatico da Colheita's damage by 50% for the A9", () => {
    const damageFromFanatic = (withBonus: boolean) => {
      const state = startRound(createBattle({
        seed: 3,
        combatants: [
          {
            id: "fanatic", spriteId: "fanatico-colheita", name: "Fanático da Colheita",
            side: "b", maxHp: 680, attack: 60, imagination: 24, defense: 66, speed: 2,
            critRate: 0,
            passives: withBonus ? ["siege-fanatic-damage"] : [],
            abilities: [{
              id: "hit", name: "Ataque", target: "enemy",
              power: "physical", multiplier: 1, cannotMiss: true,
            }],
          },
          {
            id: "hero", name: "Herói", side: "a", maxHp: 1000,
            attack: 10, imagination: 10, defense: 0, speed: 1,
          },
        ],
      }));
      const fanatic = state.combatants.find(({ id }) => id === "fanatic")!;
      const hero = state.combatants.find(({ id }) => id === "hero")!;
      fanatic.pa = 10;
      state.queue = [fanatic.id];
      state.queueIndex = 0;
      state.activeId = fanatic.id;

      applyAction(state, {
        combatantId: fanatic.id,
        kind: "ability",
        abilityId: "hit",
        targetId: hero.id,
      });

      return state.events.find((event) =>
        event.type === "damage" && event.attackerId === fanatic.id,
      )?.amount;
    };

    expect(damageFromFanatic(false)).toBe(60);
    expect(damageFromFanatic(true)).toBe(90);
  });
});
