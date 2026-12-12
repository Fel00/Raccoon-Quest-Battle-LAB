import {
  companions,
  hats,
  pipVariations,
  weapons,
  type CharacterRecord,
  type Equipment,
} from "@raccoon/game-data";
import { resolveTeam, type ResolvedTeam, type TeamSelection } from "@raccoon/game-rules";
import { toCombatAbility, toEquipmentCombatAbility } from "./catalogAdapter.js";
import type {
  AbilityDef,
  CombatantSetup,
  CombatantTransformationSetup,
  SideId,
} from "./types.js";

function findCharacter(id: string): CharacterRecord | undefined {
  return [...pipVariations, ...companions].find((character) => character.id === id);
}

function equipmentHasPassive(equipment: Equipment): boolean {
  return /^passiva\b/i.test(equipment.passiveOrActive);
}

function equipmentPassiveId(equipmentId: string): string {
  return `equipment-${equipmentId}`;
}

export function transformationSetup(character: CharacterRecord): CombatantTransformationSetup | undefined {
  const transformation = character.transformation;
  if (!transformation) return undefined;
  return {
    name: transformation.name,
    spriteId: transformation.spriteId,
    combatClass: transformation.class,
    maxHpDelta: transformation.stats.hp - character.stats.hp,
    statDeltas: {
      attack: transformation.stats.attack - character.stats.attack,
      imagination: transformation.stats.imagination - character.stats.imagination,
      defense: transformation.stats.defense - character.stats.defense,
      speed: transformation.stats.speed - character.stats.speed,
      precision: (transformation.stats.precision ?? 100) - (character.stats.precision ?? 100),
      critRate: (transformation.stats.critRate ?? 10) - (character.stats.critRate ?? 10),
    },
    abilities: transformation.abilities.flatMap((ability) => {
      const combatAbility = toCombatAbility(ability);
      return combatAbility ? [combatAbility] : [];
    }),
    passives: transformation.abilities
      .filter((ability) => ability.kind === "passive")
      .map((ability) => ability.id),
  };
}

export function corvusHiringSummon(side: SideId): NonNullable<AbilityDef["summon"]> {
  return {
    templates: [
      {
        id: "gerente",
        spriteId: "gerente",
        spriteFolder: "enemies",
        name: "Gerente Alado",
        side,
        maxHp: 150,
        attack: 0,
        imagination: 0,
        defense: 0,
        speed: 5,
        passives: ["corvus-automatic-summon", "corvus-manager"],
      },
      {
        id: "contador",
        spriteId: "contador",
        spriteFolder: "enemies",
        name: "Contador Aviano",
        side,
        maxHp: 150,
        attack: 0,
        imagination: 0,
        defense: 0,
        speed: 5,
        passives: ["corvus-automatic-summon", "corvus-counter"],
      },
    ],
    count: 2,
    maxAlive: 4,
    maxAlivePerTemplate: 2,
    summonEachTemplate: true,
  };
}

export function dreamBeastSummon(side: SideId): NonNullable<AbilityDef["summon"]> {
  const dreamBeast = findCharacter("besta")?.summon;
  if (!dreamBeast) throw new Error("Missing summon data in game catalog: Besta do Sonho");
  const abilities = dreamBeast.abilities.flatMap((ability) => {
    const combatAbility = toCombatAbility(ability);
    return combatAbility ? [combatAbility] : [];
  });
  return {
    templates: [{
      id: dreamBeast.spriteId,
      spriteId: dreamBeast.spriteId,
      name: dreamBeast.name,
      side,
      combatClass: dreamBeast.class,
      maxHp: dreamBeast.stats.hp,
      attack: dreamBeast.stats.attack,
      imagination: dreamBeast.stats.imagination,
      defense: dreamBeast.stats.defense,
      speed: dreamBeast.stats.speed,
      precision: dreamBeast.stats.precision,
      critRate: dreamBeast.stats.critRate,
      abilities,
    }],
    maxAlive: 1,
    teamMaxAlive: 1,
    durationTurns: 2,
  };
}

export function buildPlayerCombatant(
  member: ResolvedTeam["members"][number],
  side: SideId,
  id = member.characterId,
): CombatantSetup {
  const character = findCharacter(member.characterId);
  const characterPassives = character?.abilities
    .filter((ability) => ability.kind === "passive")
    .map((ability) => ability.id) ?? [];
  const equippedWeapon = member.weaponId
    ? weapons.find((weapon) => weapon.id === member.weaponId)
    : undefined;
  const equippedHat = member.hatId
    ? hats.find((hat) => hat.id === member.hatId)
    : undefined;
  if (member.weaponId && !equippedWeapon) {
    throw new Error(`Unknown equipped weapon: ${member.weaponId}`);
  }
  if (member.hatId && !equippedHat) {
    throw new Error(`Unknown equipped hat: ${member.hatId}`);
  }
  const equippedItems = [equippedWeapon, equippedHat]
    .filter((equipment): equipment is Equipment => equipment !== undefined);
  const equipmentPassives = equippedItems
    .filter(equipmentHasPassive)
    .map((equipment) => equipmentPassiveId(equipment.id));
  const passives = [...characterPassives, ...equipmentPassives];
  const isPip = member.characterId.startsWith("pip-");
  const abilities = character?.abilities.flatMap((ability) => {
    const combatAbility = toCombatAbility(ability);
    if (!combatAbility) return [];
    if (ability.id === "contratacao") combatAbility.summon = corvusHiringSummon(side);
    if (ability.id === "manifestar-sonho") combatAbility.summon = dreamBeastSummon(side);
    if (isPip && member.hatId === "boina-vovo" && ability.id === "mochila-suprimentos") {
      combatAbility.heal = { stat: "imagination", multiplier: 2 };
      combatAbility.effects = [
        ...(combatAbility.effects?.map((effect) =>
          effect.kind === "stat" ? { ...effect, amount: 30 } : effect,
        ) ?? []),
        { kind: "stat", stat: "critRate", amount: 20, turns: 2 },
      ];
    }
    return [combatAbility];
  }) ?? [];
  const weaponAbility = equippedWeapon
    ? toEquipmentCombatAbility(equippedWeapon.id, equippedWeapon.passiveOrActive)
    : null;
  if (equippedWeapon?.passiveOrActive.startsWith("Ativa") && !weaponAbility) {
    throw new Error(`Missing combat ability mapping for equipped weapon: ${equippedWeapon.id}`);
  }
  if (weaponAbility) abilities.push(weaponAbility);
  return {
    id,
    spriteId: member.characterId,
    spriteFolder: "characters",
    name: member.characterName,
    side,
    combatClass: member.class,
    maxHp: member.stats.hp,
    attack: member.stats.attack,
    imagination: member.stats.imagination,
    defense: member.stats.defense,
    speed: member.stats.speed,
    precision: 100,
    critRate: 10,
    abilities,
    passives,
    transformation: character ? transformationSetup(character) : undefined,
    rigido: characterPassives.includes("rigido"),
    extraFlasks: characterPassives.includes("setup-laboratorio") ? 2 : 0,
    surviveLethalOnce: member.hatId === "coroa-fast-food",
  };
}

export function buildTeamCombatants(
  team: TeamSelection,
  side: SideId,
  idPrefix: string,
): CombatantSetup[] {
  const resolved = resolveTeam(team);
  if (!resolved) throw new Error("Cannot build combatants from an invalid team.");
  return resolved.members.map((member, index) =>
    buildPlayerCombatant(member, side, `${idPrefix}-${index + 1}-${member.characterId}`),
  );
}
