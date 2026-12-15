import { describe, expect, it } from "vite-plus/test";

import { hashRoutingId } from "./routingId.ts";

describe("hashRoutingId", () => {
  it("returns a stable lowercase sha256 hex digest, never the raw id", () => {
    const hashed = hashRoutingId("user_connect");
    expect(hashed).toMatch(/^[0-9a-f]{64}$/u);
    expect(hashed).toBe(hashRoutingId("user_connect"));
    expect(hashed).not.toContain("user_connect");
  });
});
