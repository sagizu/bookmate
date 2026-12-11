import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { GoogleGenAI } from "@google/genai";
import { verifyFirebaseIdToken } from "@/lib/auth-server";
import { generateWithFallback } from "@/lib/gemini";
import { GET as isbnGet } from "@/app/api/books/isbn/route";
import { GET as metadataGet } from "@/app/api/books/metadata/route";
import { GET as seriesGet } from "@/app/api/books/series/route";
import { POST as recommendPost } from "@/app/api/recommend/route";

describe("verifyFirebaseIdToken (local jose JWT validation)", () => {
  it("rejects missing, malformed, and invalid Bearer headers without throwing", async () => {
    expect(await verifyFirebaseIdToken(null)).toBeNull();
    expect(await verifyFirebaseIdToken("")).toBeNull();
    expect(await verifyFirebaseIdToken("Basic abc")).toBeNull();
    expect(await verifyFirebaseIdToken("Bearer not-a-jwt")).toBeNull();
    expect(await verifyFirebaseIdToken("Bearer a.b.c")).toBeNull();
  });
});

describe("API Route Auth & Size Contracts", () => {
  it("returns 401 when Authorization header is missing on metadata, series, and recommend routes", async () => {
    const metaRes = await metadataGet(
      new NextRequest("http://localhost:3000/api/books/metadata?title=שלוש+קומות")
    );
    expect(metaRes.status).toBe(401);

    const seriesRes = await seriesGet(
      new NextRequest("http://localhost:3000/api/books/series?q=הארי+פוטר")
    );
    expect(seriesRes.status).toBe(401);

    const recRes = await recommendPost(
      new NextRequest("http://localhost:3000/api/recommend", {
        method: "POST",
        body: JSON.stringify({ moodLabel: "סוחף", moodPromptHint: "סוחף" }),
      })
    );
    expect(recRes.status).toBe(401);

    const isbnRes = await isbnGet(
      new NextRequest("http://localhost:3000/api/books/isbn?isbn=0036200060278")
    );
    expect(isbnRes.status).toBe(401);
  });
});

describe("generateWithFallback deadline & fallback behavior", () => {
  it("falls back to next model on 404/503/timeout and enforces totalBudgetMs", async () => {
    const fakeAi = {} as GoogleGenAI;
    const called: string[] = [];

    const { result, modelUsed } = await generateWithFallback(
      fakeAi,
      async (model) => {
        called.push(model);
        if (model === "m1") {
          throw new Error("404 NOT_FOUND");
        }
        if (model === "m2") {
          throw new Error("503 UNAVAILABLE");
        }
        return "ok-from-m3";
      },
      ["m1", "m2", "m3"],
      5000,
      10000
    );

    expect(result).toBe("ok-from-m3");
    expect(modelUsed).toBe("m3");
    expect(called).toEqual(["m1", "m2", "m3"]);
  });

  it("stops retrying when totalBudgetMs is exhausted", async () => {
    const fakeAi = {} as GoogleGenAI;
    const runner = vi.fn(
      () =>
        new Promise<string>((_, reject) => {
          setTimeout(() => reject(new Error("timeout")), 150);
        })
    );

    await expect(
      generateWithFallback(fakeAi, runner, ["m1", "m2", "m3"], 200, 120)
    ).rejects.toThrow(/timeout/i);
    // Should abort after m1 because remaining budget < 1000ms
    expect(runner).toHaveBeenCalledTimes(1);
  });
});
