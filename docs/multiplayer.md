# Multiplayer

## Desenvolvimento local

1. Instale as dependências: `npm install`.
2. Inicie o servidor: `npm run dev:server`.
3. Inicie o web: `npm run dev`.
4. Abra `http://127.0.0.1:5173/Raccoon-Quest-Battle-LAB/`.
5. Entre em **PvP Online** e confirme o estado **Conectado**.

O servidor usa a porta `2567` por padrão. A saúde da aplicação pode ser verificada em `http://127.0.0.1:2567/health`.

## Variáveis de ambiente

Arquivo de referência: `.env.example`.

- `VITE_MULTIPLAYER_SERVER_URL`: URL WebSocket usada pelo navegador. Exemplo local: `ws://127.0.0.1:2567`.
- `PORT`: porta HTTP/WebSocket do servidor.
- `ALLOWED_ORIGIN`: origem HTTP autorizada pelo servidor.
- `MAX_SPECTATORS`: quantidade máxima de espectadores por sala privada.

Não publique credenciais ou URLs privadas no repositório. Configure a URL do servidor no ambiente de build do GitHub Pages ou em um arquivo `.env.local` não versionado.

## Fases do multiplayer implementadas

- **Fase 2:** conexão WebSocket com a sala técnica de conexão.
- **Fase 3:** sala privada com código de convite e limite configurável de espectadores.
- **Fase 4:** identidade anônima com nome e avatar do catálogo, papéis atribuídos pelo servidor e lista de participantes no lobby. O criador é o HOST; o primeiro usuário que entra ocupa a segunda vaga de jogador, e as entradas seguintes viram espectadores automaticamente.
- **Fase 5:** menu PvP para criar ou entrar em uma sala privada; lobby responsivo com jogadores, espectadores, prontidão e contagem regressiva. O HOST pode promover espectadores para uma vaga livre, tornar qualquer jogador espectador e expulsar usuários em qualquer fase. O HOST pode deixar a vaga de jogador e continuar moderando enquanto outros dois usuários jogam. Promoções e rebaixamentos só ocorrem durante a preparação. Se o HOST sair, o jogador 2 assume; se o jogador 2 sair, o espectador mais antigo assume sua vaga.
- **Fase 6:** montagem PvP com o catálogo compartilhado, quatro espaços, Pip obrigatório e equipamentos compatíveis. O servidor valida todas as seleções e regras de PvP antes de compartilhar a equipe no lobby. É necessário enviar uma equipe válida antes de marcar prontidão, e alterar a equipe remove a prontidão.
- **Fase 9 — início da partida:** ao fim da contagem regressiva, o servidor revalida conexão, prontidão e as duas equipes, cria o estado inicial e inicia o motor de combate. Espectadores permanecem na sala e recebem as mesmas atualizações de combate; novos espectadores também podem entrar durante a batalha e recebem o estado atual.
- **Fase 10 — motor de combate autoritativo:** o servidor usa `@raccoon/combat-engine` para atributos, PA, fila, habilidades, efeitos, dano, cura, turnos e vitória. Os jogadores enviam intenções (`ability`, `item` ou `pass`), sem escolher o personagem que age; o servidor confere o turno e o lado, executa o motor e envia snapshots aos jogadores e espectadores. Espectadores veem a partida sem controles de ação. Cada batalha usa uma música de combate e um cenário escolhidos aleatoriamente uma única vez pelo servidor e compartilhados com todos os participantes. A montagem compartilhada e o adaptador do catálogo também são usados pelo PvE. A saída de um jogador durante a partida encerra o combate por desistência.

O nome tem limite de 20 caracteres e o servidor rejeita caracteres de controle. O avatar deve corresponder a um personagem do catálogo; nomes e caminhos de imagem enviados pelo cliente não são tratados como confiáveis. O token aleatório da sessão fica no armazenamento local do navegador e não é transmitido aos outros participantes.

Reconexão e retomada de uma batalha após perder a conexão ainda não estão implementadas.
