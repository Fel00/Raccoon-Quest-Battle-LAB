import { describe, expect, it } from "vitest";
import {
  companions,
  consumables,
  enemies,
  hats,
  battleEncounters,
  pipVariations,
  siegeBosses,
  validateCatalog,
  weapons,
} from "../packages/game-data/src/index.js";

describe("game data catalog", () => {
  it("registers the documented top-level content counts", () => {
    expect(pipVariations).toHaveLength(5);
    expect(companions).toHaveLength(21);
    expect(weapons).toHaveLength(16);
    expect(hats).toHaveLength(25);
    expect(consumables).toHaveLength(18);
    expect(enemies).toHaveLength(48);
  });

  it("keeps all documented siege bosses at 13 ascensions", () => {
    expect(siegeBosses).toHaveLength(5);
    expect(siegeBosses.every((boss) => boss.ascensions.length === 13)).toBe(true);
  });

  it("defines the five siege bosses, their combat rosters, and concrete cumulative modifiers", () => {
    const knownCombatantIds = new Set([
      ...pipVariations.map((character) => character.id),
      ...companions.map((character) => character.id),
      ...enemies.map((enemy) => enemy.id),
    ]);

    expect(siegeBosses.map((boss) => boss.combatantId)).toEqual([
      "castor-patriarca",
      "besta-chefe",
      "rei-rato-chefe",
      "serpente-chefe",
      "falso-profeta-fazenda",
    ]);
    expect(siegeBosses.every((boss) =>
      boss.opponentIds.includes(boss.combatantId)
      && boss.opponentIds.every((id) => knownCombatantIds.has(id))
      && Boolean(boss.background)
      && Boolean(boss.music)
      && boss.ascensions.every((ascension) =>
        ascension.description.length > 5
        && !ascension.description.includes(`Ascensão ${ascension.level} do`),
      ),
    )).toBe(true);
  });

  it("defines encounters using known combatants and supports larger enemy groups", () => {
    const knownCombatantIds = new Set([
      ...pipVariations.map((character) => character.id),
      ...companions.map((character) => character.id),
      ...enemies.map((enemy) => enemy.id),
    ]);

    expect(battleEncounters.length).toBeGreaterThanOrEqual(6);
    expect(battleEncounters.every((encounter) =>
      encounter.opponentIds.length > 0
      && encounter.opponentIds.every((id) => knownCombatantIds.has(id)),
    )).toBe(true);
    expect(battleEncounters.some((encounter) => encounter.opponentIds.length > 4)).toBe(true);
    expect(battleEncounters.some((encounter) => encounter.difficulty === "Lendário")).toBe(true);
  });

  it("orders encounters by Forest, City, Farm, and ends with the three demons", () => {
    expect(battleEncounters.map((encounter) => encounter.id)).toEqual([
      "trilha-dos-catadores",
      "sombras-no-dossel",
      "patrulha-da-floresta",
      "matilha-sanguinaria",
      "madeireira-patriarca",
      "sono-da-besta",
      "disputa-pelo-lixo",
      "submundo-do-rei-rato",
      "marcas-na-cidade",
      "defesa-do-petshop",
      "revolta-no-submundo",
      "fazenda-em-alerta",
      "reproducao-no-celeiro",
      "infestacao-no-celeiro",
      "rebanho-do-profeta",
      "julgamento-da-fazenda",
      "julgamento-do-profeta",
      "fim-do-mundo",
    ]);
  });

  it("features every catalog enemy and accepts optional scene art and music", () => {
    const encounteredEnemyIds = new Set(battleEncounters.flatMap((encounter) => encounter.opponentIds));

    expect(enemies.filter((enemy) => !encounteredEnemyIds.has(enemy.id)).map((enemy) => enemy.id)).toEqual([]);
    expect(battleEncounters.some((encounter) => Boolean(encounter.background))).toBe(true);
    expect(battleEncounters.find((encounter) => encounter.id === "madeireira-patriarca")?.music)
      .toBe("O Castor Patriarca.mp3");
  });

  it("has no duplicate ids or missing equipment and Pip references", () => {
    const issues = validateCatalog();
    expect(issues.filter((issue) => issue.code === "missing-reference")).toEqual([]);
    expect(issues.filter((issue) => issue.code === "invalid-data")).toEqual([]);
  });

  it("includes the complete reference descriptions for key character abilities", () => {
    const pip = pipVariations.find((item) => item.id === "pip-old-sage");
    const harold = companions.find((item) => item.id === "harold");
    const falseProphet = companions.find((item) => item.id === "falso-profeta");

    expect(pip?.abilities.find((item) => item.id === "explosao-instavel")?.description).toContain("Atordoado");
    expect(harold?.abilities.find((item) => item.id === "trovao")?.description).toContain("10 PA");
    expect(falseProphet?.abilities.find((item) => item.id === "profecia-inevitavel")?.description).toContain("13 acúmulos");
  });

  it("defines the beaver damage-threshold passives", () => {
    const sawyer = enemies.find((enemy) => enemy.id === "castor-serrador");
    const engineer = enemies.find((enemy) => enemy.id === "castor-engenheiro");

    expect(sawyer?.abilities.find((item) => item.id === "casca-resistente")?.kind).toBe("passive");
    expect(engineer?.abilities.find((item) => item.id === "estrutura-reforcada")?.kind).toBe("passive");
  });

  it("adds Corvus with his resource-management abilities and market-crown passive", () => {
    const corvus = companions.find((character) => character.id === "corvus");

    expect(corvus).toMatchObject({
      race: "Corvo",
      class: "Aventureiro",
      stats: { hp: 400, attack: 30, imagination: 55, defense: 30, speed: 3 },
    });
    expect(corvus?.abilities.map((ability) => ability.id)).toEqual([
      "lanca-da-oferta",
      "braco-da-demanda",
      "contratacao",
      "asa-invisivel-mercado",
    ]);
    const marketCrown = corvus?.abilities.find((ability) => ability.id === "asa-invisivel-mercado");
    expect(marketCrown?.kind).toBe("passive");
    expect(marketCrown?.description).toContain("100 de cada");
  });

  it("adds Bartholomew as a selectable companion with the Justiceiro transformation on his page", () => {
    const barth = companions.find((character) => character.id === "bartholomew");
    const barthIndex = companions.findIndex((character) => character.id === "bartholomew");

    expect(barth).toMatchObject({
      name: "Bartholomew",
      class: "Bardo",
      transformation: {
        name: "Justiceiro da Noite",
        class: "Ladino",
        spriteId: "justiceiro",
        stats: { hp: 500, attack: 30, imagination: 30, defense: 30, speed: 5 },
      },
    });
    expect(barth?.transformation?.abilities.map((ability) => ability.id)).toEqual([
      "golpe-cruzado",
      "investida-da-noite",
      "golpe-final",
      "o-medo-que-impoe",
    ]);
    expect(companions[barthIndex - 1]?.id).toBe("oswaldo");
    expect(companions[barthIndex + 1]?.id).toBe("bass");
  });

  it("adds the Besta do Sonho summon to Besta's selectable details", () => {
    const beast = companions.find((character) => character.id === "besta");

    expect(beast?.abilities[0]).toMatchObject({
      id: "manifestar-sonho",
      name: "Manifestar Sonho",
    });
    expect(beast?.summon).toMatchObject({
      name: "Besta do Sonho",
      spriteId: "dream-besta",
      class: "Aventureiro",
      stats: { hp: 200, attack: 0, imagination: 80, defense: 30, speed: 3 },
    });
    expect(beast?.summon?.abilities.map((ability) => ability.name)).toEqual([
      "Lâmina do Pesadelo",
      "Abraço Onírico",
    ]);

    const siegeBeast = siegeBosses.find((boss) => boss.id === "besta-siege");
    expect(siegeBeast?.ascensions.find((ascension) => ascension.level === 3)?.description)
      .toContain("50% de chance de invocar uma manifestação onírica");
    expect(siegeBeast?.ascensions.find((ascension) => ascension.level === 10)?.description)
      .toContain("dura 6 turnos e tem 750 de Vida");
  });
});
