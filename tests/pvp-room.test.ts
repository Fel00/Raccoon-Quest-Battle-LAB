import { describe, expect, it } from "vitest";
import {
  assignPvpJoinRole,
  choosePvpBattlePresentation,
  createInvitationCode,
  nextPvpPromotion,
  parsePvpActionIntent,
  validateAnonymousIdentity,
  validatePvpJoin,
  validatePvpKick,
  validatePvpRematch,
  validatePvpRoleChange,
  validatePvpStart,
  validatePvpStartRequirements,
  validatePvpTeam,
} from "../apps/server/src/rooms/PvpRoom.js";

describe("private PvP room rules", () => {
  it("creates invitation codes with exactly six allowed characters", () => {
    for (let index = 0; index < 100; index += 1) {
      expect(createInvitationCode()).toMatch(/^[A-Z0-9]{6}$/);
    }
  });

  it("assigns the first joiner as guest and later joiners as spectators", () => {
    expect(assignPvpJoinRole("preparation", false)).toBe("guest");
    expect(assignPvpJoinRole("preparation", true)).toBe("spectator");
    expect(assignPvpJoinRole("countdown", false)).toBe("spectator");
    expect(assignPvpJoinRole("combat", false)).toBe("spectator");
    expect(validatePvpJoin("guest", "preparation", true, false, 0, 20)).toBeNull();
    expect(validatePvpJoin("guest", "preparation", false, false, 0, 20))
      .toBe("Aguarde o HOST entrar na sala.");
    expect(validatePvpJoin("guest", "preparation", true, true, 0, 20))
      .toBe("A vaga de CONVIDADO já está ocupada.");
    expect(validatePvpJoin("spectator", "preparation", true, true, 20, 20))
      .toBe("A sala atingiu o limite de espectadores.");
    expect(validatePvpJoin("spectator", "combat", true, true, 0, 20)).toBeNull();
    expect(validatePvpJoin("spectator", "countdown", true, true, 0, 20)).toBeNull();
  });

  it("allows spectator joins after preparation but blocks new players", () => {
    expect(validatePvpJoin("guest", "combat", true, false, 0, 20))
      .toBe("A partida já começou.");
    expect(validatePvpJoin("spectator", "combat", true, true, 20, 20))
      .toBe("A sala atingiu o limite de espectadores.");
  });

  it("allows only the room HOST to start after both connected players are ready", () => {
    expect(validatePvpStart(true, "preparation", true, true, true, true, true, true)).toBeNull();
    expect(validatePvpStart(false, "preparation", true, true, true, true, true, true))
      .toBe("Somente o HOST pode iniciar a partida.");
    expect(validatePvpStart(true, "preparation", true, false, true, false, true, false))
      .toBe("Aguardando os dois jogadores.");
    expect(validatePvpStart(true, "preparation", true, true, true, false, true, true))
      .toBe("Os dois jogadores precisam estar prontos.");
    expect(validatePvpStart(true, "preparation", true, true, true, true, false, true))
      .toBe("Os dois jogadores precisam enviar uma equipe válida.");
    expect(validatePvpStart(true, "countdown", true, true, true, true, true, true))
      .toBe("A preparação já foi encerrada.");
  });

  it("lets the HOST change player slots only during preparation", () => {
    expect(validatePvpRoleChange(true, "preparation", true, "host", "spectator", true, true)).toBeNull();
    expect(validatePvpRoleChange(true, "preparation", true, "spectator", "host", false, true)).toBeNull();
    expect(validatePvpRoleChange(true, "preparation", true, "spectator", "guest", true, false)).toBeNull();
    expect(validatePvpRoleChange(true, "preparation", true, "spectator", "host", true, false))
      .toBe("A vaga do jogador 1 já está ocupada.");
    expect(validatePvpRoleChange(true, "combat", true, "host", "spectator", true, true))
      .toBe("Os papéis só podem ser alterados durante a preparação.");
    expect(validatePvpRoleChange(false, "preparation", true, "spectator", "guest", true, false))
      .toBe("Somente o HOST pode alterar os papéis.");
  });

  it("allows the HOST to return an ended match to preparation for a rematch", () => {
    expect(validatePvpRematch(true, "combat", "ended")).toBeNull();
    expect(validatePvpRematch(false, "combat", "ended"))
      .toBe("Somente o HOST pode preparar uma nova batalha.");
    expect(validatePvpRematch(true, "combat", "active"))
      .toBe("Uma nova batalha só pode ser preparada após o combate terminar.");
    expect(validatePvpRematch(true, "preparation", "ended"))
      .toBe("Uma nova batalha só pode ser preparada após o combate terminar.");
    expect(validatePvpRoleChange(true, "preparation", true, "spectator", "guest", true, false)).toBeNull();
  });

  it("allows only the HOST to expel another participant", () => {
    expect(validatePvpKick(true, "guest-session", "host-session")).toBeNull();
    expect(validatePvpKick(false, "guest-session", "host-session"))
      .toBe("Somente o HOST pode expulsar usuários.");
    expect(validatePvpKick(true, "host-session", "host-session"))
      .toBe("O HOST não pode expulsar a si mesmo.");
    expect(validatePvpKick(true, 123, "host-session"))
      .toBe("O usuário selecionado é inválido.");
  });

  it("selects combat music and backgrounds from the supported assets", () => {
    expect(choosePvpBattlePresentation(() => 0)).toEqual({
      music: "Raccoon Quest.mp3",
      background: "hills1.png",
    });
    expect(choosePvpBattlePresentation(() => 0.99)).toEqual({
      music: "Raccoon Quest (Inside the Pastor's Lair).mp3",
      background: "cave1.png",
    });
  });

  it("rechecks player presence, readiness, and submitted teams when the countdown ends", () => {
    expect(validatePvpStartRequirements(true, true, true, true, true, true)).toBeNull();
    expect(validatePvpStartRequirements(true, false, true, true, true, true))
      .toBe("Aguardando os dois jogadores.");
    expect(validatePvpStartRequirements(true, true, true, false, true, true))
      .toBe("Os dois jogadores precisam estar prontos.");
    expect(validatePvpStartRequirements(true, true, true, true, true, false))
      .toBe("Os dois jogadores precisam enviar uma equipe válida.");
  });

  it("accepts only valid PvP teams on the server", () => {
    const valid = validatePvpTeam({
      members: [
        { characterId: "pip-adventure", hatId: "touca-natacao", weaponId: "guarda-chuva-velho" },
        { characterId: "chirp" },
        { characterId: "louise" },
        { characterId: "skunk" },
      ],
    });

    expect(valid.error).toBeNull();
    expect(valid.team?.mode).toBe("pvp");

    expect(validatePvpTeam({ members: [{ characterId: "pip-adventure" }] }).team).toBeNull();
    const banned = validatePvpTeam({
      members: [
        { characterId: "pip-adventure", hatId: "elmo-rei-castor" },
        { characterId: "chirp" },
        { characterId: "louise" },
        { characterId: "skunk" },
      ],
    });
    expect(banned.error).toContain("banned in PvP");
  });

  it("accepts only bounded action intents without client-selected combatants", () => {
    expect(parsePvpActionIntent({ kind: "ability", abilityId: "arranhao-explorador", targetId: "host-1-pip" }))
      .toEqual({
        action: {
          kind: "ability",
          abilityId: "arranhao-explorador",
          targetId: "host-1-pip",
        },
        error: null,
      });
    expect(parsePvpActionIntent({ kind: "pass" })).toEqual({
      action: { kind: "pass" },
      error: null,
    });
    expect(parsePvpActionIntent({ kind: "pass", combatantId: "host-1-pip" }).action).toBeNull();
    expect(parsePvpActionIntent({ kind: "ability", abilityId: "x".repeat(101) }).action).toBeNull();
  });

  it("promotes the guest to HOST and the oldest spectator to guest", () => {
    expect(nextPvpPromotion("host", "guest-session", ["spectator-oldest"]))
      .toEqual({ sessionId: "guest-session", role: "host" });
    expect(nextPvpPromotion("guest", "guest-session", ["spectator-oldest", "spectator-newer"]))
      .toEqual({ sessionId: "spectator-oldest", role: "guest" });
    expect(nextPvpPromotion("guest", "guest-session", []))
      .toBeNull();
    expect(nextPvpPromotion("host", "", ["spectator-oldest"]))
      .toBeNull();
  });

  it("validates anonymous names, avatar ids, and session tokens on the server", () => {
    const identity = {
      displayName: "RaccoonPlayer",
      avatarId: "pip-adventure",
      sessionToken: "a".repeat(64),
    };

    expect(validateAnonymousIdentity(identity)).toBeNull();
    expect(validateAnonymousIdentity({ ...identity, displayName: "   " }))
      .toBe("O nome deve ter entre 1 e 20 caracteres.");
    expect(validateAnonymousIdentity({ ...identity, displayName: "Bad\u0000Name" }))
      .toBe("O nome não pode conter caracteres de controle.");
    expect(validateAnonymousIdentity({ ...identity, avatarId: "../../random.png" }))
      .toBe("O avatar selecionado não existe no catálogo.");
    expect(validateAnonymousIdentity({ ...identity, sessionToken: "guessable" }))
      .toBe("A sessão anônima é inválida.");
  });
});
