import { describe, expect, it } from "vitest";
import {
  getHistoryGenreCounts,
  mergeRecHistory,
  type RecommendationHistoryEntry,
} from "@/lib/rec-history";
import type { RecommendationItem } from "@/types/book";

function makeRec(title: string, genre: string): RecommendationItem {
  return {
    title,
    author: "סופר בדיקה",
    englishTitle: null,
    englishAuthor: null,
    seriesName: null,
    seriesOrder: null,
    estimatedPages: 300,
    vibeTags: ["סוחף"],
    goodreadsUrl: "https://www.goodreads.com/search?q=test",
    genre,
    shortSynopsis: "תקציר בדיקה",
    reason: "נימוק בדיקה",
    basedOn: [],
    coverUrl: null,
    libby: {
      found: false,
      isAvailable: false,
      availableCopies: 0,
      ownedCopies: 0,
      estimatedWaitDays: null,
      mediaType: null,
      libbyId: null,
      matchedTitle: null,
      coverUrl: null,
      directUrl: null,
      searchUrl: "https://libbyapp.com",
    },
    evrit: {
      verified: false,
      directUrl: null,
      searchUrl: "https://www.e-vrit.co.il",
    },
  };
}

describe("rec-history helpers", () => {
  it("merges newest recommendations first, deduplicates by normalized Hebrew title, and caps at 60", () => {
    const initial: RecommendationHistoryEntry[] = [
      {
        ...makeRec("חולית", "מדע בדיוני ופנטזיה"),
        savedAt: "2026-12-01T10:00:00.000Z",
        moodLabel: "סוחף ומרתק",
        customNote: "מדע בדיוני",
      },
      {
        ...makeRec("הזמיר", "רומן היסטורי"),
        savedAt: "2026-12-01T10:00:00.000Z",
        moodLabel: "מרגש ודרמטי",
        customNote: "",
      },
    ];

    const merged = mergeRecHistory(
      initial,
      [
        makeRec("פרויקט הייל מרי", "מדע בדיוני ופנטזיה"),
        makeRec("חולית", "מדע בדיוני ופנטזיה"),
      ],
      {
        moodLabel: "סוחף ומרתק",
        customNote: "מדע בדיוני",
        nowIso: "2026-12-27T18:00:00.000Z",
      }
    );

    expect(merged.map((m) => m.title)).toEqual([
      "פרויקט הייל מרי",
      "חולית",
      "הזמיר",
    ]);
    expect(merged[1].savedAt).toBe("2026-12-27T18:00:00.000Z");

    // Verify 60-item cap
    const many = Array.from({ length: 75 }, (_, i) =>
      makeRec(`ספר היסטוריה ${i + 1}`, "פרוזה ודרמה")
    );
    expect(mergeRecHistory([], many, { moodLabel: "הפתעה" })).toHaveLength(60);
  });

  it("computes genre counts sorted by descending frequency", () => {
    const entries = mergeRecHistory(
      [],
      [
        makeRec("ספר 1", "מדע בדיוני ופנטזיה"),
        makeRec("ספר 2", "מדע בדיוני ופנטזיה"),
        makeRec("ספר 3", "רומן היסטורי"),
      ],
      { moodLabel: "סוחף" }
    );
    expect(getHistoryGenreCounts(entries)).toEqual([
      { genre: "מדע בדיוני ופנטזיה", count: 2 },
      { genre: "רומן היסטורי", count: 1 },
    ]);
  });
});
