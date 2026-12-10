import { companions, hats, pipVariations, weapons } from "@raccoon/game-data";
import type { BattleMode, TeamSelection, TeamMemberSelection } from "@raccoon/game-rules";

export type SavedTeam = {
  id: string;
  name: string;
  mode: BattleMode;
  members: TeamSelection["members"];
};

export type SavedTeamsReadResult = {
  teams: SavedTeam[];
  error: string | null;
};

const storageKey = "raccoon-quest-saved-teams-v1";
const teamExportFormat = "raccoon-quest-team";
const teamsExportFormat = "raccoon-quest-team-list";
const characterIds = new Set([...pipVariations, ...companions].map((character) => character.id));
const hatIds = new Set(hats.map((hat) => hat.id));
const weaponIds = new Set(weapons.map((weapon) => weapon.id));

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseMember(value: unknown): TeamMemberSelection {
  if (!isRecord(value) || typeof value.characterId !== "string") {
    throw new Error("Cada espaço da equipe precisa conter um identificador de personagem.");
  }
  if (value.characterId && !characterIds.has(value.characterId)) {
    throw new Error(`Personagem desconhecido: ${value.characterId}.`);
  }
  if (value.hatId !== undefined && (typeof value.hatId !== "string" || !hatIds.has(value.hatId))) {
    throw new Error("A equipe contém um chapéu desconhecido.");
  }
  if (value.weaponId !== undefined && (typeof value.weaponId !== "string" || !weaponIds.has(value.weaponId))) {
    throw new Error("A equipe contém uma arma desconhecida.");
  }
  return {
    characterId: value.characterId,
    ...(typeof value.hatId === "string" ? { hatId: value.hatId } : {}),
    ...(typeof value.weaponId === "string" ? { weaponId: value.weaponId } : {}),
  };
}

function parseSavedTeam(value: unknown): SavedTeam {
  if (!isRecord(value)
    || typeof value.id !== "string"
    || typeof value.name !== "string"
    || !value.name.trim()
    || (value.mode !== "pve" && value.mode !== "pvp" && value.mode !== "siege")
    || !Array.isArray(value.members)
    || value.members.length !== 4) {
    throw new Error("Formato de equipe inválido.");
  }
  const [first, second, third, fourth] = value.members;
  return {
    id: value.id,
    name: value.name.trim(),
    mode: value.mode,
    members: [
      parseMember(first),
      parseMember(second),
      parseMember(third),
      parseMember(fourth),
    ],
  };
}

export function createSavedTeamId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `team-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function cloneTeamMembers(members: TeamSelection["members"]): TeamSelection["members"] {
  return [
    { ...members[0] },
    { ...members[1] },
    { ...members[2] },
    { ...members[3] },
  ];
}

export function createSavedTeam(name: string, team: TeamSelection): SavedTeam {
  return {
    id: createSavedTeamId(),
    name: name.trim(),
    mode: team.mode,
    members: cloneTeamMembers(team.members),
  };
}

export function parseSavedTeamImport(text: string): SavedTeam[] {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error("O arquivo não contém JSON válido.");
  }

  if (!isRecord(value) || value.version !== 1) {
    throw new Error("Formato de arquivo de equipe não reconhecido.");
  }
  if (value.format === teamExportFormat) return [parseSavedTeam(value.team)];
  if (value.format === teamsExportFormat && Array.isArray(value.teams)) {
    return value.teams.map(parseSavedTeam);
  }
  throw new Error("Formato de arquivo de equipe não reconhecido.");
}

export function readSavedTeams(): SavedTeamsReadResult {
  try {
    const saved = window.localStorage.getItem(storageKey);
    if (!saved) return { teams: [], error: null };
    const value: unknown = JSON.parse(saved);
    if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.teams)) {
      return { teams: [], error: "As equipes salvas estão em um formato inválido; importe um arquivo de backup." };
    }
    return { teams: value.teams.map(parseSavedTeam), error: null };
  } catch (error) {
    return {
      teams: [],
      error: `Não foi possível carregar as equipes salvas: ${error instanceof Error ? error.message : "erro desconhecido"}`,
    };
  }
}

export function writeSavedTeams(teams: SavedTeam[]): string | null {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify({ version: 1, teams }));
    return null;
  } catch (error) {
    return `Não foi possível salvar os times no navegador: ${error instanceof Error ? error.message : "erro desconhecido"}`;
  }
}

export function exportSavedTeam(team: SavedTeam): string {
  return JSON.stringify({ format: teamExportFormat, version: 1, team }, null, 2);
}

export function exportSavedTeams(teams: SavedTeam[]): string {
  return JSON.stringify({ format: teamsExportFormat, version: 1, teams }, null, 2);
}
