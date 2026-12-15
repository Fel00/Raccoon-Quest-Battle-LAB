import { describe, expect, it } from "vitest";
import { applyAction, createBattle, startRound } from "../packages/combat-engine/src/index.js";
import { buildCombatHighlights } from "../apps/web/src/combatHighlights.js";
import type { BattleEvent } from "../packages/combat-engine/src/types.js";

describe("combat highlights", () => {
  it("ranks combatants on both sides by combat events and actions", () => {
    const highlights = buildCombatHighlights({
      combatants: [
        { id: "alice", name: "Alice", side: "a", spriteId: "alice", alive: true, defeatHandled: false },
        { id: "bob", name: "Bob", side: "a", spriteId: "bob", alive: true, defeatHandled: false },
        { id: "enemy-one", name: "Enemy One", side: "b", spriteId: "enemy-one", alive: false, defeatHandled: true },
        { id: "enemy-two", name: "Enemy Two", side: "b", spriteId: "enemy-two", alive: false, defeatHandled: true },
      ],
      events: [
        { type: "damage", attackerId: "alice", targetId: "enemy-one", amount: 60 },
        { type: "damage", attackerId: "alice", targetId: "enemy-two", amount: 40 },
        { type: "damage", attackerId: "bob", targetId: "enemy-one", amount: 120 },
        { type: "damage", attackerId: "enemy-one", targetId: "alice", amount: 250 },
        { type: "damage", attackerId: "enemy-two", targetId: "bob", amount: 10 },
        { type: "bleed-damage", combatantId: "alice", amount: 5 },
        { type: "healed", healerId: "bob", targetId: "alice", amount: 20 },
        { type: "healed", healerId: "bob", targetId: "bob", amount: 80 },
        { type: "healed", healerId: "alice", targetId: "bob", amount: 50 },
        { type: "combatant-defeated", combatantId: "enemy-one", killerId: "alice" },
        { type: "combatant-defeated", combatantId: "enemy-two", killerId: "bob" },
      ] as BattleEvent[],
      actions: [
        { combatantId: "alice" },
        { combatantId: "alice" },
        { combatantId: "bob" },
        { combatantId: "bob" },
        { combatantId: "bob" },
      ],
    });

    expect(highlights.map(({ title, performer, value }) => [title, performer?.name, value])).toEqual([
      ["Causou mais dano total", "Enemy One", "250 PV"],
      ["Causou maior instância de dano único", "Enemy One", "250 PV"],
      ["Recebeu mais dano", "Alice", "255 PV"],
      ["Recebeu mais cura", "Bob", "130 PV"],
      ["Curou mais", "Bob", "100 PV"],
      ["Maior instância de cura única", "Bob", "80 PV"],
      ["Eliminou mais oponentes", "Alice", "1 oponente"],
      ["Teve mais turnos", "Bob", "3 turnos"],
    ]);
  });

  it("keeps all eight cards while leaving unearned highlights unassigned", () => {
    const highlights = buildCombatHighlights({
      combatants: [
        { id: "winner", name: "Winner", side: "a", spriteId: "winner", alive: true, defeatHandled: false },
      ],
      events: [],
      actions: [],
    });

    expect(highlights).toHaveLength(8);
    expect(highlights.every(({ performer, value }) => !performer && value === "Sem registro")).toBe(true);
  });

  it("records the attacker on a combatant-defeated event", () => {
    const battle = createBattle({
      seed: 1,
      combatants: [
        {
          id: "hero",
          name: "Hero",
          side: "a",
          maxHp: 100,
          attack: 100,
          imagination: 0,
          defense: 0,
          speed: 30,
          abilities: [{
            id: "finishing-blow",
            name: "Finishing Blow",
            target: "enemy",
            power: "physical",
            multiplier: 10,
          }],
        },
        {
          id: "enemy",
          name: "Enemy",
          side: "b",
          maxHp: 10,
          attack: 1,
          imagination: 0,
          defense: 0,
          speed: 1,
        },
      ],
    });
    startRound(battle);
    applyAction(battle, {
      combatantId: "hero",
      kind: "ability",
      abilityId: "finishing-blow",
      targetId: "enemy",
    });

    expect(battle.events).toContainEqual({
      type: "combatant-defeated",
      combatantId: "enemy",
      killerId: "hero",
    });
  });
});
