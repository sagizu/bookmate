import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildEvritSearchUrl,
  buildGoodreadsUrl,
  buildLibbyDirectUrl,
  buildLibbySearchUrl,
  cleanHebrewTitle,
  decodeHtmlEntities,
  findAppleBooksCover,
  findBestBookCover,
  findGoogleBooksHebrewPages,
  mapGenreTextToCanonical,
  mapOverdriveSubjectsToGenre,
  mergeAndRankSearchResults,
  normalizeHebrew,
  parseBooknetHtml,
  parseSimaniaMetaDescription,
  parseSteimatzkyHtml,
  scoreSearchRelevance,
  searchSteimatzkyHebrew,
  verifyLibbyBook,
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

describe("findBestBookCover", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("prefers Hebrew Steimatzky cover when title matches (including Hebrew transliteration variants like ויר/וייר)", async () => {
    const steiHtml = `
      <div class="card">
        <a product_data='{"sku":"0123456","name":"\\u05e4\\u05e8\\u05d5\\u05d9\\u05e7\\u05d8 \\u05d4\\u05d9\\u05d9\\u05dc \\u05de\\u05e8\\u05d9","image":"https:\\/\\/www.steimatzky.co.il\\/pub\\/media\\/hailmary.jpg"}'></a>
        <div class="author"><div class="product-parse"><a href="/authors/weir">אנדי וייר</a></div></div>
      </div>
    `;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("steimatzky.co.il")) {
        return new Response(steiHtml, { status: 200 });
      }
      if (url.includes("overdrive.com")) {
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });

    const cover = await findBestBookCover(
      "פרויקט הייל מרי",
      "אנדי ויר",
      "Project Hail Mary",
      "Andy Weir"
    );
    expect(cover).toBe("https://www.steimatzky.co.il/pub/media/hailmary.jpg");
  });

  it("falls back to Open Library cover via official English title when Hebrew catalogs have no cover", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("steimatzky.co.il")) {
        return new Response("<html></html>", { status: 200 });
      }
      if (url.includes("overdrive.com")) {
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      }
      if (url.includes("openlibrary.org/search.json")) {
        return new Response(
          JSON.stringify({ docs: [{ title: "Project Hail Mary", cover_i: 14835852 }] }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    });

    const cover = await findBestBookCover(
      "פרויקט הייל מרי",
      "אנדי ויר",
      "Project Hail Mary",
      "Andy Weir"
    );
    expect(cover).toBe(
      "https://covers.openlibrary.org/b/id/14835852-M.jpg?default=false"
    );
  });

  it("rejects mismatched author and mismatched volume numbers in cover lookup", async () => {
    const steiHtml = `
      <div class="card">
        <a product_data='{"sku":"0111","name":"\\u05e2\\u05d5\\u05d6\\u05e8\\u05ea \\u05d4\\u05d1\\u05d9\\u05ea","image":"https:\\/\\/www.steimatzky.co.il\\/book1.jpg"}'></a>
        <div class="author"><div class="product-parse"><a href="/a">פרידה מקפדן</a></div></div>
      </div>
      <div class="card">
        <a product_data='{"sku":"0222","name":"\\u05d4\\u05e1\\u05d5\\u05d3","image":"https:\\/\\/www.steimatzky.co.il\\/wrong-author.jpg"}'></a>
        <div class="author"><div class="product-parse"><a href="/b">רונדה בירן</a></div></div>
      </div>
    `;
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes("steimatzky.co.il")) {
          return new Response(steiHtml, { status: 200 });
        }
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      });

    // Volume #2 must NOT grab Volume #1's cover!
    const vol2Cover = await findBestBookCover(
      "עוזרת הבית 2",
      "פרידה מקפדן",
      null,
      null,
      { skipLibby: true }
    );
    expect(vol2Cover).toBeNull();
    // skipLibby: true must not hit OverDrive at all
    expect(
      fetchSpy.mock.calls.some((c) => String(c[0]).includes("overdrive.com"))
    ).toBe(false);

    // Same short title by a completely different author must be rejected
    const wrongAuthorCover = await findBestBookCover(
      "הסוד",
      "לי צ'יילד",
      null,
      null,
      { skipLibby: true }
    );
    expect(wrongAuthorCover).toBeNull();
  });

  it("returns null gracefully when no catalog has a match and no English title is provided", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      return new Response("<html></html>", { status: 200 });
    });

    const cover = await findBestBookCover("ספר נדיר במיוחד שאין לו כריכה", null, null, null);
    expect(cover).toBeNull();
  });

  it("matches Apple Books covers (including UK/US Philosopher/Sorcerer) and rejects wrong sequels/study guides", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("itunes.apple.com") && url.includes("Philosopher")) {
        return new Response(
          JSON.stringify({
            results: [
              {
                trackName: "Shmoop Study Guide: Harry Potter and the Philosopher's Stone",
                artistName: "Shmoop",
                artworkUrl100: "https://is1-ssl.mzstatic.com/bad/100x100bb.jpg",
              },
              {
                trackName: "Harry Potter and the Sorcerer's Stone (Enhanced Edition)",
                artistName: "J.K. Rowling",
                artworkUrl100: "https://is1-ssl.mzstatic.com/hp1/100x100bb.jpg",
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes("itunes.apple.com") && url.includes("Secret")) {
        return new Response(
          JSON.stringify({
            results: [
              {
                trackName: "The Housemaid's Wedding",
                artistName: "Freida McFadden",
                artworkUrl100: "https://is1-ssl.mzstatic.com/wedding/100x100bb.jpg",
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    });

    const hp1 = await findAppleBooksCover(
      "Harry Potter and the Philosopher's Stone",
      "J.K. Rowling"
    );
    expect(hp1).toBe("https://is1-ssl.mzstatic.com/hp1/400x600bb.jpg");

    const wrongSequel = await findAppleBooksCover(
      "The Housemaid's Secret",
      "Freida McFadden"
    );
    expect(wrongSequel).toBeNull();
  });

  it("never assigns a sequel cover (Housemaid's Secret / Dune Messiah) to Book #1 on Apple Books", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("Housemaid")) {
        return new Response(
          JSON.stringify({
            results: [
              {
                trackName: "The Housemaid's Secret",
                artistName: "Freida McFadden",
                artworkUrl100: "https://is1-ssl.mzstatic.com/book2/100x100bb.jpg",
              },
              {
                trackName: "The Housemaid: An absolutely addictive psychological thriller",
                artistName: "Freida McFadden",
                artworkUrl100: "https://is1-ssl.mzstatic.com/book1/100x100bb.jpg",
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes("Dune")) {
        return new Response(
          JSON.stringify({
            results: [
              {
                trackName: "Dune Messiah",
                artistName: "Frank Herbert",
                artworkUrl100: "https://is1-ssl.mzstatic.com/dune2/100x100bb.jpg",
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    });

    const housemaid1 = await findAppleBooksCover("The Housemaid", "Freida McFadden");
    expect(housemaid1).toBe("https://is1-ssl.mzstatic.com/book1/400x600bb.jpg");

    const dune1 = await findAppleBooksCover("Dune", "Frank Herbert");
    expect(dune1).toBeNull();
  });

  it("blocks external SSRF redirects and abuse redirects in searchSteimatzkyHebrew", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: "https://evil.example.com/steal" },
        })
      )
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: "//abuse.spd.co.il" },
        })
      );

    expect(await searchSteimatzkyHebrew("ספר בדיקה")).toEqual([]);
    expect(await searchSteimatzkyHebrew("ספר בדיקה 2")).toEqual([]);
    // Must not follow either redirect
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });
});

describe("verifyLibbyBook volume collision protection", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("does not match Book #2 or sequel subtitle against Book #1 in Libby", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      return new Response(
        JSON.stringify({
          items: [
            {
              id: "book1-id",
              title: "עוזרת הבית (The Housemaid)",
              firstCreatorName: "פרידה מקפדן",
              isAvailable: true,
              availableCopies: 2,
              ownedCopies: 5,
              languages: [{ id: "he" }],
              type: { id: "ebook" },
            },
          ],
        }),
        { status: 200 }
      );
    });

    const resVol2 = await verifyLibbyBook("עוזרת הבית 2", "פרידה מקפדן");
    expect(resVol2.found).toBe(false);

    const resSequel = await verifyLibbyBook(
      "הסוד של עוזרת הבית",
      "פרידה מקפדן"
    );
    expect(resSequel.found).toBe(false);

    // Book #1 variant ("עוזרת הבית 1") SHOULD still match Book #1!
    const resVol1 = await verifyLibbyBook("עוזרת הבית 1", "פרידה מקפדן");
    expect(resVol1.found).toBe(true);
    expect(resVol1.libbyId).toBe("book1-id");
  });
});

describe("parseBooknetHtml (primary Israeli printed book catalog)", () => {
  it("extracts clean printed covers and filters out digital editions and bundles", () => {
    const html = `
      <div class="card">
        <a href="/מוצרים/עוזרת-הבית-1-27700019958"><h3 class="productTitle">עוזרת הבית \\ עוזרת הבית 1</h3></a>
        <a class="product-author">פרידה מקפדן</a>
      </div>
      <div class="card">
        <a href="/מוצרים/שלוש-קומות-דיגיטלי-5300140925"><h3 class="productTitle">שלוש קומות מהדורה דיגיטלית</h3></a>
        <a class="product-author">אשכול נבו</a>
      </div>
      <div class="card">
        <a href="/מוצרים/מארז-עוזרת-הבית-999999"><h3 class="productTitle">מארז עוזרת הבית 3 ב-1</h3></a>
        <a class="product-author">פרידה מקפדן</a>
      </div>
    `;
    const parsed = parseBooknetHtml(html, 6);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      title: "עוזרת הבית 1",
      author: "פרידה מקפדן",
      coverUrl: "https://cdn.booknet.co.il/images/site/products/jpg/27700019958.jpg",
    });
  });
});

describe("findGoogleBooksHebrewPages (deterministic Hebrew printed page count)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns verified Hebrew pageCount and ignores 0 or wrong-author entries", async () => {
    const prev = process.env.GOOGLE_BOOKS_API_KEY;
    process.env.GOOGLE_BOOKS_API_KEY = "test-gb-key";
    try {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [
              {
                volumeInfo: {
                  title: "שלוש קומות",
                  authors: ["אשכול נבו"],
                  pageCount: 272,
                  language: "iw",
                },
              },
            ],
          }),
          { status: 200 }
        )
      );
      expect(await findGoogleBooksHebrewPages("שלוש קומות", "אשכול נבו")).toBe(272);

      vi.spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ items: [] }), { status: 200 })
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              items: [
                {
                  volumeInfo: {
                    title: "מוקף באדיוטים",
                    authors: ["תומס אריקסון"],
                    pageCount: 277,
                    language: "iw",
                  },
                },
              ],
            }),
            { status: 200 }
          )
        );
      // Falls back to title-only query and matches ktiv haser ("באדיוטים" vs "באידיוטים") & "תומאס"/"תומס"!
      expect(await findGoogleBooksHebrewPages("מוקף באידיוטים", "תומאס אריקסון")).toBe(277);

      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [
              {
                volumeInfo: {
                  title: "המטופלת השקטה",
                  authors: ["אלכס מיכאלדיס"],
                  pageCount: 336,
                  language: "iw",
                },
              },
            ],
          }),
          { status: 200 }
        )
      );
      // Matches 1-swap transliteration typo ("מיכאלדיס" vs "מיכאלידס")!
      expect(await findGoogleBooksHebrewPages("המטופלת השקטה", "אלכס מיכאלידס")).toBe(336);

      vi.spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ items: [] }), { status: 200 })
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ items: [] }), { status: 200 })
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              items: [
                {
                  volumeInfo: {
                    title: "מוקף באדיוטים",
                    authors: ["תומס אריקסון"],
                    pageCount: 277,
                    language: "iw",
                  },
                },
              ],
            }),
            { status: 200 }
          )
        );
      // Falls back to first-word + author-surname query ("מוקף אריקסון") when EU/non-IL index misses full ktiv-male query!
      expect(await findGoogleBooksHebrewPages("מוקף באידיוטים", "תומס אריקסון")).toBe(277);

      vi.spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ items: [] }), { status: 200 })
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              items: [
                {
                  volumeInfo: {
                    title: "מוקף באדיוטים",
                    authors: ["תומס אריקסון"],
                    pageCount: 277,
                    language: "iw",
                  },
                },
              ],
            }),
            { status: 200 }
          )
        );
      // Falls back to ktiv-haser title variant ("מוקף באדיוטים") even with no author!
      expect(await findGoogleBooksHebrewPages("מוקף באידיוטים", "")).toBe(277);

      vi.spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              items: [
                {
                  volumeInfo: {
                    title: "כסף טוב",
                    authors: ["שאול אמסטרדמסקי"],
                    pageCount: 0,
                    language: "iw",
                  },
                },
              ],
            }),
            { status: 200 }
          )
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ items: [] }), { status: 200 })
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ items: [] }), { status: 200 })
        );
      expect(await findGoogleBooksHebrewPages("כסף טוב", "שאול אמסטרדמסקי")).toBeNull();
    } finally {
      if (prev === undefined) delete process.env.GOOGLE_BOOKS_API_KEY;
      else process.env.GOOGLE_BOOKS_API_KEY = prev;
    }
  });
});
