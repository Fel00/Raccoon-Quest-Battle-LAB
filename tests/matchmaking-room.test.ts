import { describe, expect, it } from "vitest";
import { chooseMatchmakingHost } from "../apps/server/src/rooms/MatchmakingRoom.js";

describe("PvP matchmaking", () => {
  it("chooses either player as host based on the random draw", () => {
    expect(chooseMatchmakingHost(() => 0)).toBe("host");
    expect(chooseMatchmakingHost(() => 0.99)).toBe("guest");
  });
});
