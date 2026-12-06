import { describe, expect, it } from "vitest";
import {
  normalizeBookPayload,
  sanitizeHttpUrl,
} from "@/lib/firestore-client";

describe("sanitizeHttpUrl", () => {
  it("upgrades http to https, allows valid https URLs, and rejects unsafe or hostless URLs", () => {
    expect(sanitizeHttpUrl("https://example.com/cover.jpg")).toBe(
      "https://example.com/cover.jpg"
    );
    expect(sanitizeHttpUrl("http://example.com/cover.jpg")).toBe(
      "https://example.com/cover.jpg"
    );
    expect(sanitizeHttpUrl("HTTPS://example.com/cover.jpg")).toBe(
      "https://example.com/cover.jpg"
    );
    expect(sanitizeHttpUrl("https:///missing-host.jpg")).toBeNull();
    expect(sanitizeHttpUrl("https://example.com/bad\nurl")).toBeNull();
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
      seriesName: " עוזרת הבית ",
      seriesOrder: 1,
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
      seriesName: "עוזרת הבית",
      seriesOrder: 1,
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
    expect(result.seriesName).toBeNull();
    expect(result.seriesOrder).toBeNull();
  });

  it("clears orphan or out-of-range seriesOrder to match firestore.rules", () => {
    const orphan = normalizeBookPayload({
      title: "ספר בודד",
      author: "",
      seriesName: "   ",
      seriesOrder: 2,
      coverUrl: null,
      rating: null,
      status: "read",
      notes: "",
      source: null,
      libbyId: null,
      finishedAt: null,
    });
    expect(orphan.seriesName).toBeNull();
    expect(orphan.seriesOrder).toBeNull();

    const invalidNum = normalizeBookPayload({
      title: "ספר בסדרה",
      author: "",
      seriesName: "החוק הראשון",
      seriesOrder: 1.5,
      coverUrl: null,
      rating: null,
      status: "read",
      notes: "",
      source: null,
      libbyId: null,
      finishedAt: null,
    });
    expect(invalidNum.seriesName).toBe("החוק הראשון");
    expect(invalidNum.seriesOrder).toBeNull();
  });

  it("supports the DNF ('dnf') book status cleanly", () => {
    const dnf = normalizeBookPayload({
      title: "ספר שנטשתי",
      author: "סופר",
      coverUrl: null,
      rating: null,
      status: "dnf",
      notes: "לא התחברתי לקצב",
      source: "evrit",
      libbyId: null,
      finishedAt: null,
    });
    expect(dnf.status).toBe("dnf");
    expect(dnf.rating).toBeNull();
  });
});
