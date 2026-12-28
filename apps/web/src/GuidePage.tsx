import { useEffect, useMemo, useRef, useState } from "react";
import type { ComponentType, KeyboardEvent, MouseEvent } from "react";
import {
  companions,
  enemies,
  hats,
  pipVariations,
  weapons,
  type CharacterRecord,
  type Enemy,
  type Equipment,
} from "@raccoon/game-data";
import {
  toCombatAbility,
  toEquipmentCombatAbility,
  type AbilityDef,
  type EffectDef,
  type EffectKind,
} from "@raccoon/combat-engine";

type GuideSection = "fundamentos" | "efeitos" | "personagens" | "inimigos" | "equipamentos";
type SpriteFolder = "characters" | "enemies" | "hats" | "weapons";
type SpriteComponent = ComponentType<{ id: string; name: string; folder?: SpriteFolder }>;

type GuideEffect = {
  kind: EffectKind;
  name: string;
  description: string;
};

type GuideDetail =
  | { kind: "character"; character: CharacterRecord | Enemy }
  | { kind: "equipment"; equipment: Equipment }
  | { kind: "effect"; effect: GuideEffect };

const effectDescriptions: GuideEffect[] = [
  { kind: "bleed", name: "Sangramento", description: "Depois de cada ação do portador, causa dano base equivalente a 5% da Vida máxima, reduzido pela Defesa. Atordoamento conta como ação; ficar abaixo de 10 PA não provoca o dano. Cura pode remover Sangramento: a chance é 30% + Taxa Crítica + Velocidade do curador, até 100%." },
  { kind: "stun", name: "Atordoamento", description: "Faz o portador perder a próxima ação e os 10 PA correspondentes. Não pode ser reaplicado na rodada seguinte à aplicação." },
  { kind: "hidden", name: "Escondido", description: "O portador não pode ser escolhido como alvo e não é atingido por ataques em área. Usar uma habilidade remove o estado; passar não. Efeitos e passivas ainda podem atingi-lo." },
  { kind: "threat", name: "Ameaça", description: "Direciona ataques de alvo único contra o portador. Ataques em área ignoram Ameaça, assim como habilidades que declaram ignorá-la." },
  { kind: "guard", name: "Proteção", description: "Anula a próxima instância de dano positivo recebida e é consumida. Não concede uma barreira acumulável." },
  { kind: "corrosion", name: "Corrosão", description: "Reduz a Defesa em 10 pontos e pode reduzi-la em mais 10 após uma ação do portador, até −20, enquanto durar." },
  { kind: "instability", name: "Instabilidade", description: "Marca o alvo para habilidades compatíveis. Reações de Instabilidade podem causar ataques imaginários em cadeia e reduzir Defesa." },
  { kind: "ferron-mark", name: "Marca do Ferrão", description: "Aplicada por Lança da Rainha. Os Enxames de Zangões priorizam o oponente marcado; a marca permanece até Lança da Rainha marcar outro oponente." },
  { kind: "camouflage", name: "Camuflagem", description: "Reduz a Precisão dos ataques contra o portador pelo valor definido pela habilidade que aplicou o efeito." },
  { kind: "imaginary-barrier", name: "Barreira Imaginária", description: "Reduz o dano recebido de ataques imaginários pela porcentagem definida na aplicação." },
  { kind: "malediction", name: "Maldição", description: "Acrescenta o valor definido ao dano de Sangramento do portador. Aplicações da mesma origem renovam o efeito em vez de acumular." },
  { kind: "serpent-mark", name: "Marca da Serpente", description: "Marca usada por habilidades da Serpente. Fruto da Tentação concede +20 Ataque e +20 Imaginação até o alvo receber cura; Beijo de Judas pode consumir a marca." },
  { kind: "stun-immunity", name: "Imunidade a Atordoamento", description: "Impede a aplicação de Atordoamento enquanto estiver ativa." },
  { kind: "damage-immunity", name: "Imunidade a dano", description: "Anula o dano positivo recebido enquanto estiver ativa." },
  { kind: "stat", name: "Alteração de atributo", description: "Aumenta ou reduz o atributo indicado pela habilidade. Valor, duração e atributo variam conforme a aplicação." },
  { kind: "imagination-defense", name: "Defesa combinada", description: "Durante Alta proteção, a Defesa efetiva é a soma de Defesa e Imaginação para reduzir o dano recebido." },
  { kind: "next-damage-reduction", name: "Redução do próximo dano", description: "Reduz uma única instância de dano pela porcentagem configurada e então é consumida." },
  { kind: "ability-seal", name: "Habilidade bloqueada", description: "Impede o uso da habilidade identificada pelo efeito enquanto o bloqueio estiver ativo." },
  { kind: "healing-reduction", name: "Redução de cura", description: "Reduz a cura recebida pela porcentagem indicada enquanto o efeito estiver ativo." },
  { kind: "hidden-immunity", name: "Imunidade a Escondido", description: "Impede que o portador receba o estado Escondido enquanto estiver ativa." },
  { kind: "evasion", name: "Evasão", description: "Concede a chance indicada de evitar um ataque. Quando a evasão acontece, o efeito é consumido." },
  { kind: "physical-reflection", name: "Reflexão física", description: "Devolve ao atacante a porcentagem configurada do dano físico recebido." },
  { kind: "critical-immunity", name: "Imunidade a críticos", description: "Impede que ataques contra o portador sejam críticos enquanto estiver ativa." },
  { kind: "guardian-counter", name: "Contra-ataque do Guardião", description: "Faz o portador contra-atacar quem o atingir com um golpe físico, se o atacante estiver vivo." },
  { kind: "egg-strategy", name: "Estratégia de Chocar", description: "Preparação consumida por Ovo Explosivo: dobra o multiplicador do ataque e concede bônus de chance crítica." },
  { kind: "witness", name: "Testemunha", description: "Marca consumida por Golpe Final para aplicar um segundo golpe baseado em 10× a Velocidade e recuperar 10 PA." },
  { kind: "scene-swap-tragedy", name: "Troca de Cena: Tragédia", description: "No próximo ataque de alvo único do portador, há 50% de chance de atingir um aliado aleatório, com metade do dano; o efeito só é removido quando essa troca acontece." },
  { kind: "scene-swap-comedy", name: "Troca de Cena: Comédia", description: "No próximo ataque de alvo único contra o portador, há 50% de chance de atingir um aliado aleatório do atacante; o efeito só é removido quando essa troca acontece." },
  { kind: "death-omen", name: "Presságio", description: "Marca aplicada por Morte. Permite o golpe adicional do Ceifador e elimina o alvo marcado se Morte for derrotada." },
  { kind: "plague", name: "Praga", description: "Começa no nível 1. Se o portador não passar, sobe até o nível 3; cada nível reduz atributos em 20%. Ao subir, pode infectar um aliado sem Praga, e cada cura recebida tem 50% de chance de removê-la." },
  { kind: "rules-of-pip", name: "Inventando regras", description: "Após um crítico de Pip, sua próxima habilidade ofensiva não pode errar e acerta um crítico; o efeito não pode ser ativado duas vezes seguidas." },
  { kind: "fury", name: "Fúria", description: "Recurso acumulável que concede +10 Ataque por acúmulo. O limite e as formas de ganho variam por personagem: Guerra acumula até 10 ao receber dano ou derrotas de Cavaleiros e pode gastar Fúria em suas habilidades; o Touro Furioso acumula até 26 ao receber dano e não a gasta." },
  { kind: "heat", name: "Calor", description: "Recurso do Pip com o Chapéu Velho de Fantasia: cada acúmulo concede +5% de Taxa Crítica até 50%. Um 11º acúmulo Atordoa Pip por 3 turnos; críticos geram Calor, golpes não críticos removem 1 e passar o turno remove 2." },
  { kind: "rhythm", name: "Ritmo", description: "Recurso do Pip com o Chapéu de Aniversário: cada ação de outro Bardo gera 1 Ritmo, até 10. Mudança de ritmo consome todo o Ritmo para reduzir a Defesa dos oponentes em 3 por acúmulo, por 2 turnos, até -30." },
];

const sections: Array<{ id: GuideSection; label: string }> = [
  { id: "fundamentos", label: "Fundamentos" },
  { id: "efeitos", label: "Efeitos" },
  { id: "personagens", label: "Personagens" },
  { id: "inimigos", label: "Inimigos" },
  { id: "equipamentos", label: "Equipamentos" },
];

const allCharacters: Array<CharacterRecord | Enemy> = [...pipVariations, ...companions];
const allEquipment = [...weapons, ...hats];
const passiveEffectKinds = new Set<EffectKind>([
  "bleed",
  "stun",
  "hidden",
  "threat",
  "guard",
  "corrosion",
  "instability",
  "serpent-mark",
  "ferron-mark",
  "camouflage",
  "imaginary-barrier",
  "malediction",
  "stun-immunity",
  "damage-immunity",
  "rules-of-pip",
  "hidden-immunity",
  "ability-seal",
  "healing-reduction",
  "evasion",
  "physical-reflection",
  "critical-immunity",
  "fury",
  "heat",
  "rhythm",
]);

function matchesSearch(query: string, values: Array<string | number | undefined>): boolean {
  const search = query.trim().toLocaleLowerCase("pt-BR");
  return !search || values.some((value) => String(value ?? "").toLocaleLowerCase("pt-BR").includes(search));
}

function characterStatRows(character: Pick<CharacterRecord, "stats">): Array<{ label: string; compactLabel: string; value: string }> {
  const rows: Array<[string, string, number | undefined, boolean?]> = [
    ["Vida", "VID", character.stats.hp],
    ["Ataque", "ATQ", character.stats.attack],
    ["Imaginação", "IMG", character.stats.imagination],
    ["Defesa", "DEF", character.stats.defense],
    ["Velocidade", "VEL", character.stats.speed],
    ["Precisão", "PREC", character.stats.precision, true],
    ["Taxa crítica", "CRIT", character.stats.critRate, true],
  ];

  return rows
    .filter(([, , value]) => value !== undefined)
    .map(([label, compactLabel, value, percentage]) => ({
      label,
      compactLabel,
      value: `${value}${percentage ? "%" : ""}`,
    }));
}

function CharacterStats({ character }: { character: Pick<CharacterRecord, "stats"> }) {
  return (
    <dl className="field-guide-stats">
      {characterStatRows(character).map(({ label, value }) => (
        <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
      ))}
    </dl>
  );
}

function AbilityList({ character }: { character: Pick<CharacterRecord, "abilities"> }) {
  return (
    <div className="field-guide-abilities">
      {character.abilities.map((ability) => (
        <article className={`field-guide-ability ${ability.kind}`} key={ability.id}>
          <div className="field-guide-ability-heading">
            <strong>{ability.name}</strong>
            <span>{ability.kind === "passive" ? "Passiva" : ability.paCost ? `${ability.paCost} PA` : "Ativa"}</span>
          </div>
          <p>{ability.description}</p>
        </article>
      ))}
    </div>
  );
}

function equipmentStatRows(equipment: Equipment): Array<[string, number]> {
  const labels: Record<string, string> = {
    hp: "Vida",
    attack: "Ataque",
    imagination: "Imaginação",
    defense: "Defesa",
    speed: "Velocidade",
  };
  return Object.entries(equipment.stats)
    .filter((entry): entry is [string, number] => typeof entry[1] === "number" && entry[1] !== 0)
    .map(([key, value]) => [`${labels[key] ?? key}`, value]);
}

function abilityEffects(ability: AbilityDef): EffectDef[] {
  return [
    ...(ability.effects ?? []),
    ...(ability.selfEffects ?? []),
    ...(ability.onHiddenSelfEffects ?? []),
    ...(ability.onCriticalSelfEffects ?? []),
    ...(ability.onNonCriticalSelfEffects ?? []),
    ...(ability.conditionalEffects?.effects ?? []),
    ...(ability.classConditionalEffects?.effects ?? []),
    ...(ability.allyTargetEffect?.targetEffects ?? []),
    ...(ability.allyTargetEffect?.actorEffects ?? []),
    ...(ability.summon?.initialEffects ?? []),
  ];
}

function collectEffectKinds(effects: EffectDef[], kinds: Set<EffectKind>) {
  for (const effect of effects) {
    kinds.add(effect.kind);
    if (effect.fallbackOnFailure) collectEffectKinds([effect.fallbackOnFailure], kinds);
  }
}

function catalogAbilityRecords(character: CharacterRecord | Enemy) {
  return [
    ...character.abilities,
    ...(character.transformation?.abilities ?? []),
    ...(character.summon?.abilities ?? []),
    ...(character.summons?.flatMap((summon) => summon.abilities) ?? []),
  ];
}

function SearchBox({ value, onChange, label = "Buscar no compêndio" }: { value: string; onChange: (value: string) => void; label?: string }) {
  return (
    <label className="field-guide-search">
      <span aria-hidden="true">⌕</span>
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={label}
        aria-label={label}
      />
      {value && <button type="button" onClick={() => onChange("")} aria-label="Limpar busca">×</button>}
    </label>
  );
}

function DetailDialog({
  detail,
  Sprite,
  onClose,
}: {
  detail: GuideDetail;
  Sprite: SpriteComponent;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  const closeFromBackdrop = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target === event.currentTarget) onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      className="field-guide-dialog"
      aria-label={`Detalhes: ${detail.kind === "character" ? detail.character.name : detail.kind === "equipment" ? detail.equipment.mundaneName : detail.effect.name}`}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event: KeyboardEvent<HTMLDialogElement>) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        }
      }}
      onClick={closeFromBackdrop}
    >
      <div className="field-guide-dialog-inner">
        <button className="field-guide-dialog-close" type="button" onClick={onClose} aria-label="Fechar ficha">×</button>
        {detail.kind === "character" && (
          <>
            <div className="field-guide-detail-hero">
              <Sprite id={detail.character.spriteId ?? detail.character.id} name={detail.character.name} folder={"chapter" in detail.character ? "enemies" : "characters"} />
              <div>
                <p className="field-guide-eyebrow">Ficha de catálogo</p>
                <h2>{detail.character.name}</h2>
                <p>{detail.character.race} · {detail.character.class}</p>
                {"chapter" in detail.character && <p>{detail.character.chapter}{detail.character.boss ? ` · Chefe ${detail.character.boss === "area" ? "de área" : detail.character.boss === "chapter" ? "de capítulo" : "secreto"}` : ""}</p>}
              </div>
            </div>
            <p className="field-guide-detail-profile">{detail.character.profile}</p>
            <h3>Status</h3>
            <CharacterStats character={detail.character} />
            <h3>Habilidades</h3>
            <AbilityList character={detail.character} />
            {detail.character.transformation && (
              <section className="field-guide-related">
                <h3>Transformação: {detail.character.transformation.name}</h3>
                <div className="field-guide-detail-hero">
                  <Sprite
                    id={detail.character.transformation.spriteId}
                    name={detail.character.transformation.name}
                    folder={detail.character.transformation.spriteFolder
                      ?? ("chapter" in detail.character ? "enemies" : "characters")}
                  />
                  <p>{detail.character.transformation.race} · {detail.character.transformation.class}<br />{detail.character.transformation.profile}</p>
                </div>
                <CharacterStats character={detail.character.transformation} />
                <AbilityList character={detail.character.transformation} />
              </section>
            )}
            {detail.character.summon && (
              <section className="field-guide-related">
                <h3>Invocação: {detail.character.summon.name}</h3>
                <div className="field-guide-detail-hero">
                  <Sprite
                    id={detail.character.summon.spriteId}
                    name={detail.character.summon.name}
                    folder={detail.character.summon.spriteFolder
                      ?? ("chapter" in detail.character ? "enemies" : "characters")}
                  />
                  <p>{detail.character.summon.class
                    ? `${detail.character.summon.race} · ${detail.character.summon.class}`
                    : detail.character.summon.race}<br />{detail.character.summon.profile}</p>
                </div>
                {detail.character.summon.summonAbilityId && (
                  <p>Invocado por {detail.character.abilities.find(
                    (ability) => ability.id === detail.character.summon?.summonAbilityId,
                  )?.name}.</p>
                )}
                <CharacterStats character={detail.character.summon} />
                <AbilityList character={detail.character.summon} />
              </section>
            )}
            {detail.character.summons?.map((summon) => (
              <section className="field-guide-related" key={summon.spriteId}>
                <h3>Invocação: {summon.name}</h3>
                <div className="field-guide-detail-hero">
                  <Sprite
                    id={summon.spriteId}
                    name={summon.name}
                    folder={summon.spriteFolder
                      ?? ("chapter" in detail.character ? "enemies" : "characters")}
                  />
                  <p>{summon.class
                    ? `${summon.race} · ${summon.class}`
                    : summon.race}<br />{summon.profile}</p>
                </div>
                {summon.summonAbilityId && (
                  <p>Invocado por {detail.character.abilities.find(
                    (ability) => ability.id === summon.summonAbilityId,
                  )?.name}.</p>
                )}
                <CharacterStats character={summon} />
                <AbilityList character={summon} />
              </section>
            ))}
          </>
        )}
        {detail.kind === "equipment" && (
          <>
            <div className="field-guide-detail-hero equipment">
              <Sprite id={detail.equipment.id} name={detail.equipment.mundaneName} folder={detail.equipment.kind === "weapon" ? "weapons" : "hats"} />
              <div>
                <p className="field-guide-eyebrow">{detail.equipment.kind === "weapon" ? "Arma" : "Chapéu"} · Tier {detail.equipment.tier}</p>
                <h2>{detail.equipment.mundaneName}</h2>
                <p>{detail.equipment.name}</p>
              </div>
            </div>
            <h3>Modificadores</h3>
            {equipmentStatRows(detail.equipment).length
              ? <ul className="field-guide-modifiers">{equipmentStatRows(detail.equipment).map(([label, value]) => <li key={label}>{label}<strong>{value > 0 ? "+" : ""}{value}</strong></li>)}</ul>
              : <p className="field-guide-muted">Nenhum bônus de atributo</p>}
            <h3>Habilidade ou efeito</h3>
            <p className="field-guide-detail-profile">{detail.equipment.passiveOrActive}</p>
            <h3>Compatibilidade</h3>
            <p className="field-guide-detail-profile">Classes permitidas: {detail.equipment.restrictions?.join(", ") ?? "Todas"}</p>
            {detail.equipment.enablesPipVariation && <p className="field-guide-detail-profile">Pip ativado: {pipVariations.find((pip) => pip.id === detail.equipment.enablesPipVariation)?.name ?? detail.equipment.enablesPipVariation}</p>}
            {detail.equipment.bannedFromPvP && <p className="field-guide-note">Indisponível no PvP</p>}
          </>
        )}
        {detail.kind === "effect" && (
          <>
            <div className="field-guide-detail-hero effect">
              <span className="field-guide-effect-sigil" aria-hidden="true">✦</span>
              <div><p className="field-guide-eyebrow">Atlas de condições</p><h2>{detail.effect.name}</h2></div>
            </div>
            <h3>Funcionamento</h3>
            <p className="field-guide-detail-profile">{detail.effect.description}</p>
          </>
        )}
      </div>
    </dialog>
  );
}

export function GuidePage({
  active,
  onChange,
  Sprite,
}: {
  active: GuideSection;
  onChange: (section: GuideSection) => void;
  Sprite: SpriteComponent;
}) {
  const [query, setQuery] = useState("");
  const [speciesFilter, setSpeciesFilter] = useState("all");
  const [classFilter, setClassFilter] = useState("all");
  const [equipmentKind, setEquipmentKind] = useState("all");
  const [detail, setDetail] = useState<GuideDetail | null>(null);

  const characterSource = useMemo(
    () => active === "inimigos" ? enemies : allCharacters,
    [active],
  );
  const speciesOptions = useMemo(
    () => [...new Set(characterSource.map((character) => character.race))]
      .sort((left, right) => left.localeCompare(right, "pt-BR")),
    [characterSource],
  );
  const classOptions = useMemo(
    () => [...new Set(characterSource.map((character) => character.class))]
      .sort((left, right) => left.localeCompare(right, "pt-BR")),
    [characterSource],
  );

  const mappedEffectKinds = useMemo(() => {
    const kinds = new Set<EffectKind>();
    for (const character of [...allCharacters, ...enemies]) {
      for (const record of catalogAbilityRecords(character)) {
        const ability = toCombatAbility(record);
        if (!ability) continue;
        collectEffectKinds(abilityEffects(ability), kinds);
        if (ability.camouflage) kinds.add("camouflage");
      }
    }
    for (const equipment of allEquipment) {
      const ability = toEquipmentCombatAbility(equipment.id, equipment.passiveOrActive);
      if (ability) collectEffectKinds(abilityEffects(ability), kinds);
    }
    if (kinds.has("scene-swap-tragedy")) kinds.add("scene-swap-comedy");
    return kinds;
  }, []);

  const availableEffects = useMemo(
    () => effectDescriptions.filter((effect) => passiveEffectKinds.has(effect.kind) || mappedEffectKinds.has(effect.kind)),
    [mappedEffectKinds],
  );

  useEffect(() => {
    setQuery("");
    setSpeciesFilter("all");
    setClassFilter("all");
    setEquipmentKind("all");
  }, [active]);

  const filteredCharacters = useMemo(() => {
    return characterSource.filter((character) =>
      (speciesFilter === "all" || character.race === speciesFilter)
      && (classFilter === "all" || character.class === classFilter)
      && matchesSearch(query, [
        character.name,
        character.race,
        character.class,
        character.profile,
        ...character.abilities.map((ability) => `${ability.name} ${ability.description}`),
        ...("chapter" in character ? [character.chapter] : []),
      ]),
    );
  }, [characterSource, classFilter, query, speciesFilter]);

  const filteredEffects = useMemo(
    () => availableEffects.filter((effect) => matchesSearch(query, [effect.name, effect.description])),
    [availableEffects, query],
  );

  const filteredEquipment = useMemo(() => {
    const equipment = allEquipment.filter((item) => equipmentKind === "all" || item.kind === equipmentKind);
    return equipment.filter((item) => matchesSearch(query, [
      item.name,
      item.mundaneName,
      item.kind,
      item.tier,
      item.passiveOrActive,
      item.restrictions?.join(" "),
      ...equipmentStatRows(item).flat(),
    ]));
  }, [equipmentKind, query]);

  return (
    <>
      <div className="field-guide-layout">
        <nav className="field-guide-nav" aria-label="Seções do Compêndio">
          <p className="field-guide-nav-label">Aprender</p>
          {sections.slice(0, 2).map((section) => (
            <button type="button" key={section.id} className={active === section.id ? "active" : ""} aria-current={active === section.id ? "page" : undefined} onClick={() => onChange(section.id)}>
              <span aria-hidden="true">{section.id === "fundamentos" ? "⌘" : "✧"}</span>{section.label}
            </button>
          ))}
          <p className="field-guide-nav-label collection">Coleção</p>
          {sections.slice(2).map((section) => (
            <button type="button" key={section.id} className={active === section.id ? "active" : ""} aria-current={active === section.id ? "page" : undefined} onClick={() => onChange(section.id)}>
              <span aria-hidden="true">{section.id === "personagens" ? "♙" : section.id === "inimigos" ? "♟" : "✦"}</span>{section.label}
            </button>
          ))}
          <div className="field-guide-nav-note"><span>✧</span><p>Conhecimento e descobertas da aventura.</p></div>
        </nav>

        <article className={`field-guide-content section-${active}`}>
          {active === "fundamentos" && (
            <div className="field-guide-page">
              <p className="field-guide-eyebrow">Manual de combate</p>
              <h2>Fundamentos</h2>
              <p className="field-guide-intro">Monte a equipe, acompanhe a fila e entenda como cada ação resolve o combate.</p>
              <details className="field-guide-module" open>
                <summary><span className="field-guide-module-number">01</span><span><strong>Equipe e atributos</strong><small>Quem entra na batalha e o que cada valor representa</small></span><b aria-hidden="true">⌄</b></summary>
                <div className="field-guide-module-body">
                  <div className="field-guide-rule-grid">
                    <div><strong>Formação</strong><p>A equipe tem quatro heróis: uma variação de Pip no primeiro espaço e três companheiros.</p></div>
                    <div><strong>Equipamento</strong><p>Cada herói usa uma arma e um chapéu. Seus modificadores somam aos atributos da ficha; o chapéu também escolhe a variação de Pip.</p></div>
                    <div><strong>Ataque e Imaginação</strong><p>Ataque determina o dano físico; Imaginação determina o dano imaginário.</p></div>
                    <div><strong>Vida e Defesa</strong><p>Vida é a reserva de sobrevivência. Defesa reduz o dano recebido.</p></div>
                    <div><strong>Velocidade</strong><p>Define desempates da fila e aumenta o PA recebido no início da rodada.</p></div>
                    <div><strong>Precisão e Taxa Crítica</strong><p>Precisão determina a chance de acertar. Taxa Crítica determina a chance crítica de cada golpe.</p></div>
                  </div>
                </div>
              </details>
              <details className="field-guide-module">
                <summary><span className="field-guide-module-number">02</span><span><strong>Rodadas, fila e PA</strong><small>Quando cada herói pode agir e quanto custa uma ação</small></span><b aria-hidden="true">⌄</b></summary>
                <div className="field-guide-module-body">
                  <div className="field-guide-rule-grid">
                    <div><strong>Ganho de PA</strong><p>No início da rodada, cada combatente vivo recebe Velocidade + 4 PA. Turno é uma ação; rodada é o ciclo de ganho de PA.</p></div>
                    <div><strong>Entrada na fila</strong><p>É preciso ter ao menos 10 PA para entrar na fila. O maior total de PA age primeiro; empates usam Velocidade, soma de Velocidade da equipe e, persistindo, sorteio entre lados.</p></div>
                    <div><strong>Ações em sequência</strong><p>O herói da vez pode agir novamente enquanto ainda tiver 10 PA ou mais. A fila só avança quando sua reserva fica abaixo de 10.</p></div>
                    <div><strong>Custo</strong><p>Habilidade sem custo indicado e Passar consomem 10 PA. O custo escrito na habilidade substitui 10; uma habilidade cara pode deixar PA negativo. A entrada na fila ainda exige 10 PA.</p></div>
                  </div>
                </div>
              </details>
              <details className="field-guide-module">
                <summary><span className="field-guide-module-number">03</span><span><strong>Ações, alvos e efeitos</strong><small>Resolução de habilidades e duração de condições</small></span><b aria-hidden="true">⌄</b></summary>
                <div className="field-guide-module-body">
                  <div className="field-guide-rule-grid">
                    <div><strong>Escolha uma ação</strong><p>Na vez do herói, use uma habilidade disponível ou passe. Passar ainda pode acionar passivas ligadas a essa ação.</p></div>
                    <div><strong>Alvos válidos</strong><p>Combatentes derrotados não recebem ações. Ameaça direciona ataques de alvo único; ataques em área a ignoram.</p></div>
                    <div><strong>Escondido</strong><p>Não pode ser escolhido como alvo e evita ataques em área. Usar habilidade remove o estado; passar não. Passivas e efeitos ainda podem atingir o portador.</p></div>
                    <div><strong>Aplicação de efeitos</strong><p>Efeitos de habilidade são aplicados depois do dano. Uma duração em turnos diminui quando o portador age; uma duração em rodadas diminui no fim da rodada, incluindo a rodada da aplicação.</p></div>
                  </div>
                </div>
              </details>
              <details className="field-guide-module">
                <summary><span className="field-guide-module-number">04</span><span><strong>Precisão, críticos e dano</strong><small>Como o golpe acerta e como a Defesa reduz o dano</small></span><b aria-hidden="true">⌄</b></summary>
                <div className="field-guide-module-body">
                  <div className="field-guide-rule-grid formulas">
                    <div><strong>Precisão</strong><p>A chance restante até 100% é a chance de errar. Um erro causa 0 de dano e não aplica efeitos que dependem do golpe acertar.</p></div>
                    <div><strong>Crítico</strong><p>O crítico é rolado por golpe e ignora a Defesa do alvo. O combate rola cada golpe; não usa dano médio esperado.</p></div>
                    <div><strong>Dano base</strong><p>Use Ataque para dano físico ou Imaginação para dano imaginário, multiplicados pelo valor da habilidade.</p></div>
                    <div><strong>Defesa de 0 a 100</strong><p>Cada ponto reduz 0,5% do dano.</p></div>
                    <div><strong>Defesa de 101 a 200</strong><p>Reduz mais 0,25% por ponto acima de 100.</p></div>
                    <div><strong>Defesa acima de 200</strong><p>Reduz mais 0,1% por ponto adicional, até 100% de redução.</p></div>
                    <div><strong>Defesa negativa</strong><p>Cada ponto negativo aumenta o dano recebido em 0,5%.</p></div>
                  </div>
                </div>
              </details>
            </div>
          )}

          {active === "efeitos" && (
            <div className="field-guide-page">
              <p className="field-guide-eyebrow">Atlas de condições</p>
              <h2>Efeitos de combate</h2>
              <div className="field-guide-toolbar"><SearchBox value={query} onChange={setQuery} label="Buscar efeito" /><span>{filteredEffects.length} efeitos</span></div>
              {filteredEffects.length === 0 ? <p className="field-guide-empty">Nenhum efeito encontrado. Tente outro termo.</p> : (
                <div className="field-guide-effects">
                  {filteredEffects.map((effect) => (
                    <button className="field-guide-effect" key={effect.name} type="button" onClick={() => setDetail({ kind: "effect", effect })}>
                      <span className="field-guide-effect-sigil" aria-hidden="true">✦</span>
                      <span><strong>{effect.name}</strong><small>{effect.description}</small></span>
                      <b aria-hidden="true">↗</b>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {(active === "personagens" || active === "inimigos") && (
            <div className="field-guide-page">
              <p className="field-guide-eyebrow">{active === "personagens" ? "Aliados da jornada" : "Habitantes do mundo"}</p>
              <h2>{active === "personagens" ? "Personagens" : "Inimigos"}</h2>
              <div className="field-guide-toolbar">
                <SearchBox value={query} onChange={setQuery} label={`Buscar ${active === "personagens" ? "personagem" : "inimigo"}`} />
                <label className="field-guide-filter">
                  <span>Espécie</span>
                  <select aria-label="Filtrar por espécie" value={speciesFilter} onChange={(event) => setSpeciesFilter(event.target.value)}>
                    <option value="all">Todas</option>
                    {speciesOptions.map((species) => <option key={species} value={species}>{species}</option>)}
                  </select>
                </label>
                <label className="field-guide-filter">
                  <span>Classe</span>
                  <select aria-label="Filtrar por classe" value={classFilter} onChange={(event) => setClassFilter(event.target.value)}>
                    <option value="all">Todas</option>
                    {classOptions.map((characterClass) => <option key={characterClass} value={characterClass}>{characterClass}</option>)}
                  </select>
                </label>
                <span>{filteredCharacters.length} registros</span>
              </div>
              {filteredCharacters.length === 0 ? <p className="field-guide-empty">Nenhum registro encontrado. Tente outro termo.</p> : (
                <div className="field-guide-characters">
                  {filteredCharacters.map((character) => (
                    <button className="field-guide-character" type="button" key={character.id} onClick={() => setDetail({ kind: "character", character })}>
                      <span className="field-guide-character-art"><Sprite id={character.spriteId ?? character.id} name={character.name} folder={"chapter" in character ? "enemies" : "characters"} /></span>
                      <span className="field-guide-character-copy">
                        <strong>{character.name}</strong>
                        <small>{character.race} · {character.class}</small>
                        {"chapter" in character && <small>{character.chapter}{character.boss ? ` · Chefe ${character.boss === "area" ? "de área" : character.boss === "chapter" ? "de capítulo" : "secreto"}` : ""}</small>}
                        <span className="field-guide-character-profile">{character.profile}</span>
                        <span className="field-guide-card-stats">
                          {characterStatRows(character).map(({ label, compactLabel, value }) => (
                            <span key={label} title={label} aria-label={`${label}: ${value}`}>{compactLabel} <b>{value}</b></span>
                          ))}
                        </span>
                        <span className="field-guide-card-ability-count">{character.abilities.length} habilidades · Ver ficha ↗</span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {active === "equipamentos" && (
            <div className="field-guide-page">
              <p className="field-guide-eyebrow">Armas e chapéus</p>
              <h2>Equipamentos</h2>
              <div className="field-guide-toolbar equipment">
                <SearchBox value={query} onChange={setQuery} label="Buscar equipamento por nome, atributo ou efeito" />
                <label className="field-guide-filter"><span>Tipo</span><select value={equipmentKind} onChange={(event) => setEquipmentKind(event.target.value)}><option value="all">Todos</option><option value="weapon">Armas</option><option value="hat">Chapéus</option></select></label>
                <span>{filteredEquipment.length} equipamentos</span>
              </div>
              {filteredEquipment.length === 0 ? <p className="field-guide-empty">Nenhum equipamento encontrado. Tente outro termo ou filtro.</p> : (
                <div className="field-guide-equipment">
                  {filteredEquipment.map((equipment) => (
                    <button className="field-guide-item-card equipment-card" data-tier={equipment.tier} key={equipment.id} type="button" onClick={() => setDetail({ kind: "equipment", equipment })}>
                      <span className="field-guide-item-art"><Sprite id={equipment.id} name={equipment.mundaneName} folder={equipment.kind === "weapon" ? "weapons" : "hats"} /></span>
                      <span className="field-guide-item-copy">
                        <span className="field-guide-item-heading"><strong>{equipment.mundaneName}</strong><small>{equipment.kind === "weapon" ? "Arma" : "Chapéu"} · Tier {equipment.tier}</small></span>
                        <span className="field-guide-item-real-name">{equipment.name}</span>
                        <span className="field-guide-item-stats">{equipmentStatRows(equipment).length ? equipmentStatRows(equipment).map(([label, value]) => `${label} ${value > 0 ? "+" : ""}${value}`).join(" · ") : "Sem bônus de atributo"}</span>
                        <span className="field-guide-item-effect">{equipment.passiveOrActive}</span>
                        <span className="field-guide-card-ability-count">Consultar ficha ↗</span>
                      </span>
                      {equipment.bannedFromPvP && <span className="field-guide-item-badge">Fora do PvP</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </article>
      </div>
      {detail && <DetailDialog detail={detail} Sprite={Sprite} onClose={() => setDetail(null)} />}
    </>
  );
}
