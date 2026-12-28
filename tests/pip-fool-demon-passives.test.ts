import { describe, expect, it } from "vitest";
import { applyAction, createBattle } from "../packages/combat-engine/src/index.js";

function copyTargetPassives(
  targetClass: string,
  passives: string[],
  targetBorrowedPassives: string[] = [],
) {
  const state = createBattle({
    seed: 1,
    combatants: [
      {
        id: "pip",
        spriteId: "pip-fool",
        name: "Pip (The Fool)",
        side: "a",
        maxHp: 600,
        attack: 40,
        imagination: 50,
        defense: 25,
        speed: 3,
        abilities: [{
          id: "roubo-taticas",
          name: "Roubo de táticas",
          target: "any",
          copyTargetPassives: true,
        }],
      },
      {
        id: "target",
        name: "Target",
        side: "b",
        combatClass: targetClass,
        maxHp: 100,
        attack: 10,
        imagination: 10,
        defense: 0,
        speed: 1,
        passives,
      },
    ],
  });
  state.combatants[1]!.borrowedPassives = targetBorrowedPassives;
  state.combatants[0]!.pa = 10;
  state.queue = ["pip"];
  state.queueIndex = 0;
  state.activeId = "pip";

  applyAction(state, {
    combatantId: "pip",
    kind: "ability",
    abilityId: "roubo-taticas",
    targetId: "target",
  });

  return state.combatants[0]!.borrowedPassives;
}

describe("Pip Fool's Roubo de Táticas", () => {
  it("does not copy any passives from Demônios", () => {
    expect(copyTargetPassives("Demônio", ["sangue-deus", "competicao-dominio-profeta"])).toEqual([]);
  });

  it("continues copying passives from non-Demon targets", () => {
    expect(copyTargetPassives("Bardo", ["inventando-regras"])).toEqual(["inventando-regras"]);
  });

  it("copies natural passives but excludes equipment and previously borrowed passives", () => {
    expect(copyTargetPassives(
      "Mago",
      ["inventando-regras", "equipment-chapeu-fantasia"],
      ["passiva-roubada", "equipment-galho-retorcido"],
    )).toEqual(["inventando-regras"]);
  });
});
