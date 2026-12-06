import { describe, expect, it } from "vitest";
import {
  isBookAlreadyInLibrary,
  normalizeSeriesName,
  parseNumberedHebrewTitle,
} from "@/lib/book-urls";
import {
  buildSeriesContext,
  computeAvoidedAuthors,
  getModelCandidates,
  type LibraryBookInput,
} from "@/lib/gemini";
import type { Book } from "@/types/book";

function makeBook(overrides: Partial<Book>): Book {
  return {
    id: overrides.id || "b1",
    title: overrides.title || "ספר דוגמה",
    author: overrides.author || "סופר",
    genre: overrides.genre ?? null,
    pages: overrides.pages ?? null,
    englishTitle: overrides.englishTitle ?? null,
    englishAuthor: overrides.englishAuthor ?? null,
    seriesName: overrides.seriesName ?? null,
    seriesOrder: overrides.seriesOrder ?? null,
    coverUrl: null,
    rating: overrides.rating ?? 9,
    status: overrides.status || "read",
    notes: "",
    source: "evrit",
    libbyId: null,
    finishedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

describe("parseNumberedHebrewTitle", () => {
  it("extracts trailing and parenthesized volume numbers without breaking standalone numeric titles", () => {
    expect(parseNumberedHebrewTitle("עוזרת הבית 1")).toEqual({
      baseTitle: "עוזרת הבית",
      orderHint: 1,
    });
    expect(parseNumberedHebrewTitle("עוזרת הבית (2)")).toEqual({
      baseTitle: "עוזרת הבית",
      orderHint: 2,
    });
    expect(parseNumberedHebrewTitle("הארי פוטר - ספר 3")).toEqual({
      baseTitle: "הארי פוטר",
      orderHint: 3,
    });
    expect(parseNumberedHebrewTitle("1984")).toEqual({
      baseTitle: "1984",
      orderHint: null,
    });
    expect(parseNumberedHebrewTitle("מלכוד 22")).toEqual({
      baseTitle: "מלכוד 22",
      orderHint: null,
    });
    expect(parseNumberedHebrewTitle("תחנה 11")).toEqual({
      baseTitle: "תחנה 11",
      orderHint: null,
    });
  });
});

describe("isBookAlreadyInLibrary (series deduplication)", () => {
  const lib: Book[] = [
    makeBook({
      id: "1",
      title: "עוזרת הבית 1",
      englishTitle: "The Housemaid",
      seriesName: "עוזרת הבית",
      seriesOrder: 1,
    }),
    makeBook({
      id: "2",
      title: "שלוש קומות",
      englishTitle: "Three Floors Up",
    }),
  ];

  it("matches numbered variant against unnumbered book 1 and English title", () => {
    expect(
      isBookAlreadyInLibrary(
        {
          title: "עוזרת הבית",
          englishTitle: "The Housemaid",
          seriesName: "עוזרת הבית",
          seriesOrder: 1,
        },
        lib
      )
    ).toBe(true);

    // Asymmetric check: candidate "שלוש קומות 1" with seriesOrder: null matches existing "שלוש קומות"
    expect(
      isBookAlreadyInLibrary(
        {
          title: "שלוש קומות 1",
          seriesOrder: null,
        },
        lib
      )
    ).toBe(true);

    // Book 2 in the same series must NOT be flagged as duplicate
    expect(
      isBookAlreadyInLibrary(
        {
          title: "הסוד של עוזרת הבית",
          englishTitle: "The Housemaid's Secret",
          seriesName: "עוזרת הבית",
          seriesOrder: 2,
        },
        lib
      )
    ).toBe(false);
  });
});

describe("buildSeriesContext (series-aware AI recommendations)", () => {
  it("identifies open loved series for next-volume recommendation and blocks disliked series", () => {
    const books: LibraryBookInput[] = [
      {
        title: "עוזרת הבית",
        author: "פרידה מקפדן",
        seriesName: "עוזרת הבית",
        seriesOrder: 1,
        rating: 9,
        status: "read",
      },
      {
        title: "ספר לא אהוב 1",
        author: "סופר ב",
        seriesName: "סדרה לא אהובה",
        seriesOrder: 1,
        rating: 3,
        status: "read",
      },
      {
        title: "ספר שנטשתי 1",
        author: "סופר ג",
        seriesName: "סדרה שננטשה",
        seriesOrder: 1,
        rating: null,
        status: "dnf",
      },
    ];

    const ctx = buildSeriesContext(books);
    expect(ctx.openLovedSeriesLines).toHaveLength(1);
    expect(ctx.openLovedSeriesLines[0]).toContain("#2");
    expect(ctx.blockedSeriesNames.has("סדרה לא אהובה")).toBe(true);
    expect(ctx.blockedSeriesNames.has("סדרה שננטשה")).toBe(true);
    expect(ctx.readSeriesOrders.has("סדרה שננטשה")).toBe(false);
    expect(ctx.readSeriesOrders.get("עוזרת הבית")?.has(1)).toBe(true);
  });

  it("normalizes Hebrew series prefixes and stops recommending next volume when latest read drops to <=6", () => {
    expect(normalizeSeriesName("סדרת עוזרת הבית")).toBe("עוזרת הבית");
    expect(normalizeSeriesName("טרילוגיית החוק הראשון")).toBe("החוק הראשון");

    const books: LibraryBookInput[] = [
      {
        title: "ספר 1",
        author: "סופר א",
        seriesName: "טרילוגיית החוק הראשון",
        seriesOrder: 1,
        rating: 10,
        status: "read",
      },
      {
        title: "ספר 2",
        author: "סופר א",
        seriesName: "החוק הראשון",
        seriesOrder: 2,
        rating: 6, // Dropped to 6 -> should NOT push #3 automatically
        status: "read",
      },
    ];
    const ctx = buildSeriesContext(books);
    expect(ctx.openLovedSeriesLines).toHaveLength(0);
    expect(ctx.readSeriesOrders.get("החוק הראשון")?.has(1)).toBe(true);
    expect(ctx.readSeriesOrders.get("החוק הראשון")?.has(2)).toBe(true);
  });
});

describe("computeAvoidedAuthors & getModelCandidates", () => {
  it("blocks <=5 and DNF authors while preserving mixed-rating favorite authors", () => {
    const books: LibraryBookInput[] = [
      { title: "ספר א", author: "סופר אהוב", rating: 10, status: "read" },
      { title: "ספר ב", author: "סופר אהוב", rating: 4, status: "read" },
      { title: "ספר ג", author: "סופר שלא התחברתי", rating: 3, status: "read" },
      { title: "ספר ד", author: "סופר שננטש", rating: null, status: "dnf" },
    ];
    const avoided = computeAvoidedAuthors(books);
    expect(avoided).toContain("סופר שלא התחברתי");
    expect(avoided).toContain("סופר שננטש");
    expect(avoided).not.toContain("סופר אהוב");
  });

  it("prepends process.env.GEMINI_MODEL even when customOrder is supplied", () => {
    const prev = process.env.GEMINI_MODEL;
    process.env.GEMINI_MODEL = "gemini-custom-test";
    try {
      const candidates = getModelCandidates([
        "gemini-3.5-flash",
        "gemini-3.5-flash-lite",
      ]);
      expect(candidates[0]).toBe("gemini-custom-test");
      expect(candidates).toContain("gemini-3.5-flash");
    } finally {
      if (prev === undefined) delete process.env.GEMINI_MODEL;
      else process.env.GEMINI_MODEL = prev;
    }
  });
});
