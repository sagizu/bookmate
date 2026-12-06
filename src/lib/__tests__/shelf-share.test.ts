import { describe, expect, it } from "vitest";
import {
  buildAddBookDeepLink,
  buildSharedShelfUrl,
  decodeSharedShelf,
  encodeSharedShelf,
} from "@/lib/shelf-share";
import type { Book } from "@/types/book";

function makeBook(overrides: Partial<Book>): Book {
  return {
    id: overrides.id || "b1",
    title: overrides.title || "ספר דוגמה",
    author: overrides.author || "סופר",
    genre: overrides.genre ?? "פרוזה ודרמה",
    pages: overrides.pages ?? 300,
    englishTitle: null,
    englishAuthor: null,
    seriesName: null,
    seriesOrder: null,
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

describe("shelf-share (read-only recommended shelf & deep links)", () => {
  it("encodes and decodes Hebrew top-rated books cleanly (excluding low-rated & unread)", () => {
    const books: Book[] = [
      makeBook({ id: "1", title: "פרויקט הייל מרי", author: "אנדי ויר", rating: 10 }),
      makeBook({ id: "2", title: "שלוש קומות", author: "אשכול נבו", rating: 9 }),
      makeBook({ id: "3", title: "ספר חלש", author: "פלוני", rating: 4 }),
      makeBook({ id: "4", title: "רוצה לקרוא", status: "want_to_read", rating: null }),
    ];

    const token = encodeSharedShelf("שגיא", books);
    expect(token).toBeTruthy();

    const decoded = decodeSharedShelf(token);
    expect(decoded).toEqual({
      n: "שגיא",
      b: [
        { t: "פרויקט הייל מרי", a: "אנדי ויר", r: 10, g: "פרוזה ודרמה" },
        { t: "שלוש קומות", a: "אשכול נבו", r: 9, g: "פרוזה ודרמה" },
      ],
    });
  });

  it("rejects malformed, oversized, or empty tokens safely", () => {
    expect(decodeSharedShelf(null)).toBeNull();
    expect(decodeSharedShelf("not-valid-base64!!!")).toBeNull();
    expect(decodeSharedShelf("a".repeat(5000))).toBeNull();
    expect(encodeSharedShelf("שגיא", [])).toBeNull();
  });

  it("builds clean URL-encoded deep links and shelf URLs", () => {
    const link = buildAddBookDeepLink(
      "https://bookmate-il.vercel.app",
      "שלוש קומות",
      "אשכול נבו"
    );
    expect(link).toContain("https://bookmate-il.vercel.app/?addTitle=");
    expect(link).toContain("addAuthor=");

    const shelfUrl = buildSharedShelfUrl("https://bookmate-il.vercel.app", "שגיא", [
      makeBook({ title: "חולית", author: "פרנק הרברט", rating: 10 }),
    ]);
    expect(shelfUrl).toMatch(/^https:\/\/bookmate-il\.vercel\.app\/shelf\?d=/);
  });
});
