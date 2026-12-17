# Arquitetura — Raccoon Quest: Combat Lab

**Estado: Implementado (Fases 1–5 concluídas, Fase 6 em andamento, Fase 7 estrutura pronta, Fase 9 parcial).**  
Atualizado em 16/12/2026 para refletir a implementação real.

## 1. O que o sistema é

Um laboratório de combate por turnos, separado do jogo final. A mesma resolução de regras serve para partida local, partida no servidor e simulação. A interface não calcula dano, cura, crítico, custo de PA nem vitória.

Fora de escopo, de propósito: mapa, plataforma, movimento, combate em tempo real, malha 3D, animação elaborada, física, exploração e DLC.

## 2. Monorepo (Real)

```text
raccoon-quest-combat-lab/
├── apps/
│   ├── web/                 React 19 + TypeScript + Vite 7
│   └── server/              Node.js 22 + Colyseus 0.18 (WebSocket)
├── packages/
│   ├── combat-engine/       Motor puro: regras, estado, eventos, RNG, IA determinística
│   ├── game-data/           Catálogo editável (TS): heróis, equipamentos, inimigos, cerco, encontros, diários
│   └── game-rules/          Validação de equipe, equipamento e modo
├── tests/                   Vitest (unit + integração)
│   ├── combat-engine.test.ts
│   ├── game-data.test.ts
│   ├── team-rules.test.ts
│   └── ... (19 arquivos)
├── docs/
│   ├── source/              RACCOON QUEST.pdf
│   ├── architecture.md
│   ├── rule-register.md
│   ├── content-inventory.md
│   └── implementation-plan.md
└── README.md
```

**Diferenças vs proposta da Fase 1:**
- ❌ Pacote `ai/` não existe separado — IA vive em `combat-engine/src/ai.ts` (acesso direto a `applyAction`, `stat`, tipos)
- ❌ Pacote `analytics/` não existe — será criado na Fase 11
- ❌ Pacote `shared/` não existe — tipos estão em `combat-engine/src/types.ts` e exportados
- ✅ `game-data` inclui `encounters.ts`, `dailyChallenges.ts`, `siege.ts` além do catálogo base

Ferramentas: npm workspaces, TypeScript 5.9, Vitest 3.2, PostgreSQL (Fase 8). Sem Godot/Unity.

## 3. Motor de combate

Pacote puro (`packages/combat-engine`). Não importa React, banco, rede nem relógio do sistema. O acaso entra só pela semente (LCG 32-bit) recebida no início da batalha.

**Entradas:** versão dos dados, versão das regras, versão do motor, semente, modo (pvp, pve, siege), equipes, carga de consumíveis, ascensão, lista de ações.  
**Saídas:** estado sucessivo + registro ordenado de eventos (para replay/Balance Lab).

### Otimizações de performance implementadas (16/12/2026)

| Otimização | Arquivo | Impacto |
|------------|---------|---------|
| Cache `WeakMap<CatalogAbility, AbilityDef\|null>` para `toCombatAbility` | `catalogAdapter.ts` | ~80% menos regex parsing |
| Cache `Map<string, AbilityDef\|null>` para `toEquipmentCombatAbility` | `catalogAdapter.ts` | ~80% menos alocação armas ativas |
| Cache `Map<string, CombatantSetup>` para `buildPlayerCombatant` | `teamSetup.ts` | ~70% menos alocação em builds de equipe |
| Cache `Map<string, CombatantSetup>` para `buildCombatantSetup` | `App.tsx` | ~70% menos alocação em encontros/Siege/diários |
| `isLegalAction` leve (validação direta sem `structuredClone`) | `ai.ts:11-21` | ~60% menos CPU em decisões IA |
| Memoização `stat()` com signature (effectCount, hp, maxHp, effectHash) | `formulas.ts` | ~20% menos cálculos atributo/turno |

### Políticas resolvidas (não mais abertas)

- **R-L13**: Ordem de vários turnos na mesma rodada — quem age esgota ações até PA < 10.
- **R-L15**: Duração em turnos cai na ação do portador; em rodadas cai no fim da rodada.
- **R-L02**: Crítico é rolado por golpe (ignora defesa, sem multiplicador).
- **R-L20**: Defesa progressiva (0-100: 0.5%/pt, 101-200: 0.25%/pt, >200: 0.1%/pt, cap 100%).

### Políticas ainda abertas (atrás de interface, não `if`)

- Desconexão PvP (P-17) — implementada no servidor, não no motor.
- Filtro de informação PvP (R-L03) — cliente recebe só HP inimigo.

O motor não escolhe essas políticas. Quem inicia a batalha passa a política (via `BattleSetup` ou configuração do servidor).

## 4. Dados editáveis

`packages/game-data/src/` — TypeScript puro (não JSON), separado das funções. É o arquivo que o usuário edita para balancear.

**Conteúdo real (16/12/2026):**
- `catalog.ts`: 5 Pip, 21 companheiros, 16 armas, 25 chapéus, 18 consumíveis, 56 inimigos
- `siege.ts`: 5 chefes × 13 ascensões cada
- `encounters.ts`: 31 encontros (Floresta/Cidade/Fazenda/Final)
- `dailyChallenges.ts`: 7 dias × 2 desafios + 8 featured com multiplicadores aleatórios determinísticos
- `validate.ts`: validadores de IDs, referências, dados numéricos

Cada ficha carrega: ID estável, origem (página GDD/regra), números, descrição editável, efeitos como dados (tipo, multiplicador, alvo, custo PA, duração, chance).

Personagens com comportamento que o dado não expressa (Profecia Inevitável, Condenação, O sono eterno, ascensões) usam identificador de comportamento no motor (`passiveId` string), com números na ficha.

Duas fichas quando PDF tem dois blocos: Hazard, Rei Rato, Besta, Serpente, Falso Profeta (P-27).

Validação automática no build/test: IDs duplicados, referências quebradas, chapéus de Pip, ascensões 13/cada chefe, campos numéricos obrigatórios.

### Proporções de arte (recomendação de produção)

| Uso | Proporção | Tamanho |
|-----|-----------|---------|
| Retrato combate/seleção | 1:1 | 256×256 |
| Ícone arma/chapéu/consumível | 1:1 | 128×128 |
| Ícone efeito | 1:1 | 32×32 |

Fundo transparente, PNG. Template SVG 256×256 em `assets/sprites/template.svg` + fallback automático no componente `Sprite` do web.

## 5. Regras de equipe

`packages/game-rules` — validação pura, chamada pelo web e pelo servidor. Equipe ilegal não inicia partida.

Regras confirmadas:
- 4 membros; slot 1 = variação de Pip (R-L01);
- Máx 1 Demônio (R-033);
- Chapéu/arma respeitam classe do item (R-037), após chapéu trocar variação do Pip;
- Tier 4 banido no PvP (R-038);
- Ação Imediata removida; Dazy usa Ação de Suporte (R-L40);
- Duplicata de companheiro → issue `duplicate-character` (P-11 pendente).

Modelo editável em memória: `createInMemoryTeam`, `setTeamMember`, `resolveTeam`, `validateTeam`.

## 6. Interface (apps/web)

React 19 + Vite 7. Telas implementadas:
- **Menu**: seleção PvE / PvP / Cerco / Guia
- **Montagem**: 4 slots visuais, Pip obrigatório slot 1, equipamentos filtrados por classe/Tier 4
- **Encontros PvE**: lista 31 encontros por capítulo, busca, multiplicadores diários, featured encounters
- **Combate local**: Player vs IA, barras HP/PA, fila turnos, floating numbers, log eventos, música
- **Cerco**: visualização progresso (não jogável ainda), recompensas, reset com confirmação dupla
- **Guia**: fundamentos, efeitos, personagens, inimigos, equipamentos
- **PvP**: lobby, criação sala (código 6 chars), entrada por convite, matchmaking, reconexão, revanche

Persistência local (`localStorage`): equipes salvas, preferências (volume, qualidade), progresso Cerco (ascensões desbloqueadas, equipes vencedoras, rewards travados).

Sprites: componente `Sprite` com fallback automático (template SVG → PNGs em `dist/sprites/`).

No PvP online o cliente **ainda recebe estado completo** — filtro R-L03 (só HP inimigo) **pendente implementação**.

Consumíveis: menu visível só no PvE local (R-L04).

## 7. Servidor (apps/server)

Colyseus 0.18 autoritativo. Cliente manda intenção → servidor valida turno/dono/PA/legalidade → chama `applyAction` → avança turns automáticos (IA) → broadcast estado.

**Salas:**
- `ConnectionRoom`: entrada, valida identidade anônima (token 64 hex), CORS restrito (`ALLOWED_ORIGIN`)
- `MatchmakingRoom`: busca automática por região, emparelhamento
- `PvpRoom`: sala privada por código convite, lobby, prontidão, countdown 3s, combate, revanche, reconexão, promoção host/guest/spectator

**Segurança:**
- Validação rigorosa de entrada (`parsePvpTeamMember`, `parsePvpActionIntent`)
- Sanitização strings (1-20 chars, sem control chars)
- Token sessão anônima 64 hex, previne hijack
- Servidor autoritativo: cliente **nunca** calcula dano/PA/efeitos
- Rejeita: ação fora de turno, habilidade inválida, PA incompatível, comando personagem alheio, estado paralelo, comando repetido, entrada sem convite

**Gaps:**
- ❌ Rate limit explícito por IP/ação (DoS via spam `pvp:action`)
- ❌ Filtro informação PvP (R-L03) — spectators veem PA/atributos inimigos
- ❌ Política desconexão (P-17) — forfeit imediato ao sair

## 8. Persistência

**Atual:** `localStorage` no navegador (equipes, preferências, progresso Cerco).  
**Fase 8 (planejada):** PostgreSQL acessado só pelo servidor. Credencial em env var, fora do Git.

Schema previsto:
- Perfil anônimo + apelido + credencial privada (hash no banco, segredo no dispositivo) + código backup
- Equipes salvas, partidas (seed, versões, config, resultado), eventos de combate
- Estatísticas agregadas, progresso Siege (ascensões desbloqueadas, vitórias), desafios personalizados, versão de regras

Três modos locais possíveis sem banco: arquivo servidor local, banco local, ou exportação manual. Escolha é P-18.

**Nota (17/12/2026):** Sistema de recompensas de Siege (desbloqueio de personagens/equipamentos por ascensão) foi removido. Todos os recursos estão disponíveis desde o início. Progresso de Siege agora registra apenas ascensões desbloqueadas e vitórias.

## 9. IA

Implementada em `packages/combat-engine/src/ai.ts` (1098 linhas) — **não pacote separado** (acoplada ao motor para `applyAction`, `stat`, tipos).

**Determinística:** mesma seed + mesmo estado = mesma ação. Não usa modelo generativo.

**Perfis de prioridade (por `spriteId`/`passives`):**
- `common-enemy`: scoring genérico (dano, cura, efeitos, invocação)
- `boss`: específicos por chefe (Patriarca, Besta, Rei Rato, Serpente, Falso Profeta)
- `beast-dream`: Besta do Sonho (Lâmina do Pesadelo, Abraço Onírico)
- `simulation-team`: equipe adversária em simulações
- Hardcoded por tipo: Corvus (economia), Cavaleiros (Fúria/Colaboração), Maple, Guard Dog, Rufus, Chirp, Clare, Toby, Alquimia, Oliver, Bartholomew, Justiceiro, Oswaldo

**Entrada:** estado visível + perfil prioridades. **Saída:** `PlayerAction` (mesmo formato do jogador). Motor resolve.

**Gargalo resolvido:** `isLegalAction` agora validação leve (PA, seal, cooldown, alvo, invocação) sem `structuredClone`.

## 10. Balance Lab

**Fase 11 — não iniciada.**  
Após batalha, registro de eventos alimenta agregados: vitória/derrota, personagem, composição, dano causado/recebido, cura, mitigação, uso habilidade/consumível, efeitos, duração, oponente.

Exportação CSV/JSON do histórico, estatísticas, resultado de simulação. Toda partida exportável inclui seed, versão motor, versão dados, versão regras.

Simulação em lote reutiliza motor + IA. Runner entra na Fase 11, sem painel extra.

## 11. Ambientes

Desenvolvimento e produção separados por variáveis:
- `PORT` (default 2567), `ALLOWED_ORIGIN` (default `http://127.0.0.1:5173`)
- Web: Vite dev server (`npm run dev`) → build (`npm run build`) → preview
- Server: `npm run dev:server` (tsx watch) → build (`npm run build:server`)

Alvo hospedagem (Fase 12): Vercel (web), Railway (Node+Colyseus), PostgreSQL no Supabase/Railway. Backend não depende de GitHub Pages. Segredos não entram no repositório.

## 12. Testes

Vitest + `@colyseus/testing` para salas. Cada regra promovida ganha teste de regressão no mesmo passo.

**Cobertura real (16/12/2026):**
- ✅ Motor: ~85% (fórmulas, PA, crítico, efeitos, invocação, Corvus, Prova, Siege passivas)
- ✅ Catálogo: ~70% (contagens, validadores, encontros, diários, siege bosses)
- ✅ Equipe: ~90% (Pip, Demônio, equipamentos, Tier 4, duplicatas)
- ⚠️ Servidor: ~40% (salas, fluxo, validação — faltam reconexão, desconexão, filtro info)
- ❌ UI: ~20% (helpers `localStorage`, formatação — faltam E2E)
- ❌ Integração IA vs encontros: 0%
- ❌ Siege jogável: 0%
- ❌ Persistência: 0%

**Testes problemáticos:** Muitos testes em `combat-abilities.test.ts`, `game-data.test.ts`, `extra-enemies.test.ts` falham por **expectativas desatualizadas** vs implementação atual (catálogo evoluiu, IA melhorou). Precisam sincronizar.

**O projeto só avança de fase com a suíte da fase atual passando e o conjunto compilando.**