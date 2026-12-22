import type { BattleState } from "@raccoon/combat-engine";

export const trainingDummyId = "boneco-treinamento";
export const trainingDummyMaxHp = 10_000;

export type DamageTestRound = {
  round: number;
  damage: number;
};

export type DamageTestSummary = {
  totalDamage: number;
  completedRounds: DamageTestRound[];
  currentRoundDamage: number;
  averageDamage: number | null;
};

export function summarizeDamageTest(
  battle: Pick<BattleState, "events" | "phase">,
  targetId = trainingDummyId,
  targetMaxHp = trainingDummyMaxHp,
): DamageTestSummary {
  let remainingHp = targetMaxHp;
  let currentRound = 0;
  let currentRoundDamage = 0;
  let currentRoundRecorded = false;
  let totalDamage = 0;
  const completedRounds: DamageTestRound[] = [];

  for (const event of battle.events) {
    if (event.type === "round-started") {
      currentRound = typeof event.round === "number" ? event.round : currentRound + 1;
      currentRoundDamage = 0;
      currentRoundRecorded = false;
      continue;
    }

    if (event.type === "damage" && event.targetId === targetId && typeof event.amount === "number") {
      const appliedDamage = Math.min(remainingHp, Math.max(0, event.amount));
      remainingHp -= appliedDamage;
      currentRoundDamage += appliedDamage;
      totalDamage += appliedDamage;
      continue;
    }

    if (event.type === "round-ended" && event.round === currentRound && currentRound > 0) {
      completedRounds.push({ round: currentRound, damage: currentRoundDamage });
      currentRoundDamage = 0;
      currentRoundRecorded = true;
    }
  }

  if (battle.phase === "ended" && currentRound > 0 && !currentRoundRecorded) {
    completedRounds.push({ round: currentRound, damage: currentRoundDamage });
    currentRoundDamage = 0;
  }

  const completedDamage = completedRounds.reduce((total, round) => total + round.damage, 0);
  return {
    totalDamage,
    completedRounds,
    currentRoundDamage,
    averageDamage: completedRounds.length > 0
      ? completedDamage / completedRounds.length
      : null,
  };
}

export function formatDamageTestValue(value: number): string {
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 }).format(Math.round(value));
}
