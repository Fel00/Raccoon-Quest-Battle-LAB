import { describe, expect, it } from "vitest";
import {
  applyAction,
  createBattle,
  startRound,
  stat,
  toCombatAbility,
  type CombatantSetup,
} from "../packages/combat-engine/src/index.js";
import { enemies } from "../packages/game-data/src/index.js";

function enemyRecord(id: string) {
  const record = enemies.find((candidate) => candidate.id === id);
  if (!record) throw new Error(`Missing enemy catalog entry: ${id}`);
  return record;
}

function activeAbilities(id: string) {
  return enemyRecord(id).abilities.flatMap((source) => {
    const ability = toCombatAbility(source);
    return ability ? [ability] : [];
  });
}

function ability(id: string, abilityId: string) {
  const mapped = activeAbilities(id).find((candidate) => candidate.id === abilityId);
  if (!mapped) throw new Error(`Missing active ability mapping: ${id}/${abilityId}`);
  return mapped;
}

function combatant(
  id: string,
  side: "a" | "b",
  options: { hp?: number; passives?: string[]; startingEffects?: CombatantSetup["startingEffects"] } = {},
): CombatantSetup {
  const record = enemyRecord(id);
  return {
    id,
    spriteId: id,
    spriteFolder: "enemies",
    name: record.name,
    side,
    combatClass: record.class,
    maxHp: record.stats.hp,
    hp: options.hp,
    attack: record.stats.attack,
    imagination: record.stats.imagination,
    defense: record.stats.defense,
    speed: record.stats.speed,
    abilities: activeAbilities(id),
    passives: options.passives ?? record.abilities
      .filter((ability) => ability.kind === "passive")
      .map((ability) => ability.id),
    startingEffects: options.startingEffects,
  };
}

function makeActive(state: ReturnType<typeof createBattle>, combatantId: string): void {
  state.activeId = combatantId;
  state.queue = [combatantId];
  state.queueIndex = 0;
  state.combatants.find((candidate) => candidate.id === combatantId)!.pa = 100;
}

describe("extra enemy implementations", () => {
  it("places the Four Horsemen in the Fim do Mundo category", () => {
    expect(["morte", "guerra", "peste", "fome"].map((id) => enemyRecord(id).chapter))
      .toEqual(["Fim do Mundo", "Fim do Mundo", "Fim do Mundo", "Fim do Mundo"]);
  });

  it("summons the A13 Patriarch barricade with 100 HP and Threat", () => {
    const state = createBattle({
      seed: 1,
      combatants: [
        {
          id: "attacker",
          name: "Attacker",
          side: "a",
          maxHp: 1000,
          attack: 1000,
          imagination: 0,
          defense: 0,
          speed: 5,
          abilities: [{
            id: "hit",
            name: "Hit",
            target: "enemy",
            power: "physical",
            multiplier: 100,
            cannotMiss: true,
          }],
        },
        combatant("castor-patriarca", "b", {
          passives: ["siege-beaver-threshold", "siege-beaver-threshold-barricade"],
        }),
      ],
    });
    makeActive(state, "attacker");

    applyAction(state, {
      combatantId: "attacker",
      kind: "ability",
      abilityId: "hit",
      targetId: "castor-patriarca",
    });

    const barricade = state.combatants.find((candidate) =>
      candidate.spriteId === "barricada-troncos",
    );
    expect(barricade).toMatchObject({ maxHp: 100, hp: 100, alive: true });
    expect(barricade?.effects).toContainEqual(expect.objectContaining({ kind: "threat" }));
  });

  it("keeps the document's identity and base stats for the new opponents", () => {
    expect(enemyRecord("morte")).toMatchObject({
      race: "Abutre",
      class: "Demônio",
      stats: { hp: 1000, attack: 50, imagination: 100, defense: 30, speed: 6 },
    });
    expect(enemyRecord("guerra")).toMatchObject({
      race: "Coelho",
      class: "Demônio",
      stats: { hp: 1000, attack: 100, imagination: 50, defense: 30, speed: 6 },
    });
    expect(enemyRecord("peste")).toMatchObject({
      race: "Enxame de Mariposas",
      class: "Demônio",
      stats: { hp: 1000, attack: 50, imagination: 100, defense: 30, speed: 6 },
    });
    expect(enemyRecord("fome")).toMatchObject({
      race: "Cervo",
      class: "Demônio",
      stats: { hp: 1000, attack: 50, imagination: 50, defense: 80, speed: 6 },
    });
    expect(enemyRecord("guardia-lago")).toMatchObject({
      race: "Cisne",
      class: "Anjo",
      stats: { hp: 1000, attack: 50, imagination: 100, defense: 30, speed: 6 },
    });
    expect(enemyRecord("raposa-sorrateira")).toMatchObject({
      race: "Raposa",
      class: "Ladino",
      stats: { hp: 700, attack: 70, imagination: 12, defense: 26, speed: 7 },
    });
  });

  it("maps every active ability for the extra opponents to its intended combat behavior", () => {
    expect(ability("morte", "pressagio")).toMatchObject({
      target: "enemy",
      effects: [{ kind: "death-omen", turns: 3 }],
    });
    expect(ability("morte", "corte-do-ceifador")).toMatchObject({
      power: "physical",
      multiplier: 1,
      conditionalHit: {
        targetEffect: "death-omen",
        multiplier: 2,
        power: "imaginary",
        guaranteeCriticalBelowHealthFraction: 0.5,
        gainPAOnHit: 4,
      },
    });
    expect(ability("guerra", "corte-lendario")).toMatchObject({
      power: "physical",
      multiplier: 0.5,
    });
    expect(ability("guerra", "golpe-furia")).toMatchObject({ power: "physical", multiplier: 2 });
    expect(ability("guerra", "arte-guerra")).toMatchObject({ power: "physical", multiplier: 0.4 });
    expect(ability("peste", "enxame")).toMatchObject({
      target: "enemies",
      power: "imaginary",
      multiplier: 0.5,
      conditionalHit: { targetEffect: "plague", multiplier: 0.5, power: "imaginary" },
    });
    expect(ability("peste", "plantar-praga")).toMatchObject({
      target: "enemy",
      effects: [{ kind: "plague", amount: 1 }],
    });
    expect(ability("fome", "dar-parte")).toMatchObject({
      target: "ally",
      heal: { flat: 200 },
    });
    expect(ability("guardia-lago", "beijo-amor")).toMatchObject({
      target: "ally",
      heal: { stat: "imagination", multiplier: 0.5 },
      healingHits: 4,
    });
    expect(ability("guardia-lago", "fruto-compaixao")).toMatchObject({
      target: "allies",
      heal: { stat: "imagination", multiplier: 0.25 },
      healingHits: 1,
    });
    expect(ability("raposa-sorrateira", "golpe-rapido-raposa")).toMatchObject({
      power: "physical",
      multiplier: 1,
      effects: [{ kind: "stun", turns: 1 }],
    });
    expect(ability("raposa-sorrateira", "avancar-predar")).toMatchObject({
      power: "physical",
      multiplier: 1,
      conditionalHit: { targetHealthBelowFraction: 0.25, multiplier: 2, power: "physical" },
    });
  });

  it("removes positive stat bonuses and Fury when Fome uses Grito do Vazio", () => {
    const state = startRound(createBattle({
      seed: 4,
      combatants: [
        combatant("fome", "a"),
        combatant("guerra", "b", {
          passives: ["progressao-conflito"],
          startingEffects: [
            { kind: "fury", amount: 4 },
            { kind: "stat", stat: "attack", amount: 20, turns: 2 },
            { kind: "stat", stat: "defense", amount: -10, turns: 2 },
          ],
        }),
      ],
    }));
    makeActive(state, "fome");

    applyAction(state, {
      combatantId: "fome",
      kind: "ability",
      abilityId: "grito-vazio",
      targetId: "guerra",
    });

    const war = state.combatants.find((candidate) => candidate.id === "guerra")!;
    expect(war.effects.some((effect) => effect.kind === "fury")).toBe(false);
    expect(war.effects.some((effect) =>
      effect.kind === "stat" && (effect.amount ?? 0) > 0,
    )).toBe(false);
    expect(war.effects).toContainEqual(expect.objectContaining({
      kind: "stat",
      stat: "defense",
      amount: -10,
    }));
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "resource-spent",
      combatantId: "guerra",
      resource: "fury",
      total: 0,
    }));
  });

  it("grants Guerra Fury for a defeated Horseman, not for a player ally", () => {
    const finisher = {
      id: "finish",
      name: "Finalizar",
      target: "enemy" as const,
      power: "physical" as const,
      multiplier: 100,
    };
    const playerAlly: CombatantSetup = {
      id: "ally",
      spriteId: "pato-bravo",
      name: "Aliado",
      side: "a",
      maxHp: 100,
      hp: 10,
      attack: 20,
      imagination: 20,
      defense: 0,
      speed: 5,
      abilities: [],
    };
    const war = combatant("guerra", "b");
    war.abilities = [finisher];
    const allyBattle = startRound(createBattle({
      seed: 2,
      combatants: [playerAlly, war],
    }));
    makeActive(allyBattle, "guerra");
    applyAction(allyBattle, {
      combatantId: "guerra",
      kind: "ability",
      abilityId: "finish",
      targetId: "ally",
    });

    expect(allyBattle.combatants.find((candidate) => candidate.id === "guerra")?.effects)
      .not.toContainEqual(expect.objectContaining({ kind: "fury" }));
    expect(allyBattle.events).not.toContainEqual(expect.objectContaining({
      type: "resource-gained",
      combatantId: "guerra",
      resource: "fury",
    }));

    const hero = combatant("pato-bravo", "a");
    hero.abilities = [finisher];
    const horsemanBattle = startRound(createBattle({
      seed: 3,
      combatants: [hero, combatant("guerra", "b"), combatant("morte", "b", { hp: 10 })],
    }));
    makeActive(horsemanBattle, "pato-bravo");
    applyAction(horsemanBattle, {
      combatantId: "pato-bravo",
      kind: "ability",
      abilityId: "finish",
      targetId: "morte",
    });

    expect(horsemanBattle.combatants.find((candidate) => candidate.id === "guerra")?.effects)
      .toContainEqual(expect.objectContaining({ kind: "fury", amount: 5 }));
    expect(horsemanBattle.events).toContainEqual(expect.objectContaining({
      type: "resource-gained",
      combatantId: "guerra",
      resource: "fury",
      amount: 5,
      total: 5,
    }));
  });

  it("records the amount of healing that overflowed a full target's health", () => {
    const healer: CombatantSetup = {
      id: "healer",
      spriteId: "pato-bravo",
      name: "Curandeiro",
      side: "a",
      maxHp: 100,
      hp: 100,
      attack: 10,
      imagination: 10,
      defense: 10,
      speed: 5,
      abilities: [{
        id: "heal",
        name: "Cura",
        target: "ally",
        heal: { flat: 40 },
      }],
    };
    const target: CombatantSetup = {
      ...healer,
      id: "target",
      name: "Alvo",
      abilities: [],
    };
    const state = startRound(createBattle({
      seed: 4,
      combatants: [healer, target, combatant("guerra", "b")],
    }));
    makeActive(state, "healer");
    applyAction(state, {
      combatantId: "healer",
      kind: "ability",
      abilityId: "heal",
      targetId: "target",
    });

    expect(state.combatants.find((candidate) => candidate.id === "target")?.hp).toBe(100);
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "healed",
      healerId: "healer",
      targetId: "target",
      amount: 0,
      overflow: 40,
    }));
  });

  it("eliminates the Presságio target when Morte is defeated", () => {
    const hero: CombatantSetup = {
      id: "hero",
      spriteId: "pato-bravo",
      name: "Herói",
      side: "a",
      maxHp: 500,
      attack: 1000,
      imagination: 20,
      defense: 0,
      speed: 5,
      abilities: [{ id: "finish", name: "Finalizar", target: "enemy", power: "physical", multiplier: 10 }],
    };
    const state = startRound(createBattle({
      seed: 2,
      combatants: [hero, combatant("morte", "b", { hp: 10 })],
    }));
    makeActive(state, "morte");
    applyAction(state, {
      combatantId: "morte",
      kind: "ability",
      abilityId: "pressagio",
      targetId: "hero",
    });

    expect(state.combatants.find((candidate) => candidate.id === "hero")?.effects)
      .toContainEqual(expect.objectContaining({ kind: "death-omen", turnsLeft: 3 }));
    makeActive(state, "hero");
    applyAction(state, {
      combatantId: "hero",
      kind: "ability",
      abilityId: "finish",
      targetId: "morte",
    });

    expect(state).toMatchObject({ phase: "ended", winner: "b" });
    expect(state.combatants.find((candidate) => candidate.id === "hero")?.alive).toBe(false);
  });

  it("increases Praga only when its carrier takes an action instead of passing", () => {
    const carrier = combatant("pato-bravo", "a", {
      passives: [],
      startingEffects: [{ kind: "plague", amount: 1 }],
    });
    carrier.abilities = [{
      id: "basic-hit",
      name: "Golpe",
      target: "enemy",
      power: "physical",
      multiplier: 1,
    }];
    const state = startRound(createBattle({
      seed: 7,
      combatants: [carrier, combatant("peste", "b")],
    }));
    makeActive(state, "pato-bravo");
    applyAction(state, { combatantId: "pato-bravo", kind: "pass" });

    const hero = state.combatants.find((candidate) => candidate.id === "pato-bravo")!;
    expect(hero.effects.find((effect) => effect.kind === "plague")?.amount).toBe(1);
    makeActive(state, "pato-bravo");
    applyAction(state, {
      combatantId: "pato-bravo",
      kind: "ability",
      abilityId: "basic-hit",
      targetId: "peste",
    });

    expect(hero.effects.find((effect) => effect.kind === "plague")?.amount).toBe(2);
    expect(stat(hero, "attack")).toBeCloseTo(hero.base.attack * 0.6);
  });

  it("uses a fixed 30% contagion chance on both plague level-ups", () => {
    const contagionHits = (level: number, rng: number) => {
      const carrier = combatant("pato-bravo", "a", {
        passives: [],
        startingEffects: [{ kind: "plague", amount: level }],
      });
      carrier.abilities = [{ id: "wait", name: "Wait", target: "self" }];
      const ally = combatant("guardia-lago", "a", { passives: [] });
      const state = startRound(createBattle({
        seed: 1,
        combatants: [carrier, ally, combatant("guerra", "b")],
      }));
      makeActive(state, carrier.id);
      state.rng = rng;
      applyAction(state, {
        combatantId: carrier.id,
        kind: "ability",
        abilityId: "wait",
        targetId: carrier.id,
      });
      return state.combatants.find((candidate) => candidate.id === ally.id)!
        .effects.some((effect) => effect.kind === "plague");
    };

    expect(contagionHits(1, 0)).toBe(true);
    expect(contagionHits(2, 18)).toBe(false);
  });

  it("removes Plague with a 50% chance on each healing instance", () => {
    const healer: CombatantSetup = {
      id: "healer",
      spriteId: "pato-bravo",
      name: "Curandeiro",
      side: "a",
      maxHp: 100,
      hp: 100,
      attack: 10,
      imagination: 10,
      defense: 10,
      speed: 5,
      abilities: [{
        id: "heal",
        name: "Cura",
        target: "ally",
        heal: { flat: 20 },
      }],
    };
    const target = combatant("pato-bravo", "a", {
      hp: 80,
      passives: [],
      startingEffects: [{ kind: "plague", amount: 1 }],
    });
    const state = startRound(createBattle({
      seed: 2,
      combatants: [healer, target, combatant("guerra", "b")],
    }));
    makeActive(state, healer.id);
    state.rng = 0;
    applyAction(state, {
      combatantId: healer.id,
      kind: "ability",
      abilityId: "heal",
      targetId: target.id,
    });

    expect(state.combatants.find((candidate) => candidate.id === target.id)?.effects)
      .not.toContainEqual(expect.objectContaining({ kind: "plague" }));
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "effect-ended",
      combatantId: target.id,
      effect: "plague",
    }));
  });

  it("grants the Fox its hidden status and PA when an opponent passes", () => {
    const state = startRound(createBattle({
      seed: 9,
      combatants: [combatant("pato-bravo", "a"), combatant("raposa-sorrateira", "b")],
    }));
    const fox = state.combatants.find((candidate) => candidate.id === "raposa-sorrateira")!;
    const previousPa = fox.pa;
    makeActive(state, "pato-bravo");
    applyAction(state, { combatantId: "pato-bravo", kind: "pass" });

    expect(fox.pa).toBe(previousPa + 10);
    expect(fox.effects.some((effect) => effect.kind === "hidden")).toBe(true);
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "passive-triggered",
      combatantId: fox.id,
      passiveId: "oportunista-raposa",
    }));
  });

  it("cycles Horsemen bonuses in order and withholds the bonus from the last survivor", () => {
    const state = startRound(createBattle({
      seed: 5,
      combatants: [
        combatant("pato-bravo", "a"),
        combatant("morte", "b"),
        combatant("guerra", "b"),
        combatant("peste", "b"),
        combatant("fome", "b"),
      ],
    }));
    const war = state.combatants.find((candidate) => candidate.id === "guerra")!;
    const death = state.combatants.find((candidate) => candidate.id === "morte")!;
    expect(death.effects).toContainEqual(expect.objectContaining({ kind: "threat", roundsLeft: 1 }));
    expect(war.effects.some((effect) => effect.kind === "threat")).toBe(false);
    startRound(state);
    expect(war.effects).toContainEqual(expect.objectContaining({ kind: "threat" }));
    expect(death.effects.some((effect) => effect.kind === "threat")).toBe(false);

    const famine = state.combatants.find((candidate) => candidate.id === "fome")!;
    const previousPa = famine.pa;
    for (const rider of state.combatants.filter((candidate) =>
      ["morte", "guerra", "peste"].includes(candidate.id),
    )) {
      rider.hp = 0;
      rider.alive = false;
    }
    startRound(state);

    expect(famine.pa).toBe(previousPa + 10);
    expect(famine.effects.some((effect) => effect.kind === "threat")).toBe(false);
  });

  it("eliminates all opposing Guardians at 50 Provas without activating Amor Puro", () => {
    const healer: CombatantSetup = {
      id: "healer",
      spriteId: "pato-bravo",
      name: "Curandeiro",
      side: "a",
      maxHp: 100,
      hp: 50,
      attack: 10,
      imagination: 10,
      defense: 10,
      speed: 5,
      abilities: [{ id: "heal", name: "Cura", target: "ally", heal: { flat: 1 } }],
      passives: [],
    };
    const secondGuardian = combatant("guardia-lago", "b");
    secondGuardian.id = "guardia-lago-2";
    const survivingOpponent = combatant("pato-bravo", "b");
    survivingOpponent.id = "opponent";
    const state = startRound(createBattle({
      seed: 8,
      combatants: [
        healer,
        combatant("guardia-lago", "b"),
        secondGuardian,
        survivingOpponent,
      ],
    }));
    state.loveProof!.a = 49;
    makeActive(state, healer.id);
    applyAction(state, {
      combatantId: healer.id,
      kind: "ability",
      abilityId: "heal",
      targetId: healer.id,
    });

    expect(state.loveProof).toEqual({ a: 50, b: 0 });
    expect(state.winner).toBeNull();
    expect(state.phase).not.toBe("ended");
    expect(state.combatants.filter((candidate) =>
      candidate.side === "b" && candidate.id.startsWith("guardia-lago"),
    ).every((guardian) => !guardian.alive)).toBe(true);
    expect(state.combatants.find((candidate) => candidate.id === "opponent")?.alive).toBe(true);
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "combatant-defeated",
      combatantId: "guardia-lago",
      sourceId: "love-proof-limit",
    }));
    expect(state.events).not.toContainEqual(expect.objectContaining({
      type: "battle-ended",
      endReason: "guardian-eliminated",
    }));
  });

  it("eliminates one random opponent and resets a Guardian team's counter at 50", () => {
    const playerMember = (id: string, name: string): CombatantSetup => ({
      id,
      spriteId: "pato-bravo",
      name,
      side: "a",
      maxHp: 100,
      hp: 100,
      attack: 10,
      imagination: 10,
      defense: 10,
      speed: 5,
      abilities: [],
      passives: [],
    });
    const guardian = combatant("guardia-lago", "b");
    guardian.abilities = [{
      id: "single-heal",
      name: "Cura única",
      target: "ally",
      heal: { flat: 1 },
    }];
    const state = startRound(createBattle({
      seed: 9,
      combatants: [
        playerMember("player-1", "Jogador 1"),
        playerMember("player-2", "Jogador 2"),
        guardian,
        combatant("pato-bravo", "b"),
      ],
    }));
    state.loveProof!.b = 49;
    makeActive(state, guardian.id);
    applyAction(state, {
      combatantId: guardian.id,
      kind: "ability",
      abilityId: "single-heal",
      targetId: guardian.id,
    });

    expect(state.loveProof!.b).toBe(0);
    expect(state.combatants.filter((candidate) =>
      candidate.side === "a" && !candidate.alive,
    )).toHaveLength(1);
    expect(state.combatants.some((candidate) =>
      candidate.side === "a" && candidate.alive,
    )).toBe(true);
    expect(state.winner).toBeNull();
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "love-proof-reset",
      side: "b",
      amount: 0,
    }));
  });
});
