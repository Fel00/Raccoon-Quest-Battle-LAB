import { randomBytes, randomUUID } from "node:crypto";
import { Room, matchMaker } from "colyseus";
import { validateAnonymousIdentity, type AnonymousIdentityInput } from "./PvpRoom.js";

type MatchmakingClient = {
  sessionId: string;
  send(type: string, message?: unknown): void;
};

type WaitingPlayer = {
  client: MatchmakingClient;
  sessionToken: string;
};

type MatchmakingPair = {
  id: string;
  roomId: string;
  host: WaitingPlayer;
  guest: WaitingPlayer;
  hostReady: boolean;
};

export function chooseMatchmakingHost(random: () => number = Math.random): "host" | "guest" {
  return random() < 0.5 ? "host" : "guest";
}

export class MatchmakingRoom extends Room {
  maxClients = 1000;

  private readonly waiting = new Map<string, WaitingPlayer>();
  private readonly pairsBySession = new Map<string, MatchmakingPair>();
  private readonly pairingPlayers = new Map<string, WaitingPlayer>();
  private readonly cancelledPairingSessions = new Set<string>();
  private processingQueue = false;

  onCreate() {
    this.onMessage("matchmaking:search", (client, payload: unknown) => {
      this.addToSearch(client, payload);
    });

    this.onMessage("matchmaking:cancel", (client) => {
      if (this.waiting.delete(client.sessionId)) {
        client.send("matchmaking:cancelled");
      } else if (this.pairingPlayers.has(client.sessionId)) {
        this.cancelledPairingSessions.add(client.sessionId);
        client.send("matchmaking:cancelled");
      } else if (this.pairsBySession.has(client.sessionId)) {
        client.send("matchmaking:error", { message: "O pareamento já foi iniciado; aguarde a conexão com a sala." });
      }
    });

    this.onMessage("matchmaking:host-ready", (client, payload: { pairId?: unknown }) => {
      const pair = this.pairsBySession.get(client.sessionId);
      if (!pair || pair.host.client.sessionId !== client.sessionId || payload?.pairId !== pair.id) return;
      pair.hostReady = true;
      pair.guest.client.send("matchmaking:found", {
        pairId: pair.id,
        roomId: pair.roomId,
        role: "guest",
      });
    });

    this.onMessage("matchmaking:guest-ready", (client, payload: { pairId?: unknown }) => {
      const pair = this.pairsBySession.get(client.sessionId);
      if (!pair || pair.guest.client.sessionId !== client.sessionId || payload?.pairId !== pair.id) return;
      this.pairsBySession.delete(pair.host.client.sessionId);
      this.pairsBySession.delete(pair.guest.client.sessionId);
    });

    this.onMessage("matchmaking:join-failed", (client, payload: { pairId?: unknown }) => {
      const pair = this.pairsBySession.get(client.sessionId);
      if (!pair || payload?.pairId !== pair.id) return;
      const opponent = pair.host.client.sessionId === client.sessionId ? pair.guest : pair.host;
      opponent.client.send("matchmaking:error", {
        message: "Não foi possível conectar o outro viajante à sala. Tente novamente.",
      });
      this.pairsBySession.delete(pair.host.client.sessionId);
      this.pairsBySession.delete(pair.guest.client.sessionId);
    });
  }

  onLeave(client: MatchmakingClient) {
    this.waiting.delete(client.sessionId);
    if (this.pairingPlayers.has(client.sessionId)) {
      this.cancelledPairingSessions.add(client.sessionId);
      return;
    }
    const pair = this.pairsBySession.get(client.sessionId);
    if (!pair || pair.hostReady) return;

    const opponent = pair.host.client.sessionId === client.sessionId ? pair.guest : pair.host;
    opponent.client.send("matchmaking:error", {
      message: "O outro viajante se desconectou durante o pareamento. Tente novamente.",
    });
    this.pairsBySession.delete(pair.host.client.sessionId);
    this.pairsBySession.delete(pair.guest.client.sessionId);
  }

  private addToSearch(client: MatchmakingClient, payload: unknown) {
    if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
      client.send("matchmaking:error", { message: "Os dados de identidade são inválidos." });
      return;
    }
    const identity = payload as AnonymousIdentityInput;
    const identityError = validateAnonymousIdentity(identity);
    if (identityError) {
      client.send("matchmaking:error", { message: identityError });
      return;
    }

    const sessionToken = identity.sessionToken as string;
    if (
      this.waiting.has(client.sessionId)
      || this.pairingPlayers.has(client.sessionId)
      || this.pairsBySession.has(client.sessionId)
    ) {
      client.send("matchmaking:error", { message: "Você já está em uma busca de viajante." });
      return;
    }
    if (
      [...this.waiting.values(), ...this.pairingPlayers.values()]
        .some((player) => player.sessionToken === sessionToken)
    ) {
      client.send("matchmaking:error", { message: "Esta identidade já está procurando uma partida." });
      return;
    }

    this.waiting.set(client.sessionId, { client, sessionToken });
    client.send("matchmaking:searching");
    void this.pairWaitingPlayers();
  }

  private async pairWaitingPlayers() {
    if (this.processingQueue) return;
    this.processingQueue = true;
    try {
      while (this.waiting.size >= 2) {
        const [first, second] = Array.from(this.waiting.values()).slice(0, 2);
        this.waiting.delete(first.client.sessionId);
        this.waiting.delete(second.client.sessionId);
        this.pairingPlayers.set(first.client.sessionId, first);
        this.pairingPlayers.set(second.client.sessionId, second);

        const [host, guest] = chooseMatchmakingHost() === "host"
          ? [first, second]
          : [second, first];
        const pairId = randomUUID();
        const creatorToken = randomBytes(32).toString("hex");

        try {
          const room = await matchMaker.createRoom("pvp", { creatorToken });
          const firstCancelled = this.cancelledPairingSessions.delete(first.client.sessionId);
          const secondCancelled = this.cancelledPairingSessions.delete(second.client.sessionId);
          this.pairingPlayers.delete(first.client.sessionId);
          this.pairingPlayers.delete(second.client.sessionId);
          if (firstCancelled || secondCancelled) {
            const remaining = firstCancelled ? second : first;
            const remainingWasCancelled = firstCancelled && secondCancelled;
            if (
              !remainingWasCancelled
              && this.clients.some((roomClient) => roomClient.sessionId === remaining.client.sessionId)
            ) {
              this.waiting.set(remaining.client.sessionId, remaining);
              remaining.client.send("matchmaking:searching");
            }
            continue;
          }

          const pair: MatchmakingPair = {
            id: pairId,
            roomId: room.roomId,
            host,
            guest,
            hostReady: false,
          };
          this.pairsBySession.set(host.client.sessionId, pair);
          this.pairsBySession.set(guest.client.sessionId, pair);
          host.client.send("matchmaking:found", {
            pairId,
            roomId: room.roomId,
            role: "host",
            creatorToken,
          });
        } catch (error) {
          this.cancelledPairingSessions.delete(first.client.sessionId);
          this.cancelledPairingSessions.delete(second.client.sessionId);
          this.pairingPlayers.delete(first.client.sessionId);
          this.pairingPlayers.delete(second.client.sessionId);
          const message = error instanceof Error ? error.message : "Não foi possível criar a sala PvP.";
          if (this.clients.some((roomClient) => roomClient.sessionId === host.client.sessionId)) {
            host.client.send("matchmaking:error", { message });
          }
          if (this.clients.some((roomClient) => roomClient.sessionId === guest.client.sessionId)) {
            guest.client.send("matchmaking:error", { message });
          }
        }
      }
    } finally {
      this.processingQueue = false;
    }
  }
}
