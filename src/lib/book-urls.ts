import type { Book } from "@/types/book";

export function normalizeHebrew(input: string): string {
  return input
    .replace(/[\u0591-\u05C7]/g, "") // remove niqqud
    .replace(/[\u200E\u200F\u202A-\u202E]/g, "")
    .replace(/["'״׳`.,:;!?()\[\]\-–—/\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * Strip trailing Israeli volume numbers such as "עוזרת הבית 1" or "עוזרת הבית - ספר 2"
 * without damaging numeric titles like "1984".
 */
export function parseNumberedHebrewTitle(title: string): {
  baseTitle: string;
  orderHint: number | null;
} {
  const trimmed = title.trim();
  const match = trimmed.match(
    /^(.+?)(?:\s*[-–:]\s*|\s+)(?:ספר|חלק|כרך|#)?\s*(\d{1,2})\s*$/
  );
  if (!match) return { baseTitle: trimmed, orderHint: null };
  const base = match[1].trim();
  const num = parseInt(match[2], 10);
  if (base.length < 2 || !Number.isFinite(num) || num < 1 || num > 50) {
    return { baseTitle: trimmed, orderHint: null };
  }
  return { baseTitle: base, orderHint: num };
}

export function buildEvritSearchUrl(title: string, author?: string): string {
  const q = author ? `${title} ${author}`.trim() : title.trim();
  return `https://www.e-vrit.co.il/?search=${encodeURIComponent(q)}`;
}

export function buildLibbySearchUrl(query: string): string {
  return `https://telaviv.overdrive.com/search?query=${encodeURIComponent(query.trim())}`;
}

export function buildLibbyDirectUrl(libbyId: string): string {
  return `https://telaviv.overdrive.com/media/${encodeURIComponent(libbyId)}`;
}

export function buildGoodreadsUrl(
  title: string,
  author?: string | null,
  englishTitle?: string | null,
  englishAuthor?: string | null
): string {
  const cleanEnTitle = (englishTitle || "").trim();
  const cleanEnAuthor = (englishAuthor || "").trim();
  if (cleanEnTitle) {
    const q = cleanEnAuthor ? `${cleanEnTitle} ${cleanEnAuthor}` : cleanEnTitle;
    return `https://www.goodreads.com/search?q=${encodeURIComponent(q)}`;
  }
  const { baseTitle } = parseNumberedHebrewTitle(title);
  return `https://www.goodreads.com/search?q=${encodeURIComponent(baseTitle)}`;
}

/**
 * Check if a candidate book (e.g. from a series or recommendation) already exists
 * in the user's library (matching normalized Hebrew title, base title + volume 1,
 * English title, or seriesName + seriesOrder).
 */
export function isBookAlreadyInLibrary(
  candidate: {
    title: string;
    englishTitle?: string | null;
    seriesName?: string | null;
    seriesOrder?: number | null;
  },
  existingBooks: Book[]
): boolean {
  const normCandTitle = normalizeHebrew(candidate.title);
  const candBase = normalizeHebrew(
    parseNumberedHebrewTitle(candidate.title).baseTitle
  );
  const normCandEn = candidate.englishTitle
    ? normalizeHebrew(candidate.englishTitle)
    : "";
  const normCandSeries = candidate.seriesName
    ? normalizeHebrew(candidate.seriesName)
    : "";

  for (const b of existingBooks) {
    const normB = normalizeHebrew(b.title);
    if (normB === normCandTitle) return true;

    // Match "עוזרת הבית 1" with "עוזרת הבית" when order is 1
    const parsedB = parseNumberedHebrewTitle(b.title);
    const normBBase = normalizeHebrew(parsedB.baseTitle);
    if (
      normBBase === candBase &&
      (candidate.seriesOrder === 1 || parsedB.orderHint === 1) &&
      (candidate.seriesOrder === parsedB.orderHint ||
        (candidate.seriesOrder === 1 && parsedB.orderHint === null) ||
        (candidate.seriesOrder == null && parsedB.orderHint === 1))
    ) {
      return true;
    }

    if (normCandEn && b.englishTitle && normalizeHebrew(b.englishTitle) === normCandEn) {
      return true;
    }

    if (
      normCandSeries &&
      candidate.seriesOrder != null &&
      b.seriesName &&
      b.seriesOrder === candidate.seriesOrder &&
      normalizeHebrew(b.seriesName) === normCandSeries
    ) {
      return true;
    }
  }

  return false;
}
