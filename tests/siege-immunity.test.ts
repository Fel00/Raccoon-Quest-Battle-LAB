import { describe, expect, it } from "vitest";
import { applyAction, createBattle, startRound } from "../packages/combat-engine/src/index.js";

describe("siege ascension immunities", () => {
  it("allows bleed while preserving stun immunity for the Patriarch at ascension 9", () => {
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
          speed: 10,
          abilities: [{
            id: "apply-statuses",
            name: "Apply statuses",
            target: "enemy",
            power: "physical",
            multiplier: 1,
            effects: [{ kind: "bleed", turns: 2 }, { kind: "stun", turns: 1 }],
          }],
        },
        {
          id: "patriarch",
          spriteId: "castor-patriarca",
          name: "Castor Patriarca",
          side: "b",
          maxHp: 1000,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
          passives: ["siege-stun-immunity"],
          abilities: [],
        },
      ],
    });
    startRound(state);

    applyAction(state, {
      combatantId: "hero",
      kind: "ability",
      abilityId: "apply-statuses",
      targetId: "patriarch",
    });

    const patriarch = state.combatants.find((combatant) => combatant.id === "patriarch")!;
    expect(patriarch.effects.some((effect) => effect.kind === "bleed")).toBe(true);
    expect(patriarch.effects.some((effect) => effect.kind === "stun")).toBe(false);
  });
});
