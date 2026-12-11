import { afterEach, describe, expect, it, vi } from "vitest";
import { lookupBookByIsbn, normalizeIsbn } from "@/lib/isbn";

describe("normalizeIsbn", () => {
  it("normalizes valid ISBN-13 (including Israeli 978-965 prefixes) and ISBN-10", () => {
    // Surround by Idiots Hebrew ISBN-13: 9789655740462
    expect(normalizeIsbn("978-965-574-046-2")).toBe("9789655740462");
    expect(normalizeIsbn("ISBN 9789655740462")).toBe("9789655740462");
    // Valid ISBN-10 with trailing X (The Art of Computer Programming Vol 1: 0201896834 / 0-8044-2957-X)
    expect(normalizeIsbn("0-8044-2957-x")).toBe("080442957X");
  });

  it("rejects invalid checksums, non-bookland EANs, and garbage strings", () => {
    expect(normalizeIsbn("9789655740463")).toBeNull(); // bad check digit
    expect(normalizeIsbn("7290000000012")).toBeNull(); // Israeli supermarket barcode (not 978/979)
    expect(normalizeIsbn("12345")).toBeNull();
    expect(normalizeIsbn("")).toBeNull();
  });
});

describe("lookupBookByIsbn", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("merges Google Books Hebrew edition with Booknet cover and live Libby availability", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("booknet.co.il")) {
        return new Response(
          `<a href="/מוצרים/מוקף-באידיוטים-62512014333"><h3 class="productTitle">מוקף באידיוטים</h3></a><span class="product-author">תומס אריקסון</span>`,
          { status: 200 }
        );
      }
      if (url.includes("googleapis.com/books/v1/volumes")) {
        return new Response(
          JSON.stringify({
            items: [
              {
                volumeInfo: {
                  title: "מוקף באידיוטים",
                  authors: ["תומס אריקסון"],
                  language: "iw",
                  pageCount: 277,
                  categories: ["Psychology"],
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes("thunder.api.overdrive.com")) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: "999111",
                title: "מוקף באידיוטים",
                firstCreatorName: "תומס אריקסון",
                isAvailable: true,
                availableCopies: 2,
                ownedCopies: 3,
                languages: [{ id: "he" }],
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    });

    const res = await lookupBookByIsbn("9789655740462");
    expect(res.found).toBe(true);
    expect(res.title).toBe("מוקף באידיוטים");
    expect(res.author).toBe("תומס אריקסון");
    expect(res.pages).toBe(277);
    expect(res.coverUrl).toBe(
      "https://cdn.booknet.co.il/images/site/products/jpg/62512014333.jpg"
    );
    expect(res.libby?.found).toBe(true);
    expect(res.libby?.isAvailable).toBe(true);
  });
});
