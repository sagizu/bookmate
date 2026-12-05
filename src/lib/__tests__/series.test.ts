import { describe, expect, it } from "vitest";
import {
  isBookAlreadyInLibrary,
  parseNumberedHebrewTitle,
} from "@/lib/book-urls";
import { buildSeriesContext, type LibraryBookInput } from "@/lib/gemini";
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
  it("extracts trailing volume numbers cleanly without breaking 1984", () => {
    expect(parseNumberedHebrewTitle("עוזרת הבית 1")).toEqual({
      baseTitle: "עוזרת הבית",
      orderHint: 1,
    });
    expect(parseNumberedHebrewTitle("הארי פוטר - ספר 3")).toEqual({
      baseTitle: "הארי פוטר",
      orderHint: 3,
    });
    expect(parseNumberedHebrewTitle("1984")).toEqual({
      baseTitle: "1984",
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
    ];

    const ctx = buildSeriesContext(books);
    expect(ctx.openLovedSeriesLines).toHaveLength(1);
    expect(ctx.openLovedSeriesLines[0]).toContain("#2");
    expect(ctx.blockedSeriesNames.has("סדרה לא אהובה")).toBe(true);
    expect(ctx.readSeriesOrders.get("עוזרת הבית")?.has(1)).toBe(true);
  });
});
