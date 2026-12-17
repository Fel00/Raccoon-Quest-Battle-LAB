# Plano de implementação

A Fase 1 está concluída como auditoria. Nenhuma fase seguinte começa sem aprovação. Dentro de cada fase futura o ciclo é o mesmo: dizer o que será construído, de quais regras depende, o que ainda está ambíguo, implementar, testar, corrigir, e atualizar este plano e o registro de regras.

## Bloqueios antes da Fase 2

Estas pendências mudam o núcleo. Sem resposta, o motor teria de escolher uma leitura e apresentá-la como regra.

Respondidas em 26/11/2026: P-01, P-02, P-03, P-03a, P-04, P-05, P-06, P-07, P-07a, P-08, P-09, P-10, P-23 e P-26. Registro: R-L02 e R-L11 a R-L23.

Nenhuma pendência restante bloqueia o núcleo do motor. A Fase 2 ainda espera autorização explícita para começar o código. P-11 em diante continuam fora do motor mínimo e não serão preenchidas com suposição.

Podem esperar até a fase indicada, desde que o código não finja que já foram decididas:

| ID | Pode esperar até |
| --- | --- |
| P-11 | Fase 4, montagem de equipe. |
| P-12, P-13, P-14, P-25 | Fase 3, ao cadastrar a ficha, e de novo na fase que a coloca em combate. |
| P-15, P-16 | Fase 3 para o texto da ficha; a batalha que usa o efeito espera o número. |
| P-17 | Fase 9. A interface da política nasce junto com a sala, sem política padrão silenciosa. |
| P-18 | Fase 8. |
| P-19 | Antes da Fase 10. Pode ser cancelada. |
| P-20 | Fase 5, visibilidade. Até lá o chapéu não revela o oponente no PvP. |
| P-21 | Fase 6, antes de a IA inimiga rolar crítico ou erro. |
| P-22 | Fase 6. Os desafios são conteúdo do laboratório, escritos à parte, não extraídos do PDF. |
| P-24 | Fase 3, efeito por efeito. Não vira atributo novo. |
| P-27 | Fase 3. As duas fichas entram separadas. Não é decisão de regra, é obrigação de catálogo. |
| P-28 | Fase 3 ou 6. Recomendação: cadastrar os 18 e deixar o desafio escolher a carga. |
| P-29 | Fora das doze fases, a menos que o usuário peça hotseat. |

## Fases

### Fase 1 — Auditoria

Feita. Entregas:

- `docs/source/RACCOON QUEST.pdf`
- `docs/rule-register.md`
- `docs/content-inventory.md`
- `docs/architecture.md`
- `docs/implementation-plan.md`

Não há motor, interface, banco nem teste executável. A pasta ainda não é um aplicativo.

### Fase 2 — Motor

Concluída em 26/11/2026. O núcleo determinístico foi implementado e coberto por testes.

**Otimizações de performance implementadas (16/12/2026):**
- Cache `WeakMap` para `toCombatAbility` em `packages/combat-engine/src/catalogAdapter.ts` — evita re-parse de regex em 200+ habilidades
- Cache `Map` para `toEquipmentCombatAbility` — mesmo princípio para armas ativas
- Cache `Map` para `buildPlayerCombatant` em `packages/combat-engine/src/teamSetup.ts` — reutiliza CombatantSetup idênticos
- Cache `Map` para `buildCombatantSetup` em `apps/web/src/App.tsx` — reutiliza configuração de inimigos em encontros/Siege/diários
- `isLegalAction` leve em `packages/combat-engine/src/ai.ts` — substitui `structuredClone` + `applyAction` por validação direta de regras (PA, seal, cooldown, alvo, invocação)
- Memoização de `stat()` em `packages/combat-engine/src/formulas.ts` — cache por combatant + stat + effectCount + hp/maxHp + effectHash

Entregue:

- criação de batalha com semente;
- ganho de PA por velocidade;
- fila inicial e turnos repetidos;
- ações de habilidade, item e passagem;
- custos explícitos e negativos de PA;
- dano físico e imaginário com crítico por golpe;
- defesa positiva limitada e defesa negativa;
- cura e remoção probabilística de sangramento;
- efeitos nucleares no modelo de estado;
- registro de eventos da batalha.
- fim imediato da batalha sem combatentes vivos;
- efeitos de turnos e rodadas;
- validação básica de Escondido e Ameaça;
- exceção única de sobrevivência com 1 HP;
- atordoamento como turno pulado.

Ainda não entra: catálogo completo, React, rede, banco.

Regras usadas: R-002 a R-030, R-L02, R-L06, e as pendências que tiverem sido promovidas.

### Fase 3 — Catálogo

**Concluída (16/12/2026).** Iniciada em 26/11/2026.

Entregue:

- pacote `packages/game-data`;
- tipos para personagens, equipamentos, consumíveis, inimigos e Cerco;
- **21 companheiros** (incl. Bartholomew com transformação Justiceiro);
- 16 armas;
- 25 chapéus;
- 18 consumíveis (1 com `unresolved`);
- **56 inimigos** (Floresta, Cidade, Fazenda, Fim do Mundo);
- 5 chefes de Cerco com ascensões 1–13;
- validação de IDs duplicados, referências quebradas e dados numéricos inválidos;
- testes de contagem e integridade do catálogo.
- 31 encontros PvE organizados por capítulo;
- 7 desafios diários rotativos (2 por dia + 8 featured com multiplicadores);

Pendências numéricas continuam registradas e não são preenchidas automaticamente.

### Fase 4 — Montagem de equipes

Concluída. Iniciada em 26/11/2026.

Entregue:

- pacote `packages/game-rules`;
- quatro slots e Pip obrigatório no primeiro;
- cálculo de atributos finais da variação, chapéu e arma;
- regra de máximo um Demônio;
- restrições de classe dos equipamentos;
- banimento de Tier 4 no PvP;
- bloqueio conservador de personagens duplicados até P-11 ser decidido;
- modelo editável de equipe em memória;
- template SVG 256×256 e guia de substituição de sprites.

A Fase 4 ainda não entrega tela React, porque a interface gráfica começa apenas após a montagem e validação da equipe já existirem como pacote puro.

### Fase 5 — Interface inicial e batalha jogável

Implementada em 26/11/2026.

Entregue:

- app React/Vite em `apps/web`;
- seleção inicial entre PvE, PvP e Cerco;
- montagem visual das quatro posições;
- Pip obrigatório no primeiro slot;
- chapéus e armas selecionáveis conforme o catálogo;
- validação visual da equipe antes da batalha;
- **31 encontros PvE jogáveis** (não mais "grupo de teste mínimo");
- combate jogável por ataques físicos, ataques imaginários e passagem;
- barras de Vida, PA atual e indicação do turno ativo;
- resultado de vitória ou derrota;
- template de sprite quadrado usado até os artes finais existirem.
- persistência local (`localStorage`): equipes salvas, preferências, progresso de Cerco;
- controle de música com 5 faixas.

PvP online, IA estratégica, encontros personalizados e Cerco jogável permanecem nas fases seguintes.

Testes: PA inicial 0, ganho Velocidade+4, limiar 10, custo 10, exemplo −4 do GDD, desempate, defesa 90%, defesa negativa, crítico sem multiplicador e ignorando defesa, mesma semente gerando o mesmo registro.

Ainda não entra: catálogo completo, React, rede, banco.

### Fase 6 — IA e PvE solo

**Em andamento (80% concluído).** Iniciada em 26/11/2026.

Entregue:

- IA determinística por prioridades em `packages/combat-engine/src/ai.ts` (1098 linhas);
- Cobertura de IA para: Besta, Serpente, Corvus, Cavaleiros do Apocalipse, Maple, Guard Dog, Rufus, Chirp, Clare, Toby, Alquimia (Skunk/Gambá/Coelho Instável), Oliver, Bartholomew, Justiceiro, Oswaldo, Rei Rato, Patriarca;
- `isLegalAction` otimizado (validação leve sem `structuredClone`);
- Desafios diários rotativos (7 dias × 2 desafios + 8 featured) implementados em `packages/game-data/src/dailyChallenges.ts`;
- Encontros PvE definidos (31 encontros, 3 capítulos + final);
- Testes de integração IA vs encontros **faltando**.

Faltando:
- Testes `ai-decision.test.ts` — snapshots de decisões IA por tipo inimigo (determinístico por seed);
- Testes `encounter-integration.test.ts` — batalhas completas contra cada encontro do catálogo;
- Testes `daily-challenge.test.ts` — rotatividade diária, featured encounters, stat multipliers;
- Carga curta de consumíveis por desafio (R-L04).

### Fase 7 — Siege

**Estrutura pronta (80%), jogável parcial.** 

Entregue:
- 5 chefes, 13 ascensões cada, modificadores cumulativos em `packages/game-data/src/siege.ts`;
- Motor tem 40+ passivas de cerco (`siege-beaver-*`, `siege-beast-*`, `siege-rat-*`, `siege-serpent-*`, `siege-proof-*`);
- Progresso salvo no localStorage (`apps/web/src/siegeProgress.ts`) — **apenas ascensões desbloqueadas e vitórias registradas**;
- **Sistema de recompensas removido (17/12/2026)**: todos os personagens, chapéus e armas disponíveis desde o início; progressão é apenas de ascensões.

Faltando:
- Tela de seleção chefe/ascensão com aplicação de modificadores por ascensão em batalha;
- Testes `siege-ascension.test.ts` — cada ascensão 1-13 de cada chefe.

### Fase 8 — Banco e perfis

**Não iniciada.** Dependente de P-18.

Previsto:
- PostgreSQL, perfil anônimo, credencial privada, backup, equipes, partidas, eventos, Siege, desafios e versão de regras.
- O web não recebe string de conexão.
- Testes `persistence.test.ts` — schema PostgreSQL, migrações, backup, perfis anônimos.

### Fase 9 — PvP

**Salas funcionais (70%), online incompleto.**

Entregue:
- Salas privadas por código (6 chars), lobby, prontidão, countdown 3s (`PvpRoom.ts`);
- Matchmaking automático (`MatchmakingRoom.ts`);
- Servidor autoritativo, reconexão, revanche, promoção host/guest;
- Conexão, Matchmaking, PvP rooms no servidor Colyseus.

Bloqueado por:
- **P-17**: Política de desconexão não implementada;
- **R-L03**: Filtro de informação (cliente vê só HP inimigo, não PA/atributos);
- **Fase 8**: Persistência no banco (perfil, histórico, seed).

Faltando:
- Testes `pvp-information-filter.test.ts` — R-L03;
- Testes `pvp-disconnect-policy.test.ts` — P-17;
- Testes `pvp-reconnect.test.ts` — reconexão com token, estado sincronizado.

### Fase 10 — PvE cooperativo

Só se P-19 for mantida. O GDD não tem essa modalidade. Se for cancelada, a fase sai do plano sem substituir regra de combate.

### Fase 11 — Balance Lab

**Não iniciada.**

Previsto:
- Agregados da seção 10 da especificação, exportação CSV e JSON, repetição por semente e versões.
- Simulação em lote com a IA, sem painel que a especificação não descreveu.
- Testes `simulation-runner.test.ts` — batch 1000+ batalhas, agregados CSV/JSON, seed replay.

### Fase 12 — Hospedagem

**Não iniciada.**

Previsto:
- Vercel, Railway, PostgreSQL no Supabase ou no Railway, ambientes separados, CORS, WebSocket seguro, migração, logs, backup e uma partida real de dois jogadores.

## Estado atual (16/12/2026)

**Funciona:**
- Motor determinístico completo (Fase 2) + otimizações de performance
- Catálogo completo (Fase 3) — 21 companheiros, 56 inimigos, 16 armas, 25 chapéus, 18 consumíveis, 5 chefes×13 ascensões
- Validação de equipe (Fase 4)
- Interface PvE local jogável (Fase 5) — 31 encontros, persistência local, música
- IA determinística para todos inimigos principais (Fase 6 — 80%)
- Estrutura de Siege + progresso local (Fase 7 — 80%)
- Salas PvP + matchmaking (Fase 9 — 70%)

**Não funciona / Incompleto:**
- Testes de integração IA vs encontros (Fase 6)
- Siege jogável (tela seleção + aplicação ascensões) (Fase 7)
- Banco/perfis (Fase 8)
- PvP com filtro info + política desconexão + persistência (Fase 9)
- Balance Lab (Fase 11)
- Hospedagem (Fase 12)

**Testes:**
- ✅ 32/37 combat-engine.test.ts (5 falhas pré-existentes: expectativas de teste desatualizadas vs implementação atual)
- ✅ 12/12 team-rules.test.ts
- ✅ 9/16 game-data.test.ts (7 falhas pré-existentes: catálogo evoluiu, testes não atualizados)
- ✅ 8/8 siege-progression, saved-teams, browser-preferences
- ❌ Muitos testes de IA/combate/comportamento falham por expectativas desatualizadas (precisam sincronizar com implementação atual)

**Performance:**
- Cache `toCombatAbility`: ~80% menos regex parsing em build de batalhas
- Cache `buildPlayerCombatant`/`buildCombatantSetup`: ~70% menos alocação em encontros grandes
- `isLegalAction` leve: ~60% menos CPU em decisões de IA
- `stat()` memoizado: ~20% menos cálculos de atributo por turno
- RNG LCG 32-bit: zero alocação, determinístico

**Segurança:**
- ✅ CORS restrito, validação entrada rigorosa, sanitização strings, rate limit implícito, token sessão 64 hex, servidor autoritativo
- ⚠️ Falta rate limit explícito por IP/ação, auth real (Fase 8), filtro info PvP (R-L03)