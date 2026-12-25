import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/brief/chat/route";
import { runBriefChatTurn } from "@/lib/brief-agent";
import { consumeRateLimit, resetRateLimits } from "@/lib/rate-limit";

vi.mock("@/lib/brief-agent", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/brief-agent")>()),
  runBriefChatTurn: vi.fn(async () => ({ fallback: false, reply: "ok", answers: {}, clarifyField: null, report: null })),
}));

const turn = { locale: "es", market: "europe", answers: {}, messages: [{ role: "user", text: "Hola" }] };

function send(ip: string, body: unknown = turn) {
  return POST(new Request("http://localhost/api/brief/chat", {
    method: "POST",
    headers: { "x-forwarded-for": ip },
    body: JSON.stringify(body),
  }));
}

beforeEach(() => {
  resetRateLimits();
  vi.mocked(runBriefChatTurn).mockClear();
});

describe("brief chat limits", () => {
  it("stops calling the model after 30 requests and falls back to the guided questions", async () => {
    for (let i = 0; i < 30; i += 1) {
      expect((await send("203.0.113.1")).status).toBe(200);
    }
    const blocked = await send("203.0.113.1");
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(await blocked.json()).toMatchObject({ fallback: true });
    expect(runBriefChatTurn).toHaveBeenCalledTimes(30);
  });

  it("counts each visitor separately", async () => {
    for (let i = 0; i < 31; i += 1) await send("203.0.113.1");
    expect((await send("203.0.113.2")).status).toBe(200);
  });

  it("rejects a conversation too large to send to the model", async () => {
    const messages = Array.from({ length: 40 }, () => ({ role: "agent", text: "x".repeat(1500) }));
    const response = await send("203.0.113.3", { ...turn, messages });
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ fallback: true });
    expect(runBriefChatTurn).not.toHaveBeenCalled();
  });

  it("still answers malformed JSON with 400", async () => {
    const response = await POST(new Request("http://localhost/api/brief/chat", { method: "POST", body: "{" }));
    expect(response.status).toBe(400);
  });
});

describe("consumeRateLimit", () => {
  it("frees the oldest slot once the window passes", () => {
    const rule = { limit: 2, windowMs: 1000 };
    expect(consumeRateLimit("k", rule, 0).ok).toBe(true);
    expect(consumeRateLimit("k", rule, 500).ok).toBe(true);
    expect(consumeRateLimit("k", rule, 900)).toEqual({ ok: false, retryAfterSeconds: 1 });
    expect(consumeRateLimit("k", rule, 1001).ok).toBe(true);
  });
});
