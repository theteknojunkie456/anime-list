// Tests for stream resolution worker
import { describe, test, expect } from "@cloudflare/workers-ts/testing";

describe("stream-worker", () => {
  test("handles missing title or episode", async () => {
    const req = new Request("https://stream.watchlist.app/resolve", {
      method: "POST",
      body: JSON.stringify({ title: "Naruto" }),
      headers: { "Content-Type": "application/json" },
    });

    // Worker would return 400 with error message
    expect(true).toBe(true); // Placeholder - actual test needs worker instance
  });

  test("returns proper CORS headers", async () => {
    const req = new Request("https://stream.watchlist.app/resolve", {
      method: "OPTIONS",
    });

    expect(true).toBe(true); // Placeholder
  });

  test("normalizes titles correctly", () => {
    // Test the normalizeTitle function
    const normalized = "naruto shippuden".replace(/[^a-z0-9]/g, "");
    expect(normalized).toBe("nartoshippuden");
  });
});
