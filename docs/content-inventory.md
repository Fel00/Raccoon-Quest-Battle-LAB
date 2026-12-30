# Inventário de conteúdo — jogo base

Fonte: `docs/source/RACCOON QUEST.pdf`. Nada aqui foi inventado para preencher lacuna. Onde o PDF não dá um número, o campo fica em branco e a pendência aponta para `docs/rule-register.md`.

DLC: o PDF não tem seção de DLC. Este inventário inclui o jogo base e os personagens extras fornecidos em `Personagensextras.pdf`.

A Vara de Pescar Infantil (Tridente da Maré da Dama do Lago) é conteúdo original adicionado ao catálogo, não consta no PDF. Em roleplay, a Guardiã do Lago a entrega ao grupo para deter o Falso Profeta; no sistema, fica disponível no catálogo sem exigir vitória prévia no confronto.

Encontros prontos (quantos inimigos entram juntos, e com quais consumíveis) não estão no PDF. Ver P-22. Os cenários implementados para o quadro ficam em `packages/game-data/src/encounters.ts`; os desafios diários e seus modificadores rotativos em dois desafios sobrepostos e oito encontros por dia ficam em `packages/game-data/src/dailyChallenges.ts`.

---

## 1. Classes

Aventureiro (também grafado Aventureira), Mago, Guerreiro, Ladino, Bardo, Demônio.

Demônio: no máximo um por equipe (R-033).

## 2. Atributos de ficha

Vida, Ataque, Imaginação, Defesa, Velocidade. Precisão e Taxa Crítica não aparecem nas fichas; nos heróis os padrões são 100% e 10% (R-013, R-014). Nos oponentes, ver P-21.

## 3. Variações de Pip

Todas têm raça Guaxinim, a passiva Imaginação fértil, e passam a existir conforme o chapéu (R-032). Sem chapéu compatível, a ficha ativa é Adventure.

| Variação | Classe | Vida | Ataque | Imaginação | Defesa | Velocidade | Ativas | Passivas além de Imaginação fértil |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Pip (Adventure) | Aventureiro | 600 | 30 | 40 | 30 | 3 | Arranhão Explorador; Emboscada; Mochila de Suprimentos | nenhuma |
| Pip (Old Sage) | Mago | 600 | 30 | 40 | 20 | 3 | Bola de fogo; Explosão Instável; Meteoro! | Inventando regras |
| Pip (Trash Knight) | Guerreiro | 600 | 40 | 60 | 40 | 3 | Golpe do vento cortante; Sequência de golpes sérios; Alta proteção | Constante ameaça |
| Pip (The Fool) | Ladino | 600 | 40 | 50 | 25 | 3 | Arremesso de adaga; Sala da brincadeira; Roubo de táticas | nenhuma |
| Pip (Bringer of Melodies) | Bardo | 600 | 30 | 50 | 20 | 3 | Absurdo de alto; Melodia criativa; Mudança de ritmo | Uma banda grandiosa |

Sala da brincadeira custa 20 PA (R-021). Sequência de golpes sérios está em P-15.

## 4. Companheiros jogáveis

Vinte e um. Os quatro últimos entram por desbloqueio de cerco, mas a ficha jogável já está no PDF e entra no catálogo. Não são a mesma ficha do chefe (P-27).

| Personagem | Raça | Classe | Vida | Atq | Ima | Def | Vel | Ativas | Passivas |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Chirp | Passarinho | Bardo | 400 | 30 | 40 | 30 | 5 | Bico rápido; Melodia da ação; Melodia da graça | Duetos amigáveis |
| Harold | Sapo | Mago | 400 | 10 | 30 | 30 | 4 | Trovão! (15 PA); Meditação; Ondas de raios saltantes | Poder em excesso |
| Louise | Castor | Guerreiro | 800 | 30 | 10 | 60 | 3 | Machadada; Um golpe perigoso; Grito de guerra (Ameaça por 4 turnos) | Rígido (uma vez por combate, evita um golpe fatal, restaura 20% da Vida e concede imunidade a dano até o fim do próximo turno) |
| Leonard | Camaleão | Ladino | 400 | 80 | 30 | 30 | 4 | Estocada; Golpe na surdina; Camuflar | Fofoqueiro vulnerável |
| Dazy | Lontra | Aventureira | 600 | 30 | 40 | 40 | 3 | Golpe iluminado (+10 Imaginação permanente, até +50); A luz eterna (−20% Precisão); Compartilhar poções | Um momento de paz; Ação de Suporte (+PA por Imaginação) |
| Hazard | Gato | Ladino | 600 | 40 | 20 | 40 | 4 | Garras rápidas; Aquele que jaz nas sombras; Perseguidor | Oportunista |
| Oliver | Tartaruga | Guerreiro | 800 | 20 | 20 | 50 | 1 | Mordida; Casco; Ir com tudo | Devagar e sempre |
| Sophie | Ouriço | Aventureira | 800 | 20 | 20 | 50 | 3 | Mordida; Dormir; Explosão de espinhos | Sistema de defesa; Cooperação Aditiva |
| O Rei Rato | Rato | Ladino | 800 | 30 | 10 | 40 | 3 | Mordida; Dormir; Pressão do Submundo (Ameaça e −20% Precisão por 3 turnos) | Mestre das ruas |
| Oswaldo | Coelho | Mago | 600 | 20 | 50 | 20 | 5 | Névoa macabra; Maldição; Barreira mágica | Corpo Amaldiçoado |
| Bass | Bassariscus | Ladino | 400 | 40 | 20 | 30 | 5 | Batedor de Carteiras; Bomba de Fumaça; Fuga Tática | Trabalho nas Sombras |
| Toby | Cachorro (Salsicha) | Bardo | 400 | 10 | 30 | 40 | 4 | Farejar (−20 Defesa; remove Escondido e aplica −20 Defesa adicional); Latido Motivacional; Avanço Rápido | Dançinha |
| Henrietta | Galinha | Aventureira | 800 | 20 | 40 | 30 | 3 | Ovo Explosivo; Estilhaços de Casca; Chocar Estratégia (Ovo ×2 e +40% crítico) | Mãe Furiosa (+20% Taxa Crítica) |
| Rufus | Cachorro (Golden Retriever) | Guerreiro | 800 | 30 | 40 | 50 | 2 | Mordida Sagrada; Aura de Inspiração; Guardião Fiel (Ameaça e contra-ataque por 3 turnos) | Luz Guia; Caçador de Demônios (dano ×2 contra Demônios) |
| Clare | Ovelha | Bardo | 500 | 10 | 60 | 20 | 4 | Canção de Cura; Hino de Proteção; Canto do Coral (50% de chance de atordoar Demônios) | Voz Divina; Fé Transbordante |
| Charley | Toupeira | Aventureiro | 600 | 32 | 37 | 65 | 4 | Golpe com Pá; Cavar Túnel; Emergir | Base subterrânea; Caça ao tesouro |
| Melora | Abelha | Mago | 500 | 23 | 40 | 15 | 6 | Dança da Colmeia; Lança da Rainha; Conjurar Colmeia | Estoque Real |
| Skunk | Gambá | Mago | 450 | 20 | 40 | 20 | 4 | Frasco de Solvente; Catalisador Instável; Reação Explosiva | Alquimia Avançada; Setup de Laboratório |
| A Besta | Urso | Demônio | 1200 | 80 | 0 | 30 | 2 | Ronco; Garra da fera; Abocanhar | O sono eterno; Sangue para o Deus do sangue; Competição por domínio. Desbloqueio: ascensão 4 da Besta. O jogador não controla as ações. |
| O Falso Profeta | Bode | Demônio | 1000 | 10 | 10 | 50 | 2 | Barreira do Destino; Sopro do Vazio; Oração Sombria | Profecia Inevitável; Competição por domínio. Desbloqueio: ascensão 4. |
| A Serpente | Cobra | Demônio | 500 | 20 | 50 | 20 | 4 | Fruto da Tentação; O Beijo de Judas; Condenação | Enganadora; Competição por domínio. Desbloqueio: ascensão 4 da Serpente. |

O Rei Rato jogável tem duas ativas, não três (R-005).

## 5. Armas

Dezessete: dezesseis do PDF e uma arma original. Tier 4 é banido do PvP (R-038). “Ativa” na coluna da habilidade é a habilidade extra da arma; “Passiva” não gasta uma ação.

| # | Nome de jogo | Atributos | Tipo | Habilidade | Restrição |
| --- | --- | --- | --- | --- | --- |
| 1 | O Galho Retorcido | +5 Imaginação | Passiva | Foco Inicial (+10% dano imaginário, +20% Taxa Crítica imaginária) | — |
| 2 | O Guarda-Chuva Velho | +4 Ataque / +2 Imaginação | Ativa | Postura Defensiva | — |
| 3 | A Tampa de Lixeira Amassada | +5 Ataque | Passiva | Barreira Improvisada | Guerreiro ou Aventureiro |
| 4 | O Estilete de Escritório | +10 Ataque | Passiva | Corte Cirúrgico | — |
| 5 | O Rolo de Macarrão | +12 Ataque | Passiva | Presença Provocativa | Guerreiro |
| 6 | O Espelho de Mão Rachado | +12 Imaginação | Ativa, 10 PA, recarga 2 rodadas | Reflexo Invertido | Mago ou Demônio |
| 7 | O Tubo de PVC | +6 Ataque / +6 Imaginação | Ativa, 10 PA | Disparo de Ar Comprimido | — |
| 8 | O Pé de Cabra Metálico | +14 Ataque | Passiva | Alavancagem Absoluta (ignora 20% da Defesa em ataques físicos) | — |
| 9 | O Estilingue de Elástico de Soro | +10 Ataque | Passiva | Olho de Águia | — |
| 10 | O Ponteiro da Torre do Relógio | +20 Imaginação | Passiva | Paradoxo Temporal | — |
| 11 | A Corrente de Cadeado de Bicicleta | +12 Ataque / +12 Imaginação | Ativa, custo escrito como 5 PA | Aprisionar Passos | — |
| 12 | A Tesoura de Jardinagem Velha | +18 Ataque | Passiva | Emboscar Poda | Ladino |
| 13 | O Megafone de Plástico Trincado | +18 Imaginação | Ativa, 10 PA | Clamor Amplificado (+20 Ataque e Imaginação por 2 rodadas) | Bardo ou Mago |
| 14 | O Giz de Cera Preto Inteiro | +22 Imaginação | Passiva | Borrar a Realidade | Mago ou Demônio |
| 15 | A Engrenagem Dourada | +15 Ataque / +15 Imaginação | Passiva | Legado Engrenado | — |
| 16 | Machado do Desmatador | +30 Ataque / +10 Imaginação | Passiva | Corte Estratégico | Guerreiro ou Aventureiro. Banido do PvP. |
| 17 | A Vara de Pescar Infantil | +25 Ataque / +15 Imaginação / +10 Defesa | Passiva | Maré Contrária (+3 pontos percentuais de Taxa Crítica por acúmulo de Prova, até +40%; não é fonte de Prova; em Pip Trash Knight, Golpe do vento cortante também concede +15 Imaginação por 2 turnos, acumuláveis com o bônus crítico) | — |

O custo 5 de Aprisionar Passos é P-02. Corte Estratégico mistura redução percentual e “ignorar defesa” (P-26).

## 6. Chapéus

Vinte e cinco. A coluna Pip é a variação habilitada. Tier 4 é banido do PvP.

| # | Nome | Atributos | Pip | Passiva |
| --- | --- | --- | --- | --- |
| 1 | A Touca de Natação Velha | +30 Vida / +3 Defesa | Adventure | — |
| 2 | O Boné de Posto de Gasolina | +1 Velocidade | Adventure | — |
| 3 | O Balde de Praia Furado | +50 Vida / +5 Defesa | Trash Knight | — |
| 4 | A Caixa de Papelão Cortada | +8 Defesa | Trash Knight | +10 Defesa no primeiro turno |
| 5 | O Lenço de Pescoço Dobrado | +20 Vida / +1 Velocidade | Adventure | +5% esquiva contra físico em área |
| 6 | A Panela de Pressão Sem Cabo | +65 Vida | Trash Knight | Ao sofrer crítico, reflete 30 de dano puro |
| 7 | O Cone de Trânsito Pequeno | +80 Vida / +5 Defesa | Old Sage | Dano imaginário causa +5 ignorados pela defesa |
| 8 | A Máscara de Carnaval de Plástico | +1 Velocidade / +6 Defesa | The Fool | Ao aplicar sangramento, cura 5% da vida máxima |
| 9 | O Fone de Ouvido Estourado | +2 Velocidade | Bringer of Melodies | Habilidade de suporte gera +1 PA para o alvo |
| 10 | O Coador de Café de Pano | +100 Vida / +4 Defesa | Adventure | Consumíveis de cura ou status usados por este personagem rendem +25% |
| 11 | Os Óculos de Natação Riscados | +1 Velocidade / +8 Defesa | Old Sage | Mostra HP, PA e Defesa numéricos dos inimigos. Conflito com PvP: P-20 |
| 12 | O Chapéu de Palha Junino | +70 Vida / +1 Velocidade | The Fool | +30 de dano que ignora Defesa contra oponente sangrando |
| 13 | O Escorredor de Macarrão de Inox | +14 Defesa | Trash Knight | Com Ameaça, +10% Taxa Crítica e 10% de anular um golpe direto de alvo único |
| 14 | A Boina de Feltro do Vovô | +180 Vida / +15 Defesa / +1 Velocidade | Adventure | Em Pip, Mochila de Suprimentos concede +30 Ataque, Defesa e Imaginação por 2 turnos e cura 2× imaginação. Nos demais, cura feita +15% |
| 15 | O Capacete de Moto Antigo | +250 Vida / +22 Defesa | Trash Knight | Em Pip, Ameaça impede redução de status e sangramento, e remove sangramento ao ganhá-la. Nos demais, dano resistido gera 1 PA a cada 20 de defesa, e Ameaça reduz em 40% a chance de sofrer crítico |
| 16 | A Máscara de Gás de Pintor | +120 Vida / +12 Defesa / +2 Velocidade | The Fool | Em Pip, Roubo de táticas aplica −30% de precisão no próximo oponente da fila. Nos demais, Escondido dá +20 de ataque por um turno |
| 17 | A Armação de Abajur de Metal | +150 Vida / +3 Velocidade | Old Sage | Crítico aumenta o dano em 20%, além do crítico comum |
| 18 | A Cartola de Mágico de Feltro | +140 Vida / +15 Defesa / +2 Velocidade | Bringer of Melodies | Taxa crítica +2% por ponto de velocidade; em Pip, Melodia Criativa dá +20% Taxa Crítica à equipe por 2 turnos e Absurdo de Alto causa 5× Velocidade de dano em área adicional |
| 19 | A Coroa de Fast-Food Amassada | +200 Vida / +10 Defesa / +1 Velocidade | Adventure | Em Pip, Arranhão Explorador tem 80% de chance de aplicar Escondido; entrar em Escondido concede +10 PA e +100% Taxa Crítica enquanto durar. Nos demais, sobrevive a dano letal uma vez por combate |
| 20 | O Gorro de Lã com Pompom | +300 Vida / +25 Defesa | Trash Knight | Em Pip, Alta Proteção concede +50% de dano causado por 3 turnos, no lugar da passiva comum. Nos demais, no fim da rodada, se passou o turno ou não fez ação ofensiva, purifica debuff e cura 8% da vida máxima |
| 21 | Elmo do Rei Castor | +220 Vida / +18 Defesa / +1 Velocidade | Adventure | Domínio Florestal. Banido do PvP. Recompensa: ascensão 4 do Castor Patriarca |
| 22 | Pele da Fera Imortal | +300 Vida / +20 Defesa / −1 Velocidade | Trash Knight | Sangue Primordial. Na Besta, ela deixa de pular turnos. Banido do PvP. Recompensa: ascensão 9 da Besta |
| 23 | Capa do Submundo | +180 Vida / +12 Defesa / +2 Velocidade | The Fool | Comando da Ralé. Banido do PvP. Recompensa: ascensão 7 do Rei Rato |
| 24 | Olhos da Serpente | +140 Vida / +15 Defesa / +2 Velocidade | Old Sage | Marca da Perdição. Banido do PvP. Recompensa: ascensão 9 da Serpente |
| 25 | Manto do Arauto | +200 Vida / +25 Defesa | Adventure | Destino Inexorável. Banido do PvP. Recompensa: ascensão 9 do Falso Profeta |

A passiva do item 17 altera o crítico: o GDD diz que crítico não tem multiplicador de dano (R-015) e, neste chapéu, o dano do crítico aumenta 20%. As duas frases convivem: a regra geral não multiplica; este item é a exceção escrita.

## 7. Consumíveis

Dezoito. Uso único, custa o turno (R-006). No laboratório o menu só existe no PvE (R-L04). Se o catálogo nasce completo: P-28.

| # | Nome | Efeito escrito |
| --- | --- | --- |
| 1 | A Maçã Mordida | Cura 150 de um aliado |
| 2 | O Suco de Caixinha de Uva | Cura 80 e remove redução de velocidade |
| 3 | O Chiclete Mastigado | +10 Defesa ao usuário por 2 rodadas |
| 4 | O Pacote de Salgadinho de Queijo | +5 Ataque e +5 Imaginação ao usuário por 2 rodadas |
| 5 | O Ovo Podre | −15% Precisão do alvo por 1 rodada |
| 6 | A Pilha Palito Velha | Revive com 15% da vida máxima |
| 7 | A Lata de Refrigerante Chacoalhada | Cura 350 e +2 PA na próxima rodada |
| 8 | O Pedaço de Pizza Fria | Cura 250 do alvo e dos aliados adjacentes na ordem de turnos (P-16) |
| 9 | A Bala de Canela Picante | O próximo ataque ofensivo aplica Queimadura Imaginária: 30 de dano fixo no fim do turno do alvo |
| 10 | O Tubo de Cola Escolar | −2 Velocidade por 2 rodadas |
| 11 | A Pimenta Malagueta | +20 Ataque por 2 rodadas e −20 de vida por rodada enquanto durar |
| 12 | O Vidro de Nebulização | Remove até dois debuffs negativos de um aliado |
| 13 | A Bateria de Controle Remoto | Revive com 40% da vida máxima |
| 14 | O Sachê de Maionese Caseira | Cura 800 e imunidade a controle por 1 rodada |
| 15 | A Lata de Atum Premium | Cura 100% da vida de um herói |
| 16 | O Café Expresso Gelado | +4 Velocidade e o dobro de PA acumulado por 2 rodadas |
| 17 | A Sacola de Gelo para Lesões | +30 Defesa e imunidade a crítico e sangramento por 3 rodadas |
| 18 | A Bebida Energética de Marca | Revive com 60% da vida máxima e +5 PA imediatos |

## 8. Efeitos nomeados

Núcleo, páginas 1–2: Ameaça, Escondido, Sangramento, Atordoado.

Nomeados depois, sem uma seção própria de regras:

| Efeito | Onde aparece |
| --- | --- |
| Corrosão | Skunk e Gambá Nebuloso. Reduz defesa ao longo dos turnos, com tetos diferentes (−20 e −30). |
| Instabilidade | Skunk e Coelho Instável. Marca de preparação, sem dano próprio. |
| Traído | O Beijo de Judas em aliado, e ascensão 9 da Serpente. −20 Defesa. O Giz de Cera cita Traído como debuff alongável. |
| Marcado pela Serpente | Serpente, Cão Marcado, Coelho Marcado, Olhos da Serpente. Os números não são iguais entre a habilidade e os inimigos marcados. |
| Prova | Falso Profeta, Devoto Cabra, Fanático da Colheita, Acólita do Leite, Manto do Arauto (lá o nome é Presságio). |
| Presságio | Manto do Arauto. Até 5. Não é a mesma pilha de Prova. |
| Queimadura Imaginária | Bala de Canela. 30 de dano fixo. |
| Frasco Extra | Skunk. Recurso, não um status de combate comum. Máximo 3. |
| Escudo | Ascensão 11 do Falso Profeta: Oração Sombria aplica escudo de 100. O conceito de escudo não existe no restante do PDF. |
| Veneno | Citado só no Vidro de Nebulização, entre exemplos de debuff. Nenhuma habilidade aplica Veneno. |
| Vida Baixa | Henrietta. Sem número (P-15). |

## 9. Oponentes

Quarenta e oito fichas documentadas no documento principal e quatro minibosses no suplemento. Corvus, Príncipe Mercador é uma variante de implementação adicionada ao catálogo. Chefes e secretos estão no fim de cada capítulo. Várias habilidades de oponente são mais curtas que as dos heróis; o inventário não completa o que os PDFs omitiram.

### Floresta — capítulo 1

| Nome | Classe | Vida | Atq | Ima | Def | Vel | Habilidades |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Esquilo Coletor | Aventureiro | 80 | 12 | 5 | 5 | 4 | Arremesso de Casca; Rápido Esquivo; Fruta Curadora |
| Pássaro Imitador | Bardo | 60 | 10 | 15 | 3 | 5 | Repetição; Bicada; Canto Veloz (cura 20x Velocidade e concede +5 Velocidade por 1 turno) |
| Rato da Madeira | Ladino | 50 | 8 | 2 | 2 | 4 | Roída; Morder |
| Joaninha Encouraçada | Guerreiro | 100 | 5 | 20 | 25 | 2 | Bola Brilhante; Encolher |
| Sapo Peculiar | Mago | 120 | 8 | 20 | 10 | 3 | Lambida Sono; Canto do Sapo; Meditação |
| Iniciado da Arte Arcana | Mago | 170 | 8 | 30 | 10 | 4 | Raio Direto; Meditação |
| Ouriço Espinhoso | Aventureiro | 150 | 10 | 5 | 20 | 2 | Enrolar; Espinhos |
| Coruja Sábia | Mago | 200 | 15 | 30 | 15 | 4 | Voo Silencioso; Bote das Sombras; Pium |
| Castor Serrador | Guerreiro | 180 | 22 | 5 | 25 | 3 | Serra Giratória; Construir Barricada |
| Castor Engenheiro | Aventureiro | 150 | 15 | 10 | 20 | 2 | Armadilha de Galho; Derrubar Árvore (requer 2 turnos) |
| Lobo Cinzento | Guerreiro | 330 | 25 | 5 | 15 | 4 | Mordida Sanguinária; Uivo |
| Morcego Vampiro | Ladino | 100 | 18 | 10 | 8 | 6 | Sugador de Sangue; Eco Localizador |
| Cervo Guardião | Guerreiro | 450 | 20 | 15 | 30 | 3 | Galhada Poderosa; Postura de Defesa; Carga |
| Esquilo Voador | Aventureiro | 90 | 14 | 5 | 8 | 5 | Planar; Noz Explosiva |
| Pássaro da Tempestade | Mago | 400 | 20 | 40 | 20 | 5 | Garra Elétrica; Chuva de Penas; Refúgio na Altura. Chefe de área. |
| Corvo Cobrador | Ladino | 440 | 72 | 18 | 51 | 4 | Cobrança Fracionada: cinco instâncias físicas que geram Gemas para a economia de Corvus. |
| Corvo Investidor | Mago | 420 | 18 | 68 | 30 | 5 | Juros Compostos: cinco instâncias imaginárias que geram Moedas para a economia de Corvus. |
| Corvus, Príncipe Mercador | Aventureiro | 900 | 45 | 90 | 45 | 6 | Kit e IA da versão jogável; sprite de inimigo. |
| Castor Patriarca | Guerreiro | 700 | 30 | 10 | 35 | 2 | Machado Gigante; Chamar Reforços; Barricada de Troncos. Chefe final. |
| A Besta | Demônio | 1200 | 80 | 0 | 50 | 3 | Ronco; Garra da fera; Abocanhar. Passivas: O sono eterno; Sangue para o Deus do sangue. Chefe secreto. |

Velocidade 6 do Morcego está fora da escala citada (P-06). A barricada não tem velocidade (P-13).

### Cidade — capítulo 2

| Nome | Classe | Vida | Atq | Ima | Def | Vel | Notas de kit |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Rato Esfomeado | Ladino | 200 | 15 | 5 | 10 | 3 | Mordida Suja. Passiva Roer Canos. |
| Pombo Sujo | Aventureiro | 180 | 12 | 8 | 8 | 4 | Bicada Rápida; Voo Rasante. |
| Gato Vadio | Guerreiro | 350 | 20 | 10 | 15 | 4 | Arranhão; Postura Defensiva. Passiva Instinto Felino. |
| Rato Capanga | Ladino | 300 | 22 | 5 | 15 | 3 | Estocada Rápida; Esperar na Sombra. Passiva Poder do Grupo. |
| Rato Batedor de Carteiras | Ladino | 280 | 18 | 10 | 12 | 4 | Mão Leve; Finta. Passiva Oportunista (+5 PA, não +10). |
| Rato Guarda-Costas | Guerreiro | 500 | 15 | 5 | 35 | 2 | Golpe de Escudo. Passiva Proteger o Bando. |
| Cão Raivoso | Guerreiro | 400 | 28 | 5 | 15 | 3 | Mordida Profunda. Passiva Fúria. |
| Camundongo Doméstico | Ladino | 280 | 64 | 75 | 34 | 4 | Mão Leve; Comer Queijo (+5% Vida, +10 Ataque e Defesa permanentes). Passiva Traidor (vira Rato Capanga ao ser eliminado, mantendo buffs). |
| Gato Doméstico (Sphynx) | Ladino | 350 | 70 | 10 | 15 | 6 | Arranhão (80% Sangramento por 1 turno); Lamber Feridas. Passiva Trabalho nas Sombras (ataque extra e Sangramento após ataque de aliado Escondido). |
| Gato Doméstico (Persa) | Aventureiro | 550 | 90 | 10 | 15 | 4 | Ataque Sorrateiro (Escondido; próximo ataque 2x e Sangramento); Lamber Feridas. Passiva Oportunista (+1 PA ao causar dano de Sangramento a oponente). |
| Coelho Doméstico | Aventureiro | 250 | 10 | 25 | 10 | 4 | Chute Duplo; Girassol da Fúria. |
| Papagaio Falante | Bardo | 300 | 8 | 20 | 10 | 5 | Repetição; Grito Ensurdecedor. |
| Cão Marcado | Guerreiro | 500 | 28 | 5 | 15 | 3 | Mordida Profunda. Passiva Portador da Marca (+60 defesa, +20 ataque). |
| Coelho Marcado | Aventureiro | 350 | 10 | 25 | 20 | 4 | Chute Duplo (2x, diferente do Coelho Doméstico); Estocada Rápida. Passiva Portador da Marca (+30 defesa, +50 ataque). |
| Hazard (chefe) | Ladino | 800 | 35 | 20 | 40 | 4 | Kit diferente do Hazard jogável (P-27). |
| O Rei Rato (chefe) | Ladino | 800 | 40 | 10 | 30 | 3 | Mordida; Dormir. Mestre das ruas; Liderança Sombria; Morte do Submundo. |
| Crocodilo do Esgoto (chefe de área) | Guerreiro | 3000 | 70 | 5 | 90 | 2 | Mordida Poderosa; Investida Violenta (fica Atordoado); Golpe de Cauda. Passiva Pele Grossa (−20% dano físico). |
| A Serpente (chefe secreto) | Demônio | 800 | 20 | 50 | 50 | 4 | Mesmas três ativas e Enganadora. Vida e defesa diferentes da versão jogável. |

### Fazenda — capítulo 3

| Nome | Classe | Vida | Atq | Ima | Def | Vel | Notas de kit |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Galinha Frenética | Aventureira | 300 | 15 | 5 | 10 | 3 | Bicada. Passiva Cacarejo de Alerta. |
| Pato Bravo | Aventureiro | 280 | 18 | 8 | 12 | 3 | Bicada Rápida; Mergulho Evasivo. Passiva Ataque Surpresa. |
| Ovelha Teimosa | Guerreiro | 400 | 20 | 10 | 20 | 2 | Cabeçada. Passivas Barreira de Lã; Teimosia. |
| Porco Obeso | Guerreiro | 500 | 25 | 5 | 25 | 2 | Investida (1.5x no alvo e 0.5x em um segundo oponente aleatório); Esmagar. |
| Porco Primogênito (chefe de área) | Guerreiro | 1500 | 40 | 32 | 30 | 3 | Golpe com Forcado; Arremessar Palha; Dormir. Passiva Irmão Mais Velho: por irmão mais novo derrotado, +80 ATQ, +3 VEL e +20 DEF, além de imunidade a críticos. |
| Porco Segundo Filho (chefe de área) | Guerreiro | 700 | 50 | 32 | 30 | 3 | Golpe com Machado; Barricada (200 Vida, Ameaça); Dormir. Passiva Irmão do Meio: ao cair o Caçula, +80 ATQ e Ameaça; +1 VEL enquanto o Primogênito viver. |
| Porco Caçula (chefe de área) | Aventureiro | 500 | 40 | 70 | 50 | 6 | Golpe com Martelo; Arremessar Tijolo; Construção (+50 Defesa aos porcos). Passiva Irmão Caçula. |
| Cão de Guarda (Pastor) | Guerreiro | 450 | 22 | 10 | 30 | 3 | Latido Intimidador; Mordida de Defesa. Passiva Reação Protetora. |
| Cavalo de Tração | Guerreiro | 550 | 30 | 5 | 20 | 3 | Coice; Pisoteio. Passiva Resistência Rural. |
| Gato de Celeiro | Ladino | 350 | 28 | 10 | 25 | 5 | Arranhão Veloz; Aguardar na Palha. Passiva Predador de Roedores. |
| Rato de Celeiro | Ladino | 200 | 12 | 5 | 8 | 4 | Roer; Reprodução Acelerada (máximo 4). Passiva Infestação. |
| Gambá Nebuloso | Mago | 400 | 15 | 30 | 15 | 3 | Frasco de Solvente (teto de corrosão −30); Neblina Tóxica. |
| Coelho Instável | Mago | 300 | 10 | 25 | 10 | 4 | Catalisador Instável; Reação Explosiva. Passiva Estouro Acidental. |
| Devoto Cabra (Cordeiro) | Ladino | 450 | 12 | 20 | 45 | 3 | Sopro do Destino. Passiva Provação Menor. |
| Fanático da Colheita (Capataz) | Guerreiro | 500 | 30 | 10 | 45 | 2 | Golpe da Foice; Ceifar. Passivas Fanático; Provação Media. |
| Acólita do Leite | Bardo | 300 | 8 | 35 | 10 | 3 | Leite Sagrado; Bênção do Rebanho. Passiva Proteção do Profeta. |
| Touro Furioso | Guerreiro | 900 | 40 | 5 | 35 | 2 | Investida Violenta; Chifrada. Passiva Fúria Incontida. Chefe. |
| O Falso Profeta | Demônio | 1000 | 10 | 10 | 50 | 2 | Mesma ficha base da versão jogável. Chefe. |

## 10. Cerco

Cinco chefes. As ascensões acumulam (R-041). O jogador pode repetir uma dificuldade já alcançada. Visuais da ascensão 13 não entram como mecânica; ficam registrados como recompensa cosmética, fora do escopo de combate do laboratório.
O progresso é salvo no navegador: cada chefe começa com apenas a Ascensão 1 desbloqueada, e uma vitória libera a ascensão seguinte daquele chefe. O registro inclui a equipe vencedora. Personagens e equipamentos de recompensa ficam bloqueados até a vitória na ascensão correspondente; o progresso pode ser excluído pelo botão no canto inferior esquerdo do Cerco, após duas confirmações.

### O Castor Patriarca

| Ascensão | Efeito |
| --- | --- |
| 1 | Começa com quatro castores aleatórios |
| 2 | Vida do Patriarca +70% |
| 3 | Barricadas com 40 de defesa |
| 4 | Aliados do Patriarca com +70% de ataque. Recompensa: Elmo do Rei Castor |
| 5 | Quando um castor cai, o Patriarca ganha 6 PA |
| 6 | Ataque físico à barricada: 50% de sangramento no atacante por dois turnos |
| 7 | Barricadas com 80 de defesa |
| 8 | Velocidade do Patriarca +2 |
| 9 | Vida do Patriarca +70% e imune a atordoamento. Recompensa: Machado do Desmatador |
| 10 | Barricada destruída: +5 de ataque permanente, até +50 |
| 11 | +10 de ataque por castor em campo |
| 12 | Vida dos castores aliados +100% |
| 13 | Limiares em 75%, 50% e 25%: o dano que cruzaria o limiar para nele. Cada limiar dá 10 PA |

### A Besta

| Ascensão | Efeito |
| --- | --- |
| 1 | Dois Morcegos Vampiro a cada três rodadas, no máximo dois vivos |
| 2 | Garra da fera +50% de dano |
| 3 | Ronco reduz ataque em 30%. Besta e morcegos ganham +500 de vida |
| 4 | A Besta não pula mais um turno a cada dois. Recompensa: A Besta jogável |
| 5 | Até 4 morcegos |
| 6 | +2 Velocidade |
| 7 | Abocanhar passa a 4x |
| 8 | Imune a redução de status |
| 9 | Rugido Primordial aplica sangramento até o fim da batalha. A habilidade não está na ficha (P-14). Recompensa: Pele da Fera Imortal |
| 10 | Dano base +20 |
| 11 | Oswaldo entra na equipe da Besta |
| 12 | +1 PA sempre que um herói termina o turno abaixo de 50% de vida |
| 13 | Dano da Besta aplica sangramento “por um segundo” (P-14). Oswaldo não pode ser alvejado enquanto a Besta tiver mais de 75% de vida. Recompensa: visual Besta Corrompida pela Seita |

### O Rei Rato

| Ascensão | Efeito |
| --- | --- |
| 1 | Começa com 3 Ratos Guarda-Costas |
| 2 | +20 Defesa |
| 3 | Habilidades copiadas ignoram 20% da defesa |
| 4 | Pode invocar até 4 Ratos Esfomeados |
| 5 | Liderança Sombria passa a +4 Velocidade e +40% crítico |
| 6 | Bass entra na equipe do Rei Rato |
| 7 | Vida dos ratos invocados +50%. Recompensa: Capa do Submundo |
| 8 | +10 Ataque por rato aliado vivo |
| 9 | Imune a atordoamento |
| 10 | Ao morrer, revive com 75% da vida |
| 11 | +1 PA sempre que um aliado ataca |
| 12 | Dano +20% |
| 13 | Se não houver 4 ratos aliados, invoca 1 no início do turno dele. Recompensa: visual Regente da Sujeira Dourada |

A ficha base já revive uma vez com 50% e dois Guarda-Costas (Morte do Submundo). A ascensão 10 não diz se substitui essa revive ou se empilha com ela.

### A Serpente

| Ascensão | Efeito |
| --- | --- |
| 1 | Começa com um Crocodilo do Esgoto aliado, já Marcado pela Serpente |
| 2 | O Beijo de Judas recupera 20 PA em vez de 10 |
| 3 | Cada ataque do Crocodilo do Esgoto que acerta concede +3 PA à Serpente |
| 4 | A Vida da Serpente dobra. Recompensa: A Serpente jogável |
| 5 | +20 Imaginação base |
| 6 | Fruto da Tentação também reduz velocidade em 1; Marca tem 30% de chance de não sair ao receber cura |
| 7 | Até 4 marcas ao mesmo tempo. +10 Imaginação por alvo marcado |
| 8 | +1 Velocidade e imune a sangramento |
| 9 | Recupera 5% do dano causado como Vida; o Crocodilo do Esgoto causa +20% de dano. Recompensa: Olhos da Serpente |
| 10 | O Beijo de Judas “aumenta para 3,5x”, valor que a ficha base já tem (P-14) |
| 11 | Críticos da Serpente causam +30 de dano |
| 12 | Ataques contra ela têm 10% de errar. Quem errar é marcado |
| 13 | Todos começam marcados. Fruto da Tentação não dá mais status. Recompensa: visual Forma Anciã |

### O Falso Profeta

| Ascensão | Efeito |
| --- | --- |
| 1 | Começa com 2 acúmulos de Prova |
| 2 | Barreira do Destino passa a +40 de defesa |
| 3 | Sopro do Vazio reduz Precisão em 30% |
| 4 | Invoca uma Acólita do Leite e um Fanático da Colheita. Recompensa: O Falso Profeta jogável |
| 5 | Oração Sombria cura 2,5× a defesa |
| 6 | Vida +20% |
| 7 | Imune a redução de status |
| 8 | Derrota automática em 10 acúmulos, não 13 |
| 9 | Sopro do Vazio causa dano verdadeiro e ignora defesa. Recompensa: Manto do Arauto |
| 10 | +5 Defesa por acúmulo de Prova |
| 11 | Oração Sombria aplica escudo de 100 |
| 12 | Vida +20% de novo |
| 13 | +2 Prova quando um aliado cai, quando um oponente se cura, ou quando um oponente passa o turno. Recompensa: visual O Juízo Final |

## 11. Restrições de composição já escritas

- Quatro heróis, um deles uma variação de Pip (R-001). No laboratório, Pip ocupa o primeiro slot (R-L01).
- No máximo um Demônio (R-033).
- Arma e chapéu respeitam a restrição de classe do item (R-037).
- Tier 4 fora do PvP (R-038).
- Ação de Suporte de Dazy: ações de suporte concedem PA igual a 0,1× Imaginação (arredondado para baixo).
- A Besta jogável não recebe ordens do jogador (passiva O sono eterno).
- Duplicar o mesmo companheiro: não escrito (P-11).

## 12. O que o PDF não contém

- Grupos de encontro e quantidade inicial de consumíveis por batalha (P-22).
- Exploração, mapa, plataforma, movimento, física, combate em tempo real.
- Fórmula geral de múltiplos golpes (P-15).
- Atributo Esquiva como status de ficha (P-24).
- PvE cooperativo (P-19).
- PvP no mesmo teclado (P-29).
- Regra de desconexão (P-17).
- Veneno como efeito com números. A palavra só aparece como exemplo.
