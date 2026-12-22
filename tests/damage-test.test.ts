import { describe, expect, it } from "vitest";
import { applyAction, createBattle, previewNextTurns, startRound, stat } from "../packages/combat-engine/src/index.js";
import {
  formatDamageTestValue,
  summarizeDamageTest,
  trainingDummyId,
  trainingDummyMaxHp,
} from "../apps/web/src/damageTest.js";

describe("damage test statistics", () => {
  it("counts only effective HP damage and closes the final round on defeat", () => {
    const battle = {
      phase: "ended" as const,
      events: [
        { type: "round-started", round: 1 },
        { type: "damage", targetId: trainingDummyId, amount: 2_500 },
        { type: "damage", targetId: "other", amount: 5_000 },
        { type: "round-ended", round: 1 },
        { type: "round-started", round: 2 },
        { type: "damage", targetId: trainingDummyId, amount: 9_000 },
      ],
    };

    expect(summarizeDamageTest(battle)).toEqual({
      totalDamage: trainingDummyMaxHp,
      completedRounds: [
        { round: 1, damage: 2_500 },
        { round: 2, damage: 7_500 },
      ],
      currentRoundDamage: 0,
      averageDamage: 5_000,
    });
    expect(formatDamageTestValue(7_500)).toBe("7.500");
  });

  it("keeps the active round provisional and the average based on completed rounds", () => {
    const summary = summarizeDamageTest({
      phase: "awaiting",
      events: [
        { type: "round-started", round: 1 },
        { type: "damage", targetId: trainingDummyId, amount: 2_000 },
        { type: "round-ended", round: 1 },
        { type: "round-started", round: 2 },
        { type: "damage", targetId: trainingDummyId, amount: 1_000 },
      ],
    });

    expect(summary).toEqual({
      totalDamage: 3_000,
      completedRounds: [{ round: 1, damage: 2_000 }],
      currentRoundDamage: 1_000,
      averageDamage: 2_000,
    });
  });

  it("gives the training dummy 50 defense and one pass turn each round", () => {
    const state = startRound(createBattle({
      seed: 7,
      combatants: [
        {
          id: "player",
          side: "a",
          maxHp: 500,
          attack: 20,
          imagination: 20,
          defense: 20,
          speed: 6,
        },
        {
          id: trainingDummyId,
          spriteId: trainingDummyId,
          name: "Boneco de Treinamento",
          side: "b",
          maxHp: trainingDummyMaxHp,
          attack: 0,
          imagination: 0,
          defense: 50,
          speed: 0,
          abilities: [],
          startingEffects: [{ kind: "stat", stat: "attack", amount: -30, turns: 1 }],
        },
      ],
    }));

    const dummy = state.combatants.find((combatant) => combatant.id === trainingDummyId)!;
    expect(stat(dummy, "defense")).toBe(50);
    expect(state.queue.filter((combatantId) => combatantId === trainingDummyId)).toHaveLength(1);
    expect(dummy.pa).toBe(10);
    while (state.activeId && state.activeId !== trainingDummyId) {
      applyAction(state, { combatantId: state.activeId, kind: "pass" });
    }
    expect(state.activeId).toBe(trainingDummyId);

    applyAction(state, { combatantId: trainingDummyId, kind: "pass" });
    expect(dummy.effects).toHaveLength(0);

    const nextRound = startRound(state);
    expect(nextRound.round).toBe(2);
    expect(nextRound.queue.filter((combatantId) => combatantId === trainingDummyId)).toHaveLength(1);
    expect(previewNextTurns(nextRound, 8).filter(
      (turn) => turn.combatantId === trainingDummyId,
    ).map((turn) => turn.round)).toEqual([2, 3, 4, 5]);
  });

  it("shows a neutral average before the first completed round", () => {
    expect(summarizeDamageTest({ phase: "awaiting", events: [] }).averageDamage).toBeNull();
  });
});
