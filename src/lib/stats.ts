import { normalizeSeriesName } from "@/lib/book-urls";
import type { Book, BookSource } from "@/types/book";

export const HEBREW_MONTHS_SHORT = [
  "ינו׳",
  "פבר׳",
  "מרץ",
  "אפר׳",
  "מאי",
  "יוני",
  "יולי",
  "אוג׳",
  "ספט׳",
  "אוק׳",
  "נוב׳",
  "דצמ׳",
] as const;

export interface GenreStat {
  genre: string;
  count: number;
  percentage: number;
  avgRating: number | null;
}

export interface AuthorStat {
  author: string;
  count: number;
  avgRating: number | null;
}

export interface SourceStat {
  source: BookSource;
  label: string;
  count: number;
  percentage: number;
}

export interface ReadingStats {
  availableYears: number[];
  selectedYear: number | "all";
  booksReadCount: number;
  currentlyReadingCount: number;
  wantToReadCount: number;
  totalPages: number;
  booksWithPagesCount: number;
  avgPages: number | null;
  avgRating: number | null;
  masterpiecesCount: number; // rating >= 9
  monthlyCounts: number[]; // length 12 (0 = Jan .. 11 = Dec)
  bestMonthIndex: number | null;
  bestMonthCount: number;
  genreBreakdown: GenreStat[];
  topAuthors: AuthorStat[];
  sourceBreakdown: SourceStat[];
  libbyCount: number;
  seriesCompletedCount: number;
  seriesActiveCount: number;
  topBooks: Book[];
  longestBook: Book | null;
}

const SOURCE_LABELS: Record<BookSource, string> = {
  evrit: "עברית",
  libby: "ליבי (הספרייה הדיגיטלית)",
  print: "ספר מודפס",
  other: "אחר",
};

export function getBookCompletionDate(book: Book): Date {
  if (book.finishedAt) {
    const parsed = new Date(`${book.finishedAt}T12:00:00`);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return book.createdAt instanceof Date ? book.createdAt : new Date();
}

export function computeReadingStats(
  books: Book[],
  selectedYear: number | "all",
  currentYear = new Date().getFullYear()
): ReadingStats {
  const readAll = books.filter((b) => b.status === "read");
  const currentlyReadingCount = books.filter(
    (b) => b.status === "reading"
  ).length;
  const wantToReadCount = books.filter(
    (b) => b.status === "want_to_read"
  ).length;

  // Collect all years with finished books + currentYear
  const yearSet = new Set<number>([currentYear]);
  for (const b of readAll) {
    yearSet.add(getBookCompletionDate(b).getFullYear());
  }
  const availableYears = [...yearSet].sort((a, b) => b - a);

  const scopedRead =
    selectedYear === "all"
      ? readAll
      : readAll.filter(
          (b) => getBookCompletionDate(b).getFullYear() === selectedYear
        );

  // Pages
  const booksWithPages = scopedRead.filter(
    (b) => typeof b.pages === "number" && b.pages > 0
  );
  const totalPages = booksWithPages.reduce((sum, b) => sum + (b.pages || 0), 0);
  const avgPages =
    booksWithPages.length > 0
      ? Math.round(totalPages / booksWithPages.length)
      : null;

  const longestBook =
    booksWithPages.length > 0
      ? [...booksWithPages].sort((a, b) => (b.pages || 0) - (a.pages || 0))[0]
      : null;

  // Ratings
  const ratedBooks = scopedRead.filter((b) => typeof b.rating === "number");
  const avgRating =
    ratedBooks.length > 0
      ? Number(
          (
            ratedBooks.reduce((sum, b) => sum + (b.rating || 0), 0) /
            ratedBooks.length
          ).toFixed(1)
        )
      : null;
  const masterpiecesCount = ratedBooks.filter(
    (b) => (b.rating || 0) >= 9
  ).length;

  // Monthly distribution
  const monthlyCounts = Array<number>(12).fill(0);
  for (const b of scopedRead) {
    const m = getBookCompletionDate(b).getMonth();
    if (m >= 0 && m < 12) monthlyCounts[m] += 1;
  }
  let bestMonthIndex: number | null = null;
  let bestMonthCount = 0;
  monthlyCounts.forEach((count, idx) => {
    if (count > bestMonthCount) {
      bestMonthCount = count;
      bestMonthIndex = idx;
    }
  });

  // Genre breakdown
  const genreMap = new Map<string, { count: number; ratings: number[] }>();
  for (const b of scopedRead) {
    const g = b.genre?.trim() || "ללא ז'אנר";
    const entry = genreMap.get(g) || { count: 0, ratings: [] };
    entry.count += 1;
    if (typeof b.rating === "number") entry.ratings.push(b.rating);
    genreMap.set(g, entry);
  }
  const genreBreakdown: GenreStat[] = [...genreMap.entries()]
    .map(([genre, data]) => ({
      genre,
      count: data.count,
      percentage:
        scopedRead.length > 0
          ? Math.round((data.count / scopedRead.length) * 100)
          : 0,
      avgRating:
        data.ratings.length > 0
          ? Number(
              (
                data.ratings.reduce((a, c) => a + c, 0) / data.ratings.length
              ).toFixed(1)
            )
          : null,
    }))
    .sort((a, b) => b.count - a.count);

  // Top authors
  const authorMap = new Map<string, { count: number; ratings: number[] }>();
  for (const b of scopedRead) {
    const author = b.author.trim();
    if (!author) continue;
    const entry = authorMap.get(author) || { count: 0, ratings: [] };
    entry.count += 1;
    if (typeof b.rating === "number") entry.ratings.push(b.rating);
    authorMap.set(author, entry);
  }
  const topAuthors: AuthorStat[] = [...authorMap.entries()]
    .map(([author, data]) => ({
      author,
      count: data.count,
      avgRating:
        data.ratings.length > 0
          ? Number(
              (
                data.ratings.reduce((a, c) => a + c, 0) / data.ratings.length
              ).toFixed(1)
            )
          : null,
    }))
    .sort((a, b) => b.count - a.count || (b.avgRating ?? 0) - (a.avgRating ?? 0))
    .slice(0, 5);

  // Sources (e-vrit / Libby / Print)
  const sourceMap = new Map<BookSource, number>();
  for (const b of scopedRead) {
    if (b.source) {
      sourceMap.set(b.source, (sourceMap.get(b.source) || 0) + 1);
    }
  }
  const totalSourced = [...sourceMap.values()].reduce((a, c) => a + c, 0);
  const sourceBreakdown: SourceStat[] = [...sourceMap.entries()]
    .map(([source, count]) => ({
      source,
      label: SOURCE_LABELS[source],
      count,
      percentage:
        totalSourced > 0 ? Math.round((count / totalSourced) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count);

  const libbyCount = sourceMap.get("libby") || 0;

  // Series progress (active vs completed across library)
  const seriesMap = new Map<string, Book[]>();
  for (const b of books) {
    const key = normalizeSeriesName(b.seriesName);
    if (!key) continue;
    const arr = seriesMap.get(key) || [];
    arr.push(b);
    seriesMap.set(key, arr);
  }
  let seriesCompletedCount = 0;
  let seriesActiveCount = 0;
  for (const items of seriesMap.values()) {
    if (items.length < 2) continue;
    const readCount = items.filter((b) => b.status === "read").length;
    const hasUnread = items.some(
      (b) => b.status === "reading" || b.status === "want_to_read"
    );
    if (readCount >= 2 && !hasUnread) seriesCompletedCount++;
    else if (readCount > 0 || items.some((b) => b.status === "reading")) {
      seriesActiveCount++;
    }
  }

  // Top rated books
  const topBooks = [...ratedBooks]
    .sort((a, b) => (b.rating || 0) - (a.rating || 0))
    .slice(0, 5);

  return {
    availableYears,
    selectedYear,
    booksReadCount: scopedRead.length,
    currentlyReadingCount,
    wantToReadCount,
    totalPages,
    booksWithPagesCount: booksWithPages.length,
    avgPages,
    avgRating,
    masterpiecesCount,
    monthlyCounts,
    bestMonthIndex,
    bestMonthCount,
    genreBreakdown,
    topAuthors,
    sourceBreakdown,
    libbyCount,
    seriesCompletedCount,
    seriesActiveCount,
    topBooks,
    longestBook,
  };
}
