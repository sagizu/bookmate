"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Award,
  BookOpen,
  Calendar,
  FileText,
  Flame,
  Image as ImageIcon,
  Layers,
  Library,
  Loader2,
  Plus,
  Share2,
  Star,
  Target,
  Trophy,
  UserCheck,
} from "lucide-react";
import { BookCover } from "@/components/BookCover";
import { generateWrappedCardBlob, shareOrDownloadCard } from "@/lib/share-card";
import { buildSharedShelfUrl } from "@/lib/shelf-share";
import { computeReadingStats, HEBREW_MONTHS_SHORT } from "@/lib/stats";
import type { Book } from "@/types/book";

interface StatsTabProps {
  books: Book[];
  userName: string;
  isGuest?: boolean;
  cloudAnnualGoal?: number | null;
  onSaveAnnualGoal?: (goal: number) => Promise<void>;
  onEditBook: (book: Book) => void;
  onOpenAdd?: () => void;
  onNotify: (msg: string) => void;
}

const GOAL_STORAGE_KEY = "bookmate_annual_goal";

export function StatsTab({
  books,
  userName,
  isGuest = false,
  cloudAnnualGoal,
  onSaveAnnualGoal,
  onEditBook,
  onOpenAdd,
  onNotify,
}: StatsTabProps) {
  const currentYear = new Date().getFullYear();
  const [selectedYear, setSelectedYear] = useState<number | "all">(currentYear);
  const [annualGoal, setAnnualGoal] = useState<number>(cloudAnnualGoal ?? 12);
  const [goalDraft, setGoalDraft] = useState<string>(
    String(cloudAnnualGoal ?? 12)
  );
  const [editingGoal, setEditingGoal] = useState(false);
  const [exportingCard, setExportingCard] = useState(false);

  useEffect(() => {
    if (
      typeof cloudAnnualGoal === "number" &&
      cloudAnnualGoal >= 1 &&
      cloudAnnualGoal <= 365
    ) {
      setAnnualGoal(cloudAnnualGoal);
      setGoalDraft(String(cloudAnnualGoal));
      return;
    }
    try {
      const saved = window.localStorage.getItem(GOAL_STORAGE_KEY);
      if (saved) {
        const parsed = parseInt(saved, 10);
        if (parsed >= 1 && parsed <= 365) {
          setAnnualGoal(parsed);
          setGoalDraft(String(parsed));
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, [cloudAnnualGoal]);

  const updateGoal = (next: number) => {
    const clamped = Math.max(1, Math.min(365, next));
    setAnnualGoal(clamped);
    setGoalDraft(String(clamped));
    try {
      window.localStorage.setItem(GOAL_STORAGE_KEY, String(clamped));
    } catch {
      // Ignore storage errors
    }
    if (onSaveAnnualGoal) {
      void onSaveAnnualGoal(clamped);
    }
  };

  const commitGoalDraft = () => {
    const parsed = parseInt(goalDraft.trim(), 10);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 365) {
      updateGoal(parsed);
    } else {
      setGoalDraft(String(annualGoal));
    }
    setEditingGoal(false);
  };

  const stats = useMemo(
    () => computeReadingStats(books, selectedYear, currentYear),
    [books, selectedYear, currentYear]
  );

  const maxMonthly = Math.max(1, ...stats.monthlyCounts);
  const goalProgress = Math.min(
    100,
    Math.round((stats.booksReadCount / Math.max(1, annualGoal)) * 100)
  );

  const handleShareWrappedCard = async () => {
    if (exportingCard) return;
    setExportingCard(true);
    const periodLabel =
      selectedYear === "all" ? "בכל הזמנים" : `בשנת ${selectedYear}`;
    try {
      const blob = await generateWrappedCardBlob(stats, periodLabel, userName);
      const res = await shareOrDownloadCard(
        blob,
        `bookmate-wrapped-${selectedYear}.png`,
        "סיכום הקריאה שלי ב-BookMate",
        `סיכום הקריאה שלי ב-BookMate (${periodLabel}) 📚✨ https://bookmate-il.vercel.app`
      );
      if (res === "downloaded") {
        onNotify("כרטיס ה-Wrapped הורד כתמונה — מוכן לסטורי או לוואטסאפ!");
      }
    } catch {
      onNotify("לא הצלחנו ליצור כרטיס תמונה כרגע.");
    } finally {
      setExportingCard(false);
    }
  };

  const handleShareTopShelf = async () => {
    const origin =
      typeof window !== "undefined"
        ? window.location.origin
        : "https://bookmate-il.vercel.app";
    const url = buildSharedShelfUrl(origin, userName || "קורא ב-BookMate", books);
    if (!url) {
      onNotify("יש להוסיף לפחות ספר אחד שנקרא כדי לשתף את המדף המומלץ.");
      return;
    }
    try {
      if (typeof navigator !== "undefined" && navigator.share) {
        await navigator.share({
          title: "המדף המומלץ שלי ב-BookMate",
          text: "הנה הספרים שהכי אהבתי לאחרונה ב-BookMate 📚",
          url,
        });
        return;
      }
    } catch (err) {
      if ((err as Error)?.name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(url);
      onNotify("קישור ל'מדף המומלץ שלי' הועתק! אפשר לשלוח לחברים 📲");
    } catch {
      window.prompt("העתיקו את הקישור למדף המומלץ:", url);
    }
  };

  const handleShareSummary = async () => {
    const periodLabel =
      selectedYear === "all" ? "בכל הזמנים" : `בשנת ${selectedYear}`;
    const topGenre = stats.genreBreakdown[0]?.genre;
    const lines = [
      `📚 סיכום הקריאה שלי ב-BookMate (${periodLabel}):`,
      `• ספרים שנקראו: ${stats.booksReadCount}`,
      stats.totalPages > 0
        ? `• סה"כ עמודים: ${stats.totalPages.toLocaleString("he-IL")}`
        : null,
      stats.avgRating !== null ? `• ציון ממוצע: ${stats.avgRating}/10 ⭐` : null,
      topGenre && topGenre !== "ללא ז'אנר" ? `• ז'אנר אהוב: ${topGenre}` : null,
      stats.topBooks[0]
        ? `• ספר בולט: "${stats.topBooks[0].title}" (${stats.topBooks[0].rating}/10)`
        : null,
      "",
      "https://bookmate-il.vercel.app",
    ].filter((x): x is string => x !== null);

    const text = lines.join("\n");
    try {
      if (typeof navigator !== "undefined" && navigator.share) {
        await navigator.share({ title: "סיכום הקריאה שלי ב-BookMate", text });
        return;
      }
    } catch (err) {
      if ((err as Error)?.name === "AbortError") return;
    }

    try {
      await navigator.clipboard.writeText(text);
      onNotify("סיכום הקריאה הועתק — אפשר לשתף!");
    } catch {
      onNotify("לא ניתן להעתיק כרגע");
    }
  };

  return (
    <div className="space-y-4">
      {/* Header + Year Switcher */}
      <div className="bg-gradient-to-l from-[#B85038]/12 via-white to-[#285D4D]/10 rounded-3xl p-4 border border-[#EAE1D4] space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="font-serif-he text-xl font-bold text-[#231F1D] flex items-center gap-2">
              <Trophy className="w-5 h-5 text-[#D98A2B]" />
              {isGuest || !userName.trim() || userName.startsWith("מצב ")
                ? "האזור האישי שלך"
                : `האזור האישי של ${userName.split(" ")[0]}`}
            </h2>
            <p className="text-xs text-[#6C6259] mt-0.5">
              סיכום קריאה, עמודים, ז&apos;אנרים ותובנות אישיות
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={exportingCard}
              onClick={handleShareWrappedCard}
              title="יצירת כרטיס תמונה (Wrapped) לסטורי ווואטסאפ"
              className="px-2.5 py-2 rounded-xl bg-[#B85038] hover:bg-[#973D28] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              {exportingCard ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ImageIcon className="w-3.5 h-3.5" />
              )}
              כרטיס
            </button>
            <button
              type="button"
              onClick={handleShareSummary}
              className="px-2.5 py-2 rounded-xl bg-white border border-[#EAE1D4] hover:bg-[#FAF7F2] text-xs font-semibold text-[#B85038] inline-flex items-center gap-1.5"
            >
              <Share2 className="w-3.5 h-3.5" />
              טקסט
            </button>
          </div>
        </div>

        {stats.booksReadCount > 0 && (
          <button
            type="button"
            onClick={handleShareTopShelf}
            className="w-full h-9 rounded-xl bg-white/90 hover:bg-white border border-[#E5DACB] text-xs font-semibold text-[#285D4D] flex items-center justify-center gap-1.5 transition-colors"
          >
            <Share2 className="w-3.5 h-3.5" />
            שיתוף קישור ל&ldquo;מדף המומלץ שלי&rdquo; (קריאה בלבד)
          </button>
        )}

        {/* Year Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          <Calendar className="w-4 h-4 text-[#6C6259] shrink-0" />
          {stats.availableYears.map((yr) => (
            <button
              key={yr}
              type="button"
              onClick={() => setSelectedYear(yr)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
                selectedYear === yr
                  ? "bg-[#231F1D] text-white"
                  : "bg-white text-[#524942] border border-[#EAE1D4]"
              }`}
            >
              {yr}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setSelectedYear("all")}
            className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
              selectedYear === "all"
                ? "bg-[#231F1D] text-white"
                : "bg-white text-[#524942] border border-[#EAE1D4]"
            }`}
          >
            כל הזמנים
          </button>
        </div>
      </div>

      {/* Annual Reading Goal (when viewing a specific year) */}
      {selectedYear !== "all" && (
        <div className="bg-white rounded-3xl p-4 border border-[#EAE1D4] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Target className="w-4 h-4 text-[#B85038]" />
              <h3 className="text-sm font-bold text-[#231F1D]">
                יעד קריאה ל-{selectedYear}
              </h3>
            </div>
            {editingGoal ? (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => updateGoal(annualGoal - 1)}
                  aria-label="הקטנת יעד"
                  className="w-8 h-8 rounded-lg bg-[#FAF7F2] border border-[#DED3C3] font-bold text-sm"
                >
                  −
                </button>
                <input
                  type="number"
                  min={1}
                  max={365}
                  inputMode="numeric"
                  value={goalDraft}
                  onChange={(e) => setGoalDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitGoalDraft();
                  }}
                  className="w-14 h-8 px-1 rounded-lg border border-[#DED3C3] text-[16px] sm:text-xs text-center font-semibold"
                />
                <button
                  type="button"
                  onClick={() => updateGoal(annualGoal + 1)}
                  aria-label="הגדלת יעד"
                  className="w-8 h-8 rounded-lg bg-[#FAF7F2] border border-[#DED3C3] font-bold text-sm"
                >
                  +
                </button>
                <button
                  type="button"
                  onClick={commitGoalDraft}
                  className="text-xs font-semibold text-[#B85038] px-2 py-1"
                >
                  אישור
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setEditingGoal(true)}
                className="text-xs text-[#6C6259] hover:text-[#B85038] underline"
              >
                עריכת יעד ({annualGoal} ספרים)
              </button>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#231F1D]">
                {stats.booksReadCount} מתוך {annualGoal} ספרים
              </span>
              <span className="font-bold text-[#B85038]">{goalProgress}%</span>
            </div>
            <div className="h-3 rounded-full bg-[#F4EFE7] overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-l from-[#B85038] to-[#D98A2B] transition-all duration-500"
                style={{ width: `${goalProgress}%` }}
              />
            </div>
            {stats.booksReadCount >= annualGoal && (
              <p className="text-xs font-semibold text-[#285D4D] pt-0.5">
                🎉 כל הכבוד! עמדת ביעד הקריאה של {selectedYear}!
              </p>
            )}
          </div>
        </div>
      )}

      {/* 4 Hero Metric Cards */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="bg-white rounded-2xl p-4 border border-[#EAE1D4] space-y-1">
          <div className="flex items-center justify-between text-[#6C6259]">
            <span className="text-xs font-medium">ספרים שנקראו</span>
            <BookOpen className="w-4 h-4 text-[#B85038]" />
          </div>
          <p className="text-2xl font-bold text-[#231F1D]">
            {stats.booksReadCount}
          </p>
          <p className="text-[11px] text-[#9B8F82]">
            {stats.currentlyReadingCount > 0
              ? `ועוד ${stats.currentlyReadingCount} בקריאה עכשיו`
              : `${stats.wantToReadCount} ברשימת "רוצה לקרוא"`}
          </p>
        </div>

        <div className="bg-white rounded-2xl p-4 border border-[#EAE1D4] space-y-1">
          <div className="flex items-center justify-between text-[#6C6259]">
            <span className="text-xs font-medium">סה&quot;כ עמודים</span>
            <FileText className="w-4 h-4 text-[#285D4D]" />
          </div>
          <p className="text-2xl font-bold text-[#231F1D]">
            {stats.totalPages > 0
              ? stats.totalPages.toLocaleString("he-IL")
              : "—"}
          </p>
          <p className="text-[11px] text-[#9B8F82]">
            {stats.avgPages !== null
              ? `ממוצע ${stats.avgPages} עמ׳ לספר`
              : "יושלם אוטומטית בספרים חדשים"}
          </p>
        </div>

        <div className="bg-white rounded-2xl p-4 border border-[#EAE1D4] space-y-1">
          <div className="flex items-center justify-between text-[#6C6259]">
            <span className="text-xs font-medium">ציון ממוצע</span>
            <Star className="w-4 h-4 text-[#D98A2B] fill-[#D98A2B]" />
          </div>
          <p className="text-2xl font-bold text-[#D98A2B]">
            {stats.avgRating !== null ? `${stats.avgRating}/10` : "—"}
          </p>
          <p className="text-[11px] text-[#9B8F82]">
            {stats.masterpiecesCount > 0
              ? `${stats.masterpiecesCount} ספרי מופת (9–10)`
              : "דירוג ספרים יציג כאן ממוצע"}
          </p>
        </div>

        <div className="bg-white rounded-2xl p-4 border border-[#EAE1D4] space-y-1">
          <div className="flex items-center justify-between text-[#6C6259]">
            <span className="text-xs font-medium">הושאלו בליבי</span>
            <Library className="w-4 h-4 text-[#285D4D]" />
          </div>
          <p className="text-2xl font-bold text-[#285D4D]">{stats.libbyCount}</p>
          <p className="text-[11px] text-[#9B8F82]">
            {stats.libbyCount > 0
              ? `חיסכון משוער ~₪${(stats.libbyCount * 42).toLocaleString("he-IL")}`
              : "הספרייה הדיגיטלית — חינם לגמרי"}
          </p>
        </div>
      </div>

      {/* Series Progress Card */}
      {(stats.seriesCompletedCount > 0 || stats.seriesActiveCount > 0) && (
        <div className="bg-white rounded-2xl px-4 py-3 border border-[#EAE1D4] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-bold text-[#231F1D]">
            <Layers className="w-4 h-4 text-[#B85038]" />
            <span>סדרות ספרים</span>
          </div>
          <div className="flex items-center gap-2 text-xs">
            {stats.seriesCompletedCount > 0 && (
              <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold">
                {stats.seriesCompletedCount} הושלמו
              </span>
            )}
            {stats.seriesActiveCount > 0 && (
              <span className="px-2.5 py-1 rounded-full bg-[#B85038]/10 text-[#973D28] font-semibold">
                {stats.seriesActiveCount} פעילות
              </span>
            )}
          </div>
        </div>
      )}

      {/* Empty Year State */}
      {stats.booksReadCount === 0 && (
        <div className="bg-white rounded-3xl p-6 border border-[#EAE1D4] text-center space-y-2.5">
          <BookOpen className="w-8 h-8 text-[#B85038] mx-auto opacity-80" />
          <p className="font-serif-he text-base font-bold text-[#231F1D]">
            {selectedYear === "all"
              ? "עדיין לא נרשמו ספרים שנקראו"
              : `עדיין לא נרשמו ספרים שנקראו ב-${selectedYear}`}
          </p>
          <p className="text-xs text-[#6C6259]">
            הוספת ספרים שנקראו תציג כאן גרפים, סה&quot;כ עמודים וז&apos;אנרים מובילים.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {selectedYear !== "all" && (
              <button
                type="button"
                onClick={() => setSelectedYear("all")}
                className="text-xs font-semibold text-[#B85038] underline px-2 py-1"
              >
                מעבר לסיכום כל הזמנים
              </button>
            )}
            {books.length === 0 && onOpenAdd && (
              <button
                type="button"
                onClick={onOpenAdd}
                className="px-4 py-2 rounded-xl bg-[#B85038] hover:bg-[#973D28] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm"
              >
                <Plus className="w-4 h-4" />
                הוספת ספר או סדרה
              </button>
            )}
          </div>
        </div>
      )}

      {/* Monthly Reading Bar Chart (when viewing a specific year) */}
      {selectedYear !== "all" && stats.booksReadCount > 0 && (
        <div className="bg-white rounded-3xl p-4 border border-[#EAE1D4] space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#231F1D] flex items-center gap-1.5">
              <Flame className="w-4 h-4 text-[#B85038]" />
              קצב קריאה חודשי ({selectedYear})
            </h3>
            {stats.bestMonthIndex !== null && (
              <span className="text-[11px] font-medium text-[#6C6259]">
                שיא: {HEBREW_MONTHS_SHORT[stats.bestMonthIndex]} (
                {stats.bestMonthCount})
              </span>
            )}
          </div>

          <div className="grid grid-cols-12 gap-1 items-end h-28 pt-3">
            {stats.monthlyCounts.map((count, idx) => {
              const heightPct =
                count > 0 ? Math.max(14, Math.round((count / maxMonthly) * 100)) : 4;
              return (
                <div
                  key={HEBREW_MONTHS_SHORT[idx]}
                  className="flex flex-col items-center gap-1 h-full justify-end"
                >
                  <span className="text-[10px] font-semibold text-[#524942] h-3.5">
                    {count > 0 ? count : ""}
                  </span>
                  <div className="w-full flex-1 flex items-end">
                    <div
                      className={`w-full rounded-t-md transition-all ${
                        count > 0
                          ? "bg-gradient-to-t from-[#B85038] to-[#D98A2B]"
                          : "bg-[#F1E9DD]"
                      }`}
                      style={{ height: `${heightPct}%` }}
                    />
                  </div>
                  <span className="text-[9px] text-[#6C6259]">
                    {HEBREW_MONTHS_SHORT[idx]}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Genre Breakdown */}
      {stats.genreBreakdown.length > 0 && (
        <div className="bg-white rounded-3xl p-4 border border-[#EAE1D4] space-y-3">
          <h3 className="text-sm font-bold text-[#231F1D]">
            התפלגות ז&apos;אנרים
          </h3>
          <div className="space-y-2.5">
            {stats.genreBreakdown.map((g) => (
              <div key={g.genre} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#231F1D]">{g.genre}</span>
                  <span className="text-[#6C6259]">
                    {g.count} ({g.percentage}%)
                    {g.avgRating !== null ? ` · ★ ${g.avgRating}` : ""}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[#F4EFE7] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#B85038]"
                    style={{ width: `${Math.max(6, g.percentage)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Top Authors & Source Breakdown */}
      {(stats.topAuthors.length > 0 || stats.sourceBreakdown.length > 0) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {stats.topAuthors.length > 0 && (
            <div className="bg-white rounded-3xl p-4 border border-[#EAE1D4] space-y-2.5">
              <h3 className="text-sm font-bold text-[#231F1D] flex items-center gap-1.5">
                <UserCheck className="w-4 h-4 text-[#B85038]" />
                סופרים מובילים
              </h3>
              <div className="space-y-2">
                {stats.topAuthors.map((a) => (
                  <div
                    key={a.author}
                    className="flex items-center justify-between text-xs bg-[#FAF7F2] px-3 py-2 rounded-xl"
                  >
                    <span className="font-medium text-[#231F1D] truncate">
                      {a.author}
                    </span>
                    <span className="text-[#6C6259] shrink-0">
                      {a.count} {a.count === 1 ? "ספר" : "ספרים"}
                      {a.avgRating !== null ? ` · ★ ${a.avgRating}` : ""}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {stats.sourceBreakdown.length > 0 && (
            <div className="bg-white rounded-3xl p-4 border border-[#EAE1D4] space-y-2.5">
              <h3 className="text-sm font-bold text-[#231F1D]">
                איפה קראת?
              </h3>
              <div className="space-y-2">
                {stats.sourceBreakdown.map((s) => (
                  <div
                    key={s.source}
                    className="flex items-center justify-between text-xs bg-[#FAF7F2] px-3 py-2 rounded-xl"
                  >
                    <span className="font-medium text-[#231F1D]">{s.label}</span>
                    <span className="font-semibold text-[#524942]">
                      {s.count} ({s.percentage}%)
                    </span>
                  </div>
                ))}
              </div>
              {stats.longestBook && (
                <div className="pt-1 border-t border-[#F2ECE2] text-[11px] text-[#6C6259]">
                  📏 <strong>הספר הארוך ביותר:</strong> {stats.longestBook.title} (
                  {stats.longestBook.pages} עמ׳)
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Hall of Fame (Top Rated Books) */}
      {stats.topBooks.length > 0 && (
        <div className="bg-white rounded-3xl p-4 border border-[#EAE1D4] space-y-3">
          <h3 className="text-sm font-bold text-[#231F1D] flex items-center gap-1.5">
            <Award className="w-4 h-4 text-[#D98A2B]" />
            הספרים הכי אהובים
          </h3>
          <div className="space-y-2">
            {stats.topBooks.map((book) => (
              <button
                key={book.id}
                type="button"
                onClick={() => onEditBook(book)}
                className="w-full flex items-center gap-3 p-2 rounded-2xl hover:bg-[#FAF7F2] transition-colors text-right"
              >
                <BookCover
                  title={book.title}
                  author={book.author}
                  coverUrl={book.coverUrl}
                  size="sm"
                />
                <div className="flex-1 min-w-0">
                  <p className="font-serif-he font-bold text-sm text-[#231F1D] truncate">
                    {book.title}
                  </p>
                  <p className="text-xs text-[#6C6259] truncate">
                    {book.author}
                    {book.pages ? ` · ${book.pages} עמ׳` : ""}
                  </p>
                </div>
                <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold bg-[#D98A2B]/15 text-[#9A5D12]">
                  <Star className="w-3 h-3 fill-current" />
                  {book.rating}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
