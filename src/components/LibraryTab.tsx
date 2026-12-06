"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Layers,
  LayoutList,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Tag,
  Upload,
  X,
} from "lucide-react";
import { BookCover } from "@/components/BookCover";
import {
  buildEvritSearchUrl,
  buildGoodreadsUrl,
  buildLibbyDirectUrl,
  buildLibbySearchUrl,
  normalizeSeriesName,
} from "@/lib/book-urls";
import type { Book, BookStatus } from "@/types/book";

interface LibraryTabProps {
  books: Book[];
  loading: boolean;
  loadError?: string | null;
  libbyLibraryKey?: string;
  onRetryLoad?: () => void;
  onOpenAdd: () => void;
  onOpenImport?: () => void;
  onEditBook: (book: Book) => void;
  onQuickStatusChange?: (book: Book, nextStatus: BookStatus) => Promise<void>;
  onFillSeriesCovers?: (books: Book[]) => Promise<void>;
  onBulkEnrichBooks?: (books: Book[]) => Promise<void>;
  onGoToRecommend: () => void;
}

const SOURCE_LABELS: Record<string, { text: string; className: string }> = {
  evrit: { text: "עברית", className: "bg-[#2F4B8C]/10 text-[#2F4B8C]" },
  libby: { text: "ליבי", className: "bg-[#285D4D]/10 text-[#285D4D]" },
  print: { text: "מודפס", className: "bg-[#8C5B32]/10 text-[#8C5B32]" },
  other: { text: "אחר", className: "bg-[#6C6259]/10 text-[#6C6259]" },
};

const STATUS_LABELS: Record<BookStatus, string> = {
  read: "קראתי",
  reading: "קריאה עכשיו",
  want_to_read: "רוצה לקרוא",
  dnf: "נטשתי",
};

type DisplayEntry =
  | { kind: "single"; book: Book }
  | {
      kind: "series";
      key: string;
      seriesName: string;
      author: string;
      books: Book[];
      totalInSeries: number;
      readCount: number;
      avgRating: number | null;
      nextUnread: Book | null;
    };

export function LibraryTab({
  books,
  loading,
  loadError,
  libbyLibraryKey = "telaviv",
  onRetryLoad,
  onOpenAdd,
  onOpenImport,
  onEditBook,
  onQuickStatusChange,
  onFillSeriesCovers,
  onBulkEnrichBooks,
  onGoToRecommend,
}: LibraryTabProps) {
  const [statusFilter, setStatusFilter] = useState<BookStatus | "all">("all");
  const [genreFilter, setGenreFilter] = useState<string>("all");
  const [searchText, setSearchText] = useState("");
  const [sortBy, setSortBy] = useState<"recent" | "rating" | "title">("recent");
  const [groupSeries, setGroupSeries] = useState(true);
  const [expandedSeries, setExpandedSeries] = useState<Set<string>>(new Set());
  const [fillingSeriesKey, setFillingSeriesKey] = useState<string | null>(null);
  const [updatingBookId, setUpdatingBookId] = useState<string | null>(null);
  const [bulkEnriching, setBulkEnriching] = useState(false);
  const [enrichBannerDismissed, setEnrichBannerDismissed] = useState(false);

  const incompleteBooks = useMemo(
    () => books.filter((b) => !b.coverUrl || !b.genre),
    [books]
  );

  const stats = useMemo(() => {
    const readBooks = books.filter((b) => b.status === "read");
    const rated = readBooks.filter((b) => b.rating !== null);
    const avg =
      rated.length > 0
        ? (
            rated.reduce((sum, b) => sum + (b.rating || 0), 0) / rated.length
          ).toFixed(1)
        : "—";
    const wantCount = books.filter((b) => b.status === "want_to_read").length;
    return { readCount: readBooks.length, avg, wantCount };
  }, [books]);

  const availableGenres = useMemo(() => {
    const counts = new Map<string, number>();
    for (const b of books) {
      if (b.genre) {
        counts.set(b.genre, (counts.get(b.genre) || 0) + 1);
      }
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [books]);

  const filteredBooks = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const list = books.filter((b) => {
      if (statusFilter !== "all" && b.status !== statusFilter) return false;
      if (genreFilter !== "all" && b.genre !== genreFilter) return false;
      if (!q) return true;
      return (
        b.title.toLowerCase().includes(q) ||
        b.author.toLowerCase().includes(q) ||
        (b.genre || "").toLowerCase().includes(q) ||
        (b.seriesName || "").toLowerCase().includes(q) ||
        b.notes.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === "rating") {
        return (b.rating ?? -1) - (a.rating ?? -1);
      }
      if (sortBy === "title") {
        return a.title.localeCompare(b.title, "he");
      }
      const timeDiff = b.updatedAt.getTime() - a.updatedAt.getTime();
      if (timeDiff !== 0) return timeDiff;
      return (a.seriesOrder ?? 999) - (b.seriesOrder ?? 999);
    });
  }, [books, statusFilter, genreFilter, searchText, sortBy]);

  // Build display entries: optionally group multi-book series into collapsible stacks
  const displayEntries = useMemo<DisplayEntry[]>(() => {
    const shouldGroup = groupSeries && !searchText.trim();
    if (!shouldGroup) {
      return filteredBooks.map((book) => ({ kind: "single", book }));
    }

    // Track full unfiltered series counts so filtering by "read" never falsely shows 100%!
    const fullSeriesMap = new Map<string, Book[]>();
    for (const b of books) {
      if (b.seriesName?.trim()) {
        const key = normalizeSeriesName(b.seriesName);
        if (key) {
          const arr = fullSeriesMap.get(key) || [];
          arr.push(b);
          fullSeriesMap.set(key, arr);
        }
      }
    }

    const seriesBuckets = new Map<string, Book[]>();
    for (const b of filteredBooks) {
      if (b.seriesName?.trim()) {
        const key = normalizeSeriesName(b.seriesName);
        if (key) {
          const arr = seriesBuckets.get(key) || [];
          arr.push(b);
          seriesBuckets.set(key, arr);
        }
      }
    }

    const entries: DisplayEntry[] = [];
    const emittedSeries = new Set<string>();

    for (const b of filteredBooks) {
      const key = b.seriesName?.trim() ? normalizeSeriesName(b.seriesName) : "";
      const bucket = key ? seriesBuckets.get(key) : undefined;

      if (bucket && bucket.length >= 2) {
        if (emittedSeries.has(key)) continue;
        emittedSeries.add(key);

        const ordered = [...bucket].sort(
          (x, y) =>
            (x.seriesOrder ?? 999) - (y.seriesOrder ?? 999) ||
            x.title.localeCompare(y.title, "he")
        );
        const fullOrdered = [...(fullSeriesMap.get(key) || ordered)].sort(
          (x, y) =>
            (x.seriesOrder ?? 999) - (y.seriesOrder ?? 999) ||
            x.title.localeCompare(y.title, "he")
        );
        const readInSeries = fullOrdered.filter((x) => x.status === "read");
        const ratedInSeries = readInSeries.filter((x) => x.rating !== null);
        const avgRating =
          ratedInSeries.length > 0
            ? Number(
                (
                  ratedInSeries.reduce((s, x) => s + (x.rating || 0), 0) /
                  ratedInSeries.length
                ).toFixed(1)
              )
            : null;
        const nextUnread =
          fullOrdered.find((x) => x.status === "reading") ||
          fullOrdered.find((x) => x.status === "want_to_read") ||
          null;

        entries.push({
          kind: "series",
          key,
          seriesName: ordered[0].seriesName || "",
          author: ordered.find((x) => x.author)?.author || "",
          books: ordered,
          totalInSeries: fullOrdered.length,
          readCount: readInSeries.length,
          avgRating,
          nextUnread,
        });
      } else {
        entries.push({ kind: "single", book: b });
      }
    }

    return entries;
  }, [books, filteredBooks, groupSeries, searchText]);

  const hasAnySeries = useMemo(
    () => books.some((b) => Boolean(b.seriesName)),
    [books]
  );

  const toggleSeriesExpand = (key: string) => {
    setExpandedSeries((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const renderSingleBookCard = (book: Book) => {
    const srcBadge = book.source ? SOURCE_LABELS[book.source] : null;
    const evritUrl = buildEvritSearchUrl(book.title, book.author);
    const libbyUrl = book.libbyId
      ? buildLibbyDirectUrl(book.libbyId, libbyLibraryKey)
      : buildLibbySearchUrl(book.title, libbyLibraryKey);
    const goodreadsUrl = buildGoodreadsUrl(
      book.title,
      book.author,
      book.englishTitle,
      book.englishAuthor
    );

    return (
      <div
        key={book.id}
        onClick={() => onEditBook(book)}
        className="bg-white rounded-2xl p-3.5 border border-[#EAE1D4] flex gap-3.5 transition-all cursor-pointer hover:border-[#D4C5B2] active:scale-[0.99]"
      >
        <BookCover
          title={book.title}
          author={book.author}
          coverUrl={book.coverUrl}
          size="md"
        />

        <div className="flex-1 min-w-0 flex flex-col justify-between">
          <div>
            {book.seriesName && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setSearchText(book.seriesName || "");
                }}
                className="text-[11px] font-semibold text-[#B85038] hover:underline truncate mb-0.5 max-w-full text-right block"
                title={`סינון לפי סדרת ${book.seriesName}`}
              >
                {book.seriesName}
                {book.seriesOrder ? ` · ספר ${book.seriesOrder}` : ""}
              </button>
            )}

            <div className="flex items-start justify-between gap-2">
              <h3 className="font-serif-he text-base font-bold text-[#231F1D] leading-snug line-clamp-2">
                {book.title}
              </h3>
              {book.rating !== null && (
                <span
                  className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-bold ${
                    book.rating >= 8
                      ? "bg-[#D98A2B]/15 text-[#9A5D12]"
                      : book.rating >= 6
                      ? "bg-[#F4EFE7] text-[#524942]"
                      : "bg-stone-100 text-stone-500"
                  }`}
                >
                  <Star className="w-3 h-3 fill-current" />
                  {book.rating}
                </span>
              )}
            </div>

            {book.author && (
              <p className="text-xs text-[#6C6259] truncate mt-0.5">
                {book.author}
              </p>
            )}

            {book.notes && (
              <p className="text-xs text-[#524942] mt-1.5 line-clamp-2 bg-[#FAF7F2] px-2.5 py-1.5 rounded-lg">
                &ldquo;{book.notes}&rdquo;
              </p>
            )}
          </div>

          <div className="mt-2 space-y-2">
            <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-[#6C6259]">
              <span
                className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                  book.status === "dnf"
                    ? "bg-amber-50 text-amber-800 border border-amber-200"
                    : "bg-[#F4EFE7] text-[#524942]"
                }`}
              >
                {STATUS_LABELS[book.status]}
              </span>
              {book.genre && (
                <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#B85038]/10 text-[#973D28]">
                  {book.genre}
                </span>
              )}
              {(book.pages || srcBadge) && (
                <span className="text-[11px] text-[#6C6259]">
                  {[book.pages ? `${book.pages} עמ׳` : null, srcBadge?.text || null]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              )}
            </div>

            <div
              className="flex items-center justify-between gap-1.5 pt-2 border-t border-[#F4EFE7] flex-wrap"
              onClick={(e) => e.stopPropagation()}
            >
              <div>
                {onQuickStatusChange &&
                  (book.status === "want_to_read" || book.status === "reading") && (
                    <button
                      type="button"
                      disabled={updatingBookId === book.id}
                      onClick={async () => {
                        setUpdatingBookId(book.id);
                        try {
                          await onQuickStatusChange(
                            book,
                            book.status === "want_to_read" ? "reading" : "read"
                          );
                        } finally {
                          setUpdatingBookId(null);
                        }
                      }}
                      className={`min-h-[32px] text-[11px] font-semibold px-2.5 py-1 rounded-lg inline-flex items-center gap-1 transition-colors disabled:opacity-60 ${
                        book.status === "want_to_read"
                          ? "bg-[#B85038]/12 hover:bg-[#B85038]/20 text-[#973D28]"
                          : "bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200"
                      }`}
                    >
                      {updatingBookId === book.id ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : book.status === "want_to_read" ? (
                        <>
                          <BookOpen className="w-3 h-3" />
                          התחלתי לקרוא
                        </>
                      ) : (
                        <>
                          <Check className="w-3 h-3" />
                          סיימתי
                        </>
                      )}
                    </button>
                  )}
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                {book.status === "want_to_read" && (
                  <>
                    <a
                      href={evritUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[32px] text-[11px] font-semibold text-[#2F4B8C] bg-[#2F4B8C]/10 px-2.5 py-1 rounded-lg inline-flex items-center gap-1"
                    >
                      עברית
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <a
                      href={libbyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[32px] text-[11px] font-semibold text-[#285D4D] bg-[#285D4D]/10 px-2.5 py-1 rounded-lg inline-flex items-center gap-1"
                    >
                      ליבי
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </>
                )}
                <a
                  href={goodreadsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="צפייה ב-Goodreads"
                  className="min-h-[32px] text-[11px] font-semibold text-[#5B442A] bg-[#F4EFE7] hover:bg-[#EAE1D4] px-2.5 py-1 rounded-lg inline-flex items-center gap-1 transition-colors"
                >
                  Goodreads
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {loadError && (
        <div className="bg-red-50 border border-red-200 text-red-800 rounded-2xl p-3.5 text-xs flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {loadError}
          </span>
          {onRetryLoad && (
            <button
              type="button"
              onClick={onRetryLoad}
              className="px-3 py-1.5 rounded-xl bg-red-600 text-white font-semibold inline-flex items-center gap-1 shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              רענון
            </button>
          )}
        </div>
      )}

      {/* Compact Clickable Stats Row */}
      <div className="grid grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={() =>
            setStatusFilter(statusFilter === "read" ? "all" : "read")
          }
          className={`bg-white rounded-2xl p-3 border text-center transition-colors ${
            statusFilter === "read"
              ? "border-[#B85038] ring-1 ring-[#B85038]/20"
              : "border-[#EAE1D4]"
          }`}
        >
          <p className="text-xl font-bold text-[#231F1D]">{stats.readCount}</p>
          <p className="text-[11px] text-[#6C6259]">נקראו</p>
        </button>
        <div className="bg-white rounded-2xl p-3 border border-[#EAE1D4] text-center">
          <p className="text-xl font-bold text-[#D98A2B] flex items-center justify-center gap-1">
            {stats.avg}
            {stats.avg !== "—" && (
              <Star className="w-4 h-4 fill-[#D98A2B] text-[#D98A2B]" />
            )}
          </p>
          <p className="text-[11px] text-[#6C6259]">ציון ממוצע</p>
        </div>
        <button
          type="button"
          onClick={() =>
            setStatusFilter(
              statusFilter === "want_to_read" ? "all" : "want_to_read"
            )
          }
          className={`bg-white rounded-2xl p-3 border text-center transition-colors ${
            statusFilter === "want_to_read"
              ? "border-[#B85038] ring-1 ring-[#B85038]/20"
              : "border-[#EAE1D4]"
          }`}
        >
          <p className="text-xl font-bold text-[#B85038]">{stats.wantCount}</p>
          <p className="text-[11px] text-[#6C6259]">רוצה לקרוא</p>
        </button>
      </div>

      {/* Optional Bulk Enrichment Banner (especially helpful right after Goodreads/list import) */}
      {onBulkEnrichBooks &&
        !loading &&
        !enrichBannerDismissed &&
        incompleteBooks.length >= 2 && (
          <div className="bg-white rounded-2xl p-3 border border-[#EAE1D4] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <div className="flex items-start justify-between gap-2 min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="w-4 h-4 text-[#B85038] shrink-0" />
                <p className="text-xs text-[#3B332E]">
                  ל-<strong>{incompleteBooks.length}</strong> ספרים חסרה כריכה או ז&apos;אנר — אפשר להשלים אוטומטית.
                </p>
              </div>
              <button
                type="button"
                aria-label="הסתרת הודעה"
                onClick={() => setEnrichBannerDismissed(true)}
                className="p-1 text-[#9B8F82] hover:text-[#231F1D] shrink-0 sm:hidden"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={bulkEnriching}
                onClick={async () => {
                  setBulkEnriching(true);
                  try {
                    await onBulkEnrichBooks(incompleteBooks.slice(0, 10));
                  } finally {
                    setBulkEnriching(false);
                  }
                }}
                className="w-full sm:w-auto h-9 px-3 rounded-xl bg-[#B85038]/12 hover:bg-[#B85038]/20 text-[#973D28] text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
              >
                {bulkEnriching ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    משלים פרטים...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    השלמה אוטומטית ({Math.min(10, incompleteBooks.length)})
                  </>
                )}
              </button>
              <button
                type="button"
                aria-label="הסתרת הודעה"
                onClick={() => setEnrichBannerDismissed(true)}
                className="hidden sm:flex p-1.5 text-[#9B8F82] hover:text-[#231F1D]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

      {/* Filter & Search Bar */}
      <div className="space-y-2.5">
        {/* Status pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {(
            [
              ["all", `הכל (${books.length})`],
              ["read", "קראתי"],
              ["reading", "קריאה עכשיו"],
              ["want_to_read", "רוצה לקרוא"],
              ["dnf", "נטשתי"],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setStatusFilter(val)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors ${
                statusFilter === val
                  ? "bg-[#B85038] text-white shadow-xs"
                  : "bg-white text-[#524942] border border-[#EAE1D4]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Genre filter pills */}
        {availableGenres.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            <Tag className="w-3.5 h-3.5 text-[#9B8F82] shrink-0" />
            <button
              type="button"
              onClick={() => setGenreFilter("all")}
              className={`px-3 py-1 rounded-full text-[11px] font-medium whitespace-nowrap transition-colors ${
                genreFilter === "all"
                  ? "bg-[#231F1D] text-white"
                  : "bg-white text-[#524942] border border-[#EAE1D4]"
              }`}
            >
              כל הז&apos;אנרים
            </button>
            {availableGenres.map(([genreName, count]) => (
              <button
                key={genreName}
                type="button"
                onClick={() =>
                  setGenreFilter(genreFilter === genreName ? "all" : genreName)
                }
                className={`px-3 py-1 rounded-full text-[11px] font-medium whitespace-nowrap transition-colors ${
                  genreFilter === genreName
                    ? "bg-[#231F1D] text-white"
                    : "bg-white text-[#524942] border border-[#EAE1D4]"
                }`}
              >
                {genreName} ({count})
              </button>
            ))}
          </div>
        )}

        <div className="flex gap-2">
          <div className="relative flex-1">
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="חיפוש בספרייה לפי ספר, סדרה, מחבר או ז'אנר..."
              className="w-full h-10 pr-9 pl-8 rounded-xl bg-white border border-[#EAE1D4] focus:border-[#B85038] outline-none text-[16px] sm:text-xs"
            />
            <Search className="w-4 h-4 text-[#9B8F82] absolute right-3 top-3" />
            {searchText && (
              <button
                type="button"
                onClick={() => setSearchText("")}
                aria-label="ניקוי חיפוש"
                className="p-1 text-[#9B8F82] hover:text-[#231F1D] absolute left-2 top-2"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {hasAnySeries && (
            <button
              type="button"
              onClick={() => setGroupSeries((prev) => !prev)}
              title={groupSeries ? "תצוגת רשימה שטוחה" : "קיבוץ לפי סדרות"}
              aria-label={groupSeries ? "תצוגת רשימה שטוחה" : "קיבוץ לפי סדרות"}
              className={`h-10 px-2.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1 shrink-0 transition-colors ${
                groupSeries
                  ? "bg-[#231F1D] text-white border-[#231F1D]"
                  : "bg-white text-[#524942] border-[#EAE1D4]"
              }`}
            >
              {groupSeries ? (
                <Layers className="w-3.5 h-3.5" />
              ) : (
                <LayoutList className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">
                {groupSeries ? "סדרות" : "רשימה"}
              </span>
            </button>
          )}

          <select
            value={sortBy}
            onChange={(e) =>
              setSortBy(e.target.value as "recent" | "rating" | "title")
            }
            aria-label="מיון"
            className="h-10 px-2.5 rounded-xl bg-white border border-[#EAE1D4] text-[16px] sm:text-xs text-[#524942] outline-none"
          >
            <option value="recent">אחרונים</option>
            <option value="rating">לפי ציון</option>
            <option value="title">א–ת</option>
          </select>
        </div>
      </div>

      {/* Book & Series Stack List */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-28 rounded-2xl bg-white/70 border border-[#EAE1D4] animate-pulse"
            />
          ))}
        </div>
      ) : loadError && books.length === 0 ? null : displayEntries.length === 0 ? (
        <div className="bg-white rounded-3xl border border-[#EAE1D4] p-8 text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-[#FAF7F2] border border-[#EAE1D4] mx-auto flex items-center justify-center text-[#B85038]">
            <BookOpen className="w-7 h-7" />
          </div>
          <div>
            <p className="font-serif-he text-lg font-bold text-[#231F1D]">
              {books.length === 0
                ? "הספרייה עדיין ריקה"
                : "לא נמצאו ספרים בסינון הזה"}
            </p>
            <p className="text-xs text-[#6C6259] mt-1">
              {books.length === 0
                ? "הוספת כמה ספרים (או סדרה שלמה!) עם ציון 1–10 תעזור ל-AI ללמוד את הטעם שלך."
                : "אפשר לשנות את הסינון או מילת החיפוש."}
            </p>
          </div>
          {books.length === 0 && (
            <div className="flex flex-wrap justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={onOpenAdd}
                className="px-4 py-2.5 rounded-xl bg-[#B85038] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm"
              >
                <Plus className="w-4 h-4" />
                הוספת ספר או סדרה
              </button>
              <button
                type="button"
                onClick={onGoToRecommend}
                className="px-4 py-2.5 rounded-xl bg-[#FAF7F2] text-[#231F1D] border border-[#EAE1D4] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Sparkles className="w-4 h-4 text-[#D98A2B]" />
                קבלת המלצות AI
              </button>
              {onOpenImport && (
                <button
                  type="button"
                  onClick={onOpenImport}
                  className="px-4 py-2.5 rounded-xl bg-white text-[#524942] border border-[#DED3C3] text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Upload className="w-4 h-4 text-[#B85038]" />
                  ייבוא מ-Goodreads או רשימה
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {displayEntries.map((entry) => {
            if (entry.kind === "single") {
              return renderSingleBookCard(entry.book);
            }

            const isOpen = expandedSeries.has(entry.key);
            const coverBook = entry.nextUnread || entry.books[0];
            const progressPct = Math.round(
              (entry.readCount / Math.max(1, entry.totalInSeries)) * 100
            );

            return (
              <div
                key={`series-${entry.key}`}
                className="bg-white rounded-2xl border border-[#DFD2C0] shadow-[0_3px_0_-1px_#FAF7F2,0_4px_0_-1px_#DED3C3] overflow-hidden"
              >
                {/* Collapsed Series Stack Header */}
                <button
                  type="button"
                  onClick={() => toggleSeriesExpand(entry.key)}
                  className="w-full p-3.5 flex items-center gap-3.5 text-right hover:bg-[#FAF7F2]/60 transition-colors"
                >
                  <BookCover
                    title={entry.seriesName}
                    author={entry.author}
                    coverUrl={coverBook?.coverUrl}
                    size="md"
                  />
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#B85038]/12 text-[#B85038] inline-flex items-center gap-1">
                        <Layers className="w-3 h-3" />
                        סדרה · {entry.books.length} ספרים
                      </span>
                      {entry.avgRating !== null && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-bold bg-[#D98A2B]/15 text-[#9A5D12]">
                          <Star className="w-3 h-3 fill-current" />
                          {entry.avgRating}
                        </span>
                      )}
                    </div>

                    <h3 className="font-serif-he text-base font-bold text-[#231F1D] truncate">
                      {entry.seriesName}
                    </h3>
                    {entry.author && (
                      <p className="text-xs text-[#6C6259] truncate">
                        {entry.author}
                      </p>
                    )}

                    {/* Progress Bar */}
                    <div className="space-y-1 pt-0.5">
                      <div className="flex items-center justify-between text-[11px] text-[#6C6259]">
                        <span>
                          {entry.readCount}/{entry.totalInSeries} נקראו
                        </span>
                        {entry.nextUnread && (
                          <span className="truncate max-w-[60%] text-[#285D4D] font-medium">
                            הבא: #{entry.nextUnread.seriesOrder || "?"}{" "}
                            {entry.nextUnread.title}
                          </span>
                        )}
                      </div>
                      <div className="h-1.5 rounded-full bg-[#F1E9DD] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#B85038]"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="text-[#9B8F82] shrink-0">
                    {isOpen ? (
                      <ChevronUp className="w-5 h-5" />
                    ) : (
                      <ChevronDown className="w-5 h-5" />
                    )}
                  </div>
                </button>

                {/* Expanded Chronological Volumes */}
                {isOpen && (
                  <div className="border-t border-[#EFE6D8] bg-[#FAF7F2]/50 divide-y divide-[#EFE6D8]">
                    {onFillSeriesCovers &&
                      entry.books.some((b) => !b.coverUrl) && (
                        <div className="px-3.5 py-2 bg-[#FAF7F2] flex items-center justify-between gap-2">
                          <span className="text-[11px] text-[#6C6259]">
                            חסרות{" "}
                            {entry.books.filter((b) => !b.coverUrl).length} כריכות
                            בסדרה
                          </span>
                          <button
                            type="button"
                            disabled={fillingSeriesKey !== null}
                            onClick={async () => {
                              setFillingSeriesKey(entry.key);
                              try {
                                await onFillSeriesCovers(entry.books);
                              } finally {
                                setFillingSeriesKey(null);
                              }
                            }}
                            className="h-8 px-3 rounded-xl bg-[#B85038]/12 hover:bg-[#B85038]/20 text-[#973D28] text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
                          >
                            {fillingSeriesKey === entry.key ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                משלים כריכות...
                              </>
                            ) : (
                              <>
                                <Sparkles className="w-3.5 h-3.5" />
                                השלמת כריכות לסדרה
                              </>
                            )}
                          </button>
                        </div>
                      )}
                    {entry.books.map((vol) => {
                      const grUrl = buildGoodreadsUrl(
                        vol.title,
                        vol.author,
                        vol.englishTitle,
                        vol.englishAuthor
                      );
                      const volEvritUrl = buildEvritSearchUrl(vol.title, vol.author);
                      const volLibbyUrl = vol.libbyId
                        ? buildLibbyDirectUrl(vol.libbyId, libbyLibraryKey)
                        : buildLibbySearchUrl(vol.title, libbyLibraryKey);
                      return (
                        <div
                          key={vol.id}
                          onClick={() => onEditBook(vol)}
                          className="px-3.5 py-2.5 flex items-center gap-2.5 cursor-pointer hover:bg-white/80"
                        >
                          <span className="w-6 text-center text-xs font-bold text-[#B85038] shrink-0">
                            #{vol.seriesOrder || "·"}
                          </span>
                          <BookCover
                            title={vol.title}
                            author={vol.author}
                            coverUrl={vol.coverUrl}
                            size="xs"
                          />
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold text-[#231F1D] truncate">
                              {vol.title}
                            </p>
                            <div className="flex items-center gap-1.5 text-[10px] text-[#6C6259] mt-0.5 flex-wrap">
                              <span>{STATUS_LABELS[vol.status]}</span>
                              {vol.pages && <span>· {vol.pages} עמ׳</span>}
                            </div>
                            {(vol.status === "want_to_read" ||
                              vol.status === "reading") && (
                              <div
                                className="flex items-center gap-1.5 mt-1.5 flex-wrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {onQuickStatusChange && (
                                  <button
                                    type="button"
                                    disabled={updatingBookId === vol.id}
                                    onClick={async () => {
                                      setUpdatingBookId(vol.id);
                                      try {
                                        await onQuickStatusChange(
                                          vol,
                                          vol.status === "want_to_read"
                                            ? "reading"
                                            : "read"
                                        );
                                      } finally {
                                        setUpdatingBookId(null);
                                      }
                                    }}
                                    className={`min-h-[32px] text-[11px] font-semibold px-2.5 py-1 rounded-lg inline-flex items-center gap-1 transition-colors disabled:opacity-60 ${
                                      vol.status === "want_to_read"
                                        ? "bg-[#B85038]/12 hover:bg-[#B85038]/20 text-[#973D28]"
                                        : "bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200"
                                    }`}
                                  >
                                    {updatingBookId === vol.id ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : vol.status === "want_to_read" ? (
                                      <>
                                        <BookOpen className="w-3 h-3" />
                                        התחלתי
                                      </>
                                    ) : (
                                      <>
                                        <Check className="w-3 h-3" />
                                        סיימתי
                                      </>
                                    )}
                                  </button>
                                )}
                                {vol.status === "want_to_read" && (
                                  <>
                                    <a
                                      href={volEvritUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="min-h-[32px] text-[11px] font-semibold text-[#2F4B8C] bg-[#2F4B8C]/10 px-2.5 py-1 rounded-lg inline-flex items-center gap-1"
                                    >
                                      עברית
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                    <a
                                      href={volLibbyUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="min-h-[32px] text-[11px] font-semibold text-[#285D4D] bg-[#285D4D]/10 px-2.5 py-1 rounded-lg inline-flex items-center gap-1"
                                    >
                                      ליבי
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                  </>
                                )}
                              </div>
                            )}
                          </div>

                          <div
                            className="flex items-center gap-1.5 shrink-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {vol.rating !== null && (
                              <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-lg text-xs font-bold bg-[#D98A2B]/15 text-[#9A5D12]">
                                <Star className="w-3 h-3 fill-current" />
                                {vol.rating}
                              </span>
                            )}
                            <a
                              href={grUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Goodreads"
                              aria-label="צפייה ב-Goodreads"
                              className="h-8 w-8 rounded-lg bg-[#F4EFE7] hover:bg-[#EAE1D4] text-[#5B442A] inline-flex items-center justify-center"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
