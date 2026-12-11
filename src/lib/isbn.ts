import {
  findGoogleBooksHebrewPages,
  findHebrewBookCover,
  mapGenreTextToCanonical,
  searchBooknetHebrew,
  searchSteimatzkyHebrew,
  verifyLibbyBook,
} from "@/lib/catalogs";
import type { LibbyAvailability } from "@/types/book";

export interface IsbnLookupResult {
  found: boolean;
  isbn: string;
  title: string | null;
  author: string | null;
  pages: number | null;
  genre: string | null;
  coverUrl: string | null;
  libby: LibbyAvailability | null;
}

export interface NormalizedBookBarcode {
  kind: "isbn" | "danacode";
  code: string;
  searchVariants: string[];
}

/**
 * Validate and normalize an ISBN-10 or ISBN-13 string (strips hyphens/spaces).
 * Returns normalized 10- or 13-character ISBN, or null if invalid.
 */
export function normalizeIsbn(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/^ISBN(?:-1[03])?:?\s*/i, "")
    .replace(/[\s-]+/g, "");

  if (/^\d{13}$/.test(cleaned)) {
    // Must start with 978 or 979 (Bookland EAN-13)
    if (!cleaned.startsWith("978") && !cleaned.startsWith("979")) return null;
    let sum = 0;
    for (let i = 0; i < 12; i++) {
      sum += Number(cleaned[i]) * (i % 2 === 0 ? 1 : 3);
    }
    const check = (10 - (sum % 10)) % 10;
    return check === Number(cleaned[12]) ? cleaned : null;
  }

  if (/^\d{9}[\dX]$/.test(cleaned)) {
    let sum = 0;
    for (let i = 0; i < 10; i++) {
      const val = cleaned[i] === "X" ? 10 : Number(cleaned[i]);
      sum += val * (10 - i);
    }
    return sum % 11 === 0 ? cleaned : null;
  }

  return null;
}

/**
 * Normalize EITHER an international ISBN-10/13 (978/979...) OR an Israeli Danacode
 * printed on the back cover of Israeli books (e.g. "0036200060278", "36200060278", "362-60278").
 */
export function normalizeBookBarcode(
  raw: string | null | undefined
): NormalizedBookBarcode | null {
  if (!raw) return null;
  const isbn = normalizeIsbn(raw);
  if (isbn) {
    return { kind: "isbn", code: isbn, searchVariants: [isbn] };
  }

  const trimmed = raw.trim();
  const variants: string[] = [];
  const pushVariant = (v: string) => {
    const clean = v.trim();
    if (clean.length >= 6 && !variants.includes(clean)) {
      variants.push(clean);
    }
  };

  // Handle hyphenated Danacode like "362-60278" -> pad item part to 8 digits ("36200060278")
  const dashedMatch = trimmed.match(/^(\d{2,4})-(\d{4,8})$/);
  if (dashedMatch) {
    const pub = dashedMatch[1];
    const item = dashedMatch[2];
    if (item.length < 8) {
      pushVariant(`${pub}${item.padStart(8, "0")}`);
    }
    pushVariant(`${pub}${item}`);
  }

  const digits = trimmed.replace(/\D+/g, "");
  // Israeli Danacodes are typically 7-14 digits (often EAN-13 with leading zeros like 0036200060278)
  if (digits.length < 7 || digits.length > 14) {
    return null;
  }

  const strippedZeros = digits.replace(/^0+/, "");
  if (strippedZeros.length >= 7) {
    pushVariant(strippedZeros);
  }
  // When Danacode is printed as EAN-13 with a trailing check digit (e.g. 0362000602785)
  if (digits.length === 13 || digits.length === 12) {
    const withoutCheck = digits.slice(0, -1).replace(/^0+/, "");
    if (withoutCheck.length >= 7) {
      pushVariant(withoutCheck);
    }
  }
  pushVariant(digits);

  if (variants.length === 0) return null;
  return {
    kind: "danacode",
    code: variants[0],
    searchVariants: variants.slice(0, 3),
  };
}

interface GoogleBooksIsbnHit {
  title: string | null;
  author: string | null;
  pages: number | null;
  genre: string | null;
  coverUrl: string | null;
  isHebrew: boolean;
}

async function fetchGoogleBooksByIsbn(
  isbn: string
): Promise<GoogleBooksIsbnHit | null> {
  const apiKey = process.env.GOOGLE_BOOKS_API_KEY?.trim();
  try {
    const url = `https://www.googleapis.com/books/v1/volumes?q=isbn:${encodeURIComponent(
      isbn
    )}&maxResults=3`;
    const headers: Record<string, string> = {
      "User-Agent": "BookMateApp/1.0",
      Accept: "application/json",
    };
    if (apiKey) headers["X-Goog-Api-Key"] = apiKey;

    const res = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(4000),
      next: { revalidate: 86400 },
    });
    if (!res.ok) return null;

    const data = (await res.json()) as {
      items?: Array<{
        volumeInfo?: {
          title?: string;
          authors?: string[];
          pageCount?: number;
          language?: string;
          categories?: string[];
          imageLinks?: { thumbnail?: string; smallThumbnail?: string };
        };
      }>;
    };

    const item = data.items?.[0]?.volumeInfo;
    if (!item?.title) return null;

    const isHebrew =
      item.language === "iw" ||
      item.language === "he" ||
      /[\u0590-\u05FF]/.test(item.title);

    // Strict Hebrew-only page count policy: only use pageCount when the scanned ISBN is a Hebrew edition
    const pages =
      isHebrew &&
      typeof item.pageCount === "number" &&
      Number.isFinite(item.pageCount) &&
      item.pageCount >= 30 &&
      item.pageCount <= 3000
        ? Math.round(item.pageCount)
        : null;

    const rawThumb =
      item.imageLinks?.thumbnail || item.imageLinks?.smallThumbnail || null;
    const coverUrl = rawThumb
      ? rawThumb.replace(/^http:\/\//i, "https://").replace(/&edge=curl/i, "")
      : null;

    const genre = item.categories?.length
      ? mapGenreTextToCanonical(item.categories.join(" "))
      : null;

    return {
      title: item.title.trim(),
      author: (item.authors || []).join(", ").trim() || null,
      pages,
      genre,
      coverUrl,
      isHebrew,
    };
  } catch {
    return null;
  }
}

async function fetchOpenLibraryByIsbn(
  isbn: string
): Promise<{ title: string | null; coverUrl: string | null } | null> {
  try {
    const res = await fetch(
      `https://openlibrary.org/isbn/${encodeURIComponent(isbn)}.json`,
      {
        headers: { "User-Agent": "BookMateApp/1.0", Accept: "application/json" },
        signal: AbortSignal.timeout(3500),
        next: { revalidate: 86400 },
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { title?: string; covers?: number[] };
    if (!data?.title) return null;
    const coverId = Array.isArray(data.covers) ? data.covers[0] : null;
    return {
      title: data.title.trim(),
      coverUrl: coverId
        ? `https://covers.openlibrary.org/b/id/${coverId}-M.jpg?default=false`
        : null,
    };
  } catch {
    return null;
  }
}

/**
 * Look up a scanned ISBN or Israeli Danacode across Booknet, Steimatzky, Google Books & Open Library,
 * then verify live Libby availability and Hebrew printed page count.
 */
export async function lookupBookByBarcode(
  barcode: NormalizedBookBarcode,
  libbyLibraryKey?: string | null
): Promise<IsbnLookupResult> {
  let title: string | null = null;
  let author: string | null = null;
  let coverUrl: string | null = null;
  let pages: number | null = null;
  let genre: string | null = null;
  let gbFallbackCover: string | null = null;

  if (barcode.kind === "danacode") {
    // Try Booknet across Danacode variants in parallel, and STRICTLY verify that the returned
    // productId matches the scanned Danacode digits so a partial/fuzzy search NEVER returns a different book!
    const variantSet = new Set(barcode.searchVariants.map((v) => v.replace(/^0+/, "")));
    const booknetLists = await Promise.all(
      barcode.searchVariants.map((v) => searchBooknetHebrew(v, 4))
    );
    const exactBooknetHit =
      booknetLists
        .flat()
        .find((item) => {
          const prodId = item.id.replace(/^booknet-/, "").replace(/^0+/, "");
          return prodId.length >= 6 && variantSet.has(prodId);
        }) || null;

    if (exactBooknetHit) {
      title = exactBooknetHit.title;
      author = exactBooknetHit.author || null;
      coverUrl = exactBooknetHit.coverUrl || null;
    } else {
      const steiHits = await searchSteimatzkyHebrew(barcode.code, 2);
      const exactStei =
        steiHits.find((item) => {
          const sku = item.id.replace(/^steimatzky-/, "").replace(/^0+/, "");
          return sku.length >= 6 && variantSet.has(sku);
        }) || null;
      if (exactStei) {
        title = exactStei.title;
        author = exactStei.author || null;
        coverUrl = exactStei.coverUrl || null;
      }
    }
  } else {
    const [booknetHits, gbHit] = await Promise.all([
      searchBooknetHebrew(barcode.code, 3),
      fetchGoogleBooksByIsbn(barcode.code),
    ]);

    const booknetFirst = booknetHits[0] || null;
    title = booknetFirst?.title || gbHit?.title || null;
    author = booknetFirst?.author || gbHit?.author || null;
    coverUrl = booknetFirst?.coverUrl || null;
    pages = gbHit?.pages ?? null;
    genre = gbHit?.genre ?? null;
    gbFallbackCover = gbHit?.coverUrl ?? null;

    if (!title) {
      const olHit = await fetchOpenLibraryByIsbn(barcode.code);
      if (olHit?.title) {
        title = olHit.title;
        if (!coverUrl && olHit.coverUrl) coverUrl = olHit.coverUrl;
      }
    }
  }

  if (!title) {
    return {
      found: false,
      isbn: barcode.code,
      title: null,
      author: null,
      pages: null,
      genre: null,
      coverUrl: null,
      libby: null,
    };
  }

  // Verify live Libby availability, Hebrew cover (if missing), and Hebrew printed pages (if missing) in parallel!
  const isHebrewTitle = /[\u0590-\u05FF]/.test(title);
  const [libby, hebrewCover, hebrewPages] = await Promise.all([
    verifyLibbyBook(title, author || "", libbyLibraryKey),
    coverUrl
      ? Promise.resolve(coverUrl)
      : findHebrewBookCover(title, author, { skipLibby: true }),
    pages === null && isHebrewTitle
      ? findGoogleBooksHebrewPages(title, author)
      : Promise.resolve(pages),
  ]);

  const finalCover =
    coverUrl || hebrewCover || libby.coverUrl || gbFallbackCover || null;

  return {
    found: true,
    isbn: barcode.code,
    title,
    author,
    pages: hebrewPages ?? pages,
    genre,
    coverUrl: finalCover,
    libby,
  };
}

/**
 * Convenience wrapper for ISBN-only callers/tests.
 */
export async function lookupBookByIsbn(
  isbn: string,
  libbyLibraryKey?: string | null
): Promise<IsbnLookupResult> {
  const normalized = normalizeBookBarcode(isbn);
  if (!normalized) {
    return {
      found: false,
      isbn,
      title: null,
      author: null,
      pages: null,
      genre: null,
      coverUrl: null,
      libby: null,
    };
  }
  return lookupBookByBarcode(normalized, libbyLibraryKey);
}
