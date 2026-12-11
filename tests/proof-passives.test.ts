import { describe, expect, it } from "vitest";
import { createBattle, startRound, stat } from "../packages/combat-engine/src/index.js";

describe("shared proof passives", () => {
  it("cycles the harvest fanatic and alternates the milk acolyte's penalty", () => {
    const state = createBattle({
      seed: 8,
      combatants: [
        {
          id: "fanatic",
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
    expect(state.combatants[0]!.hp).toBe(100);
    expect(stat(state.combatants[0]!, "attack")).toBe(20);
    expect(stat(state.combatants[0]!, "defense")).toBe(5);
    expect(stat(state.combatants[1]!, "attack")).toBe(-3);
    expect(stat(state.combatants[1]!, "imagination")).toBe(10);

    startRound(state);

    expect(state.proof).toBe(6);
    expect(stat(state.combatants[0]!, "attack")).toBe(25);
    expect(stat(state.combatants[0]!, "defense")).toBe(10);
    expect(stat(state.combatants[1]!, "attack")).toBe(10);
    expect(stat(state.combatants[1]!, "imagination")).toBe(-3);
  });
});
