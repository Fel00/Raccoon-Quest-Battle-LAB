import {
  applyAction,
  IllegalActionError,
  stat,
  type AbilityDef,
  type BattleState,
  type CombatantState,
  type PlayerAction,
} from "./index.js";

function canBeForcedThreatTarget(
  actor: CombatantState,
  ability: AbilityDef,
  target: CombatantState,
): boolean {
  return target.side !== actor.side
    && target.alive
    && target.hp > 0
    && target.effects.some((effect) => effect.kind === "threat")
    && (ability.canTargetHidden || !target.effects.some((effect) => effect.kind === "hidden"))
    && (!ability.targetMustHaveClass || target.combatClass === ability.targetMustHaveClass)
    && (!ability.targetMustHaveEffect
      || target.effects.some((effect) => effect.kind === ability.targetMustHaveEffect))
    && (!ability.targetSpeedGreaterThanActor || stat(target, "speed") > stat(actor, "speed"))
    && !isProtectedFromImaginaryAttack(actor, target, ability);
}

/**
 * Lightweight action legality check for AI - avoids expensive structuredClone.
 * Checks the most common illegal action conditions without full simulation.
 */
function isLegalAction(state: BattleState, action: PlayerAction): boolean {
  const actor = state.combatants.find((c) => c.id === action.combatantId);
  if (!actor || !actor.alive || actor.hp <= 0) return false;

  // Must be the active combatant's turn
  if (state.activeId !== action.combatantId) return false;

  if (action.kind === "pass") {
    // Passing is always legal if it's your turn and you're alive
    return true;
  }

  if (action.kind === "item") {
    // Item usage: check actor has the item and PA (or extra flask)
    const item = actor.items.find((i) => i.id === action.itemId);
    if (!item || item.charges <= 0) return false;
    const cost = 10; // Items always cost 10 PA
    if (actor.pa < cost && !(actor.extraFlasks > 0 && actor.pa < cost)) return false;
    // Target validation
    if (action.targetId) {
      const target = state.combatants.find((c) => c.id === action.targetId);
      if (!target || !target.alive || target.hp <= 0) return false;
      if (item.target !== "any" && item.target !== "self" && target.side !== actor.side && item.target === "ally") return false;
      if (item.target !== "any" && item.target !== "self" && target.side === actor.side && item.target === "enemy") return false;
      if (target.effects.some((e) => e.kind === "hidden") && !item.target.includes("hidden")) return false;
    }
    return true;
  }

  // Ability usage
  if (action.kind === "ability") {
    const ability = actor.abilities.find((a) => a.id === action.abilityId);
    if (!ability) return false;
    const charleyTunnelSelfTarget = ability.id === "cavar-tunel"
      && actor.passives.includes("caca-ao-tesouro")
      && actor.effects.some((effect) => effect.kind === "hidden");
    const fury = actor.effects.find((effect) => effect.kind === "fury")?.amount ?? 0;
    if (ability.id === "golpe-furia" && fury < 2) return false;
    if (ability.id === "arte-guerra" && fury < 1) return false;

    // Check seal
    if (isSealed(actor, ability)) return false;

    // Check cooldown
    if ((actor.abilityReadyRounds[ability.id] ?? 0) > state.round) return false;

    // Check PA cost (or extra flask)
    const cost = ability.cost ?? 10;
    if (actor.pa < cost && !(actor.extraFlasks > 0 && actor.pa < cost)) return false;

    // Check useBelowHealthFraction
    if (ability.useBelowHealthFraction !== undefined && actor.hp / actor.maxHp >= ability.useBelowHealthFraction) {
      return false;
    }

    // Check copyLastAbility
    if (ability.copyLastAbility && (!state.lastAbility?.power || !state.lastAbility.multiplier)) {
      return false;
    }

    // Check transferDebuff
    if (ability.transferDebuff && !hasTransferableDebuff(actor)) return false;

    // Validate target
    if (action.targetId !== undefined) {
      const target = state.combatants.find((c) => c.id === action.targetId);
      if (!target) return false;
      if (!target.alive || target.hp <= 0) return false;
      if (ability.id === "dar-parte" && target.id === actor.id) return false;

      // Hidden check
      if (target.effects.some((e) => e.kind === "hidden")
        && !ability.canTargetHidden
        && !charleyTunnelSelfTarget) {
        // Exception: abilities that can target hidden
        if (!ability.canTargetHidden && ability.target !== "self") return false;
      }

      // Target side validation
      if (ability.target === "enemy" && target.side === actor.side && !charleyTunnelSelfTarget) return false;
      if (ability.target === "ally" && target.side !== actor.side) return false;
      if (ability.target === "self" && target.id !== actor.id) return false;

      // targetMustHaveClass
      if (ability.targetMustHaveClass && target.combatClass !== ability.targetMustHaveClass) return false;

      // targetSpeedGreaterThanActor
      if (ability.targetSpeedGreaterThanActor && stat(target, "speed") <= stat(actor, "speed")) return false;

      // targetMustHaveEffect
      if (ability.targetMustHaveEffect && !target.effects.some((e) => e.kind === ability.targetMustHaveEffect)) return false;

      // Enganadora protection for imaginary attacks
      if (isProtectedFromImaginaryAttack(actor, target, ability)) return false;
    } else if (ability.target !== "none"
      && ability.target !== "self"
      && ability.target !== "allies"
      && ability.target !== "enemies") {
      // Abilities that require a target but none provided
      return false;
    }

    if (ability.target === "enemy"
      && !charleyTunnelSelfTarget
      && !ability.ignoreThreat
      && !actor.passives.includes("fanatico")
      && !actor.borrowedPassives.includes("fanatico")) {
      const threatenedTargets = state.combatants.filter((target) =>
        canBeForcedThreatTarget(actor, ability, target),
      );
      if (threatenedTargets.length > 0
        && !threatenedTargets.some((target) => target.id === action.targetId)) return false;
    }

    // Check summon limits
    if (ability.summon) {
      const summon = ability.summon;
      const sourceId = `${actor.id}:${ability.id}`;
      const sourceCount = state.combatants.filter((c) =>
        c.side === actor.side && c.alive && c.summonSourceId === sourceId
      ).length;
      if (sourceCount >= (summon.maxAlive ?? Number.POSITIVE_INFINITY)) return false;

      const templateIds = new Set(summon.templates.map((t) => t.spriteId ?? t.id));
      const teamCount = state.combatants.filter((c) =>
        c.side === actor.side && c.alive && templateIds.has(c.summonTemplateId ?? c.spriteId)
      ).length;
      if (teamCount >= (summon.teamMaxAlive ?? Number.POSITIVE_INFINITY)) return false;

      if (summon.maxAlivePerTemplate !== undefined) {
        for (const template of summon.templates) {
          const templateId = template.spriteId ?? template.id;
          const templateCount = state.combatants.filter((c) =>
            c.side === actor.side && c.alive && c.summonSourceId === sourceId && c.summonTemplateId === templateId
          ).length;
          if (templateCount >= summon.maxAlivePerTemplate) return false;
        }
      }
    }

    return true;
  }

  return false;
}

function isSealed(enemy: CombatantState, ability: AbilityDef): boolean {
  return enemy.effects.some((effect) =>
    effect.kind === "ability-seal" && effect.abilityId === ability.id,
  );
}

function isProtectedFromImaginaryAttack(
  enemy: CombatantState,
  target: CombatantState,
  ability: AbilityDef,
): boolean {
  return ability.power === "imaginary"
    && target.side !== enemy.side
    && (target.passives.includes("enganadora") || target.passives.includes("enganadora-chefe")
      || target.borrowedPassives.includes("enganadora") || target.borrowedPassives.includes("enganadora-chefe"))
    && enemy.effects.some((effect) => effect.kind === "serpent-mark");
}

function pickTarget(state: BattleState, enemy: CombatantState, candidates: CombatantState[]): CombatantState | undefined {
  if (candidates.length === 0) return undefined;
  const offset = Math.abs(state.rng + enemy.id.length * 17) % candidates.length;
  const weakest = [...candidates].sort((left, right) =>
    left.hp / left.maxHp - right.hp / right.maxHp,
  );
  if (offset % 3 === 0) return candidates[offset];
  return weakest[Math.min(offset, weakest.length - 1)];
}

function hasTransferableDebuff(combatant: CombatantState): boolean {
  return combatant.effects.some((effect) =>
    effect.kind === "bleed"
    || effect.kind === "stun"
    || effect.kind === "corrosion"
    || effect.kind === "instability"
    || effect.kind === "malediction"
    || effect.kind === "serpent-mark"
    || effect.kind === "ability-seal"
    || (effect.kind === "stat" && (effect.amount ?? 0) < 0),
  );
}

function chooseDreamManifestation(state: BattleState, enemy: CombatantState): PlayerAction | null {
  const alreadySummoned = state.combatants.some((combatant) =>
    combatant.side === enemy.side
    && combatant.spriteId === "dream-besta"
    && combatant.alive
    && combatant.hp > 0,
  );
  if (alreadySummoned) return null;

  const ability = enemy.abilities.find((candidate) =>
    candidate.summon?.templates.some((template) =>
      (template.spriteId ?? template.id) === "dream-besta",
    ),
  );
  if (!ability) return null;

  const action: PlayerAction = {
    combatantId: enemy.id,
    kind: "ability",
    abilityId: ability.id,
    targetId: ability.target === "self" ? enemy.id : undefined,
  };
  return isLegalAction(state, action) ? action : null;
}

type AbilityChoice = {
  ability: CombatantState["abilities"][number];
  target: CombatantState | undefined;
  score: number;
};

const serpentKissAbilityIds = new Set(["beijo-judas", "beijo-chefe"]);

function hasSerpentKissBuffs(combatant: CombatantState): boolean {
  return (["attack", "imagination"] as const).every((statName) =>
    combatant.effects.some((effect) =>
      effect.kind === "stat"
      && effect.stat === statName
      && serpentKissAbilityIds.has(effect.sourceId ?? "")
      && (effect.amount ?? 0) > 0,
    ),
  );
}

function alreadyMarkedOrBuffed(combatant: CombatantState): boolean {
  return combatant.effects.some((effect) => effect.kind === "serpent-mark")
    || hasSerpentKissBuffs(combatant);
}

function chooseSerpentCombo(state: BattleState, enemy: CombatantState): PlayerAction | null {
  const fruit = enemy.abilities.find((ability) =>
    ability.id === "fruto-tentacao" || ability.id === "fruto-chefe",
  );
  const kiss = enemy.abilities.find((ability) =>
    ability.id === "beijo-judas" || ability.id === "beijo-chefe",
  );
  if (!fruit || !kiss) return null;

  const living = state.combatants.filter((combatant) =>
    combatant.alive
    && combatant.hp > 0
    && !combatant.effects.some((effect) => effect.kind === "hidden"),
  );
  const allies = living.filter((combatant) =>
    combatant.side === enemy.side && combatant.id !== enemy.id,
  );
  const opponents = living.filter((combatant) => combatant.side !== enemy.side);
  const isMarked = (combatant: CombatantState) =>
    combatant.effects.some((effect) => effect.kind === "serpent-mark");
  const markedAllies = allies.filter(isMarked);
  const markedOpponents = opponents.filter(isMarked);
  const unmarkedAllies = allies.filter((combatant) => !isMarked(combatant));
  const unmarkedOpponents = opponents.filter((combatant) => !isMarked(combatant));
  const hasStolenBuffs = (["attack", "imagination"] as const).every((statName) =>
    enemy.effects.some((effect) =>
      effect.kind === "stat"
      && effect.stat === statName
      && effect.sourceId === kiss.id
      && (effect.amount ?? 0) > 0,
    ),
  );
  const action = (
    ability: CombatantState["abilities"][number],
    target?: CombatantState,
  ): PlayerAction => ({
    combatantId: enemy.id,
    kind: "ability",
    abilityId: ability.id,
    targetId: target?.id,
  });

  if (hasStolenBuffs) {
    if (markedOpponents.length > 0) {
      return action(kiss, pickTarget(state, enemy, markedOpponents));
    }
    if (unmarkedOpponents.length > 0) {
      return action(fruit, pickTarget(state, enemy, unmarkedOpponents));
    }
    return null;
  }

  if (markedAllies.length > 0) {
    return action(kiss, pickTarget(state, enemy, markedAllies));
  }
  if (unmarkedOpponents.length > 0) {
    return action(fruit, pickTarget(state, enemy, unmarkedOpponents));
  }
  if (unmarkedAllies.length > 0) {
    return action(fruit, pickTarget(state, enemy, unmarkedAllies));
  }
  if (markedOpponents.length > 0) {
    return action(kiss, pickTarget(state, enemy, markedOpponents));
  }
  return null;
}

function chooseAlchemyCombo(state: BattleState, enemy: CombatantState): PlayerAction | null {
  const isSkunk = enemy.spriteId === "skunk";
  const isUnstableRabbit = enemy.spriteId === "coelho-instavel";
  const isMistSkunk = enemy.spriteId === "gamba-nebuloso";
  if (!isSkunk && !isUnstableRabbit && !isMistSkunk) return null;

  const opponents = state.combatants.filter((combatant) =>
    combatant.side !== enemy.side
    && combatant.alive
    && combatant.hp > 0
    && !combatant.effects.some((effect) => effect.kind === "hidden"),
  );
  const hasEffect = (combatant: CombatantState, kind: "corrosion" | "instability") =>
    combatant.effects.some((effect) => effect.kind === kind);
  const use = (abilityId: string, target?: CombatantState): PlayerAction | null => {
    const ability = enemy.abilities.find((candidate) => candidate.id === abilityId);
    if (!ability || isSealed(enemy, ability) || (enemy.abilityReadyRounds[ability.id] ?? 0) > state.round) {
      return null;
    }
    const action = actionFor(enemy, ability, target);
    return isLegalAction(state, action) ? action : null;
  };
  const choose = (targets: CombatantState[]) => pickTarget(state, enemy, targets);

  if (isSkunk) {
    const unstableCorroded = opponents.filter((target) =>
      hasEffect(target, "corrosion") && hasEffect(target, "instability"),
    );
    if (unstableCorroded.length > 0) {
      const action = use("reacao-explosiva", choose(unstableCorroded));
      if (action) return action;
    }

    const corrodedUnstable = opponents.filter((target) =>
      hasEffect(target, "corrosion") && !hasEffect(target, "instability"),
    );
    if (corrodedUnstable.length > 0) {
      const action = use("catalisador-instavel", choose(corrodedUnstable));
      if (action) return action;
    }

    const uncorroded = opponents.filter((target) => !hasEffect(target, "corrosion"));
    if (uncorroded.length > 0) {
      const alreadyUnstable = uncorroded.filter((target) => hasEffect(target, "instability"));
      const action = use("frasco-solvente", choose(alreadyUnstable.length > 0 ? alreadyUnstable : uncorroded));
      if (action) return action;
    }

    const unstable = opponents.filter((target) => hasEffect(target, "instability"));
    return unstable.length > 0 ? use("reacao-explosiva", choose(unstable)) : null;
  }

  if (isUnstableRabbit) {
    const unstable = opponents.filter((target) => hasEffect(target, "instability"));
    if (unstable.length > 0) {
      const action = use("reacao-coelho", choose(unstable));
      if (action) return action;
    }
    const target = choose(opponents.filter((candidate) => !hasEffect(candidate, "instability")));
    return target ? use("catalisador-coelho", target) : null;
  }

  const corroded = opponents.filter((target) => hasEffect(target, "corrosion"));
  if (corroded.length > 0) {
    const action = use("neblina-toxica", choose(corroded));
    if (action) return action;
  }
  const uncorroded = opponents.filter((target) => !hasEffect(target, "corrosion"));
  if (uncorroded.length > 0) {
    const unstable = uncorroded.filter((target) => hasEffect(target, "instability"));
    return use("frasco-gamba", choose(unstable.length > 0 ? unstable : uncorroded));
  }
  return null;
}

function choosePatriarchBarricade(state: BattleState, enemy: CombatantState): PlayerAction | null {
  if (enemy.spriteId !== "castor-patriarca"
    || state.combatants.some((combatant) =>
      combatant.side === enemy.side && combatant.alive && combatant.spriteId === "barricada-troncos",
    )) {
    return null;
  }
  const ability = enemy.abilities.find((candidate) => candidate.id === "barricada-troncos");
  if (!ability || isSealed(enemy, ability) || (enemy.abilityReadyRounds[ability.id] ?? 0) > state.round) {
    return null;
  }
  const action = actionFor(enemy, ability);
  return isLegalAction(state, action) ? action : null;
}

function chooseCrocodileAction(state: BattleState, enemy: CombatantState): PlayerAction | null {
  if (enemy.spriteId !== "crocodilo-esgoto") return null;
  const hiddenOpponent = state.combatants.some((combatant) =>
    combatant.side !== enemy.side
    && combatant.alive
    && combatant.hp > 0
    && combatant.effects.some((effect) => effect.kind === "hidden"),
  );
  if (hiddenOpponent) return null;
  const opponents = state.combatants.filter((combatant) =>
    combatant.side !== enemy.side
    && combatant.alive
    && combatant.hp > 0
    && !combatant.effects.some((effect) => effect.kind === "hidden"),
  );
  if (opponents.length < 2) return null;
  const ability = enemy.abilities.find((candidate) => candidate.id === "golpe-de-cauda-crocodilo");
  if (!ability) return null;
  const action = actionFor(enemy, ability);
  return isLegalAction(state, action) ? action : null;
}

function choosePigFamilyAction(state: BattleState, enemy: CombatantState): PlayerAction | null {
  const pigIds = new Set(["porco-primogenito", "porco-meio", "porco-cacula"]);
  if (!pigIds.has(enemy.spriteId)) return null;

  const available = (id: string) => {
    const ability = enemy.abilities.find((candidate) => candidate.id === id);
    return ability
      && !isSealed(enemy, ability)
      && (enemy.abilityReadyRounds[ability.id] ?? 0) <= state.round
      ? ability
      : undefined;
  };
  const use = (abilityId: string, target?: CombatantState) => {
    const ability = available(abilityId);
    if (!ability) return null;
    const action = actionFor(enemy, ability, target);
    return isLegalAction(state, action) ? action : null;
  };
  const allies = state.combatants.filter((combatant) =>
    combatant.side === enemy.side && combatant.alive && combatant.hp > 0,
  );
  const pigs = allies.filter((combatant) => pigIds.has(combatant.spriteId));
  const opponents = state.combatants.filter((combatant) =>
    combatant.side !== enemy.side
    && combatant.alive
    && combatant.hp > 0
    && !combatant.effects.some((effect) => effect.kind === "hidden"),
  );
  const threatenedOpponents = opponents.filter((opponent) =>
    opponent.effects.some((effect) => effect.kind === "threat"),
  );
  const directOpponents = threatenedOpponents.length > 0 ? threatenedOpponents : opponents;

  if (enemy.spriteId === "porco-meio"
    && !state.combatants.some((combatant) =>
      combatant.side === enemy.side
      && combatant.alive
      && combatant.spriteId === "barricada-troncos",
    )) {
    const action = use("barricada-porco");
    if (action) return action;
  }

  if (enemy.spriteId !== "porco-cacula" && enemy.hp / enemy.maxHp <= 0.6) {
    const action = use(enemy.spriteId === "porco-primogenito"
      ? "dormir-porco-primogenito"
      : "dormir-porco-meio", enemy);
    if (action) return action;
  }

  if (enemy.spriteId === "porco-cacula") {
    const construction = available("construcao-porco");
    const constructionId = construction?.id;
    const needsConstruction = constructionId !== undefined && pigs.some((pig) => !pig.effects.some((effect) =>
      effect.kind === "stat"
      && effect.stat === "defense"
      && effect.sourceId === constructionId
      && (effect.turnsLeft ?? effect.roundsLeft ?? 0) > 0,
    ));
    if (construction && needsConstruction) {
      const action = actionFor(enemy, construction);
      if (isLegalAction(state, action)) return action;
    }

    const unstunnedTarget = pickTarget(state, enemy, directOpponents.filter((opponent) =>
      !opponent.effects.some((effect) => effect.kind === "stun"),
    ));
    if (unstunnedTarget) {
      const action = use("arremessar-tijolo", unstunnedTarget);
      if (action) return action;
    }
    return use("golpe-martelo-porco", pickTarget(state, enemy, directOpponents));
  }

  const hiddenOpponent = state.combatants.some((combatant) =>
    combatant.side !== enemy.side
    && combatant.alive
    && combatant.hp > 0
    && combatant.effects.some((effect) => effect.kind === "hidden"),
  );
  if (enemy.spriteId === "porco-primogenito" && opponents.length > 1 && !hiddenOpponent) {
    const action = use("arremessar-palha");
    if (action) return action;
  }
  return use(enemy.spriteId === "porco-primogenito"
    ? "golpe-forcado-porco"
    : "golpe-machado-porco", pickTarget(state, enemy, directOpponents));
}

function chooseGuardDogCombo(state: BattleState, enemy: CombatantState): PlayerAction | null {
  if (enemy.spriteId !== "cao-guarda") return null;
  const bark = enemy.abilities.find((ability) => ability.id === "latido-intimidador");
  const bite = enemy.abilities.find((ability) => ability.id === "mordida-defesa");
  if (!bark || !bite) return null;

  const criticalBuffActive = enemy.effects.some((effect) =>
    effect.kind === "stat"
    && effect.stat === "critRate"
    && effect.sourceId === bark.id,
  );
  const ability = criticalBuffActive ? bite : bark;
  if (isSealed(enemy, ability) || (enemy.abilityReadyRounds[ability.id] ?? 0) > state.round) return null;

  const target = criticalBuffActive
    ? pickTarget(state, enemy, state.combatants.filter((combatant) =>
      combatant.side !== enemy.side
      && combatant.alive
      && combatant.hp > 0
      && !combatant.effects.some((effect) => effect.kind === "hidden"),
    ))
    : enemy;
  const action = actionFor(enemy, ability, target);
  return isLegalAction(state, action) ? action : null;
}

function chooseCanineAction(state: BattleState, enemy: CombatantState): PlayerAction | null {
  const isMarkedDog = enemy.spriteId === "cao-marcado";
  const isRabidDog = enemy.spriteId === "cao-raivoso";
  if (!isMarkedDog && !isRabidDog) return null;

  const abilityId = isMarkedDog
    ? enemy.effects.some((effect) => effect.kind === "threat")
      || enemy.hp <= enemy.maxHp * 0.25
      ? "mordida-profunda-marcado"
      : "assumir-ameaca-cao"
    : enemy.effects.some((effect) =>
      effect.kind === "stat"
      && effect.stat === "attack"
      && effect.sourceId === "furia-desesperada-cao",
    ) || enemy.hp <= enemy.maxHp * 0.25
      ? "mordida-profunda-cao"
      : "furia-desesperada-cao";
  const ability = enemy.abilities.find((candidate) => candidate.id === abilityId);
  if (!ability) return null;

  const opponents = state.combatants.filter((combatant) =>
    combatant.side !== enemy.side
    && combatant.alive
    && combatant.hp > 0
    && !combatant.effects.some((effect) => effect.kind === "hidden"),
  );
  const threatened = opponents.filter((combatant) =>
    combatant.effects.some((effect) => effect.kind === "threat"),
  );
  const target = pickTarget(state, enemy, threatened.length > 0 ? threatened : opponents);
  const action = actionFor(enemy, ability, target);
  return isLegalAction(state, action) ? action : null;
}

function chooseRufusSupport(state: BattleState, enemy: CombatantState): PlayerAction | null {
  if (enemy.spriteId !== "rufus") return null;

  const aura = enemy.abilities.find((ability) => ability.id === "aura-inspiracao");
  const guardian = enemy.abilities.find((ability) => ability.id === "guardian-fiel");
  const allies = state.combatants.filter((combatant) =>
    combatant.side === enemy.side && combatant.alive && combatant.hp > 0,
  );
  const hasInspiration = (ally: CombatantState) => ally.effects.some((effect) =>
    effect.kind === "stat"
    && effect.stat === "critRate"
    && effect.sourceId === aura?.id,
  );

  if (aura && allies.some((ally) => !hasInspiration(ally))) {
    const action = actionFor(enemy, aura);
    if (isLegalAction(state, action)) return action;
  }

  const guarding = enemy.effects.some((effect) =>
    effect.kind === "threat" && effect.sourceId === guardian?.id,
  );
  if (guardian && !guarding) {
    const action = actionFor(enemy, guardian);
    if (isLegalAction(state, action)) return action;
  }

  return null;
}

function abilityDamagePotential(combatant: CombatantState, ability: AbilityDef): number {
  if (!ability.power || !ability.multiplier) return 0;
  const powerStat = ability.powerStat ?? (ability.power === "physical" ? "attack" : "imagination");
  const basePower = ability.combineAttackAndImagination
    ? stat(combatant, "attack") + stat(combatant, "imagination")
    : stat(combatant, powerStat);
  return basePower * ability.multiplier * (ability.hits ?? 1);
}

function strongestDamagePotential(state: BattleState, combatant: CombatantState): number {
  return Math.max(0, ...combatant.abilities
    .filter((ability) =>
      (combatant.abilityReadyRounds[ability.id] ?? 0) <= state.round && !isSealed(combatant, ability),
    )
    .map((ability) => abilityDamagePotential(combatant, ability)));
}

function healingAmount(
  state: BattleState,
  actor: CombatantState,
  ability: AbilityDef,
  target?: CombatantState,
): number {
  const owner = actor.summonOwnerId
    ? state.combatants.find((combatant) => combatant.id === actor.summonOwnerId)
    : undefined;
  return (ability.heal?.flat ?? 0)
    + (ability.heal?.stat ? stat(actor, ability.heal.stat) * (ability.heal.multiplier ?? 0) : 0)
    + (ability.heal?.targetStat && target
      ? stat(target, ability.heal.targetStat) * (ability.heal.multiplier ?? 0)
      : 0)
    + (ability.heal?.ownerStat && owner ? stat(owner, ability.heal.ownerStat) * (ability.heal.multiplier ?? 0) : 0)
    + actor.maxHp * (ability.healFractionOfMaxHp ?? 0);
}

function chooseChirpSupport(state: BattleState, enemy: CombatantState): PlayerAction | null {
  if (enemy.spriteId !== "chirp") return null;
  const allies = state.combatants.filter((combatant) =>
    combatant.side === enemy.side && combatant.alive && combatant.hp > 0,
  );
  const heal = enemy.abilities.find((ability) => ability.id === "melodia-graca");
  const actionSong = enemy.abilities.find((ability) => ability.id === "melodia-acao");
  const lowHealthTarget = allies
    .filter((ally) => ally.hp < ally.maxHp && ally.hp / ally.maxHp <= 0.4)
    .sort((left, right) => left.hp / left.maxHp - right.hp / right.maxHp)[0];

  if (heal && lowHealthTarget && healingAmount(state, enemy, heal) > 0) {
    const action = actionFor(enemy, heal, lowHealthTarget);
    if (lowHealthTarget.hp / lowHealthTarget.maxHp <= 0.25 && isLegalAction(state, action)) return action;
  }

  if (actionSong && (enemy.abilityReadyRounds[actionSong.id] ?? 0) <= state.round && !isSealed(enemy, actionSong)) {
    const target = allies
      .filter((ally) => ally.id !== enemy.id && ally.pa < (actionSong.cost ?? 10))
      .map((ally) => ({ ally, damage: strongestDamagePotential(state, ally) }))
      .filter(({ damage }) => damage > 0)
      .sort((left, right) => right.damage - left.damage)[0]?.ally;
    if (target) {
      const action = actionFor(enemy, actionSong, target);
      if (isLegalAction(state, action)) return action;
    }
  }

  if (heal && lowHealthTarget && healingAmount(state, enemy, heal) > 0) {
    const action = actionFor(enemy, heal, lowHealthTarget);
    if (isLegalAction(state, action)) return action;
  }
  return null;
}

function chooseClareSupport(state: BattleState, enemy: CombatantState): PlayerAction | null {
  if (enemy.spriteId !== "clare") return null;
  const allies = state.combatants.filter((combatant) =>
    combatant.side === enemy.side && combatant.alive && combatant.hp > 0,
  );
  const song = enemy.abilities.find((ability) => ability.id === "cancao-cura");
  const hymn = enemy.abilities.find((ability) => ability.id === "hino-protecao");
  const hymnDebuffActive = enemy.effects.some((effect) =>
    effect.kind === "stat"
    && effect.stat === "imagination"
    && effect.sourceId === hymn?.id
    && (effect.amount ?? 0) < 0,
  );

  if (hymn && !hymnDebuffActive) {
    const action = actionFor(enemy, hymn);
    if (isLegalAction(state, action)) return action;
  }

  if (song && healingAmount(state, enemy, song) > 0) {
    const target = [...allies]
      .sort((left, right) =>
        strongestDamagePotential(state, right) - strongestDamagePotential(state, left),
      )[0];
    if (target) {
      const action = actionFor(enemy, song, target);
      if (isLegalAction(state, action)) return action;
    }
  }
  return null;
}

function chooseTobySupport(state: BattleState, enemy: CombatantState): PlayerAction | null {
  if (enemy.spriteId !== "toby") return null;
  const bark = enemy.abilities.find((ability) => ability.id === "latido-motivacional");
  if (!bark || (enemy.abilityReadyRounds[bark.id] ?? 0) > state.round || isSealed(enemy, bark)) return null;

  const target = state.combatants
    .filter((combatant) =>
      combatant.side === enemy.side
      && combatant.id !== enemy.id
      && combatant.alive
      && combatant.hp > 0
      && combatant.hp < combatant.maxHp,
    )
    .sort((left, right) => left.hp / left.maxHp - right.hp / right.maxHp)[0];

  if (!target || healingAmount(state, enemy, bark, target) <= 0) return null;
  const action = actionFor(enemy, bark, target);
  return isLegalAction(state, action) ? action : null;
}

function wouldKnockOutTarget(state: BattleState, action: PlayerAction, targetId: string): boolean {
  const simulation = structuredClone(state);
  simulation.activeId = action.combatantId;
  try {
    applyAction(simulation, action);
  } catch (error) {
    if (error instanceof IllegalActionError) return false;
    throw error;
  }
  const target = simulation.combatants.find((combatant) => combatant.id === targetId);
  return !target || !target.alive || target.hp <= 0;
}

function chooseOliverAction(state: BattleState, enemy: CombatantState): PlayerAction | null {
  if (enemy.spriteId !== "oliver") return null;

  const shell = enemy.abilities.find((ability) => ability.id === "casco");
  if (shell
    && enemy.hp / enemy.maxHp <= (shell.healFractionOfMaxHp ?? 0.35)
    && !isSealed(enemy, shell)
    && (enemy.abilityReadyRounds[shell.id] ?? 0) <= state.round) {
    const action = actionFor(enemy, shell, enemy);
    if (isLegalAction(state, action)) return action;
  }

  const finisher = enemy.abilities.find((ability) => ability.id === "ir-com-tudo");
  if (finisher
    && !isSealed(enemy, finisher)
    && (enemy.abilityReadyRounds[finisher.id] ?? 0) <= state.round) {
    const targets = state.combatants
      .filter((target) =>
        target.side !== enemy.side
        && target.alive
        && target.hp > 0
        && !target.effects.some((effect) => effect.kind === "hidden"),
      )
      .sort((left, right) => left.hp - right.hp);
    for (const target of targets) {
      const action = actionFor(enemy, finisher, target);
      if (isLegalAction(state, action) && wouldKnockOutTarget(state, action, target.id)) {
        return action;
      }
    }
  }

  return { combatantId: enemy.id, kind: "pass" };
}

function actionFor(
  enemy: CombatantState,
  ability: AbilityDef,
  target?: CombatantState,
): PlayerAction {
  return {
    combatantId: enemy.id,
    kind: "ability",
    abilityId: ability.id,
    targetId: ability.target === "self" ? enemy.id : target?.id,
  };
}

function chooseBartholomewMark(state: BattleState, enemy: CombatantState): PlayerAction | null {
  const ability = enemy.abilities.find((candidate) => candidate.id === "cancao-sobre-justica");
  if (!ability || isSealed(enemy, ability) || (enemy.abilityReadyRounds[ability.id] ?? 0) > state.round) {
    return null;
  }
  let candidates = state.combatants.filter((combatant) =>
    combatant.side !== enemy.side
    && combatant.alive
    && combatant.hp > 0
    && !combatant.effects.some((effect) =>
      effect.kind === "hidden" || effect.kind === "witness",
    ),
  );
  const threatened = candidates.filter((combatant) =>
    combatant.effects.some((effect) => effect.kind === "threat"),
  );
  if (threatened.length > 0 && !ability.ignoreThreat && !enemy.passives.includes("fanatico")) {
    candidates = threatened;
  }
  const target = pickTarget(state, enemy, candidates);
  if (!target) return null;
  const action = actionFor(enemy, ability, target);
  return isLegalAction(state, action) ? action : null;
}

function chooseJusticeiroFinisher(state: BattleState, enemy: CombatantState): PlayerAction | null {
  const ability = enemy.abilities.find((candidate) => candidate.id === "golpe-final");
  if (!ability || isSealed(enemy, ability) || (enemy.abilityReadyRounds[ability.id] ?? 0) > state.round) {
    return null;
  }
  let targets = state.combatants.filter((combatant) =>
    combatant.side !== enemy.side
    && combatant.alive
    && combatant.hp > 0
    && combatant.hp / combatant.maxHp <= 0.25
    && !combatant.effects.some((effect) => effect.kind === "hidden")
    && combatant.effects.some((effect) => effect.kind === "witness"),
  );
  const threatened = targets.filter((combatant) =>
    combatant.effects.some((effect) => effect.kind === "threat"),
  );
  if (threatened.length > 0 && !ability.ignoreThreat && !enemy.passives.includes("fanatico")) {
    targets = threatened;
  }
  targets.sort((left, right) => left.hp - right.hp);
  for (const target of targets) {
    const action = actionFor(enemy, ability, target);
    if (isLegalAction(state, action)) return action;
  }
  return null;
}

function isMarketCorvus(enemy: CombatantState): boolean {
  return enemy.passives.includes("asa-invisivel-mercado");
}

function hasRoomForCorvusEmployees(
  state: BattleState,
  enemy: CombatantState,
  ability: AbilityDef,
): boolean {
  const summon = ability.summon;
  if (!summon) return false;
  const sourceId = `${enemy.id}:${ability.id}`;
  const sourceCount = state.combatants.filter((combatant) =>
    combatant.side === enemy.side && combatant.alive && combatant.summonSourceId === sourceId,
  ).length;
  const templateIds = new Set(summon.templates.map((template) => template.spriteId ?? template.id));
  const teamCount = state.combatants.filter((combatant) =>
    combatant.side === enemy.side
    && combatant.alive
    && templateIds.has(combatant.summonTemplateId ?? combatant.spriteId),
  ).length;
  const templateSlots = summon.maxAlivePerTemplate === undefined
    ? Number.POSITIVE_INFINITY
    : summon.templates.reduce((sum, template) => {
      const templateId = template.spriteId ?? template.id;
      const count = state.combatants.filter((combatant) =>
        combatant.side === enemy.side
        && combatant.alive
        && combatant.summonSourceId === sourceId
        && combatant.summonTemplateId === templateId,
      ).length;
      return sum + Math.max(0, summon.maxAlivePerTemplate! - count);
    }, 0);
  const slots = Math.max(0, Math.min(
    summon.count ?? 1,
    (summon.maxAlive ?? Number.POSITIVE_INFINITY) - sourceCount,
    templateSlots,
    (summon.teamMaxAlive ?? Number.POSITIVE_INFINITY) - teamCount,
  ));
  return slots >= summon.templates.length;
}

function chooseCorvusEconomyAction(state: BattleState, enemy: CombatantState): PlayerAction | null {
  if (!isMarketCorvus(enemy) || enemy.marketCrown) return null;

  const available = (ability: AbilityDef) =>
    !isSealed(enemy, ability) && (enemy.abilityReadyRounds[ability.id] ?? 0) <= state.round;
  const contract = enemy.abilities.find((ability) => ability.id === "contratacao");
  if (contract
    && available(contract)
    && enemy.marketGems >= 10
    && enemy.marketCoins >= 10
    && hasRoomForCorvusEmployees(state, enemy, contract)) {
    const action = actionFor(enemy, contract, enemy);
    if (isLegalAction(state, action)) return action;
  }

  const beforeGap = Math.abs(enemy.marketGems - enemy.marketCoins);
  const actions: Array<{ action: PlayerAction; improvement: number }> = [];
  const consider = (action: PlayerAction, gemsAfter: number, coinsAfter: number) => {
    if (!isLegalAction(state, action)) return;
    const improvement = beforeGap - Math.abs(gemsAfter - coinsAfter);
    if (improvement > 0) actions.push({ action, improvement });
  };

  const spear = enemy.abilities.find((ability) => ability.id === "lanca-da-oferta");
  if (spear && available(spear)) {
    let targets = state.combatants.filter((combatant) =>
      combatant.side !== enemy.side
      && combatant.alive
      && combatant.hp > 0
      && !combatant.effects.some((effect) => effect.kind === "hidden")
      && !isProtectedFromImaginaryAttack(enemy, combatant, spear),
    );
    const threatened = targets.filter((combatant) =>
      combatant.effects.some((effect) => effect.kind === "threat"),
    );
    if (threatened.length > 0 && !spear.ignoreThreat && !enemy.passives.includes("fanatico")) {
      targets = threatened;
    }
    const target = pickTarget(state, enemy, targets);
    if (target) {
      const spendsGems = enemy.marketGems >= 5;
      const action = actionFor(enemy, spear, target);
      consider(
        action,
        enemy.marketGems - (spendsGems ? 5 : 0),
        Math.min(100, enemy.marketCoins + (spendsGems ? 7 : 1)),
      );
    }
  }

  const demand = enemy.abilities.find((ability) => ability.id === "braco-da-demanda");
  if (demand && available(demand) && enemy.marketCoins >= 10) {
    const allies = state.combatants.filter((combatant) =>
      combatant.side === enemy.side
      && combatant.alive
      && combatant.hp > 0
      && !combatant.effects.some((effect) => effect.kind === "hidden"),
    );
    const target = allies.find((ally) => ally.summonOwnerId !== enemy.id) ?? allies[0];
    if (target) {
      const healingInstances = target.summonOwnerId === enemy.id ? 8 : allies.length * 3;
      const action = actionFor(enemy, demand, target);
      consider(
        action,
        Math.min(100, enemy.marketGems + healingInstances),
        enemy.marketCoins - 10,
      );
    }
  }

  if (contract && available(contract) && enemy.marketGems < 100) {
    consider(
      actionFor(enemy, contract, enemy),
      enemy.marketGems + 1,
      enemy.marketCoins,
    );
  }

  actions.sort((left, right) => right.improvement - left.improvement);
  return actions[0]?.action ?? null;
}

function chooseSpecialEnemyAction(state: BattleState, enemy: CombatantState): PlayerAction | null {
  const opponents = state.combatants.filter((combatant) =>
    combatant.side !== enemy.side
    && combatant.alive
    && combatant.hp > 0
    && !combatant.effects.some((effect) => effect.kind === "hidden"),
  );
  const allies = state.combatants.filter((combatant) =>
    combatant.side === enemy.side && combatant.alive && combatant.hp > 0,
  );
  const findAbility = (id: string) => enemy.abilities.find((ability) => ability.id === id);
  const useAbility = (id: string, target?: CombatantState) => {
    const ability = findAbility(id);
    if (!ability) return null;
    const action = actionFor(enemy, ability, target);
    return isLegalAction(state, action) ? action : null;
  };

  if (enemy.spriteId === "morte") {
    const marked = opponents.find((target) =>
      target.effects.some((effect) => effect.kind === "death-omen" && effect.sourceId === "morte"),
    );
    if (!marked) {
      for (const target of opponents) {
        const action = useAbility("pressagio", target);
        if (action) return action;
      }
    } else {
      const action = useAbility("corte-do-ceifador", marked);
      if (action) return action;
    }
  }

  if (enemy.spriteId === "guerra") {
    const fury = enemy.effects.find((effect) => effect.kind === "fury")?.amount ?? 0;
    const preferred = fury >= 5
      ? ["arte-guerra", "golpe-furia", "corte-lendario"]
      : fury >= 2
        ? ["golpe-furia", "corte-lendario"]
        : ["corte-lendario"];
    for (const abilityId of preferred) {
      const action = useAbility(abilityId, pickTarget(state, enemy, opponents));
      if (action) return action;
    }
  }

  if (enemy.spriteId === "peste") {
    if (opponents.some((target) => target.effects.some((effect) => effect.kind === "plague"))) {
      const swarm = findAbility("enxame");
      if (swarm) {
        const action = actionFor(enemy, swarm);
        if (isLegalAction(state, action)) return action;
      }
    }
    const uninfected = opponents.filter((target) =>
      !target.effects.some((effect) => effect.kind === "plague"),
    );
    for (const target of uninfected) {
      const action = useAbility("plantar-praga", target);
      if (action) return action;
    }
    const swarm = findAbility("enxame");
    if (swarm) {
      const action = actionFor(enemy, swarm);
      if (isLegalAction(state, action)) return action;
    }
  }

  if (enemy.spriteId === "fome") {
    const share = findAbility("dar-parte");
    const needyAlly = allies
      .filter((ally) => ally.id !== enemy.id && ally.maxHp - ally.hp >= enemy.maxHp * 0.2)
      .sort((left, right) => left.hp / left.maxHp - right.hp / right.maxHp)[0];
    if (share && needyAlly && enemy.hp > enemy.maxHp * 0.2) {
      const action = actionFor(enemy, share, needyAlly);
      if (isLegalAction(state, action)) return action;
    }
    const target = opponents.find((opponent) =>
      opponent.effects.some((effect) => effect.kind === "stat" && (effect.amount ?? 0) > 0),
    ) ?? pickTarget(state, enemy, opponents);
    if (target) {
      const action = useAbility("grito-vazio", target);
      if (action) return action;
    }
  }

  if (enemy.spriteId === "guardia-lago") {
    const wholeTeamHeal = findAbility("fruto-compaixao");
    if (wholeTeamHeal) {
      const action = actionFor(enemy, wholeTeamHeal);
      if (isLegalAction(state, action)) return action;
    }
    const singleHeal = findAbility("beijo-amor");
    const target = [...allies].sort((left, right) =>
      left.hp / left.maxHp - right.hp / right.maxHp,
    )[0];
    if (singleHeal && target) {
      const action = actionFor(enemy, singleHeal, target);
      if (isLegalAction(state, action)) return action;
    }
  }

  return null;
}

function chooseCharleyAction(state: BattleState, charley: CombatantState): PlayerAction {
  const opponents = state.combatants.filter((combatant) =>
    combatant.side !== charley.side
    && combatant.alive
    && combatant.hp > 0
    && !combatant.effects.some((effect) => effect.kind === "hidden"),
  );
  const threatened = opponents.filter((combatant) =>
    combatant.effects.some((effect) => effect.kind === "threat"),
  );
  const ability = (id: string) => charley.abilities.find((candidate) => candidate.id === id);
  const use = (id: string): PlayerAction | null => {
    const selected = ability(id);
    if (!selected) return null;
    const candidates = selected.ignoreThreat || threatened.length === 0 ? opponents : threatened;
    const target = pickTarget(state, charley, candidates);
    const tunnelSelfTarget = id === "cavar-tunel" && hidden;
    const action: PlayerAction = {
      combatantId: charley.id,
      kind: "ability",
      abilityId: selected.id,
      targetId: selected.target === "self" || tunnelSelfTarget ? charley.id : target?.id,
    };
    return isLegalAction(state, action) ? action : null;
  };
  const hidden = charley.effects.some((effect) => effect.kind === "hidden");
  const depth = charley.charleyDepth ?? 0;
  if (depth > 0 && (depth === 3 || !hidden)) {
    const emerge = use("emergir");
    if (emerge) return emerge;
  }
  if (hidden || depth === 0) {
    if (!hidden && !charley.effects.some((effect) =>
      effect.kind === "stat" && effect.stat === "defense" && effect.sourceId === "golpe-com-pa",
    )) {
      const shovel = use("golpe-com-pa");
      if (shovel) return shovel;
    }
    const tunnel = use("cavar-tunel");
    if (tunnel) return tunnel;
  }
  const shovel = use("golpe-com-pa");
  if (shovel) return shovel;
  return { combatantId: charley.id, kind: "pass" };
}

function chooseMeloraAction(state: BattleState, melora: CombatantState): PlayerAction {
  const ability = (id: string) => melora.abilities.find((candidate) => candidate.id === id);
  const action = (id: string, targetId?: string): PlayerAction | null => {
    const selected = ability(id);
    if (!selected) return null;
    const candidate: PlayerAction = {
      combatantId: melora.id,
      kind: "ability",
      abilityId: selected.id,
      targetId: selected.target === "self" ? melora.id : targetId,
    };
    return isLegalAction(state, candidate) ? candidate : null;
  };
  const sideCombatants = state.combatants.filter((combatant) =>
    combatant.side === melora.side && combatant.alive && combatant.hp > 0,
  );
  const hiveAlive = sideCombatants.some((combatant) => combatant.spriteId === "colmeia-real");
  if (!hiveAlive) {
    const summon = action("conjurar-colmeia");
    if (summon) return summon;
  }
  const opponents = state.combatants.filter((combatant) =>
    combatant.side !== melora.side
    && combatant.alive
    && combatant.hp > 0
    && !combatant.effects.some((effect) => effect.kind === "hidden"),
  );
  const threatened = opponents.filter((combatant) =>
    combatant.effects.some((effect) => effect.kind === "threat"),
  );
  const targets = threatened.length > 0 ? threatened : opponents;
  const target = pickTarget(state, melora, targets);
  if (!target) return { combatantId: melora.id, kind: "pass" };
  const ownedDrones = sideCombatants.filter((combatant) =>
    combatant.summonOwnerId === melora.id && combatant.spriteId === "enxame-zangoes",
  );
  if ((melora.meloraPollen ?? 0) >= 2 && ownedDrones.length > 0) {
    const spear = action("lanca-da-rainha", target.id);
    if (spear) return spear;
  }
  const dance = action("danca-da-colmeia", target.id);
  return dance ?? { combatantId: melora.id, kind: "pass" };
}

function chooseMeloraServantAction(state: BattleState, servant: CombatantState): PlayerAction {
  const ability = servant.abilities[0];
  if (!ability) return { combatantId: servant.id, kind: "pass" };
  if (servant.passives.includes("melora-hive") || servant.passives.includes("melora-worker")) {
    const action: PlayerAction = {
      combatantId: servant.id,
      kind: "ability",
      abilityId: ability.id,
    };
    return isLegalAction(state, action) ? action : { combatantId: servant.id, kind: "pass" };
  }
  const opponents = state.combatants.filter((combatant) =>
    combatant.side !== servant.side
    && combatant.alive
    && combatant.hp > 0
    && !combatant.effects.some((effect) => effect.kind === "hidden"),
  );
  const threatened = opponents.filter((combatant) =>
    combatant.effects.some((effect) => effect.kind === "threat"),
  );
  const targets = threatened.length > 0 ? threatened : opponents;
  const target = [...targets].sort((left, right) => {
    const leftHasStingMark = left.effects.some((effect) => effect.kind === "ferron-mark");
    const rightHasStingMark = right.effects.some((effect) => effect.kind === "ferron-mark");
    return Number(rightHasStingMark) - Number(leftHasStingMark) || left.hp - right.hp;
  })[0];
  const action: PlayerAction = {
    combatantId: servant.id,
    kind: "ability",
    abilityId: ability.id,
    targetId: target?.id,
  };
  return target && isLegalAction(state, action)
    ? action
    : { combatantId: servant.id, kind: "pass" };
}

export function chooseEnemyAction(state: BattleState, enemy: CombatantState): PlayerAction {
  if (enemy.passives.includes("melora-automatic-summon")) {
    return chooseMeloraServantAction(state, enemy);
  }
  if (enemy.passives.includes("caca-ao-tesouro")) {
    return chooseCharleyAction(state, enemy);
  }
  if (enemy.passives.includes("estoque-real")) {
    return chooseMeloraAction(state, enemy);
  }
  if (enemy.spriteId === "camundongo-domestico") {
    const allies = state.combatants.filter((combatant) =>
      combatant.side === enemy.side
      && combatant.id !== enemy.id
      && combatant.alive
      && combatant.hp > 0,
    );
    if (allies.length > 0) {
      const cheese = enemy.abilities.find((ability) => ability.id === "comer-queijo");
      const action: PlayerAction = {
        combatantId: enemy.id,
        kind: "ability",
        abilityId: cheese?.id,
        targetId: enemy.id,
      };
      return cheese && isLegalAction(state, action)
        ? action
        : { combatantId: enemy.id, kind: "pass" };
    }

    const opponents = state.combatants.filter((combatant) =>
      combatant.side !== enemy.side
      && combatant.alive
      && combatant.hp > 0
      && !combatant.effects.some((effect) => effect.kind === "hidden"),
    );
    const threatened = opponents.filter((combatant) =>
      combatant.effects.some((effect) => effect.kind === "threat"),
    );
    const target = pickTarget(state, enemy, threatened.length > 0 ? threatened : opponents);
    const attack = enemy.abilities.find((ability) => ability.id === "mao-leve");
    const action: PlayerAction = {
      combatantId: enemy.id,
      kind: "ability",
      abilityId: attack?.id,
      targetId: target?.id,
    };
    return attack && target && isLegalAction(state, action)
      ? action
      : { combatantId: enemy.id, kind: "pass" };
  }

  if (enemy.passives.includes("maple-bully")
    && !enemy.effects.some((effect) => effect.kind === "hidden")
    && enemy.lastHiddenExitRound !== state.round) {
    const hide = enemy.abilities.find((ability) => ability.id === "maple-esconder");
    if (hide) {
      const action: PlayerAction = {
        combatantId: enemy.id,
        kind: "ability",
        abilityId: hide.id,
        targetId: enemy.id,
      };
      if (isLegalAction(state, action)) return action;
    }
  }
  if (enemy.passives.includes("sono-eterno") || enemy.passives.includes("sono-eterno-chefe")) {
    const previousTurns = state.actions.filter((action) => action.combatantId === enemy.id).length;
    if ((enemy.passives.includes("sono-eterno") || enemy.passives.includes("sono-eterno-chefe"))
      && !enemy.passives.includes("siege-no-alternate-skip")
      && !enemy.passives.includes("equipment-pele-besta")
      && previousTurns > 0
      && previousTurns % 2 === 1) {
      return { combatantId: enemy.id, kind: "pass" };
    }
    const dreamAction = chooseDreamManifestation(state, enemy);
    if (dreamAction) return dreamAction;

    const opponents = state.combatants.filter((combatant) =>
      combatant.side !== enemy.side
      && combatant.alive
      && combatant.hp > 0
      && !combatant.effects.some((effect) => effect.kind === "hidden"),
    );
    const threatened = opponents.filter((combatant) =>
      combatant.effects.some((effect) => effect.kind === "threat"),
    );
    const validTargets = threatened.length > 0 ? threatened : opponents;
    const bleedingTargets = validTargets.filter((combatant) =>
      combatant.effects.some((effect) => effect.kind === "bleed"),
    );
    const target = bleedingTargets.length > 0
      ? bleedingTargets.sort((left, right) => left.hp - right.hp)[0]
      : pickTarget(state, enemy, validTargets);
    const abilities = enemy.abilities.filter((ability) =>
      ((ability.target === "enemy" || ability.target === "enemies") || ability.id.startsWith("equip-"))
      && (enemy.abilityReadyRounds[ability.id] ?? 0) <= state.round
      && !isSealed(enemy, ability)
      && (!ability.transferDebuff || hasTransferableDebuff(enemy)),
    );
    const firstAbilityIndex = abilities.length > 0
      ? Math.abs(state.rng ^ previousTurns) % abilities.length
      : 0;
    for (let offset = 0; offset < abilities.length; offset += 1) {
      const ability = abilities[(firstAbilityIndex + offset) % abilities.length];
      if (!ability) continue;
      const abilityTargets = ability.power === "imaginary"
        ? validTargets.filter((candidate) => !isProtectedFromImaginaryAttack(enemy, candidate, ability))
        : validTargets;
      const target = bleedingTargets
        .filter((candidate) => abilityTargets.some((eligible) => eligible.id === candidate.id))
        .sort((left, right) => left.hp - right.hp)[0]
        ?? pickTarget(state, enemy, abilityTargets);
      const action: PlayerAction = {
        combatantId: enemy.id,
        kind: "ability",
        abilityId: ability.id,
        targetId: ability.target === "enemy" || ability.target === "any"
          ? target?.id
          : ability.target === "self" ? enemy.id : undefined,
      };
      if (isLegalAction(state, action)) return action;
    }
  }

  const oliverAction = chooseOliverAction(state, enemy);
  if (oliverAction) return oliverAction;

  if (enemy.pendingAttack) {
    if (enemy.pendingAttack.area) {
      const action: PlayerAction = {
        combatantId: enemy.id,
        kind: "ability",
        abilityId: enemy.pendingAttack.abilityId,
      };
      if (isLegalAction(state, action)) return action;
    }
    const target = state.combatants.find((combatant) => combatant.id === enemy.pendingAttack?.targetId);
    if (target?.alive && !target.effects.some((effect) => effect.kind === "hidden")) {
      const action: PlayerAction = {
        combatantId: enemy.id,
        kind: "ability",
        abilityId: enemy.pendingAttack.abilityId,
        targetId: enemy.pendingAttack.targetId,
      };
      if (isLegalAction(state, action)) return action;
    }
  }
  const barricadeAction = choosePatriarchBarricade(state, enemy);
  if (barricadeAction) return barricadeAction;
  const crocodileAction = chooseCrocodileAction(state, enemy);
  if (crocodileAction) return crocodileAction;
  const pigFamilyAction = choosePigFamilyAction(state, enemy);
  if (pigFamilyAction) return pigFamilyAction;
  const guardDogAction = chooseGuardDogCombo(state, enemy);
  if (guardDogAction) return guardDogAction;
  const canineAction = chooseCanineAction(state, enemy);
  if (canineAction) return canineAction;
  const rufusAction = chooseRufusSupport(state, enemy);
  if (rufusAction) return rufusAction;
  const chirpAction = chooseChirpSupport(state, enemy);
  if (chirpAction) return chirpAction;
  const clareAction = chooseClareSupport(state, enemy);
  if (clareAction) return clareAction;
  const tobyAction = chooseTobySupport(state, enemy);
  if (tobyAction) return tobyAction;
  const alchemyAction = chooseAlchemyCombo(state, enemy);
  if (alchemyAction) return alchemyAction;
  if (enemy.spriteId === "bartholomew") {
    const markingAction = chooseBartholomewMark(state, enemy);
    if (markingAction) return markingAction;
  }
  if (enemy.spriteId === "justiceiro") {
    const finisherAction = chooseJusticeiroFinisher(state, enemy);
    if (finisherAction) return finisherAction;
  }
  const specialEnemyAction = chooseSpecialEnemyAction(state, enemy);
  if (specialEnemyAction) return specialEnemyAction;
  const corvusAction = chooseCorvusEconomyAction(state, enemy);
  if (corvusAction) return corvusAction;
  const serpentAction = chooseSerpentCombo(state, enemy);
  if (serpentAction && isLegalAction(state, serpentAction)) return serpentAction;

  const livingAllies = state.combatants.filter(
    (combatant) => combatant.side === enemy.side && combatant.alive && combatant.hp > 0,
  );
  const opponents = state.combatants.filter((combatant) =>
    combatant.side !== enemy.side
    && combatant.alive
    && combatant.hp > 0
    && !combatant.effects.some((effect) => effect.kind === "hidden"),
  );
  const allOpponents = state.combatants.filter((combatant) =>
    combatant.side !== enemy.side
    && combatant.alive
    && combatant.hp > 0,
  );
  if (enemy.spriteId.includes("oswaldo")) {
    const curse = enemy.abilities.find((ability) => ability.id === "maldicao");
    const threatenedOpponents = opponents.filter((combatant) =>
      combatant.effects.some((effect) => effect.kind === "threat"),
    );
    const curseTargets = threatenedOpponents.length > 0 && !enemy.passives.includes("fanatico")
      ? threatenedOpponents
      : opponents;
    if (curse) {
      for (const target of curseTargets.filter((combatant) =>
        !combatant.effects.some((effect) => effect.kind === "malediction" && effect.sourceId === "maldicao"),
      )) {
        const action: PlayerAction = {
          combatantId: enemy.id,
          kind: "ability",
          abilityId: curse.id,
          targetId: target.id,
        };
        if (isLegalAction(state, action)) return action;
      }
    }

    const barrier = enemy.abilities.find((ability) => ability.id === "barreira-magica");
    if (barrier && livingAllies.some((ally) =>
      !ally.effects.some((effect) => effect.kind === "imaginary-barrier"),
    )) {
      const action: PlayerAction = {
        combatantId: enemy.id,
        kind: "ability",
        abilityId: barrier.id,
      };
      if (isLegalAction(state, action)) return action;
    }
  }
  const choices = enemy.abilities.flatMap((ability): AbilityChoice[] => {
    if (enemy.spriteId === "justiceiro" && ability.id === "golpe-final") return [];
    if ((enemy.abilityReadyRounds[ability.id] ?? 0) > state.round) return [];
    if (isSealed(enemy, ability)) return [];
    if (ability.transferDebuff && !hasTransferableDebuff(enemy)) return [];
    if (ability.copyLastAbility && (!state.lastAbility?.power || !state.lastAbility.multiplier)) return [];
    if (ability.useBelowHealthFraction !== undefined
      && enemy.hp / enemy.maxHp >= ability.useBelowHealthFraction) return [];
    if (ability.summon) {
      const sourceId = `${enemy.id}:${ability.id}`;
      const sourceCount = state.combatants.filter((combatant) =>
        combatant.side === enemy.side
        && combatant.alive
        && combatant.summonSourceId === sourceId,
      ).length;
      const templateIds = new Set(ability.summon.templates.map((template) => template.spriteId ?? template.id));
      const teamCount = state.combatants.filter((combatant) =>
        combatant.side === enemy.side
        && combatant.alive
        && templateIds.has(combatant.summonTemplateId ?? combatant.spriteId),
      ).length;
      if (sourceCount >= (ability.summon.maxAlive ?? Number.POSITIVE_INFINITY)
        || teamCount >= (ability.summon.teamMaxAlive ?? Number.POSITIVE_INFINITY)) return [];
    }

    let targets: CombatantState[] = [];
    if (ability.target === "enemy") {
      const eligibleOpponents = ability.canTargetHidden ? allOpponents : opponents;
      const threatened = eligibleOpponents.filter((target) => target.effects.some((effect) => effect.kind === "threat"));
      targets = threatened.length > 0 && !ability.ignoreThreat && !enemy.passives.includes("fanatico")
        ? threatened
        : eligibleOpponents;
    } else if (ability.target === "ally" || ability.target === "allies") {
      targets = ability.target === "ally" && !ability.canTargetHidden
        ? livingAllies.filter((target) => !target.effects.some((effect) => effect.kind === "hidden"))
        : livingAllies;
    } else if (ability.target === "self") {
      targets = [enemy];
    } else if (ability.target === "enemies") {
      targets = opponents;
    } else if (ability.target === "any") {
      targets = ability.canTargetHidden
        ? [...livingAllies, ...allOpponents]
        : [...livingAllies, ...opponents]
          .filter((target) => !target.effects.some((effect) => effect.kind === "hidden"));
    }

    if (ability.id === "dar-parte") {
      targets = targets.filter((target) => target.id !== enemy.id);
    }

    if (alreadyMarkedOrBuffed(enemy)
      && (ability.id === "fruto-tentacao" || ability.id === "fruto-chefe"
        || serpentKissAbilityIds.has(ability.id))) {
      targets = targets.filter((target) => target.side !== enemy.side);
    }

    if ((ability.target === "enemy" || ability.target === "ally" || ability.target === "self")
      && targets.length === 0) return [];
    if (ability.targetMustHaveClass) {
      targets = targets.filter((target) => target.combatClass === ability.targetMustHaveClass);
      if (targets.length === 0) return [];
    }
    if (ability.targetSpeedGreaterThanActor) {
      targets = targets.filter((target) => stat(target, "speed") > stat(enemy, "speed"));
      if (targets.length === 0) return [];
    }
    if (ability.targetMustHaveEffect) {
      targets = targets.filter((target) =>
        target.effects.some((effect) => effect.kind === ability.targetMustHaveEffect),
      );
      if (!targets.length) return [];
    }
    if (ability.power === "imaginary") {
      targets = targets.filter((target) => !isProtectedFromImaginaryAttack(enemy, target, ability));
      if (targets.length === 0) return [];
    }

    const power = ability.copyLastAbility ? state.lastAbility?.power : ability.power;
    const multiplier = ability.copyLastAbility
      ? (state.lastAbility?.multiplier ?? 0) * 0.5
      : ability.multiplier;
    let score = power && multiplier
      ? multiplier * (power === "physical" ? stat(enemy, "attack") : stat(enemy, "imagination"))
      : 0;
    if (ability.hits && power && multiplier) score *= ability.hits;
    if (ability.target === "enemies") score *= Math.max(targets.length, 1);
    if (ability.heal || ability.healFractionOfMaxHp) {
      const owner = enemy.summonOwnerId
        ? state.combatants.find((combatant) => combatant.id === enemy.summonOwnerId)
        : undefined;
      const healAmount = (ability.heal?.flat ?? 0)
        + (ability.heal?.stat ? stat(enemy, ability.heal.stat) * (ability.heal.multiplier ?? 0) : 0)
        + (ability.heal?.ownerStat && owner
          ? stat(owner, ability.heal.ownerStat) * (ability.heal.multiplier ?? 0)
          : 0)
        + enemy.maxHp * (ability.healFractionOfMaxHp ?? 0);
      const missingHp = targets.reduce((sum, target) => sum + Math.max(0, target.maxHp - target.hp), 0);
      score += Math.min(healAmount * Math.max(targets.length, 1), missingHp) * 2;
    }
    if ((ability.effects ?? []).some((effect) =>
      effect.kind === "stat"
      || effect.kind === "threat"
      || effect.kind === "scene-swap-tragedy"
      || effect.kind === "scene-swap-comedy",
    )) {
      const alreadyApplied = targets.some((target) => (ability.effects ?? []).every((effect) =>
        target.effects.some((activeEffect) =>
          activeEffect.kind === effect.kind
          && activeEffect.stat === effect.stat
          && activeEffect.amount === effect.amount,
        ),
      ));
      score += alreadyApplied ? -20 : power ? 5 : 25;
    }
    if (ability.effects?.some((effect) => effect.kind === "bleed" || effect.kind === "stun")) score += 12;
    if (ability.randomSecondaryTargetMultiplier && targets.length > 1 && power) {
      score += ability.randomSecondaryTargetMultiplier
        * (power === "physical" ? stat(enemy, "attack") : stat(enemy, "imagination"));
    }
    if (ability.prepareNextAttackMultiplier) {
      score += 20;
      if (ability.prepareNextAttackArea && targets.length > 1) {
        score += ability.prepareNextAttackMultiplier * stat(enemy, "attack") * targets.length;
      }
    }
    if (ability.summon) score += 55;
    if (ability.condemnation) {
      const removableEffects = state.combatants
        .filter((combatant) => combatant.side !== enemy.side && combatant.alive && combatant.hp > 0)
        .reduce((total, combatant) => total + combatant.effects.length, 0);
      score = removableEffects > 0 ? Math.min(10, removableEffects * 2) : -1;
    }

    const target = pickTarget(state, enemy, targets);
    return [{ ability, target, score }];
  });
  choices.sort((left, right) => right.score - left.score);
  for (const choice of choices) {
    const action: PlayerAction = {
      combatantId: enemy.id,
      kind: "ability",
      abilityId: choice.ability.id,
      targetId: choice.ability.target === "self"
        ? enemy.id
        : choice.ability.target === "enemy"
          || choice.ability.target === "ally"
          || choice.ability.target === "any"
          ? choice.target?.id
          : undefined,
    };
    if (isLegalAction(state, action)) return action;
  }
  return { combatantId: enemy.id, kind: "pass" };
}
