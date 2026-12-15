import type {
  BattleEvent,
  CombatantState,
  PlayerAction,
} from "@raccoon/combat-engine";

type HighlightCombatant = Pick<
  CombatantState,
  "id" | "name" | "side" | "spriteId" | "spriteFolder"
>;

type HighlightSource = {
  combatants: readonly (HighlightCombatant & Pick<CombatantState, "alive" | "defeatHandled">)[];
  events: readonly BattleEvent[];
  actions: readonly Pick<PlayerAction, "combatantId">[];
};

export interface CombatHighlight {
  id: string;
  title: string;
  performer?: HighlightCombatant;
  value: string;
}

type MetricId =
  | "damage-dealt"
  | "largest-hit"
  | "damage-received"
  | "healing-received"
  | "healing-done"
  | "largest-heal"
  | "opponents-defeated"
  | "turns-taken";

function eventText(event: BattleEvent, key: string): string | undefined {
  const value = event[key];
  return typeof value === "string" ? value : undefined;
}

function eventAmount(event: BattleEvent): number {
  const amount = event.amount;
  return typeof amount === "number" && Number.isFinite(amount) ? Math.max(0, amount) : 0;
}

function displayAmount(amount: number): string {
  return `${Math.round(amount).toLocaleString("pt-BR")} PV`;
}

export function buildCombatHighlights(battle: HighlightSource): CombatHighlight[] {
  const eligibleCombatants = battle.combatants;
  const eligibleById = new Map(eligibleCombatants.map((combatant) => [combatant.id, combatant]));
  const scores = new Map<MetricId, Map<string, number>>();
  const metricIds: MetricId[] = [
    "damage-dealt",
    "largest-hit",
    "damage-received",
    "healing-received",
    "healing-done",
    "largest-heal",
    "opponents-defeated",
    "turns-taken",
  ];

  for (const id of metricIds) {
    scores.set(id, new Map(eligibleCombatants.map((combatant) => [combatant.id, 0])));
  }

  const addScore = (metric: MetricId, combatantId: string | undefined, amount: number) => {
    const metricScores = scores.get(metric);
    if (!combatantId || !metricScores?.has(combatantId)) return;
    metricScores.set(combatantId, (metricScores.get(combatantId) ?? 0) + amount);
  };
  const addMaximum = (metric: MetricId, combatantId: string | undefined, amount: number) => {
    const metricScores = scores.get(metric);
    if (!combatantId || !metricScores?.has(combatantId)) return;
    metricScores.set(combatantId, Math.max(metricScores.get(combatantId) ?? 0, amount));
  };

  for (const event of battle.events) {
    if (event.type === "damage") {
      const amount = eventAmount(event);
      if (amount <= 0) continue;

      const attackerId = eventText(event, "attackerId");
      const targetId = eventText(event, "targetId");
      const attacker = attackerId ? eligibleById.get(attackerId) : undefined;
      const target = targetId ? battle.combatants.find((combatant) => combatant.id === targetId) : undefined;
      if (attacker && target && attacker.side !== target.side) {
        addScore("damage-dealt", attacker.id, amount);
        addMaximum("largest-hit", attacker.id, amount);
      }
      addScore("damage-received", targetId, amount);
    } else if (event.type === "bleed-damage") {
      addScore("damage-received", eventText(event, "combatantId"), eventAmount(event));
    } else if (event.type === "healed") {
      const amount = eventAmount(event);
      addScore("healing-received", eventText(event, "targetId"), amount);
      addScore("healing-done", eventText(event, "healerId"), amount);
      addMaximum("largest-heal", eventText(event, "healerId"), amount);
    } else if (event.type === "combatant-defeated") {
      const victim = battle.combatants.find((combatant) =>
        combatant.id === eventText(event, "combatantId"),
      );
      const killerId = eventText(event, "killerId");
      if (victim && killerId && victim.side !== eligibleById.get(killerId)?.side) {
        addScore("opponents-defeated", killerId, 1);
      }
    }
  }

  for (const action of battle.actions) {
    addScore("turns-taken", action.combatantId, 1);
  }

  const definitions: Array<{ id: MetricId; title: string; format: (amount: number) => string }> = [
    { id: "damage-dealt", title: "Causou mais dano total", format: displayAmount },
    { id: "largest-hit", title: "Causou maior instância de dano único", format: displayAmount },
    { id: "damage-received", title: "Recebeu mais dano", format: displayAmount },
    { id: "healing-received", title: "Recebeu mais cura", format: displayAmount },
    { id: "healing-done", title: "Curou mais", format: displayAmount },
    { id: "largest-heal", title: "Maior instância de cura única", format: displayAmount },
    {
      id: "opponents-defeated",
      title: "Eliminou mais oponentes",
      format: (amount) => `${amount} ${amount === 1 ? "oponente" : "oponentes"}`,
    },
    {
      id: "turns-taken",
      title: "Teve mais turnos",
      format: (amount) => `${amount} ${amount === 1 ? "turno" : "turnos"}`,
    },
  ];

  return definitions.map(({ id, title, format }) => {
    const metricScores = scores.get(id);
    let performer: HighlightCombatant | undefined;
    let topScore = 0;

    for (const combatant of eligibleCombatants) {
      const score = metricScores?.get(combatant.id) ?? 0;
      if (score > topScore) {
        performer = combatant;
        topScore = score;
      }
    }

    return {
      id,
      title,
      performer,
      value: topScore > 0 ? format(topScore) : "Sem registro",
    };
  });
}
