import { Client, type Room } from "@colyseus/sdk";
import type { BattleState } from "@raccoon/combat-engine";

export type PvpBattleSnapshot = BattleState;
export type PvpBattlePresentation = {
  music: string;
  background: string;
};

export type MultiplayerStatus =
  | "connecting"
  | "connected"
  | "disconnected"
  | "unavailable";

export type ConnectionState = {
  connectedPlayers: number;
};

export type AnonymousIdentity = {
  displayName: string;
  avatarId: string;
  sessionToken: string;
};

export type PvpParticipantSnapshot = {
  sessionId: string;
  isHost: boolean;
  displayName: string;
  avatarId: string;
  role: "host" | "guest" | "spectator";
  connected: boolean;
  ready: boolean;
  team: PvpTeamMemberSnapshot[];
};

export type PvpTeamMemberSnapshot = {
  characterId: string;
  weaponId: string;
  hatId: string;
};

export type PvpLobbyState = {
  code: string;
  phase: "preparation" | "countdown" | "combat";
  countdown: number;
  playerCount: number;
  spectatorCount: number;
  participants: PvpParticipantSnapshot[];
};

const identityStorageKey = "raccoon-quest-pvp-identity-v1";

export function multiplayerServerUrl(): string {
  const configured = import.meta.env.VITE_MULTIPLAYER_SERVER_URL as string | undefined;
  return configured?.trim() || "ws://127.0.0.1:2567";
}

export function createSessionToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (value) =>
    value.toString(16).padStart(2, "0"),
  ).join("");
}

export function readSavedIdentity(): AnonymousIdentity | null {
  try {
    const saved = window.localStorage.getItem(identityStorageKey);
    if (!saved) return null;
    const identity = JSON.parse(saved) as Partial<AnonymousIdentity>;
    if (
      typeof identity.displayName === "string"
      && typeof identity.avatarId === "string"
      && typeof identity.sessionToken === "string"
      && /^[a-f0-9]{64}$/i.test(identity.sessionToken)
    ) {
      return {
        displayName: identity.displayName,
        avatarId: identity.avatarId,
        sessionToken: identity.sessionToken,
      };
    }
  } catch {
    return null;
  }
  return null;
}

export function saveIdentity(identity: AnonymousIdentity): void {
  window.localStorage.setItem(identityStorageKey, JSON.stringify(identity));
}

export async function connectToConnectionRoom(
  onStatus: (status: MultiplayerStatus) => void,
  onState: (state: ConnectionState) => void,
): Promise<Room | null> {
  onStatus("connecting");

  try {
    const client = new Client(multiplayerServerUrl());
    const room = await client.joinOrCreate("connection", { region: "global" });

    onStatus("connected");
    onState({
      connectedPlayers: Number(room.state?.connectedPlayers ?? 0),
    });

    room.onStateChange((state: unknown) => {
      const connectionState = state as { connectedPlayers?: number };
      onState({
        connectedPlayers: Number(connectionState.connectedPlayers ?? 0),
      });
    });

    room.onLeave(() => onStatus("disconnected"));
    return room;
  } catch {
    onStatus("unavailable");
    return null;
  }
}

export async function createPrivatePvpRoom(identity: AnonymousIdentity): Promise<Room> {
  const client = new Client(multiplayerServerUrl());
  return client.create("pvp", {
    role: "host",
    ...identity,
    creatorToken: createSessionToken(),
  });
}

export async function joinPrivatePvpRoom(
  code: string,
  identity: AnonymousIdentity,
): Promise<Room> {
  const client = new Client(multiplayerServerUrl());
  return client.joinById(code.trim().toUpperCase(), identity);
}

export async function connectToMatchmakingRoom(): Promise<Room> {
  const client = new Client(multiplayerServerUrl());
  return client.joinOrCreate("matchmaking", { region: "global" });
}

export async function joinMatchedPvpRoom(
  roomId: string,
  role: "host" | "guest",
  identity: AnonymousIdentity,
  creatorToken?: string,
): Promise<Room> {
  const client = new Client(multiplayerServerUrl());
  return client.joinById(roomId, {
    ...identity,
    role,
    ...(creatorToken ? { creatorToken } : {}),
  });
}
