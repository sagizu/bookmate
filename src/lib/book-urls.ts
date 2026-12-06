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

const HEBREW_SERIES_PREFIX_RE =
  /^(?:סדרת|טרילוגיית|הטרילוגיה של|סאגת|מחזור|רביעיית|דואולוגיית|the)\s+/i;

/**
 * Normalize series names so "סדרת עוזרת הבית" and "עוזרת הבית" (or "טרילוגיית החוק הראשון"
 * and "החוק הראשון") match consistently across Library, Series stacks, and AI recommendations.
 */
export function normalizeSeriesName(input: string | null | undefined): string {
  if (!input) return "";
  let norm = normalizeHebrew(input);
  for (let i = 0; i < 2; i++) {
    const stripped = norm.replace(HEBREW_SERIES_PREFIX_RE, "").trim();
    if (stripped === norm || stripped.length < 2) break;
    norm = stripped;
  }
  return norm;
}

const STANDALONE_NUMERIC_TITLES = new Set([
  "מלכוד 22",
  "תחנה 11",
  "אושן 11",
  "אפולו 13",
  "בית מטבחיים 5",
  "בית מטבחיים חמש",
  "חדר 101",
  "תא 211",
  "ספייס 1999",
  "1984",
  "catch 22",
  "station 11",
  "slaughterhouse 5",
  "fahrenheit 451",
]);

/**
 * Strip trailing Israeli volume numbers such as "עוזרת הבית 1", "עוזרת הבית (2)",
 * or "עוזרת הבית - ספר 2" without damaging standalone numeric titles like "1984",
 * "מלכוד 22", or "תחנה 11".
 */
export function parseNumberedHebrewTitle(title: string): {
  baseTitle: string;
  orderHint: number | null;
} {
  const trimmed = title.trim();
  const norm = normalizeHebrew(trimmed);
  if (STANDALONE_NUMERIC_TITLES.has(norm)) {
    return { baseTitle: trimmed, orderHint: null };
  }

  // Match parenthesized volume number: "עוזרת הבית (1)" or "עוזרת הבית (ספר 2)"
  const parenMatch = trimmed.match(
    /^(.+?)\s*\(\s*(?:ספר|חלק|כרך|#)?\s*(\d{1,2})\s*\)\s*$/
  );
  if (parenMatch) {
    const base = parenMatch[1].trim();
    const num = parseInt(parenMatch[2], 10);
    if (base.length >= 2 && Number.isFinite(num) && num >= 1 && num <= 50) {
      return { baseTitle: base, orderHint: num };
    }
  }

  // Match explicit keyword ("ספר 2", "חלק 3", "#4") up to 50, or bare trailing number up to 15
  const match = trimmed.match(
    /^(.+?)(?:\s*[-–:]\s*|\s+)(ספר|חלק|כרך|#)?\s*(\d{1,2})\s*$/
  );
  if (!match) return { baseTitle: trimmed, orderHint: null };
  const base = match[1].trim();
  const hasExplicitKeyword = Boolean(match[2]);
  const num = parseInt(match[3], 10);
  const maxAllowed = hasExplicitKeyword ? 50 : 15;
  if (base.length < 2 || !Number.isFinite(num) || num < 1 || num > maxAllowed) {
    return { baseTitle: trimmed, orderHint: null };
  }
  return { baseTitle: base, orderHint: num };
}

export function buildEvritSearchUrl(title: string, author?: string): string {
  const q = author ? `${title} ${author}`.trim() : title.trim();
  return `https://www.e-vrit.co.il/?search=${encodeURIComponent(q)}`;
}

const DEFAULT_LIBBY_LIBRARY_KEY = "telaviv";
const LIBBY_KEY_RE = /^[a-z0-9-]{1,40}$/;

export function sanitizeLibbyLibraryKey(key?: string | null): string {
  const cleaned = (key || "").trim().toLowerCase();
  return LIBBY_KEY_RE.test(cleaned) ? cleaned : DEFAULT_LIBBY_LIBRARY_KEY;
}

export function buildLibbySearchUrl(
  query: string,
  libraryKey?: string | null
): string {
  const key = sanitizeLibbyLibraryKey(libraryKey);
  return `https://${key}.overdrive.com/search?query=${encodeURIComponent(query.trim())}`;
}

export function buildLibbyDirectUrl(
  libbyId: string,
  libraryKey?: string | null
): string {
  const key = sanitizeLibbyLibraryKey(libraryKey);
  return `https://${key}.overdrive.com/media/${encodeURIComponent(libbyId)}`;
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
  existingBooks: Array<
    Pick<Book, "title" | "englishTitle" | "seriesName" | "seriesOrder">
  >
): boolean {
  const normCandTitle = normalizeHebrew(candidate.title);
  const parsedCand = parseNumberedHebrewTitle(candidate.title);
  const candBase = normalizeHebrew(parsedCand.baseTitle);
  const candOrder = candidate.seriesOrder ?? parsedCand.orderHint;
  const normCandEn = candidate.englishTitle
    ? normalizeHebrew(candidate.englishTitle)
    : "";
  const normCandSeries = normalizeSeriesName(candidate.seriesName);

  for (const b of existingBooks) {
    const normB = normalizeHebrew(b.title);
    if (normB === normCandTitle) return true;

    // Symmetrically match "עוזרת הבית 1" with "עוזרת הבית" when volume is 1
    const parsedB = parseNumberedHebrewTitle(b.title);
    const normBBase = normalizeHebrew(parsedB.baseTitle);
    const bOrder = b.seriesOrder ?? parsedB.orderHint;
    if (
      normBBase === candBase &&
      (candOrder === 1 || bOrder === 1) &&
      (candOrder === bOrder ||
        (candOrder === 1 && bOrder === null) ||
        (candOrder === null && bOrder === 1))
    ) {
      return true;
    }

    if (
      normCandEn &&
      b.englishTitle &&
      normalizeHebrew(b.englishTitle) === normCandEn
    ) {
      return true;
    }

    if (
      normCandSeries &&
      candOrder != null &&
      b.seriesName &&
      bOrder === candOrder &&
      normalizeSeriesName(b.seriesName) === normCandSeries
    ) {
      return true;
    }
  }

  return false;
}
