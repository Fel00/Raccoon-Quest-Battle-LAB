import { useEffect, useMemo, useRef, useState } from "react";
import type { Room } from "@colyseus/sdk";
import {
  applyAction,
  availableSummonSlots,
  buildPlayerCombatant,
  chooseEnemyAction,
  corvusHiringSummon,
  createBattle,
  dreamBeastSummon,
  getProofSources,
  isNegativeEffect,
  paGain,
  previewNextTurns,
  stat,
  startRound,
  toCombatAbility,
  toEquipmentCombatAbility,
  transformationSetup,
  type AbilityDef,
  type BattleState,
  type CombatantState,
  type CombatantSetup,
  type SideId,
  type StatName,
} from "@raccoon/combat-engine";
import {
  companions,
  enemies,
  hats,
  battleEncounters,
  getDailyExpedition,
  pipVariations,
  siegeBosses,
  weapons,
  type BattleEncounter,
  type CharacterRecord,
  type EncounterDifficulty,
  type EncounterStatMultipliers,
  type Equipment,
  type SiegeAscension,
  type SiegeBoss,
} from "@raccoon/game-data";
import {
  createDefaultTeam,
  resolveTeam,
  setTeamMember,
  validateTeam,
  type BattleMode,
  type TeamSelection,
} from "@raccoon/game-rules";
import {
  connectToConnectionRoom,
  connectToMatchmakingRoom,
  createSessionToken,
  createPrivatePvpRoom,
  joinMatchedPvpRoom,
  joinPrivatePvpRoom,
  multiplayerServerUrl,
  readSavedIdentity,
  saveIdentity,
  type AnonymousIdentity,
  type MultiplayerStatus,
  type PvpBattleSnapshot,
  type PvpBattlePresentation,
  type PvpLobbyState,
  type PvpParticipantSnapshot,
} from "./multiplayer/multiplayerClient.js";
import {
  cloneTeamMembers,
  createSavedTeam,
  createSavedTeamId,
  exportSavedTeam as serializeSavedTeam,
  exportSavedTeams as serializeSavedTeams,
  parseSavedTeamImport,
  readSavedTeams,
  writeSavedTeams,
  type SavedTeam,
  type SavedTeamsReadResult,
} from "./savedTeams.js";
import {
  readBrowserPreferences,
  writeBrowserPreferences,
} from "./browserPreferences.js";
import { buildCombatHighlights } from "./combatHighlights.js";
import {
  clearSiegeProgress,
  createDefaultSiegeProgress,
  getSiegeBossProgress,
  getSiegeVictory,
  readSiegeProgress,
  recordSiegeVictory,
  writeSiegeProgress,
  type SiegeProgress,
} from "./siegeProgress.js";
import { GuidePage } from "./GuidePage.js";
import {
  formatDamageTestValue,
  summarizeDamageTest,
  trainingDummyId,
  trainingDummyMaxHp,
  type DamageTestRound,
} from "./damageTest.js";

type Screen = "menu" | "pvp" | "team" | "encounters" | "siege" | "damage-test" | "guide" | "combat";
type GuideSection = "fundamentos" | "efeitos" | "personagens" | "inimigos" | "equipamentos";
type PvpEntryRequest =
  | { kind: "create" }
  | { kind: "join"; code: string }
  | { kind: "matchmaking" };
type PvpMenuView = "menu" | "join";
type SiegeRun = {
  bossId: string;
  ascension: number;
  team: TeamSelection["members"];
};

function canConjureMelora(state: BattleState, melora: CombatantState): boolean {
  const allies = state.combatants.filter((combatant) =>
    combatant.side === melora.side && combatant.alive && combatant.hp > 0,
  );
  const hiveAlive = allies.some((combatant) => combatant.spriteId === "colmeia-real");
  return !hiveAlive;
}

function isDamageTestBattle(battle: BattleState | null | undefined): boolean {
  return battle?.combatants.some((combatant) => combatant.spriteId === trainingDummyId) ?? false;
}

function formatMatchmakingDuration(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60).toString().padStart(2, "0");
  const seconds = (totalSeconds % 60).toString().padStart(2, "0");
  return `${minutes}:${seconds}`;
}

type SpriteFolder = "characters" | "enemies" | "hats" | "items" | "weapons";

type FloatingNumber = {
  id: string;
  text: string;
  kind: "physical" | "imaginary" | "heal" | "miss" | "pass" | "effect-applied" | "effect-ended" | "stunned";
  critical: boolean;
  targetId: string;
};

const combatStats: Array<{ key: StatName; label: string; percent?: boolean }> = [
  { key: "attack", label: "ATQ" },
  { key: "imagination", label: "IMG" },
  { key: "defense", label: "DEF" },
  { key: "speed", label: "VEL" },
  { key: "precision", label: "PREC", percent: true },
  { key: "critRate", label: "CRIT", percent: true },
];

const combatEffectNames: Record<string, string> = {
  bleed: "Sangramento",
  stun: "Atordoamento",
  hidden: "Escondido",
  threat: "Ameaça",
  "damage-immunity": "Imunidade a dano",
  guard: "Proteção",
  corrosion: "Corrosão",
  instability: "Instabilidade",
  "serpent-mark": "Marca da Serpente",
  "rules-of-pip": "Regras de Pip",
  "imagination-defense": "Defesa combinada",
  camouflage: "Camuflagem",
  "imaginary-barrier": "Barreira Imaginária",
  "next-damage-reduction": "Redução de dano",
  "stun-immunity": "Imunidade a Atordoamento",
  "critical-immunity": "Imunidade a críticos",
  "guardian-counter": "Contra-ataque do Guardião",
  "egg-strategy": "Estratégia de Chocar",
  "ability-seal": "Habilidade bloqueada",
  malediction: "Maldição",
  "healing-reduction": "Redução de cura",
  cooperation: "Cooperação",
  "grand-band": "Uma banda grandiosa",
  "hidden-immunity": "Imunidade a Escondido",
  evasion: "Evasão",
  "physical-reflection": "Reflexão física",
  witness: "Testemunha",
  "scene-swap-tragedy": "Troca de Cena: Tragédia",
  "scene-swap-comedy": "Troca de Cena: Comédia",
  "death-omen": "Presságio",
  plague: "Praga",
  fury: "Fúria",
  heat: "Calor",
  rhythm: "Ritmo",
  stat: "Alteração de atributo",
};

function displayHp(value: number): number {
  return Math.ceil(value);
}

function displayCombatStat(base: number, modifier: number, percent = false, roundDown = false): string {
  const format = (value: number) => String(roundDown ? Math.floor(value) : Math.round(value));
  const roundedModifier = Math.round(modifier);
  const adjustment = roundedModifier === 0 ? "" : `${roundedModifier > 0 ? "+" : ""}${format(modifier)}`;
  return `${format(base)}${adjustment}${percent ? "%" : ""}`;
}

function combatantSpriteId(combatant: CombatantState): string {
  if (!combatant.marketCrown) return combatant.spriteId;
  if (combatant.spriteId === "corvus") return "corvus-coroa";
  if (combatant.spriteId === "corvus-chefe") return "corvus-coroa-chefe";
  return combatant.spriteId;
}

const bossEnemySpriteIds = new Set([
  "maple",
  "corvus-chefe",
  "corvus-coroa-chefe",
  "castor-patriarca",
  "besta-chefe",
  "crocodilo-esgoto",
  "hazard-chefe",
  "rei-rato-chefe",
  "serpente-chefe",
  "guardia-lago",
  "porco-primogenito",
  "porco-meio",
  "porco-cacula",
  "touro-furioso",
  "falso-profeta-fazenda",
  "morte",
  "guerra",
  "peste",
  "fome",
]);

function isBossEnemy(combatant: CombatantState): boolean {
  return combatant.passives.includes("maple-bully")
    || bossEnemySpriteIds.has(combatantSpriteId(combatant));
}

function findCharacterRecord(id: string): CharacterRecord | undefined {
  return [...pipVariations, ...companions, ...enemies].find((character) => character.id === id);
}

function findAbilityRecord(abilityId: string) {
  return [...pipVariations, ...companions, ...enemies]
    .flatMap((character) => character.abilities)
    .find((ability) => ability.id === abilityId);
}

function equipmentPassiveId(equipmentId: string): string {
  return `equipment-${equipmentId}`;
}

function equipmentHasPassive(equipment: (typeof weapons)[number]): boolean {
  return /^passiva\b/i.test(equipment.passiveOrActive);
}

function equipmentForPassive(passiveId: string) {
  return [...weapons, ...hats].find((equipment) =>
    equipmentHasPassive(equipment) && equipmentPassiveId(equipment.id) === passiveId,
  );
}

function equipmentStatRows(equipment: (typeof weapons)[number]): { label: string; value: string }[] {
  const labels: Record<string, string> = {
    hp: "Vida",
    attack: "Ataque",
    imagination: "Imaginação",
    defense: "Defesa",
    speed: "Velocidade",
  };
  return Object.entries(equipment.stats)
    .filter((entry): entry is [string, number] => typeof entry[1] === "number" && entry[1] !== 0)
    .map(([key, value]) => ({
      label: labels[key] ?? key,
      value: `${value > 0 ? "+" : ""}${value}`,
    }));
}

function teamMemberCharacter(
  member: TeamSelection["members"][number],
  index: number,
): CharacterRecord | undefined {
  if (index === 0) {
    const variationId = hats.find((hat) => hat.id === member.hatId)?.enablesPipVariation ?? "pip-adventure";
    return pipVariations.find((pip) => pip.id === variationId);
  }
  return companions.find((character) => character.id === member.characterId);
}

function teamMemberStatRows(character: CharacterRecord, hat?: Equipment, weapon?: Equipment) {
  const format = (base: number, bonus: number) =>
    `${base}${bonus > 0 ? `+${bonus}` : bonus < 0 ? String(bonus) : ""}`;
  return [
    { key: "hp", label: "Vida", value: format(character.stats.hp, (hat?.stats.hp ?? 0) + (weapon?.stats.hp ?? 0)) },
    { key: "attack", label: "Ataque", value: format(character.stats.attack, (hat?.stats.attack ?? 0) + (weapon?.stats.attack ?? 0)) },
    { key: "imagination", label: "Imaginação", value: format(character.stats.imagination, (hat?.stats.imagination ?? 0) + (weapon?.stats.imagination ?? 0)) },
    { key: "defense", label: "Defesa", value: format(character.stats.defense, (hat?.stats.defense ?? 0) + (weapon?.stats.defense ?? 0)) },
    { key: "speed", label: "Velocidade", value: format(character.stats.speed, (hat?.stats.speed ?? 0) + (weapon?.stats.speed ?? 0)) },
    { key: "precision", label: "Precisão", value: `${character.stats.precision ?? 100}%` },
    { key: "critRate", label: "Crítico", value: `${character.stats.critRate ?? 10}%` },
  ];
}

function downloadJsonFile(filename: string, content: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: "application/json" }));
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

function safeFileName(value: string): string {
  return value.normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    || "equipe";
}

function describeBattleEvent(event: BattleState["events"][number]): { description: string; combatantIds: string[] } | null {
  const entry = (description: string, ...combatantIds: unknown[]) => ({
    description,
    combatantIds: combatantIds.filter((id): id is string => typeof id === "string" && id.length > 0),
  });
  const effectName: Record<string, string> = {
    bleed: "Sangramento",
    stun: "Atordoamento",
    hidden: "Escondido",
    threat: "Ameaça",
    malediction: "Maldição",
    "healing-reduction": "Cura recebida reduzida",
    cooperation: "Cooperação",
    "grand-band": "Uma banda grandiosa",
    "hidden-immunity": "Imunidade a Escondido",
    "field-effect-applied": "efeito de campo",
    "stun-immunity": "Imunidade a Atordoamento",
    "critical-immunity": "Imunidade a críticos",
    "guardian-counter": "Contra-ataque do Guardião",
    "egg-strategy": "Estratégia de Chocar",
    instability: "Instabilidade",
    corrosion: "Corrosão",
    camouflage: "Camuflagem",
    "imaginary-barrier": "Barreira Imaginária",
    "next-damage-reduction": "Redução do Próximo Dano",
    "imagination-defense": "Defesa combinada",
    "ability-seal": "Habilidade bloqueada",
    witness: "Testemunha",
    stat: "alteração de atributo",
    "sala-brincadeira": "Sala da brincadeira",
    "scene-swap-tragedy": "Troca de Cena: Tragédia",
    "scene-swap-comedy": "Troca de Cena: Comédia",
    "death-omen": "Presságio",
    plague: "Praga",
    fury: "Fúria",
    heat: "Calor",
    rhythm: "Ritmo",
  };
  const abilityName = (id: unknown) => {
    const abilityId = String(id ?? "");
    return findAbilityRecord(abilityId)?.name
      ?? equipmentForPassive(abilityId)?.mundaneName
      ?? weapons.find((weapon) => `equip-${weapon.id}` === abilityId)?.mundaneName
      ?? (abilityId || "habilidade");
  };

  switch (event.type) {
    case "ability-used":
      return entry(`usou ${abilityName(event.abilityId)}.`, event.combatantId);
    case "damage":
      return entry(`causou ${Math.round(Number(event.amount ?? 0))} de dano no alvo${event.critical ? " (crítico)" : ""}.`, event.attackerId, event.targetId);
    case "healed": {
      const restored = Math.round(Number(event.amount ?? 0));
      const overflow = Math.round(Number(event.overflow ?? 0));
      const healing = restored + overflow;
      const critical = event.critical ? " (crítico)" : "";
      if (overflow > 0) {
        const result = restored === 0
          ? "o alvo já estava com a Vida cheia"
          : `${overflow} PV excedentes`;
        return entry(
          `gerou ${healing} PV de cura; ${restored} PV recuperados (${result})${critical}.`,
          event.healerId,
          event.targetId,
        );
      }
      return entry(`curou o alvo em ${restored} PV${critical}.`, event.healerId, event.targetId);
    }
    case "bleed-damage":
      return entry(`sofreu ${Math.round(Number(event.amount ?? 0))} de dano por Sangramento.`, event.combatantId);
    case "effect-applied":
      return entry(`recebeu ${effectName[String(event.effect)] ?? String(event.effect)}.`, event.targetId);
    case "effect-ended":
      return entry(`${effectName[String(event.effect)] ?? String(event.effect)} terminou.`, event.combatantId);
    case "field-effect-applied":
      return entry(`Efeito de campo ativado: ${effectName[String(event.effect)] ?? String(event.effect)}.`);
    case "field-effect-ended":
      return entry(`Efeito de campo encerrado: ${effectName[String(event.effect)] ?? String(event.effect)} (${String(event.reason)}).`);
    case "passive-triggered":
      return entry(`ativou a passiva ${abilityName(event.passiveId)}.`, event.combatantId);
    case "proof-increased":
      return entry(`Prova aumentou para ${String(event.amount)}.`);
    case "love-proof-increased":
      return entry(`Provas de Amor da equipe ${String(event.side).toUpperCase()}: ${String(event.amount)}/${String(event.threshold)}.`);
    case "love-proof-reset":
      return entry(`Provas de Amor da equipe ${String(event.side).toUpperCase()} foram zeradas após o efeito do limite.`);
    case "resource-gained":
    case "resource-spent": {
      const gained = event.type === "resource-gained";
      const resourceNames: Record<string, string> = {
        fury: "Fúria",
        heat: "Calor",
        rhythm: "Ritmo",
      };
      const resource = resourceNames[String(event.resource)] ?? String(event.resource ?? "recurso");
      const total = event.total !== undefined
        ? ` (${String(event.total ?? 0)}/${String(event.maximum ?? 10)})`
        : "";
      return entry(`${gained ? "ganhou" : "gastou"} ${String(event.amount ?? 0)} ${resource}${total}.`, event.combatantId);
    }
    case "pa-gained":
      return entry(`ganhou ${String(event.amount ?? 0)} PA${event.sourceId ? ` por ${abilityName(event.sourceId)}` : ""}.`, event.targetId);
    case "battle-ended":
      if (event.endReason === "love-proof-completed") {
        return entry(`A equipe ${String(event.winner).toUpperCase()} alcançou 50 Provas de Amor e venceu.`);
      }
      if (event.endReason === "guardian-eliminated") {
        return entry(`A Guardiã do Lago foi eliminada; a equipe ${String(event.winner).toUpperCase()} venceu por Amor Puro.`);
      }
      return null;
    case "combatant-defeated":
      return entry(
        event.sourceId === "pressagio"
          ? "foi eliminado por Presságio."
          : event.sourceId === "love-proof-limit"
            ? "foi eliminado pelo limite de Provas de Amor."
            : "foi derrotado.",
        event.combatantId,
      );
    case "attack-missed":
      return entry(`errou ${abilityName(event.abilityId)} contra o alvo.`, event.attackerId, event.targetId);
    case "turn-passed":
      return entry("passou o turno.", event.combatantId);
    case "turn-stunned":
      return entry("perdeu o turno por Atordoamento.", event.combatantId);
    case "combatant-summoned":
      return entry(`invocou ${String(event.name ?? "um aliado")}.`, event.combatantId);
    case "combatant-expired":
      return entry("desapareceu ao fim da duração da manifestação.", event.combatantId);
    default:
      return null;
  }
}


const spriteExtensions = ["png", "webp", "jpg", "jpeg", "svg"];

function spriteSources(id: string, folder: SpriteFolder): string[] {
  const base = import.meta.env.BASE_URL;

  if (id === trainingDummyId) return [`${base}sprites/enemies/${trainingDummyId}.png`];
  return [
    ...spriteExtensions.map((extension) => `${base}sprites/${folder}/${id}.${extension}`),
    ...spriteExtensions.map((extension) => `${base}sprites/${id}.${extension}`),
    `${base}sprites/template.svg`,
  ];
}


function Sprite({
  id,
  name,
  folder = "characters",
}: {
  id: string;
  name: string;
  folder?: SpriteFolder;
}) {
  const sources = spriteSources(id, folder);
  const sourceKey = `${folder}/${id}`;
  const [failedSource, setFailedSource] = useState<{ key: string; index: number }>({ key: "", index: 0 });
  const sourceIndex = failedSource.key === sourceKey ? failedSource.index : 0;
  const source = sources[sourceIndex] ?? "/sprites/template.svg";

  return (
    <div className="sprite" title={name}>
      <img
        key={sourceKey}
        src={source}
        alt={`Retrato de ${name}`}
        onError={() => setFailedSource((current) => {
          const currentIndex = current.key === sourceKey ? current.index : 0;
          return { key: sourceKey, index: Math.min(currentIndex + 1, sources.length - 1) };
        })}
      />
    </div>
  );
}

function DamageTestRoundHistory({ rounds }: { rounds: DamageTestRound[] }) {
  if (rounds.length === 0) return <p className="damage-test-empty-history">Nenhuma rodada concluída ainda.</p>;
  return (
    <ol className="damage-test-round-list" aria-label="Dano causado por rodada">
      {rounds.map((entry) => (
        <li key={entry.round}>
          <span className="damage-test-round-label">Rodada {String(entry.round).padStart(2, "0")}</span>
          <span className="damage-test-bar" aria-hidden="true">
            <span style={{ width: `${Math.min(100, entry.damage / trainingDummyMaxHp * 100)}%` }} />
          </span>
          <strong>{formatDamageTestValue(entry.damage)}</strong>
        </li>
      ))}
    </ol>
  );
}

function MusicVolumeControl({ volume, onChange, compact = false }: { volume: number; onChange: (volume: number) => void; compact?: boolean }) {
  const [volumeBeforeMute, setVolumeBeforeMute] = useState(volume || 0.35);
  const muted = volume === 0;

  return (
    <div className={`music-volume${compact ? " compact" : ""}`}>
      <button
        type="button"
        className={`music-volume-icon${muted ? " muted" : ""}`}
        aria-label={muted ? "Ativar som da música" : "Silenciar música"}
        aria-pressed={muted}
        onClick={() => {
          if (muted) {
            onChange(volumeBeforeMute);
          } else {
            setVolumeBeforeMute(volume);
            onChange(0);
          }
        }}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path d="M3 9v6h4l5 4V5L7 9H3Z" />
          {muted ? (
            <path d="M16 9l6 6m0-6l-6 6" />
          ) : (
            <>
              <path d="M16 9a5 5 0 0 1 0 6" />
              <path d="M19 6a9 9 0 0 1 0 12" />
            </>
          )}
        </svg>
      </button>
      <div className="music-volume-popover">
        <input
          id="music-volume"
          aria-label="Volume da música"
          type="range"
          min="0"
          max="1"
          step="0.05"
          value={volume}
          onChange={(event) => {
            const nextVolume = Number(event.target.value);
            if (nextVolume > 0) setVolumeBeforeMute(nextVolume);
            onChange(nextVolume);
          }}
        />
      </div>
    </div>
  );
}

function PvpConnectionStatus({ status }: { status: MultiplayerStatus }) {
  const label =
    status === "connecting" ? "Conectando"
      : status === "connected" ? "Conectado"
        : status === "unavailable" ? "Servidor indisponível"
          : "Desconectado";

  return (
    <div className={`pvp-connection-status ${status}`} aria-live="polite">
      <span className="pvp-connection-dot" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

function PvpTeamPreview({ team }: { team: PvpParticipantSnapshot["team"] }) {
  if (team.length !== 4) return <p className="pvp-team-empty">Aguardando envio de equipe.</p>;

  return (
    <div className="pvp-team-preview">
      {team.map((member, index) => {
        const character = findCharacterRecord(member.characterId);
        const hat = hats.find((item) => item.id === member.hatId);
        const weapon = weapons.find((item) => item.id === member.weaponId);
        return (
          <article className="pvp-team-member" key={`${member.characterId}-${index}`}>
            <Sprite
              id={member.characterId}
              name={character?.name ?? member.characterId}
            />
            <div className="pvp-team-member-details">
              <strong>{character?.name ?? member.characterId}</strong>
              <div className="pvp-team-equipment">
                {weapon && (
                  <span>
                    <Sprite id={weapon.id} name={weapon.mundaneName} folder="weapons" />
                    {weapon.mundaneName}
                  </span>
                )}
                {hat && (
                  <span>
                    <Sprite id={hat.id} name={hat.mundaneName} folder="hats" />
                    {hat.mundaneName}
                  </span>
                )}
                {!weapon && !hat && <small>Sem equipamento</small>}
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}

function SiegeTeamPreview({ members }: { members: TeamSelection["members"] }) {
  return (
    <div className="siege-team-preview" aria-label="Personagens e equipamentos da equipe vencedora">
      {members.map((member, index) => {
        const character = teamMemberCharacter(member, index);
        const hat = hats.find((item) => item.id === member.hatId);
        const weapon = weapons.find((item) => item.id === member.weaponId);
        return (
          <div
            className="siege-team-member"
            key={`${member.characterId}-${index}`}
            title={character?.name ?? member.characterId}
          >
            {character && <Sprite id={character.id} name={character.name} />}
            <div className="siege-team-equipment">
              {hat && <Sprite id={hat.id} name={hat.mundaneName} folder="hats" />}
              {weapon && <Sprite id={weapon.id} name={weapon.mundaneName} folder="weapons" />}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function pvpTeamSelectionFromSnapshot(
  members: PvpParticipantSnapshot["team"],
): TeamSelection["members"] | null {
  if (members.length !== 4) return null;
  const memberSelection = (index: number): TeamSelection["members"][number] => ({
    characterId: members[index].characterId,
    ...(members[index].weaponId ? { weaponId: members[index].weaponId } : {}),
    ...(members[index].hatId ? { hatId: members[index].hatId } : {}),
  });
  return [memberSelection(0), memberSelection(1), memberSelection(2), memberSelection(3)];
}

function ModeCard({
  title,
  description,
  enabled,
  selected,
  onClick,
}: {
  title: string;
  description: string;
  enabled: boolean;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      className={`mode-card ${selected ? "selected" : ""}`}
      disabled={!enabled}
      onClick={onClick}
      type="button"
    >
      <strong>{title}</strong>
      <span>{description}</span>
      {!enabled && <small>Disponível em fase futura</small>}
    </button>
  );
}

// Performance cache for buildCombatantSetup
const combatantSetupCache = new Map<string, CombatantSetup>();

function buildCombatantSetupCacheKey(
  character: CharacterRecord,
  side: "a" | "b",
  instanceId: string,
  enableSummons: boolean,
): string {
  return `${character.id}|${side}|${instanceId}|${enableSummons}`;
}

function buildCombatantSetup(
  character: CharacterRecord,
  side: "a" | "b",
  instanceId = character.id,
  enableSummons = true,
): CombatantSetup {
  const cacheKey = buildCombatantSetupCacheKey(character, side, instanceId, enableSummons);
  const cached = combatantSetupCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const abilities = character.abilities.flatMap((source): AbilityDef[] => {
    if (!enableSummons && source.id === "reproducao-acelerada") return [];
    const combatAbility = toCombatAbility(source);
    if (!combatAbility) return [];
    if (enableSummons && source.id === "contratacao") {
      combatAbility.summon = corvusHiringSummon(side);
    } else if (enableSummons
      && (source.id === "manifestar-sonho" || source.id === "manifestar-sonho-chefe")) {
      combatAbility.summon = dreamBeastSummon(side);
    } else if (enableSummons && source.id === "chamar-reforcos") {
      const templates = ["castor-serrador", "castor-engenheiro"].map((id) => {
        const record = findCharacterRecord(id);
        if (!record) throw new Error(`Missing summon template in game data: ${id}`);
        return buildCombatantSetup(record, side, record.id, false);
      });
      combatAbility.summon = { templates, maxAlive: 1 };
    } else if (enableSummons && source.id === "barricada-troncos") {
      combatAbility.summon = {
        templates: [{
          id: "barricada-troncos",
          spriteFolder: "enemies",
          name: "Muralha de Troncos",
          side,
          maxHp: 100,
          attack: 0,
          imagination: 0,
          defense: 10,
          speed: 0,
          abilities: [],
        }],
        maxAlive: 1,
        initialEffects: [{ kind: "threat" }],
      };
    } else if (enableSummons && source.id === "reproducao-acelerada") {
      const record = findCharacterRecord("rato-celeiro");
      if (!record) throw new Error("Missing summon template in game data: rato-celeiro");
      combatAbility.summon = {
        templates: [buildCombatantSetup(record, side, record.id, false)],
        teamMaxAlive: 4,
      };
    }
    return [combatAbility];
  });
  const isEnemy = enemies.some((enemy) => enemy.id === character.id);
  const passiveIds = character.abilities
    .filter((ability) => ability.kind === "passive")
    .map((ability) => ability.id);
  const result: CombatantSetup = {
    id: instanceId,
    spriteId: character.spriteId ?? character.id,
    spriteFolder: isEnemy ? "enemies" : "characters",
    name: character.name,
    side,
    combatClass: character.class,
    maxHp: character.stats.hp,
    attack: character.stats.attack,
    imagination: character.stats.imagination,
    defense: character.stats.defense,
    speed: character.stats.speed,
    precision: character.stats.precision ?? 100,
    critRate: character.stats.critRate ?? 10,
    abilities,
    passives: passiveIds,
    transformation: transformationSetup(character),
    extraFlasks: passiveIds.includes("setup-laboratorio") ? 2 : 0,
  };
  combatantSetupCache.set(cacheKey, result);
  return result;
}

function encounterOpponents(encounter: BattleEncounter): CharacterRecord[] {
  return encounter.opponentIds.map((id) => {
    const character = findCharacterRecord(id);
    if (!character) throw new Error(`Encounter "${encounter.id}" references unknown combatant "${id}".`);
    return character;
  });
}

function encounterOpponentGroups(encounter: BattleEncounter): { character: CharacterRecord; count: number }[] {
  const groups = new Map<string, { character: CharacterRecord; count: number }>();
  for (const character of encounterOpponents(encounter)) {
    const existing = groups.get(character.id);
    if (existing) {
      existing.count += 1;
    } else {
      groups.set(character.id, { character, count: 1 });
    }
  }
  return [...groups.values()];
}

function isBossEncounter(encounter: BattleEncounter): boolean {
  return encounter.difficulty === "Chefe" || encounter.difficulty === "Lendário";
}

function encounterSceneStyle(background?: string) {
  if (!background) return undefined;
  return {
    backgroundImage: `linear-gradient(180deg, rgba(20, 33, 25, .12), rgba(20, 33, 25, .62)), url("${import.meta.env.BASE_URL}sprites/backgrounds/${encodeURIComponent(background.toLowerCase())}")`,
  };
}

function normalizeEncounterSearch(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");
}

function encounterMultiplierLabel(multipliers?: EncounterStatMultipliers): string {
  if (!multipliers) return "";
  const labels: Record<keyof EncounterStatMultipliers, string> = {
    hp: "Vida",
    attack: "Ataque",
    imagination: "Imaginação",
    defense: "Defesa",
    speed: "Velocidade",
  };
  return Object.entries(multipliers)
    .filter(([, multiplier]) => Math.round((multiplier - 1) * 100) !== 0)
    .map(([stat, multiplier]) => {
      const difference = Math.round((multiplier - 1) * 100);
      return `${labels[stat as keyof EncounterStatMultipliers]} ${difference >= 0 ? "+" : ""}${difference}%`;
    })
    .join(" · ");
}

function mergeEncounterMultipliers(
  base: EncounterStatMultipliers | undefined,
  daily: EncounterStatMultipliers | undefined,
): EncounterStatMultipliers {
  const merged = { ...base };
  for (const [stat, multiplier] of Object.entries(daily ?? {}) as Array<
    [keyof EncounterStatMultipliers, number]
  >) {
    merged[stat] = (merged[stat] ?? 1) * multiplier;
  }
  return merged;
}

function dailyModifiersForEncounter(
  expedition: ReturnType<typeof getDailyExpedition>,
  encounterId: string,
): EncounterStatMultipliers | undefined {
  return expedition.featuredEncounters.find((featured) => featured.encounterId === encounterId)?.multipliers;
}

export function buildEncounterCombatants(
  encounter: BattleEncounter,
  alliedCharacterIds: Set<string>,
  featuredMultipliers?: EncounterStatMultipliers,
): CombatantSetup[] {
  const occurrences = new Map<string, number>();
  const combatants = encounterOpponents(encounter).map((character) => {
    const occurrence = (occurrences.get(character.id) ?? 0) + 1;
    occurrences.set(character.id, occurrence);
    const instanceId = alliedCharacterIds.has(character.id)
      ? (occurrence === 1 ? `${character.id}-enemy` : `${character.id}-enemy-${occurrence}`)
      : (occurrence === 1 ? character.id : `${character.id}-${occurrence}`);
    return structuredClone(buildCombatantSetup(character, "b", instanceId));
  });
  const multipliers = mergeEncounterMultipliers(encounter.statusMultipliers, featuredMultipliers);
  for (const combatant of combatants) {
    if (multipliers.hp) {
      combatant.maxHp = Math.max(1, Math.round(combatant.maxHp * multipliers.hp));
      if (combatant.hp !== undefined) combatant.hp = Math.max(1, Math.round(combatant.hp * multipliers.hp));
    }
    if (multipliers.attack) combatant.attack *= multipliers.attack;
    if (multipliers.imagination) combatant.imagination *= multipliers.imagination;
    if (multipliers.defense) combatant.defense *= multipliers.defense;
    if (multipliers.speed) combatant.speed *= multipliers.speed;
  }
  return combatants;
}

export function buildSiegeCombatants(boss: SiegeBoss, ascension: number, alliedCharacterIds: Set<string>): CombatantSetup[] {
  const opponentIds = [...boss.opponentIds];
  if (boss.id === "castor-patriarca-siege" && ascension >= 1) {
    for (let index = 0; index < 4; index += 1) {
      opponentIds.push(Math.random() < 0.5 ? "castor-serrador" : "castor-engenheiro");
    }
  }
  if (boss.id === "rei-rato-siege" && ascension >= 1) {
    opponentIds.push("rato-guarda-costas", "rato-guarda-costas", "rato-guarda-costas");
  }
  if (boss.id === "serpente-siege" && ascension >= 1) opponentIds.push("crocodilo-esgoto");
  if (boss.id === "serpente-siege" && ascension >= 5) opponentIds.push("coelho-marcado");
  if (boss.id === "serpente-siege" && ascension >= 7) opponentIds.push("cao-marcado");
  if (boss.id === "falso-profeta-siege" && ascension >= 4) {
    opponentIds.push("acolita-leite", "fanatico-colheita");
  }
  if (boss.id === "falso-profeta-siege" && ascension >= 6) opponentIds.push("fanatico-colheita");
  if (boss.id === "falso-profeta-siege" && ascension >= 12) opponentIds.push("acolita-leite");
  if (boss.id === "besta-siege" && ascension >= 11) opponentIds.push("oswaldo");
  if (boss.id === "rei-rato-siege" && ascension >= 6) opponentIds.push("bass");

  const occurrences = new Map<string, number>();
  const combatants = opponentIds.map((id) => {
    const character = findCharacterRecord(id);
    if (!character) throw new Error(`Siege boss "${boss.id}" references unknown combatant "${id}".`);
    const occurrence = (occurrences.get(id) ?? 0) + 1;
    occurrences.set(id, occurrence);
    return structuredClone(buildCombatantSetup(character, "b", `${id}-siege-${occurrence}`));
  });
  const bossCombatant = combatants.find((combatant) => (combatant.spriteId ?? combatant.id) === boss.combatantId);
  if (!bossCombatant) throw new Error(`Siege boss "${boss.id}" is missing its configured combatant.`);
  const bossAbilities = bossCombatant.abilities ?? [];
  const bossPassives = bossCombatant.passives ?? [];
  bossCombatant.abilities = bossAbilities;
  bossCombatant.passives = bossPassives;
  const allies = combatants.filter((combatant) => combatant.id !== bossCombatant.id);
  const spriteId = (combatant: CombatantSetup) => combatant.spriteId ?? combatant.id;
  const has = (level: number) => ascension >= level;
  const alterAbility = (abilityId: string, change: (ability: AbilityDef) => AbilityDef) => {
    const ability = bossAbilities.find((candidate) => candidate.id === abilityId);
    if (ability) Object.assign(ability, change(ability));
  };
  const addAbility = (ability: AbilityDef) => bossAbilities.push(ability);

  if (boss.id === "castor-patriarca-siege") {
    if (has(2)) bossCombatant.maxHp = Math.round(bossCombatant.maxHp * 1.7);
    if (has(6)) bossCombatant.attack = Math.round(bossCombatant.attack * 1.2);
    if (has(8)) bossCombatant.speed += 2;
    if (has(11)) bossCombatant.attack += allies.filter((ally) => spriteId(ally).startsWith("castor-")).length * 10;
    if (has(11)) bossCombatant.critRate = (bossCombatant.critRate ?? 10) + 30;
    if (has(4)) for (const ally of allies) ally.attack = Math.round(ally.attack * 1.7);
    if (has(12)) for (const ally of allies) ally.maxHp *= 2;
    if (has(7)) {
      for (const castor of combatants.filter((combatant) => spriteId(combatant).startsWith("castor-"))) {
        const passives = castor.passives ?? [];
        castor.passives = passives;
        if (!passives.includes("siege-beaver-defense-break")) {
          passives.push("siege-beaver-defense-break");
        }
        if (has(8) && !passives.includes("siege-beaver-pa-on-hit")) {
          passives.push("siege-beaver-pa-on-hit");
        }
      }
      alterAbility("chamar-reforcos", (ability) => ({
        ...ability,
        summon: ability.summon && {
          ...ability.summon,
          templates: ability.summon.templates.map((template) => ({
            ...template,
            passives: [
              ...(template.passives ?? []),
              "siege-beaver-defense-break",
              ...(has(8) ? ["siege-beaver-pa-on-hit"] : []),
            ],
          })),
        },
      }));
    }
    if (has(3) || has(7)) {
      alterAbility("barricada-troncos", (ability) => ({
        ...ability,
        summon: ability.summon && {
          ...ability.summon,
          templates: ability.summon.templates.map((template) => ({
            ...template,
            defense: has(7) ? 80 : 40,
          })),
        },
      }));
    }
    if (has(9)) {
      bossCombatant.maxHp = Math.round(bossCombatant.maxHp * 1.7);
      bossCombatant.hp = bossCombatant.maxHp;
      bossPassives.push("siege-stun-immunity");
    }
    if (has(5)) bossPassives.push("siege-beaver-pa-on-ko");
    if (has(6)) bossPassives.push("siege-barricade-bleed");
    if (has(10)) bossPassives.push("siege-barricade-rage");
    if (has(11)) bossPassives.push("siege-beaver-dynamic-attack");
    if (has(13)) bossPassives.push("siege-beaver-threshold", "siege-beaver-threshold-barricade");
  }

  if (boss.id === "besta-siege") {
    if (has(1)) bossPassives.push("siege-bat-wave");
    if (has(4)) bossPassives.push("siege-no-alternate-skip");
    if (has(12)) bossPassives.push("siege-below-half-pa");
    if (has(13)) bossPassives.push("siege-protect-oswaldo");
    if (has(3)) {
      bossPassives.push("siege-bat-hp-500", "siege-beast-dream-summon");
      bossCombatant.maxHp += 500;
      bossCombatant.hp = bossCombatant.maxHp;
      alterAbility("manifestar-sonho-chefe", (ability) => ({
        ...ability,
        summon: ability.summon && {
          ...ability.summon,
          maxAlive: 2,
          teamMaxAlive: 2,
        },
      }));
      for (const ally of allies.filter((combatant) => combatant.spriteId === "morcego-vampiro")) {
        ally.maxHp += 500;
        ally.hp = ally.maxHp;
      }
    }
    if (has(5)) bossPassives.push("siege-bat-cap-4");
    if (has(2)) alterAbility("garra-fera-chefe", (ability) => ({
      ...ability,
      multiplier: (ability.multiplier ?? 1) * 1.5,
      conditionalMultiplier: ability.conditionalMultiplier && {
        ...ability.conditionalMultiplier,
        amount: ability.conditionalMultiplier.amount * 1.5,
      },
    }));
    if (has(7)) alterAbility("abocanhar-chefe", (ability) => ({ ...ability, multiplier: 2 }));
    if (has(6)) bossCombatant.speed += 2;
    if (has(9)) bossCombatant.speed += 2;
    if (has(10)) for (const combatant of combatants) combatant.attack += 20;
    if (has(8)) bossPassives.push("siege-stat-reduction-immunity");
    if (has(9)) addAbility({
      id: "rugido-primordial-siege",
      name: "Rugido Primordial",
      target: "enemies",
      power: "imaginary",
      multiplier: 0.5,
      effects: [{ kind: "bleed" }],
    });
    if (has(10)) {
      alterAbility("manifestar-sonho-chefe", (ability) => ({
        ...ability,
        summon: ability.summon && {
          ...ability.summon,
          durationTurns: 6,
          templates: ability.summon.templates.map((template) => ({
            ...template,
            maxHp: 750,
            hp: 750,
          })),
        },
      }));
    }
    if (has(11)) bossPassives.push("siege-beast-team-bleed");
    if (has(6)) bossPassives.push("siege-beast-bleed-cleanse-heal");
    if (has(13)) {
      const oswaldo = allies.find((ally) => spriteId(ally) === "oswaldo");
      if (oswaldo) {
        oswaldo.speed += 12;
        oswaldo.imagination = Math.round(oswaldo.imagination * 1.3);
      }
    }
    bossPassives.push(
      "siege-beast-team-damage",
      "siege-beast-bleed-heal-reduction",
    );
  }

  if (boss.id === "rei-rato-siege") {
    if (has(2)) bossCombatant.defense += 20;
    if (has(2)) bossPassives.push("siege-rat-hidden-on-ko");
    if (has(9)) bossPassives.push("siege-rat-damage-heal");
    if (has(3)) bossPassives.push("siege-copy-defense-penetration");
    if (has(7)) bossPassives.push("siege-rat-healing-reduction");
    if (has(5)) {
      bossPassives.push("siege-strong-leadership");
      alterAbility("lideranca-sombria", (ability) => ({
        ...ability,
        effects: ability.effects?.map((effect) => ({
          ...effect,
          amount: effect.stat === "speed" ? 4 : effect.stat === "critRate" ? 40 : effect.amount,
        })),
      }));
    }
    if (has(7)) {
      for (const ally of allies.filter((combatant) => spriteId(combatant) === "rato-esfomeado")) {
        ally.maxHp = Math.round(ally.maxHp * 1.5);
      }
    }
    if (has(6)) {
      const bass = allies.find((ally) => spriteId(ally) === "bass");
      if (bass) bass.speed += 5;
    }
    if (has(8)) {
      bossCombatant.attack += allies.filter((ally) => spriteId(ally).startsWith("rato-")).length * 10;
      bossPassives.push("siege-rat-dynamic-attack");
    }
    if (has(9)) bossPassives.push("siege-stun-immunity");
    if (has(10)) bossPassives.push("siege-king-75-revive");
    if (has(11)) bossPassives.push("siege-rat-gives-pa");
    if (has(13)) bossPassives.push("siege-rat-reinforce");
    if (has(12)) {
      for (const ability of bossAbilities) {
        if (ability.multiplier !== undefined) ability.multiplier *= 1.2;
      }
    }
    if (has(4) || has(13)) {
      const rat = findCharacterRecord("rato-esfomeado");
      if (!rat) throw new Error("Missing siege summon template: rato-esfomeado");
      const ratTemplate = buildCombatantSetup(rat, "b");
      if (has(7)) ratTemplate.maxHp = Math.round(ratTemplate.maxHp * 1.5);
      addAbility({
        id: "invocar-ratos-siege",
        name: "Convocar Ratos",
        target: "none",
        cost: 0,
        summon: {
          templates: [ratTemplate],
          maxAlive: 4,
          teamMaxAlive: has(13) ? 4 : 8,
        },
      });
    }
  }

  if (boss.id === "serpente-siege") {
    const crocodile = allies.find((combatant) => spriteId(combatant) === "crocodilo-esgoto");
    if (crocodile && has(1)) {
      crocodile.startingEffects = [
        { kind: "serpent-mark", sourceId: "serpent-siege-start-mark" },
        { kind: "stat", stat: "attack", amount: 20, sourceId: "serpent-siege-start-mark" },
        { kind: "stat", stat: "imagination", amount: 20, sourceId: "serpent-siege-start-mark" },
      ];
    }
    if (crocodile && has(3)) {
      crocodile.passives = [...(crocodile.passives ?? []), "siege-serpent-croc-pa-on-hit"];
    }
    if (crocodile && has(9)) {
      crocodile.passives = [...(crocodile.passives ?? []), "siege-serpent-croc-damage"];
    }
    if (has(4)) {
      bossCombatant.maxHp *= 2;
      bossCombatant.hp = bossCombatant.maxHp;
    }
    if (has(5)) bossCombatant.imagination += 30;
    if (has(7)) bossCombatant.imagination += allies
      .filter((ally) =>
        ally.startingEffects?.some((effect) => effect.kind === "serpent-mark")
        || ally.passives?.some((passive) =>
          passive === "portador-marca-cao" || passive === "portador-marca-coelho",
        ),
      )
      .length * 10;
    if (has(8)) {
      bossCombatant.speed += 2;
    }
    if (has(9)) bossPassives.push("siege-serpent-damage-heal");
    if (has(6)) alterAbility("fruto-chefe", (ability) => ({
      ...ability,
      effects: [...(ability.effects ?? []), { kind: "stat", stat: "speed", amount: -1, turns: 1 }],
    }));
    if (has(7)) bossPassives.push("siege-serpent-four-marks");
    if (has(2)) alterAbility("beijo-chefe", (ability) => ({
      ...ability,
      allyTargetEffect: ability.allyTargetEffect && {
        ...ability.allyTargetEffect,
        actorGainPA: 12,
      },
    }));
    if (has(10)) alterAbility("beijo-chefe", (ability) => ({ ...ability, multiplier: 3.5 }));
    if (has(11)) {
      for (const ability of bossAbilities) {
        if (ability.power) ability.critDamageBonus = (ability.critDamageBonus ?? 0) + 50;
      }
    }
    if (has(12)) bossPassives.push("siege-serpent-evasion");
    if (has(6)) bossPassives.push("siege-serpent-mark-retention-30");
    if (has(13)) {
      bossPassives.push("siege-no-fruit-status");
    }
  }

  if (boss.id === "falso-profeta-siege") {
    if (has(6)) {
      bossCombatant.maxHp = Math.round(bossCombatant.maxHp * 1.2);
      bossCombatant.hp = bossCombatant.maxHp;
    }
    if (has(12)) {
      bossCombatant.maxHp = Math.round(bossCombatant.maxHp * 1.2);
      bossCombatant.hp = bossCombatant.maxHp;
    }
    if (has(1)) alterAbility("barreira-destino-chefe", (ability) => ({
      ...ability,
      selfEffects: ability.selfEffects?.map((effect) => ({ ...effect, amount: 40 })),
    }));
    if (has(3)) {
      bossPassives.push("siege-void-proof");
      alterAbility("sopro-vazio-chefe", (ability) => ({ ...ability, precisionDelta: -30 }));
    }
    if (has(5)) alterAbility("oracao-sombria-chefe", (ability) => ({
      ...ability,
      heal: { stat: "defense", multiplier: 2.5 },
    }));
    if (has(7)) bossPassives.push("siege-stat-reduction-immunity", "siege-prophet-healing-bonus");
    if (has(10)) bossPassives.push("siege-proof-defense");
    if (has(13)) bossPassives.push("siege-proof-reactions");
    if (has(10)) bossCombatant.startingEffects = [
      { kind: "stat", stat: "defense", amount: 10 },
    ];
    if (has(9)) {
      alterAbility("sopro-vazio-chefe", (ability) => ({ ...ability, defenseReduction: 1 }));
      for (const fanatic of allies.filter((combatant) => spriteId(combatant) === "fanatico-colheita")) {
        fanatic.passives = [...(fanatic.passives ?? []), "siege-fanatic-damage"];
      }
    }
    if (has(11)) alterAbility("oracao-sombria-chefe", (ability) => ({
      ...ability,
      selfEffects: [{ kind: "next-damage-reduction", amount: 20 }],
    }));
  }

  const uniqueIds = new Set<string>();
  for (const combatant of combatants) {
    if (alliedCharacterIds.has(spriteId(combatant))) {
      combatant.id = `${combatant.id}-enemy`;
    }
    if (uniqueIds.has(combatant.id)) {
      let suffix = 2;
      while (uniqueIds.has(`${combatant.id}-${suffix}`)) suffix += 1;
      combatant.id = `${combatant.id}-${suffix}`;
    }
    uniqueIds.add(combatant.id);
  }
  return combatants;
}

function EquipmentPickerPanel({
  kind,
  options,
  selectedId,
  pipSlot,
  onSelect,
}: {
  kind: "hat" | "weapon";
  options: Equipment[];
  selectedId?: string;
  pipSlot: boolean;
  onSelect: (id: string | undefined) => void;
}) {
  const selected = options.find((item) => item.id === selectedId);
  const selectedStats = selected ? equipmentStatRows(selected) : [];
  const variation = kind === "hat" && selected?.enablesPipVariation
    ? pipVariations.find((pip) => pip.id === selected.enablesPipVariation)
    : undefined;
  const category = kind === "hat" ? "Chapéus" : "Armas";
  const folder = kind === "hat" ? "hats" : "weapons";

  return (
    <section className={`build-equipment-panel ${kind}`}>
      <header className="build-equipment-heading">
        <h3>{category}</h3>
        <span>{options.length} disponíveis</span>
      </header>
      <div className="build-equipment-content">
        <div className="build-equipment-detail">
          {selected ? (
            <>
              <div className="build-equipment-summary">
                <Sprite id={selected.id} name={selected.mundaneName} folder={folder} />
                <div className="build-equipment-names">
                  <span className="build-equipment-tier">Tier {selected.tier}</span>
                  <strong>{selected.mundaneName}</strong>
                  <small>{selected.name}</small>
                </div>
              </div>
              <div className="build-equipment-stats" aria-label="Bônus de atributos">
                {selectedStats.length > 0 ? selectedStats.map((stat) => (
                  <span key={stat.label}>
                    <strong>{stat.value}</strong>
                    {stat.label}
                  </span>
                )) : (
                  <span className="build-equipment-stats-empty">Nenhum bônus de atributo</span>
                )}
              </div>
              <p className="build-equipment-effect">{selected.passiveOrActive}</p>
              {pipSlot && variation && (
                <div className="build-pip-variation">
                  <Sprite id={variation.id} name={variation.name} />
                  <div>
                    <span>Variação de Pip</span>
                    <strong>{variation.name}</strong>
                    <small>{variation.race} · {variation.class}</small>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="build-equipment-empty">
              <span aria-hidden="true">×</span>
              <strong>Sem {kind === "hat" ? "chapéu" : "arma"}</strong>
              <small>Selecione um item na lista</small>
            </div>
          )}
        </div>
        <div className="build-equipment-options" role="group" aria-label={`${category} disponíveis`}>
          <button
            className={`build-equipment-option build-equipment-none${selected ? "" : " selected"}`}
            type="button"
            aria-label={`Desequipar ${kind === "hat" ? "chapéu" : "arma"}`}
            aria-pressed={!selected}
            onClick={() => onSelect(undefined)}
          >
            <span aria-hidden="true">×</span>
          </button>
          {options.map((item) => (
            <button
              className={`build-equipment-option${selected?.id === item.id ? " selected" : ""}`}
              key={item.id}
              type="button"
              title={item.mundaneName}
              aria-label={item.mundaneName}
              aria-pressed={selected?.id === item.id}
              onClick={() => onSelect(item.id)}
            >
              <Sprite id={item.id} name={item.mundaneName} folder={folder} />
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

function CatalogPicker({
  picker,
  team,
  mode,
  onClose,
  onSelect,
}: {
  picker: { index: number; kind: "character" | "weapon" | "hat" };
  team: TeamSelection;
  mode: BattleMode;
  onClose: () => void;
  onSelect: (member: TeamSelection["members"][number]) => void;
}) {
  const pipSlot = picker.index === 0;
  const initialMember = team.members[picker.index];
  const compatibleWithCharacter = (item: Equipment, member: TeamSelection["members"][number]) => {
    const character = teamMemberCharacter(member, picker.index);
    return (mode !== "pvp" || !item.bannedFromPvP)
      && ((pipSlot && item.kind === "hat")
        || !item.restrictions
        || Boolean(character && item.restrictions.includes(character.class)));
  };
  const normalizeMember = (member: TeamSelection["members"][number]) => ({
    ...member,
    hatId: hats.some((item) => item.id === member.hatId && compatibleWithCharacter(item, member))
      ? member.hatId
      : undefined,
    weaponId: weapons.some((item) => item.id === member.weaponId && compatibleWithCharacter(item, member))
      ? member.weaponId
      : undefined,
  });
  const [draftMember, setDraftMember] = useState(() => normalizeMember(initialMember));
  const character = teamMemberCharacter(draftMember, picker.index);
  const availableCharacters = companions.filter((companion) => {
    if (team.members.some((selected, index) => index !== picker.index && selected.characterId === companion.id)) {
      return false;
    }
    if (companion.class === "Demônio") {
      const demonAlreadySelected = team.members.some(
        (selected, index) => index !== picker.index
          && companions.find((candidate) => candidate.id === selected.characterId)?.class === "Demônio",
      );
      if (demonAlreadySelected) return false;
    }
    return true;
  });
  const availableHats = hats.filter((item) => compatibleWithCharacter(item, draftMember));
  const availableWeapons = weapons.filter((item) => compatibleWithCharacter(item, draftMember));
  const selectedHat = hats.find((item) => item.id === draftMember.hatId);
  const selectedWeapon = weapons.find((item) => item.id === draftMember.weaponId);
  const statRows = character ? teamMemberStatRows(character, selectedHat, selectedWeapon) : [];
  const characterSummons = character
    ? [...(character.summon ? [character.summon] : []), ...(character.summons ?? [])]
    : [];
  const transformationStatLabels: Record<string, string> = {
    hp: "Vida",
    attack: "Ataque",
    imagination: "Imaginação",
    defense: "Defesa",
    speed: "Velocidade",
  };
  const compactStatLabels: Record<string, string> = {
    hp: "VID",
    attack: "ATQ",
    imagination: "IMG",
    defense: "DEF",
    speed: "VEL",
    precision: "PREC",
    critRate: "CRIT",
  };

  function updateDraft(patch: Partial<TeamSelection["members"][number]>) {
    setDraftMember((current) => {
      const updated = setTeamMember(
        { ...team, mode },
        picker.index,
        { ...current, ...patch },
      ).members[picker.index];
      return normalizeMember(updated);
    });
  }

  const title = pipSlot ? "Configurar Pip" : "Formação do personagem";

  return (
    <div className="team-builder-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        className="team-build-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="team-build-header">
          <button className="back" type="button" onClick={onClose}>← Formação</button>
          <div>
            <p className="eyebrow">{pipSlot ? "Companheiro principal" : `Companheiro · Espaço ${picker.index + 1}`}</p>
            <h2>{character?.name ?? title}</h2>
          </div>
          <button
            className="primary"
            type="button"
            disabled={!character}
            onClick={() => onSelect(draftMember)}
          >
            Confirmar formação
          </button>
        </header>

        <div className={`team-build-layout${pipSlot ? " pip-slot" : ""}`}>
          {!pipSlot && (
            <aside className="build-character-rail" aria-label="Personagens compatíveis">
              {availableCharacters.map((companion) => (
                <button
                  className={`field-guide-character build-character-option${draftMember.characterId === companion.id ? " selected" : ""}`}
                  key={companion.id}
                  type="button"
                  title={`${companion.name}, ${companion.race}, ${companion.class}`}
                  aria-label={`${companion.name}, ${companion.race}, ${companion.class}`}
                  aria-pressed={draftMember.characterId === companion.id}
                  onClick={() => updateDraft({ characterId: companion.id })}
                >
                  <span className="field-guide-character-art build-character-option-art">
                    <Sprite id={companion.id} name={companion.name} folder="characters" />
                  </span>
                  <span className="field-guide-character-copy">
                    <strong>{companion.name}</strong>
                    <small>{companion.race} · {companion.class}</small>
                    <span className="field-guide-character-profile">{companion.profile}</span>
                    <span className="field-guide-card-stats">
                      {teamMemberStatRows(companion).map((row) => (
                        <span
                          key={row.key}
                          title={row.label}
                          aria-label={`${row.label}: ${row.value}`}
                        >
                          {compactStatLabels[row.key]} <b>{row.value}</b>
                        </span>
                      ))}
                    </span>
                    <span className="field-guide-card-ability-count">{companion.abilities.length} habilidades</span>
                  </span>
                </button>
              ))}
            </aside>
          )}

          <section className="build-character-detail" aria-label="Detalhes do personagem">
            {character ? (
              <>
                <div className="build-character-information">
                  <header className="field-guide-detail-hero">
                    <Sprite id={character.id} name={character.name} />
                    <div>
                      <p className="field-guide-eyebrow">Ficha de personagem</p>
                      <h2>{character.name}</h2>
                      <p>{character.race} · {character.class}</p>
                    </div>
                  </header>
                  <p className="field-guide-detail-profile">{character.profile}</p>
                  <h3>Status</h3>
                  <dl className="field-guide-stats">
                    {statRows.map((row) => (
                      <div key={row.key}>
                        <dt>{row.label}</dt>
                        <dd>{row.value}</dd>
                      </div>
                    ))}
                  </dl>
                  <h3>Habilidades</h3>
                  <div className="field-guide-abilities">
                    {character.abilities.map((ability) => (
                      <article className={`field-guide-ability ${ability.kind}`} key={ability.id}>
                        <div className="field-guide-ability-heading">
                          <strong>{ability.name}</strong>
                          <span>{ability.kind === "passive" ? "Passiva" : ability.paCost ? `${ability.paCost} PA` : "Ativa"}</span>
                        </div>
                        <p>{ability.description}</p>
                      </article>
                    ))}
                  </div>
                  {character.transformation && (
                    <section className="field-guide-related build-character-related" aria-label={`Transformação: ${character.transformation.name}`}>
                      <h3>Transformação: {character.transformation.name}</h3>
                      <div className="field-guide-detail-hero">
                        <Sprite
                          id={character.transformation.spriteId}
                          name={character.transformation.name}
                          folder={character.transformation.spriteFolder ?? "characters"}
                        />
                        <p>{character.transformation.race} · {character.transformation.class}<br />{character.transformation.profile}</p>
                      </div>
                      <p className="build-related-trigger">
                        {character.abilities.find((ability) => ability.kind === "passive")?.description}
                      </p>
                      <dl className="field-guide-stats">
                        {Object.entries(character.transformation.stats).map(([stat, value]) => (
                          <div key={stat}>
                            <dt>{transformationStatLabels[stat] ?? stat}</dt>
                            <dd>{value}{stat === "precision" || stat === "critRate" ? "%" : ""}</dd>
                          </div>
                        ))}
                      </dl>
                      <div className="field-guide-abilities">
                        {character.transformation.abilities.map((ability) => (
                          <article className={`field-guide-ability ${ability.kind}`} key={ability.id}>
                            <div className="field-guide-ability-heading">
                              <strong>{ability.name}</strong>
                              <span>{ability.kind === "passive" ? "Passiva" : ability.paCost ? `${ability.paCost} PA` : "Ativa"}</span>
                            </div>
                            <p>{ability.description}</p>
                          </article>
                        ))}
                      </div>
                    </section>
                  )}
                  {characterSummons.map((summon) => (
                    <section className="field-guide-related build-character-related" aria-label={`Invocação: ${summon.name}`} key={summon.spriteId}>
                      <h3>Invocação: {summon.name}</h3>
                      <div className="field-guide-detail-hero">
                        <Sprite
                          id={summon.spriteId}
                          name={summon.name}
                          folder={summon.spriteFolder ?? "characters"}
                        />
                        <p>{summon.class ? `${summon.race} · ${summon.class}` : summon.race}<br />{summon.profile}</p>
                      </div>
                      {summon.summonAbilityId && (
                        <p>Invocado por {character.abilities.find((ability) => ability.id === summon.summonAbilityId)?.name}.</p>
                      )}
                      <dl className="field-guide-stats">
                        {Object.entries(summon.stats).map(([stat, value]) => (
                          <div key={stat}>
                            <dt>{transformationStatLabels[stat] ?? stat}</dt>
                            <dd>{value}{stat === "precision" || stat === "critRate" ? "%" : ""}</dd>
                          </div>
                        ))}
                      </dl>
                      <div className="field-guide-abilities">
                        {summon.abilities.map((ability) => (
                          <article className={`field-guide-ability ${ability.kind}`} key={ability.id}>
                            <div className="field-guide-ability-heading">
                              <strong>{ability.name}</strong>
                              <span>{ability.kind === "passive" ? "Passiva" : ability.paCost ? `${ability.paCost} PA` : "Ativa"}</span>
                            </div>
                            <p>{ability.description}</p>
                          </article>
                        ))}
                      </div>
                    </section>
                  ))}
                </div>
              </>
            ) : (
              <p className="build-character-empty">Escolha um personagem na lista.</p>
            )}
          </section>

          <aside className="build-equipment-column" aria-label="Equipamentos">
            <EquipmentPickerPanel
              kind="hat"
              options={availableHats}
              selectedId={draftMember.hatId}
              pipSlot={pipSlot}
              onSelect={(hatId) => updateDraft({ hatId })}
            />
            <EquipmentPickerPanel
              kind="weapon"
              options={availableWeapons}
              selectedId={draftMember.weaponId}
              pipSlot={false}
              onSelect={(weaponId) => updateDraft({ weaponId })}
            />
          </aside>
        </div>
      </section>
    </div>
  );
}

function App() {
  const [initialPreferences] = useState(readBrowserPreferences);
  const [initialSiegeProgress] = useState(readSiegeProgress);
  const [screen, setScreen] = useState<Screen>("menu");
  const [mode, setMode] = useState<BattleMode>("pve");
  const [pvpStatus, setPvpStatus] = useState<MultiplayerStatus>("disconnected");
  const [connectedPlayers, setConnectedPlayers] = useState(0);
  const [pvpRoom, setPvpRoom] = useState<Awaited<ReturnType<typeof createPrivatePvpRoom>> | null>(null);
  const [pvpBattle, setPvpBattle] = useState<BattleState | null>(null);
  const [pvpBattlePresentation, setPvpBattlePresentation] = useState<PvpBattlePresentation | null>(null);
  const [pvpMyRole, setPvpMyRole] = useState<PvpParticipantSnapshot["role"] | null>(null);
  const [pvpMenuView, setPvpMenuView] = useState<PvpMenuView>("menu");
  const [pvpJoinCode, setPvpJoinCode] = useState("");
  const [pvpLobby, setPvpLobby] = useState<PvpLobbyState | null>(null);
  const [pvpError, setPvpError] = useState("");
  const [pvpNotice, setPvpNotice] = useState("");
  const [matchmakingStatus, setMatchmakingStatus] = useState<"idle" | "searching" | "matched">("idle");
  const [matchmakingStartedAt, setMatchmakingStartedAt] = useState<number | null>(null);
  const [matchmakingElapsedSeconds, setMatchmakingElapsedSeconds] = useState(0);
  const [anonymousIdentity, setAnonymousIdentity] = useState<AnonymousIdentity | null>(() => readSavedIdentity());
  const [identityName, setIdentityName] = useState(() => readSavedIdentity()?.displayName ?? "");
  const [identityAvatarId, setIdentityAvatarId] = useState(() => readSavedIdentity()?.avatarId ?? "pip-adventure");
  const [identityEditorOpen, setIdentityEditorOpen] = useState(false);
  const [pendingPvpEntry, setPendingPvpEntry] = useState<PvpEntryRequest | null>(null);
  const [team, setTeam] = useState<TeamSelection>(initialPreferences.team);
  const [pvpTeam, setPvpTeam] = useState<TeamSelection>(() => createDefaultTeam("Equipe PvP", "pvp"));
  const [savedTeamsState, setSavedTeamsState] = useState<SavedTeamsReadResult>(() => readSavedTeams());
  const [savedTeamPanelOpen, setSavedTeamPanelOpen] = useState(false);
  const [savedTeamName, setSavedTeamName] = useState("");
  const [savedTeamNotice, setSavedTeamNotice] = useState("");
  const [siegeProgress, setSiegeProgress] = useState(initialSiegeProgress.progress);
  const [siegeProgressNotice, setSiegeProgressNotice] = useState(initialSiegeProgress.error ?? "");
  const [teamBuilderNotice, setTeamBuilderNotice] = useState("");
  const savedTeamFileInputRef = useRef<HTMLInputElement>(null);
  const recordedSiegeRunRef = useRef<SiegeRun | null>(null);
  const matchmakingRoomRef = useRef<Room | null>(null);
  const matchmakingSoundContextRef = useRef<AudioContext | null>(null);
  const matchmakingAttemptRef = useRef(0);
  const matchmakingPairIdRef = useRef<string | null>(null);
  const pvpBattleStartedRef = useRef(false);
  const [teamEditorContext, setTeamEditorContext] = useState<"pve" | "pvp" | "damage-test">("pve");
  const [pvpTeamError, setPvpTeamError] = useState("");
  const [battle, setBattle] = useState<BattleState | null>(null);
  const [currentEncounterTitle, setCurrentEncounterTitle] = useState("");
  const [currentEncounterBackground, setCurrentEncounterBackground] = useState<string | undefined>();
  const [selectedEncounterId, setSelectedEncounterId] = useState<string | null>(() => battleEncounters[0]?.id ?? null);
  const [encounterDifficultyFilter, setEncounterDifficultyFilter] = useState<EncounterDifficulty | "all">("all");
  const [encounterSearch, setEncounterSearch] = useState("");
  const [selectedSiegeBossId, setSelectedSiegeBossId] = useState(siegeBosses[0]?.id ?? "");
  const [selectedSiegeAscension, setSelectedSiegeAscension] = useState(
    () => getSiegeBossProgress(initialSiegeProgress.progress, siegeBosses[0]?.id ?? "").unlockedAscension,
  );
  const [siegeRun, setSiegeRun] = useState<SiegeRun | null>(null);
  const [battleMusic, setBattleMusic] = useState<HTMLAudioElement | null>(null);
  const [battleMusicNeedsGesture, setBattleMusicNeedsGesture] = useState(false);
  const [musicVolume, setMusicVolume] = useState(initialPreferences.musicVolume);
  const [picker, setPicker] = useState<{
    index: number;
    kind: "character" | "weapon" | "hat";
  } | null>(null);
  const [guideSection, setGuideSection] = useState<GuideSection>("fundamentos");
  const ambientMusicRef = useRef<HTMLAudioElement | null>(null);
  const ambientTrackRef = useRef<string | null>(null);
  const battleMusicRef = useRef<HTMLAudioElement | null>(null);

  const resolved = useMemo(() => resolveTeam({ ...team, mode }), [team, mode]);
  const dailyExpedition = getDailyExpedition(new Date());
  const expeditionEncounters = [...battleEncounters, ...dailyExpedition.challenges];
  const encounterDifficultyOptions = Array.from(new Set(expeditionEncounters.map((encounter) => encounter.difficulty)));
  const normalizedEncounterSearch = normalizeEncounterSearch(encounterSearch.trim());
  const visibleEncounters = expeditionEncounters.filter((encounter) => {
    const matchesDifficulty = encounterDifficultyFilter === "all"
      || encounter.difficulty === encounterDifficultyFilter;
    const searchText = normalizeEncounterSearch(
      `${encounter.title} ${encounter.description} ${encounter.difficulty}`,
    );
    return matchesDifficulty && (!normalizedEncounterSearch || searchText.includes(normalizedEncounterSearch));
  });
  const selectedEncounter = visibleEncounters.find((encounter) => encounter.id === selectedEncounterId)
    ?? visibleEncounters[0]
    ?? null;
  const selectedEncounterModifierLabel = selectedEncounter
    ? encounterMultiplierLabel(mergeEncounterMultipliers(
      selectedEncounter.statusMultipliers,
      dailyModifiersForEncounter(dailyExpedition, selectedEncounter.id),
    ))
    : "";
  const editorTeam = teamEditorContext === "pvp" ? pvpTeam : team;
  const editorMode: BattleMode = teamEditorContext === "pvp" ? "pvp" : mode;
  const editorResolved = useMemo(
    () => resolveTeam({ ...editorTeam, mode: editorMode }),
    [editorTeam, editorMode],
  );
  const myPvpParticipant = pvpLobby?.participants.find((participant) => participant.sessionId === pvpRoom?.sessionId);
  const myPvpTeamSubmitted = Boolean(myPvpParticipant && myPvpParticipant.team.length === 4);
  const isPvpHost = Boolean(myPvpParticipant?.isHost);
  const isPvpCombat = pvpBattle !== null || (
    pvpMyRole !== "spectator" && pvpLobby?.phase === "combat"
  );
  const pvpPlayerSide: SideId = pvpMyRole === "guest" ? "b" : "a";
  const activePvpCombatant = pvpBattle?.combatants.find((combatant) => combatant.id === pvpBattle.activeId);
  const canActInPvp = (pvpMyRole === "host" || pvpMyRole === "guest")
    && activePvpCombatant?.side === pvpPlayerSide;
  const canCancelPendingMatchmaking = matchmakingStatus === "matched" && !pvpRoom && !pvpLobby;
  const keepPvpConnection = screen === "pvp"
    || (screen === "team" && teamEditorContext === "pvp")
    || (screen === "combat" && isPvpCombat);
  const selectedSiegeBoss = siegeBosses.find((boss) => boss.id === selectedSiegeBossId) ?? siegeBosses[0];
  const selectedSiegeCharacter = selectedSiegeBoss
    ? findCharacterRecord(selectedSiegeBoss.combatantId)
    : undefined;
  const selectedSiegeBossProgress = selectedSiegeBoss
    ? getSiegeBossProgress(siegeProgress, selectedSiegeBoss.id)
    : undefined;
  const selectedSiegeAscensionData = selectedSiegeBoss?.ascensions
    .find((ascension) => ascension.level === selectedSiegeAscension);
  const selectedSiegeVictory = selectedSiegeBoss
    ? getSiegeVictory(siegeProgress, selectedSiegeBoss.id, selectedSiegeAscension)
    : undefined;
  const selectedSiegeModifiers = selectedSiegeBoss?.ascensions
    .filter((ascension) => ascension.level <= selectedSiegeAscension) ?? [];
  const combatScreenBattle = isPvpCombat ? pvpBattle : battle;
  const combatSiegeBoss = siegeRun
    ? siegeBosses.find((boss) => boss.id === siegeRun.bossId)
    : undefined;
  const nextCombatSiegeAscension = siegeRun && combatSiegeBoss
    ? combatSiegeBoss.ascensions.find((ascension) => ascension.level === siegeRun.ascension + 1)
    : undefined;

  useEffect(() => {
    if (!keepPvpConnection) return;

    let cancelled = false;
    let activeRoom: Awaited<ReturnType<typeof connectToConnectionRoom>> = null;
    void connectToConnectionRoom(
      setPvpStatus,
      (state) => setConnectedPlayers(state.connectedPlayers),
    ).then((room) => {
      if (cancelled) {
        if (room) void room.leave();
        return;
      }
      activeRoom = room;
    });

    return () => {
      cancelled = true;
      if (activeRoom) void activeRoom.leave();
    };
  }, [keepPvpConnection]);

  useEffect(() => {
    if (matchmakingStatus !== "searching" || matchmakingStartedAt === null) return;
    const timer = window.setInterval(() => {
      setMatchmakingElapsedSeconds(Math.floor((Date.now() - matchmakingStartedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [matchmakingStartedAt, matchmakingStatus]);

  function updateMode(next: BattleMode) {
    setMode(next);
    setTeam((current) => ({ ...current, mode: next }));
  }

  function prepareMatchmakingSound() {
    if (typeof window === "undefined" || !window.AudioContext) return;
    const context = matchmakingSoundContextRef.current
      ?? new window.AudioContext();
    matchmakingSoundContextRef.current = context;
    if (context.state === "suspended") {
      void context.resume().catch((error: unknown) => {
        console.warn("Não foi possível ativar o áudio de pareamento.", error);
      });
    }
  }

  function playMatchmakingSuccessSound() {
    const context = matchmakingSoundContextRef.current;
    if (!context || context.state === "closed") return;
    const play = () => {
      const start = context.currentTime;
      [659.25, 880, 1174.66].forEach((frequency, index) => {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        const noteStart = start + index * 0.12;
        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(frequency, noteStart);
        gain.gain.setValueAtTime(0.0001, noteStart);
        gain.gain.exponentialRampToValueAtTime(0.13, noteStart + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, noteStart + 0.34);
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.start(noteStart);
        oscillator.stop(noteStart + 0.35);
      });
    };

    if (context.state === "suspended") {
      void context.resume().then(play).catch((error: unknown) => {
        console.warn("Não foi possível reproduzir o áudio de pareamento.", error);
      });
    } else {
      play();
    }
  }

  function resetMatchmaking(message?: string) {
    matchmakingAttemptRef.current += 1;
    const room = matchmakingRoomRef.current;
    if (room && matchmakingPairIdRef.current) {
      room.send("matchmaking:join-failed", { pairId: matchmakingPairIdRef.current });
    }
    matchmakingRoomRef.current = null;
    matchmakingPairIdRef.current = null;
    if (room) void room.leave();
    setMatchmakingStatus("idle");
    setMatchmakingStartedAt(null);
    setMatchmakingElapsedSeconds(0);
    setPvpNotice("");
    if (message) setPvpError(message);
  }

  function handleMatchmakingFound(payload: unknown, attempt: number, identity: AnonymousIdentity) {
    if (attempt !== matchmakingAttemptRef.current || typeof payload !== "object" || payload === null) return;
    const assignment = payload as {
      pairId?: unknown;
      roomId?: unknown;
      role?: unknown;
      creatorToken?: unknown;
    };
    if (
      typeof assignment.pairId !== "string"
      || typeof assignment.roomId !== "string"
      || (assignment.role !== "host" && assignment.role !== "guest")
      || (assignment.role === "host" && typeof assignment.creatorToken !== "string")
    ) {
      resetMatchmaking("O servidor enviou dados inválidos para o pareamento.");
      return;
    }

    matchmakingPairIdRef.current = assignment.pairId;
    setMatchmakingStatus("matched");
    setMatchmakingStartedAt(null);
    playMatchmakingSuccessSound();
    void (async () => {
      try {
        const role = assignment.role as "host" | "guest";
        const room = await joinMatchedPvpRoom(
          assignment.roomId as string,
          role,
          identity,
          role === "host" ? assignment.creatorToken as string : undefined,
        );
        if (attempt !== matchmakingAttemptRef.current) {
          await room.leave();
          return;
        }
        watchPvpState(room);
        const matchmakingRoom = matchmakingRoomRef.current;
        if (matchmakingRoom) {
          matchmakingRoom.send(
            role === "host" ? "matchmaking:host-ready" : "matchmaking:guest-ready",
            { pairId: assignment.pairId },
          );
          matchmakingRoomRef.current = null;
          matchmakingPairIdRef.current = null;
          void matchmakingRoom.leave();
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : "Não foi possível entrar na sala encontrada.";
        resetMatchmaking(`Viajante encontrado, mas a conexão à sala falhou: ${message}`);
      }
    })();
  }

  async function beginMatchmaking(identity: AnonymousIdentity) {
    if (pvpStatus !== "connected") {
      setPvpError("Conecte-se ao servidor antes de procurar outro viajante.");
      return;
    }
    if (matchmakingStatus === "searching" || matchmakingRoomRef.current) return;

    prepareMatchmakingSound();
    const attempt = ++matchmakingAttemptRef.current;
    setPvpError("");
    setPvpNotice("");
    setMatchmakingStatus("searching");
    setMatchmakingStartedAt(Date.now());
    setMatchmakingElapsedSeconds(0);

    try {
      const room = await connectToMatchmakingRoom();
      if (attempt !== matchmakingAttemptRef.current) {
        await room.leave();
        return;
      }
      matchmakingRoomRef.current = room;
      room.onMessage("matchmaking:searching", () => {
        setPvpNotice("Busca iniciada. Aguardando outro viajante...");
      });
      room.onMessage("matchmaking:found", (payload: unknown) => {
        handleMatchmakingFound(payload, attempt, identity);
      });
      room.onMessage("matchmaking:error", (payload: { message?: string }) => {
        if (attempt !== matchmakingAttemptRef.current) return;
        resetMatchmaking(payload.message ?? "A busca por viajante foi interrompida.");
      });
      room.onMessage("matchmaking:cancelled", () => {
        if (attempt === matchmakingAttemptRef.current) resetMatchmaking();
      });
      room.onLeave(() => {
        if (attempt === matchmakingAttemptRef.current && matchmakingRoomRef.current === room) {
          resetMatchmaking("A conexão com a busca de viajante foi encerrada.");
        }
      });
      room.send("matchmaking:search", identity);
    } catch (error) {
      if (attempt !== matchmakingAttemptRef.current) return;
      const message = error instanceof Error ? error.message : "Não foi possível iniciar a busca por viajante.";
      resetMatchmaking(message);
    }
  }

  function cancelMatchmaking() {
    const room = matchmakingRoomRef.current;
    if (room) room.send("matchmaking:cancel");
    resetMatchmaking();
    setPvpNotice("");
  }

  function watchPvpState(room: Awaited<ReturnType<typeof createPrivatePvpRoom>>) {
    setPvpRoom(room);
    setPvpBattle(null);
    setPvpBattlePresentation(null);
    pvpBattleStartedRef.current = false;
    setPvpMyRole(null);
    const readState = (state: unknown) => {
      const lobby = state as Partial<PvpLobbyState>;
      const participants = Array.from(lobby.participants ?? []) as PvpParticipantSnapshot[];
      const currentParticipant = participants.find((participant) => participant.sessionId === room.sessionId);
      setPvpMyRole(currentParticipant?.role ?? null);
      setPvpLobby({
        code: String(lobby.code ?? room.roomId),
        phase: lobby.phase === "combat" || lobby.phase === "countdown" ? lobby.phase : "preparation",
        countdown: Number(lobby.countdown ?? 0),
        playerCount: Number(lobby.playerCount ?? 0),
        spectatorCount: Number(lobby.spectatorCount ?? 0),
        participants,
      });
    };
    readState(room.state);
    room.onStateChange(readState);
    room.onMessage("pvp:error", (payload: { message?: string }) => {
      setPvpError(payload.message ?? "A operação do lobby foi recusada pelo servidor.");
    });
    room.onMessage("pvp:notice", (payload: { message?: string }) => {
      setPvpNotice(payload.message ?? "A preparação terminou.");
    });
    room.onMessage("pvp:team-saved", () => {
      setPvpError("");
      setPvpTeamError("");
      setPvpNotice("Equipe validada e compartilhada no lobby.");
    });
    room.onMessage("pvp:battle-presentation", (presentation: PvpBattlePresentation) => {
      if (
        typeof presentation?.music !== "string"
        || typeof presentation.background !== "string"
      ) {
        setPvpError("O servidor enviou dados de apresentação de batalha inválidos.");
        return;
      }
      setPvpBattlePresentation(presentation);
      setCurrentEncounterBackground(presentation.background);
      setCurrentEncounterTitle("Combate PvP Online");
      playBattleMusic(presentation.music);
    });
    room.onMessage("pvp:battle-state", (snapshot: PvpBattleSnapshot) => {
      setPvpBattle(structuredClone(snapshot));
      setCurrentEncounterTitle("Combate PvP Online");
      setSiegeRun(null);
      setPvpError("");
      if (!pvpBattleStartedRef.current) {
        pvpBattleStartedRef.current = true;
        setScreen("combat");
      }
    });
    room.onMessage("pvp:rematch", () => {
      stopBattleMusic();
      setPvpBattle(null);
      setPvpBattlePresentation(null);
      pvpBattleStartedRef.current = false;
      setPvpError("");
      setPvpNotice("A sala voltou à preparação. O HOST pode ajustar os jogadores e iniciar outra batalha.");
      setScreen("pvp");
    });
    room.onMessage("pvp:role", (payload: { role?: string; isHost?: boolean }) => {
      if (payload.role !== "host" && payload.role !== "guest" && payload.role !== "spectator") return;
      setPvpMyRole(payload.role);
      setPvpNotice(payload.isHost
        ? `Você agora é o HOST e está ${payload.role === "spectator" ? "assistindo" : "jogando"}.`
        : payload.role === "spectator"
          ? "Você agora está assistindo à sala."
          : `Você foi promovido a jogador ${payload.role === "host" ? "1" : "2"}.`);
    });
    room.onMessage("pvp:kicked", (payload: { message?: string }) => {
      setPvpNotice(payload.message ?? "Você foi removido da sala pelo HOST.");
    });
    room.onLeave((code) => {
      if (code === 4000) {
        stopBattleMusic();
        setPvpRoom(null);
        setPvpBattle(null);
        setPvpBattlePresentation(null);
        setPvpLobby(null);
        setPvpMyRole(null);
        setMatchmakingStatus("idle");
        setMatchmakingStartedAt(null);
        setMatchmakingElapsedSeconds(0);
        setPvpMenuView("menu");
        setScreen("pvp");
      }
    });
    room.send("pvp:sync");
  }

  async function completePvpEntry(request: PvpEntryRequest, identity: AnonymousIdentity) {
    setPvpError("");
    setPvpNotice("");
    if (request.kind === "matchmaking") {
      await beginMatchmaking(identity);
      return;
    }
    if (pvpStatus !== "connected") {
      setPvpError("Conecte-se ao servidor antes de realizar operações multiplayer.");
      return;
    }
    try {
      const room = request.kind === "create"
        ? await createPrivatePvpRoom(identity)
        : await joinPrivatePvpRoom(request.code, identity);
      watchPvpState(room);
    } catch (error) {
      setPvpError(error instanceof Error ? error.message : "Não foi possível entrar na sala.");
    }
  }

  function beginPvpEntry(request: PvpEntryRequest) {
    setPvpError("");
    if (request.kind !== "matchmaking" && canCancelPendingMatchmaking) resetMatchmaking();
    if (request.kind === "matchmaking") prepareMatchmakingSound();
    if (anonymousIdentity) {
      void completePvpEntry(request, anonymousIdentity);
      return;
    }
    setPendingPvpEntry(request);
    setIdentityName("");
    setIdentityAvatarId("pip-adventure");
    setIdentityEditorOpen(true);
  }

  function beginJoinPvpRoom() {
    const code = pvpJoinCode.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) {
      setPvpError("Informe um código válido com 6 caracteres.");
      return;
    }
    beginPvpEntry({ kind: "join", code });
  }

  function editAnonymousIdentity() {
    setPendingPvpEntry(null);
    setIdentityName(anonymousIdentity?.displayName ?? "");
    setIdentityAvatarId(anonymousIdentity?.avatarId ?? "pip-adventure");
    setIdentityEditorOpen(true);
    setPvpError("");
  }

  function cancelIdentityEditor() {
    setIdentityEditorOpen(false);
    setPendingPvpEntry(null);
    setPvpError("");
  }

  async function confirmAnonymousIdentity() {
    const displayName = identityName.trim();
    if (Array.from(displayName).length < 1 || Array.from(displayName).length > 20) {
      setPvpError("O nome deve ter entre 1 e 20 caracteres.");
      return;
    }
    if (/[\u0000-\u001f\u007f]/.test(displayName)) {
      setPvpError("O nome não pode conter caracteres de controle.");
      return;
    }
    const avatarExists = [...pipVariations, ...companions].some((character) => character.id === identityAvatarId);
    if (!avatarExists) {
      setPvpError("Selecione um avatar válido.");
      return;
    }

    const identity: AnonymousIdentity = {
      displayName,
      avatarId: identityAvatarId,
      sessionToken: anonymousIdentity?.sessionToken ?? createSessionToken(),
    };
    try {
      saveIdentity(identity);
      setAnonymousIdentity(identity);
      setIdentityEditorOpen(false);
      setPvpError("");
      if (pendingPvpEntry) await completePvpEntry(pendingPvpEntry, identity);
      setPendingPvpEntry(null);
    } catch (error) {
      setPvpError(error instanceof Error ? error.message : "Não foi possível salvar sua identidade neste navegador.");
    }
  }

  async function handleLeavePvpRoom() {
    if (pvpRoom) await pvpRoom.leave();
    stopBattleMusic();
    setPvpRoom(null);
    setPvpBattle(null);
    setPvpBattlePresentation(null);
    pvpBattleStartedRef.current = false;
    setPvpMyRole(null);
    setPvpLobby(null);
    setPvpNotice("");
    setMatchmakingStatus("idle");
    setMatchmakingStartedAt(null);
    setMatchmakingElapsedSeconds(0);
    setPvpMenuView("menu");
  }

  async function handleBackFromPvp() {
    if (identityEditorOpen) {
      cancelIdentityEditor();
      return;
    }
    if (matchmakingStatus === "searching" || canCancelPendingMatchmaking) {
      if (matchmakingStatus === "searching") cancelMatchmaking();
      else resetMatchmaking();
      setScreen("menu");
      return;
    }
    if (pvpLobby) {
      if (!window.confirm("Deseja sair da sala multiplayer?")) return;
      if (pvpRoom) {
        await handleLeavePvpRoom();
      } else {
        setPvpLobby(null);
        setPvpMyRole(null);
        setPvpNotice("");
      }
      return;
    }
    if (pvpMenuView !== "menu") {
      setPvpMenuView("menu");
      setPvpError("");
      setPvpJoinCode("");
      return;
    }
    setScreen("menu");
  }

  async function handleCopyInvite() {
    if (!pvpLobby?.code) return;
    try {
      await navigator.clipboard.writeText(pvpLobby.code);
      setPvpNotice("Código do convite copiado.");
    } catch (error) {
      setPvpError(error instanceof Error ? `Não foi possível copiar o convite: ${error.message}` : "Não foi possível copiar o convite.");
    }
  }

  function handlePvpReady() {
    if (pvpStatus !== "connected" || !pvpRoom || !pvpLobby || !pvpMyRole || pvpMyRole === "spectator") return;
    pvpRoom.send("pvp:ready", { ready: !myPvpParticipant?.ready });
    setPvpError("");
  }

  function handleStartPvp() {
    if (pvpStatus !== "connected" || !pvpRoom || !isPvpHost) return;
    pvpRoom.send("pvp:start");
    setPvpError("");
  }

  function handlePvpRematch() {
    if (pvpStatus !== "connected" || !pvpRoom || !isPvpHost) return;
    pvpRoom.send("pvp:rematch");
    setPvpError("");
  }

  function handleAssignPvpRole(sessionId: string, role: PvpParticipantSnapshot["role"]) {
    if (pvpStatus !== "connected" || !pvpRoom || !isPvpHost || pvpLobby?.phase !== "preparation") return;
    pvpRoom.send("pvp:assign-role", { sessionId, role });
    setPvpError("");
  }

  function handleKickPvpParticipant(sessionId: string) {
    if (pvpStatus !== "connected" || !pvpRoom || !isPvpHost) return;
    if (!window.confirm("Deseja remover este usuário da sala?")) return;
    pvpRoom.send("pvp:kick", { sessionId });
    setPvpError("");
  }

  function openPvpTeamEditor() {
    if (
      pvpStatus !== "connected"
      || !pvpRoom
      || !pvpLobby
      || pvpLobby.phase !== "preparation"
      || !pvpMyRole
      || pvpMyRole === "spectator"
    ) {
      setPvpError("Somente jogadores conectados podem montar uma equipe.");
      return;
    }
    const savedTeam = myPvpParticipant?.team;
    const savedMembers = savedTeam && pvpTeamSelectionFromSnapshot(savedTeam);
    if (savedMembers) {
      setPvpTeam((previous) => ({ ...previous, mode: "pvp", members: savedMembers }));
    }
    setTeamEditorContext("pvp");
    setTeamBuilderNotice("");
    setPvpTeamError("");
    setPvpError("");
    setScreen("team");
  }

  function savePvpTeam() {
    if (
      pvpStatus !== "connected"
      || !pvpRoom
      || !pvpLobby
      || pvpLobby.phase !== "preparation"
      || !pvpMyRole
      || pvpMyRole === "spectator"
    ) {
      setPvpTeamError("A conexão com a sala foi perdida. Reconecte-se antes de enviar a equipe.");
      return;
    }
    const pvpSelection: TeamSelection = { ...pvpTeam, mode: "pvp" };
    const teamIssues = validateTeam(pvpSelection);
    if (teamIssues.length > 0) {
      setPvpTeamError(teamIssues.map((issue) => issue.message).join(" "));
      return;
    }
    pvpRoom.send("pvp:team", { members: pvpSelection.members });
    setPvpTeamError("");
    setPvpNotice("Enviando equipe para validação do servidor…");
    setScreen("pvp");
  }

  function updateMember(index: number, patch: Partial<TeamSelection["members"][number]>) {
    const current = editorTeam.members[index];
    if (teamEditorContext === "pvp") {
      const nextTeam = setTeamMember(
        { ...pvpTeam, mode: "pvp" },
        index,
        { ...current, ...patch },
      );
      setPvpTeam(nextTeam);
      setPvpTeamError("");
      setTeamBuilderNotice("");
      return;
    }
    const nextTeam = setTeamMember(
      { ...team, mode },
      index,
      { ...current, ...patch },
    );
    setTeam(nextTeam);
    setTeamBuilderNotice("");
  }

  function exitTeamBuilder() {
    setTeamBuilderNotice("");
    setScreen(teamEditorContext === "pvp" ? "pvp" : teamEditorContext === "damage-test" ? "damage-test" : "menu");
  }

  function persistSavedTeams(teams: SavedTeam[]): boolean {
    const error = writeSavedTeams(teams);
    if (error) {
      setSavedTeamNotice(error);
      return false;
    }
    setSavedTeamsState({ teams, error: null });
    setSavedTeamNotice("");
    return true;
  }

  function saveCurrentTeam() {
    const name = savedTeamName.trim();
    if (!name) {
      setSavedTeamNotice("Informe um nome para salvar a equipe.");
      return;
    }
    if (persistSavedTeams([
      ...savedTeamsState.teams,
      createSavedTeam(name, { ...editorTeam, mode: editorMode }),
    ])) {
      setSavedTeamName("");
    }
  }

  function loadSavedTeam(saved: SavedTeam) {
    const selection: TeamSelection = {
      name: saved.name,
      mode: editorMode,
      members: cloneTeamMembers(saved.members),
    };
    if (teamEditorContext === "pvp") {
      setPvpTeam(selection);
      setPvpTeamError("");
    } else {
      setTeam(selection);
    }
    setTeamBuilderNotice("");
    setSavedTeamName(saved.name);
    setSavedTeamNotice(`Equipe "${saved.name}" carregada.`);
  }

  function deleteSavedTeam(saved: SavedTeam) {
    persistSavedTeams(savedTeamsState.teams.filter((teamToKeep) => teamToKeep.id !== saved.id));
  }

  function exportTeam(saved: SavedTeam) {
    try {
      downloadJsonFile(
        `raccoon-quest-${safeFileName(saved.name)}.json`,
        serializeSavedTeam(saved),
      );
      setSavedTeamNotice(`Equipe "${saved.name}" exportada.`);
    } catch (error) {
      setSavedTeamNotice(`Não foi possível exportar a equipe: ${error instanceof Error ? error.message : "erro desconhecido"}`);
    }
  }

  function exportTeamList() {
    try {
      downloadJsonFile("raccoon-quest-times.json", serializeSavedTeams(savedTeamsState.teams));
      setSavedTeamNotice("Lista de equipes exportada.");
    } catch (error) {
      setSavedTeamNotice(`Não foi possível exportar a lista: ${error instanceof Error ? error.message : "erro desconhecido"}`);
    }
  }

  async function importTeamFile(file: File | undefined, input: HTMLInputElement) {
    if (!file) return;
    try {
      const imported = parseSavedTeamImport(await file.text());
      if (imported.length === 0) {
        setSavedTeamNotice("O arquivo não contém equipes.");
        return;
      }
      const teamsWithNewIds = imported.map((saved) => ({
        ...saved,
        id: createSavedTeamId(),
      }));
      if (persistSavedTeams([...savedTeamsState.teams, ...teamsWithNewIds])) {
        setSavedTeamNotice(`${teamsWithNewIds.length} equipe(s) importada(s).`);
      }
    } catch (error) {
      setSavedTeamNotice(`Não foi possível importar o arquivo: ${error instanceof Error ? error.message : "erro desconhecido"}`);
    } finally {
      input.value = "";
    }
  }

  function playBattleMusic(track: string) {
    if (ambientMusicRef.current) {
      ambientMusicRef.current.pause();
      ambientMusicRef.current.currentTime = 0;
    }
    const audio = new Audio(`${import.meta.env.BASE_URL}music/${encodeURIComponent(track)}`);
    audio.loop = true;
    audio.volume = musicVolume;
    battleMusicRef.current = audio;
    setBattleMusicNeedsGesture(false);
    setBattleMusic((current) => {
      if (current) {
        current.pause();
        current.currentTime = 0;
      }
      return audio;
    });
    requestBattleMusicPlayback(audio);
  }

  function requestBattleMusicPlayback(audio: HTMLAudioElement) {
    void audio.play().then(() => {
      if (battleMusicRef.current === audio) setBattleMusicNeedsGesture(false);
    }).catch((error: unknown) => {
      if (battleMusicRef.current !== audio) return;
      if (error instanceof DOMException && error.name === "NotAllowedError") {
        setBattleMusicNeedsGesture(true);
        return;
      }
      console.error("Não foi possível reproduzir a música da batalha.", error);
    });
  }

  function resumeBattleMusic() {
    const audio = battleMusicRef.current;
    if (audio) requestBattleMusicPlayback(audio);
  }

  function stopBattleMusic() {
    battleMusicRef.current = null;
    setBattleMusicNeedsGesture(false);
    setBattleMusic((current) => {
      if (current) {
        current.pause();
        current.currentTime = 0;
      }
      return null;
    });
  }

  function launchBattle(
    title: string,
    combatants: CombatantSetup[],
    background: string | undefined,
    music: string | undefined,
    startingProof = 0,
    proofVictoryThreshold = 13,
    randomPlayerStartingEffects: CombatantSetup["startingEffects"] = [],
  ) {
    if (!resolved) return;
    const randomPlayerEffectIndex = randomPlayerStartingEffects.length && resolved.members.length
      ? Math.floor(Math.random() * resolved.members.length)
      : -1;
    const setup: Parameters<typeof createBattle>[0] = {
      seed: 26062026,
      combatants: [
        ...resolved.members.map((member, index) => ({
          ...buildPlayerCombatant(member, "a"),
          startingEffects: index === randomPlayerEffectIndex ? randomPlayerStartingEffects : [],
        })),
        ...combatants,
      ],
      startingProof,
      proofVictoryThreshold,
    };

    const created = createBattle(setup);
    const started = startRound(created);

    setCurrentEncounterTitle(title);
    setCurrentEncounterBackground(background);
    setBattle(started);

    const tracks = [
      "Raccoon Quest.mp3",
      "Raccoon Quest (Forest).mp3",
      "O Castor Patriarca.mp3",
      "Raccoon Quest (The Beast).mp3",
      "Epic imaginary Ballad.mp3",
      "Epic imaginary Ballad (Rat King).mp3",
      "Raccoon Quest (The Serpent).mp3",
      "Festival of the Brave.mp3",
      "Raccoon Quest (The False Prophet).mp3",
    ];

    const selectedTrack = music ?? tracks[Math.floor(Math.random() * tracks.length)];
    playBattleMusic(selectedTrack);
    setScreen("combat");
  }

  function startBattle(encounter: BattleEncounter) {
    if (!resolved) return;
    setSiegeRun(null);
    launchBattle(
      encounter.title,
      buildEncounterCombatants(
        encounter,
        new Set(resolved.members.map((member) => member.characterId)),
        dailyModifiersForEncounter(dailyExpedition, encounter.id),
      ),
      encounter.background,
      encounter.music,
    );
  }

  function startDamageTest() {
    if (!resolved) return;
    setSiegeRun(null);
    launchBattle(
      "Estação de Testes de Combate",
      [{
        id: trainingDummyId,
        spriteId: trainingDummyId,
        spriteFolder: "enemies",
        name: "Boneco de Treinamento",
        side: "b",
        maxHp: trainingDummyMaxHp,
        attack: 0,
        imagination: 0,
        defense: 50,
        speed: 0,
        precision: 0,
        critRate: 0,
        abilities: [],
      }],
      "barnlab.png",
      "Raccoon Quest (Forest).mp3",
    );
  }

  function startSiegeBattle(bossId: string, ascension: number) {
    if (!resolved) return;
    const boss = siegeBosses.find((candidate) => candidate.id === bossId);
    if (!boss) throw new Error(`Unknown siege boss: ${bossId}`);
    const bossProgress = getSiegeBossProgress(siegeProgress, bossId);
    if (ascension > bossProgress.unlockedAscension) {
      setSiegeProgressNotice(`Ascensão ${ascension} bloqueada. Vença a Ascensão ${ascension - 1} de ${boss.name} para desbloqueá-la.`);
      return;
    }
    setSiegeProgressNotice("");
    setSiegeRun({ bossId, ascension, team: cloneTeamMembers(team.members) });
    const proofProphet = boss.id === "falso-profeta-siege";
    launchBattle(
      `${boss.name} · Ascensão ${ascension}`,
      buildSiegeCombatants(boss, ascension, new Set(resolved.members.map((member) => member.characterId))),
      "siege.png",
      boss.music,
      proofProphet && ascension >= 2 ? 2 : 0,
      proofProphet && ascension >= 8 ? 10 : 13,
      boss.id === "serpente-siege" && ascension >= 13
        ? [
          { kind: "serpent-mark", sourceId: "serpent-siege-start-mark" },
          { kind: "stat", stat: "attack", amount: 20, sourceId: "serpent-siege-start-mark" },
          { kind: "stat", stat: "imagination", amount: 20, sourceId: "serpent-siege-start-mark" },
        ]
        : [],
    );
  }

  useEffect(() => {
    if (battleMusic) battleMusic.volume = musicVolume;
  }, [battleMusic, musicVolume]);

  useEffect(() => {
    writeBrowserPreferences({ musicVolume, team });
  }, [musicVolume, team]);

  useEffect(() => {
    if (!battle
      || battle.phase !== "ended"
      || battle.winner !== "a"
      || !siegeRun
      || recordedSiegeRunRef.current === siegeRun) return;
    recordedSiegeRunRef.current = siegeRun;
    const nextProgress = recordSiegeVictory(
      siegeProgress,
      siegeRun.bossId,
      siegeRun.ascension,
      siegeRun.team,
    );
    setSiegeProgress(nextProgress);
    const error = writeSiegeProgress(nextProgress);
    setSiegeProgressNotice(error
      ?? `${siegeBosses.find((boss) => boss.id === siegeRun.bossId)?.name ?? "Chefe"} derrotado na Ascensão ${siegeRun.ascension}.`);
    const boss = siegeBosses.find((candidate) => candidate.id === siegeRun.bossId);
    if (boss) {
      setSelectedSiegeBossId(boss.id);
      setSelectedSiegeAscension(Math.min(boss.ascensions.at(-1)?.level ?? 1, siegeRun.ascension + 1));
    }
  }, [battle, siegeProgress, siegeRun]);

  useEffect(() => {
    if (screen !== "siege" || musicVolume < 1) return;

    const pressedKeys = new Set<string>();
    let completionTimer: number | null = null;
    let completed = false;
    const clearCompletionTimer = () => {
      if (completionTimer === null) return;
      window.clearTimeout(completionTimer);
      completionTimer = null;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if ((key !== "n" && key !== "h") || event.repeat) return;
      pressedKeys.add(key);
      if (!pressedKeys.has("n") || !pressedKeys.has("h") || completionTimer !== null || completed) return;

      completionTimer = window.setTimeout(() => {
        completionTimer = null;
        completed = true;
        const debugTeam = cloneTeamMembers(team.members);
        let nextProgress = siegeProgress;
        for (const boss of siegeBosses) {
          for (const ascension of boss.ascensions) {
            if (getSiegeVictory(nextProgress, boss.id, ascension.level)) continue;
            nextProgress = recordSiegeVictory(nextProgress, boss.id, ascension.level, debugTeam);
          }
        }
        setSiegeProgress(nextProgress);
        const error = writeSiegeProgress(nextProgress);
        setSiegeProgressNotice(error
          ?? "Depuração: todas as ascensões e recompensas do Cerco foram desbloqueadas.");
      }, 4000);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (key !== "n" && key !== "h") return;
      pressedKeys.delete(key);
      clearCompletionTimer();
      completed = false;
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      clearCompletionTimer();
      pressedKeys.clear();
    };
  }, [musicVolume, screen, siegeProgress, team.members]);

  function resetSiegeProgressWithConfirmation() {
    if (!window.confirm("Excluir todo o progresso do Cerco? Isso bloqueará novamente as ascensões e recompensas.")) return;
    if (!window.confirm("Confirma a exclusão permanente do progresso e das equipes registradas no Cerco?")) return;
    const error = clearSiegeProgress();
    if (error) {
      setSiegeProgressNotice(error);
      return;
    }
    setSiegeProgress(createDefaultSiegeProgress());
    setSelectedSiegeAscension(1);
    setSiegeProgressNotice("Progresso do Cerco excluído. Apenas a Ascensão 1 está desbloqueada.");
  }

  useEffect(() => {
    const activeBattle = isPvpCombat ? pvpBattle : battle;
    if (activeBattle?.phase === "ended" && battleMusic) {
      stopBattleMusic();
    }
  }, [battle, battleMusic, isPvpCombat, pvpBattle]);

  function exitCombat() {
    if (isPvpCombat) {
      stopBattleMusic();
      setScreen("pvp");
      return;
    }
    if (battle && isDamageTestBattle(battle)) {
      if (battle.phase !== "ended" && !window.confirm("Deseja encerrar o teste de dano e voltar à estação?")) return;
      if (battleMusic) stopBattleMusic();
      setScreen("damage-test");
      return;
    }
    if (battle?.phase !== "ended" && !window.confirm("Deseja abandonar o combate? Sair agora contará como desistência.")) {
      return;
    }
    if (battleMusic) {
      stopBattleMusic();
    }
    setScreen(siegeRun ? "siege" : "encounters");
  }

  function applyPlayerAction(abilityId: string | null, requestedTargetId?: string) {
    if (isPvpCombat) {
      if (!pvpBattle || pvpBattle.phase === "ended" || !pvpRoom || !pvpMyRole || pvpMyRole === "spectator") return;
      const active = pvpBattle.combatants.find((combatant) => combatant.id === pvpBattle.activeId);
      if (!active || active.side !== pvpPlayerSide) return;
      if (abilityId === null) {
        pvpRoom.send("pvp:action", { kind: "pass" });
      } else {
        const ability = active.abilities.find((candidate) => candidate.id === abilityId);
        if (!ability) return;
        const targetId = requestedTargetId ?? (ability.target === "self" ? active.id : undefined);
        pvpRoom.send("pvp:action", {
          kind: "ability",
          abilityId,
          ...(targetId ? { targetId } : {}),
        });
      }
      setPvpError("");
      return;
    }
    if (!battle || battle.phase === "ended") return;
    if (!battle.activeId) {
      return;
    }
    const active = battle.combatants.find((combatant) => combatant.id === battle.activeId);
    if (!active || active.side !== "a"
      || active.passives.includes("corvus-automatic-summon")
      || active.passives.includes("melora-automatic-summon")
      || active.passives.includes("sono-eterno")
      || active.passives.includes("sono-eterno-chefe")) return;

    const nextBattle = structuredClone(battle);
    if (abilityId === null) {
      applyAction(nextBattle, { combatantId: active.id, kind: "pass" });
    } else {
      const ability = active.abilities.find((candidate) => candidate.id === abilityId);
      if (!ability) return;
      const charleyTunnelSelfTarget = ability.id === "cavar-tunel"
        && active.passives.includes("caca-ao-tesouro")
        && active.effects.some((effect) => effect.kind === "hidden");
      const actionTargetId = charleyTunnelSelfTarget
        ? active.id
        : requestedTargetId ?? (ability.target === "self" ? active.id : undefined);
      const crownedOfferSpearSelfAim = ability.id === "lanca-da-oferta"
        && active.passives.includes("asa-invisivel-mercado")
        && active.marketCrown
        && active.marketGems >= 50
        && active.marketCoins >= 50
        && actionTargetId === active.id;
      if ((ability.target === "enemy" || ability.target === "ally" || ability.target === "any") && !actionTargetId) return;
      if (!charleyTunnelSelfTarget
        && (ability.target === "enemy" || ability.target === "any") && !battle.combatants.some(
        (combatant) =>
          combatant.id === actionTargetId
          && (ability.target === "any" || combatant.side === "b" || crownedOfferSpearSelfAim)
          && combatant.alive
          && combatant.hp > 0
          && (ability.canTargetHidden || !combatant.effects.some((effect) => effect.kind === "hidden")),
      )) return;
      applyAction(nextBattle, {
        combatantId: active.id,
        kind: "ability",
        abilityId,
        targetId: actionTargetId,
      });
    }
    if (!nextBattle.activeId && nextBattle.phase !== "ended") startRound(nextBattle);
    setBattle(nextBattle);
  }

  useEffect(() => {
    if (!battle || battle.phase === "ended") return;

    if (!battle.activeId) {
      const timer = window.setTimeout(() => {
        setBattle((current) => {
          if (!current || current !== battle || current.activeId || current.phase === "ended") return current;
          const nextBattle = structuredClone(current);
          startRound(nextBattle);
          return nextBattle;
        });
      }, 250);
      return () => window.clearTimeout(timer);
    }

    const active = battle.combatants.find((combatant) => combatant.id === battle.activeId);
    const automaticSummon = active?.summonOwnerId !== undefined
      && (active.spriteId === "escudo-arcano"
        || active.passives.includes("corvus-automatic-summon")
        || active.passives.includes("melora-automatic-summon"));
    const stunned = active?.effects.some((effect) => effect.kind === "stun") === true;
    if (stunned || active?.pendingAttack) {
      const timer = window.setTimeout(() => {
        setBattle((current) => {
          if (!current || current !== battle || current.activeId !== active?.id || current.phase === "ended") return current;
          const nextBattle = structuredClone(current);
          if (stunned) {
            applyAction(nextBattle, { combatantId: active!.id, kind: "pass" });
          } else if (active?.pendingAttack) {
            applyAction(nextBattle, {
              combatantId: active.id,
              kind: "ability",
              abilityId: active.pendingAttack.abilityId,
              targetId: active.pendingAttack.targetId,
            });
          }
          if (!nextBattle.activeId && nextBattle.phase !== "ended") startRound(nextBattle);
          return nextBattle;
        });
      }, 350);
      return () => window.clearTimeout(timer);
    }

    const aiControlled = active?.side === "b"
      || automaticSummon
      || active?.passives.includes("sono-eterno")
      || active?.passives.includes("sono-eterno-chefe");
    if (!active || !aiControlled) return;

    const timer = window.setTimeout(() => {
      setBattle((current) => {
        if (!current || current !== battle || current.activeId !== active.id || current.phase === "ended") return current;

        const nextBattle = structuredClone(current);
        const aiCombatant = nextBattle.combatants.find((combatant) => combatant.id === active.id);
        if (!aiCombatant) return current;

        applyAction(nextBattle, chooseEnemyAction(nextBattle, aiCombatant));

        if (!nextBattle.activeId && nextBattle.phase !== "ended") startRound(nextBattle);
        return nextBattle;
      });
    }, 1000 + Math.floor(Math.random() * 3001));
    return () => window.clearTimeout(timer);
  }, [battle]);

  useEffect(() => {
    if (screen === "combat" || battleMusic) {
      if (ambientMusicRef.current) {
        ambientMusicRef.current.pause();
        ambientMusicRef.current.currentTime = 0;
      }
      return;
    }

    const pvpMenuActive = screen === "pvp" || (screen === "team" && teamEditorContext === "pvp");
    const track = pvpMenuActive ? "Raccoon Quest (Inside the Pastor's Lair).mp3" : "Raccoon Quest (Forest).mp3";
    const source = `${import.meta.env.BASE_URL}music/${encodeURIComponent(track)}`;
    let audio = ambientMusicRef.current;
    if (!audio) {
      audio = new Audio(source);
      audio.loop = true;
      audio.preload = "auto";
      ambientMusicRef.current = audio;
      ambientTrackRef.current = track;
    } else if (ambientTrackRef.current !== track) {
      audio.pause();
      audio.currentTime = 0;
      audio.src = source;
      audio.load();
      ambientTrackRef.current = track;
    }

    audio.volume = musicVolume;
    if (audio.paused) startAmbientMusic(audio);
  }, [screen, battleMusic, musicVolume, teamEditorContext]);

  function startAmbientMusic(audio = ambientMusicRef.current) {
    if (!audio) return;
    audio.volume = musicVolume;
    void audio.play().catch((error: unknown) => {
      if (error instanceof DOMException && (error.name === "AbortError" || error.name === "NotAllowedError")) return;
      console.error("Não foi possível reproduzir a música do menu.", error);
    });
  }

  function resumeAmbientMusicFromInteraction() {
    if (screen !== "combat" && !battleMusic && ambientMusicRef.current?.paused) {
      startAmbientMusic();
    }
  }

  return (
    <main
      className="app-shell"
      onPointerDownCapture={resumeAmbientMusicFromInteraction}
      onKeyDownCapture={resumeAmbientMusicFromInteraction}
    >
      {screen === "menu" && (
        <section
          className="menu-screen main-menu-screen"
          style={{
            backgroundImage: `linear-gradient(90deg, rgba(8, 24, 17, .76), rgba(10, 25, 18, .35) 52%, rgba(8, 20, 15, .55)), url("${import.meta.env.BASE_URL}sprites/backgrounds/menus/main_back.png")`,
          }}
        >
          <header className="main-menu-brand">
            <p className="eyebrow">Combat Lab</p>
            <h1>Raccoon Quest</h1>
          </header>
          <MusicVolumeControl volume={musicVolume} onChange={setMusicVolume} />

          <nav className="main-menu-navigation" aria-label="Menu principal">
            <button
              className="main-menu-link"
              type="button"
              onClick={() => {
                setTeamEditorContext("pve");
                updateMode("pve");
                setTeamBuilderNotice("");
                setScreen("team");
              }}
            >
              <strong>Construção de equipe</strong>
            </button>
            <button className="main-menu-link" type="button" onClick={() => setScreen("encounters")}>
              <strong>Cenários</strong>
            </button>
            <button className="main-menu-link" type="button" onClick={() => setScreen("siege")}>
              <strong>Cerco</strong>
            </button>
            <button
              className="main-menu-link"
              type="button"
              onClick={() => {
                updateMode("pve");
                setScreen("damage-test");
              }}
            >
              <strong>Teste de dano</strong>
            </button>
            <button className="main-menu-link" type="button" onClick={() => setScreen("pvp")}>
              <strong>PvP</strong>
            </button>
            <button className="main-menu-link" type="button" onClick={() => setScreen("guide")}>
              <strong>Guia</strong>
            </button>
          </nav>

          <section className="main-menu-party" aria-label="Formação atual">
            {resolved ? (
              <div className="main-menu-party-grid">
                {resolved.members.map((member) => (
                  <article className="main-menu-party-member" key={member.characterId}>
                    <div className="main-menu-party-equipment" aria-label={`Equipamentos de ${member.characterName}`}>
                      {member.hatId && (
                        <Sprite id={member.hatId} name="Chapéu equipado" folder="hats" />
                      )}
                      {member.weaponId && (
                        <Sprite id={member.weaponId} name="Arma equipada" folder="weapons" />
                      )}
                    </div>
                    <Sprite id={member.characterId} name={member.characterName} />
                    <strong>{member.characterName}</strong>
                  </article>
                ))}
              </div>
            ) : (
              <button
                className="main-menu-empty-party"
                type="button"
                onClick={() => {
                  setTeamEditorContext("pve");
                  updateMode("pve");
                  setTeamBuilderNotice("");
                  setScreen("team");
                }}
              >
                Monte sua equipe para ver sua formação aqui.
              </button>
            )}
          </section>
        </section>
      )}

      {screen === "damage-test" && (
        <section
          className="damage-test-station"
          style={{
            backgroundImage: `linear-gradient(90deg, rgba(14, 25, 16, .86), rgba(20, 32, 20, .55) 54%, rgba(12, 21, 14, .82)), url("${import.meta.env.BASE_URL}sprites/backgrounds/barnlab.png")`,
          }}
        >
          <header className="damage-test-station-header">
            <button className="back" type="button" onClick={() => setScreen("menu")}>← Menu principal</button>
            <div>
              <p className="eyebrow">Raccoon Workshop · Oficina de combate</p>
              <h1>Estação de Testes</h1>
              <p>Treine sua equipe contra um boneco artesanal que só está aqui para receber golpes.</p>
            </div>
            <MusicVolumeControl volume={musicVolume} onChange={setMusicVolume} compact />
          </header>
          <div className="damage-test-station-layout">
            <section className="damage-test-target-card" aria-label="Adversário de treinamento">
              <div className="damage-test-dummy-portrait">
                <Sprite id={trainingDummyId} name="Boneco de Treinamento" folder="enemies" />
              </div>
              <div>
                <p className="eyebrow">Alvo da oficina</p>
                <h2>Boneco de Treinamento</h2>
                <p>10.000 HP · Não ataca. Teste habilidades, combinações e o dano da equipe em uma batalha normal.</p>
              </div>
            </section>
            <aside className="damage-test-team-card" aria-label="Equipe do teste">
              <div>
                <p className="eyebrow">Preparação</p>
                <h2>Sua equipe</h2>
              </div>
              {resolved ? (
                <ul className="damage-test-party">
                  {resolved.members.map((member) => (
                    <li key={member.characterId}>
                      <Sprite id={member.characterId} name={member.characterName} />
                      <span>{member.characterName}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>Monte uma equipe válida para iniciar a tentativa.</p>
              )}
              <button
                type="button"
                onClick={() => {
                  setTeamEditorContext("damage-test");
                  setTeamBuilderNotice("");
                  setScreen("team");
                }}
              >
                Montar equipe
              </button>
              <button className="primary" type="button" disabled={!resolved} onClick={startDamageTest}>
                Iniciar teste
              </button>
            </aside>
          </div>
        </section>
      )}

      {screen === "pvp" && (
        <section
          className={`pvp-screen pvp-station-screen${pvpLobby ? " pvp-dimension-screen" : ""}`}
          style={{
            backgroundImage: `linear-gradient(90deg, rgba(9, 18, 30, .86), rgba(9, 20, 32, .36) 50%, rgba(8, 18, 24, .82)), linear-gradient(0deg, rgba(17, 35, 32, .56), transparent 56%), url("${import.meta.env.BASE_URL}sprites/backgrounds/menus/pvp_back.png")`,
          }}
        >
          <header className="topbar pvp-station-header">
            <button className="back" type="button" onClick={() => void handleBackFromPvp()}>
              ← {pvpLobby ? "Sair da sala" : pvpMenuView !== "menu" ? "Estação" : "Voltar"}
            </button>
            <div className="pvp-station-title">
              <h1>{pvpLobby ? `Sala dimensional · ${pvpLobby.code}` : "Estação Dimensional"}</h1>
              <p>{pvpLobby ? "Aventureiros reunidos entre mundos, preparando-se para o confronto." : "Conecte-se a outros aventureiros através do portal."}</p>
            </div>
            <div className="pvp-header-tools">
              <PvpConnectionStatus status={pvpStatus} />
              <MusicVolumeControl volume={musicVolume} onChange={setMusicVolume} compact />
            </div>
          </header>

          {!pvpLobby && (
            <div className="pvp-station-layout">
              <aside className="pvp-identity-station">
                {identityEditorOpen ? (
                  <section className="pvp-identity-card">
                    <p className="eyebrow">Identidade anônima</p>
                    <h2>Registro de viajante</h2>
                    <label className="pvp-identity-name">
                      Nome de exibição
                      <input
                        value={identityName}
                        maxLength={20}
                        onChange={(event) => setIdentityName(event.target.value)}
                        placeholder="Seu apelido"
                      />
                    </label>
                    <span className="eyebrow">Escolha um avatar</span>
                    <div className="pvp-avatar-grid">
                      {[...pipVariations, ...companions].map((character) => (
                        <button
                          className={`pvp-avatar-option${identityAvatarId === character.id ? " selected" : ""}`}
                          type="button"
                          key={character.id}
                          aria-pressed={identityAvatarId === character.id}
                          onClick={() => setIdentityAvatarId(character.id)}
                        >
                          <Sprite id={character.id} name={character.name} />
                          <span>{character.name}</span>
                        </button>
                      ))}
                    </div>
                    <div className="pvp-identity-preview">
                      <Sprite
                        id={identityAvatarId}
                        name={findCharacterRecord(identityAvatarId)?.name ?? identityAvatarId}
                      />
                      <div>
                        <small>Prévia</small>
                        <strong>{identityName.trim() || "Seu apelido"}</strong>
                      </div>
                    </div>
                    <div className="pvp-identity-actions">
                      <button
                        className="primary"
                        type="button"
                        disabled={pvpStatus !== "connected"}
                        onClick={() => void confirmAnonymousIdentity()}
                      >
                        Confirmar identidade
                      </button>
                      <button className="back" type="button" onClick={cancelIdentityEditor}>
                        Cancelar
                      </button>
                    </div>
                  </section>
                ) : anonymousIdentity ? (
                  <section className="pvp-current-identity pvp-traveler-card">
                    <p className="eyebrow">Identidade registrada</p>
                    <div className="pvp-traveler-portrait">
                      <Sprite
                        id={anonymousIdentity.avatarId}
                        name={findCharacterRecord(anonymousIdentity.avatarId)?.name ?? anonymousIdentity.avatarId}
                      />
                      <span className="pvp-traveler-orbit" aria-hidden="true" />
                    </div>
                    <span>Viajante dimensional</span>
                    <strong>{anonymousIdentity.displayName}</strong>
                    <button className="back" type="button" onClick={editAnonymousIdentity}>Editar identidade</button>
                  </section>
                ) : (
                  <section className="pvp-identity-card pvp-identity-empty">
                    <p className="eyebrow">Documento de viajante</p>
                    <h2>Identidade não registrada</h2>
                    <p>Escolha um apelido e um personagem para aparecer nas salas multiplayer.</p>
                    <button className="back" type="button" onClick={editAnonymousIdentity}>
                      Configurar identidade
                    </button>
                  </section>
                )}
              </aside>

              <section className="pvp-portal-console">
                <div className="pvp-portal-stage" aria-hidden="true">
                  <div className="pvp-portal-machine">
                    <span className="pvp-machine-crystal pvp-machine-crystal-left" />
                    <span className="pvp-machine-crystal pvp-machine-crystal-right" />
                    <span className="pvp-machine-cog pvp-machine-cog-left">✥</span>
                    <span className="pvp-machine-cog pvp-machine-cog-right">✥</span>
                    <div className="pvp-portal-aperture">
                    </div>
                    <span className="pvp-machine-console">NÚCLEO · ESTÁVEL</span>
                  </div>
                </div>

                {!identityEditorOpen && (
                  <div className="pvp-actions">
                    {pvpMenuView === "menu" ? (
                      <div className="pvp-option-grid">
                        <button
                          className="pvp-option-card pvp-portal-action"
                          type="button"
                          disabled={pvpStatus !== "connected" || matchmakingStatus === "searching"}
                          onClick={() => beginPvpEntry({ kind: "create" })}
                        >
                          <span className="pvp-action-mark" aria-hidden="true">＋</span>
                          <strong>Criar sala</strong>
                          <span>Ative uma conexão privada e convide outro jogador.</span>
                        </button>
                        <button
                          className="pvp-option-card pvp-portal-action"
                          type="button"
                          disabled={pvpStatus !== "connected" || matchmakingStatus === "searching"}
                          onClick={() => {
                            if (canCancelPendingMatchmaking) resetMatchmaking();
                            setPvpMenuView("join");
                            setPvpError("");
                          }}
                        >
                          <span className="pvp-action-mark" aria-hidden="true">⌁</span>
                          <strong>Entrar em sala</strong>
                          <span>Use o código de convite para atravessar até outra sala.</span>
                        </button>
                        <button
                          className="pvp-option-card pvp-portal-action"
                          type="button"
                          disabled={
                            (pvpStatus !== "connected" && matchmakingStatus === "idle")
                            || (matchmakingStatus === "matched" && !canCancelPendingMatchmaking)
                          }
                          onClick={() => {
                            if (matchmakingStatus === "searching") {
                              cancelMatchmaking();
                            } else if (canCancelPendingMatchmaking) {
                              resetMatchmaking();
                            } else {
                              beginPvpEntry({ kind: "matchmaking" });
                            }
                          }}
                        >
                          <span className="pvp-action-mark" aria-hidden="true">⌕</span>
                          <strong>
                            {matchmakingStatus === "searching"
                              ? "Cancelar busca"
                              : canCancelPendingMatchmaking ? "Cancelar conexão" : "Procurar Viajante"}
                          </strong>
                          <span>
                            {matchmakingStatus === "searching"
                              ? "Aguardando outro viajante para abrir uma sala."
                              : canCancelPendingMatchmaking
                                ? "O viajante foi encontrado. Cancele a conexão para tentar novamente."
                                : "Encontre outro jogador e crie uma sala automaticamente."}
                          </span>
                          <span className="pvp-matchmaking-timer" role="timer">
                            {matchmakingStatus === "searching"
                              ? `Tempo de busca · ${formatMatchmakingDuration(matchmakingElapsedSeconds)}`
                              : "Pareamento automático"}
                          </span>
                        </button>
                      </div>
                    ) : (
                      <div className="pvp-code-entry pvp-portal-code-entry">
                        <label htmlFor="pvp-room-code">Código da sala</label>
                        <input
                          id="pvp-room-code"
                          value={pvpJoinCode}
                          maxLength={6}
                          onChange={(event) => setPvpJoinCode(event.target.value.toUpperCase())}
                          placeholder="ABC234"
                          autoComplete="off"
                        />
                        <small>A sala atribui automaticamente a vaga disponível; entradas seguintes assistem à preparação e à batalha.</small>
                        <button
                          className="primary"
                          type="button"
                          disabled={pvpStatus !== "connected"}
                          onClick={beginJoinPvpRoom}
                        >
                          Entrar na sala
                        </button>
                      </div>
                    )}
                  </div>
                )}
                <p className="pvp-station-readout">
                  <span><strong>{connectedPlayers}</strong> aventureiros conectados</span>
                  <span>Salas privadas por convite</span>
                </p>
              </section>

            </div>
          )}

          {pvpLobby && (
            <section className="pvp-lobby-card pvp-dimension-lobby">
              <div className="pvp-dimension-atmosphere" aria-hidden="true">
                <span className="pvp-distant-world pvp-distant-world-one" />
                <span className="pvp-distant-world pvp-distant-world-two" />
              </div>
              <header className="pvp-lobby-heading">
                <div>
                  <p className="eyebrow">Raccoon Quest Battle LAB — Preparação PvP</p>
                  <h2>SALA: {pvpLobby.code}</h2>
                </div>
                <button className="primary" type="button" onClick={() => void handleCopyInvite()}>
                  Copiar convite
                </button>
              </header>

              <div className="pvp-lobby-summary">
                <span>Jogadores conectados: <strong>{pvpLobby.playerCount} / 2</strong></span>
                <span>Espectadores: <strong>{pvpLobby.spectatorCount}</strong></span>
                <span>Estado: <strong>
                  {pvpLobby.phase === "preparation" ? "Preparação"
                    : pvpLobby.phase === "countdown" ? `Início em ${pvpLobby.countdown}`
                      : "Combate"}
                </strong></span>
              </div>

              <div className="pvp-player-slots">
                {(["host", "guest"] as const).map((role, index) => {
                  const participant = pvpLobby.participants.find((entry) => entry.role === role);
                  return (
                    <article className="pvp-player-slot" key={role}>
                      <header>
                        <span>JOGADOR {index + 1}</span>
                        <strong>{participant?.isHost ? "HOST · MODERADOR" : `JOGADOR ${index + 1}`}</strong>
                      </header>
                      {participant?.connected ? (
                        <div className="pvp-player-identity">
                          <Sprite
                            id={participant.avatarId}
                            name={findCharacterRecord(participant.avatarId)?.name ?? participant.avatarId}
                          />
                          <strong>{participant.displayName}</strong>
                        </div>
                      ) : (
                        <p className="pvp-slot-status">
                          AGUARDANDO JOGADOR
                        </p>
                      )}
                      <div className="pvp-team-placeholder">
                        <strong>Equipe do jogador</strong>
                        <PvpTeamPreview team={participant?.team ?? []} />
                      </div>
                      <p className="pvp-player-status">
                        Conexão: <strong>{participant?.connected ? "CONECTADO" : "AGUARDANDO"}</strong>
                      </p>
                      <p className="pvp-player-status">
                        Prontidão: <strong>{participant?.connected ? participant.ready ? "PRONTO" : "NÃO PRONTO" : "—"}</strong>
                      </p>
                      {isPvpHost && pvpLobby.phase === "preparation" && participant?.connected && (
                        <div className="pvp-participant-controls">
                          <button type="button" onClick={() => handleAssignPvpRole(participant.sessionId, "spectator")}>
                            Tornar espectador
                          </button>
                          {!participant.isHost && (
                            <button type="button" onClick={() => handleKickPvpParticipant(participant.sessionId)}>
                              Expulsar
                            </button>
                          )}
                        </div>
                      )}
                      {isPvpHost && pvpLobby.phase !== "preparation" && participant?.connected && !participant.isHost && (
                        <button
                          className="pvp-participant-remove"
                          type="button"
                          onClick={() => handleKickPvpParticipant(participant.sessionId)}
                        >
                          Expulsar
                        </button>
                      )}
                    </article>
                  );
                })}
              </div>

              <section className="pvp-spectator-list">
                <header>
                  <h3>Espectadores</h3>
                  <span>{pvpLobby.spectatorCount}</span>
                </header>
                {pvpLobby.participants.filter((participant) => participant.role === "spectator").length > 0 ? (
                  <div className="pvp-participants">
                    {pvpLobby.participants.filter((participant) => participant.role === "spectator").map((participant) => (
                      <article className="pvp-participant" key={participant.sessionId}>
                        <Sprite
                          id={participant.avatarId}
                          name={findCharacterRecord(participant.avatarId)?.name ?? participant.avatarId}
                        />
                        <div>
                          <strong>{participant.displayName}</strong>
                          <span>{participant.isHost ? "HOST · MODERADOR" : "ESPECTADOR"}{participant.connected ? "" : " · DESCONECTADO"}</span>
                        </div>
                        {isPvpHost && pvpLobby.phase === "preparation" && participant.connected && (
                          <div className="pvp-participant-controls">
                            {!pvpLobby.participants.some((entry) => entry.role === "host") && (
                              <button type="button" onClick={() => handleAssignPvpRole(participant.sessionId, "host")}>
                                Promover a jogador 1
                              </button>
                            )}
                            {!pvpLobby.participants.some((entry) => entry.role === "guest") && (
                              <button type="button" onClick={() => handleAssignPvpRole(participant.sessionId, "guest")}>
                                Promover a jogador 2
                              </button>
                            )}
                          </div>
                        )}
                        {isPvpHost && participant.connected && !participant.isHost && (
                          <button
                            className="pvp-participant-remove"
                            type="button"
                            onClick={() => handleKickPvpParticipant(participant.sessionId)}
                          >
                            Expulsar
                          </button>
                        )}
                      </article>
                    ))}
                  </div>
                ) : <p>Nenhum espectador conectado.</p>}
              </section>

              {pvpLobby.phase === "countdown" && (
                <p className="pvp-countdown" aria-live="polite">A batalha começa em {pvpLobby.countdown}…</p>
              )}
              {pvpLobby.phase === "combat" && pvpMyRole !== "spectator" && (
                <p className="pvp-phase-note" role="status">
                  Combate iniciado e sincronizado pelo servidor.
                </p>
              )}
              {pvpMyRole === "spectator" && pvpLobby.phase !== "preparation" && (
                <p className="pvp-phase-note">
                  {pvpLobby.phase === "combat" ? "Você está assistindo à batalha ao vivo." : "Você está acompanhando a preparação."}
                </p>
              )}
              {pvpLobby.phase === "combat" && pvpBattle && (
                <button
                  className="primary"
                  type="button"
                  onClick={() => {
                    if (pvpBattlePresentation) playBattleMusic(pvpBattlePresentation.music);
                    setScreen("combat");
                  }}
                >
                  Voltar à batalha
                </button>
              )}

              <div className="pvp-lobby-actions">
                {pvpMyRole !== "spectator" && pvpLobby.phase === "preparation" && (
                  <>
                    <button
                      className="back"
                      type="button"
                      disabled={pvpStatus !== "connected"}
                      onClick={openPvpTeamEditor}
                    >
                      {myPvpTeamSubmitted ? "Editar equipe" : "Montar equipe"}
                    </button>
                    <button
                      className="primary"
                      type="button"
                      disabled={pvpStatus !== "connected" || !myPvpTeamSubmitted}
                      onClick={handlePvpReady}
                    >
                      {myPvpParticipant?.ready ? "Cancelar prontidão" : "Pronto"}
                    </button>
                  </>
                )}
                {isPvpHost && pvpLobby.phase === "preparation" && (
                  <button
                    className="primary"
                    type="button"
                    disabled={
                      pvpStatus !== "connected"
                      || !pvpLobby.participants.some((participant) => participant.role === "host" && participant.team.length === 4)
                      || !pvpLobby.participants.some((participant) => participant.role === "guest" && participant.team.length === 4)
                      || !pvpLobby.participants.some((participant) => participant.role === "host" && participant.connected && participant.ready)
                      || !pvpLobby.participants.some((participant) => participant.role === "guest" && participant.connected && participant.ready)
                    }
                    onClick={handleStartPvp}
                  >
                    Iniciar batalha
                  </button>
                )}
                <button
                  className="back"
                  type="button"
                  onClick={() => {
                    if (pvpMyRole === "spectator" && pvpLobby.phase !== "preparation" && !pvpRoom) {
                      setPvpLobby(null);
                      setPvpMyRole(null);
                      setPvpNotice("");
                      setScreen("pvp");
                      return;
                    }
                    if (window.confirm("Deseja sair da sala multiplayer?")) void handleLeavePvpRoom();
                  }}
                >
                  {pvpMyRole === "spectator" && pvpLobby.phase !== "preparation" && !pvpRoom
                    ? "Voltar à estação" : "Sair da sala"}
                </button>
              </div>
            </section>
          )}

          {pvpError && <p className="pvp-error">{pvpError}</p>}
          {pvpNotice && <p className="pvp-notice" role="status">{pvpNotice}</p>}
        </section>
      )}

      {screen === "team" && (
        <section
          className={`team-screen team-formation-screen${teamEditorContext === "pvp" ? " pvp-team-screen" : ""}${teamEditorContext === "damage-test" ? " damage-test-team-screen" : ""}`}
          style={{
            backgroundImage: teamEditorContext === "damage-test"
              ? `linear-gradient(rgba(9, 17, 15, .72), rgba(9, 17, 15, .86)), url("${import.meta.env.BASE_URL}sprites/backgrounds/barnlab.png")`
              : `linear-gradient(rgba(9, 17, 15, .66), rgba(9, 17, 15, .8)), url("${import.meta.env.BASE_URL}sprites/backgrounds/menus/team_back.png")`,
          }}
        >
          <header className="topbar">
            <button
              className="back"
              type="button"
              onClick={exitTeamBuilder}
            >
              {teamEditorContext === "pvp" ? "← Voltar ao lobby"
                : teamEditorContext === "damage-test" ? "← Estação de Testes" : "← Voltar"}
            </button>
            <div>
              <h1>{teamEditorContext === "damage-test" ? "Equipe de Teste" : "Montagem da equipe"}</h1>
            </div>
            {teamEditorContext === "pvp" && <PvpConnectionStatus status={pvpStatus} />}
            <MusicVolumeControl volume={musicVolume} onChange={setMusicVolume} compact />
          </header>

          {teamBuilderNotice && (
            <p className="team-reward-lock team-builder-reward-alert" role="alert">
              {teamBuilderNotice}
            </p>
          )}

          <div className="team-formation-workspace">
            <div className="team-formation-grid">
              {editorTeam.members.map((member, index) => {
                const character = teamMemberCharacter(member, index);
                const selectedHat = hats.find((hat) => hat.id === member.hatId);
                const selectedWeapon = weapons.find((weapon) => weapon.id === member.weaponId);
                const statRows = character ? teamMemberStatRows(character, selectedHat, selectedWeapon) : [];
                return (
                  <button
                    className="team-character-card"
                    key={index}
                    type="button"
                    aria-label={character ? `Editar ${character.name}` : `Escolher personagem para o espaço ${index + 1}`}
                    onClick={() => setPicker({ index, kind: index === 0 ? "hat" : "character" })}
                  >
                    {character ? (
                      <>
                        <div className="team-character-summary">
                          <header className="team-character-heading">
                            <div>
                              <h2>{character.name}</h2>
                              <p>{character.race} · {character.class}</p>
                            </div>
                            <span aria-hidden="true">↗</span>
                          </header>
                          <div className="team-character-portrait">
                            <Sprite id={character.id} name={character.name} />
                          </div>
                          <div className="team-character-equipment">
                            <span>
                              {selectedHat && <Sprite id={selectedHat.id} name={selectedHat.mundaneName} folder="hats" />}
                              <span><small>Chapéu</small><strong>{selectedHat?.mundaneName ?? "Nenhum"}</strong></span>
                            </span>
                            <span>
                              {selectedWeapon && <Sprite id={selectedWeapon.id} name={selectedWeapon.mundaneName} folder="weapons" />}
                              <span><small>Arma</small><strong>{selectedWeapon?.mundaneName ?? "Nenhuma"}</strong></span>
                            </span>
                          </div>
                          <div className="team-character-stats" aria-label="Status do personagem">
                            {statRows.map((row) => (
                              <span key={row.key}>{row.label}<strong>{row.value}</strong></span>
                            ))}
                          </div>
                        </div>
                        <div className="team-character-abilities">
                          <h3>Habilidades</h3>
                          {character.abilities.map((ability) => (
                            <article className={ability.kind} key={ability.id}>
                              <strong>{ability.name}</strong>
                              <p>{ability.description}</p>
                            </article>
                          ))}
                        </div>
                      </>
                    ) : (
                      <div className="team-character-summary">
                        <header className="team-character-heading">
                          <h2>Escolher personagem</h2>
                          <span aria-hidden="true">↗</span>
                        </header>
                        <p className="team-character-empty">Selecione para escolher um personagem.</p>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
            <aside className={`saved-teams-panel${savedTeamPanelOpen ? "" : " collapsed"}`}>
              <header className="saved-teams-heading">
                {savedTeamPanelOpen && <h2>Equipes Salvas</h2>}
                <button
                  type="button"
                  aria-label={savedTeamPanelOpen ? "Recolher Equipes Salvas" : "Expandir Equipes Salvas"}
                  aria-expanded={savedTeamPanelOpen}
                  title={savedTeamPanelOpen ? "Recolher painel" : "Expandir painel"}
                  onClick={() => setSavedTeamPanelOpen((open) => !open)}
                >
                  {savedTeamPanelOpen ? "›" : "‹"}
                </button>
              </header>
              {savedTeamPanelOpen && (
                <div className="saved-teams-content">
                  <form
                    className="saved-team-save-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      saveCurrentTeam();
                    }}
                  >
                    <label htmlFor="saved-team-name">Salvar equipe atual</label>
                    <div>
                      <input
                        id="saved-team-name"
                        value={savedTeamName}
                        onChange={(event) => setSavedTeamName(event.target.value)}
                        placeholder="Nome da equipe"
                        maxLength={60}
                      />
                      <button className="primary" type="submit">Salvar</button>
                    </div>
                  </form>
                  <div className="saved-team-transfer-actions">
                    <button type="button" onClick={exportTeamList} disabled={savedTeamsState.teams.length === 0}>
                      Exportar lista
                    </button>
                    <button type="button" onClick={() => savedTeamFileInputRef.current?.click()}>
                      Importar
                    </button>
                    <input
                      ref={savedTeamFileInputRef}
                      type="file"
                      accept="application/json,.json"
                      hidden
                      onChange={(event) => void importTeamFile(event.currentTarget.files?.[0], event.currentTarget)}
                    />
                  </div>
                  {(savedTeamNotice || savedTeamsState.error) && (
                    <p className="saved-team-notice" role="status">
                      {savedTeamNotice || savedTeamsState.error}
                    </p>
                  )}
                  <div className="saved-team-list" aria-label="Equipes salvas">
                    {savedTeamsState.teams.map((saved) => (
                      <article className="saved-team-entry" key={saved.id}>
                        <header className="saved-team-entry-heading">
                          <h3 className="saved-team-name" title={saved.name}>{saved.name}</h3>
                          <div className="saved-team-entry-actions">
                            <button
                              type="button"
                              aria-label={`Exportar equipe ${saved.name}`}
                              title="Exportar equipe"
                              onClick={() => exportTeam(saved)}
                            >
                              ↓
                            </button>
                            <button
                              type="button"
                              aria-label={`Deletar equipe ${saved.name}`}
                              title="Deletar equipe"
                              onClick={() => deleteSavedTeam(saved)}
                            >
                              ×
                            </button>
                          </div>
                        </header>
                        <button
                          className="saved-team-load"
                          type="button"
                          aria-label={`Carregar equipe ${saved.name}`}
                          onClick={() => loadSavedTeam(saved)}
                        >
                          {saved.members.map((member, index) => {
                            const character = teamMemberCharacter(member, index);
                            const hat = hats.find((entry) => entry.id === member.hatId);
                            const weapon = weapons.find((entry) => entry.id === member.weaponId);
                            return (
                              <div className="saved-team-member" key={`${saved.id}-${index}`}>
                                {character && (
                                  <div className="saved-team-character">
                                    <Sprite id={character.id} name={character.name} />
                                  </div>
                                )}
                                <div className="saved-team-equipment">
                                  {hat && <Sprite id={hat.id} name={hat.mundaneName} folder="hats" />}
                                  {weapon && <Sprite id={weapon.id} name={weapon.mundaneName} folder="weapons" />}
                                </div>
                              </div>
                            );
                          })}
                        </button>
                      </article>
                    ))}
                  </div>
                </div>
              )}
            </aside>
          </div>
          {teamEditorContext === "pvp" && (
            <footer className="team-start-bar">
              <button
                className="primary"
                type="button"
                disabled={!editorResolved || pvpStatus !== "connected" || !pvpRoom}
                onClick={savePvpTeam}
              >
                Enviar equipe ao lobby
              </button>
            </footer>
          )}
          {teamEditorContext === "damage-test" && (
            <footer className="team-start-bar">
              <button className="primary" type="button" disabled={!editorResolved} onClick={startDamageTest}>
                Iniciar teste de dano
              </button>
            </footer>
          )}
          {teamEditorContext === "pvp" && pvpTeamError && <p className="pvp-error">{pvpTeamError}</p>}
          {picker && (
            <CatalogPicker
              picker={picker}
              team={editorTeam}
              mode={editorMode}
              onClose={() => setPicker(null)}
              onSelect={(memberSelection) => {
                updateMember(picker.index, memberSelection);
                setPicker(null);
              }}
            />
          )}
        </section>
      )}

      {screen === "encounters" && (
        <section className="encounter-screen expedition-screen">
          <header className="expedition-header">
            <div className="expedition-header-actions">
              <button className="back expedition-menu-link" type="button" onClick={() => setScreen("menu")}>← Voltar</button>
            </div>
            <div className="expedition-title">
              <h1>Quadro de Expedições</h1>
              <p>
                Hoje, {dailyExpedition.dayName}: desafios ativos por dois dias —{" "}
                {dailyExpedition.challenges.map((challenge) => challenge.title).join(" · ")}
                {" · "}
                {dailyExpedition.featuredEncounters.length} cenários recebem bônus variados
              </p>
            </div>
            <MusicVolumeControl volume={musicVolume} onChange={setMusicVolume} compact />
          </header>

          <div className="expedition-layout">
            <section className="expedition-board-frame" aria-label="Mural de encontros disponíveis">
              <header className="expedition-board-toolbar">
                <div className="expedition-board-heading">
                  <p className="eyebrow">Registros de campo</p>
                  <h2>Expedições</h2>
                  <span aria-live="polite">
                    {visibleEncounters.length} {visibleEncounters.length === 1 ? "registro" : "registros"}
                  </span>
                </div>
                <div className="expedition-filters">
                  <label>
                    <span>Buscar</span>
                    <input
                      type="search"
                      value={encounterSearch}
                      placeholder="Nome ou descrição"
                      aria-label="Buscar encontros por nome ou descrição"
                      onChange={(event) => setEncounterSearch(event.target.value)}
                    />
                  </label>
                  <label>
                    <span>Dificuldade</span>
                    <select
                      value={encounterDifficultyFilter}
                      aria-label="Filtrar por dificuldade"
                      onChange={(event) => {
                        const difficulty = encounterDifficultyOptions.find((option) => option === event.target.value);
                        setEncounterDifficultyFilter(difficulty ?? "all");
                      }}
                    >
                      <option value="all">Todas</option>
                      {encounterDifficultyOptions.map((difficulty) => (
                        <option key={difficulty} value={difficulty}>{difficulty}</option>
                      ))}
                    </select>
                  </label>
                </div>
              </header>

              {visibleEncounters.length > 0 ? (
                <ul className="expedition-board-grid">
                  {visibleEncounters.map((encounter) => {
                    const opponentGroups = encounterOpponentGroups(encounter);
                    const isSelected = selectedEncounter?.id === encounter.id;
                    const isBoss = isBossEncounter(encounter);
                    const dailyMultipliers = dailyModifiersForEncounter(dailyExpedition, encounter.id);
                    const dailyModifierLabel = encounterMultiplierLabel(dailyMultipliers);
                    return (
                      <li key={encounter.id}>
                        <article
                          className={`expedition-slip${isSelected ? " selected" : ""}`}
                          data-difficulty={encounter.difficulty}
                          role="button"
                          aria-label={`${encounter.title}, dificuldade ${encounter.difficulty}${isBoss ? ", encontro de chefe" : ""}`}
                          aria-pressed={isSelected}
                          tabIndex={0}
                          onClick={() => setSelectedEncounterId(encounter.id)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              setSelectedEncounterId(encounter.id);
                            }
                          }}
                        >
                          <span className="expedition-pin" aria-hidden="true" />
                          <div className="expedition-slip-meta">
                            <span className="expedition-slip-kind">
                              {encounter.dailyChallenge ? "Desafio diário" : "Relatório de campo"}
                            </span>
                            <span className="expedition-difficulty">{encounter.difficulty}</span>
                          </div>
                          {encounter.chapter && <span className="expedition-chapter">{encounter.chapter}</span>}
                          {isBoss && <span className="expedition-boss-mark">Chefe</span>}
                          {dailyModifierLabel && (
                            <span className="expedition-daily-bonus">
                              Destaque de hoje · {dailyModifierLabel}
                            </span>
                          )}
                          <h3>{encounter.title}</h3>
                          <p className="expedition-slip-description">{encounter.description}</p>
                          <div
                            className={`expedition-scene${encounter.background ? "" : " no-art"}`}
                            style={encounterSceneStyle(encounter.background)}
                            role="img"
                            aria-label={encounter.background
                              ? `Cenário de combate de ${encounter.title}`
                              : `Sem ilustração de cenário para ${encounter.title}`}
                          >
                            {!encounter.background && <span>Registro sem arte de local</span>}
                            <span className="expedition-scene-caption">Cenário registrado</span>
                          </div>
                          <div className="expedition-sightings">
                            <span>{encounter.opponentIds.length} avistamentos</span>
                            <div className="expedition-sighting-sprites" aria-label="Criaturas registradas">
                              {opponentGroups.slice(0, 4).map(({ character, count }) => (
                                <span className="expedition-sighting" key={character.id} title={`${character.name} ×${count}`}>
                                  <Sprite
                                    id={character.id}
                                    name={character.name}
                                    folder={enemies.some((enemy) => enemy.id === character.id) ? "enemies" : "characters"}
                                  />
                                  {count > 1 && <small>×{count}</small>}
                                </span>
                              ))}
                              {opponentGroups.length > 4 && (
                                <span className="expedition-sighting-more">+{opponentGroups.length - 4}</span>
                              )}
                            </div>
                          </div>
                        </article>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="expedition-no-results">Nenhum registro corresponde a essa busca.</p>
              )}
            </section>

            <aside className="expedition-inspector" aria-live="polite">
              {selectedEncounter ? (
                <>
                  <div className="expedition-inspector-header">
                    <div>
                      <p className="eyebrow">
                        {selectedEncounter.dailyChallenge ? "Desafio diário" : "Relatório de expedição"}
                      </p>
                      <span className="expedition-inspector-difficulty">{selectedEncounter.difficulty}</span>
                    </div>
                    {isBossEncounter(selectedEncounter) && <span className="expedition-boss-mark">Chefe</span>}
                  </div>
                  <h2>{selectedEncounter.title}</h2>
                  {selectedEncounter.chapter && <span className="expedition-chapter">{selectedEncounter.chapter}</span>}
                  <div
                    className={`expedition-inspector-scene${selectedEncounter.background ? "" : " no-art"}`}
                    style={encounterSceneStyle(selectedEncounter.background)}
                    role="img"
                    aria-label={selectedEncounter.background
                      ? `Cenário de combate de ${selectedEncounter.title}`
                      : `Sem ilustração de cenário para ${selectedEncounter.title}`}
                  >
                    {!selectedEncounter.background && <span>Sem arte de cenário</span>}
                  </div>
                  <p className="expedition-inspector-description">{selectedEncounter.description}</p>
                  {selectedEncounterModifierLabel && (
                    <p className="expedition-modifier-note">
                      Modificadores de hoje: {selectedEncounterModifierLabel}
                    </p>
                  )}
                  <div className="expedition-enemy-heading">
                    <h3>Criaturas avistadas</h3>
                    <span>{selectedEncounter.opponentIds.length} no total</span>
                  </div>
                  <ul className="expedition-enemy-list">
                    {encounterOpponentGroups(selectedEncounter).map(({ character, count }) => (
                      <li key={character.id}>
                        <Sprite
                          id={character.id}
                          name={character.name}
                          folder={enemies.some((enemy) => enemy.id === character.id) ? "enemies" : "characters"}
                        />
                        <span className="expedition-enemy-info">
                          <strong>{character.name}</strong>
                          <small>{character.class}</small>
                        </span>
                        <span className="expedition-enemy-count">×{count}</span>
                      </li>
                    ))}
                  </ul>
                  <button className="primary encounter-start expedition-start" type="button" onClick={() => startBattle(selectedEncounter)}>
                    Iniciar encontro
                  </button>
                </>
              ) : (
                <div className="expedition-inspector-empty">
                  <p className="eyebrow">Relatório de expedição</p>
                  <h2>Sem registros encontrados</h2>
                  <p>Ajuste a busca ou o filtro para continuar explorando.</p>
                </div>
              )}
            </aside>
          </div>
        </section>
      )}

      {screen === "siege" && selectedSiegeBoss && (
        <section
          className="encounter-screen siege-screen"
          style={{
            backgroundImage: `linear-gradient(180deg, rgba(20, 27, 21, .78), rgba(20, 27, 21, .91)), url("${import.meta.env.BASE_URL}sprites/backgrounds/menus/siege_back.png")`,
          }}
        >
          <header className="siege-room-header">
            <button className="back" type="button" onClick={() => setScreen("menu")}>← Voltar</button>
            <div className="siege-room-title">
              <h1>O Cerco</h1>
              <p>Estude a ameaça e escolha até onde levar o desafio.</p>
            </div>
            <MusicVolumeControl volume={musicVolume} onChange={setMusicVolume} compact />
          </header>

          <div className="siege-layout siege-containment-layout">
            <nav className="siege-boss-list" aria-label="Chefes do Cerco">
              <header className="siege-catalog-heading">
                <p className="eyebrow">Arquivo de ameaças</p>
                <h2>Chefes catalogados</h2>
                <span>{siegeBosses.length} registros · {selectedSiegeBoss.ascensions.length} ascensões cada</span>
              </header>
              {siegeBosses.map((boss) => (
                <button
                  type="button"
                  key={boss.id}
                  className={`siege-boss-option${selectedSiegeBoss.id === boss.id ? " selected" : ""}`}
                  aria-pressed={selectedSiegeBoss.id === boss.id}
                  onClick={() => {
                    setSelectedSiegeBossId(boss.id);
                    setSelectedSiegeAscension(getSiegeBossProgress(siegeProgress, boss.id).unlockedAscension);
                  }}
                  data-threat={boss.id}
                >
                  <Sprite id={boss.combatantId} name={boss.name} folder="enemies" />
                  <span className="siege-boss-option-copy">
                    <strong>{boss.name}</strong>
                    <small>
                      {getSiegeBossProgress(siegeProgress, boss.id).unlockedAscension}/{boss.ascensions.length} ascensões desbloqueadas
                      · {Object.keys(getSiegeBossProgress(siegeProgress, boss.id).victories).length} vitórias
                    </small>
                    {selectedSiegeBoss.id === boss.id && (
                      <small className="siege-boss-current">Selecionada · Ascensão {selectedSiegeAscension}</small>
                    )}
                  </span>
                </button>
              ))}
            </nav>

            <main className="siege-main-panel" data-threat={selectedSiegeBoss.id}>
              {siegeProgressNotice && (
                <p className="siege-progress-notice" role="status">{siegeProgressNotice}</p>
              )}
              <section className="siege-threat-hero">
                <div
                  className="siege-threat-art"
                  style={{
                    backgroundImage: `linear-gradient(90deg, rgba(21, 29, 22, .08), rgba(21, 29, 22, .58)), url("${import.meta.env.BASE_URL}sprites/backgrounds/${encodeURIComponent(selectedSiegeBoss.background)}")`,
                  }}
                  role="img"
                  aria-label={`Cenário associado a ${selectedSiegeBoss.name}`}
                >
                  <Sprite id={selectedSiegeBoss.combatantId} name={selectedSiegeBoss.name} folder="enemies" />
                </div>
                <div className="siege-threat-copy">
                  <p className="eyebrow">Registro de ameaça</p>
                  <h2>{selectedSiegeBoss.name}</h2>
                  {selectedSiegeCharacter && (
                    <>
                      <p className="siege-threat-profile">{selectedSiegeCharacter.profile}</p>
                      <div className="siege-threat-facts" aria-label="Dados do chefe">
                        <span><small>Espécie</small><strong>{selectedSiegeCharacter.race}</strong></span>
                        <span><small>Classe</small><strong>{selectedSiegeCharacter.class}</strong></span>
                      </div>
                    </>
                  )}
                </div>
              </section>

              <section className="siege-progression-panel" aria-label="Progressão de ascensões">
                <header className="siege-section-heading">
                  <div>
                    <p className="eyebrow">Escalada de ameaça</p>
                    <h2>Trilha de ascensão</h2>
                  </div>
                  <span>
                    {selectedSiegeBossProgress?.unlockedAscension ?? 1}/{selectedSiegeBoss.ascensions.length} desbloqueadas
                  </span>
                </header>
                <ol className="siege-ascension-track">
                  {selectedSiegeBoss.ascensions.map((ascension) => {
                    const isSelected = selectedSiegeAscension === ascension.level;
                    const isBeforeSelection = ascension.level < selectedSiegeAscension;
                    const isUnlocked = ascension.level <= (selectedSiegeBossProgress?.unlockedAscension ?? 1);
                    const isCompleted = Boolean(getSiegeVictory(siegeProgress, selectedSiegeBoss.id, ascension.level));
                    return (
                      <li
                        key={ascension.level}
                        className={`${isBeforeSelection ? "before-selection" : ""}${!isUnlocked ? " is-locked" : ""}${isCompleted ? " is-completed" : ""}`}
                        data-level={ascension.level}
                      >
                        <button
                          type="button"
                          className={`siege-ascension-step${isSelected ? " selected" : ""}${isBeforeSelection ? " before-selection" : ""}${!isUnlocked ? " is-locked" : ""}${isCompleted ? " is-completed" : ""}`}
                          aria-label={`Ascensão ${ascension.level}${isCompleted ? ", concluída" : ""}${!isUnlocked ? ", bloqueada" : ""}${isSelected ? ", selecionada" : ""}`}
                          aria-pressed={isSelected}
                          aria-current={isSelected ? "step" : undefined}
                          title={isUnlocked
                            ? `${ascension.description}${isCompleted ? " · Concluída" : ""}`
                            : `Bloqueada. Vença a Ascensão ${ascension.level - 1} para desbloquear.`}
                          disabled={!isUnlocked}
                          onClick={() => setSelectedSiegeAscension(ascension.level)}
                        >
                          <span>{isUnlocked ? String(ascension.level).padStart(2, "0") : "🔒"}</span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </section>

              <div className="siege-modifier-panels">
                <section className="siege-active-modifiers">
                  <header className="siege-section-heading">
                    <div>
                      <p className="eyebrow">Acúmulo atual</p>
                      <h2>Modificadores ativos</h2>
                    </div>
                    <span>{selectedSiegeModifiers.length} ativos</span>
                  </header>
                  <ol>
                    {selectedSiegeModifiers.map((ascension) => (
                      <li key={ascension.level}>
                        <span className="siege-modifier-level">{String(ascension.level).padStart(2, "0")}</span>
                        <p>{ascension.description}</p>
                      </li>
                    ))}
                  </ol>
                </section>

                <aside className="siege-current-panel">
                  <p className="eyebrow">Ascensão atual</p>
                  <h2>Ascensão {selectedSiegeAscension}</h2>
                  <p className="siege-current-description">
                    {selectedSiegeAscensionData?.description ?? "Modificador indisponível."}
                  </p>
                  <section className="siege-completion-team">
                    <strong>Equipe que venceu este nível</strong>
                    {selectedSiegeVictory
                      ? <SiegeTeamPreview members={selectedSiegeVictory.team} />
                      : <span>Ainda não foi vencida.</span>}
                  </section>
                </aside>
              </div>

              <button
                className="primary encounter-start siege-start"
                type="button"
                disabled={!resolved
                  || selectedSiegeAscension > (selectedSiegeBossProgress?.unlockedAscension ?? 1)}
                onClick={() => startSiegeBattle(selectedSiegeBoss.id, selectedSiegeAscension)}
              >
                Iniciar Cerco · Ascensão {selectedSiegeAscension}
              </button>
            </main>
          </div>
          <footer className="siege-room-footer">
            <button className="back siege-reset-progress" type="button" onClick={resetSiegeProgressWithConfirmation}>
              Excluir progresso do Cerco
            </button>
          </footer>
        </section>
      )}

      {screen === "combat" && combatScreenBattle && (
        <CombatScreen
          battle={combatScreenBattle}
          isDamageTest={isDamageTestBattle(combatScreenBattle)}
          onRepeatDamageTest={startDamageTest}
          encounterTitle={currentEncounterTitle}
          background={currentEncounterBackground}
          applyAction={applyPlayerAction}
          onExit={exitCombat}
          musicVolume={musicVolume}
          setMusicVolume={setMusicVolume}
          isPvp={Boolean(isPvpCombat)}
          isPvpHost={isPvpHost}
          canAct={canActInPvp}
          isSpectator={pvpMyRole === "spectator"}
          playerSide={pvpPlayerSide}
          pvpStatus={pvpStatus}
          pvpError={isPvpCombat ? pvpError : undefined}
          battleMusicNeedsGesture={battleMusicNeedsGesture}
          onEnableBattleMusic={resumeBattleMusic}
          onPvpRematch={handlePvpRematch}
          siegeRun={siegeRun ? {
            bossName: combatSiegeBoss?.name ?? "Chefe do Cerco",
            ascension: siegeRun.ascension,
            nextAscension: nextCombatSiegeAscension?.level,
            nextAscensionModifiers: nextCombatSiegeAscension
              ? [nextCombatSiegeAscension]
              : [],
          } : undefined}
          onContinueSiege={siegeRun && nextCombatSiegeAscension
            ? () => startSiegeBattle(siegeRun.bossId, siegeRun.ascension + 1)
            : undefined}
        />
      )}

      {screen === "guide" && (
        <section className="guide-screen">
          <header className="topbar">
            <button className="back" type="button" onClick={() => setScreen("menu")}>← Voltar</button>
            <div className="field-guide-heading">
              <h1>Compêndio de Campo</h1>
              <p className="field-guide-header-subtitle">Conhecimento e descobertas da aventura</p>
            </div>
            <MusicVolumeControl volume={musicVolume} onChange={setMusicVolume} compact />
          </header>
          <GuidePage active={guideSection} onChange={setGuideSection} Sprite={Sprite} />
        </section>
      )}
    </main>
  );
}

function CombatScreen({
  battle,
  isDamageTest,
  onRepeatDamageTest,
  encounterTitle,
  background,
  applyAction,
  onExit,
  musicVolume,
  setMusicVolume,
  isPvp,
  isPvpHost,
  canAct,
  isSpectator,
  playerSide,
  pvpStatus,
  pvpError,
  battleMusicNeedsGesture,
  onEnableBattleMusic,
  onPvpRematch,
  siegeRun,
  onContinueSiege,
}: {
  battle: BattleState;
  isDamageTest: boolean;
  onRepeatDamageTest: () => void;
  encounterTitle: string;
  background?: string;
  applyAction: (abilityId: string | null, targetId?: string) => void;
  onExit: () => void;
  musicVolume: number;
  setMusicVolume: (volume: number) => void;
  isPvp: boolean;
  isPvpHost: boolean;
  canAct: boolean;
  isSpectator: boolean;
  playerSide: SideId;
  pvpStatus: MultiplayerStatus;
  pvpError?: string;
  battleMusicNeedsGesture: boolean;
  onEnableBattleMusic: () => void;
  onPvpRematch: () => void;
  siegeRun?: {
    bossName: string;
    ascension: number;
    reward?: { id: string; name: string; kind: "character" | "hat" | "weapon" };
    nextAscension?: number;
    nextAscensionModifiers: SiegeAscension[];
  };
  onContinueSiege?: () => void;
}) {
  const active = battle.combatants.find((combatant) => combatant.id === battle.activeId);
  const damageTestSummary = isDamageTest ? summarizeDamageTest(battle) : null;
  const automaticSummon = active?.summonOwnerId !== undefined
    && (active.spriteId === "escudo-arcano"
      || active.passives.includes("corvus-automatic-summon")
      || active.passives.includes("melora-automatic-summon"));
  const battleHistoryRef = useRef<HTMLOListElement | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [inspectedCombatantId, setInspectedCombatantId] = useState<string | null>(battle.activeId);
  const [showLiveStatusChanges, setShowLiveStatusChanges] = useState(false);
  const [siegeProgressCollapsed, setSiegeProgressCollapsed] = useState(false);
  const shouldRevealHighlights = !isDamageTest
    && battle.phase === "ended"
    && battle.winner !== null;
  const [revealedVictorySeed, setRevealedVictorySeed] = useState<number | null>(null);
  useEffect(() => {
    setRevealedVictorySeed(null);
    if (!shouldRevealHighlights) return;
    const timer = window.setTimeout(() => setRevealedVictorySeed(battle.seed), 3000);
    return () => window.clearTimeout(timer);
  }, [battle.phase, battle.seed, shouldRevealHighlights]);
  const showCombatHighlights = shouldRevealHighlights && revealedVictorySeed === battle.seed;
  const hasSiegeRun = Boolean(siegeRun);
  useEffect(() => {
    if (battle.phase !== "ended") setSiegeProgressCollapsed(false);
  }, [battle.phase, battle.seed]);
  useEffect(() => {
    if (showCombatHighlights && hasSiegeRun) setSiegeProgressCollapsed(true);
  }, [showCombatHighlights, hasSiegeRun]);
  const combatHighlights = useMemo(
    () => shouldRevealHighlights ? buildCombatHighlights(battle) : [],
    [battle, shouldRevealHighlights],
  );
  const combatantsOnField = battle.combatants.filter((combatant) =>
    combatant.summonOwnerId === undefined || combatant.alive,
  );
  const enemiesInBattle = combatantsOnField.filter((combatant) => combatant.side !== playerSide);
  const allies = combatantsOnField.filter((combatant) => combatant.side === playerSide);
  const tacticalAnalysisAvailable = allies.some((ally) =>
    ally.alive && ally.passives.includes(equipmentPassiveId("oculos-natacao")),
  );
  const [pendingTargetAbilityId, setPendingTargetAbilityId] = useState<string | null>(null);
  const pendingTargetAbility = active?.abilities.find((ability) => ability.id === pendingTargetAbilityId);
  const inspectedCombatant = battle.combatants.find((combatant) => combatant.id === inspectedCombatantId) ?? active;
  const crownedOfferSpearSelfAim = Boolean(
    active?.passives.includes("asa-invisivel-mercado")
    && active.marketCrown
    && active.marketGems >= 50
    && active.marketCoins >= 50
    && pendingTargetAbility?.id === "lanca-da-oferta",
  );
  const pendingAttack = active?.pendingAttack;
  const backgroundUrl = background
    ? `${import.meta.env.BASE_URL}sprites/backgrounds/${encodeURIComponent(background)}`
    : undefined;
  useEffect(() => {
    setPendingTargetAbilityId(null);
  }, [battle.activeId, battle.phase]);
  useEffect(() => {
    setInspectedCombatantId(battle.activeId);
  }, [battle.activeId, battle.round, battle.queueIndex]);

  const pendingTargets = pendingTargetAbility && active
    ? battle.combatants.filter((combatant) => {
      if (!combatant.alive || combatant.hp <= 0) return false;
      if (!pendingTargetAbility.canTargetHidden
        && combatant.effects.some((effect) => effect.kind === "hidden")
        && !(crownedOfferSpearSelfAim && combatant.id === active.id)) return false;
      if (pendingTargetAbility.target === "enemy"
        && combatant.side === active.side
        && !(crownedOfferSpearSelfAim && combatant.id === active.id)) return false;
      if (pendingTargetAbility.target === "ally" && combatant.side !== active.side) return false;
      if (pendingTargetAbility.target === "any" && !combatant.alive) return false;
      if (pendingTargetAbility.targetMustHaveClass
        && combatant.combatClass !== pendingTargetAbility.targetMustHaveClass) return false;
      if (combatant.spriteId === "oswaldo") {
        const protectiveBeast = battle.combatants.find((candidate) =>
          candidate.side === combatant.side
          && candidate.alive
          && candidate.passives.includes("siege-protect-oswaldo"),
        );
        if (protectiveBeast && protectiveBeast.hp / protectiveBeast.maxHp > 0.75) return false;
      }
      return true;
    }).filter((combatant, _index, candidates) => {
      if (pendingTargetAbility.target !== "enemy" || pendingTargetAbility.ignoreThreat) return true;
      const threatened = candidates.some((candidate) =>
        candidate.side !== active.side && candidate.effects.some((effect) => effect.kind === "threat"),
      );
      return !threatened
        || (crownedOfferSpearSelfAim && combatant.id === active.id)
        || combatant.effects.some((effect) => effect.kind === "threat");
    })
      .filter((combatant) => !pendingTargetAbility.targetMustHaveEffect
        || combatant.effects.some((effect) => effect.kind === pendingTargetAbility.targetMustHaveEffect))
    : [];
  function selectTarget(target: CombatantState) {
    if (!pendingTargetAbility || !pendingTargets.some((candidate) => candidate.id === target.id)) {
      setInspectedCombatantId(target.id);
      return;
    }
    setInspectedCombatantId(target.id);
    applyAction(pendingTargetAbility.id, target.id);
    setPendingTargetAbilityId(null);
  }

  const previewedTurns = previewNextTurns(battle, 7);
  const futureTurns = active
    && previewedTurns[0]?.combatantId === active.id
    && previewedTurns[0].round === battle.round
    ? previewedTurns.slice(1)
    : previewedTurns;
  const turnForecast = active
    ? [{ combatantId: active.id, round: battle.round, roundBoundaryBefore: false }, ...futureTurns.slice(0, 6)]
    : previewedTurns;
  const forecastActionsByCombatant = new Map<string, number>();
  const activeCharacter = active ? findCharacterRecord(active.spriteId) : undefined;
  const inspectedCharacter = inspectedCombatant ? findCharacterRecord(inspectedCombatant.spriteId) : undefined;
  const inspectedPassives = inspectedCharacter?.abilities.filter((ability) => ability.kind === "passive") ?? [];
  const inspectedCopiedPassives = inspectedCombatant?.borrowedPassives
    .map(findAbilityRecord)
    .filter((ability) => ability?.kind === "passive") ?? [];
  const inspectedEquipmentPassives = [...new Set([
    ...(inspectedCombatant?.passives ?? []),
    ...(inspectedCombatant?.borrowedPassives ?? []),
  ])]
    .map(equipmentForPassive)
    .filter((equipment): equipment is NonNullable<typeof equipment> => equipment !== undefined);
  const pendingAttackTarget = pendingAttack
    ? battle.combatants.find((combatant) => combatant.id === pendingAttack.targetId)
    : undefined;
  const pendingAbilities = activeCharacter?.abilities.filter(
    (ability) => ability.kind === "active" && toCombatAbility(ability) === null,
  ) ?? [];
  const proofSources = getProofSources(battle);
  const proofVisible = proofSources.length > 0;
  const loveProof = battle.loveProof;
  const enemySide = playerSide === "a" ? "b" : "a";
  const proofPassiveIds = [...new Set(proofSources.flatMap((source) => source.passiveIds))];
  const proofEffects = proofPassiveIds
    .filter((passiveId) => !passiveId.startsWith("equipment-"))
    .map(findAbilityRecord)
    .filter((ability): ability is NonNullable<typeof ability> => ability !== undefined);
  const proofEquipment = proofPassiveIds
    .filter((passiveId) => passiveId.startsWith("equipment-"))
    .map(equipmentForPassive)
    .filter((equipment): equipment is NonNullable<typeof equipment> => equipment !== undefined);
  const proofDetails = [
    `Contador compartilhado da batalha: ${battle.proof} acúmulos.`,
    "Passivas em campo que utilizam a Prova:",
    ...proofEquipment.map((equipment) =>
      `${equipment.name} (${equipment.mundaneName}): ${equipment.passiveOrActive}`,
    ),
    ...proofEffects.map((ability) => `${ability.name}: ${ability.description}`),
  ].join("\n\n");
  const eventLog = battle.events.flatMap((event, index) => {
    const description = describeBattleEvent(event);
    if (!description) return [];
    return [{
      ...description,
      index,
      combatants: description.combatantIds.flatMap((id) => {
        const combatant = battle.combatants.find((candidate) => candidate.id === id);
        return combatant ? [combatant] : [];
      }),
    }];
  }).slice(-20).reverse();
  const [floatingNumbers, setFloatingNumbers] = useState<FloatingNumber[]>([]);
  const processedEvents = useRef(0);
  const proofAudioContext = useRef<AudioContext | null>(null);

  useEffect(() => {
    const firstNewEventIndex = processedEvents.current;
    const newEvents = battle.events.slice(firstNewEventIndex);
    processedEvents.current = battle.events.length;
    if (newEvents.some((event) => event.type === "proof-increased") && typeof window.AudioContext === "function") {
      const context = proofAudioContext.current ?? new window.AudioContext();
      proofAudioContext.current = context;
      const ringBell = () => {
        const oscillator = context.createOscillator();
        const volume = context.createGain();
        const now = context.currentTime;
        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(880, now);
        oscillator.frequency.setValueAtTime(660, now + 0.18);
        volume.gain.setValueAtTime(0.0001, now);
        volume.gain.exponentialRampToValueAtTime(0.16, now + 0.025);
        volume.gain.exponentialRampToValueAtTime(0.0001, now + 0.75);
        oscillator.connect(volume);
        volume.connect(context.destination);
        oscillator.start(now);
        oscillator.stop(now + 0.8);
      };
      if (context.state === "suspended") {
        void context.resume().then(ringBell).catch((error: unknown) => {
          console.error("Could not resume the proof-counter bell audio.", error);
        });
      } else {
        ringBell();
      }
    }

    const numbers = newEvents.flatMap((event, index): FloatingNumber[] => {
      const eventIndex = firstNewEventIndex + index;
      const amount = Number(event.amount ?? 0);
      if (event.type === "turn-passed") {
        return [{
          id: `pass-${eventIndex}`,
          text: "Passe",
          kind: "pass",
          critical: false,
          targetId: String(event.combatantId ?? ""),
        }];
      }
      if (event.type === "attack-missed") {
        return [{
          id: `miss-${eventIndex}`,
          text: "Erro",
          kind: "miss",
          critical: false,
          targetId: String(event.targetId ?? ""),
        }];
      }
      if (event.type === "turn-stunned") {
        return [{
          id: `stunned-${eventIndex}`,
          text: "Atordoado",
          kind: "stunned",
          critical: false,
          targetId: String(event.combatantId ?? ""),
        }];
      }
      if (event.type === "effect-applied" || event.type === "effect-ended") {
        const applied = event.type === "effect-applied";
        const effectId = String(event.effect ?? "");
        return [{
          id: `effect-${eventIndex}`,
          text: `${applied ? "+" : "−"} ${combatEffectNames[effectId] ?? effectId}`,
          kind: applied ? "effect-applied" : "effect-ended",
          critical: false,
          targetId: String(event.targetId ?? event.combatantId ?? ""),
        }];
      }
      if (event.type === "damage") {
        if (amount <= 0) return [];
        const attacker = battle.combatants.find((combatant) => combatant.id === event.attackerId);
        const ability = attacker?.abilities.find((candidate) => candidate.id === event.abilityId);
        const damagePower = event.power ?? ability?.power;
        return [{
          id: `damage-${eventIndex}`,
          text: String(Math.round(amount)),
          kind: damagePower === "imaginary" ? "imaginary" : "physical",
          critical: Boolean(event.critical),
          targetId: String(event.targetId ?? ""),
        }];
      }
      if (event.type === "healed") {
        const healing = amount + Number(event.overflow ?? 0);
        if (healing <= 0) return [];
        return [{
          id: `heal-${eventIndex}`,
          text: `+${Math.round(amount > 0 ? amount : healing)}`,
          kind: "heal",
          critical: false,
          targetId: String(event.targetId ?? ""),
        }];
      }
      if (amount <= 0) return [];
      return [];
    });

    if (numbers.length > 0) setFloatingNumbers((current) => [...current, ...numbers]);
  }, [battle]);

  useEffect(() => () => {
    const context = proofAudioContext.current;
    if (context && context.state !== "closed") {
      void context.close().catch((error: unknown) => {
        console.error("Could not close the proof-counter audio context.", error);
      });
    }
  }, []);

  function displayFloatingNumber(numberId: string) {
    setFloatingNumbers((current) => current.filter((number) => number.id !== numberId));
  }

  function renderFloatingNumbers(combatantId: string) {
    const targetNumbers = floatingNumbers.filter((number) => number.targetId === combatantId);
    if (targetNumbers.length === 0) return null;
    return (
      <div className="fighter-floating-numbers" aria-live="polite">
        {targetNumbers.map((number) => (
          <span
            className={`floating-number ${number.kind}${number.critical ? " critical" : ""}`}
            key={number.id}
            onAnimationEnd={() => displayFloatingNumber(number.id)}
          >
            {number.critical && <small>CRÍTICO</small>}
            {number.text}
          </span>
        ))}
      </div>
    );
  }

  function renderStatuses(
    combatant: CombatantState,
    options: { compact?: boolean; includeStatChanges?: boolean } = {},
  ) {
    const labels: Record<string, { icon: string; label: string }> = {
      bleed: { icon: "🩸", label: "Sangrando" },
      stun: { icon: "⚡", label: "Atordoado" },
      hidden: { icon: "◌", label: "Escondido" },
      threat: { icon: "❗", label: "Ameaça" },
      "death-omen": { icon: "☠", label: "Presságio" },
      plague: { icon: "🦋", label: "Praga" },
      fury: { icon: "🔥", label: "Fúria" },
      heat: { icon: "🌡", label: "Calor" },
      rhythm: { icon: "🎵", label: "Ritmo" },
      guard: { icon: "🛡", label: "Protegido" },
      "damage-immunity": { icon: "🛡", label: "Imune a dano" },
      corrosion: { icon: "🧪", label: "Corrosão" },
      instability: { icon: "⚗", label: "Instabilidade" },
      "serpent-mark": { icon: "🐍", label: "Marca da Serpente" },
      "ferron-mark": { icon: "🐝", label: "Marca do Ferrão" },
      cooperation: { icon: "🤝", label: "Cooperação" },
      "grand-band": { icon: "🎼", label: "Uma banda grandiosa" },
      "rules-of-pip": { icon: "📜", label: "Inventando regras" },
      camouflage: { icon: "🌫", label: "Camuflado" },
      "imagination-defense": { icon: "🛡", label: "Defesa combinada" },
      "imaginary-barrier": { icon: "✨", label: "Barreira Imaginária" },
      "healing-reduction": { icon: "💔", label: "Cura recebida reduzida" },
      "next-damage-reduction": { icon: "🛡", label: "Redução do Próximo Dano" },
      "stun-immunity": { icon: "🎵", label: "Imune a Atordoamento" },
      "critical-immunity": { icon: "🛡", label: "Imune a críticos" },
      "ability-seal": { icon: "🚫", label: "Habilidade bloqueada" },
      evasion: { icon: "💨", label: "Evasão" },
      "physical-reflection": { icon: "🪞", label: "Reflexão física" },
      witness: { icon: "👁", label: "Testemunha" },
      "hidden-immunity": { icon: "⛓", label: "Não pode ficar Escondido" },
      malediction: { icon: "☠", label: "Maldição" },
      "scene-swap-tragedy": { icon: "🎭", label: "Troca de Cena: Tragédia" },
      "scene-swap-comedy": { icon: "🎭", label: "Troca de Cena: Comédia" },
    };
    const statuses: Array<{
      key: string;
      text: string;
      title?: string;
      kind?: string;
      category?: "benefit" | "danger" | "special";
      compactText?: string;
    }> = [];
    const harmfulKinds = new Set([
      "bleed",
      "death-omen",
      "plague",
      "stun",
      "corrosion",
      "healing-reduction",
      "ability-seal",
      "malediction",
    ]);
    const beneficialKinds = new Set([
      "guard", "hidden", "damage-immunity", "stun-immunity", "critical-immunity", "hidden-immunity",
      "imaginary-barrier", "next-damage-reduction", "evasion", "physical-reflection",
      "cooperation", "grand-band", "fury",
    ]);
    const team = battle.combatants.filter((candidate) =>
      candidate.side === combatant.side && candidate.alive,
    );
    if (combatant.passives.includes("equipment-tridente-mare-lago")
      || combatant.borrowedPassives.includes("equipment-tridente-mare-lago")) {
      const critBonus = Math.min(40, battle.proof * 3);
      statuses.push({
        key: "tridente-mare-lago-crit-rate",
        text: battle.proof > 0
          ? `🌊 Maré Contrária · +${critBonus}% CRIT`
          : "🌊 Maré Contrária · aguardando Prova",
        title: battle.proof > 0
          ? `+${critBonus} pontos percentuais de Taxa Crítica (${battle.proof} acúmulos de Prova, máximo +40%). A arma não é uma fonte de Prova e não inicia a contagem.`
          : "Aguardando uma fonte de Prova ativa. Esta arma não é fonte de Prova e não inicia a contagem.",
        category: "benefit",
        compactText: battle.proof > 0 ? `🌊+${critBonus}%` : "🌊…",
      });
    }
    const teamCountedPassives = [
      { id: "uma-banda-grandiosa", combatClass: "Bardo", maxLevel: 3, icon: "🎼", label: "Uma banda grandiosa" },
      { id: "duetos-amigaveis", combatClass: "Bardo", maxLevel: 2, icon: "🎵", label: "Duetos amigáveis" },
      { id: "cooperacao-aditiva", combatClass: "Aventureiro", maxLevel: 3, icon: "🤝", label: "Cooperação Aditiva" },
    ];
    for (const passive of teamCountedPassives) {
      if (!combatant.passives.includes(passive.id) && !combatant.borrowedPassives.includes(passive.id)) continue;
      const level = Math.min(
        passive.maxLevel,
        team.filter((member) => member.combatClass === passive.combatClass).length,
      );
      statuses.push({
        key: `passive-level-${passive.id}`,
        text: `${passive.icon} ${passive.label} · ${level}`,
        title: findAbilityRecord(passive.id)?.description,
        category: "benefit",
        compactText: `${passive.icon}${level}`,
      });
    }
    if (options.compact && combatant.passives.includes("asa-invisivel-mercado")) {
      statuses.push({
        key: "corvus-gems",
        text: `💎 Gemas Preciosas ${combatant.marketGems}/100`,
        title: `Gemas Preciosas: ${combatant.marketGems} de 100`,
        category: "benefit",
        compactText: `💎${combatant.marketGems}`,
      }, {
        key: "corvus-coins",
        text: `🪙 Moedas Valiosas ${combatant.marketCoins}/100`,
        title: `Moedas Valiosas: ${combatant.marketCoins} de 100`,
        category: "benefit",
        compactText: `🪙${combatant.marketCoins}`,
      });
    }
    if (combatant.passives.includes("caca-ao-tesouro")) {
      const depth = combatant.charleyDepth ?? 0;
      statuses.push({
        key: "charley-depth",
        text: `⛏ Profundidade ${depth}/3`,
        title: "Sair de Escondido redefine a Profundidade para 0.",
        category: "special",
        compactText: `⛏${depth}/3`,
      });
    }
    if (combatant.passives.includes("estoque-real")) {
      const pollen = combatant.meloraPollen ?? 0;
      statuses.push({
        key: "melora-pollen",
        text: `🐝 Pólen ${pollen}`,
        title: "Melora e seus servos utilizam o Pólen acumulado.",
        category: "benefit",
        compactText: `🐝${pollen}`,
      });
    }
    if (options.compact && combatant.passives.includes("setup-laboratorio")) {
      statuses.push({
        key: "setup-laboratorio",
        text: `🧪 Frascos Extras ${combatant.extraFlasks}/3`,
        title: findAbilityRecord("setup-laboratorio")?.description,
        category: "benefit",
        compactText: `🧪${combatant.extraFlasks}`,
      });
    }
    if (combatant.marketCrown) {
      statuses.push({
        key: "market-crown",
        text: "👑 Coroa do Mercado",
        title: "Status permanente: Vida, Ataque, Imaginação, Defesa e Velocidade aumentados.",
        category: "benefit",
        compactText: "👑",
      });
    }
    if (combatant.effects.some((effect) => effect.kind === "stat" && effect.sourceId === "corvus-promotion")) {
      statuses.push({
        key: "corvus-promotion",
        text: "⬆️ Promoção",
        title: "Status permanente: +6 de Velocidade.",
        category: "benefit",
        compactText: "⬆️",
      });
    }
    const statEffects = new Map<string, {
      stat: StatName;
      amount: number;
      percentage: boolean;
      sources: Set<string>;
      durations: Set<string>;
    }>();
    const shownKinds = new Set<string>();
    const hasFuryIncontida = combatant.passives.includes("furia-incontida")
      || combatant.borrowedPassives.includes("furia-incontida");
    for (const effect of combatant.effects) {
      const marker = labels[effect.kind];
      if (marker) {
        if (shownKinds.has(effect.kind)) continue;
        shownKinds.add(effect.kind);
        const matchingEffects = combatant.effects.filter((activeEffect) => activeEffect.kind === effect.kind);
        let detail = "";
        switch (effect.kind) {
          case "death-omen":
            detail = ` · ${effect.turnsLeft ?? 0} turno(s)`;
            break;
          case "plague":
            detail = ` · Nível ${effect.amount ?? 1}/3 · -${20 * (effect.amount ?? 1)}% atributos`;
            break;
          case "fury":
            detail = ` · ${effect.amount ?? 0}/${hasFuryIncontida ? 26 : 10} · +${10 * (effect.amount ?? 0)} ATQ`;
            break;
          case "heat":
            detail = ` · ${effect.amount ?? 0} · +${Math.min(10, effect.amount ?? 0) * 5}% CRIT`;
            break;
          case "rhythm":
            detail = ` · ${effect.amount ?? 0}/10`;
            break;
          case "corrosion":
            detail = ` ${effect.amount ?? -10} DEF`;
            break;
          case "bleed":
            detail = (effect.amount ?? 0) >= 5
              ? " (Severo)"
              : (effect.amount ?? 0) >= 3 ? " (Grave)" : "";
            break;
          case "camouflage":
            detail = ` -${effect.amount ?? 35}% Precisão`;
            break;
          case "imaginary-barrier":
            detail = ` ${effect.amount ?? 40}%`;
            break;
          case "next-damage-reduction":
            detail = ` ${effect.amount ?? 20}%`;
            break;
          case "healing-reduction":
            detail = ` -${combatant.effects
              .filter((activeEffect) => activeEffect.kind === "healing-reduction")
              .reduce((sum, activeEffect) => sum + (activeEffect.amount ?? 0), 0)}%`;
            break;
          case "ability-seal":
            detail = `: ${combatant.abilities.find((ability) => ability.id === effect.abilityId)?.name ?? "próxima ação"}`;
            break;
          case "malediction":
            detail = ` (+${Math.round(effect.amount ?? 10)} Sangramento)`;
            break;
        }
        const source = effect.sourceId ? findAbilityRecord(effect.sourceId) : undefined;
        const statusAbilityId = effect.kind === "death-omen"
          ? "pressagio"
          : effect.kind === "plague"
            ? "plantar-praga"
            : effect.kind === "fury"
              ? hasFuryIncontida
                ? "furia-incontida"
                : "progressao-conflito"
              : undefined;
        const statusAbility = statusAbilityId ? findAbilityRecord(statusAbilityId) : undefined;
        const durations = matchingEffects.map((activeEffect, index) => {
          const duration = activeEffect.turnsLeft !== undefined
            ? `${activeEffect.turnsLeft} turno(s)`
            : activeEffect.roundsLeft !== undefined
              ? `${activeEffect.roundsLeft} rodada(s)`
              : "permanente";
          const intensity = activeEffect.amount === undefined
            ? ""
            : ` · intensidade ${activeEffect.amount}${activeEffect.percentage ? "%" : ""}`;
          return `${matchingEffects.length > 1 ? `Aplicação ${index + 1}: ` : ""}${duration}${intensity}`;
        });
        const compactText = effect.kind === "hidden"
          ? "◌"
          : effect.kind === "death-omen"
            ? "☠"
            : effect.kind === "plague"
              ? `🦋${effect.amount ?? 1}`
              : effect.kind === "fury"
                ? `🔥${effect.amount ?? 0}`
                : effect.kind === "heat"
                  ? `🌡${effect.amount ?? 0}`
                  : effect.kind === "rhythm"
                    ? `🎵${effect.amount ?? 0}`
                : effect.kind === "bleed"
                  ? (effect.amount ?? 0) >= 5 ? "🩸3" : (effect.amount ?? 0) >= 3 ? "🩸2" : "🩸"
                  : marker.icon;
        statuses.push({
          key: effect.kind,
          text: `${marker.icon} ${marker.label}${detail}`,
          title: [
            statusAbility?.description ?? source?.description,
            matchingEffects.length > 1 ? `Aplicações registradas: ${matchingEffects.length}` : "",
            ...durations.map((duration) => `Duração: ${duration}`),
          ].filter(Boolean).join("\n"),
          kind: effect.kind,
          category: harmfulKinds.has(effect.kind)
            ? "danger"
            : beneficialKinds.has(effect.kind) ? "benefit" : "special",
          compactText,
        });
        continue;
      }
      if (effect.kind === "stat" && effect.stat) {
        const key = `${effect.stat}:${effect.percentage ? "percent" : "flat"}`;
        const group = statEffects.get(key);
        const duration = effect.turnsLeft !== undefined
          ? `${effect.turnsLeft} turnos`
          : effect.roundsLeft !== undefined
            ? `${effect.roundsLeft} rodadas`
            : "permanente";
        if (group) {
          group.amount += effect.amount ?? 0;
          if (effect.sourceId) group.sources.add(effect.sourceId);
          group.durations.add(duration);
        } else {
          statEffects.set(key, {
            stat: effect.stat,
            amount: effect.amount ?? 0,
            percentage: effect.percentage ?? false,
            sources: new Set(effect.sourceId ? [effect.sourceId] : []),
            durations: new Set([duration]),
          });
        }
      }
    }
    if (combatant.passives.includes("sono-eterno")) {
      statuses.push({
        key: "sono-eterno",
        text: "💤 IA · Imune a Atordoamento",
        title: findAbilityRecord("sono-eterno")?.description,
        category: "benefit",
        compactText: "💤",
      });
    }
    for (const [key, effect] of statEffects) {
      if (options.compact && !options.includeStatChanges) continue;
      const statName = combatStats.find((statEntry) => statEntry.key === effect.stat)?.label ?? effect.stat;
      const details = [
        ...[...effect.sources].map((sourceId) => {
          const source = findAbilityRecord(sourceId);
          return source ? `${source.name}: ${source.description}` : sourceId;
        }),
        `Duração: ${[...effect.durations].join(", ")}`,
      ];
      statuses.push({
        key,
        text: `${Math.round(effect.amount) > 0 ? "+" : ""}${Math.round(effect.amount)}${effect.percentage ? "%" : ""} ${statName}`,
        title: details.join("\n"),
        kind: "stat",
        category: effect.amount >= 0 ? "benefit" : "danger",
        compactText: `${effect.amount > 0 ? "+" : ""}${Math.round(effect.amount)} ${statName}`,
      });
    }
    if (statuses.length === 0) return null;
    return (
      <div
        className={`fighter-statuses${options.compact ? " is-compact" : ""}`}
        aria-label={`Efeitos de ${combatant.name}`}
      >
        {statuses.map((status) => (
          <span
            className="fighter-status"
            data-category={status.category ?? "special"}
            data-effect-kind={status.kind}
            key={status.key}
            title={status.title}
            aria-label={status.text}
            tabIndex={0}
          >
            {options.compact ? status.compactText ?? status.text : status.text}
          </span>
        ))}
      </div>
    );
  }

  function renderCorvusResources(combatant: CombatantState) {
    if (!combatant.passives.includes("asa-invisivel-mercado")) return null;
    return (
      <div
        className="fighter-resource"
        aria-label={`Gemas Preciosas ${combatant.marketGems} de 100; Moedas Valiosas ${combatant.marketCoins} de 100`}
      >
        💎 Gemas {combatant.marketGems}/100 · 🪙 Moedas {combatant.marketCoins}/100
      </div>
    );
  }

  function renderMeloraResources(combatant: CombatantState) {
    if (!combatant.passives.includes("estoque-real")) return null;
    return (
      <div className="fighter-resource" aria-label={`Pólen ${combatant.meloraPollen ?? 0}`}>
        🐝 Pólen {combatant.meloraPollen ?? 0}
      </div>
    );
  }

  return (
    <section
      className={`combat-screen${isPvp ? " pvp-combat-transition" : ""}${isDamageTest ? " damage-test-combat" : ""}`}
      style={{
        backgroundColor: "#000",
        backgroundImage: backgroundUrl
          ? `linear-gradient(rgba(0, 0, 0, .45), rgba(0, 0, 0, .55)), url("${backgroundUrl}")`
          : "none",
        backgroundSize: "cover",
        backgroundPosition: "center",
      }}
    >
      <header className="combat-header">
        <button className="back" type="button" onClick={onExit}>
          {isPvp ? "← Sala PvP" : isDamageTest ? "← Estação de Testes" : siegeRun ? "← Cerco" : "← Cenários"}
        </button>
        <div>
          <p className="eyebrow">
            {isPvp ? `PvP Online · Rodada ${battle.round}`
              : isDamageTest ? `Teste de Dano · Rodada ${String(battle.round).padStart(2, "0")}`
                : siegeRun ? `Cerco · Ascensão ${siegeRun.ascension} · Rodada ${battle.round}`
                  : `Expedição · Rodada ${battle.round}`}
          </p>
          <h1>{isDamageTest
            ? battle.phase === "ended" ? "Teste concluído" : "Teste de Dano"
            : battle.phase === "ended" ? "Combate encerrado" : encounterTitle}</h1>
        </div>
        {isPvp && <PvpConnectionStatus status={pvpStatus} />}
        {battleMusicNeedsGesture && (
          <button className="back" type="button" onClick={onEnableBattleMusic}>
            Ativar música
          </button>
        )}
        <MusicVolumeControl volume={musicVolume} onChange={setMusicVolume} />
      </header>

      {isDamageTest && damageTestSummary && (
        <section className="damage-test-hud" aria-label="Desempenho do teste de dano">
          <div className="damage-test-hud-stats">
            <div>
              <span>Dano total</span>
              <strong>{formatDamageTestValue(damageTestSummary.totalDamage)}</strong>
            </div>
            <div>
              <span>Dano médio / rodada</span>
              <strong>{damageTestSummary.averageDamage === null
                ? "—"
                : formatDamageTestValue(damageTestSummary.averageDamage)}</strong>
            </div>
            <div>
              <span>{battle.phase === "ended" ? "Rodadas concluídas" : "Rodada atual"}</span>
              <strong>{String(battle.phase === "ended"
                ? damageTestSummary.completedRounds.length
                : battle.round).padStart(2, "0")}</strong>
            </div>
          </div>
          {battle.phase !== "ended" && (
            <p className="damage-test-provisional">
              Dano provisório da rodada {String(battle.round).padStart(2, "0")}:
              <strong>{formatDamageTestValue(damageTestSummary.currentRoundDamage)}</strong>
            </p>
          )}
          <div className="damage-test-hud-history">
            <h2>Dano por rodada</h2>
            <DamageTestRoundHistory rounds={damageTestSummary.completedRounds} />
          </div>
        </section>
      )}

      <section className="turn-forecast-section" aria-label="Previsão da ordem dos turnos">
        <div
          className={`battle-history-hover${historyOpen ? " is-open" : ""}`}
          onMouseLeave={() => setHistoryOpen(false)}
        >
          <button
            type="button"
            aria-label="Mostrar histórico de eventos"
            aria-expanded={historyOpen}
            onMouseEnter={() => setHistoryOpen(true)}
            onFocus={() => setHistoryOpen(true)}
            onBlur={() => setHistoryOpen(false)}
          >
            ⌄⌄
          </button>
          <div className="battle-history-popover">
            <strong>Histórico ({eventLog.length})</strong>
            {eventLog.length > 0
              ? (
                <ol ref={battleHistoryRef}>
                  {eventLog.map((entry) => (
                    <li key={entry.index}>
                      {entry.combatants.length > 0 && (
                        <span className="battle-history-participants">
                          {entry.combatants.map((combatant, index) => (
                            <span
                              className={`battle-history-avatar ${combatant.side === playerSide ? "ally" : "enemy"}`}
                              key={`${combatant.id}-${index}`}
                              title={combatant.name}
                            >
                              <Sprite
                                id={combatantSpriteId(combatant)}
                                name={combatant.name}
                                folder={combatant.spriteFolder ?? (combatant.side === "b" ? "enemies" : "characters")}
                              />
                            </span>
                          ))}
                        </span>
                      )}
                      <span>{entry.description}</span>
                    </li>
                  ))}
                </ol>
              )
              : <p>A batalha ainda não gerou eventos.</p>}
          </div>
        </div>
        {battle.phase !== "ended" && (
          <div className="turn-forecast" role="list">
            {turnForecast.map((entry, index) => {
              const combatant = combatantsOnField.find((candidate) => candidate.id === entry.combatantId);
              if (!combatant) return null;
              const boundaryLabel = entry.roundBoundaryBefore ? " · início da próxima rodada" : "";
              const priorActions = forecastActionsByCombatant.get(combatant.id) ?? 0;
              forecastActionsByCombatant.set(combatant.id, priorActions + 1);
              const futurePa = Math.max(0, combatant.pa
                + Math.max(0, entry.round - battle.round) * (
                  paGain(stat(combatant, "speed"))
                  + (combatant.passives.includes("corvus-automatic-summon") ? 1 : 0)
                )
                - priorActions * 10);
              return (
                <div
                  className={`turn-forecast-card${index === 0 ? " next-action" : ""}${entry.roundBoundaryBefore ? " round-boundary" : ""}${combatant.side === playerSide ? " ally" : " enemy"}${!combatant.alive ? " defeated" : ""}`}
                  key={`${entry.round}-${index}-${entry.combatantId}`}
                  role="listitem"
                  aria-current={combatant.id === battle.activeId ? "step" : undefined}
                  aria-label={`${index + 1}: ${combatant.name}, rodada ${entry.round}${boundaryLabel}`}
                  title={`${combatant.name} · Rodada ${entry.round}${boundaryLabel}`}
                >
                  <Sprite
                    id={combatantSpriteId(combatant)}
                    name={combatant.name}
                    folder={combatant.spriteFolder ?? (combatant.side === "b" ? "enemies" : "characters")}
                  />
                  <span className="turn-forecast-pa">{futurePa} PA</span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <div className={`battlefield${loveProof ? " has-love-proof" : ""}${showCombatHighlights ? " is-showing-highlights" : ""}`}>
        {showCombatHighlights && (
          <section className="combat-highlights" aria-label="Destaques do combate">
            <h2>Destaques do combate</h2>
            <div className="combat-highlights-grid" role="list">
              {combatHighlights.map((highlight) => {
                const performer = highlight.performer
                  ? battle.combatants.find((combatant) => combatant.id === highlight.performer?.id)
                  : undefined;
                return (
                  <article
                    className={`combat-highlight-card${performer ? "" : " no-performer"}`}
                    key={highlight.id}
                    role="listitem"
                    aria-label={`${highlight.title}: ${performer?.name ?? "sem destaque"}, ${highlight.value}`}
                  >
                    {performer ? (
                      <Sprite
                        id={combatantSpriteId(performer)}
                        name={performer.name}
                        folder={performer.spriteFolder ?? (performer.side === "b" ? "enemies" : "characters")}
                      />
                    ) : (
                      <span className="combat-highlight-empty-sprite" aria-hidden="true">—</span>
                    )}
                    <span className="combat-highlight-copy">
                      <strong>{highlight.title}</strong>
                      <span className="combat-highlight-name">{performer?.name ?? "Sem destaque"}</span>
                      <span className="combat-highlight-value">{highlight.value}</span>
                    </span>
                  </article>
                );
              })}
            </div>
          </section>
        )}
        {loveProof && (
          <div
            className="love-proof-indicator allied"
            role="status"
            aria-live="polite"
            aria-label={`Provas de Amor Aliadas: ${loveProof[playerSide]} de 50`}
          >
            <span>Provas de Amor Aliadas</span>
            <strong>{loveProof[playerSide]}/50</strong>
          </div>
        )}
        {loveProof && (
          <div
            className="love-proof-indicator enemy"
            role="status"
            aria-live="polite"
            aria-label={`Provas de Amor Inimigas: ${loveProof[enemySide]} de 50`}
          >
            <span>Provas de Amor Inimigas</span>
            <strong>{loveProof[enemySide]}/50</strong>
          </div>
        )}
        {proofVisible && (
          <div
            className="proof-counter"
            aria-live="polite"
            aria-label={`Contagem global de Prova: ${battle.proof}`}
            title={proofDetails}
          >
            <strong key={battle.proof}>{battle.proof}</strong>
          </div>
        )}
        {battle.fieldEffects.map((effect) => (
          <div
            className="battle-field-effects"
            key={effect.kind}
            title={[effect.description, proofVisible ? proofDetails : ""].filter(Boolean).join("\n\n")}
          >
            <strong>Sala da brincadeira</strong>
            <span>{effect.roundsLeft} turnos restantes</span>
          </div>
        ))}
        <div className="combat-side enemies">
          {enemiesInBattle.map((enemy) => (
            <div
              className={`fighter-anchor${floatingNumbers.some((number) => number.targetId === enemy.id) ? " has-floating-numbers" : ""}`}
              key={enemy.id}
            >
              {renderFloatingNumbers(enemy.id)}
              <div
                className={`fighter enemy-fighter${isBossEnemy(enemy) ? " boss-fighter" : ""}${battle.activeId === enemy.id ? " active" : ""}${enemy.effects.some((effect) => effect.kind === "hidden") ? " hidden" : ""}${inspectedCombatant?.id === enemy.id ? " inspected" : ""}${pendingTargets.some((target) => target.id === enemy.id) ? ` target-valid ${enemy.side === active?.side ? "target-ally" : "target-enemy"}` : ""}${!enemy.alive ? " defeated" : ""}`}
                role="button"
                tabIndex={0}
                aria-pressed={inspectedCombatant?.id === enemy.id}
                aria-label={pendingTargets.some((target) => target.id === enemy.id)
                  ? `Selecionar ${enemy.name} como alvo`
                  : `Inspecionar ${enemy.name}`}
                onClick={() => selectTarget(enemy)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    selectTarget(enemy);
                  }
                }}
              >
                <Sprite
                  id={combatantSpriteId(enemy)}
                  name={enemy.name}
                  folder={enemy.spriteFolder ?? (enemy.side === "b" ? "enemies" : "characters")}
                />
                <strong>{enemy.name}</strong>
                <div className="hp-bar"><span style={{ width: `${Math.max(0, enemy.hp / enemy.maxHp * 100)}%` }} /></div>
                <small>{displayHp(enemy.hp)}/{displayHp(enemy.maxHp)} HP</small>
                {tacticalAnalysisAvailable && (
                  <small className="enemy-analysis" aria-label={`${enemy.hp}/${enemy.maxHp} HP, ${enemy.pa} PA, ${stat(enemy, "attack")} Ataque, ${stat(enemy, "defense")} Defesa`}>
                    {enemy.hp}/{enemy.maxHp} HP · {enemy.pa} PA · {stat(enemy, "attack")} Atk · {stat(enemy, "defense")} Defesa
                  </small>
                )}
                {renderStatuses(enemy, {
                  compact: true,
                  includeStatChanges: tacticalAnalysisAvailable && showLiveStatusChanges,
                })}
              </div>
            </div>
          ))}
        </div>

        <div className={`combat-side allies${allies.length > 6 ? " very-crowded" : allies.length > 4 ? " crowded" : ""}`}>
          {allies.map((ally) => (
            <div
              className={`fighter-anchor${floatingNumbers.some((number) => number.targetId === ally.id) ? " has-floating-numbers" : ""}`}
              key={ally.id}
            >
              {renderFloatingNumbers(ally.id)}
              <div
                className={`fighter${battle.activeId === ally.id ? " active" : ""}${inspectedCombatant?.id === ally.id ? " inspected" : ""}${ally.effects.some((effect) => effect.kind === "hidden") ? " hidden" : ""}${pendingTargets.some((target) => target.id === ally.id) ? ` target-valid ${ally.side === active?.side ? "target-ally" : "target-enemy"}` : ""}${!ally.alive ? " defeated" : ""}`}
                role="button"
                tabIndex={0}
                aria-pressed={inspectedCombatant?.id === ally.id}
                aria-label={pendingTargets.some((target) => target.id === ally.id)
                  ? `Selecionar ${ally.name} como alvo`
                  : `Inspecionar ${ally.name}`}
                onClick={() => selectTarget(ally)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    selectTarget(ally);
                  }
                }}
              >
                <Sprite
                  id={combatantSpriteId(ally)}
                  name={ally.name}
                  folder={ally.spriteFolder ?? (ally.side === "b" ? "enemies" : "characters")}
                />
                <strong>{ally.name}</strong>
                <div className="hp-bar ally"><span style={{ width: `${Math.max(0, ally.hp / ally.maxHp * 100)}%` }} /></div>
                <small>{displayHp(ally.hp)}/{displayHp(ally.maxHp)} HP</small>
                {renderStatuses(ally, {
                  compact: true,
                  includeStatChanges: showLiveStatusChanges,
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
      <footer className={`action-bar${battle.phase === "ended" ? " is-result" : " is-command-deck"}${isDamageTest && battle.phase === "ended" ? " is-damage-test-result" : ""}${siegeRun && siegeProgressCollapsed ? " is-siege-result-collapsed" : ""}`}>
        {battle.phase === "ended" ? (
          <div className={`result${siegeRun ? " siege-result" : ""}${isDamageTest ? " damage-test-result" : ""}`}>
            {isDamageTest && damageTestSummary ? (
              <section className="damage-test-result-panel" aria-label="Resultado do teste de dano">
                <header>
                  <p className="eyebrow">Estação de Testes</p>
                  <strong>TESTE CONCLUÍDO</strong>
                  <span>{battle.winner === "a"
                    ? "Boneco de Treinamento derrotado"
                    : battle.winner === "b"
                      ? "Teste interrompido: equipe derrotada"
                      : "Teste encerrado sem vencedor"}</span>
                </header>
                <div className="damage-test-result-stats">
                  <div>
                    <span>Dano total</span>
                    <strong>{formatDamageTestValue(damageTestSummary.totalDamage)}</strong>
                  </div>
                  <div>
                    <span>Dano médio / rodada</span>
                    <strong>{damageTestSummary.averageDamage === null
                      ? "—"
                      : formatDamageTestValue(damageTestSummary.averageDamage)}</strong>
                  </div>
                  <div>
                    <span>Rodadas</span>
                    <strong>{damageTestSummary.completedRounds.length}</strong>
                  </div>
                </div>
                <section className="damage-test-result-history">
                  <h2>Dano por rodada</h2>
                  <DamageTestRoundHistory rounds={damageTestSummary.completedRounds} />
                </section>
                <div className="damage-test-result-actions">
                  <button className="primary" type="button" onClick={onRepeatDamageTest}>Repetir teste</button>
                  <button type="button" onClick={onExit}>Voltar à estação</button>
                </div>
              </section>
            ) : siegeRun ? (
              <>
                <button
                  className="siege-result-toggle"
                  type="button"
                  aria-expanded={!siegeProgressCollapsed}
                  aria-label={siegeProgressCollapsed
                    ? "Expandir painel de progresso do Cerco"
                    : "Recolher painel de progresso do Cerco"}
                  onClick={() => setSiegeProgressCollapsed((collapsed) => !collapsed)}
                >
                  {siegeProgressCollapsed ? `Ver Ascensão ${siegeRun.ascension}` : "Recolher progresso"}
                </button>
                {!siegeProgressCollapsed && (
                  <div className="siege-result-expanded-content">
                    <strong>
                      {battle.winner === "a"
                        ? siegeRun.ascension === 13 ? "Cerco concluído · Vitória!" : `Ascensão ${siegeRun.ascension} superada`
                        : `Sequência encerrada na Ascensão ${siegeRun.ascension}`}
                    </strong>
                    <span>{siegeRun.bossName}</span>
                    {battle.winner === "a" && (
                      <div className="siege-result-details">
                        <section aria-label="Recompensas adquiridas">
                          <h2>Recompensas adquiridas</h2>
                          <ul>
                            {siegeRun.nextAscension
                              ? <li>Ascensão {siegeRun.nextAscension} desbloqueada.</li>
                              : <li>Todas as ascensões deste Cerco foram concluídas.</li>}
                            {siegeRun.reward ? (
                              <li className="siege-result-reward">
                                <Sprite
                                  id={siegeRun.reward.id}
                                  name={siegeRun.reward.name}
                                  folder={siegeRun.reward.kind === "character"
                                    ? "characters"
                                    : siegeRun.reward.kind === "hat" ? "hats" : "weapons"}
                                />
                                <span>
                                  {siegeRun.reward.kind === "character" ? "Personagem desbloqueado"
                                    : siegeRun.reward.kind === "hat" ? "Chapéu desbloqueado"
                                      : "Arma desbloqueada"}: {siegeRun.reward.name}
                                </span>
                              </li>
                            ) : (
                              <li>Nenhum personagem ou equipamento especial nesta ascensão.</li>
                            )}
                          </ul>
                        </section>
                        <section aria-label="Modificador adicionado na próxima Ascensão">
                          {siegeRun.nextAscension ? (
                            <ol>
                              {siegeRun.nextAscensionModifiers.map((modifier) => (
                                <li key={modifier.level}>
                                  <span>Ascensão {modifier.level}</span>
                                  <p>{modifier.description}</p>
                                </li>
                              ))}
                            </ol>
                          ) : (
                            <p>Não há outra Ascensão para este chefe.</p>
                          )}
                        </section>
                      </div>
                    )}
                    {onContinueSiege && battle.winner === "a" ? (
                      <button className="primary" type="button" onClick={onContinueSiege}>
                        Avançar para Ascensão {siegeRun.ascension + 1}
                      </button>
                    ) : (
                      <button className="primary" type="button" onClick={onExit}>
                        {battle.winner === "a" ? "Voltar ao Cerco" : "Escolher outra Ascensão"}
                      </button>
                    )}
                  </div>
                )}
              </>
            ) : (
              <>
                <strong>
                  {battle.winner === "draw" ? "Empate"
                    : isSpectator
                      ? battle.winner === "a" ? "Vitória do Jogador 1"
                        : battle.winner === "b" ? "Vitória do Jogador 2" : "Combate encerrado"
                      : battle.winner === playerSide ? "Vitória"
                        : battle.endReason === "forfeit" ? "Vitória por desistência" : "Derrota"}
                </strong>
                {isPvp && isPvpHost ? (
                  <button className="primary" type="button" onClick={onPvpRematch}>
                    Preparar revanche
                  </button>
                ) : (
                  <button className="primary" type="button" onClick={onExit}>
                    {isPvp ? "Voltar à sala" : "Voltar"}
                  </button>
                )}
              </>
            )}
          </div>
        ) : (
          <>
            {inspectedCombatant && (
              <aside
                className={`active-character-panel${inspectedCombatant.id === active?.id ? " is-active" : ""}`}
                aria-label={`Painel tático de ${inspectedCombatant.name}`}
              >
                <div className="character-panel-identity">
                  <Sprite
                    id={combatantSpriteId(inspectedCombatant)}
                    name={inspectedCombatant.name}
                    folder={inspectedCombatant.spriteFolder
                      ?? (inspectedCombatant.side === "b" ? "enemies" : "characters")}
                  />
                  <div>
                    {inspectedCombatant.id !== active?.id && (
                      <span className="character-panel-kicker">INSPECIONANDO</span>
                    )}
                    <h2>{inspectedCombatant.name}</h2>
                    <p>{inspectedCombatant.combatClass ?? "Combatente"}</p>
                  </div>
                  {(inspectedCombatant.side === playerSide || tacticalAnalysisAvailable) && (
                    <label
                      className="status-change-toggle"
                      aria-label="Exibir alterações de status nos cartões durante o combate"
                      title="Exibir bônus e reduções nos cartões durante o combate"
                    >
                      <span>
                        <strong>Alterações de status</strong>
                        <small>Exibir bônus e reduções durante o combate</small>
                      </span>
                      <input
                        type="checkbox"
                        checked={showLiveStatusChanges}
                        onChange={(event) => setShowLiveStatusChanges(event.target.checked)}
                      />
                      <span className="status-change-toggle-track" aria-hidden="true" />
                    </label>
                  )}
                </div>
                <div className="character-panel-vitals">
                  <div className="character-panel-health">
                    <div className="character-panel-value">
                      <span>VIDA</span>
                      <strong>{displayHp(inspectedCombatant.hp)} / {displayHp(inspectedCombatant.maxHp)}</strong>
                    </div>
                    <div className="character-panel-health-track">
                      <span
                        className={inspectedCombatant.side === playerSide ? "ally" : "enemy"}
                        style={{
                          width: `${Math.max(0, inspectedCombatant.hp / inspectedCombatant.maxHp * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                  <div className="character-panel-pa">
                    <span>PA</span>
                    <strong>{inspectedCombatant.pa}</strong>
                  </div>
                </div>
                <div className="character-panel-resources">
                  {renderCorvusResources(inspectedCombatant)}
                  {renderMeloraResources(inspectedCombatant)}
                  {inspectedCombatant.passives.includes("caca-ao-tesouro") && (
                    <span>⛏ Profundidade {inspectedCombatant.charleyDepth ?? 0}/3</span>
                  )}
                  {inspectedCombatant.passives.includes("setup-laboratorio") && (
                    <span>🧪 Frascos Extras {inspectedCombatant.extraFlasks}/3</span>
                  )}
                  {!inspectedCombatant.alive && <span className="defeated-label">Fora de combate</span>}
                </div>
                <div className="character-panel-stats" aria-label={`Atributos de ${inspectedCombatant.name}`}>
                  {combatStats.map(({ key, label, percent }) => {
                    const base = key === "speed"
                      ? Math.floor(inspectedCombatant.base[key])
                      : inspectedCombatant.base[key];
                    const fieldBonus = key === "imagination"
                      && battle.fieldEffects.some((effect) => effect.kind === "sala-brincadeira")
                      ? 10
                      : 0;
                    const hasLakeWeapon = inspectedCombatant.passives.includes("equipment-tridente-mare-lago")
                      || inspectedCombatant.borrowedPassives.includes("equipment-tridente-mare-lago");
                    const lakeWeaponCritBonus = key === "critRate" && hasLakeWeapon
                      ? Math.min(40, Math.max(0, battle.proof) * 3)
                      : 0;
                    const modifier = stat(inspectedCombatant, key) + fieldBonus + lakeWeaponCritBonus - base;
                    return (
                      <span key={key} title={label}>
                        <small>{label}</small>
                        <b>{displayCombatStat(base, modifier, percent, key === "speed")}</b>
                      </span>
                    );
                  })}
                </div>
                {renderStatuses(inspectedCombatant)}
                {(inspectedPassives.length > 0
                  || inspectedCopiedPassives.length > 0
                  || inspectedEquipmentPassives.length > 0) && (
                    <div className="active-passives" aria-label={`Passivas de ${inspectedCombatant.name}`}>
                      <strong>Passivas</strong>
                      <ul>
                        {inspectedEquipmentPassives.map((equipment) => (
                          <li key={equipment.id} title={equipment.passiveOrActive}>
                            <b>{equipment.mundaneName}</b>
                          </li>
                        ))}
                        {inspectedPassives.map((passive) => (
                          <li key={passive.id} title={passive.description}>
                            <b>{passive.name}</b>
                          </li>
                        ))}
                        {inspectedCopiedPassives.map((passive) => (
                          <li key={`copied-${passive!.id}`} title={passive!.description}>
                            <b>Copiada — {passive!.name}</b>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
              </aside>
            )}
            <div className="combat-command-controls">
              <div className="combat-command-heading">
                <div>
                  <span>PAINEL DE COMANDO</span>
                  <strong>{active ? `Ações de ${active.name}` : "Ações de combate"}</strong>
                </div>
                {active && <span className="command-pa">{active.pa} PA disponíveis</span>}
              </div>
              {isPvp && pvpError && <p className="pvp-error" role="alert">{pvpError}</p>}
              {isPvp && !canAct && active && (
                <p className="pvp-turn-wait" aria-live="polite">
                  {isSpectator ? `Assistindo à ação de ${active.name}…` : `Aguardando a ação de ${active.name}…`}
                </p>
              )}
              {(!isPvp || canAct)
                && active?.side === playerSide
                && !automaticSummon
                && !active.passives.includes("sono-eterno")
                && !active.passives.includes("sono-eterno-chefe") ? (
                <>
                  {pendingAttack ? (
                    pendingAttackTarget?.alive
                      && !pendingAttackTarget.effects.some((effect) => effect.kind === "hidden") ? (
                      <button
                        className="prepared-attack-button"
                        type="button"
                        onClick={() => applyAction(pendingAttack.abilityId, pendingAttack.targetId)}
                      >
                        Atacar {pendingAttackTarget.name} (ataque preparado)
                      </button>
                    ) : (
                      <>
                        <span>O alvo do ataque preparado não pode mais ser atingido.</span>
                        <button className="target-cancel-button" type="button" onClick={() => applyAction(null)}>
                          Cancelar ataque preparado
                        </button>
                      </>
                    )
                  ) : !pendingTargetAbility && active.abilities.map((ability) => {
                    const belowHealthThreshold = ability.useBelowHealthFraction === undefined
                      || active.hp / active.maxHp < ability.useBelowHealthFraction;
                    const cooldownUntil = active.abilityReadyRounds[ability.id] ?? 0;
                    const onCooldown = cooldownUntil > battle.round;
                    const cost = ability.cost ?? 10;
                    const lowPa = active.pa < cost;
                    const flaskCanCoverCost = active.passives.includes("setup-laboratorio") && active.extraFlasks > 0;
                    const fury = active.effects.find((effect) => effect.kind === "fury")?.amount ?? 0;
                    const pipTournamentAbility = active.spriteId.startsWith("pip-")
                      && active.passives.includes("equipment-trofeu-torneio")
                      && (ability.id === "sequencia-golpes" || ability.id === "alta-protecao");
                    const requiredFury = ability.id === "golpe-furia"
                      ? 2
                      : ability.id === "arte-guerra" ? 1 : pipTournamentAbility ? 5 : 0;
                    const lowFury = fury < requiredFury;
                    const transferNeedsDebuff = ability.transferDebuff
                      && !active.effects.some(isNegativeEffect);
                    const abilitySealed = !active.pendingAttack && active.effects.some((effect) =>
                      effect.kind === "ability-seal" && effect.abilityId === ability.id,
                    );
                    const charleyNeedsDepth = ability.id === "emergir"
                      && active.passives.includes("caca-ao-tesouro")
                      && (active.charleyDepth ?? 0) <= 0;
                    const meloraSummonsFull = ability.id === "conjurar-colmeia"
                      && active.passives.includes("estoque-real")
                      && !canConjureMelora(battle, active);
                    const summonLimitReached = ability.summon !== undefined
                      && availableSummonSlots(battle, active, ability) === 0;
                    const unavailable = !belowHealthThreshold
                      || lowFury
                      || transferNeedsDebuff
                      || abilitySealed
                      || charleyNeedsDepth
                      || meloraSummonsFull
                      || summonLimitReached;
                    const charleyTunnelSelfTarget = ability.id === "cavar-tunel"
                      && active.passives.includes("caca-ao-tesouro")
                      && active.effects.some((effect) => effect.kind === "hidden");
                    const hasTarget = (ability.target === "enemy" || ability.target === "ally" || ability.target === "any")
                      && !charleyTunnelSelfTarget;
                    const source = activeCharacter?.abilities.find((entry) => entry.id === ability.id);
                    const targetLabels = {
                      enemy: "um inimigo",
                      ally: "um aliado",
                      any: "qualquer combatente",
                      self: "si mesmo",
                      enemies: "todos os inimigos",
                      allies: "todos os aliados",
                      none: "sem alvo",
                    };
                    const targetLabel = charleyTunnelSelfTarget
                      ? "si mesmo"
                      : targetLabels[ability.target];
                    const effectLabels: Record<string, string> = {
                      bleed: "Sangramento",
                      stun: "Atordoamento",
                      hidden: "Escondido",
                      guard: "Proteção",
                      "damage-immunity": "Imunidade a dano",
                      corrosion: "Corrosão",
                      instability: "Instabilidade",
                      "serpent-mark": "Marca da Serpente",
                      "ferron-mark": "Marca do Ferrão",
                      cooperation: "Cooperação",
                      "grand-band": "Uma banda grandiosa",
                      "rules-of-pip": "Regras de Pip",
                      camouflage: "Camuflagem",
                      "imagination-defense": "Defesa combinada",
                      "imaginary-barrier": "Barreira Imaginária",
                      "next-damage-reduction": "Redução de dano",
                      "stun-immunity": "Imunidade a Atordoamento",
                      "critical-immunity": "Imunidade a críticos",
                      "guardian-counter": "Contra-ataque do Guardião",
                      "egg-strategy": "Estratégia de Chocar",
                      "ability-seal": "Bloqueio de habilidade",
                      malediction: "Maldição",
                      "healing-reduction": "Redução de cura",
                      "hidden-immunity": "Imunidade a Escondido",
                      evasion: "Evasão",
                      "physical-reflection": "Reflexão física",
                      witness: "Testemunha",
                      "scene-swap-tragedy": "Troca de Cena: Tragédia",
                      "scene-swap-comedy": "Troca de Cena: Comédia",
                      "death-omen": "Presságio",
                      plague: "Praga",
                      fury: "Fúria",
                      heat: "Calor",
                      rhythm: "Ritmo",
                      stat: "Alteração de atributo",
                    };
                    const effectDescriptions = [...(ability.effects ?? []), ...(ability.selfEffects ?? [])]
                      .map((effect) => {
                        const effectName = effectLabels[effect.kind] ?? effect.kind;
                        const amount = effect.amount === undefined
                          ? ""
                          : ` ${effect.amount}${effect.percentage ? "%" : ""}`;
                        const statName = effect.stat ? ` ${effect.stat}` : "";
                        const duration = effect.turns !== undefined
                          ? ` · ${effect.turns} turno(s)`
                          : effect.rounds !== undefined ? ` · ${effect.rounds} rodada(s)` : "";
                        return `${effectName}${statName}${amount}${duration}`;
                      });
                    const additionalEffects = [
                      ability.heal
                        ? `Cura${ability.heal.flat === undefined ? "" : ` ${ability.heal.flat}`}${ability.heal.stat
                          ? ` + ${ability.heal.multiplier ?? 1}× ${ability.heal.stat}`
                          : ""}`
                        : "",
                      ability.healFractionOfMaxHp === undefined
                        ? ""
                        : `Cura ${Math.round(ability.healFractionOfMaxHp * 100)}% da Vida máxima`,
                      ability.gainPA ? `Ganha ${ability.gainPA} PA` : "",
                      ability.paDrain ? `Remove ${ability.paDrain} PA do alvo` : "",
                      ability.selfDamageFraction
                        ? `Causa ${Math.round(ability.selfDamageFraction * 100)}% da própria Vida em dano`
                        : "",
                      ability.summon
                        ? `Invoca ${ability.summon.count ?? ability.summon.templates.length} combatente(s)`
                        : "",
                      ability.prepareNextAttackArea ? "Prepara o próximo ataque em área" : "",
                    ].filter(Boolean);
                    const tooltip = [
                      ability.name,
                      source?.description ?? ability.description,
                      `Custo: ${cost} PA`,
                      `Alvo: ${targetLabel}`,
                      effectDescriptions.length + additionalEffects.length > 0
                        ? `Efeitos: ${[...effectDescriptions, ...additionalEffects].join("; ")}`
                        : "",
                      ability.cooldownRounds
                        ? `Recarga após uso: ${ability.cooldownRounds} rodada(s)`
                        : "",
                      ability.useBelowHealthFraction !== undefined
                        ? `Condição: Vida abaixo de ${Math.round(ability.useBelowHealthFraction * 100)}%`
                        : "",
                      ability.targetMustHaveEffect
                        ? `Alvo precisa ter: ${effectLabels[ability.targetMustHaveEffect] ?? ability.targetMustHaveEffect}`
                        : "",
                      ability.targetMustHaveClass ? `Alvo da classe: ${ability.targetMustHaveClass}` : "",
                      ability.targetSpeedGreaterThanActor ? "Alvo precisa ser mais rápido que o usuário" : "",
                      ability.ignoreThreat ? "Ignora o efeito de Ameaça ao escolher alvos" : "",
                      ability.canTargetHidden ? "Pode atingir personagens Escondidos" : "",
                      onCooldown ? `Indisponível: recarga de ${cooldownUntil - battle.round} rodada(s)` : "",
                      !belowHealthThreshold
                        ? `Indisponível: requer Vida abaixo de ${Math.round((ability.useBelowHealthFraction ?? 0) * 100)}%`
                        : "",
                      lowPa
                        ? flaskCanCoverCost
                          ? `PA insuficiente; pode consumir 1 frasco extra (${active.extraFlasks} disponível(is))`
                          : `PA insuficiente: ${active.pa}/${cost}`
                        : "",
                      lowFury
                        ? `Fúria insuficiente: ${fury}/${requiredFury}`
                        : "",
                      transferNeedsDebuff ? "Indisponível: requer um efeito negativo para transferir." : "",
                      abilitySealed ? "Indisponível: habilidade bloqueada neste turno." : "",
                      charleyNeedsDepth ? "Indisponível: precisa de Profundidade maior que 0." : "",
                      meloraSummonsFull ? "Indisponível: já existe uma Colmeia Real em campo." : "",
                      summonLimitReached ? "Indisponível: limite de invocações atingido." : "",
                    ].filter(Boolean).join("\n");
                    return (
                      <button
                        className={`skill-button${onCooldown ? " on-cooldown" : ""}${unavailable ? " unavailable" : ""}${lowPa ? " low-pa" : ""}`}
                        key={ability.id}
                        type="button"
                        disabled={unavailable || onCooldown}
                        title={tooltip}
                        onClick={() => {
                          if (hasTarget) setPendingTargetAbilityId(ability.id);
                          else applyAction(
                            ability.id,
                            ability.target === "self" || charleyTunnelSelfTarget ? active.id : undefined,
                          );
                        }}
                      >
                        <span className={`skill-icon ${ability.power ?? ability.target}`} aria-hidden="true">
                          {ability.power === "physical"
                            ? "⚔"
                            : ability.power === "imaginary"
                              ? "✦"
                              : ability.heal || ability.target === "ally" || ability.target === "allies"
                                ? "✚"
                                : ability.summon ? "◈" : "◆"}
                        </span>
                        <span className="skill-name">{ability.name}</span>
                        <small className="skill-cost">
                          {onCooldown ? `⌛ ${cooldownUntil - battle.round} rodada(s)` : `${cost} PA`}
                        </small>
                        {lowPa && <small className="skill-pa-shortage">{flaskCanCoverCost ? "Frasco disponível" : "PA insuficiente"}</small>}
                      </button>
                    );
                  })}
                  {pendingTargetAbility && (
                    <div className="target-picker target-selection-only" role="group" aria-label={`Escolha o alvo para ${pendingTargetAbility.name}`}>
                      <strong>Escolha um alvo destacado · {pendingTargetAbility.name}</strong>
                      {pendingTargets.length === 0 && <span>Nenhum alvo válido disponível.</span>}
                      {pendingTargets.length > 0 && (
                        <span className="target-candidates">
                          Alvos válidos: {pendingTargets.map((target) => target.name).join(", ")}
                        </span>
                      )}
                      <button className="target-cancel-button" type="button" onClick={() => setPendingTargetAbilityId(null)}>
                        Cancelar
                      </button>
                    </div>
                  )}
                  {!pendingTargetAbility && (
                    <button className="pass-turn-button" type="button" onClick={() => applyAction(null)}>
                      Passar turno
                    </button>
                  )}
                  {active.passives.includes("setup-laboratorio") && !pendingTargetAbility && (
                    <p className="flask-guidance" aria-live="polite">
                      Frascos extras: {active.extraFlasks}. Se a PA não cobrir o custo, uma ação gasta 1 frasco; passar preserva os frascos.
                    </p>
                  )}
                  {pendingAbilities.length > 0 && !pendingTargetAbility && (
                    <p className="pending-abilities">
                      Habilidades ainda sem regra de combate: {pendingAbilities.map((ability) => ability.name).join(", ")}.
                    </p>
                  )}
                </>
              ) : null}
              {(!isPvp || canAct) && active?.side === playerSide && automaticSummon && (
                <p className="pending-abilities" aria-live="polite">
                  {active.name} realizará sua ação automaticamente.
                </p>
              )}
            </div>
          </>
        )}
      </footer>
    </section>
  );
}

export default App;
