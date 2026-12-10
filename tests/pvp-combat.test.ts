import { describe, expect, it } from "vitest";
import {
  buildTeamCombatants,
  createBattle,
  forfeitBattle,
  startRound,
} from "@raccoon/combat-engine";
import { createDefaultTeam } from "@raccoon/game-rules";

describe("authoritative PvP battle setup", () => {
  it("builds both sides through the shared combat setup and starts the combat engine", () => {
    const team = createDefaultTeam("Equipe PvP", "pvp");
    const combatants = [
      ...buildTeamCombatants(team, "a", "host"),
      ...buildTeamCombatants(team, "b", "guest"),
    ];
    const state = startRound(createBattle({ seed: 42, combatants }));

    expect(new Set(combatants.map((combatant) => combatant.id)).size).toBe(8);
    expect(combatants.filter((combatant) => combatant.side === "a")).toHaveLength(4);
    expect(combatants.filter((combatant) => combatant.side === "b")).toHaveLength(4);
    expect(combatants[0]).toMatchObject({
      id: "host-1-pip-adventure",
      spriteId: "pip-adventure",
      abilities: expect.arrayContaining([expect.objectContaining({ id: "arranhao-explorador" })]),
    });
    expect(state).toMatchObject({ round: 1, phase: "awaiting", winner: null });
  });

  it("records a disconnected player's forfeiture as a terminal engine state", () => {
    const combatants = [
      ...buildTeamCombatants(createDefaultTeam("Host", "pvp"), "a", "host"),
      ...buildTeamCombatants(createDefaultTeam("Guest", "pvp"), "b", "guest"),
    ];
    const state = startRound(createBattle({ seed: 42, combatants }));

    expect(forfeitBattle(state, "a")).toMatchObject({
      phase: "ended",
      activeId: null,
      winner: "b",
      endReason: "forfeit",
    });
  });

  it("adds the Besta do Sonho summon to the player's Manifestar Sonho ability", () => {
    const team = createDefaultTeam("Equipe PvP", "pvp");
    team.members[1] = { characterId: "besta" };
    const beast = buildTeamCombatants(team, "a", "host")
      .find((combatant) => combatant.spriteId === "besta");
    const manifest = beast?.abilities?.find((ability) => ability.id === "manifestar-sonho");

    expect(manifest?.summon).toMatchObject({
      maxAlive: 1,
      teamMaxAlive: 1,
      durationTurns: 2,
      templates: [{
        spriteId: "dream-besta",
        name: "Besta do Sonho",
        combatClass: "Aventureiro",
        maxHp: 200,
        imagination: 80,
        defense: 30,
        speed: 3,
      }],
    });
  });
});
