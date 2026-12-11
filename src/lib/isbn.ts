import {
  findHebrewBookCover,
  mapGenreTextToCanonical,
  searchBooknetHebrew,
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
 * Look up a scanned ISBN across Israeli & international free catalogs (Booknet + Google Books + Open Library)
 * and verify live Libby availability.
 */
export async function lookupBookByIsbn(
  isbn: string,
  libbyLibraryKey?: string | null
): Promise<IsbnLookupResult> {
  const [booknetHits, gbHit] = await Promise.all([
    searchBooknetHebrew(isbn, 3),
    fetchGoogleBooksByIsbn(isbn),
  ]);

  const booknetFirst = booknetHits[0] || null;
  let title = booknetFirst?.title || gbHit?.title || null;
  const author = booknetFirst?.author || gbHit?.author || null;
  let coverUrl = booknetFirst?.coverUrl || null;
  const pages = gbHit?.pages ?? null;
  const genre = gbHit?.genre ?? null;

  // Fallback to Open Library only if neither Booknet nor Google Books returned a title
  if (!title) {
    const olHit = await fetchOpenLibraryByIsbn(isbn);
    if (olHit?.title) {
      title = olHit.title;
      if (!coverUrl && olHit.coverUrl) coverUrl = olHit.coverUrl;
    }
  }

  if (!title) {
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

  // Verify live Libby availability & fetch crisp Hebrew cover in parallel if Booknet didn't return one
  const [libby, hebrewCover] = await Promise.all([
    verifyLibbyBook(title, author || "", libbyLibraryKey),
    coverUrl
      ? Promise.resolve(coverUrl)
      : findHebrewBookCover(title, author, { skipLibby: true }),
  ]);

  const finalCover =
    coverUrl || hebrewCover || libby.coverUrl || gbHit?.coverUrl || null;

  return {
    found: true,
    isbn,
    title,
    author,
    pages,
    genre,
    coverUrl: finalCover,
    libby,
  };
}
