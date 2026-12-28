import { describe, expect, it } from "vitest";
import {
  createDefaultTeam,
  createInMemoryTeam,
  resolveFinalStats,
  resolveTeam,
  setTeamMember,
  validateTeam,
  type TeamSelection,
} from "../packages/game-rules/src/index.js";

function validTeam(): TeamSelection {
  return {
    name: "Equipe teste",
    mode: "pve",
    members: [
      { characterId: "pip-adventure", hatId: "touca-natacao", weaponId: "guarda-chuva-velho" },
      { characterId: "chirp" },
      { characterId: "louise" },
      { characterId: "skunk" },
    ],
  };
}

describe("phase 4 team rules", () => {
  it("creates the predefined roster for PvE and PvP", () => {
    const pveTeam = createDefaultTeam();
    const pvpTeam = createDefaultTeam("Equipe PvP", "pvp");

    expect(pveTeam.members.map((member) => member.characterId)).toEqual([
      "pip-adventure",
      "chirp",
      "harold",
      "louise",
    ]);
    expect(pvpTeam.members.map((member) => member.characterId)).toEqual(
      pveTeam.members.map((member) => member.characterId),
    );
    expect(validateTeam(pvpTeam)).toEqual([]);
  });

  it("creates an editable in-memory team", () => {
    const team = createInMemoryTeam("Exploração");
    const edited = setTeamMember(team, 1, { characterId: "chirp" });
    expect(edited.name).toBe("Exploração");
    expect(edited.members[1].characterId).toBe("chirp");
  });

  it("requires Pip in slot one", () => {
    const team = validTeam();
    team.members[0] = { characterId: "chirp" };
    const issues = validateTeam(team);
    expect(issues.some((issue) => issue.code === "pip-required")).toBe(true);
  });

  it("allows an otherwise valid team and sums equipment", () => {
    const team = validTeam();
    expect(validateTeam(team)).toEqual([]);
    expect(resolveTeam(team)).not.toBeNull();
    expect(resolveFinalStats(team.members[0])).toEqual({
      hp: 630,
      attack: 40,
      imagination: 42,
      defense: 33,
      speed: 3,
      precision: 100,
      critRate: 10,
    });
  });

  it("blocks restricted equipment", () => {
    const team = validTeam();
    team.members[1] = { characterId: "chirp", weaponId: "rolo-macarrao" };
    expect(validateTeam(team).some((issue) => issue.code === "class-restricted")).toBe(true);
  });

  it("blocks Tier 4 equipment in PvP", () => {
    const team = validTeam();
    team.mode = "pvp";
    team.members[0].hatId = "elmo-rei-castor";
    expect(validateTeam(team).some((issue) => issue.code === "tier4-in-pvp")).toBe(true);
  });

  it("blocks repeated characters until P-11 is decided", () => {
    const team = validTeam();
    team.members[2] = { characterId: "chirp" };
    expect(validateTeam(team).some((issue) => issue.code === "duplicate-character")).toBe(true);
  });

  it("blocks a second Demon", () => {
    const team = validTeam();
    team.members[3] = { characterId: "serpente" };
    team.members[2] = { characterId: "besta" };
    expect(validateTeam(team).some((issue) => issue.code === "duplicate-demon")).toBe(true);
  });

  it("changes Pip stats and class according to its hat", () => {
    const stats = resolveFinalStats({
      characterId: "pip-adventure",
      hatId: "cone-transito",
    });
    expect(stats).toEqual({
      hp: 680,
      attack: 30,
      imagination: 40,
      defense: 25,
      speed: 3,
      precision: 100,
      critRate: 10,
    });
  });

  it("resolves Raider of Tombs from the Fedora and enforces each new hat's class restriction", () => {
    const team = validTeam();
    team.members[0] = { characterId: "pip-adventure", hatId: "fedora-rasgado" };
    const resolved = resolveTeam(team);

    expect(resolved?.members[0]).toMatchObject({
      characterId: "pip-raider",
      class: "Aventureiro",
      stats: { hp: 780, attack: 50, imagination: 50, defense: 40, speed: 5 },
    });

    for (const hatId of [
      "fedora-rasgado",
      "trofeu-torneio",
      "mascara-caveira",
      "chapeu-fantasia",
      "chapeu-aniversario",
    ]) {
      const changed = setTeamMember(team, 0, { characterId: "pip-adventure", hatId });
      expect(changed.members[0]?.hatId).toBe(hatId);
      expect(validateTeam(changed).some((issue) => issue.code === "class-restricted")).toBe(false);
    }

    team.members[1] = { characterId: "chirp", hatId: "fedora-rasgado" };
    expect(validateTeam(team).some((issue) => issue.code === "class-restricted")).toBe(true);
  });

  it("keeps compatible equipment when a companion changes", () => {
    const team = validTeam();
    team.members[1] = { characterId: "chirp", weaponId: "galho-retorcido", hatId: "fone-ouvido" };
    const changed = setTeamMember(team, 1, { characterId: "louise" });
    expect(changed.members[1]).toEqual({
      characterId: "louise",
      weaponId: "galho-retorcido",
      hatId: "fone-ouvido",
    });
  });

  it("only removes a class-incompatible weapon when a companion changes", () => {
    const team = validTeam();
    team.members[1] = { characterId: "chirp", weaponId: "megafone", hatId: "fone-ouvido" };
    const changed = setTeamMember(team, 1, { characterId: "louise" });
    expect(changed.members[1]).toEqual({
      characterId: "louise",
      hatId: "fone-ouvido",
      weaponId: undefined,
    });
  });

  it("clears an incompatible weapon when Pip changes class", () => {
    const team = validTeam();
    team.members[0] = { characterId: "pip-adventure", hatId: "balde-praia", weaponId: "rolo-macarrao" };
    const changed = setTeamMember(team, 0, {
      characterId: "pip-adventure",
      hatId: "cone-transito",
      weaponId: "rolo-macarrao",
    });
    expect(changed.members[0].weaponId).toBeUndefined();
  });
});
