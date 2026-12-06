import { describe, expect, it } from "vitest";
import { computeReadingStats } from "@/lib/stats";
import type { Book } from "@/types/book";

function makeBook(overrides: Partial<Book>): Book {
  return {
    id: overrides.id || "b1",
    title: overrides.title || "ספר דוגמה",
    author: overrides.author || "סופר דוגמה",
    genre: overrides.genre ?? "פרוזה ודרמה",
    pages: overrides.pages ?? 300,
    englishTitle: overrides.englishTitle ?? null,
    englishAuthor: overrides.englishAuthor ?? null,
    seriesName: overrides.seriesName ?? null,
    seriesOrder: overrides.seriesOrder ?? null,
    coverUrl: null,
    rating: overrides.rating ?? 8,
    status: overrides.status || "read",
    notes: "",
    source: overrides.source ?? "evrit",
    libbyId: null,
    finishedAt: overrides.finishedAt ?? "2026-03-15",
    createdAt: new Date("2026-03-15T10:00:00Z"),
    updatedAt: new Date("2026-03-15T10:00:00Z"),
  };
}

describe("computeReadingStats", () => {
  const sampleBooks: Book[] = [
    makeBook({
      id: "1",
      title: "סיפור מצחיק",
      author: "אמילי הנרי",
      genre: "רומן רומנטי",
      pages: 380,
      rating: 9,
      source: "evrit",
      finishedAt: "2026-02-10",
    }),
    makeBook({
      id: "2",
      title: "שלוש קומות",
      author: "אשכול נבו",
      genre: "פרוזה ודרמה",
      pages: 312,
      rating: 10,
      source: "libby",
      finishedAt: "2026-02-25",
    }),
    makeBook({
      id: "3",
      title: "מקום נעים",
      author: "אמילי הנרי",
      genre: "רומן רומנטי",
      pages: 420,
      rating: 8,
      source: "libby",
      finishedAt: "2025-11-05",
    }),
    makeBook({
      id: "4",
      title: "ספר בתכנון",
      status: "want_to_read",
      rating: null,
      pages: null,
    }),
  ];

  it("computes annual stats for 2026 correctly", () => {
    const stats = computeReadingStats(sampleBooks, 2026, 2026);
    expect(stats.availableYears).toEqual([2026, 2025]);
    expect(stats.booksReadCount).toBe(2);
    expect(stats.wantToReadCount).toBe(1);
    expect(stats.totalPages).toBe(692);
    expect(stats.avgPages).toBe(346);
    expect(stats.avgRating).toBe(9.5);
    expect(stats.masterpiecesCount).toBe(2);
    expect(stats.monthlyCounts[1]).toBe(2); // Feb = index 1
    expect(stats.bestMonthIndex).toBe(1);
    expect(stats.libbyCount).toBe(1);
    expect(stats.longestBook?.title).toBe("סיפור מצחיק");
  });

  it("computes all-time stats across multiple years", () => {
    const stats = computeReadingStats(sampleBooks, "all", 2026);
    expect(stats.booksReadCount).toBe(3);
    expect(stats.totalPages).toBe(1112);
    expect(stats.libbyCount).toBe(2);
    expect(stats.topAuthors[0]).toMatchObject({
      author: "אמילי הנרי",
      count: 2,
      avgRating: 8.5,
    });
    expect(stats.genreBreakdown[0]).toMatchObject({
      genre: "רומן רומנטי",
      count: 2,
      percentage: 67,
    });
    expect(stats.longestBook?.title).toBe("מקום נעים");
  });

  it("excludes DNF books from read counts/pages/avg and tracks completed vs active series", () => {
    const withDnfAndSeries: Book[] = [
      makeBook({
        id: "s1",
        title: "הלהב עצמו",
        seriesName: "טרילוגיית החוק הראשון",
        seriesOrder: 1,
        pages: 500,
        rating: 9,
        status: "read",
      }),
      makeBook({
        id: "s2",
        title: "לפני שיתלו אותם",
        seriesName: "החוק הראשון",
        seriesOrder: 2,
        pages: 520,
        rating: 9,
        status: "read",
      }),
      makeBook({
        id: "s3",
        title: "הארי פוטר 1",
        seriesName: "הארי פוטר",
        seriesOrder: 1,
        pages: 320,
        rating: 10,
        status: "read",
      }),
      makeBook({
        id: "s4",
        title: "הארי פוטר 2",
        seriesName: "הארי פוטר",
        seriesOrder: 2,
        pages: 340,
        rating: null,
        status: "want_to_read",
      }),
      makeBook({
        id: "d1",
        title: "ספר שנטשתי",
        pages: 900,
        rating: 2,
        status: "dnf",
      }),
    ];

    const stats = computeReadingStats(withDnfAndSeries, "all", 2026);
    expect(stats.booksReadCount).toBe(3);
    expect(stats.totalPages).toBe(1340); // excludes DNF 900 & want_to_read 340
    expect(stats.seriesCompletedCount).toBe(1); // החוק הראשון (2/2 read)
    expect(stats.seriesActiveCount).toBe(1); // הארי פוטר (1/2 read)
  });
});
