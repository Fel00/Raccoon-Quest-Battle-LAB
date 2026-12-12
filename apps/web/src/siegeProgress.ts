import { companions, hats, pipVariations, siegeBosses, weapons } from "@raccoon/game-data";
import type { TeamMemberSelection, TeamSelection } from "@raccoon/game-rules";

const storageKey = "raccoon-quest-siege-progress-v1";
const characterIds = new Set([...pipVariations, ...companions].map((character) => character.id));
const hatIds = new Set(hats.map((hat) => hat.id));
const weaponIds = new Set(weapons.map((weapon) => weapon.id));

export type SiegeVictoryRecord = {
  team: TeamSelection["members"];
};

export type SiegeBossProgress = {
  unlockedAscension: number;
  victories: Record<string, SiegeVictoryRecord>;
};

export type SiegeProgress = {
  version: 1;
  bosses: Record<string, SiegeBossProgress>;
};

export type SiegeRewardKind = "character" | "hat" | "weapon";

export type SiegeReward = {
  bossId: string;
  ascension: number;
  kind: SiegeRewardKind;
  id: string;
  name: string;
};

export const siegeRewards: SiegeReward[] = [
  { bossId: "castor-patriarca-siege", ascension: 4, kind: "hat", id: "elmo-rei-castor", name: "Elmo do Rei Castor" },
  { bossId: "castor-patriarca-siege", ascension: 9, kind: "weapon", id: "machado-desmatador", name: "Machado do Desmatador" },
  { bossId: "besta-siege", ascension: 4, kind: "character", id: "besta", name: "A Besta" },
  { bossId: "besta-siege", ascension: 9, kind: "hat", id: "pele-besta", name: "Pele da Fera Imortal" },
  { bossId: "rei-rato-siege", ascension: 7, kind: "hat", id: "capa-submundo", name: "Capa do Submundo" },
  { bossId: "serpente-siege", ascension: 4, kind: "character", id: "serpente", name: "A Serpente" },
  { bossId: "serpente-siege", ascension: 9, kind: "hat", id: "olhos-serpente", name: "Olhos da Serpente" },
  { bossId: "falso-profeta-siege", ascension: 4, kind: "character", id: "falso-profeta", name: "O Falso Profeta" },
  { bossId: "falso-profeta-siege", ascension: 9, kind: "hat", id: "manto-arauto", name: "Manto do Arauto" },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function createDefaultSiegeProgress(): SiegeProgress {
  return {
    version: 1,
    bosses: Object.fromEntries(siegeBosses.map((boss) => [
      boss.id,
      { unlockedAscension: 1, victories: {} },
    ])),
  };
}

export function getSiegeBossProgress(progress: SiegeProgress, bossId: string): SiegeBossProgress {
  return progress.bosses[bossId] ?? { unlockedAscension: 1, victories: {} };
}

export function getSiegeVictory(
  progress: SiegeProgress,
  bossId: string,
  ascension: number,
): SiegeVictoryRecord | undefined {
  return getSiegeBossProgress(progress, bossId).victories[String(ascension)];
}

export function recordSiegeVictory(
  progress: SiegeProgress,
  bossId: string,
  ascension: number,
  team: TeamSelection["members"],
): SiegeProgress {
  const boss = siegeBosses.find((candidate) => candidate.id === bossId);
  if (!boss || !boss.ascensions.some((step) => step.level === ascension)) {
    throw new Error("Não foi possível registrar uma ascensão inválida do Cerco.");
  }
  const bossProgress = getSiegeBossProgress(progress, bossId);
  if (ascension > bossProgress.unlockedAscension) {
    throw new Error("Não foi possível registrar uma ascensão bloqueada do Cerco.");
  }
  const maxLevel = boss.ascensions.at(-1)?.level ?? 1;
  return {
    version: 1,
    bosses: {
      ...progress.bosses,
      [bossId]: {
        unlockedAscension: Math.min(maxLevel, Math.max(bossProgress.unlockedAscension, ascension + 1)),
        victories: {
          ...bossProgress.victories,
          [ascension]: {
            team: [
              { ...team[0] },
              { ...team[1] },
              { ...team[2] },
              { ...team[3] },
            ],
          },
        },
      },
    },
  };
}

export function getSiegeReward(kind: SiegeRewardKind, id: string): SiegeReward | undefined {
  return siegeRewards.find((reward) => reward.kind === kind && reward.id === id);
}

export function getSiegeRewardLock(
  kind: SiegeRewardKind,
  id: string,
  progress: SiegeProgress,
): { reward: SiegeReward; message: string } | undefined {
  const reward = getSiegeReward(kind, id);
  if (!reward || getSiegeVictory(progress, reward.bossId, reward.ascension)) return undefined;
  const boss = siegeBosses.find((candidate) => candidate.id === reward.bossId);
  return {
    reward,
    message: `Bloqueado: ${reward.name}. Vença ${boss?.name ?? "o chefe"} na Ascensão ${reward.ascension} do Cerco para desbloquear.`,
  };
}

export function getTeamSiegeRewardLocks(
  team: TeamSelection,
  progress: SiegeProgress,
): Array<{ memberIndex: number; reward: SiegeReward; message: string }> {
  const locks: Array<{ memberIndex: number; reward: SiegeReward; message: string }> = [];
  team.members.forEach((member, memberIndex) => {
    const equipment: Array<{ kind: "hat" | "weapon"; id?: string }> = [
      { kind: "hat", id: member.hatId },
      { kind: "weapon", id: member.weaponId },
    ];
    const selections: Array<{ kind: SiegeRewardKind; id?: string }> = [
      { kind: "character", id: member.characterId },
      ...equipment,
    ];
    for (const selection of selections) {
      if (!selection.id) continue;
      const lock = getSiegeRewardLock(selection.kind, selection.id, progress);
      if (lock) locks.push({ memberIndex, ...lock });
    }
  });
  return locks;
}

function parseTeamMember(value: unknown): TeamMemberSelection {
  if (!isRecord(value)
    || typeof value.characterId !== "string"
    || !characterIds.has(value.characterId)) {
    throw new Error("A equipe de uma vitória do Cerco contém um personagem inválido.");
  }
  if (value.hatId !== undefined && (typeof value.hatId !== "string" || !hatIds.has(value.hatId))) {
    throw new Error("A equipe de uma vitória do Cerco contém um chapéu inválido.");
  }
  if (value.weaponId !== undefined && (typeof value.weaponId !== "string" || !weaponIds.has(value.weaponId))) {
    throw new Error("A equipe de uma vitória do Cerco contém uma arma inválida.");
  }
  return {
    characterId: value.characterId,
    ...(typeof value.hatId === "string" ? { hatId: value.hatId } : {}),
    ...(typeof value.weaponId === "string" ? { weaponId: value.weaponId } : {}),
  };
}

function parseVictoryTeam(value: unknown): TeamSelection["members"] {
  if (!Array.isArray(value) || value.length !== 4) {
    throw new Error("A equipe de uma vitória do Cerco precisa ter quatro personagens.");
  }
  return [
    parseTeamMember(value[0]),
    parseTeamMember(value[1]),
    parseTeamMember(value[2]),
    parseTeamMember(value[3]),
  ];
}

function parseSiegeProgress(value: unknown): SiegeProgress {
  if (!isRecord(value) || value.version !== 1 || !isRecord(value.bosses)) {
    throw new Error("Formato de progresso do Cerco inválido.");
  }
  const progress = createDefaultSiegeProgress();
  for (const boss of siegeBosses) {
    const savedBoss = value.bosses[boss.id];
    if (savedBoss === undefined) continue;
    if (!isRecord(savedBoss)
      || !Number.isInteger(savedBoss.unlockedAscension)
      || typeof savedBoss.unlockedAscension !== "number"
      || !isRecord(savedBoss.victories)) {
      throw new Error(`Progresso inválido para ${boss.name}.`);
    }
    const maxLevel = boss.ascensions.at(-1)?.level ?? 1;
    const unlockedAscension = savedBoss.unlockedAscension;
    if (unlockedAscension < 1 || unlockedAscension > maxLevel) {
      throw new Error(`Progresso inválido para ${boss.name}.`);
    }
    const victories: Record<string, SiegeVictoryRecord> = {};
    for (const [levelKey, savedVictory] of Object.entries(savedBoss.victories)) {
      const level = Number(levelKey);
      if (!Number.isInteger(level)
        || !boss.ascensions.some((step) => step.level === level)
        || level > unlockedAscension
        || !isRecord(savedVictory)) {
        throw new Error(`Registro de vitória inválido para ${boss.name}.`);
      }
      victories[levelKey] = { team: parseVictoryTeam(savedVictory.team) };
    }
    progress.bosses[boss.id] = { unlockedAscension, victories };
  }
  return progress;
}

export function readSiegeProgress(
  storage?: Pick<Storage, "getItem">,
): { progress: SiegeProgress; error: string | null } {
  try {
    const saved = (storage ?? window.localStorage).getItem(storageKey);
    if (!saved) return { progress: createDefaultSiegeProgress(), error: null };
    return { progress: parseSiegeProgress(JSON.parse(saved)), error: null };
  } catch (error) {
    console.error("Não foi possível carregar o progresso do Cerco.", error);
    return {
      progress: createDefaultSiegeProgress(),
      error: `Não foi possível carregar o progresso do Cerco: ${error instanceof Error ? error.message : "erro desconhecido"}`,
    };
  }
}

export function writeSiegeProgress(
  progress: SiegeProgress,
  storage?: Pick<Storage, "setItem">,
): string | null {
  try {
    (storage ?? window.localStorage).setItem(storageKey, JSON.stringify(progress));
    return null;
  } catch (error) {
    return `Não foi possível salvar o progresso do Cerco: ${error instanceof Error ? error.message : "erro desconhecido"}`;
  }
}

export function clearSiegeProgress(
  storage?: Pick<Storage, "removeItem">,
): string | null {
  try {
    (storage ?? window.localStorage).removeItem(storageKey);
    return null;
  } catch (error) {
    return `Não foi possível excluir o progresso do Cerco: ${error instanceof Error ? error.message : "erro desconhecido"}`;
  }
}
