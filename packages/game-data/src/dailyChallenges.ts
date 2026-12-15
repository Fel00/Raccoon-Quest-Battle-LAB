import { battleEncounters } from "./encounters.js";
import type { BattleEncounter, DailyExpedition, EncounterStatMultipliers } from "./types.js";

const dayNames = [
  "domingo",
  "segunda-feira",
  "terça-feira",
  "quarta-feira",
  "quinta-feira",
  "sexta-feira",
  "sábado",
];

const dailyChallenges: BattleEncounter[] = [
  {
    id: "desafio-diario-domingo",
    title: "Silêncio no Celeiro",
    difficulty: "Chefe",
    description: "Um Cenário inusitado acaba de ocorrer!",
    opponentIds: ["rei-rato", "bass", "skunk", "gamba-nebuloso", "coelho-instavel", "rato-celeiro", "rato-celeiro", "gato-celeiro"],
    chapter: "Fazenda",
    background: "farm2.png",
    music: "Epic imaginary Ballad (Rat King).mp3",
    statusMultipliers: { hp: 1.55, defense: 1.15 },
    dailyChallenge: true,
  },
  {
    id: "desafio-diario-segunda",
    title: "Turno Extra na Madeireira",
    difficulty: "Chefe",
    description: "Um Cenário inusitado acaba de ocorrer!",
    opponentIds: ["castor-patriarca", "castor-serrador", "sapo-peculiar", "cao-raivoso", "guerra", "peste"],
    chapter: "Floresta",
    background: "madereira1.png",
    music: "O Castor Patriarca.mp3",
    statusMultipliers: { hp: 1.5, attack: 1.8 },
    dailyChallenge: true,
  },
  {
    id: "desafio-diario-terca",
    title: "Rastros de sangue na Floresta",
    difficulty: "Chefe",
    description: "Um Cenário inusitado acaba de ocorrer!",
    opponentIds: ["besta-chefe", "sophie", "henrietta", "hazard-chefe", "lobo-cinzento", "morcego-vampiro"],
    chapter: "Floresta",
    background: "forestriver.png",
    music: "Raccoon Quest (The Beast).mp3",
    statusMultipliers: { attack: 1.8 },
    dailyChallenge: true,
  },
  {
    id: "desafio-diario-quarta",
    title: "Apagão no Submundo",
    difficulty: "Avançado",
    description: "Um Cenário inusitado acaba de ocorrer!",
    opponentIds: ["chirp", "chirp", "bartholomew", "toby", "louise", "touro-furioso"],
    chapter: "Cidade",
    background: "sewer2.png",
    music: "Epic imaginary Ballad.mp3",
    statusMultipliers: { speed: 2 },
    dailyChallenge: true,
  },
  {
    id: "desafio-diario-quinta",
    title: "A Marca que Não Dorme",
    difficulty: "Chefe",
    description: "Um Cenário inusitado acaba de ocorrer!",
    opponentIds: ["serpente-chefe", "serpente-chefe", "oliver", "cao-marcado", "coelho-marcado", "porco-obeso"],
    chapter: "Cidade",
    background: "city_doc.png",
    music: "Raccoon Quest (The Serpent).mp3",
    statusMultipliers: { imagination: 2.25 },
    dailyChallenge: true,
  },
  {
    id: "desafio-diario-sexta",
    title: "A Última Colheita",
    difficulty: "Chefe",
    description: "Um Cenário inusitado acaba de ocorrer!",
    opponentIds: ["falso-profeta-fazenda", "corvus-chefe", "cervo-guardiao", "cao-guarda", "morte", "fome"],
    chapter: "Fazenda",
    background: "vulcan1.png",
    music: "Raccoon Quest (The False Prophet).mp3",
    statusMultipliers: { hp: 1.3, attack: 1.3 },
    dailyChallenge: true,
  },
  {
    id: "desafio-diario-sabado",
    title: "Disputa no café",
    difficulty: "Avançado",
    description: "Um Cenário inusitado acaba de ocorrer!",
    opponentIds: ["rufus", "clare", "acolita-leite", "cao-guarda", "cao-guarda", "harold", "sapo-peculiar", "corvo-cobrador"],
    chapter: "Cidade",
    background: "city_cafe.png",
    music: "Raccoon Quest (The Serpent).mp3",
    statusMultipliers: { speed: 1.2, attack: 1.6 },
    dailyChallenge: true,
  },
];

const featuredStats = ["hp", "attack", "imagination", "defense", "speed"] as const;
const featuredEncounterCount = 10;

function dateHash(date: Date): number {
  const dateKey = `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
  let hash = 0;
  for (const character of dateKey) hash = (hash * 31 + character.charCodeAt(0)) | 0;
  return hash >>> 0;
}

function challengeForDay(challengeIndex: number, activeWeekday: number): BattleEncounter {
  const challenge = dailyChallenges[challengeIndex];
  if (!challenge) throw new Error(`Missing daily challenge at index ${challengeIndex}.`);

  const dailyIntensity = 0.8 + (activeWeekday / (dayNames.length - 1)) * 0.4;
  const statusMultipliers = Object.fromEntries(
    Object.entries(challenge.statusMultipliers ?? {}).map(([stat, multiplier]) => [
      stat,
      Math.round((1 + (multiplier - 1) * dailyIntensity) * 100) / 100,
    ]),
  ) as EncounterStatMultipliers;

  return { ...challenge, statusMultipliers };
}

export function getDailyExpedition(date: Date): DailyExpedition {
  const weekday = date.getDay();
  const hash = dateHash(date);
  const previousWeekday = (weekday + dayNames.length - 1) % dayNames.length;
  const challenges = [
    challengeForDay(previousWeekday, weekday),
    challengeForDay(weekday, weekday),
  ];
  let random = hash;
  const selectedIndexes = new Set<number>();
  const featuredEncounters: DailyExpedition["featuredEncounters"] = [];
  while (featuredEncounters.length < featuredEncounterCount) {
    random = (random * 1664525 + 1013904223) >>> 0;
    let encounterIndex = random % battleEncounters.length;
    while (selectedIndexes.has(encounterIndex)) {
      encounterIndex = (encounterIndex + 1) % battleEncounters.length;
    }
    selectedIndexes.add(encounterIndex);

    random = (random * 1664525 + 1013904223) >>> 0;
    const modifierCount = 1 + random % 3;
    const multipliers: EncounterStatMultipliers = {};
    while (Object.keys(multipliers).length < modifierCount) {
      random = (random * 1664525 + 1013904223) >>> 0;
      const stat = featuredStats[random % featuredStats.length];
      if (multipliers[stat] !== undefined) continue;
      random = (random * 1664525 + 1013904223) >>> 0;
      const multiplierRoll = random % 8;
      multipliers[stat] = multiplierRoll < 2
        ? 0.8 + multiplierRoll / 10
        : 1 + (multiplierRoll - 1) / 10;
    }
    const encounter = battleEncounters[encounterIndex];
    if (!encounter) throw new Error(`Missing daily featured encounter at index ${encounterIndex}.`);
    featuredEncounters.push({
      encounterId: encounter.id,
      multipliers,
    });
  }

  return {
    dayName: dayNames[weekday],
    challenges,
    featuredEncounters,
  };
}
