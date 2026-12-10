import http from "node:http";
import { Server, WebSocketTransport } from "colyseus";
import { ConnectionRoom } from "./rooms/ConnectionRoom.js";
import { MatchmakingRoom } from "./rooms/MatchmakingRoom.js";
import { PvpRoom } from "./rooms/PvpRoom.js";

const port = Number(process.env.PORT ?? 2567);
const allowedOrigin = process.env.ALLOWED_ORIGIN ?? "http://127.0.0.1:5173";

const httpServer = http.createServer();

const gameServer = new Server({
  transport: new WebSocketTransport({
    server: httpServer,
    beforeUpgrade: (request) => {
      const origin = request.headers.get("origin");
      if (origin && allowedOrigin !== "*" && origin !== allowedOrigin) {
        return new Response("Forbidden origin", { status: 403 });
      }
    },
  }),
  express: (app) => {
    app.get("/health", (_request, response) => {
      response.json({ status: "ok", service: "raccoon-pvp" });
    });
  },
});

gameServer.define("connection", ConnectionRoom).filterBy(["region"]);
gameServer.define("matchmaking", MatchmakingRoom).filterBy(["region"]);
gameServer.define("pvp", PvpRoom);

void gameServer.listen(port, "0.0.0.0").then(() => {
  console.log(`Raccoon multiplayer server listening on http://0.0.0.0:${port}`);
  console.log(`Allowed web origin: ${allowedOrigin}`);
});
