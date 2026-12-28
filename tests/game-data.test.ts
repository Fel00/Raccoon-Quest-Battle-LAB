import { describe, expect, it } from "vitest";
import {
  companions,
  consumables,
  enemies,
  hats,
  battleEncounters,
  getDailyExpedition,
  pipVariations,
  siegeBosses,
  validateCatalog,
  weapons,
} from "../packages/game-data/src/index.js";

describe("game data catalog", () => {
  it("registers the documented top-level content counts", () => {
    expect(pipVariations).toHaveLength(6);
    expect(companions).toHaveLength(21);
    expect(weapons).toHaveLength(17);
    expect(hats).toHaveLength(30);
    expect(consumables).toHaveLength(18);
    expect(enemies).toHaveLength(63);
  });

  it("places the three new City enemies between the Mad Dog and Domestic Rabbit", () => {
    const madDogIndex = enemies.findIndex((enemy) => enemy.id === "cao-raivoso");
    const newEnemyIds = enemies.slice(madDogIndex + 1, madDogIndex + 4).map((enemy) => enemy.id);
    const rabbitIndex = enemies.findIndex((enemy) => enemy.id === "coelho-domestico");

    expect(newEnemyIds).toEqual([
      "camundongo-domestico",
      "gato-domestico-s",
      "gato-domestico-p",
    ]);
    expect(rabbitIndex).toBe(madDogIndex + 4);
    expect(enemies.slice(madDogIndex + 1, rabbitIndex)).toMatchObject([
      {
        race: "Rato",
        class: "Ladino",
        spriteId: "camundongo-domestico",
        stats: { hp: 280, attack: 64, imagination: 18, defense: 34, speed: 4 },
      },
      {
        race: "Gato",
        class: "Ladino",
        spriteId: "gato-domestico-s",
        stats: { hp: 350, attack: 70, imagination: 10, defense: 15, speed: 6 },
      },
      {
        race: "Gato",
        class: "Aventureiro",
        spriteId: "gato-domestico-p",
        stats: { hp: 550, attack: 90, imagination: 10, defense: 15, speed: 4 },
      },
    ]);
    expect(enemies.find((enemy) => enemy.id === "camundongo-domestico")?.transformation)
      .toMatchObject({
        name: "Rato Capanga",
        spriteId: "rato-capanga",
        spriteFolder: "enemies",
      });
  });

  it("adds a stronger enemy Corvus between the investor crow and the patriarch", () => {
    const playableCorvus = companions.find((character) => character.id === "corvus")!;
    const enemyCorvus = enemies.find((enemy) => enemy.id === "corvus-chefe")!;
    const investorIndex = enemies.findIndex((enemy) => enemy.id === "corvo-investidor");
    const corvusIndex = enemies.findIndex((enemy) => enemy.id === "corvus-chefe");
    const patriarchIndex = enemies.findIndex((enemy) => enemy.id === "castor-patriarca");
    const boostedStats = ["hp", "attack", "imagination", "defense", "speed"] as const;
    const mercantileEncounters = battleEncounters.filter((encounter) =>
      encounter.opponentIds.includes(enemyCorvus.id),
    );

    expect(enemyCorvus).toMatchObject({
      name: "Corvus, Príncipe Mercador",
      profile: playableCorvus.profile,
      spriteId: "corvus-chefe",
    });
    expect(enemyCorvus.abilities).toEqual(playableCorvus.abilities);
    expect(boostedStats.every((name) =>
      enemyCorvus.stats[name] > playableCorvus.stats[name],
    )).toBe(true);
    expect(corvusIndex).toBe(investorIndex + 1);
    expect(patriarchIndex).toBe(corvusIndex + 1);
    expect(mercantileEncounters.map((encounter) => encounter.id)).toEqual([
      "compahia-transportadora",
      "abrigo-do-cacador",
    ]);
    expect(battleEncounters.some((encounter) => encounter.opponentIds.includes("corvus"))).toBe(false);
  });

  it("keeps all documented siege bosses at 13 ascensions", () => {
    expect(siegeBosses).toHaveLength(5);
    expect(siegeBosses.every((boss) => boss.ascensions.length === 13)).toBe(true);
  });

  it("documents the False Prophet's updated siege ascensions", () => {
    const ascensions = siegeBosses.find((boss) => boss.id === "falso-profeta-siege")?.ascensions;

    expect(ascensions?.find(({ level }) => level === 1)?.description).toContain("Barreira do Destino");
    expect(ascensions?.find(({ level }) => level === 2)?.description).toContain("dois acúmulos de Prova");
    expect(ascensions?.find(({ level }) => level === 3)?.description).toContain("aumenta a Prova em 1");
    expect(ascensions?.find(({ level }) => level === 7)?.description).toContain("+20% de cura");
    expect(ascensions?.find(({ level }) => level === 9)?.description).toContain("+50% de dano");
  });

  it("adds the Lake Guardian's Tier 4 weapon without a class restriction", () => {
    expect(weapons.find(({ id }) => id === "tridente-mare-lago")).toMatchObject({
      number: 17,
      tier: 4,
      kind: "weapon",
      bannedFromPvP: true,
      stats: { attack: 25, imagination: 15, defense: 10 },
    });
    expect(weapons.find(({ id }) => id === "tridente-mare-lago")?.restrictions).toBeUndefined();
  });

  it("orders Tier 3 hats by Pip variation and enables Raider of Tombs only with its Fedora", () => {
    expect(hats.slice(13, 25).map(({ number, id, tier }) => ({ number, id, tier }))).toEqual([
      { number: 14, id: "boina-vovo", tier: 3 },
      { number: 15, id: "coroa-fast-food", tier: 3 },
      { number: 16, id: "fedora-rasgado", tier: 3 },
      { number: 17, id: "capacete-moto", tier: 3 },
      { number: 18, id: "gorro-la", tier: 3 },
      { number: 19, id: "trofeu-torneio", tier: 3 },
      { number: 20, id: "armacao-abajur", tier: 3 },
      { number: 21, id: "chapeu-fantasia", tier: 3 },
      { number: 22, id: "mascara-gas", tier: 3 },
      { number: 23, id: "mascara-caveira", tier: 3 },
      { number: 24, id: "cartola-magico", tier: 3 },
      { number: 25, id: "chapeu-aniversario", tier: 3 },
    ]);
    expect(hats.slice(25).map(({ number, tier }) => ({ number, tier }))).toEqual([
      { number: 26, tier: 4 },
      { number: 27, tier: 4 },
      { number: 28, tier: 4 },
      { number: 29, tier: 4 },
      { number: 30, tier: 4 },
    ]);
    expect(pipVariations.find(({ id }) => id === "pip-raider")).toMatchObject({
      class: "Aventureiro",
      stats: { hp: 600, attack: 50, imagination: 50, defense: 25, speed: 4 },
      enablingHatIds: ["fedora-rasgado"],
    });
    expect(hats.filter(({ enablesPipVariation }) => enablesPipVariation === "pip-raider")
      .map(({ id }) => id)).toEqual(["fedora-rasgado"]);
    expect(validateCatalog()).toEqual([]);
  });

  it("adds the Crocodile and Pig Brothers as area bosses in their zones", () => {
    const minibossIds = new Set([
      "crocodilo-esgoto",
      "porco-primogenito",
      "porco-meio",
      "porco-cacula",
    ]);
    expect(enemies.filter((enemy) => minibossIds.has(enemy.id))
      .map(({ id, chapter, boss, spriteId }) => ({ id, chapter, boss, spriteId })))
      .toEqual([
        { id: "crocodilo-esgoto", chapter: "Cidade", boss: "area", spriteId: undefined },
        { id: "porco-primogenito", chapter: "Fazenda", boss: "area", spriteId: undefined },
        { id: "porco-meio", chapter: "Fazenda", boss: "area", spriteId: undefined },
        { id: "porco-cacula", chapter: "Fazenda", boss: "area", spriteId: undefined },
      ]);
    expect(battleEncounters.find((encounter) => encounter.id === "crocodilo-do-esgoto")?.opponentIds)
      .toEqual(["crocodilo-esgoto"]);
    expect(battleEncounters.find((encounter) => encounter.id === "os-tres-porquinhos")?.opponentIds)
      .toEqual(["porco-primogenito", "porco-meio", "porco-cacula"]);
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
    expect(battleEncounters.find((encounter) => encounter.id === "tropa-dos-esquilos")?.opponentIds)
      .toContain("maple");
    expect(enemies.find((enemy) => enemy.id === "maple")).toMatchObject({
      name: "Maple",
      race: "Esquilo",
      boss: "area",
      spriteId: "maple",
    });
    expect(battleEncounters.find((encounter) => encounter.id === "fim-do-mundo")?.opponentIds)
      .toEqual(["morte", "guerra", "peste", "fome"]);
    expect(battleEncounters.find((encounter) => encounter.id === "pedido-do-lago")?.opponentIds)
      .toContain("guardia-lago");
    expect(battleEncounters.find((encounter) => encounter.id === "invasão ao galinheiro")?.opponentIds)
      .toContain("raposa-sorrateira");
  });

  it("orders encounters by Forest, City, Farm, and ends with the three demons", () => {
    expect(battleEncounters.map((encounter) => encounter.id)).toEqual([
      "trilha-dos-catadores",
      "sombras-no-dossel",
      "patrulha-da-floresta",
      "matilha-sanguinaria",
      "tropa-dos-esquilos",
      "travessia-do-rio",
      "compahia-transportadora",
      "escola-de-magia",
      "abrigo-do-cacador",
      "teste-de-coragem",
      "invasão-da-madeireira",
      "madeireira-patriarca",
      "sono-da-besta",
      "disputa-pelo-lixo",
      "conhecendo-submundo",
      "assalto-de-hazard",
      "revanche-dos-domesticos",
      "taverna-dos-ratos",
      "traicao-inesperada",
      "invasao-veterinaria",
      "tesouro-sob-a-cidade",
      "revolta-no-submundo",
      "crocodilo-do-esgoto",
      "defesa-do-petshop",
      "cerco-da-falesia",
      "chegada-na-fazenda",
      "fazenda-em-alerta",
      "invasão ao galinheiro",
      "infestacao-no-celeiro",
      "os-tres-porquinhos",
      "rebanho-do-profeta",
      "pedido-do-lago",
      "fogueira-da-colheita",
      "julgamento-do-profeta",
      "fim-do-mundo",
    ]);
    expect(battleEncounters.map((encounter) => encounter.chapter)).toEqual([
      ...Array.from({ length: 13 }, () => "Floresta"),
      ...Array.from({ length: 12 }, () => "Cidade"),
      ...Array.from({ length: 9 }, () => "Fazenda"),
      "Confronto final",
    ]);
  });

  it("adds seven rotating daily challenges and stable featured encounter modifiers", () => {
    const dates = Array.from({ length: 7 }, (_, weekday) => new Date(2026, 11, 6 + weekday));
    const expeditions = dates.map((date) => getDailyExpedition(date));
    const knownCombatantIds = new Set([
      ...pipVariations.map((character) => character.id),
      ...companions.map((character) => character.id),
      ...enemies.map((enemy) => enemy.id),
    ]);

    expect(expeditions.map((expedition) => expedition.dayName)).toEqual([
      "domingo",
      "segunda-feira",
      "terça-feira",
      "quarta-feira",
      "quinta-feira",
      "sexta-feira",
      "sábado",
    ]);
    expect(expeditions.every((expedition) =>
      expedition.challenges.length === 2
      && expedition.challenges.every((challenge) =>
        challenge.dailyChallenge
        && challenge.statusMultipliers
        && challenge.opponentIds.every((id) => knownCombatantIds.has(id)),
      )
      && expedition.featuredEncounters.length === 8
      && expedition.featuredEncounters.every((featured) =>
        battleEncounters.some((encounter) => encounter.id === featured.encounterId)
        && Object.keys(featured.multipliers).length >= 1
        && Object.keys(featured.multipliers).length <= 3
        && Object.values(featured.multipliers).every((multiplier) => multiplier >= 0.8 && multiplier <= 1.6),
      ),
    )).toBe(true);
    expect(getDailyExpedition(dates[0]).featuredEncounters).toEqual(expeditions[0].featuredEncounters);
  });

  it("features every catalog enemy and accepts optional scene art and music", () => {
    const encounteredEnemyIds = new Set(battleEncounters.flatMap((encounter) => encounter.opponentIds));

    expect(enemies.filter((enemy) => !encounteredEnemyIds.has(enemy.id)).map((enemy) => enemy.id)).toEqual([]);
    expect(battleEncounters.some((encounter) => Boolean(encounter.background))).toBe(true);
    expect(battleEncounters.find((encounter) => encounter.id === "madeireira-patriarca")?.music)
      .toBe("O Castor Patriarca.mp3");
    expect(siegeBosses[0].ascensions[8]?.description).not.toContain("Sangramento");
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

  it("buffs the guard dog for the farm chapter", () => {
    const guardDog = enemies.find((enemy) => enemy.id === "cao-guarda");

    expect(guardDog?.stats).toMatchObject({
      hp: 800,
      attack: 55,
      defense: 55,
      speed: 4,
    });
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
      .toContain("Ao receber dano, a Besta tem 50% de chance de invocar uma manifestação onírica; podem existir até duas");
    expect(siegeBeast?.ascensions.find((ascension) => ascension.level === 10)?.description)
      .toContain("dura 6 turnos e tem 750 de Vida");
  });

  it("lists Corvus and Melora's summons in their character details", () => {
    const corvus = companions.find((character) => character.id === "corvus");
    const melora = companions.find((character) => character.id === "melora");

    expect(corvus?.summons?.map((summon) => summon.name)).toEqual([
      "Gerente Alado",
      "Contador Aviano",
    ]);
    expect(corvus?.summons?.map((summon) => summon.spriteFolder)).toEqual(["enemies", "enemies"]);
    expect(melora?.summons?.map((summon) => summon.name)).toEqual([
      "Colmeia Real",
      "Enxame de Operários",
      "Enxame de Zangões",
    ]);
    expect(melora?.summons?.map((summon) => summon.summonAbilityId))
      .toEqual(["conjurar-colmeia", "conjurar-colmeia", "conjurar-colmeia"]);
  });
});
