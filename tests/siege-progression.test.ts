import { describe, expect, it } from "vitest";
import { createDefaultTeam } from "@raccoon/game-rules";
import { siegeBosses } from "@raccoon/game-data";
import {
  clearSiegeProgress,
  createDefaultSiegeProgress,
  getSiegeBossProgress,
  getSiegeRewardLock,
  getSiegeVictory,
  getTeamSiegeRewardLocks,
  readSiegeProgress,
  recordSiegeVictory,
  writeSiegeProgress,
} from "../apps/web/src/siegeProgress.js";

function memoryStorage(): Pick<Storage, "getItem" | "setItem" | "removeItem"> {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

describe("siege progression", () => {
  it("starts each boss at ascension 1 and unlocks only the next level after a victory", () => {
    const team = createDefaultTeam();
    let progress = createDefaultSiegeProgress();

    for (const boss of siegeBosses) {
      expect(getSiegeBossProgress(progress, boss.id).unlockedAscension).toBe(1);
    }

    progress = recordSiegeVictory(progress, siegeBosses[0]!.id, 1, team.members);

    expect(getSiegeBossProgress(progress, siegeBosses[0]!.id).unlockedAscension).toBe(2);
    expect(getSiegeBossProgress(progress, siegeBosses[1]!.id).unlockedAscension).toBe(1);
    expect(getSiegeVictory(progress, siegeBosses[0]!.id, 1)?.team).toEqual(team.members);
    expect(() => recordSiegeVictory(progress, siegeBosses[0]!.id, 3, team.members)).toThrow(/bloqueada/i);
  });

  it("unlocks each reward only after the required boss ascension is recorded", () => {
    const team = createDefaultTeam();
    let progress = createDefaultSiegeProgress();
    const reward = getSiegeRewardLock("hat", "elmo-rei-castor", progress);

    expect(reward?.message).toContain("Ascensão 4");
    for (let ascension = 1; ascension <= 4; ascension += 1) {
      progress = recordSiegeVictory(progress, "castor-patriarca-siege", ascension, team.members);
    }

    expect(getSiegeRewardLock("hat", "elmo-rei-castor", progress)).toBeUndefined();
    const teamWithLockedReward = {
      ...team,
      members: [{ ...team.members[0], hatId: "elmo-rei-castor" }, ...team.members.slice(1)] as typeof team.members,
    };
    expect(getTeamSiegeRewardLocks(teamWithLockedReward, createDefaultSiegeProgress())).toHaveLength(1);
    expect(getTeamSiegeRewardLocks(teamWithLockedReward, progress)).toHaveLength(0);
  });

  it("persists and clears progress in browser storage", () => {
    const storage = memoryStorage();
    const team = createDefaultTeam();
    const progress = recordSiegeVictory(createDefaultSiegeProgress(), siegeBosses[0]!.id, 1, team.members);

    expect(writeSiegeProgress(progress, storage)).toBeNull();
    expect(readSiegeProgress(storage)).toEqual({ progress, error: null });
    expect(clearSiegeProgress(storage)).toBeNull();
    expect(getSiegeBossProgress(readSiegeProgress(storage).progress, siegeBosses[0]!.id).unlockedAscension).toBe(1);
  });
});
