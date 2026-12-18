import { describe, expect, it } from "vitest";
import { buildEncounterCombatants } from "../apps/web/src/App.js";
import { battleEncounters, enemies } from "../packages/game-data/src/index.js";

describe("daily encounter modifiers", () => {
  it("does not accumulate stat multipliers across repeated battles", () => {
    const encounter = battleEncounters.find((candidate) => candidate.id === "trilha-dos-catadores")!;
    const opponent = enemies.find((candidate) => candidate.id === encounter.opponentIds[0])!;
    const multipliers = { hp: 1.5, attack: 1.4 };

    const firstBattle = buildEncounterCombatants(encounter, new Set(), multipliers);
    const secondBattle = buildEncounterCombatants(encounter, new Set(), multipliers);
    const ordinaryBattle = buildEncounterCombatants(encounter, new Set());

    expect(firstBattle[0]?.maxHp).toBe(Math.round(opponent.stats.hp * multipliers.hp));
    expect(firstBattle[0]?.attack).toBe(opponent.stats.attack * multipliers.attack);
    expect(secondBattle[0]?.maxHp).toBe(Math.round(opponent.stats.hp * multipliers.hp));
    expect(secondBattle[0]?.attack).toBe(opponent.stats.attack * multipliers.attack);
    expect(ordinaryBattle[0]?.maxHp).toBe(opponent.stats.hp);
    expect(ordinaryBattle[0]?.attack).toBe(opponent.stats.attack);
  });
});
