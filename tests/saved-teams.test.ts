import { describe, expect, it } from "vitest";
import { createDefaultTeam } from "../packages/game-rules/src/index.js";
import {
  createSavedTeam,
  exportSavedTeam,
  exportSavedTeams,
  parseSavedTeamImport,
} from "../apps/web/src/savedTeams.js";

describe("saved team import and export", () => {
  it("round-trips an individual team including its equipment", () => {
    const team = createDefaultTeam("Forest run");
    team.members[0].hatId = "touca-natacao";
    team.members[0].weaponId = "guarda-chuva-velho";
    const saved = createSavedTeam("Forest run", team);

    expect(parseSavedTeamImport(exportSavedTeam(saved))).toEqual([saved]);
  });

  it("round-trips a complete saved-team list", () => {
    const first = createSavedTeam("Forest", createDefaultTeam("Forest"));
    const second = createSavedTeam("Farm", createDefaultTeam("Farm"));

    expect(parseSavedTeamImport(exportSavedTeams([first, second]))).toEqual([first, second]);
  });

  it("rejects malformed or unknown team data", () => {
    expect(() => parseSavedTeamImport("{")).toThrow("JSON válido");
    expect(() => parseSavedTeamImport(JSON.stringify({
      format: "raccoon-quest-team",
      version: 1,
      team: {
        id: "bad",
        name: "Bad",
        mode: "pve",
        members: [{ characterId: "unknown" }, {}, {}, {}],
      },
    }))).toThrow("Personagem desconhecido");
  });
});
