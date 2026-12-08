import { Room } from "colyseus";
import { Schema, type } from "@colyseus/schema";

export class ConnectionState extends Schema {
  @type("number")
  connectedPlayers = 0;
}

export class ConnectionRoom extends Room {
  maxClients = 20;

  onCreate() {
    this.setState(new ConnectionState());

    this.onMessage("ping", (client) => {
      client.send("pong", { roomId: this.roomId, sessionId: client.sessionId });
    });
  }

  onJoin() {
    const state = this.state as unknown as ConnectionState;
    state.connectedPlayers = this.clients.length;
  }

  onLeave() {
    const state = this.state as unknown as ConnectionState;
    state.connectedPlayers = this.clients.length;
  }
}
