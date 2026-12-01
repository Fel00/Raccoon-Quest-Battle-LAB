import {
  applyAction,
  IllegalActionError,
  stat,
  type AbilityDef,
  type BattleState,
  type CombatantState,
  type PlayerAction,
} from "@raccoon/combat-engine";

function isLegalAction(state: BattleState, action: PlayerAction): boolean {
  const simulation = structuredClone(state);
  simulation.activeId = action.combatantId;
  try {
    applyAction(simulation, action);
    return true;
  } catch (error) {
    if (error instanceof IllegalActionError) return false;
    throw error;
  }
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

type AbilityChoice = {
  ability: CombatantState["abilities"][number];
  target: CombatantState | undefined;
  score: number;
};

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
  const action = (
    ability: CombatantState["abilities"][number],
    target?: CombatantState,
  ): PlayerAction => ({
    combatantId: enemy.id,
    kind: "ability",
    abilityId: ability.id,
    targetId: target?.id,
  });

  if (markedOpponents.length > 0) {
    return action(kiss, pickTarget(state, enemy, markedOpponents));
  }
  if (markedAllies.length === 0 && unmarkedAllies.length > 0) {
    return action(fruit, pickTarget(state, enemy, unmarkedAllies));
  }
  if (markedOpponents.length === 0 && unmarkedOpponents.length > 0) {
    return action(fruit, pickTarget(state, enemy, unmarkedOpponents));
  }
  if (markedAllies.length > 0) {
    return action(kiss, pickTarget(state, enemy, markedAllies));
  }
  return null;
}

export function chooseEnemyAction(state: BattleState, enemy: CombatantState): PlayerAction {
  if (enemy.passives.includes("sono-eterno") || enemy.passives.includes("sono-eterno-chefe")) {
    const previousTurns = state.actions.filter((action) => action.combatantId === enemy.id).length;
    if ((enemy.passives.includes("sono-eterno") || enemy.passives.includes("sono-eterno-chefe"))
      && !enemy.passives.includes("siege-no-alternate-skip")
      && !enemy.passives.includes("equipment-pele-besta")
      && previousTurns > 0
      && previousTurns % 2 === 1) {
      return { combatantId: enemy.id, kind: "pass" };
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
    if (ability.target === "enemies") score *= Math.max(targets.length, 1);
    if (ability.heal || ability.healFractionOfMaxHp) {
      const healAmount = (ability.heal?.flat ?? 0)
        + (ability.heal?.stat ? stat(enemy, ability.heal.stat) * (ability.heal.multiplier ?? 0) : 0)
        + enemy.maxHp * (ability.healFractionOfMaxHp ?? 0);
      const missingHp = targets.reduce((sum, target) => sum + Math.max(0, target.maxHp - target.hp), 0);
      score += Math.min(healAmount * Math.max(targets.length, 1), missingHp) * 2;
    }
    if ((ability.effects ?? []).some((effect) => effect.kind === "stat" || effect.kind === "threat")) {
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
    if (ability.prepareNextAttackMultiplier) score += 20;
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
      targetId: choice.ability.target === "self" ? enemy.id : choice.target?.id,
    };
    if (isLegalAction(state, action)) return action;
  }
  return { combatantId: enemy.id, kind: "pass" };
}
