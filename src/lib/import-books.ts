import type { BookWriteInput } from "@/lib/firestore-client";
import type { BookStatus } from "@/types/book";

/**
 * RFC-4180 compliant lightweight CSV parser (handles quoted commas, escaped quotes, and newlines).
 */
export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const cleaned = text.replace(/^\uFEFF/, "");

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r") {
      if (cleaned[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim().length > 0));
}

function parseGoodreadsTitleAndSeries(rawTitle: string): {
  title: string;
  seriesName: string | null;
  seriesOrder: number | null;
} {
  const trimmed = rawTitle.trim();
  // Match Goodreads format: "The Housemaid (The Housemaid, #1)"
  const match = trimmed.match(/^(.+?)\s*\(([^()]+?),?\s*#(\d{1,2})\)\s*$/);
  if (match) {
    const title = match[1].trim();
    const seriesName = match[2].trim().slice(0, 150) || null;
    const order = parseInt(match[3], 10);
    if (title.length >= 1 && seriesName && order >= 1 && order <= 100) {
      return { title, seriesName, seriesOrder: order };
    }
  }
  return { title: trimmed, seriesName: null, seriesOrder: null };
}

function normalizeGoodreadsDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const m = trimmed.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (!m) return null;
  return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
}

function mapGoodreadsShelfToStatus(shelf: string): BookStatus {
  const s = shelf.trim().toLowerCase();
  if (s === "currently-reading") return "reading";
  if (s === "to-read") return "want_to_read";
  if (s === "dnf" || s === "did-not-finish" || s === "abandoned") return "dnf";
  return "read";
}

/**
 * Parse a Goodreads Library Export CSV (`goodreads_library_export.csv`) into BookWriteInput[].
 * Maps Goodreads 1-5 star ratings cleanly to BookMate's 1-10 scale (2, 4, 6, 8, 10).
 */
export function parseGoodreadsCsv(csvText: string): BookWriteInput[] {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) return [];

  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col = (name: string) => header.indexOf(name);

  const titleIdx = col("title");
  if (titleIdx === -1) return [];

  const authorIdx = col("author");
  const ratingIdx = col("my rating");
  const pagesIdx = col("number of pages");
  const shelfIdx = col("exclusive shelf");
  const dateReadIdx = col("date read");
  const dateAddedIdx = col("date added");
  const reviewIdx = col("my review");

  const results: BookWriteInput[] = [];
  for (let i = 1; i < rows.length && results.length < 100; i++) {
    const r = rows[i];
    const rawTitle = (r[titleIdx] || "").trim();
    if (!rawTitle) continue;

    const { title, seriesName, seriesOrder } =
      parseGoodreadsTitleAndSeries(rawTitle);
    const author = authorIdx >= 0 ? (r[authorIdx] || "").trim() : "";
    const rawRating = ratingIdx >= 0 ? parseInt(r[ratingIdx] || "0", 10) : 0;
    const rating =
      Number.isFinite(rawRating) && rawRating >= 1 && rawRating <= 5
        ? rawRating * 2
        : null;

    const rawPages = pagesIdx >= 0 ? parseInt(r[pagesIdx] || "", 10) : NaN;
    const pages =
      Number.isFinite(rawPages) && rawPages >= 10 && rawPages <= 10000
        ? rawPages
        : null;

    const status =
      shelfIdx >= 0
        ? mapGoodreadsShelfToStatus(r[shelfIdx] || "")
        : rating !== null
        ? "read"
        : "want_to_read";

    const finishedAt =
      status === "read"
        ? normalizeGoodreadsDate(
            (dateReadIdx >= 0 ? r[dateReadIdx] : "") ||
              (dateAddedIdx >= 0 ? r[dateAddedIdx] : "") ||
              ""
          )
        : null;

    const notes =
      reviewIdx >= 0
        ? (r[reviewIdx] || "")
            .replace(/<br\s*\/?>/gi, "\n")
            .replace(/<[^>]+>/g, "")
            .trim()
            .slice(0, 2000)
        : "";

    const isHebrewTitle = /[\u0590-\u05FF]/.test(title);
    results.push({
      title: title.slice(0, 250),
      author: author.slice(0, 200),
      genre: null,
      pages,
      englishTitle: isHebrewTitle ? null : title.slice(0, 250),
      englishAuthor: !isHebrewTitle && author ? author.slice(0, 200) : null,
      seriesName,
      seriesOrder,
      coverUrl: null,
      rating: status === "want_to_read" ? null : rating,
      status,
      notes,
      source: null,
      libbyId: null,
      finishedAt,
    });
  }

  return results;
}

/**
 * Parse a pasted free-text list of books (from WhatsApp, Notes, Excel) into BookWriteInput[].
 * Supports lines like:
 * - "שלוש קומות - אשכול נבו"
 * - "1. עוזרת הבית / פרידה מקפדן"
 * - "פרויקט הייל מרי (אנדי ויר)"
 * - "סיפור מצחיק"
 */
export function parseFreeTextBookList(
  text: string,
  defaultStatus: BookStatus = "read"
): BookWriteInput[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:\d+[.)]\s*|[-*•]\s*)/, "").trim())
    .filter((l) => l.length >= 2)
    .slice(0, 100);

  return lines.map((line) => {
    let title = line;
    let author = "";

    const dashMatch = line.match(/^(.+?)\s+[-–—/]\s+(.+)$/);
    const parenMatch = !dashMatch && line.match(/^(.+?)\s*\(([^()]{2,80})\)\s*$/);
    const byMatch = !dashMatch && !parenMatch && line.match(/^(.+?)\s+מאת\s+(.+)$/);

    if (dashMatch) {
      title = dashMatch[1].trim();
      author = dashMatch[2].trim();
    } else if (parenMatch) {
      title = parenMatch[1].trim();
      author = parenMatch[2].trim();
    } else if (byMatch) {
      title = byMatch[1].trim();
      author = byMatch[2].trim();
    }

    return {
      title: title.slice(0, 250),
      author: author.slice(0, 200),
      genre: null,
      pages: null,
      englishTitle: null,
      englishAuthor: null,
      seriesName: null,
      seriesOrder: null,
      coverUrl: null,
      rating: null,
      status: defaultStatus,
      notes: "",
      source: null,
      libbyId: null,
      finishedAt: null,
    };
  });
}
