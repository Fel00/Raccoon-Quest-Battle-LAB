import type { SiegeBoss } from "./types.js";

export const siegeBosses: SiegeBoss[] = [
  {
    id: "castor-patriarca", name: "O Castor Patriarca",
    ascensions: Array.from({ length: 13 }, (_, index) => ({ level: index + 1, description: `Ascensão ${index + 1} do Castor Patriarca` })),
    rewards: [
      { ascension: 6, kind: "equipment", itemId: "elmo-rei-castor", description: "Elmo do Rei Castor" },
      { ascension: 13, kind: "equipment", itemId: "machado-desmatador", description: "Machado do Desmatador" },
    ],
  },
  {
    id: "besta-siege", name: "A Besta",
    ascensions: Array.from({ length: 13 }, (_, index) => ({ level: index + 1, description: `Ascensão ${index + 1} da Besta` })),
    rewards: [
      { ascension: 4, kind: "companion", itemId: "besta", description: "A Besta jogável" },
      { ascension: 7, kind: "equipment", itemId: "pele-besta", description: "Pele da Fera Imortal" },
      { ascension: 13, kind: "visual", description: "Besta Corrompida pela Seita" },
    ],
  },
  {
    id: "rei-rato-siege", name: "O Rei Rato",
    ascensions: Array.from({ length: 13 }, (_, index) => ({ level: index + 1, description: `Ascensão ${index + 1} do Rei Rato` })),
    rewards: [
      { ascension: 6, kind: "equipment", itemId: "capa-submundo", description: "Capa do Submundo" },
      { ascension: 13, kind: "visual", description: "Rei Rato – Regente da Sujeira Dourada" },
    ],
  },
  {
    id: "serpente-siege", name: "A Serpente",
    ascensions: Array.from({ length: 13 }, (_, index) => ({ level: index + 1, description: `Ascensão ${index + 1} da Serpente` })),
    rewards: [
      { ascension: 5, kind: "companion", itemId: "serpente", description: "A Serpente jogável" },
      { ascension: 8, kind: "equipment", itemId: "olhos-serpente", description: "Olhos da Serpente" },
      { ascension: 13, kind: "visual", description: "Serpente – Forma Anciã" },
    ],
  },
  {
    id: "falso-profeta-siege", name: "O Falso Profeta",
    ascensions: Array.from({ length: 13 }, (_, index) => ({ level: index + 1, description: `Ascensão ${index + 1} do Falso Profeta` })),
    rewards: [
      { ascension: 4, kind: "companion", itemId: "falso-profeta", description: "O Falso Profeta jogável" },
      { ascension: 8, kind: "equipment", itemId: "manto-arauto", description: "Manto do Arauto" },
      { ascension: 13, kind: "visual", description: "Falso Profeta – O Juízo Final" },
    ],
  },
];
