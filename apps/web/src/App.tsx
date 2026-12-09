import { useEffect, useMemo, useRef, useState } from "react";
import {
  applyAction,
  buildPlayerCombatant,
  chooseEnemyAction,
  corvusHiringSummon,
  createBattle,
  getProofSources,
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
  pipVariations,
  siegeBosses,
  weapons,
  type BattleEncounter,
  type CharacterRecord,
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
  createSessionToken,
  createPrivatePvpRoom,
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

type Screen = "menu" | "pvp" | "team" | "encounters" | "siege" | "guide" | "combat";
type GuideSection = "fundamentos" | "efeitos" | "personagens" | "inimigos" | "equipamentos";
type PvpEntryRequest =
  | { kind: "create" }
  | { kind: "join"; code: string };
type PvpMenuView = "menu" | "join";

type SpriteFolder = "characters" | "enemies" | "hats" | "items" | "weapons";

type FloatingNumber = {
  id: string;
  text: string;
  kind: "physical" | "imaginary" | "heal" | "miss" | "pass";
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

function displayHp(value: number): number {
  return Math.ceil(value);
}

function displayCombatStat(base: number, modifier: number, percent = false): string {
  const format = (value: number) => String(Math.round(value));
  const roundedModifier = Math.round(modifier);
  const adjustment = roundedModifier === 0 ? "" : `${roundedModifier > 0 ? "+" : ""}${format(modifier)}`;
  return `${format(base)}${adjustment}${percent ? "%" : ""}`;
}

function combatantSpriteId(combatant: CombatantState): string {
  return combatant.spriteId === "corvus" && combatant.marketCrown
    ? "corvus-coroa"
    : combatant.spriteId;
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

function equipmentStatsLabel(equipment: (typeof weapons)[number]): string {
  const labels: Record<string, string> = {
    hp: "Vida",
    attack: "Ataque",
    imagination: "Imaginação",
    defense: "Defesa",
    speed: "Velocidade",
  };
  const stats = Object.entries(equipment.stats)
    .filter((entry): entry is [string, number] => typeof entry[1] === "number" && entry[1] !== 0)
    .map(([key, value]) => `${value > 0 ? "+" : ""}${value} ${labels[key] ?? key}`);
  return stats.length > 0 ? stats.join(" · ") : "Nenhum bônus de atributo";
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
    instability: "Instabilidade",
    corrosion: "Corrosão",
    camouflage: "Camuflagem",
    "imaginary-barrier": "Barreira Imaginária",
    "next-damage-reduction": "Redução do Próximo Dano",
    "imagination-defense": "Defesa usa Imaginação",
    "ability-seal": "Habilidade bloqueada",
    witness: "Testemunha",
    stat: "alteração de atributo",
    "sala-brincadeira": "Sala da brincadeira",
    "scene-swap-tragedy": "Troca de Cena: Tragédia",
    "scene-swap-comedy": "Troca de Cena: Comédia",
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
    case "healed":
      return entry(`curou o alvo em ${Math.round(Number(event.amount ?? 0))} PV${event.critical ? " (crítico)" : ""}.`, event.healerId, event.targetId);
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
    case "attack-missed":
      return entry(`errou ${abilityName(event.abilityId)} contra o alvo.`, event.attackerId, event.targetId);
    case "turn-passed":
      return entry("passou o turno.", event.combatantId);
    case "turn-stunned":
      return entry("perdeu o turno por Atordoamento.", event.combatantId);
    case "combatant-summoned":
      return entry(`invocou ${String(event.name ?? "um aliado")}.`, event.combatantId);
    default:
      return null;
  }
}


const spriteExtensions = ["png", "webp", "jpg", "jpeg", "svg"];

function spriteSources(id: string, folder: SpriteFolder): string[] {
  const base = import.meta.env.BASE_URL;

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

function buildCombatantSetup(
  character: CharacterRecord,
  side: "a" | "b",
  instanceId = character.id,
  enableSummons = true,
): CombatantSetup {
  const abilities = character.abilities.flatMap((source): AbilityDef[] => {
    if (!enableSummons && source.id === "reproducao-acelerada") return [];
    const combatAbility = toCombatAbility(source);
    if (!combatAbility) return [];
    if (enableSummons && source.id === "contratacao") {
      combatAbility.summon = corvusHiringSummon(side);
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
  return {
    id: instanceId,
    spriteId: character.id,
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
    rigido: passiveIds.includes("rigido"),
    extraFlasks: passiveIds.includes("setup-laboratorio") ? 2 : 0,
  };
}

function encounterOpponents(encounter: BattleEncounter): CharacterRecord[] {
  return encounter.opponentIds.map((id) => {
    const character = findCharacterRecord(id);
    if (!character) throw new Error(`Encounter "${encounter.id}" references unknown combatant "${id}".`);
    return character;
  });
}

function buildEncounterCombatants(encounter: BattleEncounter, alliedCharacterIds: Set<string>): CombatantSetup[] {
  const occurrences = new Map<string, number>();
  return encounterOpponents(encounter).map((character) => {
    const occurrence = (occurrences.get(character.id) ?? 0) + 1;
    occurrences.set(character.id, occurrence);
    const instanceId = alliedCharacterIds.has(character.id)
      ? (occurrence === 1 ? `${character.id}-enemy` : `${character.id}-enemy-${occurrence}`)
      : (occurrence === 1 ? character.id : `${character.id}-${occurrence}`);
    return buildCombatantSetup(character, "b", instanceId);
  });
}

function buildSiegeCombatants(boss: SiegeBoss, ascension: number, alliedCharacterIds: Set<string>): CombatantSetup[] {
  const opponentIds = [...boss.opponentIds];
  if (boss.id === "castor-patriarca-siege" && ascension >= 1) {
    for (let index = 0; index < 4; index += 1) {
      opponentIds.push(Math.random() < 0.5 ? "castor-serrador" : "castor-engenheiro");
    }
  }
  if (boss.id === "rei-rato-siege" && ascension >= 1) {
    opponentIds.push("rato-guarda-costas", "rato-guarda-costas", "rato-guarda-costas");
  }
  if (boss.id === "serpente-siege" && ascension >= 1) opponentIds.push("porco-obeso");
  if (boss.id === "serpente-siege" && ascension >= 5) opponentIds.push("coelho-marcado");
  if (boss.id === "serpente-siege" && ascension >= 7) opponentIds.push("cao-marcado");
  if (boss.id === "serpente-siege" && ascension >= 9) opponentIds.push("cao-marcado");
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
    return buildCombatantSetup(character, "b", `${id}-siege-${occurrence}`);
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
    if (has(3)) bossPassives.push("siege-beaver-barricade-heal");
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
      bossPassives.push("siege-bleed-stun-immunity");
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
      bossPassives.push("siege-bat-hp-500");
      bossCombatant.maxHp += 500;
      bossCombatant.hp = bossCombatant.maxHp;
      for (const ally of allies.filter((combatant) => combatant.spriteId === "morcego-vampiro")) {
        ally.maxHp += 500;
        ally.hp = ally.maxHp;
      }
      alterAbility("ronco-chefe", (ability) => ({
        ...ability,
        effects: [
          ...(ability.effects?.map((effect) => ({ ...effect, amount: -30 })) ?? []),
          { kind: "stat", stat: "imagination", amount: -30, percentage: true, turns: 4 },
        ],
      }));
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
      alterAbility("ronco-chefe", (ability) => ({
        ...ability,
        effects: ability.effects?.map((effect) => ({ ...effect, turns: 2 })),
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
      "siege-beast-roar-cap",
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
    const pig = allies.find((combatant) => spriteId(combatant) === "porco-obeso");
    if (pig && has(1)) {
      pig.maxHp = Math.round(pig.maxHp * 1.5);
      if (has(4)) pig.maxHp *= 2;
      pig.hp = pig.maxHp;
      pig.startingEffects = [
        { kind: "serpent-mark", sourceId: "serpent-siege-start-mark" },
        { kind: "stat", stat: "attack", amount: 20, sourceId: "serpent-siege-start-mark" },
        { kind: "stat", stat: "imagination", amount: 20, sourceId: "serpent-siege-start-mark" },
      ];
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
    if (has(3)) alterAbility("condenacao-chefe", (ability) => ({ ...ability, multiplier: 1 }));
    if (has(10)) alterAbility("beijo-chefe", (ability) => ({ ...ability, multiplier: 3.5 }));
    if (has(11)) {
      for (const ability of bossAbilities) {
        if (ability.power) ability.critDamageBonus = (ability.critDamageBonus ?? 0) + 50;
      }
    }
    if (has(12)) bossPassives.push("siege-serpent-evasion");
    if (has(6) && !has(13)) bossPassives.push("siege-serpent-mark-retention-30");
    if (has(13)) {
      bossPassives.push("siege-serpent-mark-retention");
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
    if (has(2)) alterAbility("barreira-destino-chefe", (ability) => ({
      ...ability,
      selfEffects: ability.selfEffects?.map((effect) => ({ ...effect, amount: 40 })),
    }));
    if (has(3)) alterAbility("sopro-vazio-chefe", (ability) => ({ ...ability, precisionDelta: -30 }));
    if (has(5)) alterAbility("oracao-sombria-chefe", (ability) => ({
      ...ability,
      heal: { stat: "defense", multiplier: 2.5 },
    }));
    if (has(7)) bossPassives.push("siege-stat-reduction-immunity");
    if (has(10)) bossPassives.push("siege-proof-defense");
    if (has(13)) bossPassives.push("siege-proof-reactions");
    if (has(10)) bossCombatant.startingEffects = [
      { kind: "stat", stat: "defense", amount: 10 },
    ];
    if (has(9)) alterAbility("sopro-vazio-chefe", (ability) => ({ ...ability, defenseReduction: 1 }));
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
  onSelect: (patch: Partial<TeamSelection["members"][number]>) => void;
}) {
  const member = team.members[picker.index];
  let character =
    picker.index === 0
      ? pipVariations.find((pip) => pip.id === "pip-adventure")
      : companions.find((companion) => companion.id === member.characterId);
  if (picker.index === 0 && member.hatId) {
    const hat = hats.find((item) => item.id === member.hatId);
    if (hat?.enablesPipVariation) {
      character = pipVariations.find((pip) => pip.id === hat.enablesPipVariation);
    }
  }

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

  const title =
    picker.kind === "character"
      ? "Escolha um companheiro"
      : picker.kind === "weapon"
        ? "Escolha uma arma"
        : picker.index === 0
          ? "Escolha o chapéu e a variação de Pip"
          : "Escolha um chapéu";

  const cards =
    picker.kind === "character"
      ? availableCharacters.map((record) => ({ kind: "character" as const, record }))
      : picker.kind === "weapon"
        ? weapons
          .filter((item) => mode !== "pvp" || !item.bannedFromPvP)
          .filter((item) => !item.restrictions || (character && item.restrictions.includes(character.class)))
          .map((record) => ({ kind: "weapon" as const, record }))
        : hats
          .filter((item) => mode !== "pvp" || !item.bannedFromPvP)
          .map((record) => ({ kind: "hat" as const, record }));
  const initialSelectedId =
    picker.kind === "character" ? member.characterId
      : picker.kind === "weapon" ? member.weaponId
        : member.hatId;
  const [selectedId, setSelectedId] = useState<string>(
    cards.some(({ record }) => record.id === initialSelectedId)
      ? initialSelectedId ?? cards[0]?.record.id ?? ""
      : cards[0]?.record.id ?? "",
  );
  const selectedCard = cards.find(({ record }) => record.id === selectedId) ?? cards[0];
  const selectedCharacter = selectedCard?.kind === "character" ? selectedCard.record : null;
  const selectedEquipment =
    selectedCard?.kind === "weapon" || selectedCard?.kind === "hat" ? selectedCard.record : null;
  const pipVariation =
    picker.index === 0 && selectedEquipment?.kind === "hat"
      ? pipVariations.find((pip) => pip.id === selectedEquipment.enablesPipVariation)
      : undefined;

  return (
    <div className="picker-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="catalog-picker" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(event) => event.stopPropagation()}>
        <header className="picker-header">
          <div>
            <p className="eyebrow">Catálogo estratégico</p>
            <h2>{title}</h2>
          </div>
          <button className="back" type="button" onClick={onClose}>Fechar</button>
        </header>
        {selectedCard && (
          <div className="catalog-browser">
            <div className="catalog-detail">
              {selectedCharacter ? (
                <>
                  <div className="detail-identity">
                    <Sprite id={selectedCharacter.id} name={selectedCharacter.name} />
                    <div>
                      <p className="eyebrow">{selectedCharacter.race}</p>
                      <h3>{selectedCharacter.name}</h3>
                      <strong>{selectedCharacter.class}</strong>
                    </div>
                  </div>
                  <p className="detail-profile">{selectedCharacter.profile}</p>
                  <div className="detail-stats">
                    <span>Vida <b>{selectedCharacter.stats.hp}</b></span>
                    <span>Ataque <b>{selectedCharacter.stats.attack}</b></span>
                    <span>Imaginação <b>{selectedCharacter.stats.imagination}</b></span>
                    <span>Defesa <b>{selectedCharacter.stats.defense}</b></span>
                    <span>Velocidade <b>{selectedCharacter.stats.speed}</b></span>
                    <span>Precisão <b>{selectedCharacter.stats.precision}%</b></span>
                    <span>Crítico <b>{selectedCharacter.stats.critRate}%</b></span>
                  </div>
                  <div className="detail-abilities">
                    {selectedCharacter.abilities.map((ability) => (
                      <section key={ability.id} className={ability.kind}>
                        <header>
                          <h4>{ability.name}</h4>
                          <span>{ability.kind === "passive" ? "Passiva" : ability.paCost ? `${ability.paCost} PA` : "Ativa"}</span>
                        </header>
                        <p>{ability.description}</p>
                      </section>
                    ))}
                  </div>
                  {selectedCharacter.transformation && (
                    <section className="pip-variation-detail">
                      <div className="detail-identity">
                        <Sprite
                          id={selectedCharacter.transformation.spriteId}
                          name={selectedCharacter.transformation.name}
                        />
                        <div>
                          <p className="eyebrow">{selectedCharacter.transformation.race}</p>
                          <h3>{selectedCharacter.transformation.name}</h3>
                          <strong>{selectedCharacter.transformation.class}</strong>
                        </div>
                      </div>
                      <p className="detail-profile">{selectedCharacter.transformation.profile}</p>
                      <div className="detail-stats">
                        <span>Vida <b>{selectedCharacter.transformation.stats.hp}</b></span>
                        <span>Ataque <b>{selectedCharacter.transformation.stats.attack}</b></span>
                        <span>Imaginação <b>{selectedCharacter.transformation.stats.imagination}</b></span>
                        <span>Defesa <b>{selectedCharacter.transformation.stats.defense}</b></span>
                        <span>Velocidade <b>{selectedCharacter.transformation.stats.speed}</b></span>
                      </div>
                      <div className="detail-abilities">
                        {selectedCharacter.transformation.abilities.map((ability) => (
                          <section key={ability.id} className={ability.kind}>
                            <header>
                              <h4>{ability.name}</h4>
                              <span>{ability.kind === "passive" ? "Passiva" : ability.paCost ? `${ability.paCost} PA` : "Ativa"}</span>
                            </header>
                            <p>{ability.description}</p>
                          </section>
                        ))}
                      </div>
                    </section>
                  )}
                </>
              ) : selectedEquipment ? (
                <>
                  <div className="detail-identity">
                    <Sprite
                      id={selectedEquipment.id}
                      name={selectedEquipment.mundaneName}
                      folder={selectedEquipment.kind === "hat" ? "hats" : "weapons"}
                    />
                    <div>
                      <p className="eyebrow">Tier {selectedEquipment.tier}</p>
                      <h3>{selectedEquipment.mundaneName}</h3>
                      <small className="equipment-real-name">({selectedEquipment.name})</small>
                    </div>
                  </div>
                  <div className="equipment-meta detail-meta">
                    {selectedEquipment.bannedFromPvP && <span className="ban">Banido no PvP</span>}
                    {selectedEquipment.restrictions
                      ? <span>Classes: {selectedEquipment.restrictions.join(", ")}</span>
                      : <span>Sem restrição de classe</span>}
                  </div>
                  <div className="detail-stats">
                    {Object.entries(selectedEquipment.stats).map(([stat, value]) => (
                      <span key={stat}>
                        {stat === "hp" ? "Vida" : stat === "attack" ? "Ataque" : stat === "imagination" ? "Imaginação" : stat === "defense" ? "Defesa" : "Velocidade"}
                        <b>{value}</b>
                      </span>
                    ))}
                  </div>
                  <section className="equipment-detail">
                    <h4>Efeito</h4>
                    <p>{selectedEquipment.passiveOrActive}</p>
                  </section>
                  {picker.index === 0 && pipVariation && (
                    <section className="pip-variation-detail">
                      <div className="detail-identity">
                        <Sprite id={pipVariation.id} name={pipVariation.name} />
                        <div>
                          <p className="eyebrow">{pipVariation.race}</p>
                          <h3>{pipVariation.name}</h3>
                          <strong>{pipVariation.class}</strong>
                        </div>
                      </div>
                      <p className="detail-profile">{pipVariation.profile}</p>
                      <div className="detail-stats">
                        <span>Vida <b>{pipVariation.stats.hp + (selectedEquipment.stats.hp ?? 0)}</b></span>
                        <span>Ataque <b>{pipVariation.stats.attack + (selectedEquipment.stats.attack ?? 0)}</b></span>
                        <span>Imaginação <b>{pipVariation.stats.imagination + (selectedEquipment.stats.imagination ?? 0)}</b></span>
                        <span>Defesa <b>{pipVariation.stats.defense + (selectedEquipment.stats.defense ?? 0)}</b></span>
                        <span>Velocidade <b>{pipVariation.stats.speed + (selectedEquipment.stats.speed ?? 0)}</b></span>
                        <span>Precisão <b>{pipVariation.stats.precision}%</b></span>
                        <span>Crítico <b>{pipVariation.stats.critRate}%</b></span>
                      </div>
                      <div className="detail-abilities">
                        {pipVariation.abilities.map((ability) => (
                          <section key={ability.id} className={ability.kind}>
                            <header>
                              <h4>{ability.name}</h4>
                              <span>{ability.kind === "passive" ? "Passiva" : ability.paCost ? `${ability.paCost} PA` : "Ativa"}</span>
                            </header>
                            <p>{ability.description}</p>
                          </section>
                        ))}
                      </div>
                    </section>
                  )}
                </>
              ) : null}
            </div>
            <div className="catalog-rail" aria-label="Opções disponíveis">
              {cards.map(({ kind, record }) => (
                <button
                  className={`catalog-option ${selectedId === record.id ? "selected" : ""}`}
                  key={record.id}
                  type="button"
                  onClick={() => setSelectedId(record.id)}
                >
                  <Sprite
                    id={record.id}
                    name={kind === "character" ? record.name : record.mundaneName}
                    folder={kind === "character" ? "characters" : kind === "hat" ? "hats" : "weapons"}
                  />
                  <strong>{kind === "character" ? record.name : record.mundaneName}</strong>
                  {kind === "character" ? (
                    <span>{record.race} · {record.class}</span>
                  ) : (
                    <span className="catalog-option-meta">
                      <small className="equipment-real-name">({record.name})</small>
                      {picker.index === 0 && kind === "hat" && (
                        <span className="rail-variation">
                          {pipVariations.find((pip) => pip.id === record.enablesPipVariation)?.name ?? "Pip (Adventure)"}
                        </span>
                      )}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
        )}
        <footer className="catalog-footer">
          {selectedCard && (
            <button
              className="select-option catalog-confirm"
              type="button"
              onClick={() => onSelect(
                selectedCard.kind === "character"
                  ? { characterId: selectedCard.record.id }
                  : selectedCard.kind === "weapon"
                    ? { weaponId: selectedCard.record.id }
                    : { hatId: selectedCard.record.id },
              )}
            >
              Confirmar seleção
            </button>
          )}
        </footer>
      </section>
    </div>
  );
}

function App() {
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
  const [anonymousIdentity, setAnonymousIdentity] = useState<AnonymousIdentity | null>(() => readSavedIdentity());
  const [identityName, setIdentityName] = useState(() => readSavedIdentity()?.displayName ?? "");
  const [identityAvatarId, setIdentityAvatarId] = useState(() => readSavedIdentity()?.avatarId ?? "pip-adventure");
  const [identityEditorOpen, setIdentityEditorOpen] = useState(false);
  const [pendingPvpEntry, setPendingPvpEntry] = useState<PvpEntryRequest | null>(null);
  const [team, setTeam] = useState<TeamSelection>(() => createDefaultTeam("Equipe de teste"));
  const [pvpTeam, setPvpTeam] = useState<TeamSelection>(() => createDefaultTeam("Equipe PvP", "pvp"));
  const pvpBattleStartedRef = useRef(false);
  const [teamEditorContext, setTeamEditorContext] = useState<"pve" | "pvp">("pve");
  const [pvpTeamError, setPvpTeamError] = useState("");
  const [battle, setBattle] = useState<BattleState | null>(null);
  const [currentEncounterTitle, setCurrentEncounterTitle] = useState("");
  const [currentEncounterBackground, setCurrentEncounterBackground] = useState<string | undefined>();
  const [selectedSiegeBossId, setSelectedSiegeBossId] = useState(siegeBosses[0]?.id ?? "");
  const [selectedSiegeAscension, setSelectedSiegeAscension] = useState(1);
  const [siegeRun, setSiegeRun] = useState<{ bossId: string; ascension: number } | null>(null);
  const [battleMusic, setBattleMusic] = useState<HTMLAudioElement | null>(null);
  const [musicVolume, setMusicVolume] = useState(0.35);
  const [picker, setPicker] = useState<{
    index: number;
    kind: "character" | "weapon" | "hat";
  } | null>(null);
  const [guideSection, setGuideSection] = useState<GuideSection>("fundamentos");
  const [ambientMusic, setAmbientMusic] = useState<HTMLAudioElement | null>(null);

  const resolved = useMemo(() => resolveTeam({ ...team, mode }), [team, mode]);
  const editorTeam = teamEditorContext === "pvp" ? pvpTeam : team;
  const editorMode: BattleMode = teamEditorContext === "pvp" ? "pvp" : mode;
  const editorIssues = useMemo(
    () => validateTeam({ ...editorTeam, mode: editorMode }),
    [editorTeam, editorMode],
  );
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
  const keepPvpConnection = screen === "pvp"
    || (screen === "team" && teamEditorContext === "pvp")
    || (screen === "combat" && isPvpCombat);
  const selectedSiegeBoss = siegeBosses.find((boss) => boss.id === selectedSiegeBossId) ?? siegeBosses[0];
  const combatScreenBattle = isPvpCombat ? pvpBattle : battle;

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

  function updateMode(next: BattleMode) {
    setMode(next);
    setTeam((current) => ({ ...current, mode: next }));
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
        setPvpMenuView("menu");
        setScreen("pvp");
      }
    });
    room.send("pvp:sync");
  }

  async function completePvpEntry(request: PvpEntryRequest, identity: AnonymousIdentity) {
    setPvpError("");
    setPvpNotice("");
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
    setPvpMenuView("menu");
  }

  async function handleBackFromPvp() {
    if (identityEditorOpen) {
      cancelIdentityEditor();
      return;
    }
    if (pvpMenuView !== "menu") {
      setPvpMenuView("menu");
      setPvpError("");
      setPvpJoinCode("");
      return;
    }
    if (pvpRoom && !window.confirm("Deseja sair da sala multiplayer?")) return;
    if (pvpRoom) await handleLeavePvpRoom();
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
      setPvpTeam((previous) => setTeamMember(
        { ...previous, mode: "pvp" },
        index,
        { ...current, ...patch },
      ));
      setPvpTeamError("");
      return;
    }
    setTeam((previous) => setTeamMember(
      { ...previous, mode },
      index,
      { ...current, ...patch },
    ));
  }

  function playBattleMusic(track: string) {
    const audio = new Audio(`${import.meta.env.BASE_URL}music/${encodeURIComponent(track)}`);
    audio.loop = true;
    audio.volume = musicVolume;
    setBattleMusic((current) => {
      if (current) {
        current.pause();
        current.currentTime = 0;
      }
      return audio;
    });
    void audio.play().catch(() => undefined);
  }

  function stopBattleMusic() {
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
      "Raccoon Quest (The Serpent).mp3",
      "Raccoon Quest (The False Prophet).mp3",
      "Raccon Quest (The Beast).mp3",
      "Epic imaginary Ballad.mp3",
      "Festival of the Brave.mp3",
      "O Castor Patriarca.mp3",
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
      buildEncounterCombatants(encounter, new Set(resolved.members.map((member) => member.characterId))),
      encounter.background,
      encounter.music,
    );
  }

  function startSiegeBattle(bossId: string, ascension: number) {
    if (!resolved) return;
    const boss = siegeBosses.find((candidate) => candidate.id === bossId);
    if (!boss) throw new Error(`Unknown siege boss: ${bossId}`);
    setSiegeRun({ bossId, ascension });
    const proofProphet = boss.id === "falso-profeta-siege";
    launchBattle(
      `${boss.name} · Ascensão ${ascension}`,
      buildSiegeCombatants(boss, ascension, new Set(resolved.members.map((member) => member.characterId))),
      boss.background,
      boss.music,
      proofProphet && ascension >= 1 ? 2 : 0,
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
    if (battle?.phase !== "ended" && !window.confirm("Deseja abandonar o combate? Sair agora contará como desistência.")) {
      return;
    }
    if (battleMusic) {
      stopBattleMusic();
    }
    setScreen(siegeRun ? "siege" : "team");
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
      || active.passives.includes("sono-eterno")
      || active.passives.includes("sono-eterno-chefe")) return;

    const nextBattle = structuredClone(battle);
    if (abilityId === null) {
      applyAction(nextBattle, { combatantId: active.id, kind: "pass" });
    } else {
      const ability = active.abilities.find((candidate) => candidate.id === abilityId);
      if (!ability) return;
      const actionTargetId = requestedTargetId
        ?? (ability.target === "self" ? active.id : undefined);
      const crownedOfferSpearSelfAim = ability.id === "lanca-da-oferta"
        && active.spriteId === "corvus"
        && active.marketCrown
        && active.marketGems >= 50
        && active.marketCoins >= 50
        && actionTargetId === active.id;
      if ((ability.target === "enemy" || ability.target === "ally" || ability.target === "any") && !actionTargetId) return;
      if ((ability.target === "enemy" || ability.target === "any") && !battle.combatants.some(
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
    const automaticCorvusSummon = active?.summonOwnerId !== undefined
      && active.passives.includes("corvus-automatic-summon");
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
      || automaticCorvusSummon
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
    if (screen === "combat") {
      if (ambientMusic) {
        ambientMusic.pause();
        ambientMusic.currentTime = 0;
      }
      return;
    }

    if (ambientMusic) {
      ambientMusic.volume = musicVolume;
      if (ambientMusic.paused) void ambientMusic.play().catch(() => undefined);
      return;
    }

    const base = import.meta.env.BASE_URL;
    const audio = new Audio(`${base}music/Raccoon%20Quest%20(Forest).mp3`);
    audio.loop = true;
    audio.volume = musicVolume;
    void audio.play().catch(() => undefined);
    setAmbientMusic(audio);

    return () => {
      audio.pause();
      audio.currentTime = 0;
    };
  }, [screen, battle, battleMusic, musicVolume]);

  function LegacyGuidePage({ active, onChange }: { active: GuideSection; onChange: (section: GuideSection) => void }) {
    const effectDescriptions: Array<{ name: string; description: string }> = [
      { name: "Sangramento", description: "Após a ação do portador, causa dano contínuo proporcional à Vida máxima, reduzido pela Defesa." },
      { name: "Atordoamento", description: "O personagem perde o turno automaticamente. A passagem ainda ativa passivas e efeitos ligados a passar." },
      { name: "Escondido", description: "Impede mira direta na maioria dos ataques e termina ao usar uma habilidade; certas habilidades podem ignorar ou remover o efeito." },
      { name: "Ameaça", description: "Obriga ataques diretos a mirar o personagem ameaçador, exceto habilidades que ignoram Ameaça." },
      { name: "Proteção", description: "Reduz dano ou concede barreiras conforme a habilidade que criou o efeito." },
      { name: "Corrosão", description: "Reduz progressivamente a Defesa do alvo a cada turno afetado." },
      { name: "Instabilidade", description: "Marca o alvo para reação; certas habilidades gastam ou detonam essa condição." },
      { name: "Camuflagem", description: "Reduz a Precisão dos ataques feitos contra o destinatário por uma porcentagem definida." },
      { name: "Barreira Imaginária", description: "Reduz o dano recebido de ataques imaginários." },
      { name: "Maldição", description: "Marca o alvo e aumenta o dano de Sangramento recebido por acúmulo." },
      { name: "Marca da Serpente", description: "Concede Ataque e Imaginação adicionais; cura remove a marca." },
      { name: "Imunidade a Atordoamento", description: "Impede que o personagem receba atordoamento enquanto o efeito estiver ativo." },
    ];

    const sections: Array<{ id: GuideSection; label: string }> = [
      { id: "fundamentos", label: "Fundamentos" },
      { id: "efeitos", label: "Efeitos" },
      { id: "personagens", label: "Personagens" },
      { id: "inimigos", label: "Inimigos" },
      { id: "equipamentos", label: "Equipamentos" },
    ];

    return (
      <div className="guide-layout">
        <nav className="guide-nav" aria-label="Seções do Guia">
          {sections.map((section) => (
            <button type="button" key={section.id} className={active === section.id ? "active" : ""} onClick={() => onChange(section.id)}>
              {section.label}
            </button>
          ))}
        </nav>

        <article className="guide-content">
          {active === "fundamentos" && (
            <div className="guide-fundamentos">
              <section>
                <p className="eyebrow">Como jogar</p>
                <h2>Montagem e turno</h2>
                <div className="guide-steps">
                  <div><strong>1 · Monte</strong><p>Escolha Pip, três companheiros e equipamentos compatíveis.</p></div>
                  <div><strong>2 · Aja</strong><p>Personagens entram na fila com 10 PA ou mais. Habilidades podem exigir alvos específicos.</p></div>
                  <div><strong>3 · Passe</strong><p>Passar ativa passivas ligadas à passagem e avança automaticamente personagens atordoados.</p></div>
                </div>
              </section>

              <section>
                <p className="eyebrow">Regras</p>
                <h2>Regras principais</h2>
                <div className="guide-rule-grid">
                  <div><strong>Fila e PA</strong><p>No inicio de cada rodada, os personagens ganham 4 + sua Velocidade em PA. Caso possua ao menos 10, o personagem pode agir nessa rodada.</p></div>
                  <div><strong>Alvos</strong><p>Personagens derrotados não podem receber ações. Ameaça força ataques diretos ao personagem ameaçador.</p></div>
                  <div><strong>Taxa Critica</strong><p>Determina a chance de ignorar a defesa oponente</p></div>
                  <div><strong>Precisão</strong><p>Deternmina a chance de acertar um alvo.</p></div>
                </div>
              </section>

              <section>
                <p className="eyebrow">Fórmulas</p>
                <h2>Dano e Defesa</h2>
                <div className="guide-rule-grid formulas">
                  <div><strong>Dano físico</strong><p>Ataque × multiplicador da habilidade × multiplicador da Defesa do alvo.</p></div>
                  <div><strong>Dano imaginário</strong><p>Imaginação × multiplicador da habilidade × multiplicador da Defesa ou Imaginação usada pela defesa ativa.</p></div>
                  <div><strong>Defesa 0–100</strong><p>0,5% de redução por ponto.</p></div>
                  <div><strong>Defesa 101–200</strong><p>50% na faixa inicial + 0,25% por ponto adicional.</p></div>
                  <div><strong>Defesa acima de 200</strong><p>75% na faixa inicial + 0,1% por ponto adicional até o cap de 100%.</p></div>
                  <div><strong>Defesa negativa</strong><p>Adiciona 0,5% de dano recebido por ponto negativo.</p></div>
                </div>
              </section>
            </div>
          )}

          {active === "efeitos" && (
            <>
              <p className="eyebrow">Status e durações</p>
              <h2>Efeitos de combate</h2>
              <div className="effect-guide-grid">
                {effectDescriptions.map((effect) => (
                  <section key={effect.name}><strong>{effect.name}</strong><p>{effect.description}</p></section>
                ))}
              </div>
            </>
          )}

          {active === "personagens" && (
            <>
              <p className="eyebrow">Catálogo completo</p>
              <h2>Personagens jogáveis</h2>
              <div className="guide-character-grid">
                {[...pipVariations, ...companions].map((character) => (
                  <section className="guide-character-card" key={character.id}>
                    <header>
                      <Sprite id={character.id} name={character.name} />
                      <div><strong>{character.name}</strong><span>{character.race} · {character.class}</span></div>
                    </header>
                    <p className="guide-character-profile">{character.profile}</p>
                    <div className="guide-character-stats">
                      <span>Vida <b>{character.stats.hp}</b></span>
                      <span>Ataque <b>{character.stats.attack}</b></span>
                      <span>Imaginação <b>{character.stats.imagination}</b></span>
                      <span>Defesa <b>{character.stats.defense}</b></span>
                    </div>
                    <div className="guide-ability-list">
                      {character.abilities.map((ability) => (
                        <article key={ability.id} className={ability.kind}>
                          <strong>{ability.name}</strong>
                          {ability.kind === "passive" ? <small>Passiva</small> : ability.paCost ? <small>{ability.paCost} PA</small> : null}
                          <p>{ability.description}</p>
                        </article>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            </>
          )}

          {active === "inimigos" && (
            <>
              <p className="eyebrow">Catálogo completo</p>
              <h2>Inimigos</h2>
              <div className="guide-character-grid">
                {enemies.map((enemy) => (
                  <section className="guide-character-card" key={enemy.id}>
                    <header>
                      <Sprite id={enemy.id} name={enemy.name} folder="enemies" />
                      <div>
                        <strong>{enemy.name}</strong>
                        <span>{enemy.race} · {enemy.class}</span>
                        <span>{enemy.chapter}{enemy.boss ? ` · Chefe ${enemy.boss === "area" ? "de área" : enemy.boss === "chapter" ? "de capítulo" : "secreto"}` : ""}</span>
                      </div>
                    </header>
                    <p className="guide-character-profile">{enemy.profile}</p>
                    <div className="guide-character-stats">
                      <span>Vida <b>{enemy.stats.hp}</b></span>
                      <span>Ataque <b>{enemy.stats.attack}</b></span>
                      <span>Imaginação <b>{enemy.stats.imagination}</b></span>
                      <span>Defesa <b>{enemy.stats.defense}</b></span>
                      <span>Velocidade <b>{enemy.stats.speed}</b></span>
                    </div>
                    <div className="guide-ability-list">
                      {enemy.abilities.map((ability) => (
                        <article key={ability.id} className={ability.kind}>
                          <strong>{ability.name}</strong>
                          {ability.kind === "passive" ? <small>Passiva</small> : ability.paCost ? <small>{ability.paCost} PA</small> : null}
                          <p>{ability.description}</p>
                        </article>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            </>
          )}

          {active === "equipamentos" && (
            <>
              <p className="eyebrow">Armas e chapéus</p>
              <h2>Equipamentos</h2>
              <div className="guide-equipment-grid">
                {[...weapons, ...hats].map((equipment) => (
                  <section className="guide-equipment-card" key={equipment.id}>
                    <Sprite id={equipment.id} name={equipment.mundaneName} folder={equipment.kind === "weapon" ? "weapons" : "hats"} />
                    <div>
                      <strong>{equipment.mundaneName}</strong>
                      <small className="equipment-real-name">({equipment.name})</small>
                      <span>{equipment.kind === "weapon" ? "Arma" : "Chapéu"} · Tier {equipment.tier}</span>
                      <small>Atributos: {equipmentStatsLabel(equipment)}</small>
                      <small>Classes permitidas: {equipment.restrictions?.join(", ") ?? "Todas"}</small>
                      {equipment.kind === "hat" && equipment.enablesPipVariation && (
                        <small>
                          Pip ativado: {pipVariations.find((pip) => pip.id === equipment.enablesPipVariation)?.name
                            ?? equipment.enablesPipVariation}
                        </small>
                      )}
                      <p>{equipment.passiveOrActive}</p>
                    </div>
                  </section>
                ))}
              </div>
            </>
          )}
        </article>
      </div>
    );
  }

  return (
    <main className="app-shell">
      {screen === "menu" && (
        <section className="menu-screen">
          <div className="brand">
            <Sprite id="pip-adventure" name="Pip" />
            <div>
              <p className="eyebrow">Combat Lab</p>
              <h1>Raccoon Quest</h1>
            </div>
          </div>

          <div className="mode-grid">
            <ModeCard
              title="PvE"
              description="Monte uma equipe e lute contra encontros locais."
              enabled
              selected={false}
              onClick={() => {
                setTeamEditorContext("pve");
                updateMode("pve");
                setScreen("team");
              }}
            />
            <ModeCard
              title="PvP Online"
              description="Conecte-se ao servidor e prepare partidas multiplayer por sala privada."
              enabled
              selected={false}
              onClick={() => setScreen("pvp")}
            />
            <ModeCard
              title="Guia do jogo"
              description="Regras, fórmulas, efeitos, personagens, equipamentos e funcionamento do combate."
              enabled
              selected={false}
              onClick={() => setScreen("guide")}
            />
          </div>
          <div className="menu-actions">
            <MusicVolumeControl volume={musicVolume} onChange={setMusicVolume} />
          </div>
        </section>
      )}

      {screen === "pvp" && (
        <section className="pvp-screen">
          <header className="topbar">
            <button className="back" type="button" onClick={() => void handleBackFromPvp()}>
              ← {pvpMenuView !== "menu" ? "Menu PvP" : "Voltar"}
            </button>
            <div>
              <p className="eyebrow">Multiplayer</p>
              <h1>Raccoon Quest — PvP Online</h1>
            </div>
            <PvpConnectionStatus status={pvpStatus} />
            <MusicVolumeControl volume={musicVolume} onChange={setMusicVolume} compact />
          </header>

          {identityEditorOpen && (
            <section className="pvp-identity-card">
              <p className="eyebrow">Identidade anônima</p>
              <h2>Como você aparecerá na sala</h2>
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
          )}

          {!identityEditorOpen && anonymousIdentity && !pvpLobby && (
            <div className="pvp-current-identity">
              <Sprite
                id={anonymousIdentity.avatarId}
                name={findCharacterRecord(anonymousIdentity.avatarId)?.name ?? anonymousIdentity.avatarId}
              />
              <span>Você aparecerá como <strong>{anonymousIdentity.displayName}</strong></span>
              <button className="back" type="button" onClick={editAnonymousIdentity}>Editar identidade</button>
            </div>
          )}

          {pvpLobby ? (
            <section className="pvp-lobby-card">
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
                      setScreen("menu");
                      return;
                    }
                    if (window.confirm("Deseja sair da sala multiplayer?")) void handleLeavePvpRoom();
                  }}
                >
                  {pvpMyRole === "spectator" && pvpLobby.phase !== "preparation" && !pvpRoom
                    ? "Voltar ao menu" : "Sair da sala"}
                </button>
              </div>
            </section>
          ) : !identityEditorOpen && (
            <div className="pvp-actions">
              {pvpMenuView === "menu" ? (
                <div className="pvp-option-grid">
                  <button
                    className="pvp-option-card"
                    type="button"
                    disabled={pvpStatus !== "connected"}
                    onClick={() => beginPvpEntry({ kind: "create" })}
                  >
                    <strong>Criar sala</strong>
                    <span>Abra uma sala privada e convide outro jogador.</span>
                  </button>
                  <button
                    className="pvp-option-card"
                    type="button"
                    disabled={pvpStatus !== "connected"}
                    onClick={() => { setPvpMenuView("join"); setPvpError(""); }}
                  >
                    <strong>Entrar em sala</strong>
                    <span>O primeiro a entrar ocupa a segunda vaga de jogador; os próximos assistem automaticamente, inclusive durante a batalha.</span>
                  </button>
                </div>
              ) : (
                <div className="pvp-code-entry">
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

          {pvpError && <p className="pvp-error">{pvpError}</p>}
          {pvpNotice && <p className="pvp-notice" role="status">{pvpNotice}</p>}
        </section>
      )}

      {screen === "team" && (
        <section className="team-screen">
          <header className="topbar">
            <button
              className="back"
              type="button"
              onClick={() => setScreen(teamEditorContext === "pvp" ? "pvp" : "menu")}
            >
              {teamEditorContext === "pvp" ? "← Voltar ao lobby" : "← Voltar"}
            </button>
            <div>
              <p className="eyebrow">{editorMode === "pve" ? "PvE Solo" : editorMode.toUpperCase()}</p>
              <h1>Montagem da equipe</h1>
            </div>
            {teamEditorContext === "pvp" && <PvpConnectionStatus status={pvpStatus} />}
            <MusicVolumeControl volume={musicVolume} onChange={setMusicVolume} compact />
          </header>

          <div className="team-layout">
            <div className="slots">
              {editorTeam.members.map((member, index) => {
                const pip = index === 0;
                const selectedHat = hats.find((hat) => hat.id === member.hatId);
                const memberWeapon = weapons.find((weapon) => weapon.id === member.weaponId);
                const effectivePipId = selectedHat?.enablesPipVariation ?? "pip-adventure";
                const selected = pip
                  ? pipVariations.find((character) => character.id === effectivePipId)
                  : companions.find((character) => character.id === member.characterId);
                const characterClass = selected?.class;
                return (
                  <article className="member-card" key={index}>
                    <div className="slot-number">{index + 1}</div>
                    <Sprite
                      id={selected?.id ?? (member.characterId || "template")}
                      name={selected?.name ?? "Espaço vazio"}
                    />
                    <div className="member-fields">
                      {pip ? (
                        <button
                          className={`selection-button${selectedHat ? " equipment-selection has-equipment" : ""}`}
                          type="button"
                          onClick={() => setPicker({ index, kind: "hat" })}
                        >
                          {selectedHat && <Sprite id={selectedHat.id} name={selectedHat.mundaneName} folder="hats" />}
                          <div className="equipment-selection-copy">
                            <span>Pip · {selected?.class}</span>
                            <strong>{selectedHat?.mundaneName ?? "Adventure · sem chapéu"}</strong>
                            {selectedHat
                              ? <small className="equipment-real-name">({selectedHat.name})</small>
                              : <small>Troque o chapéu para mudar a variação, classe e habilidades</small>}
                          </div>
                        </button>
                      ) : (
                        <button className="selection-button" type="button" onClick={() => setPicker({ index, kind: "character" })}>
                          <span>{index === 1 ? "Segundo slot" : index === 2 ? "Terceiro slot" : "Quarto slot"}</span>
                          <strong>{selected?.name ?? "Escolher companheiro"}</strong>
                          <small>{selected ? `${selected.race} · ${selected.class}` : "Nenhuma opção vazia"}</small>
                        </button>
                      )}
                      {!pip && (
                        <button
                          type="button"
                          disabled={!selected}
                          onClick={() => setPicker({ index, kind: "hat" })}
                          className={`selection-button compact equipment-selection${selectedHat ? " has-equipment" : ""}`}
                        >
                          {selectedHat && <Sprite id={selectedHat.id} name={selectedHat.mundaneName} folder="hats" />}
                          <div className="equipment-selection-copy">
                            <span>Chapéu</span>
                            <strong>{selectedHat?.mundaneName ?? "Nenhum"}</strong>
                            {selectedHat && <small className="equipment-real-name">({selectedHat.name})</small>}
                          </div>
                        </button>
                      )}
                      <button
                        className={`selection-button compact equipment-selection${memberWeapon ? " has-equipment" : ""}`}
                        type="button"
                        disabled={!selected}
                        onClick={() => setPicker({ index, kind: "weapon" })}
                      >
                        {memberWeapon && <Sprite id={memberWeapon.id} name={memberWeapon.mundaneName} folder="weapons" />}
                        <div className="equipment-selection-copy">
                          <span>Arma</span>
                          <strong>{memberWeapon?.mundaneName ?? "Nenhuma"}</strong>
                          {memberWeapon && <small className="equipment-real-name">({memberWeapon.name})</small>}
                        </div>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>

            <aside className="validation-panel">

              {editorIssues.length === 0 ? (
                <p className="ok"></p>
              ) : (
                <ul>
                  {editorIssues.map((issue) => (
                    <li key={`${issue.code}-${issue.memberIndex ?? ""}`}>{issue.message}</li>
                  ))}
                </ul>
              )}
              {editorResolved && (
                <div className="team-summary">
                  {editorResolved.members.map((member) => (
                    <article className="resolved-member" key={member.characterId}>
                      <strong>{member.characterName}</strong>
                      <span className="resolved-class">{member.class}</span>
                      <div className="stats-grid">
                        <span>Vida <b>{member.stats.hp}</b></span>
                        <span>Ataque <b>{member.stats.attack}</b></span>
                        <span>Imaginação <b>{member.stats.imagination}</b></span>
                        <span>Defesa <b>{member.stats.defense}</b></span>
                        <span>Velocidade <b>{member.stats.speed}</b></span>
                        <span>Precisão <b>{member.stats.precision}%</b></span>
                        <span>Crítico <b>{member.stats.critRate}%</b></span>
                      </div>
                      {(() => {
                        const source = [...pipVariations, ...companions].find((item) => item.id === member.characterId);
                        return source ? (
                          <div className="ability-preview compact-preview">
                            {source.abilities.map((ability) => (
                              <span
                                key={ability.id}
                                className={ability.kind}
                                title={ability.description}
                                aria-label={`${ability.name}: ${ability.description}`}
                                tabIndex={0}
                              >
                                <b>{ability.name}</b>{ability.kind === "passive" ? " · Passiva" : ability.paCost ? ` · ${ability.paCost} PA` : ""}
                              </span>
                            ))}
                          </div>
                        ) : null;
                      })()}
                    </article>
                  ))}
                </div>
              )}
            </aside>
          </div>
          <footer className="team-start-bar">
            {teamEditorContext === "pvp" ? (
              <button
                className="primary"
                type="button"
                disabled={!editorResolved || pvpStatus !== "connected" || !pvpRoom}
                onClick={savePvpTeam}
              >
                Enviar equipe ao lobby
              </button>
            ) : (
              <button
                className="primary"
                type="button"
                disabled={!editorResolved}
                onClick={() => setScreen("encounters")}
              >
                Escolher cenário
              </button>
            )}
          </footer>
          {teamEditorContext === "pvp" && pvpTeamError && <p className="pvp-error">{pvpTeamError}</p>}
          {picker && (
            <CatalogPicker
              picker={picker}
              team={editorTeam}
              mode={editorMode}
              onClose={() => setPicker(null)}
              onSelect={(memberPatch) => {
                updateMember(picker.index, memberPatch);
                setPicker(null);
              }}
            />
          )}
        </section>
      )}

      {screen === "encounters" && (
        <section className="encounter-screen">
          <header className="topbar">
            <button className="back" type="button" onClick={() => setScreen("team")}>← Voltar à equipe</button>
            <div>
              <p className="eyebrow">PvE · cenários</p>
              <h1>Escolha um encontro</h1>
            </div>
            <button className="back siege-navigation" type="button" onClick={() => setScreen("siege")}>
              Cerco →
            </button>
            <MusicVolumeControl volume={musicVolume} onChange={setMusicVolume} compact />
          </header>
          <div className="encounter-grid">
            {battleEncounters.map((encounter) => {
              const opponents = encounterOpponents(encounter);
              return (
                <article className="encounter-card" key={encounter.id}>
                  <header className="encounter-card-header">
                    <div>
                      <p className="eyebrow">Encontro</p>
                      <h2>{encounter.title}</h2>
                    </div>
                    <span className="encounter-difficulty">
                      Dificuldade · {encounter.difficulty}
                    </span>
                  </header>
                  <p className="encounter-description">{encounter.description}</p>
                  <div className="encounter-opponents">
                    <ul className="encounter-opponent-list">
                      {opponents.map((opponent, index) => (
                        <li key={`${opponent.id}-${index}`}>
                          <span>{opponent.name}</span>
                          <small>{opponent.class}</small>
                        </li>
                      ))}
                    </ul>
                    <div className="encounter-sprites" aria-label="Sprites dos oponentes">
                      {opponents.map((opponent, index) => (
                        <Sprite
                          key={`${opponent.id}-${index}`}
                          id={opponent.id}
                          name={opponent.name}
                          folder={enemies.some((enemy) => enemy.id === opponent.id) ? "enemies" : "characters"}
                        />
                      ))}
                    </div>
                  </div>
                  <button className="primary encounter-start" type="button" onClick={() => startBattle(encounter)}>
                    Iniciar encontro
                  </button>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {screen === "siege" && selectedSiegeBoss && (
        <section className="encounter-screen siege-screen">
          <header className="topbar">
            <button className="back" type="button" onClick={() => setScreen("encounters")}>← Encontros</button>
            <div>
              <p className="eyebrow">PvE · Cerco</p>
              <h1>Escolha um chefe e uma Ascensão</h1>
            </div>
            <MusicVolumeControl volume={musicVolume} onChange={setMusicVolume} compact />
          </header>
          <div className="siege-layout">
            <nav className="siege-boss-list" aria-label="Chefes do Cerco">
              {siegeBosses.map((boss) => (
                <button
                  type="button"
                  key={boss.id}
                  className={`siege-boss-option${selectedSiegeBoss.id === boss.id ? " selected" : ""}`}
                  aria-pressed={selectedSiegeBoss.id === boss.id}
                  onClick={() => {
                    setSelectedSiegeBossId(boss.id);
                    setSelectedSiegeAscension(1);
                  }}
                >
                  <Sprite id={boss.combatantId} name={boss.name} folder="enemies" />
                  <span><strong>{boss.name}</strong><small>13 Ascensões disponíveis</small></span>
                </button>
              ))}
            </nav>
            <article className="siege-details">
              <div className="siege-boss-heading">
                <Sprite id={selectedSiegeBoss.combatantId} name={selectedSiegeBoss.name} folder="enemies" />
                <div>
                  <p className="eyebrow">Chefe do Cerco</p>
                  <h2>{selectedSiegeBoss.name}</h2>
                  <p>As ascensões acumulam. Você pode iniciar por qualquer nível.</p>
                </div>
              </div>
              <div className="siege-ascension-grid" aria-label="Selecionar Ascensão">
                {selectedSiegeBoss.ascensions.map((ascension) => (
                  <button
                    type="button"
                    key={ascension.level}
                    className={selectedSiegeAscension === ascension.level ? "selected" : ""}
                    aria-pressed={selectedSiegeAscension === ascension.level}
                    onClick={() => setSelectedSiegeAscension(ascension.level)}
                  >
                    {ascension.level}
                  </button>
                ))}
              </div>
              <div className="siege-modifier-list">
                <h3>Modificadores acumulados até a Ascensão {selectedSiegeAscension}</h3>
                <ol>
                  {selectedSiegeBoss.ascensions
                    .filter((ascension) => ascension.level <= selectedSiegeAscension)
                    .map((ascension) => (
                      <li key={ascension.level}><strong>{ascension.level}.</strong> {ascension.description}</li>
                    ))}
                </ol>
              </div>
              <button
                className="primary encounter-start"
                type="button"
                disabled={!resolved}
                onClick={() => startSiegeBattle(selectedSiegeBoss.id, selectedSiegeAscension)}
              >
                Iniciar Cerco · Ascensão {selectedSiegeAscension}
              </button>
            </article>
          </div>
        </section>
      )}

      {screen === "combat" && combatScreenBattle && (
        <CombatScreen
          battle={combatScreenBattle}
          encounterTitle={currentEncounterTitle}
          background={currentEncounterBackground}
          applyAction={applyPlayerAction}
          onExit={exitCombat}
          musicVolume={musicVolume}
          setMusicVolume={setMusicVolume}
          isPvp={Boolean(isPvpCombat)}
          canAct={canActInPvp}
          isSpectator={pvpMyRole === "spectator"}
          playerSide={pvpPlayerSide}
          pvpStatus={pvpStatus}
          pvpError={isPvpCombat ? pvpError : undefined}
          siegeRun={siegeRun ? {
            bossName: siegeBosses.find((boss) => boss.id === siegeRun.bossId)?.name ?? "Chefe do Cerco",
            ascension: siegeRun.ascension,
          } : undefined}
          onContinueSiege={siegeRun && siegeRun.ascension < 13
            ? () => startSiegeBattle(siegeRun.bossId, siegeRun.ascension + 1)
            : undefined}
        />
      )}

      {screen === "guide" && (
        <section className="guide-screen">
          <header className="topbar">
            <button className="back" type="button" onClick={() => setScreen("menu")}>← Voltar</button>
            <div>
              <p className="eyebrow">Documentação</p>
              <h1>Guia de Raccoon Quest</h1>
            </div>
            <MusicVolumeControl volume={musicVolume} onChange={setMusicVolume} compact />
          </header>
          <LegacyGuidePage active={guideSection} onChange={setGuideSection} />
        </section>
      )}
    </main>
  );
}

function CombatScreen({
  battle,
  encounterTitle,
  background,
  applyAction,
  onExit,
  musicVolume,
  setMusicVolume,
  isPvp,
  canAct,
  isSpectator,
  playerSide,
  pvpStatus,
  pvpError,
  siegeRun,
  onContinueSiege,
}: {
  battle: BattleState;
  encounterTitle: string;
  background?: string;
  applyAction: (abilityId: string | null, targetId?: string) => void;
  onExit: () => void;
  musicVolume: number;
  setMusicVolume: (volume: number) => void;
  isPvp: boolean;
  canAct: boolean;
  isSpectator: boolean;
  playerSide: SideId;
  pvpStatus: MultiplayerStatus;
  pvpError?: string;
  siegeRun?: { bossName: string; ascension: number };
  onContinueSiege?: () => void;
}) {
  const active = battle.combatants.find((combatant) => combatant.id === battle.activeId);
  const automaticCorvusSummon = active?.summonOwnerId !== undefined
    && active.passives.includes("corvus-automatic-summon");
  const battleHistoryRef = useRef<HTMLOListElement | null>(null);
  const continueSiegeRef = useRef(onContinueSiege);
  const [historyOpen, setHistoryOpen] = useState(false);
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
  const crownedOfferSpearSelfAim = Boolean(
    active?.spriteId === "corvus"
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
    continueSiegeRef.current = onContinueSiege;
  }, [onContinueSiege]);
  useEffect(() => {
    if (battle.phase !== "ended"
      || battle.winner !== "a"
      || !siegeRun
      || siegeRun.ascension >= 13
      || !onContinueSiege) return;
    const timer = window.setTimeout(() => continueSiegeRef.current?.(), 3000);
    return () => window.clearTimeout(timer);
  }, [battle.phase, battle.winner, siegeRun?.ascension]);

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
    if (!pendingTargetAbility || !pendingTargets.some((candidate) => candidate.id === target.id)) return;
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
  const activePassives = activeCharacter?.abilities.filter((ability) => ability.kind === "passive") ?? [];
  const copiedPassives = active?.borrowedPassives
    .map(findAbilityRecord)
    .filter((ability) => ability?.kind === "passive") ?? [];
  const equipmentPassives = [...new Set([
    ...(active?.passives ?? []),
    ...(active?.borrowedPassives ?? []),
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
      if (amount <= 0) return [];

      if (event.type === "damage") {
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
        return [{
          id: `heal-${eventIndex}`,
          text: `+${Math.round(amount)}`,
          kind: "heal",
          critical: false,
          targetId: String(event.targetId ?? ""),
        }];
      }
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

  function renderStatuses(combatant: CombatantState) {
    const labels: Record<string, { icon: string; label: string }> = {
      bleed: { icon: "🩸", label: "Sangrando" },
      stun: { icon: "⚡", label: "Atordoado" },
      hidden: { icon: "◌", label: "Escondido" },
      threat: { icon: "❗", label: "Ameaça" },
      guard: { icon: "🛡", label: "Protegido" },
      corrosion: { icon: "🧪", label: "Corrosão" },
      instability: { icon: "⚗", label: "Instabilidade" },
      "serpent-mark": { icon: "🐍", label: "Marca da Serpente" },
      "rules-of-pip": { icon: "📜", label: "Inventando regras" },
      camouflage: { icon: "🌫", label: "Camuflado" },
      "imagination-defense": { icon: "🛡", label: "Defesa usa Imaginação" },
      "imaginary-barrier": { icon: "✨", label: "Barreira Imaginária" },
      "healing-reduction": { icon: "💔", label: "Cura recebida reduzida" },
      "next-damage-reduction": { icon: "🛡", label: "Redução do Próximo Dano" },
      "stun-immunity": { icon: "🎵", label: "Imune a Atordoamento" },
      "ability-seal": { icon: "🚫", label: "Habilidade bloqueada" },
      witness: { icon: "👁", label: "Testemunha" },
      "hidden-immunity": { icon: "⛓", label: "Não pode ficar Escondido" },
      malediction: { icon: "☠", label: "Maldição" },
      "scene-swap-tragedy": { icon: "🎭", label: "Troca de Cena: Tragédia" },
      "scene-swap-comedy": { icon: "🎭", label: "Troca de Cena: Comédia" },
    };
    const statuses: Array<{ key: string; text: string; title?: string }> = [];
    const team = battle.combatants.filter((candidate) =>
      candidate.side === combatant.side && candidate.alive,
    );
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
      });
    }
    if (combatant.marketCrown) {
      statuses.push({
        key: "market-crown",
        text: "👑 Coroa do Mercado",
        title: "Status permanente: Vida, Ataque, Imaginação, Defesa e Velocidade aumentados.",
      });
    }
    if (combatant.effects.some((effect) => effect.kind === "stat" && effect.sourceId === "corvus-promotion")) {
      statuses.push({
        key: "corvus-promotion",
        text: "⬆️ Promoção",
        title: "Status permanente: +6 de Velocidade.",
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
    for (const effect of combatant.effects) {
      const marker = labels[effect.kind];
      if (marker) {
        if (shownKinds.has(effect.kind)) continue;
        shownKinds.add(effect.kind);
        const detail = effect.kind === "corrosion"
          ? ` ${effect.amount ?? -10} DEF`
          : effect.kind === "bleed"
            ? (effect.amount ?? 0) >= 5
              ? " (Severo)"
              : (effect.amount ?? 0) >= 3
                ? " (Grave)"
                : ""
            : effect.kind === "camouflage"
              ? ` -${effect.amount ?? 35}% Precisão`
              : effect.kind === "imaginary-barrier"
                ? ` ${effect.amount ?? 20}%`
                : effect.kind === "next-damage-reduction"
                  ? ` ${effect.amount ?? 20}%`
                  : effect.kind === "healing-reduction"
                    ? ` -${combatant.effects
                      .filter((activeEffect) => activeEffect.kind === "healing-reduction")
                      .reduce((sum, activeEffect) => sum + (activeEffect.amount ?? 0), 0)}%`
                    : effect.kind === "ability-seal"
                      ? `: ${combatant.abilities.find((ability) => ability.id === effect.abilityId)?.name ?? "próxima ação"}`
                      : effect.kind === "malediction"
                        ? ` (+${Math.round(effect.amount ?? 10)} Sangramento)`
                        : "";
        const source = effect.sourceId ? findAbilityRecord(effect.sourceId) : undefined;
        statuses.push({
          key: effect.kind,
          text: `${marker.icon} ${marker.label}${detail}`,
          title: source?.description,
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
      });
    }
    for (const [key, effect] of statEffects) {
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
      });
    }
    if (statuses.length === 0) return null;
    return (
      <div className="fighter-statuses" aria-label={`Efeitos de ${combatant.name}`}>
        {statuses.map((status) => <span key={status.key} title={status.title}>{status.text}</span>)}
      </div>
    );
  }

  function renderCorvusResources(combatant: CombatantState) {
    if (combatant.spriteId !== "corvus") return null;
    return (
      <div
        className="fighter-resource"
        aria-label={`Gemas Preciosas ${combatant.marketGems} de 100; Moedas Valiosas ${combatant.marketCoins} de 100`}
      >
        💎 Gemas {combatant.marketGems}/100 · 🪙 Moedas {combatant.marketCoins}/100
      </div>
    );
  }

  return (
    <section
      className={`combat-screen${isPvp ? " pvp-combat-transition" : ""}`}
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
          {isPvp ? "← Sala PvP" : siegeRun ? "← Cerco" : "← Equipe"}
        </button>
        <div>
          <p className="eyebrow">
            {isPvp ? `PvP Online · Rodada ${battle.round}`
              : siegeRun ? `Cerco · Ascensão ${siegeRun.ascension} · Rodada ${battle.round}`
                : `Batalha de teste · Rodada ${battle.round}`}
          </p>
          <h1>{battle.phase === "ended" ? "Combate encerrado" : encounterTitle}</h1>
        </div>
        {isPvp && <PvpConnectionStatus status={pvpStatus} />}
        <MusicVolumeControl volume={musicVolume} onChange={setMusicVolume} />
      </header>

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
                  className={`turn-forecast-card${index === 0 ? " next-action" : ""}${entry.roundBoundaryBefore ? " round-boundary" : ""}`}
                  key={`${entry.round}-${index}-${entry.combatantId}`}
                  role="listitem"
                  aria-label={`${index + 1}: ${combatant.name}, rodada ${entry.round}${boundaryLabel}`}
                  title={`${combatant.name} · Rodada ${entry.round}${boundaryLabel}`}
                >
                  <Sprite
                    id={combatantSpriteId(combatant)}
                    name={combatant.name}
                    folder={combatant.spriteFolder ?? (combatant.side === "b" ? "enemies" : "characters")}
                  />
                  <span>{combatant.name}</span>
                  <span className="turn-forecast-pa">{futurePa} PA</span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <div className="battlefield">
        {proofVisible && (
          <div
            className="proof-counter"
            aria-live="polite"
            aria-label={`Contagem global de Prova: ${battle.proof}`}
            title={proofDetails}
          >
            <span>PROVA</span>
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
                className={`fighter enemy-fighter${enemy.effects.some((effect) => effect.kind === "hidden") ? " hidden" : ""}${pendingTargets.some((target) => target.id === enemy.id) ? " target-valid" : ""}`}
                role={pendingTargets.some((target) => target.id === enemy.id) ? "button" : undefined}
                tabIndex={pendingTargets.some((target) => target.id === enemy.id) ? 0 : undefined}
                aria-label={pendingTargets.some((target) => target.id === enemy.id) ? `Selecionar ${enemy.name}` : undefined}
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
                {renderStatuses(enemy)}
                {renderCorvusResources(enemy)}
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
                className={`fighter${battle.activeId === ally.id ? " active" : ""}${ally.effects.some((effect) => effect.kind === "hidden") ? " hidden" : ""}${pendingTargets.some((target) => target.id === ally.id) ? " target-valid" : ""}`}
                role={pendingTargets.some((target) => target.id === ally.id) ? "button" : undefined}
                tabIndex={pendingTargets.some((target) => target.id === ally.id) ? 0 : undefined}
                aria-label={pendingTargets.some((target) => target.id === ally.id) ? `Selecionar ${ally.name}` : undefined}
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
                <small>{displayHp(ally.hp)}/{displayHp(ally.maxHp)} HP · {ally.pa} PA</small>
                {renderStatuses(ally)}
                {renderCorvusResources(ally)}
                {ally.passives.includes("setup-laboratorio") && (
                  <div className="fighter-resource">🧪 Frascos Extras {ally.extraFlasks}/3</div>
                )}
                <div className="combat-stats" aria-label={`Status de ${ally.name}`}>
                  {combatStats.map(({ key, label, percent }) => {
                    const base = ally.base[key];
                    const fieldBonus = key === "imagination"
                      && battle.fieldEffects.some((effect) => effect.kind === "sala-brincadeira")
                      ? 10
                      : 0;
                    const modifier = stat(ally, key) + fieldBonus - base;
                    return (
                      <span key={key} title={label}>
                        <small>{label}</small>
                        <b>{displayCombatStat(base, modifier, percent)}</b>
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
      <footer className="action-bar">
        {battle.phase === "ended" ? (
          <div className={`result${siegeRun ? " siege-result" : ""}`}>
            {siegeRun ? (
              <>
                <strong>
                  {battle.winner === "a"
                    ? siegeRun.ascension === 13 ? "Cerco concluído · Vitória!" : `Ascensão ${siegeRun.ascension} superada`
                    : `Sequência encerrada na Ascensão ${siegeRun.ascension}`}
                </strong>
                <span>{siegeRun.bossName}</span>
                {onContinueSiege && battle.winner === "a" ? (
                  <button className="primary" type="button" onClick={onContinueSiege}>
                    Avançar para Ascensão {siegeRun.ascension + 1} · próximo em 3s
                  </button>
                ) : (
                  <button className="primary" type="button" onClick={onExit}>
                    {battle.winner === "a" ? "Voltar ao Cerco" : "Escolher outra Ascensão"}
                  </button>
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
                <button className="primary" type="button" onClick={onExit}>
                  {isPvp ? "Voltar à sala" : "Voltar à equipe"}
                </button>
              </>
            )}
          </div>
        ) : (
          <>
            {isPvp && pvpError && <p className="pvp-error" role="alert">{pvpError}</p>}
            {isPvp && !canAct && active && (
              <p className="pvp-turn-wait" aria-live="polite">
                {isSpectator ? `Assistindo à ação de ${active.name}…` : `Aguardando a ação de ${active.name}…`}
              </p>
            )}
            {(!isPvp || canAct)
              && active?.side === playerSide
              && !automaticCorvusSummon
              && !active.passives.includes("sono-eterno")
              && !active.passives.includes("sono-eterno-chefe") ? (
              <>
                {pendingAttack ? (
                  pendingAttackTarget?.alive
                    && !pendingAttackTarget.effects.some((effect) => effect.kind === "hidden") ? (
                    <button
                      type="button"
                      onClick={() => applyAction(pendingAttack.abilityId, pendingAttack.targetId)}
                    >
                      Atacar {pendingAttackTarget.name} (ataque preparado)
                    </button>
                  ) : (
                    <>
                      <span>O alvo do ataque preparado não pode mais ser atingido.</span>
                      <button type="button" onClick={() => applyAction(null)}>Cancelar ataque preparado</button>
                    </>
                  )
                ) : !pendingTargetAbility && active.abilities.map((ability) => {
                  const belowHealthThreshold = ability.useBelowHealthFraction === undefined
                    || active.hp / active.maxHp < ability.useBelowHealthFraction;
                  const cooldownUntil = active.abilityReadyRounds[ability.id] ?? 0;
                  const onCooldown = cooldownUntil > battle.round;
                  const hasTarget = ability.target === "enemy" || ability.target === "ally" || ability.target === "any";
                  const source = activeCharacter?.abilities.find((entry) => entry.id === ability.id);
                  return (
                    <button
                      key={ability.id}
                      type="button"
                      disabled={!belowHealthThreshold || onCooldown}
                      title={source?.description ?? ability.description}
                      onClick={() => {
                        if (hasTarget) setPendingTargetAbilityId(ability.id);
                        else applyAction(ability.id, ability.target === "self" ? active.id : undefined);
                      }}
                    >
                      {ability.name}
                      <small>{onCooldown ? `Recarga: ${cooldownUntil - battle.round} rodada(s)` : `${ability.cost ?? 10} PA`}</small>
                    </button>
                  );
                })}
                {pendingTargetAbility && (
                  <div className="target-picker target-selection-only" role="group" aria-label={`Escolha o alvo para ${pendingTargetAbility.name}`}>
                    <strong>Escolha o alvo destacado: {pendingTargetAbility.name}</strong>
                    {pendingTargets.length === 0 && <span>Nenhum alvo válido disponível.</span>}
                    <button type="button" onClick={() => setPendingTargetAbilityId(null)}>Cancelar</button>
                  </div>
                )}
                {!pendingTargetAbility && <button type="button" onClick={() => applyAction(null)}>Passar turno</button>}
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
            {(!isPvp || canAct) && active?.side === playerSide && automaticCorvusSummon && (
              <p className="pending-abilities" aria-live="polite">
                {active.name} realizará sua ação automaticamente.
              </p>
            )}
            {(activePassives.length > 0 || copiedPassives.length > 0 || equipmentPassives.length > 0) && !pendingTargetAbility && (
              <div className="active-passives" aria-label={`Passivas de ${active?.name}`}>
                <strong>Passivas</strong>
                <ul>
                  {equipmentPassives.map((equipment) => (
                    <li key={equipment.id} title={equipment.passiveOrActive}>
                      <b>{equipment.mundaneName}</b>
                    </li>
                  ))}
                  {activePassives.map((passive) => (
                    <li key={passive.id} title={passive.description}>
                      <b>{passive.name}</b>
                    </li>
                  ))}
                  {copiedPassives.map((passive) => (
                    <li key={`copied-${passive!.id}`} title={passive!.description}>
                      <b>Copiada — {passive!.name}</b>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </footer>
    </section>
  );
}

export default App;
