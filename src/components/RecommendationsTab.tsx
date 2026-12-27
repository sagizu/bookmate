"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookmarkCheck,
  BookmarkPlus,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  History,
  Layers,
  Loader2,
  Sparkles,
  ThumbsDown,
  Trash2,
  RefreshCw,
  X,
} from "lucide-react";
import { BookCover } from "@/components/BookCover";
import {
  buildGoodreadsUrl,
  isBookAlreadyInLibrary,
  normalizeHebrew,
  normalizeSeriesName,
} from "@/lib/book-urls";
import {
  appendRecHistory,
  clearRecHistory,
  getHistoryGenreCounts,
  loadRecHistory,
  removeRecHistoryItem,
  type RecommendationHistoryEntry,
} from "@/lib/rec-history";
import {
  MOOD_OPTIONS,
  type Book,
  type DismissedRecommendation,
  type MoodOption,
  type RecommendMode,
  type RecommendationItem,
} from "@/types/book";

interface RecommendationsTabProps {
  userId?: string;
  books: Book[];
  dismissed: DismissedRecommendation[];
  libbyLibraryKey?: string;
  getIdToken: () => Promise<string>;
  onSaveWantToRead: (item: RecommendationItem) => Promise<void>;
  onMarkAlreadyRead?: (item: RecommendationItem) => Promise<void>;
  onStartReadingBook?: (book: Book) => Promise<void>;
  onDismissItem: (item: RecommendationItem) => Promise<void>;
}

export function RecommendationsTab({
  userId = "guest",
  books,
  dismissed,
  libbyLibraryKey = "telaviv",
  getIdToken,
  onSaveWantToRead,
  onMarkAlreadyRead,
  onStartReadingBook,
  onDismissItem,
}: RecommendationsTabProps) {
  const [mode, setMode] = useState<RecommendMode>("discover");
  const [viewMode, setViewMode] = useState<"discover" | "tbr" | "history">(
    "discover"
  );
  const [historyEntries, setHistoryEntries] = useState<
    RecommendationHistoryEntry[]
  >([]);
  const [historyGenreFilter, setHistoryGenreFilter] = useState<string>("all");
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [selectedMood, setSelectedMood] = useState<MoodOption>(MOOD_OPTIONS[0]);
  const [customNote, setCustomNote] = useState("");
  const [onlyLibbyAvailable, setOnlyLibbyAvailable] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recommendations, setRecommendations] = useState<RecommendationItem[]>(
    []
  );
  const [lastResultMode, setLastResultMode] = useState<RecommendMode>("discover");
  const [modelUsed, setModelUsed] = useState<string | null>(null);
  const [savedTitles, setSavedTitles] = useState<Set<string>>(new Set());
  const [savingTitle, setSavingTitle] = useState<string | null>(null);
  const resultsRef = useRef<HTMLDivElement | null>(null);
  const sessionSeenRef = useRef<string[]>([]);

  useEffect(() => {
    setHistoryEntries(loadRecHistory(userId));
    setHistoryGenreFilter("all");
    setConfirmClearHistory(false);
  }, [userId]);

  const historyGenreCounts = useMemo(
    () => getHistoryGenreCounts(historyEntries),
    [historyEntries]
  );

  const filteredHistory = useMemo(
    () =>
      historyGenreFilter === "all"
        ? historyEntries
        : historyEntries.filter(
            (e) => (e.genre || "אחר").trim() === historyGenreFilter
          ),
    [historyEntries, historyGenreFilter]
  );

  const wantToReadBooks = useMemo(
    () => books.filter((b) => b.status === "want_to_read"),
    [books]
  );

  const openLovedSeries = useMemo(() => {
    const bySeries = new Map<string, { displayName: string; books: Book[] }>();
    for (const b of books) {
      if (!b.seriesName?.trim()) continue;
      const key = normalizeSeriesName(b.seriesName);
      if (!key) continue;
      const entry = bySeries.get(key) || {
        displayName: b.seriesName.trim(),
        books: [],
      };
      entry.books.push(b);
      bySeries.set(key, entry);
    }
    const open: Array<{ seriesName: string; nextOrder: number }> = [];
    for (const info of bySeries.values()) {
      if (info.books.some((b) => b.status === "dnf")) continue;
      const read = info.books.filter((b) => b.status === "read");
      const ordered = read.filter(
        (b): b is Book & { seriesOrder: number } =>
          typeof b.seriesOrder === "number" && b.seriesOrder >= 1
      );
      if (ordered.length === 0) continue;
      const latest = ordered.reduce((best, cur) =>
        cur.seriesOrder > best.seriesOrder ? cur : best
      );
      if (latest.rating !== null && latest.rating <= 6) continue;
      const ratings = read
        .map((b) => b.rating)
        .filter((r): r is number => typeof r === "number");
      const maxRating = ratings.length > 0 ? Math.max(...ratings) : 0;
      if (maxRating < 9) continue;
      const nextOrder = latest.seriesOrder + 1;
      if (!info.books.some((b) => b.seriesOrder === nextOrder)) {
        open.push({ seriesName: info.displayName, nextOrder });
      }
    }
    return open.slice(0, 2);
  }, [books]);

  const ratedCount = books.filter(
    (b) => b.status === "read" && b.rating !== null
  ).length;

  const topGenres = (() => {
    const counts = new Map<string, number>();
    for (const b of books) {
      if (b.status === "read" && (b.rating ?? 0) >= 7 && b.genre) {
        counts.set(b.genre, (counts.get(b.genre) || 0) + 1);
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([g]) => g);
  })();

  const topLovedBooks = books
    .filter((b) => b.status === "read" && (b.rating ?? 0) >= 9)
    .sort((a, b) => (b.finishedAt || "").localeCompare(a.finishedAt || ""))
    .slice(0, 3);

  const handleRecommend = async (
    moodOverride?: MoodOption,
    isRefresh = false,
    modeOverride?: RecommendMode,
    customNoteOverride?: string
  ) => {
    const mood = moodOverride || selectedMood;
    const activeMode = modeOverride ?? mode;
    const noteToUse = customNoteOverride ?? customNote;
    if (moodOverride) {
      setSelectedMood(moodOverride);
      sessionSeenRef.current = [];
    }
    if (modeOverride) {
      setMode(modeOverride);
      setViewMode(modeOverride);
    } else if (viewMode === "history") {
      setViewMode(activeMode);
    }
    if (customNoteOverride !== undefined) {
      setCustomNote(customNoteOverride);
    }

    setLoading(true);
    setError(null);
    setTimeout(() => {
      resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);

    try {
      const token = await getIdToken();
      const excludeSession =
        isRefresh && (activeMode === "discover" || wantToReadBooks.length > 4)
          ? sessionSeenRef.current.slice(-30)
          : [];
      const res = await fetch("/api/recommend", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          books: books.map((b) => ({
            title: b.title,
            author: b.author,
            englishTitle: b.englishTitle,
            genre: b.genre,
            pages: b.pages,
            seriesName: b.seriesName,
            seriesOrder: b.seriesOrder,
            rating: b.rating,
            status: b.status,
            notes: b.notes,
            finishedAt: b.finishedAt,
          })),
          dismissed: dismissed.map((d) => ({
            title: d.title,
            author: d.author,
          })),
          excludeSession,
          moodLabel: mood.label,
          moodPromptHint: mood.promptHint,
          customNote: noteToUse.trim(),
          mode: activeMode,
          libbyLibraryKey,
        }),
      });

      const contentType = res.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) {
        throw new Error(
          "יצירת ההמלצות לקחה יותר מדי זמן. אפשר לנסות שוב בעוד רגע."
        );
      }

      const data = (await res.json()) as {
        recommendations?: RecommendationItem[];
        modelUsed?: string;
        error?: string;
      };

      if (!res.ok) {
        throw new Error(data.error || "שגיאה בקבלת המלצות");
      }

      const nextRecs = data.recommendations || [];
      setRecommendations(nextRecs);
      setOnlyLibbyAvailable(false);
      setLastResultMode(activeMode);
      setModelUsed(data.modelUsed || null);
      setSavedTitles(new Set());
      if (activeMode === "discover" && nextRecs.length > 0) {
        const updatedHistory = appendRecHistory(userId, nextRecs, {
          moodLabel: mood.label,
          customNote: noteToUse.trim(),
        });
        setHistoryEntries(updatedHistory);
      }
      if (activeMode === "discover" || wantToReadBooks.length > 4) {
        // Track shown titles so "רענון המלצות" returns fresh books!
        const mergedSeen = [
          ...sessionSeenRef.current,
          ...nextRecs.map((r) => r.title),
        ];
        sessionSeenRef.current = [...new Set(mergedSeen)].slice(-30);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "לא הצלחנו ליצור המלצות כרגע."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async (item: RecommendationItem) => {
    if (savingTitle === item.title) return;
    setSavingTitle(item.title);
    try {
      await onSaveWantToRead(item);
      setSavedTitles((prev) => new Set(prev).add(item.title));
    } catch {
      setError("לא הצלחנו לשמור את הספר כרגע. אפשר לנסות שוב.");
    } finally {
      setSavingTitle(null);
    }
  };

  const handleDismiss = async (item: RecommendationItem) => {
    const prevList = recommendations;
    setRecommendations((prev) => prev.filter((r) => r.title !== item.title));
    try {
      await onDismissItem(item);
    } catch {
      setRecommendations(prevList);
      setError("לא הצלחנו לעדכן כרגע. אפשר לנסות שוב.");
    }
  };

  return (
    <div className="space-y-4">
      {/* Taste Profile Banner */}
      <div className="bg-gradient-to-l from-[#B85038]/10 via-white to-[#D98A2B]/10 rounded-3xl p-4 border border-[#EAE1D4] space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-serif-he text-xl font-bold text-[#231F1D] flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-[#B85038]" />
              מה לקרוא עכשיו?
            </h2>
            <p className="text-xs text-[#6C6259] mt-1">
              {viewMode === "history"
                ? "כל המלצות ה-AI שקיבלת בעבר נשמרות כאן אוטומטית — אפשר לסנן לפי ז'אנר ולשמור לספרייה בלחיצה."
                : mode === "tbr"
                ? `ה-AI שולף מתוך ${wantToReadBooks.length} הספרים שלך ב"רוצה לקרוא" את ההתאמה הכי טובה למצב הרוח שלך עכשיו.`
                : ratedCount > 0
                ? `ה-AI מנתח ${ratedCount} ספרים שדורגו (ז'אנרים, הערות וציונים) ובודק זמינות חיה בליבי.`
                : "בחירת מצב רוח תיצור המלצות מעולות בעברית (ככל שידורגו יותר ספרים בספרייה, ההמלצות יהיו מדויקות יותר)."}
            </p>
          </div>
        </div>

        {/* Mode Toggle: Discover New / Smart TBR Picker / History */}
        <div
          className={`grid gap-1 p-1 rounded-2xl bg-[#F4EFE7] ${
            wantToReadBooks.length >= 2 ? "grid-cols-3" : "grid-cols-2"
          }`}
        >
          <button
            type="button"
            onClick={() => {
              setMode("discover");
              setViewMode("discover");
            }}
            className={`min-h-[40px] py-1.5 px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-all ${
              viewMode === "discover"
                ? "bg-white text-[#231F1D] shadow-xs"
                : "text-[#6C6259] hover:text-[#231F1D]"
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-[#B85038] shrink-0" />
            <span className="truncate">ספרים חדשים</span>
          </button>

          {wantToReadBooks.length >= 2 && (
            <button
              type="button"
              onClick={() => {
                setMode("tbr");
                setViewMode("tbr");
              }}
              className={`min-h-[40px] py-1.5 px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-all ${
                viewMode === "tbr"
                  ? "bg-white text-[#285D4D] shadow-xs"
                  : "text-[#6C6259] hover:text-[#231F1D]"
              }`}
            >
              <BookmarkCheck className="w-3.5 h-3.5 text-[#285D4D] shrink-0" />
              <span className="truncate">מהרשימה ({wantToReadBooks.length})</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setViewMode("history");
              setConfirmClearHistory(false);
            }}
            className={`min-h-[40px] py-1.5 px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-all ${
              viewMode === "history"
                ? "bg-white text-[#231F1D] shadow-xs"
                : "text-[#6C6259] hover:text-[#231F1D]"
            }`}
          >
            <History className="w-3.5 h-3.5 text-[#D98A2B] shrink-0" />
            <span className="truncate">
              היסטוריה{historyEntries.length > 0 ? ` (${historyEntries.length})` : ""}
            </span>
          </button>
        </div>

        {viewMode !== "history" && (
          <>
            {/* Mood / Style Grid (8 moods in 2/4-col symmetry + featured full-width Surprise pill) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {MOOD_OPTIONS.map((mood) => {
            const active = selectedMood.id === mood.id;
            const isFeatured = mood.id === "surprise";
            const dimmedByCustomNote = active && Boolean(customNote.trim());
            return (
              <button
                key={mood.id}
                type="button"
                onClick={() => {
                  setSelectedMood(mood);
                  sessionSeenRef.current = [];
                }}
                className={`px-3 py-2.5 rounded-2xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all active:scale-95 ${
                  isFeatured ? "col-span-2 sm:col-span-4" : ""
                } ${
                  active
                    ? dimmedByCustomNote
                      ? "bg-[#231F1D] text-white opacity-50 shadow-xs"
                      : "bg-[#231F1D] text-white shadow-sm ring-2 ring-[#231F1D]/15"
                    : "bg-white text-[#3B332E] border border-[#EAE1D4] hover:border-[#D4C5B2]"
                }`}
              >
                <span className="text-sm">{mood.emoji}</span>
                <span>{mood.label}</span>
              </button>
            );
          })}
        </div>

        {/* Optional Free Hint with Clear Button */}
        <div className="relative">
          <input
            type="text"
            value={customNote}
            onChange={(e) => {
              setCustomNote(e.target.value);
              sessionSeenRef.current = [];
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !loading) {
                e.preventDefault();
                void handleRecommend();
              }
            }}
            placeholder="ז'אנר או בקשה (למשל: מד״ב, פנטזיה...)"
            className={`w-full h-10 pr-3.5 pl-9 rounded-xl bg-white border outline-none text-[16px] sm:text-xs transition-colors ${
              customNote.trim()
                ? "border-[#B85038] ring-1 ring-[#B85038]/20"
                : "border-[#DED3C3] focus:border-[#B85038]"
            }`}
          />
          {customNote && (
            <button
              type="button"
              onClick={() => {
                setCustomNote("");
                sessionSeenRef.current = [];
              }}
              aria-label="ניקוי כיוון נוסף"
              className="p-1.5 text-[#9B8F82] hover:text-[#231F1D] absolute left-1.5 top-1.5"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Quick Hint Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {[
            "מדע בדיוני",
            "רומן היסטורי",
            "ספר קצר לסופ״ש",
            "מתח פסיכולוגי בלי אלימות קשה",
            "כמו הספר האחרון שדירגתי 9+",
          ].map((hint) => {
            const selected = customNote.trim() === hint;
            return (
              <button
                key={hint}
                type="button"
                onClick={() => {
                  setCustomNote(selected ? "" : hint);
                  sessionSeenRef.current = [];
                }}
                className={`text-[11px] whitespace-nowrap px-2.5 py-1.5 rounded-full border transition-colors ${
                  selected
                    ? "bg-[#B85038]/12 border-[#B85038] text-[#973D28] font-semibold"
                    : "bg-white/90 hover:bg-white border-[#E5DACB] text-[#6C6259]"
                }`}
              >
                {hint}
              </button>
            );
          })}
        </div>

        {/* Primary CTA */}
        <button
          type="button"
          onClick={() => handleRecommend()}
          disabled={loading}
          className="w-full h-12 rounded-2xl bg-[#B85038] hover:bg-[#973D28] text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-sm transition-all active:scale-[0.99] disabled:opacity-70"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              {mode === "tbr"
                ? 'בוחר ספרים מתוך "רוצה לקרוא" ובודק בליבי...'
                : "מחפש המלצות ובודק זמינות חיה בליבי..."}
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4 shrink-0" />
              <span className="truncate max-w-[85%]">
                {mode === "tbr"
                  ? `בחירה מתוך "רוצה לקרוא" · ${
                      customNote.trim() || selectedMood.label
                    }`
                  : `המלצות עבורי · ${
                      customNote.trim() || selectedMood.label
                    }`}
              </span>
            </>
          )}
        </button>
          </>
        )}
      </div>

      {/* Dedicated AI Suggestion History View (Issue #2) */}
      {viewMode === "history" && (
        <div className="space-y-3">
          {historyEntries.length === 0 ? (
            <div className="bg-white rounded-3xl p-6 border border-[#EAE1D4] text-center space-y-2.5">
              <div className="w-11 h-11 rounded-2xl bg-[#FAF7F2] border border-[#EAE1D4] mx-auto flex items-center justify-center text-[#D98A2B]">
                <History className="w-5 h-5" />
              </div>
              <p className="font-serif-he text-base font-bold text-[#231F1D]">
                עדיין אין היסטוריית המלצות
              </p>
              <p className="text-xs text-[#6C6259] leading-relaxed">
                ברגע שיופקו המלצות AI חדשות, כל הספרים יישמרו כאן אוטומטית עם אפשרות לסינון לפי ז&apos;אנר.
              </p>
              <button
                type="button"
                onClick={() => {
                  setMode("discover");
                  setViewMode("discover");
                }}
                className="h-9 px-4 rounded-xl bg-[#B85038] hover:bg-[#973D28] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                ליצירת המלצות עכשיו
              </button>
            </div>
          ) : (
            <>
              {/* Genre Filter Bar + Clear History */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 px-1">
                  <p className="text-xs font-bold text-[#524942]">
                    {filteredHistory.length === historyEntries.length
                      ? `${historyEntries.length} המלצות קודמות`
                      : `${filteredHistory.length} מתוך ${historyEntries.length} המלצות`}
                  </p>
                  {confirmClearHistory ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          clearRecHistory(userId);
                          setHistoryEntries([]);
                          setHistoryGenreFilter("all");
                          setConfirmClearHistory(false);
                        }}
                        className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-red-600 text-white"
                      >
                        אישור ניקוי
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearHistory(false)}
                        className="text-[11px] font-medium px-2 py-1 rounded-lg bg-white border border-[#DED3C3] text-[#6C6259]"
                      >
                        ביטול
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearHistory(true)}
                      className="text-[11px] font-medium text-[#9B8F82] hover:text-red-700 inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3 h-3" />
                      ניקוי היסטוריה
                    </button>
                  )}
                </div>

                {/* Genre Filter Pills */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                  <button
                    type="button"
                    onClick={() => setHistoryGenreFilter("all")}
                    className={`text-[11px] whitespace-nowrap px-3 py-1.5 rounded-full border font-semibold transition-colors ${
                      historyGenreFilter === "all"
                        ? "bg-[#231F1D] text-white border-[#231F1D]"
                        : "bg-white text-[#524942] border-[#EAE1D4] hover:border-[#D4C5B2]"
                    }`}
                  >
                    הכל ({historyEntries.length})
                  </button>
                  {historyGenreCounts.map(({ genre, count }) => {
                    const active = historyGenreFilter === genre;
                    return (
                      <button
                        key={genre}
                        type="button"
                        onClick={() =>
                          setHistoryGenreFilter(active ? "all" : genre)
                        }
                        className={`text-[11px] whitespace-nowrap px-3 py-1.5 rounded-full border font-semibold transition-colors ${
                          active
                            ? "bg-[#B85038] text-white border-[#B85038]"
                            : "bg-white text-[#524942] border-[#EAE1D4] hover:border-[#D4C5B2]"
                        }`}
                      >
                        {genre} ({count})
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* History Cards */}
              {filteredHistory.map((rec) => {
                const alreadyInLib = isBookAlreadyInLibrary(
                  {
                    title: rec.title,
                    englishTitle: rec.englishTitle ?? null,
                    seriesName: rec.seriesName ?? null,
                    seriesOrder: rec.seriesOrder ?? null,
                  },
                  books
                );
                const isSaved = alreadyInLib || savedTitles.has(rec.title);
                const isSavingThis = savingTitle === rec.title;
                const goodreadsLink =
                  rec.goodreadsUrl ||
                  buildGoodreadsUrl(
                    rec.title,
                    rec.author,
                    rec.englishTitle,
                    rec.englishAuthor
                  );
                const dateLabel = (() => {
                  try {
                    return new Date(rec.savedAt).toLocaleDateString("he-IL", {
                      day: "numeric",
                      month: "numeric",
                    });
                  } catch {
                    return "";
                  }
                })();
                const promptContext = rec.customNote || rec.moodLabel;

                return (
                  <article
                    key={`hist-${rec.title}-${rec.author}`}
                    className="bg-white rounded-3xl p-4 border border-[#EAE1D4] shadow-xs space-y-3"
                  >
                    <div className="flex gap-3.5">
                      <BookCover
                        title={rec.title}
                        author={rec.author}
                        coverUrl={rec.coverUrl}
                        size="md"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="font-serif-he text-base font-bold text-[#231F1D] leading-snug">
                            {rec.title}
                          </h3>
                          <button
                            type="button"
                            onClick={() =>
                              setHistoryEntries(
                                removeRecHistoryItem(userId, rec.title)
                              )
                            }
                            aria-label={`הסרת ${rec.title} מההיסטוריה`}
                            className="p-1 text-[#9B8F82] hover:text-red-600 shrink-0"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <p className="text-xs text-[#6C6259]">{rec.author}</p>
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#FAF7F2] border border-[#EAE1D4] text-[#524942]">
                            {rec.genre}
                          </span>
                          {rec.estimatedPages && (
                            <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#FAF7F2] border border-[#EAE1D4] text-[#6C6259]">
                              ~{rec.estimatedPages} עמ׳
                            </span>
                          )}
                          {(promptContext || dateLabel) && (
                            <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#D98A2B]/12 text-[#8C5610]">
                              {promptContext}
                              {promptContext && dateLabel ? " · " : ""}
                              {dateLabel}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {rec.shortSynopsis && (
                      <p className="text-xs text-[#3B332E] leading-relaxed">
                        {rec.shortSynopsis}
                      </p>
                    )}

                    {rec.reason && (
                      <div className="bg-[#FAF7F2] rounded-2xl p-2.5 border border-[#EFE7DA] text-xs text-[#524942] leading-relaxed">
                        <span className="font-bold text-[#B85038]">למה מתאים: </span>
                        {rec.reason}
                      </div>
                    )}

                    {/* Quick Links */}
                    <div className="grid grid-cols-3 gap-1.5">
                      <a
                        href={rec.libby.directUrl || rec.libby.searchUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-8 rounded-xl bg-[#285D4D]/10 hover:bg-[#285D4D]/15 text-[#285D4D] text-[11px] font-semibold flex items-center justify-center gap-1"
                      >
                        <span>ליבי</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                      <a
                        href={rec.evrit.directUrl || rec.evrit.searchUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-8 rounded-xl bg-[#2F4B8C]/10 hover:bg-[#2F4B8C]/15 text-[#2F4B8C] text-[11px] font-semibold flex items-center justify-center gap-1"
                      >
                        <span>עברית</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                      <a
                        href={goodreadsLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-8 rounded-xl bg-[#F4EFE7] hover:bg-[#EAE1D4] text-[#5B442A] text-[11px] font-semibold flex items-center justify-center gap-1"
                      >
                        <span>Goodreads</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>

                    {/* Save / Already Read */}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isSaved || isSavingThis}
                        onClick={() => handleSave(rec)}
                        className={`flex-1 h-9 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                          isSaved
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            : "bg-[#FAF7F2] hover:bg-[#F1E9DD] text-[#231F1D] border border-[#E5DACB]"
                        }`}
                      >
                        {isSavingThis ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#B85038]" />
                        ) : isSaved ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            נשמר בספרייה
                          </>
                        ) : (
                          <>
                            <BookmarkPlus className="w-3.5 h-3.5 text-[#B85038]" />
                            שמירה ל&ldquo;רוצה לקרוא&rdquo;
                          </>
                        )}
                      </button>

                      {onMarkAlreadyRead && !isSaved && (
                        <button
                          type="button"
                          disabled={isSavingThis}
                          onClick={async () => {
                            setSavingTitle(rec.title);
                            try {
                              await onMarkAlreadyRead(rec);
                              setSavedTitles((prev) =>
                                new Set(prev).add(rec.title)
                              );
                            } finally {
                              setSavingTitle(null);
                            }
                          }}
                          className="h-9 px-2.5 rounded-xl bg-white hover:bg-[#FAF7F2] text-[#285D4D] border border-[#285D4D]/25 text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                        >
                          <Check className="w-3.5 h-3.5" />
                          כבר קראתי
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </>
          )}
        </div>
      )}

      {/* Scroll target */}
      <div ref={resultsRef} />

      {/* Error */}
      {viewMode !== "history" && error && (
        <div className="bg-red-50 border border-red-200 text-red-800 rounded-2xl p-4 text-xs leading-relaxed">
          {error}
        </div>
      )}

      {/* Pre-search Taste Preview (avoids blank canvas before first run) */}
      {viewMode !== "history" && !loading && recommendations.length === 0 && !error && (
        <div className="bg-white rounded-3xl p-4 border border-[#EAE1D4] space-y-2.5">
          <p className="text-xs font-bold text-[#231F1D]">
            איך ה-AI יבנה את ההמלצות?
          </p>
          {topLovedBooks.length > 0 || topGenres.length > 0 ? (
            <div className="space-y-2 text-xs text-[#524942]">
              {topGenres.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[#6C6259]">ז&apos;אנרים מובילים:</span>
                  {topGenres.map((g) => (
                    <span
                      key={g}
                      className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-[#B85038]/10 text-[#973D28]"
                    >
                      {g}
                    </span>
                  ))}
                </div>
              )}
              {topLovedBooks.length > 0 && (
                <p className="leading-relaxed">
                  <span className="text-[#6C6259]">ספרי מופת אחרונים (9–10): </span>
                  {topLovedBooks.map((b) => `"${b.title}"`).join(", ")}
                </p>
              )}
              {openLovedSeries.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap pt-1">
                  <span className="text-[#6C6259]">סדרות פתוחות להמשך:</span>
                  {openLovedSeries.map((s) => (
                    <button
                      key={s.seriesName}
                      type="button"
                      onClick={() => {
                        const seriesMood =
                          MOOD_OPTIONS.find((m) => m.id === "series_next") ||
                          MOOD_OPTIONS[0];
                        void handleRecommend(
                          seriesMood,
                          false,
                          "discover",
                          `המשך סדרת "${s.seriesName}" (#${s.nextOrder})`
                        );
                      }}
                      className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[#285D4D]/10 hover:bg-[#285D4D]/18 text-[#285D4D] inline-flex items-center gap-1 transition-colors"
                    >
                      <Layers className="w-3 h-3" />
                      {s.seriesName} #{s.nextOrder}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-[#6C6259] leading-relaxed">
              בחירת מצב רוח למעלה תייצר 6 המלצות אמיתיות בעברית עם בדיקת זמינות
              חיה בליבי וקישורי חיפוש ל&ldquo;עברית&rdquo; ו-Goodreads.
            </p>
          )}
        </div>
      )}

      {/* Loading Skeleton */}
      {viewMode !== "history" && loading && (
        <div className="space-y-3">
          <div className="bg-white rounded-2xl p-4 border border-[#EAE1D4] text-center space-y-2">
            <Loader2 className="w-6 h-6 text-[#B85038] animate-spin mx-auto" />
            <p className="text-xs font-medium text-[#231F1D]">
              בונה המלצות לפי הטעם האישי שלך...
            </p>
            <p className="text-[11px] text-[#6C6259]">
              בודק במקביל את קטלוג ליבי ומכין קישורים ל&ldquo;עברית&rdquo; ו-Goodreads
            </p>
          </div>
          {[1, 2].map((n) => (
            <div
              key={n}
              className="h-44 rounded-3xl bg-white/70 border border-[#EAE1D4] animate-pulse"
            />
          ))}
        </div>
      )}

      {/* Recommendation Cards */}
      {viewMode !== "history" && !loading && recommendations.length > 0 && (() => {
        const libbyAvailableCount = recommendations.filter(
          (r) => r.libby.found && r.libby.isAvailable
        ).length;
        const visibleRecs = onlyLibbyAvailable
          ? recommendations.filter((r) => r.libby.found && r.libby.isAvailable)
          : recommendations;

        return (
        <div className="space-y-3.5">
          <div className="flex items-center justify-between gap-2 px-1 flex-wrap">
            <p className="text-xs font-semibold text-[#6C6259]">
              נמצאו {visibleRecs.length} המלצות מותאמות עבורך
            </p>
            <div className="flex items-center gap-2">
              {libbyAvailableCount > 0 && (
                <button
                  type="button"
                  onClick={() => setOnlyLibbyAvailable((v) => !v)}
                  className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border transition-colors inline-flex items-center gap-1 ${
                    onlyLibbyAvailable
                      ? "bg-[#285D4D] text-white border-[#285D4D]"
                      : "bg-white text-[#285D4D] border-[#285D4D]/30 hover:bg-[#285D4D]/10"
                  }`}
                >
                  <CheckCircle2 className="w-3 h-3" />
                  זמין עכשיו בליבי ({libbyAvailableCount})
                </button>
              )}
              <button
                type="button"
                onClick={() => handleRecommend(undefined, true)}
                className="text-xs font-semibold text-[#B85038] inline-flex items-center gap-1 hover:underline"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                רענון
              </button>
            </div>
          </div>

          {visibleRecs.map((rec) => {
            const normRecTitle = normalizeHebrew(rec.title);
            const matchedLibraryBook =
              lastResultMode === "tbr"
                ? wantToReadBooks.find((b) => normalizeHebrew(b.title) === normRecTitle) ||
                  wantToReadBooks.find((b) => {
                    const nb = normalizeHebrew(b.title);
                    return nb.includes(normRecTitle) || normRecTitle.includes(nb);
                  }) ||
                  null
                : null;
            const isNowReadingInTbr =
              lastResultMode === "tbr" &&
              (savedTitles.has(rec.title) ||
                books.some(
                  (b) =>
                    b.status === "reading" &&
                    normalizeHebrew(b.title) === normRecTitle
                ));
            const isSaved =
              savedTitles.has(rec.title) ||
              isBookAlreadyInLibrary(
                {
                  title: rec.title,
                  englishTitle: rec.englishTitle,
                  seriesName: rec.seriesName,
                  seriesOrder: rec.seriesOrder,
                },
                books
              );
            const isSavingThis = savingTitle === rec.title;
            const libbyLink = rec.libby.directUrl || rec.libby.searchUrl;
            const evritLink = rec.evrit.directUrl || rec.evrit.searchUrl;
            const goodreadsLink =
              rec.goodreadsUrl ||
              buildGoodreadsUrl(
                rec.title,
                rec.author,
                rec.englishTitle,
                rec.englishAuthor
              );

            return (
              <article
                key={`${rec.title}-${rec.author}`}
                className="bg-white rounded-3xl p-4 border border-[#EAE1D4] shadow-xs space-y-3.5"
              >
                <div className="flex gap-3.5 items-start">
                  <BookCover
                    title={rec.title}
                    author={rec.author}
                    coverUrl={rec.coverUrl}
                    size="md"
                  />

                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#FAF7F2] border border-[#EAE1D4] text-[#6C6259]">
                        {rec.genre}
                      </span>

                      {rec.seriesName && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#B85038]/10 text-[#B85038] inline-flex items-center gap-1">
                          <Layers className="w-3 h-3" />
                          {rec.seriesName}
                          {rec.seriesOrder ? ` #${rec.seriesOrder}` : ""}
                        </span>
                      )}

                      {/* Libby Live Status Badge */}
                      {rec.libby.found && rec.libby.isAvailable && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#285D4D]/12 text-[#285D4D] inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" />
                          זמין עכשיו בליבי ({rec.libby.availableCopies}/
                          {rec.libby.ownedCopies})
                        </span>
                      )}
                      {rec.libby.found && !rec.libby.isAvailable && (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          קיים בליבי
                          {rec.libby.estimatedWaitDays
                            ? ` (המתנה ~${rec.libby.estimatedWaitDays} ימים)`
                            : " (בתור)"}
                        </span>
                      )}

                      {/* e-vrit Verified Badge */}
                      {rec.evrit.verified && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#2F4B8C]/12 text-[#2F4B8C] inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" />
                          אומת ב&ldquo;עברית&rdquo;
                        </span>
                      )}
                    </div>

                    <h3 className="font-serif-he text-lg font-bold text-[#231F1D] leading-snug">
                      {rec.title}
                    </h3>
                    <p className="text-xs font-medium text-[#6C6259]">
                      {rec.author}
                      {rec.estimatedPages ? ` · ~${rec.estimatedPages} עמ׳` : ""}
                    </p>
                    {rec.vibeTags && rec.vibeTags.length > 0 && (
                      <div className="flex items-center gap-1 flex-wrap pt-1">
                        {rec.vibeTags.map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => {
                              setCustomNote(tag);
                              sessionSeenRef.current = [];
                              if (typeof window !== "undefined") {
                                window.scrollTo({ top: 0, behavior: "smooth" });
                              }
                            }}
                            title={`חיפוש המלצות נוספות בסגנון "${tag}"`}
                            className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#F4EFE7] hover:bg-[#B85038]/12 hover:text-[#973D28] text-[#524942] transition-colors"
                          >
                            #{tag}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Synopsis */}
                <p className="text-xs text-[#3B332E] leading-relaxed">
                  {rec.shortSynopsis}
                </p>

                {/* Personal AI Reason */}
                <div className="bg-[#FAF7F2] rounded-2xl p-3 border border-[#EFE6D8] space-y-1.5">
                  <p className="text-[11px] font-bold text-[#B85038] flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5" />
                    למה זה מתאים לך:
                  </p>
                  <p className="text-xs text-[#231F1D] leading-relaxed">
                    {rec.reason}
                  </p>
                  {rec.basedOn.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {rec.basedOn.map((b) => (
                        <span
                          key={b}
                          className="text-[10px] bg-white px-2 py-0.5 rounded-full border border-[#E5DACB] text-[#6C6259]"
                        >
                          על בסיס: {b}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Catalog Links (e-vrit, Libby Beit Ariela & Goodreads) */}
                <div className="grid grid-cols-2 gap-2">
                  <a
                    href={evritLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-10 rounded-xl bg-[#2F4B8C] hover:bg-[#243B70] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <span>
                      {rec.evrit.directUrl
                        ? 'לצפייה ב"עברית"'
                        : 'חיפוש ב"עברית"'}
                    </span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>

                  <a
                    href={libbyLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-10 rounded-xl bg-[#285D4D] hover:bg-[#1E473B] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <span>
                      {rec.libby.found ? "לצפייה בליבי" : "חיפוש בליבי"}
                    </span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>

                <a
                  href={goodreadsLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full h-9 rounded-xl bg-[#F4EFE7] hover:bg-[#EAE1D4] text-[#5B442A] border border-[#E2D6C5] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <span>ביקורות ודירוג ב-Goodreads</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>

                {/* Save / Start Reading / Dismiss Feedback */}
                <div className="flex items-center gap-2 pt-0.5">
                  {lastResultMode === "tbr" ? (
                    isNowReadingInTbr ? (
                      <div className="flex-1 h-9 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-semibold flex items-center justify-center gap-1.5">
                        <Check className="w-3.5 h-3.5" />
                        בקריאה עכשיו
                      </div>
                    ) : matchedLibraryBook && onStartReadingBook ? (
                      <button
                        type="button"
                        disabled={isSavingThis}
                        onClick={async () => {
                          setSavingTitle(rec.title);
                          try {
                            await onStartReadingBook(matchedLibraryBook);
                            setSavedTitles((prev) => new Set(prev).add(rec.title));
                          } finally {
                            setSavingTitle(null);
                          }
                        }}
                        className="flex-1 h-9 rounded-xl bg-[#285D4D] hover:bg-[#1E473B] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                      >
                        {isSavingThis ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <>
                            <BookOpen className="w-3.5 h-3.5" />
                            התחלתי לקרוא
                          </>
                        )}
                      </button>
                    ) : (
                      <div className="flex-1 h-9 rounded-xl bg-[#FAF7F2] text-[#524942] border border-[#E5DACB] text-xs font-semibold flex items-center justify-center gap-1.5">
                        <Check className="w-3.5 h-3.5 text-[#285D4D]" />
                        ברשימת &ldquo;רוצה לקרוא&rdquo; שלך
                      </div>
                    )
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={isSaved || isSavingThis}
                        onClick={() => handleSave(rec)}
                        className={`flex-1 h-9 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                          isSaved
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            : "bg-[#FAF7F2] hover:bg-[#F1E9DD] text-[#231F1D] border border-[#E5DACB]"
                        }`}
                      >
                        {isSavingThis ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#B85038]" />
                        ) : isSaved ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            נשמר בספרייה
                          </>
                        ) : (
                          <>
                            <BookmarkPlus className="w-3.5 h-3.5 text-[#B85038]" />
                            שמירה ל&ldquo;רוצה לקרוא&rdquo;
                          </>
                        )}
                      </button>

                      {onMarkAlreadyRead && !isSaved && (
                        <button
                          type="button"
                          disabled={isSavingThis}
                          onClick={async () => {
                            setSavingTitle(rec.title);
                            try {
                              await onMarkAlreadyRead(rec);
                              setSavedTitles((prev) => new Set(prev).add(rec.title));
                            } finally {
                              setSavingTitle(null);
                            }
                          }}
                          className="h-9 px-2.5 rounded-xl bg-white hover:bg-[#FAF7F2] text-[#285D4D] border border-[#285D4D]/25 text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                        >
                          <Check className="w-3.5 h-3.5" />
                          כבר קראתי
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleDismiss(rec)}
                        className="h-9 px-2.5 rounded-xl bg-white hover:bg-stone-100 text-[#6C6259] border border-[#EAE1D4] text-xs font-medium inline-flex items-center gap-1 shrink-0"
                      >
                        <ThumbsDown className="w-3.5 h-3.5" />
                        לא מעניין
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}

          {modelUsed && (
            <p className="text-[10px] text-center text-[#9B8F82] pt-1">
              מופעל ע״י {modelUsed} · אימות חי בליבי · קישורי חיפוש ל&ldquo;עברית&rdquo; ו-Goodreads
            </p>
          )}
        </div>
        );
      })()}
    </div>
  );
}
