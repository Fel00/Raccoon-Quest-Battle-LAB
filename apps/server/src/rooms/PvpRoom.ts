import { Room, ServerError } from "colyseus";
import { ArraySchema, Schema, type } from "@colyseus/schema";
import {
  applyAction,
  buildTeamCombatants,
  chooseEnemyAction,
  createBattle,
  forfeitBattle,
  IllegalActionError,
  startRound,
  type BattleState,
  type PlayerAction,
  type SideId,
} from "@raccoon/combat-engine";
import { companions, pipVariations } from "@raccoon/game-data";
import { validateTeam, type TeamSelection } from "@raccoon/game-rules";

export type PvpRole = "host" | "guest" | "spectator";
export type PvpJoinRole = Exclude<PvpRole, "host">;
export type PvpBattlePresentation = {
  music: string;
  background: string;
};

export const PVP_COMBAT_TRACKS = [
  "Raccoon Quest.mp3",
  "O Castor Patriarca.mp3",
  "Raccoon Quest (The Beast).mp3",
  "Epic imaginary Ballad.mp3",
  "Epic imaginary Ballad (Rat King).mp3",
  "Raccoon Quest (The Serpent).mp3",
  "Festival of the Brave.mp3",
  "Raccoon Quest (The False Prophet).mp3",
] as const;

export const PVP_COMBAT_BACKGROUNDS = [
  "hills1.png",
  "forest2.png",
  "forest1.png",
  "farm1.png",
  "city3.png",
  "city2.png",
  "city1.png",
  "cave1.png",
] as const;

function isPvpRole(role: unknown): role is PvpRole {
  return role === "host" || role === "guest" || role === "spectator";
}

function isPlayerRole(role: string): role is "host" | "guest" {
  return role === "host" || role === "guest";
}

export type AnonymousIdentityInput = {
  displayName?: unknown;
  avatarId?: unknown;
  sessionToken?: unknown;
};

type PvpActionIntent = Omit<PlayerAction, "combatantId">;

const avatarIds = new Set([...pipVariations, ...companions].map((character) => character.id));

function configuredSpectatorLimit(): number {
  const limit = Number(process.env.MAX_SPECTATORS ?? 20);
  return Number.isSafeInteger(limit) && limit >= 0 ? limit : 20;
}

export class PvpTeamMember extends Schema {
  @type("string")
  characterId = "";

  @type("string")
  weaponId = "";

  @type("string")
  hatId = "";
}

export class PvpParticipant extends Schema {
  @type("string")
  sessionId = "";

  @type("boolean")
  isHost = false;

  @type("string")
  displayName = "";

  @type("string")
  avatarId = "";

  @type("string")
  role = "";

  @type("boolean")
  connected = true;

  @type("boolean")
  ready = false;

  @type([PvpTeamMember])
  team = new ArraySchema<PvpTeamMember>();
}

export class PvpState extends Schema {
  @type("string")
  code = "";

  @type("string")
  phase = "preparation";

  @type("number")
  countdown = 0;

  @type("number")
  playerCount = 0;

  @type("number")
  spectatorCount = 0;

  @type([PvpParticipant])
  participants = new ArraySchema<PvpParticipant>();
}

export function createInvitationCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint32Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (value) => alphabet[value % alphabet.length]).join("");
}

export function validatePvpJoin(
  role: PvpRole,
  phase: "preparation" | "countdown" | "combat",
  hostOccupied: boolean,
  guestOccupied: boolean,
  spectatorCount: number,
  spectatorLimit: number,
): string | null {
  if (role === "host") return hostOccupied ? "A sala já possui um HOST." : null;
  if (role === "guest") {
    if (phase !== "preparation") return "A partida já começou.";
    if (!hostOccupied) return "Aguarde o HOST entrar na sala.";
    return guestOccupied ? "A vaga de CONVIDADO já está ocupada." : null;
  }
  return spectatorCount >= spectatorLimit ? "A sala atingiu o limite de espectadores." : null;
}

export function assignPvpJoinRole(
  phase: "preparation" | "countdown" | "combat",
  guestOccupied: boolean,
): PvpJoinRole {
  return phase === "preparation" && !guestOccupied ? "guest" : "spectator";
}

export function validatePvpStart(
  isHost: boolean,
  phase: string,
  hostConnected: boolean,
  guestConnected: boolean,
  hostReady: boolean,
  guestReady: boolean,
  hostTeamSubmitted: boolean,
  guestTeamSubmitted: boolean,
): string | null {
  if (!isHost) return "Somente o HOST pode iniciar a partida.";
  if (phase !== "preparation") return "A preparação já foi encerrada.";
  return validatePvpStartRequirements(
    hostConnected,
    guestConnected,
    hostReady,
    guestReady,
    hostTeamSubmitted,
    guestTeamSubmitted,
  );
}

export function validatePvpRematch(isHost: boolean, phase: string, battlePhase: string | null): string | null {
  if (!isHost) return "Somente o HOST pode preparar uma nova batalha.";
  if (phase !== "combat" || battlePhase !== "ended") {
    return "Uma nova batalha só pode ser preparada após o combate terminar.";
  }
  return null;
}

export function validatePvpRoleChange(
  isHost: boolean,
  phase: string,
  targetExists: boolean,
  targetRole: PvpRole | undefined,
  requestedRole: unknown,
  hostSlotOccupied: boolean,
  guestSlotOccupied: boolean,
): string | null {
  if (!isHost) return "Somente o HOST pode alterar os papéis.";
  if (phase !== "preparation") return "Os papéis só podem ser alterados durante a preparação.";
  if (!targetExists || !targetRole) return "O usuário selecionado não está mais na sala.";
  if (requestedRole !== "host" && requestedRole !== "guest" && requestedRole !== "spectator") {
    return "O papel solicitado é inválido.";
  }
  if (requestedRole === "host" && targetRole !== "host" && hostSlotOccupied) {
    return "A vaga do jogador 1 já está ocupada.";
  }
  if (requestedRole === "guest" && targetRole !== "guest" && guestSlotOccupied) {
    return "A vaga do jogador 2 já está ocupada.";
  }
  return null;
}

export function validatePvpKick(isHost: boolean, targetSessionId: unknown, hostSessionId: string): string | null {
  if (!isHost) return "Somente o HOST pode expulsar usuários.";
  if (typeof targetSessionId !== "string" || targetSessionId.length < 1 || targetSessionId.length > 128) {
    return "O usuário selecionado é inválido.";
  }
  if (targetSessionId === hostSessionId) return "O HOST não pode expulsar a si mesmo.";
  return null;
}

export function choosePvpBattlePresentation(
  random: () => number = Math.random,
): PvpBattlePresentation {
  return {
    music: PVP_COMBAT_TRACKS[Math.floor(random() * PVP_COMBAT_TRACKS.length)],
    background: PVP_COMBAT_BACKGROUNDS[Math.floor(random() * PVP_COMBAT_BACKGROUNDS.length)],
  };
}

export function validatePvpStartRequirements(
  hostConnected: boolean,
  guestConnected: boolean,
  hostReady: boolean,
  guestReady: boolean,
  hostTeamSubmitted: boolean,
  guestTeamSubmitted: boolean,
): string | null {
  if (!hostConnected || !guestConnected) return "Aguardando os dois jogadores.";
  if (!hostTeamSubmitted || !guestTeamSubmitted) return "Os dois jogadores precisam enviar uma equipe válida.";
  if (!hostReady || !guestReady) return "Os dois jogadores precisam estar prontos.";
  return null;
}

function parsePvpTeamMember(input: unknown): TeamSelection["members"][number] | null {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return null;
  const member = input as Record<string, unknown>;
  if (typeof member.characterId !== "string" || member.characterId.length > 100) return null;

  const optionalId = (value: unknown): string | undefined | null => {
    if (value === undefined || value === null || value === "") return undefined;
    return typeof value === "string" && value.length <= 100 ? value : null;
  };
  const weaponId = optionalId(member.weaponId);
  const hatId = optionalId(member.hatId);
  if (weaponId === null || hatId === null) return null;

  return {
    characterId: member.characterId,
    ...(weaponId ? { weaponId } : {}),
    ...(hatId ? { hatId } : {}),
  };
}

export function validatePvpTeam(input: unknown): { team: TeamSelection | null; error: string | null } {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { team: null, error: "Os dados da equipe são inválidos." };
  }
  const payload = input as Record<string, unknown>;
  if (!Array.isArray(payload.members) || payload.members.length !== 4) {
    return { team: null, error: "A equipe deve conter exatamente quatro personagens." };
  }

  const [first, second, third, fourth] = payload.members.map(parsePvpTeamMember);
  if (!first || !second || !third || !fourth) {
    return { team: null, error: "Um ou mais espaços da equipe têm dados inválidos." };
  }
  const team: TeamSelection = {
    name: "Equipe PvP",
    mode: "pvp",
    members: [first, second, third, fourth],
  };
  const issues = validateTeam(team);
  if (issues.length > 0) {
    return { team: null, error: issues.map((issue) => issue.message).join(" ") };
  }
  return { team, error: null };
}

export function parsePvpActionIntent(input: unknown): { action: PvpActionIntent | null; error: string | null } {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { action: null, error: "A ação enviada é inválida." };
  }
  const payload = input as Record<string, unknown>;
  if (Object.keys(payload).some((key) => !["kind", "abilityId", "itemId", "targetId"].includes(key))) {
    return { action: null, error: "A ação contém campos não permitidos." };
  }
  const targetId = payload.targetId;
  if (targetId !== undefined && (typeof targetId !== "string" || targetId.length > 100)) {
    return { action: null, error: "O alvo selecionado é inválido." };
  }
  if (payload.kind === "pass") {
    if (payload.abilityId !== undefined || payload.itemId !== undefined || targetId !== undefined) {
      return { action: null, error: "A ação de passar turno contém dados extras." };
    }
    return { action: { kind: "pass" }, error: null };
  }
  if (payload.kind === "ability" || payload.kind === "item") {
    const key = payload.kind === "ability" ? "abilityId" : "itemId";
    const value = payload[key];
    if (typeof value !== "string" || value.length < 1 || value.length > 100) {
      return { action: null, error: "A ação não identifica uma habilidade ou item válido." };
    }
    if (payload[key === "abilityId" ? "itemId" : "abilityId"] !== undefined) {
      return { action: null, error: "A ação contém identificadores incompatíveis." };
    }
    return {
      action: {
        kind: payload.kind,
        ...(key === "abilityId" ? { abilityId: value } : { itemId: value }),
        ...(typeof targetId === "string" ? { targetId } : {}),
      },
      error: null,
    };
  }
  return { action: null, error: "Tipo de ação desconhecido." };
}

function storedParticipantTeam(participant: PvpParticipant): TeamSelection | null {
  const members = Array.from(participant.team).map((member) => ({
    characterId: member.characterId,
    ...(member.weaponId ? { weaponId: member.weaponId } : {}),
    ...(member.hatId ? { hatId: member.hatId } : {}),
  }));
  return validatePvpTeam({ members }).team;
}

function createInitialBattle(host: PvpParticipant, guest: PvpParticipant): BattleState {
  const hostTeam = storedParticipantTeam(host);
  const guestTeam = storedParticipantTeam(guest);
  if (!hostTeam || !guestTeam) {
    throw new Error("As equipes foram consideradas inválidas durante a inicialização do combate.");
  }
  const seed = new Uint32Array(1);
  crypto.getRandomValues(seed);
  const created = createBattle({
    seed: seed[0] ?? 0,
    combatants: [
      ...buildTeamCombatants(hostTeam, "a", "host"),
      ...buildTeamCombatants(guestTeam, "b", "guest"),
    ],
  });
  return startRound(created);
}

function advanceAutomaticTurns(state: BattleState): void {
  for (let count = 0; count < 128; count += 1) {
    if (state.phase === "ended") return;
    if (!state.activeId) {
      startRound(state);
      continue;
    }
    const active = state.combatants.find((combatant) => combatant.id === state.activeId);
    if (!active) throw new Error(`O motor de combate apontou para um personagem inexistente: ${state.activeId}`);
    const stunned = active.effects.some((effect) => effect.kind === "stun");
    const automatic = stunned
      || active.pendingAttack !== undefined
      || active.passives.includes("sono-eterno")
      || active.passives.includes("sono-eterno-chefe")
      || (active.summonOwnerId !== undefined
        && (active.passives.includes("corvus-automatic-summon")
          || active.passives.includes("melora-automatic-summon")));
    if (!automatic) return;
    const action = stunned
      ? { combatantId: active.id, kind: "pass" as const }
      : chooseEnemyAction(state, active);
    applyAction(state, action);
    if (!state.activeId) startRound(state);
  }
  throw new Error("A resolução automática excedeu o limite de ações do motor.");
}

export function nextPvpPromotion(
  departingRole: string,
  guestSessionId: string,
  spectatorSessionIds: Iterable<string>,
): { sessionId: string; role: "host" | "guest" } | null {
  if (departingRole === "host" && guestSessionId) {
    return { sessionId: guestSessionId, role: "host" };
  }
  if (departingRole === "guest") {
    const oldestSpectator = spectatorSessionIds[Symbol.iterator]().next();
    if (!oldestSpectator.done) return { sessionId: oldestSpectator.value, role: "guest" };
  }
  return null;
}

export function validateAnonymousIdentity(identity: AnonymousIdentityInput): string | null {
  if (typeof identity.displayName !== "string") return "Informe um nome de exibição.";
  const displayName = identity.displayName.trim();
  if (Array.from(displayName).length < 1 || Array.from(displayName).length > 20) {
    return "O nome deve ter entre 1 e 20 caracteres.";
  }
  if (/[\u0000-\u001f\u007f]/.test(displayName)) {
    return "O nome não pode conter caracteres de controle.";
  }
  if (typeof identity.avatarId !== "string" || !avatarIds.has(identity.avatarId)) {
    return "O avatar selecionado não existe no catálogo.";
  }
  if (typeof identity.sessionToken !== "string" || !/^[a-f0-9]{64}$/i.test(identity.sessionToken)) {
    return "A sessão anônima é inválida.";
  }
  return null;
}

export class PvpRoom extends Room {
  maxClients = 2 + configuredSpectatorLimit();
  private hostSessionId = "";
  private playerOneSessionId = "";
  private guestSessionId = "";
  private spectatorSessionIds = new Set<string>();
  private creatorToken = "";
  private creatorJoined = false;
  private spectatorLimit = configuredSpectatorLimit();
  private identityTokens = new Set<string>();
  private identityTokensBySession = new Map<string, string>();
  private kickedSessions = new Set<string>();
  private participantsBySession = new Map<string, PvpParticipant>();
  private battleState: BattleState | null = null;
  private battlePresentation: PvpBattlePresentation | null = null;

  private lobbyState(): PvpState {
    return this.state as unknown as PvpState;
  }

  async onCreate(options: { creatorToken?: string } = {}) {
    const code = createInvitationCode();
    this.spectatorLimit = configuredSpectatorLimit();
    this.creatorToken = typeof options.creatorToken === "string" ? options.creatorToken : "";

    this.roomId = code;
    this.maxClients = 2 + this.spectatorLimit;
    this.setState(new PvpState());
    this.lobbyState().code = code;
    this.lobbyState().phase = "preparation";

    this.onMessage("pvp:ready", (client, payload: { ready?: unknown }) => {
      const participant = this.participantsBySession.get(client.sessionId);
      if (!participant || participant.role === "spectator") {
        client.send("pvp:error", { message: "Espectadores não podem alterar a prontidão." });
        return;
      }
      if (this.lobbyState().phase !== "preparation") {
        client.send("pvp:error", { message: "A preparação já foi encerrada." });
        return;
      }
      if (typeof payload?.ready !== "boolean") {
        client.send("pvp:error", { message: "Estado de prontidão inválido." });
        return;
      }
      if (payload.ready && participant.team.length !== 4) {
        client.send("pvp:error", { message: "Monte e envie uma equipe válida antes de ficar pronto." });
        return;
      }
      participant.ready = payload.ready;
    });

    this.onMessage("pvp:sync", (client) => {
      if (!this.participantsBySession.has(client.sessionId) || this.lobbyState().phase !== "combat") return;
      this.sendBattlePresentation(client.sessionId);
      this.sendBattleState(client.sessionId);
    });

    this.onMessage("pvp:team", (client, payload: unknown) => {
      const participant = this.participantsBySession.get(client.sessionId);
      if (!participant || participant.role === "spectator") {
        client.send("pvp:error", { message: "Espectadores não podem alterar equipes." });
        return;
      }
      if (this.lobbyState().phase !== "preparation") {
        client.send("pvp:error", { message: "As equipes não podem ser alteradas depois da preparação." });
        return;
      }

      const result = validatePvpTeam(payload);
      if (!result.team) {
        client.send("pvp:error", { message: result.error ?? "A equipe enviada é inválida." });
        return;
      }

      participant.team.clear();
      for (const member of result.team.members) {
        const teamMember = new PvpTeamMember();
        teamMember.characterId = member.characterId;
        teamMember.weaponId = member.weaponId ?? "";
        teamMember.hatId = member.hatId ?? "";
        participant.team.push(teamMember);
      }
      participant.ready = false;
      client.send("pvp:team-saved", { memberCount: participant.team.length });
    });

    this.onMessage("pvp:assign-role", (client, payload: { sessionId?: unknown; role?: unknown }) => {
      const targetSessionId = payload?.sessionId;
      const target = typeof targetSessionId === "string"
        ? this.participantsBySession.get(targetSessionId)
        : undefined;
      const targetRole = target && isPvpRole(target.role) ? target.role : undefined;
      const roleError = validatePvpRoleChange(
        client.sessionId === this.hostSessionId,
        this.lobbyState().phase,
        Boolean(target && targetRole),
        targetRole,
        payload?.role,
        Boolean(this.playerOneSessionId && this.playerOneSessionId !== targetSessionId),
        Boolean(this.guestSessionId && this.guestSessionId !== targetSessionId),
      );
      if (roleError) {
        client.send("pvp:error", { message: roleError });
        return;
      }

      if (!target || !targetRole || typeof targetSessionId !== "string" || !isPvpRole(payload.role)) return;
      this.setParticipantRole(targetSessionId, payload.role);
      this.updateStateCounts();
    });

    this.onMessage("pvp:kick", (client, payload: { sessionId?: unknown }) => {
      const kickError = validatePvpKick(
        client.sessionId === this.hostSessionId,
        payload?.sessionId,
        this.hostSessionId,
      );
      if (kickError) {
        client.send("pvp:error", { message: kickError });
        return;
      }
      const targetClient = this.clients.find((roomClient) => roomClient.sessionId === payload.sessionId);
      if (!targetClient) {
        client.send("pvp:error", { message: "O usuário selecionado não está mais conectado." });
        return;
      }
      this.kickedSessions.add(targetClient.sessionId);
      targetClient.send("pvp:kicked", { message: "Você foi removido da sala pelo HOST." });
      targetClient.leave(4000, "Removido pelo HOST");
    });

    this.onMessage("pvp:action", (client, payload: unknown) => {
      if (this.lobbyState().phase !== "combat" || !this.battleState) {
        client.send("pvp:error", { message: "O combate ainda não está ativo." });
        return;
      }
      const participant = this.participantsBySession.get(client.sessionId);
      if (!participant || (participant.role !== "host" && participant.role !== "guest")) {
        client.send("pvp:error", { message: "Somente jogadores podem enviar ações de combate." });
        return;
      }
      const ownerSide: SideId | null = participant.role === "host"
        ? "a"
        : participant.role === "guest" ? "b" : null;
      const active = this.battleState.combatants.find(
        (combatant) => combatant.id === this.battleState?.activeId,
      );
      if (!active || active.side !== ownerSide) {
        client.send("pvp:error", { message: "Aguarde a vez de um personagem da sua equipe." });
        return;
      }
      const parsed = parsePvpActionIntent(payload);
      if (!parsed.action) {
        client.send("pvp:error", { message: parsed.error ?? "A ação enviada é inválida." });
        return;
      }

      const nextState = structuredClone(this.battleState);
      const action: PlayerAction = {
        ...parsed.action,
        combatantId: active.id,
      };
      try {
        applyAction(nextState, action);
        if (!nextState.activeId && nextState.phase !== "ended") startRound(nextState);
        advanceAutomaticTurns(nextState);
      } catch (error) {
        if (error instanceof IllegalActionError) {
          client.send("pvp:error", { message: error.message });
          return;
        }
        console.error("Unexpected error while resolving a PvP combat action.", error);
        client.send("pvp:error", { message: "O servidor encontrou um erro ao resolver esta ação." });
        return;
      }
      this.battleState = nextState;
      this.sendBattleState();
    });

    this.onMessage("pvp:start", (client) => {
      const participants = this.lobbyState().participants;
      const host = participants.find((participant) => participant.role === "host" && participant.connected);
      const guest = participants.find((participant) => participant.role === "guest" && participant.connected);
      const initiator = this.participantsBySession.get(client.sessionId);
      const startError = validatePvpStart(
        Boolean(initiator?.isHost),
        this.lobbyState().phase,
        Boolean(host),
        Boolean(guest),
        Boolean(host?.ready),
        Boolean(guest?.ready),
        Boolean(host?.team.length === 4),
        Boolean(guest?.team.length === 4),
      );
      if (startError) {
        client.send("pvp:error", { message: startError });
        return;
      }

      this.lobbyState().phase = "countdown";
      this.lobbyState().countdown = 3;
      void this.setMetadata({ code, phase: "countdown", playerCount: 2, spectatorCount: this.spectatorSessionIds.size });

      const tick = () => {
        if (this.lobbyState().phase !== "countdown") return;
        this.lobbyState().countdown -= 1;
        if (this.lobbyState().countdown > 0) {
          this.clock.setTimeout(tick, 1000);
          return;
        }

        const hostClient = this.clients.find((roomClient) => roomClient.sessionId === this.playerOneSessionId);
        const guestClient = this.clients.find((roomClient) => roomClient.sessionId === this.guestSessionId);
        const hostParticipant = this.participantsBySession.get(this.playerOneSessionId);
        const guestParticipant = this.participantsBySession.get(this.guestSessionId);
        const finalStartError = validatePvpStartRequirements(
          Boolean(hostClient && hostParticipant?.connected),
          Boolean(guestClient && guestParticipant?.connected),
          Boolean(hostParticipant?.ready),
          Boolean(guestParticipant?.ready),
          Boolean(hostParticipant?.team.length === 4 && hostParticipant && storedParticipantTeam(hostParticipant)),
          Boolean(guestParticipant?.team.length === 4 && guestParticipant && storedParticipantTeam(guestParticipant)),
        );
        if (finalStartError || !hostParticipant || !guestParticipant) {
          this.lobbyState().countdown = 0;
          this.lobbyState().phase = "preparation";
          for (const player of [hostClient, guestClient]) {
            player?.send("pvp:error", { message: finalStartError ?? "Os dois jogadores precisam continuar conectados." });
          }
          void this.setMetadata({
            code,
            phase: "preparation",
            playerCount: this.lobbyState().playerCount,
            spectatorCount: this.spectatorSessionIds.size,
          });
          return;
        }

        let battle: BattleState;
        try {
          battle = createInitialBattle(hostParticipant, guestParticipant);
          advanceAutomaticTurns(battle);
        } catch (error) {
          console.error("Could not initialize an authoritative PvP battle.", error);
          this.lobbyState().countdown = 0;
          this.lobbyState().phase = "preparation";
          for (const player of [hostClient, guestClient]) {
            player?.send("pvp:error", { message: "O servidor não conseguiu inicializar o combate. Revise as equipes e tente novamente." });
          }
          void this.setMetadata({
            code,
            phase: "preparation",
            playerCount: this.lobbyState().playerCount,
            spectatorCount: this.spectatorSessionIds.size,
          });
          return;
        }

        this.battleState = battle;
        this.battlePresentation = choosePvpBattlePresentation();
        this.lobbyState().countdown = 0;
        this.lobbyState().phase = "combat";
        void this.setMetadata({ code, phase: "combat", playerCount: 2, spectatorCount: this.spectatorSessionIds.size });
        this.sendBattlePresentation();
        this.sendBattleState();
      };
      this.clock.setTimeout(tick, 1000);
    });

    this.onMessage("pvp:rematch", (client) => {
      const initiator = this.participantsBySession.get(client.sessionId);
      const rematchError = validatePvpRematch(
        Boolean(initiator?.isHost),
        this.lobbyState().phase,
        this.battleState?.phase ?? null,
      );
      if (rematchError) {
        client.send("pvp:error", { message: rematchError });
        return;
      }

      for (const participant of this.lobbyState().participants) {
        participant.ready = false;
      }
      this.lobbyState().countdown = 0;
      this.lobbyState().phase = "preparation";
      this.battleState = null;
      this.battlePresentation = null;
      this.clients.forEach((roomClient) => roomClient.send("pvp:rematch"));
      this.updateStateCounts();
    });

    await this.setPrivate(true);
    await this.setMetadata({
      code,
      phase: "preparation",
      playerCount: 0,
      spectatorCount: 0,
    });
  }

  onJoin(
    client: { sessionId: string },
    options: AnonymousIdentityInput & { role?: PvpRole; creatorToken?: string } = {},
  ) {
    const identityError = validateAnonymousIdentity(options);
    if (identityError) throw new ServerError(400, identityError);
    const sessionToken = options.sessionToken as string;
    if (this.identityTokens.has(sessionToken)) {
      throw new ServerError(409, "Esta identidade já está conectada à sala.");
    }

    let role: PvpRole;
    if (options.role === "host") {
      if (!this.creatorToken || options.creatorToken !== this.creatorToken || this.creatorJoined) {
        throw new ServerError(403, "Somente quem criou a sala pode ser HOST.");
      }
      this.creatorJoined = true;
      role = "host";
    } else {
      const phase = this.lobbyState().phase === "preparation"
        ? "preparation"
        : this.lobbyState().phase === "countdown" ? "countdown" : "combat";
      role = assignPvpJoinRole(phase, Boolean(this.guestSessionId));
    }

    const joinError = validatePvpJoin(
      role,
      this.lobbyState().phase === "preparation"
        ? "preparation"
        : this.lobbyState().phase === "countdown" ? "countdown" : "combat",
      Boolean(this.playerOneSessionId),
      Boolean(this.guestSessionId),
      this.spectatorSessionIds.size,
      this.spectatorLimit,
    );
    if (joinError) {
      throw new ServerError(role === "host" ? 409 : 403, joinError);
    }

    if (role === "host") {
      this.hostSessionId = client.sessionId;
      this.playerOneSessionId = client.sessionId;
    } else if (role === "guest") {
      this.guestSessionId = client.sessionId;
    } else {
      this.spectatorSessionIds.add(client.sessionId);
    }

    if (role !== "spectator") {
      for (let index = this.lobbyState().participants.length - 1; index >= 0; index -= 1) {
        const previous = this.lobbyState().participants[index];
        if (previous.role === role && !previous.connected) this.lobbyState().participants.splice(index, 1);
      }
    }

    const participant = new PvpParticipant();
    participant.sessionId = client.sessionId;
    participant.isHost = role === "host";
    participant.displayName = (options.displayName as string).trim();
    participant.avatarId = options.avatarId as string;
    participant.role = role;
    this.lobbyState().participants.push(participant);
    this.participantsBySession.set(client.sessionId, participant);
    this.identityTokens.add(sessionToken);
    this.identityTokensBySession.set(client.sessionId, sessionToken);
    this.updateStateCounts();
  }

  onLeave(client: { sessionId: string }, _code?: number) {
    const participant = this.participantsBySession.get(client.sessionId);
    const wasHost = client.sessionId === this.hostSessionId;
    const combatInProgress = this.lobbyState().phase === "combat";
    const departingRole = participant && isPvpRole(participant.role) ? participant.role : undefined;
    const promotion = participant && !combatInProgress && departingRole && isPlayerRole(departingRole)
      ? nextPvpPromotion(participant.role, this.guestSessionId, this.spectatorSessionIds)
      : null;
    const wasKicked = this.kickedSessions.delete(client.sessionId);
    let battleForfeited = false;

    if (combatInProgress && this.battleState && departingRole && isPlayerRole(departingRole)) {
      forfeitBattle(this.battleState, departingRole === "host" ? "a" : "b");
      battleForfeited = true;
    }

    if (departingRole === "host") this.playerOneSessionId = "";
    if (departingRole === "guest") this.guestSessionId = "";
    this.spectatorSessionIds.delete(client.sessionId);
    if (departingRole && isPlayerRole(departingRole) && this.lobbyState().phase === "countdown") {
      this.lobbyState().phase = "preparation";
      this.lobbyState().countdown = 0;
    }

    let replacedDepartingPlayer = false;
    if (promotion && this.promoteParticipant(promotion.sessionId, promotion.role)) {
      if (promotion.role === "host") {
        this.playerOneSessionId = promotion.sessionId;
        this.guestSessionId = "";
        if (wasHost) this.hostSessionId = promotion.sessionId;
      } else {
        this.spectatorSessionIds.delete(promotion.sessionId);
        this.guestSessionId = promotion.sessionId;
      }
      replacedDepartingPlayer = true;
    }

    if (participant) {
      if (participant.role === "spectator" || replacedDepartingPlayer || wasKicked) {
        const participantIndex = this.lobbyState().participants.indexOf(participant);
        if (participantIndex >= 0) this.lobbyState().participants.splice(participantIndex, 1);
      } else {
        participant.connected = false;
        participant.ready = false;
        participant.role = "spectator";
        if (wasHost) participant.isHost = false;
      }
      this.participantsBySession.delete(client.sessionId);
    }

    if (wasHost) {
      this.hostSessionId = "";
      const newHostSessionId = this.playerOneSessionId
        || this.guestSessionId
        || this.spectatorSessionIds.values().next().value
        || "";
      if (newHostSessionId) {
        this.hostSessionId = newHostSessionId;
        const newHost = this.participantsBySession.get(newHostSessionId);
        if (newHost) {
          newHost.isHost = true;
          this.clients.find((roomClient) => roomClient.sessionId === newHostSessionId)?.send("pvp:role", {
            role: newHost.role,
            isHost: true,
          });
        }
      }
    }

    const identityToken = this.identityTokensBySession.get(client.sessionId);
    if (identityToken) this.identityTokens.delete(identityToken);
    this.identityTokensBySession.delete(client.sessionId);
    this.updateStateCounts();
    if (battleForfeited) this.sendBattleState();
  }

  private promoteParticipant(sessionId: string, role: "host" | "guest"): boolean {
    const participant = this.participantsBySession.get(sessionId);
    const client = this.clients.find((roomClient) => roomClient.sessionId === sessionId);
    if (!participant || !client) return false;

    participant.role = role;
    participant.ready = false;
    client.send("pvp:role", { role, isHost: participant.isHost });
    return true;
  }

  private setParticipantRole(sessionId: string, role: PvpRole) {
    const participant = this.participantsBySession.get(sessionId);
    if (!participant) return;
    if (participant.role === "host") this.playerOneSessionId = "";
    if (participant.role === "guest") this.guestSessionId = "";
    this.spectatorSessionIds.delete(sessionId);

    participant.role = role;
    participant.ready = false;
    if (role === "host") this.playerOneSessionId = sessionId;
    if (role === "guest") this.guestSessionId = sessionId;
    if (role === "spectator") this.spectatorSessionIds.add(sessionId);
    this.clients.find((roomClient) => roomClient.sessionId === sessionId)?.send("pvp:role", {
      role,
      isHost: participant.isHost,
    });
  }

  private updateStateCounts() {
    this.lobbyState().playerCount = Number(Boolean(this.playerOneSessionId)) + Number(Boolean(this.guestSessionId));
    this.lobbyState().spectatorCount = this.spectatorSessionIds.size;
    void this.setMetadata({
      code: this.lobbyState().code,
      phase: this.lobbyState().phase,
      playerCount: this.lobbyState().playerCount,
      spectatorCount: this.lobbyState().spectatorCount,
    });
  }

  private sendBattleState(sessionId?: string) {
    if (!this.battleState) return;
    const recipients = sessionId
      ? this.clients.filter((client) => client.sessionId === sessionId)
      : this.clients;
    for (const client of recipients) {
      client.send("pvp:battle-state", this.battleState);
    }
  }

  private sendBattlePresentation(sessionId?: string) {
    if (!this.battlePresentation) return;
    const recipients = sessionId
      ? this.clients.filter((client) => client.sessionId === sessionId)
      : this.clients;
    for (const client of recipients) {
      client.send("pvp:battle-presentation", this.battlePresentation);
    }
  }
}
