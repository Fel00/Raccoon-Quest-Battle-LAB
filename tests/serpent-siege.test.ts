import { describe, expect, it } from "vitest";
import { buildSiegeCombatants } from "../apps/web/src/App.js";
import { applyAction, createBattle } from "../packages/combat-engine/src/index.js";
import { enemies, siegeBosses } from "../packages/game-data/src/index.js";

const serpentSiege = siegeBosses.find((boss) => boss.id === "serpente-siege")!;
const serpentRecord = enemies.find((enemy) => enemy.id === "serpente-chefe")!;
const crocodileRecord = enemies.find((enemy) => enemy.id === "crocodilo-esgoto")!;

function combatantBySprite(
  combatants: ReturnType<typeof buildSiegeCombatants>,
  spriteId: string,
) {
  const combatant = combatants.find((candidate) => candidate.spriteId === spriteId);
  if (!combatant) throw new Error(`Missing siege combatant: ${spriteId}`);
  return combatant;
}

function crocodileDamageAt(ascension: number): number {
  const siegeCombatants = buildSiegeCombatants(serpentSiege, ascension, new Set());
  const target = {
    id: "player",
    name: "Player",
    side: "a" as const,
    maxHp: 2000,
    attack: 10,
    imagination: 10,
    defense: 0,
    speed: 1,
    precision: 100,
    critRate: 0,
  };
  const state = createBattle({
    seed: 1,
    combatants: [target, ...siegeCombatants],
  });
  const crocodile = state.combatants.find((combatant) => combatant.spriteId === "crocodilo-esgoto")!;
  const player = state.combatants.find((combatant) => combatant.id === target.id)!;
  crocodile.pa = 10;
  state.activeId = crocodile.id;
  state.queue = [crocodile.id];
  state.queueIndex = 0;
  const hpBefore = player.hp;

  applyAction(state, {
    combatantId: crocodile.id,
    kind: "ability",
    abilityId: "golpe-de-cauda-crocodilo",
  });

  return hpBefore - player.hp;
}

describe("Serpent siege ascensions", () => {
  it("uses a marked Crocodile without bonus health and applies the new A3, A4, and A9 effects", () => {
    const ascensionNine = buildSiegeCombatants(serpentSiege, 9, new Set());
    const ascensionOne = buildSiegeCombatants(serpentSiege, 1, new Set());
    const ascensionThree = buildSiegeCombatants(serpentSiege, 3, new Set());
    const ascensionFour = buildSiegeCombatants(serpentSiege, 4, new Set());

    const crocodileAtNine = combatantBySprite(ascensionNine, "crocodilo-esgoto");
    const crocodileAtOne = combatantBySprite(ascensionOne, "crocodilo-esgoto");
    const serpentAtOne = combatantBySprite(ascensionOne, "serpente-chefe");
    const serpentAtThree = combatantBySprite(ascensionThree, "serpente-chefe");
    const serpentAtFour = combatantBySprite(ascensionFour, "serpente-chefe");
    const crocodileAtFour = combatantBySprite(ascensionFour, "crocodilo-esgoto");

    expect(ascensionNine.some((combatant) => combatant.spriteId === "porco-obeso")).toBe(false);
    expect(ascensionNine.filter((combatant) => combatant.spriteId === "cao-marcado")).toHaveLength(1);
    expect(crocodileAtOne.maxHp).toBe(crocodileRecord.stats.hp);
    expect(crocodileAtOne.startingEffects).toContainEqual(expect.objectContaining({ kind: "serpent-mark" }));
    expect(crocodileAtOne.passives).not.toContain("siege-serpent-croc-pa-on-hit");
    expect(crocodileAtOne.passives).not.toContain("siege-serpent-croc-damage");
    expect(crocodileAtNine.maxHp).toBe(crocodileRecord.stats.hp);
    expect(crocodileAtNine.passives).toContain("siege-serpent-croc-pa-on-hit");
    expect(crocodileAtNine.passives).toContain("siege-serpent-croc-damage");
    expect(combatantBySprite(ascensionOne, "serpente-chefe").maxHp).toBe(serpentRecord.stats.hp);
    expect(serpentAtThree.abilities.find((ability) => ability.id === "condenacao-chefe")?.multiplier)
      .toBe(serpentAtOne.abilities.find((ability) => ability.id === "condenacao-chefe")?.multiplier);
    expect(serpentAtFour.maxHp).toBe(serpentRecord.stats.hp * 2);
    expect(crocodileAtFour.maxHp).toBe(crocodileRecord.stats.hp);
  });

  it("keeps A6's 30% mark retention at A13 without adding a 70% passive", () => {
    const serpentAtThirteen = combatantBySprite(
      buildSiegeCombatants(serpentSiege, 13, new Set()),
      "serpente-chefe",
    );

    expect(serpentAtThirteen.passives).toContain("siege-serpent-mark-retention-30");
    expect(serpentAtThirteen.passives).not.toContain("siege-serpent-mark-retention");
  });

  it("grants the Serpent 3 PA once per successful Crocodile attack at A3", () => {
    const siegeCombatants = buildSiegeCombatants(serpentSiege, 3, new Set());
    const state = createBattle({
      seed: 3,
      combatants: [
        {
          id: "player",
          name: "Player",
          side: "a",
          maxHp: 2000,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
          precision: 100,
          critRate: 0,
        },
        {
          id: "player-two",
          name: "Player Two",
          side: "a",
          maxHp: 2000,
          attack: 10,
          imagination: 10,
          defense: 0,
          speed: 1,
          precision: 100,
          critRate: 0,
        },
        ...siegeCombatants,
      ],
    });
    const crocodile = state.combatants.find((combatant) => combatant.spriteId === "crocodilo-esgoto")!;
    const serpent = state.combatants.find((combatant) => combatant.spriteId === "serpente-chefe")!;
    const paBefore = serpent.pa;
    crocodile.pa = 10;
    state.activeId = crocodile.id;
    state.queue = [crocodile.id];
    state.queueIndex = 0;

    applyAction(state, {
      combatantId: crocodile.id,
      kind: "ability",
      abilityId: "golpe-de-cauda-crocodilo",
    });

    expect(serpent.pa).toBe(paBefore + 3);
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "pa-gained",
      targetId: serpent.id,
      amount: 3,
      sourceId: "siege-serpent-croc-pa-on-hit",
    }));
    expect(state.events.filter((event) =>
      event.type === "pa-gained" && event.sourceId === "siege-serpent-croc-pa-on-hit",
    )).toHaveLength(1);
  });

  it("increases the Crocodile's dealt damage by 20 percent at A9", () => {
    const damageAtEight = crocodileDamageAt(8);
    const damageAtNine = crocodileDamageAt(9);

    expect(damageAtNine).toBeCloseTo(damageAtEight * 1.2, 1);
  });
});
