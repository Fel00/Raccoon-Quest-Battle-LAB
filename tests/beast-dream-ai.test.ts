import { describe, expect, it } from "vitest";
import {
  chooseEnemyAction,
  createBattle,
  startRound,
  type CombatantState,
} from "../packages/combat-engine/src/index.js";

function createBeastBattle(passiveId: string, summonPresent: boolean) {
  const isHeroBeast = passiveId === "sono-eterno";
  const beastId = isHeroBeast ? "besta" : "besta-chefe";
  const summonAbilityId = isHeroBeast ? "manifestar-sonho" : "manifestar-sonho-chefe";
  const dreamSummon: CombatantState["abilities"][number] = {
    id: summonAbilityId,
    name: "Manifestar Sonho",
    target: "self",
    summon: {
      templates: [{
        id: "dream-besta",
        spriteId: "dream-besta",
        name: "Besta do Sonho",
        side: "b",
        combatClass: "Aventureiro",
        maxHp: 200,
        attack: 0,
        imagination: 80,
        defense: 30,
        speed: 3,
      }],
      maxAlive: 1,
      teamMaxAlive: 1,
      durationTurns: 2,
    },
  };
  const state = startRound(createBattle({
    seed: 1,
    combatants: [
      {
        id: "hero",
        name: "Herói",
        side: "a",
        maxHp: 1000,
        attack: 10,
        imagination: 10,
        defense: 0,
        speed: 1,
      },
      {
        id: beastId,
        spriteId: beastId,
        name: "A Besta",
        side: "b",
        maxHp: 1966,
        attack: 166,
        imagination: 0,
        defense: 50,
        speed: 6,
        passives: [passiveId],
        abilities: [
          dreamSummon,
          {
            id: "abocanhar-chefe",
            name: "Abocanhar",
            target: "enemy",
            power: "physical",
            multiplier: 3,
          },
        ],
      },
      ...(summonPresent ? [{
        id: "ally-dream",
        spriteId: "dream-besta",
        name: "Besta do Sonho",
        side: "b" as const,
        maxHp: 200,
        attack: 0,
        imagination: 80,
        defense: 30,
        speed: 3,
      }] : []),
    ],
  }));
  const beast = state.combatants.find((combatant) => combatant.id === beastId)!;
  beast.pa = 20;
  state.queue = [beast.id];
  state.queueIndex = 0;
  state.activeId = beast.id;
  return { state, beast };
}

describe("Besta dream summon AI", () => {
  it.each(["sono-eterno", "sono-eterno-chefe"])(
    "%s summons the dream beast before attacking when none is alive on its side",
    (passiveId) => {
      const { state, beast } = createBeastBattle(passiveId, false);

      expect(chooseEnemyAction(state, beast)).toMatchObject({
        kind: "ability",
        abilityId: passiveId === "sono-eterno" ? "manifestar-sonho" : "manifestar-sonho-chefe",
        targetId: beast.id,
      });
    },
  );

  it.each(["sono-eterno", "sono-eterno-chefe"])(
    "%s does not summon again when an allied dream beast is already alive",
    (passiveId) => {
      const { state, beast } = createBeastBattle(passiveId, true);

      expect(chooseEnemyAction(state, beast).abilityId).toBe("abocanhar-chefe");
    },
  );
});
