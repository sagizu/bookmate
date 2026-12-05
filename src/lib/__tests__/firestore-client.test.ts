import { describe, expect, it } from "vitest";
import {
  normalizeBookPayload,
  sanitizeHttpUrl,
} from "@/lib/firestore-client";

describe("sanitizeHttpUrl", () => {
  it("allows http and https URLs and rejects unsafe schemes", () => {
    expect(sanitizeHttpUrl("https://example.com/cover.jpg")).toBe(
      "https://example.com/cover.jpg"
    );
    expect(sanitizeHttpUrl("http://example.com/cover.jpg")).toBe(
      "http://example.com/cover.jpg"
    );
    expect(sanitizeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeHttpUrl("data:image/png;base64,abc")).toBeNull();
    expect(sanitizeHttpUrl("")).toBeNull();
    expect(sanitizeHttpUrl(null)).toBeNull();
  });
});

describe("normalizeBookPayload (matches firestore.rules constraints)", () => {
  it("normalizes a manual Hebrew book entry with minimal fields", () => {
    const result = normalizeBookPayload({
      title: "  סיפור מצחיק  ",
      author: "",
      genre: "  רומן רומנטי ",
      pages: 380,
      englishTitle: " Funny Story ",
      englishAuthor: " Emily Henry ",
      coverUrl: null,
      rating: 9,
      status: "read",
      notes: "ספר מקסים וקליל",
      source: "evrit",
      libbyId: null,
      finishedAt: "2026-12-05",
    });

    expect(result).toEqual({
      title: "סיפור מצחיק",
      author: "",
      genre: "רומן רומנטי",
      pages: 380,
      englishTitle: "Funny Story",
      englishAuthor: "Emily Henry",
      coverUrl: null,
      rating: 9,
      status: "read",
      notes: "ספר מקסים וקליל",
      source: "evrit",
      libbyId: null,
      finishedAt: "2026-12-05",
    });
  });

  it("rejects empty title", () => {
    expect(() =>
      normalizeBookPayload({
        title: "   ",
        author: "אמילי הנרי",
        coverUrl: null,
        rating: 8,
        status: "read",
        notes: "",
        source: null,
        libbyId: null,
        finishedAt: null,
      })
    ).toThrow();
  });

  it("nullifies out-of-range ratings and unsafe cover URLs", () => {
    const result = normalizeBookPayload({
      title: "ספר בדיקה",
      author: "מחבר",
      coverUrl: "javascript:evil()",
      rating: 15,
      status: "read",
      notes: "",
      source: "libby",
      libbyId: "  ",
      finishedAt: "",
    });

    expect(result.rating).toBeNull();
    expect(result.coverUrl).toBeNull();
    expect(result.libbyId).toBeNull();
    expect(result.finishedAt).toBeNull();
  });
});
