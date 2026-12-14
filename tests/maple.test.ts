import { describe, expect, it } from "vitest";
import {
  chooseEnemyAction,
  createBattle,
  startRound,
  stat,
  type AbilityDef,
  type CombatantSetup,
} from "../packages/combat-engine/src/index.js";

const mapleAbilities: AbilityDef[] = [
  {
    id: "maple-esconder",
    name: "Sumir nas Copas",
    target: "self",
    passTurn: true,
    selfEffects: [{ kind: "hidden", turns: 1 }],
  },
  {
    id: "maple-golpe-sorrateiro",
    name: "Golpe Sorrateiro",
    target: "enemy",
    power: "physical",
    multiplier: 1.5,
  },
];

function combatant(overrides: Partial<CombatantSetup> & Pick<CombatantSetup, "id" | "side">): CombatantSetup {
  return {
    name: overrides.id,
    maxHp: 500,
    attack: 30,
    imagination: 25,
    defense: 20,
    speed: 3,
    ...overrides,
  };
}

describe("Maple the squirrel miniboss", () => {
  it("starts hidden and grants +55 Attack and Imagination to allied squirrels", () => {
    const state = createBattle({
      seed: 12,
      combatants: [
        combatant({
          id: "maple",
          side: "b",
          spriteId: "maple",
          passives: ["maple-bully"],
          abilities: mapleAbilities,
          attack: 70,
          imagination: 45,
        }),
        combatant({
          id: "esquilo-coletor",
          side: "b",
          spriteId: "esquilo-coletor",
          attack: 64,
          imagination: 15,
        }),
        combatant({ id: "ally", side: "b" }),
        combatant({ id: "hero", side: "a" }),
      ],
    });

    expect(state.combatants[0]!.effects).toContainEqual(expect.objectContaining({ kind: "hidden" }));
    expect(stat(state.combatants[0]!, "attack")).toBe(125);
    expect(stat(state.combatants[0]!, "imagination")).toBe(100);
    expect(stat(state.combatants[1]!, "attack")).toBe(119);
    expect(stat(state.combatants[1]!, "imagination")).toBe(70);
    expect(stat(state.combatants[2]!, "attack")).toBe(30);
    expect(stat(state.combatants[2]!, "imagination")).toBe(25);
  });

  it("uses her concealment ability when visible and able to re-hide", () => {
    const state = startRound(createBattle({
      seed: 13,
      combatants: [
        combatant({
          id: "maple",
          side: "b",
          spriteId: "maple",
          passives: ["maple-bully"],
          abilities: mapleAbilities,
        }),
        combatant({ id: "hero", side: "a" }),
      ],
    }));
    const maple = state.combatants[0]!;
    maple.effects = maple.effects.filter((effect) => effect.kind !== "hidden");

    expect(chooseEnemyAction(state, maple)).toMatchObject({
      combatantId: "maple",
      kind: "ability",
      abilityId: "maple-esconder",
      targetId: "maple",
    });
  });
});
