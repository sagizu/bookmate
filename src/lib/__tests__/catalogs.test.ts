import { describe, expect, it } from "vitest";
import {
  buildEvritSearchUrl,
  buildGoodreadsUrl,
  buildLibbyDirectUrl,
  buildLibbySearchUrl,
  cleanHebrewTitle,
  decodeHtmlEntities,
  mapGenreTextToCanonical,
  mapOverdriveSubjectsToGenre,
  mergeAndRankSearchResults,
  normalizeHebrew,
  parseSimaniaMetaDescription,
  parseSteimatzkyHtml,
  scoreSearchRelevance,
} from "@/lib/catalogs";
import type { SearchBookResult } from "@/types/book";

describe("catalogs Hebrew helpers", () => {
  it("cleans OverDrive Hebrew titles while preserving numeric volume numbers", () => {
    expect(cleanHebrewTitle("שלוש קומות\u200F (The Reasonable Person)")).toBe(
      "שלוש קומות"
    );
    expect(cleanHebrewTitle("להעיר אריות (Waking up Lions)")).toBe(
      "להעיר אריות"
    );
    expect(cleanHebrewTitle("עוזרת הבית (1)")).toBe("עוזרת הבית (1)");
    expect(cleanHebrewTitle("ספר (חלק א)")).toBe("ספר (חלק א)");
  });

  it("normalizes Hebrew niqqud, punctuation, and extra whitespace", () => {
    expect(normalizeHebrew("עיין ערך: 'אהבה'")).toBe("עיין ערך אהבה");
    expect(normalizeHebrew("  שָׁלוֹם,  עוֹלָם! ")).toBe("שלום עולם");
  });

  it("decodes HTML entities including hex apostrophes", () => {
    expect(decodeHtmlEntities("ג&#x27;יי. קיי. רולינג &amp; עוד")).toBe(
      "ג'יי. קיי. רולינג & עוד"
    );
  });

  it("builds valid e-vrit and Libby URLs", () => {
    expect(buildEvritSearchUrl("סיפור מצחיק", "אמילי הנרי")).toContain(
      "https://www.e-vrit.co.il/?search="
    );
    expect(buildLibbySearchUrl("שלוש קומות")).toContain(
      "https://telaviv.overdrive.com/search?query="
    );
    expect(buildLibbyDirectUrl("3044239")).toBe(
      "https://telaviv.overdrive.com/media/3044239"
    );
    expect(
      buildGoodreadsUrl("סיפור מצחיק", "אמילי הנרי", "Funny Story", "Emily Henry")
    ).toBe(
      "https://www.goodreads.com/search?q=Funny%20Story%20Emily%20Henry"
    );
    expect(buildGoodreadsUrl("חוכמת הבייגלה", "אילן הייטנר", null, null)).toBe(
      `https://www.goodreads.com/search?q=${encodeURIComponent("חוכמת הבייגלה")}`
    );
  });
});

describe("scoreSearchRelevance & mergeAndRankSearchResults", () => {
  it("gives top score to exact Hebrew match and rejects unrelated book", () => {
    expect(
      scoreSearchRelevance("סיפור מצחיק", "סיפור מצחיק", "אמילי הנרי")
    ).toBe(100);
    // Regression test for reported bug: OpenLibrary returned unrelated "נדרו של השייח'"
    expect(
      scoreSearchRelevance("סיפור מצחיק", "נדרו של השייח'", "Nathan Sternfeld")
    ).toBe(0);
  });

  it("merges duplicate books across catalogs and filters irrelevant results", () => {
    const candidates: SearchBookResult[] = [
      {
        id: "noise-1",
        title: "נדרו של השייח'",
        author: "Nathan Sternfeld",
        coverUrl: null,
        source: "simania",
      },
      {
        id: "steimatzky-011415718",
        title: "סיפור מצחיק",
        author: "אמילי הנרי",
        coverUrl: "https://www.steimatzky.co.il/cover.jpg",
        source: "steimatzky",
      },
      {
        id: "simania-0",
        title: "סיפור מצחיק",
        author: "אמילי הנרי",
        coverUrl: null,
        source: "simania",
      },
    ];

    const merged = mergeAndRankSearchResults("סיפור מצחיק", candidates);
    expect(merged).toHaveLength(1);
    expect(merged[0].title).toBe("סיפור מצחיק");
    expect(merged[0].author).toBe("אמילי הנרי");
    expect(merged[0].coverUrl).toBe("https://www.steimatzky.co.il/cover.jpg");
  });

  it("enriches a Libby entry with cover/author when duplicated", () => {
    const candidates: SearchBookResult[] = [
      {
        id: "simania-1",
        title: "שלוש קומות",
        author: "אשכול נבו",
        coverUrl: null,
        source: "simania",
      },
      {
        id: "libby-3044239",
        title: "שלוש קומות",
        author: "אשכול נבו",
        coverUrl: "https://img2.od-cdn.com/cover.jpg",
        source: "libby",
        libbyId: "3044239",
        libbyAvailable: true,
      },
    ];

    const merged = mergeAndRankSearchResults("שלוש קומות", candidates);
    expect(merged).toHaveLength(1);
    expect(merged[0].source).toBe("libby");
    expect(merged[0].libbyId).toBe("3044239");
    expect(merged[0].libbyAvailable).toBe(true);
    expect(merged[0].coverUrl).toBe("https://img2.od-cdn.com/cover.jpg");
  });
});

describe("HTML parsers for Steimatzky and Simania", () => {
  it("parses Steimatzky product_data JSON and author link", () => {
    const sampleHtml = `
      <div class="card">
        <a product_data='{"sku":"011415718","name":"\\u05e1\\u05d9\\u05e4\\u05d5\\u05e8 \\u05de\\u05e6\\u05d7\\u05d9\\u05e7","image":"https:\\/\\/www.steimatzky.co.il\\/pub\\/media\\/011415718.jpg","url":"https://www.steimatzky.co.il/011415718"}'></a>
        <div class="author"><div class="product-parse"><a href="/authors/emily">אמילי הנרי</a></div></div>
      </div>
    `;
    const parsed = parseSteimatzkyHtml(sampleHtml);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      title: "סיפור מצחיק",
      author: "אמילי הנרי",
      coverUrl: "https://www.steimatzky.co.il/pub/media/011415718.jpg",
      source: "steimatzky",
    });
  });

  it("parses Simania meta description into Hebrew title/author results", () => {
    const sampleHtml = `
      <head>
        <meta name="description" content="סיפור מצחיק מאת אמילי הנרי, עיין ערך: &#x27;אהבה&#x27; מאת דויד גרוסמן ועוד 3 ספרים במאגר סימניה"/>
      </head>
    `;
    const parsed = parseSimaniaMetaDescription(sampleHtml);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      title: "סיפור מצחיק",
      author: "אמילי הנרי",
      source: "simania",
    });
    expect(parsed[1]).toMatchObject({
      title: "עיין ערך: 'אהבה'",
      author: "דויד גרוסמן",
      source: "simania",
    });
  });
});

describe("genre mapping helpers", () => {
  it("maps OverDrive English subjects into canonical Hebrew genres", () => {
    expect(mapOverdriveSubjectsToGenre([{ name: "Thriller" }, { name: "Fiction" }])).toBe(
      "מתח ומסתורין"
    );
    expect(mapOverdriveSubjectsToGenre([{ name: "Romance" }])).toBe("רומן רומנטי");
    expect(mapOverdriveSubjectsToGenre([{ name: "Fiction" }, { name: "Literature" }])).toBe(
      "פרוזה ודרמה"
    );
    expect(mapOverdriveSubjectsToGenre([{ name: "Fantasy" }])).toBe("מדע בדיוני ופנטזיה");
    expect(mapOverdriveSubjectsToGenre([])).toBeNull();
  });

  it("maps Hebrew/AI genre strings into canonical genres", () => {
    expect(mapGenreTextToCanonical("רומן רומנטי")).toBe("רומן רומנטי");
    expect(mapGenreTextToCanonical("מתח פסיכולוגי")).toBe("מתח ומסתורין");
    expect(mapGenreTextToCanonical("ספרות עיון ופסיכולוגיה")).toBe("עיון ופסיכולוגיה");
    expect(mapGenreTextToCanonical("לא ידוע")).toBeNull();
    expect(mapGenreTextToCanonical("")).toBeNull();
  });
});
