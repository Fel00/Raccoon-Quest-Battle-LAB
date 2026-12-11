import { describe, expect, it } from "vitest";
import { createDefaultTeam } from "../packages/game-rules/src/index.js";
import {
  readBrowserPreferences,
  writeBrowserPreferences,
} from "../apps/web/src/browserPreferences.js";

function createStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

describe("browser preferences", () => {
  it("persists and restores the current team and volume", () => {
    const storage = createStorage();
    const team = createDefaultTeam("Minha equipe");
    team.members[1] = { characterId: "sophie" };

    writeBrowserPreferences({ musicVolume: 0.72, team }, storage);
    expect(readBrowserPreferences(storage)).toEqual({ musicVolume: 0.72, team });
  });

  it("falls back to defaults when saved preferences are invalid", () => {
    const storage = createStorage({
      "raccoon-quest-browser-preferences-v1": JSON.stringify({
        version: 1,
        musicVolume: 2,
        team: { name: "Invalid", mode: "pve", members: [] },
      }),
    });
    expect(readBrowserPreferences(storage)).toEqual({
      musicVolume: 0.35,
      team: createDefaultTeam("Equipe de teste"),
    });
  });
});
