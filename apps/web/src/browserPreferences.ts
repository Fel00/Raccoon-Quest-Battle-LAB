import { companions, hats, pipVariations, weapons } from "@raccoon/game-data";
import {
  createDefaultTeam,
  validateTeam,
  type TeamMemberSelection,
  type TeamSelection,
} from "@raccoon/game-rules";

const storageKey = "raccoon-quest-browser-preferences-v1";
const characterIds = new Set([...pipVariations, ...companions].map((character) => character.id));
const hatIds = new Set(hats.map((hat) => hat.id));
const weaponIds = new Set(weapons.map((weapon) => weapon.id));

export type BrowserPreferences = {
  musicVolume: number;
  team: TeamSelection;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseMember(value: unknown): TeamMemberSelection {
  if (!isRecord(value) || typeof value.characterId !== "string" || !characterIds.has(value.characterId)) {
    throw new Error("Personagem inválido.");
  }
  if (value.hatId !== undefined && (typeof value.hatId !== "string" || !hatIds.has(value.hatId))) {
    throw new Error("Chapéu inválido.");
  }
  if (value.weaponId !== undefined && (typeof value.weaponId !== "string" || !weaponIds.has(value.weaponId))) {
    throw new Error("Arma inválida.");
  }
  return {
    characterId: value.characterId,
    ...(typeof value.hatId === "string" ? { hatId: value.hatId } : {}),
    ...(typeof value.weaponId === "string" ? { weaponId: value.weaponId } : {}),
  };
}

function parseTeam(value: unknown): TeamSelection {
  if (!isRecord(value)
    || typeof value.name !== "string"
    || !value.name.trim()
    || value.mode !== "pve"
    || !Array.isArray(value.members)
    || value.members.length !== 4) {
    throw new Error("Equipe inválida.");
  }
  const team: TeamSelection = {
    name: value.name.trim(),
    mode: "pve",
    members: [
      parseMember(value.members[0]),
      parseMember(value.members[1]),
      parseMember(value.members[2]),
      parseMember(value.members[3]),
    ],
  };
  if (validateTeam(team).length > 0) throw new Error("Equipe inválida.");
  return team;
}

export function readBrowserPreferences(
  storage: Pick<Storage, "getItem"> = window.localStorage,
): BrowserPreferences {
  const fallback: BrowserPreferences = {
    musicVolume: 0.35,
    team: createDefaultTeam("Equipe de teste"),
  };
  try {
    const saved = storage.getItem(storageKey);
    if (!saved) return fallback;
    const value: unknown = JSON.parse(saved);
    if (!isRecord(value) || value.version !== 1) return fallback;
    return {
      musicVolume: typeof value.musicVolume === "number"
        && Number.isFinite(value.musicVolume)
        ? Math.min(1, Math.max(0, value.musicVolume))
        : fallback.musicVolume,
      team: parseTeam(value.team),
    };
  } catch (error) {
    console.error("Não foi possível carregar as preferências do navegador.", error);
    return fallback;
  }
}

export function writeBrowserPreferences(
  preferences: BrowserPreferences,
  storage: Pick<Storage, "setItem"> = window.localStorage,
): void {
  try {
    storage.setItem(storageKey, JSON.stringify({
      version: 1,
      musicVolume: Math.min(1, Math.max(0, preferences.musicVolume)),
      team: preferences.team,
    }));
  } catch (error) {
    console.error("Não foi possível salvar as preferências do navegador.", error);
  }
}
