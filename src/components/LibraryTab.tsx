"use client";

import { useMemo, useState } from "react";
import {
  BookOpen,
  ExternalLink,
  Plus,
  Search,
  Star,
  Tag,
  Users,
  BookmarkPlus,
  Sparkles,
} from "lucide-react";
import { BookCover } from "@/components/BookCover";
import { buildGoodreadsUrl } from "@/lib/catalogs";
import type { Book, BookStatus, UserProfile } from "@/types/book";

interface LibraryTabProps {
  currentUid: string;
  viewingUid: string;
  profiles: UserProfile[];
  books: Book[];
  loading: boolean;
  onSelectViewingUid: (uid: string) => void;
  onOpenAdd: () => void;
  onEditBook: (book: Book) => void;
  onCopyToMyWantToRead: (book: Book) => Promise<void>;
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
  reading: "קורא/ת עכשיו",
  want_to_read: "רוצה לקרוא",
};

export function LibraryTab({
  currentUid,
  viewingUid,
  profiles,
  books,
  loading,
  onSelectViewingUid,
  onOpenAdd,
  onEditBook,
  onCopyToMyWantToRead,
  onGoToRecommend,
}: LibraryTabProps) {
  const [statusFilter, setStatusFilter] = useState<BookStatus | "all">("all");
  const [genreFilter, setGenreFilter] = useState<string>("all");
  const [searchText, setSearchText] = useState("");
  const [sortBy, setSortBy] = useState<"recent" | "rating" | "title">("recent");

  const isViewingSelf = viewingUid === currentUid;
  const viewingProfile = profiles.find((p) => p.uid === viewingUid);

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

  // Distinct genres present in this library with counts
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
      return b.updatedAt.getTime() - a.updatedAt.getTime();
    });
  }, [books, statusFilter, genreFilter, searchText, sortBy]);

  return (
    <div className="space-y-4">
      {/* Family Switcher (shown when more than 1 family member exists) */}
      {profiles.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
          <Users className="w-4 h-4 text-[#6C6259] shrink-0" />
          {profiles.map((p) => {
            const active = p.uid === viewingUid;
            const isMe = p.uid === currentUid;
            return (
              <button
                key={p.uid}
                type="button"
                onClick={() => {
                  setGenreFilter("all");
                  onSelectViewingUid(p.uid);
                }}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
                  active
                    ? "bg-[#231F1D] text-white shadow-sm"
                    : "bg-white text-[#524942] border border-[#EAE1D4] hover:bg-[#F4EFE7]"
                }`}
              >
                {isMe
                  ? "הספרייה שלי"
                  : `הספרייה של ${p.displayName.split(" ")[0]}`}
              </button>
            );
          })}
        </div>
      )}

      {!isViewingSelf && viewingProfile && (
        <div className="bg-[#285D4D]/10 border border-[#285D4D]/20 text-[#1F4A3D] rounded-2xl px-4 py-2.5 text-xs flex items-center justify-between">
          <span>
            מצב צפייה בספרייה של <strong>{viewingProfile.displayName}</strong>
          </span>
          <button
            type="button"
            onClick={() => onSelectViewingUid(currentUid)}
            className="font-semibold underline"
          >
            חזרה לשלי
          </button>
        </div>
      )}

      {/* Compact Stats Row */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="bg-white rounded-2xl p-3 border border-[#EAE1D4] text-center">
          <p className="text-xl font-bold text-[#231F1D]">{stats.readCount}</p>
          <p className="text-[11px] text-[#6C6259]">נקראו</p>
        </div>
        <div className="bg-white rounded-2xl p-3 border border-[#EAE1D4] text-center">
          <p className="text-xl font-bold text-[#D98A2B] flex items-center justify-center gap-1">
            {stats.avg}
            {stats.avg !== "—" && (
              <Star className="w-4 h-4 fill-[#D98A2B] text-[#D98A2B]" />
            )}
          </p>
          <p className="text-[11px] text-[#6C6259]">ציון ממוצע</p>
        </div>
        <div className="bg-white rounded-2xl p-3 border border-[#EAE1D4] text-center">
          <p className="text-xl font-bold text-[#B85038]">{stats.wantCount}</p>
          <p className="text-[11px] text-[#6C6259]">רוצה לקרוא</p>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="space-y-2.5">
        {/* Status pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {(
            [
              ["all", `הכל (${books.length})`],
              ["read", "קראתי"],
              ["reading", "קורא/ת עכשיו"],
              ["want_to_read", "רוצה לקרוא"],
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

        {/* Genre filter pills (shown dynamically when books have genres) */}
        {availableGenres.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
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
              placeholder="חיפוש בספרייה לפי ספר, מחבר, ז'אנר או הערה..."
              className="w-full h-10 pr-9 pl-3 rounded-xl bg-white border border-[#EAE1D4] focus:border-[#B85038] outline-none text-xs"
            />
            <Search className="w-4 h-4 text-[#9B8F82] absolute right-3 top-3" />
          </div>
          <select
            value={sortBy}
            onChange={(e) =>
              setSortBy(e.target.value as "recent" | "rating" | "title")
            }
            aria-label="מיון"
            className="h-10 px-2.5 rounded-xl bg-white border border-[#EAE1D4] text-xs text-[#524942] outline-none"
          >
            <option value="recent">אחרונים</option>
            <option value="rating">לפי ציון</option>
            <option value="title">א–ת</option>
          </select>
        </div>
      </div>

      {/* Book List */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-28 rounded-2xl bg-white/70 border border-[#EAE1D4] animate-pulse"
            />
          ))}
        </div>
      ) : filteredBooks.length === 0 ? (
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
                ? "הוסף/י כמה ספרים שקראת עם ציון 1–10 כדי שה-AI ילמד את הטעם שלך."
                : "נסה/י לשנות את הסינון או מילת החיפוש."}
            </p>
          </div>
          {isViewingSelf && books.length === 0 && (
            <div className="flex flex-wrap justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={onOpenAdd}
                className="px-4 py-2.5 rounded-xl bg-[#B85038] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm"
              >
                <Plus className="w-4 h-4" />
                הוספת ספר ראשון
              </button>
              <button
                type="button"
                onClick={onGoToRecommend}
                className="px-4 py-2.5 rounded-xl bg-[#FAF7F2] text-[#231F1D] border border-[#EAE1D4] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Sparkles className="w-4 h-4 text-[#D98A2B]" />
                קבלת המלצות AI
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredBooks.map((book) => {
            const srcBadge = book.source ? SOURCE_LABELS[book.source] : null;
            const evritUrl = `https://www.e-vrit.co.il/?search=${encodeURIComponent(book.title)}`;
            const libbyUrl = book.libbyId
              ? `https://telaviv.overdrive.com/media/${encodeURIComponent(book.libbyId)}`
              : `https://telaviv.overdrive.com/search?query=${encodeURIComponent(book.title)}`;
            const goodreadsUrl = buildGoodreadsUrl(
              book.title,
              book.author,
              book.englishTitle,
              book.englishAuthor
            );

            return (
              <div
                key={book.id}
                onClick={() => isViewingSelf && onEditBook(book)}
                className={`bg-white rounded-2xl p-3.5 border border-[#EAE1D4] flex gap-3.5 transition-all ${
                  isViewingSelf
                    ? "cursor-pointer hover:border-[#D4C5B2] active:scale-[0.99]"
                    : ""
                }`}
              >
                <BookCover
                  title={book.title}
                  author={book.author}
                  coverUrl={book.coverUrl}
                  size="md"
                />

                <div className="flex-1 min-w-0 flex flex-col justify-between">
                  <div>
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

                  <div className="flex items-center justify-between gap-2 mt-2.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#F4EFE7] text-[#524942]">
                        {STATUS_LABELS[book.status]}
                      </span>
                      {book.genre && (
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#B85038]/10 text-[#973D28]">
                          {book.genre}
                        </span>
                      )}
                      {srcBadge && (
                        <span
                          className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${srcBadge.className}`}
                        >
                          {srcBadge.text}
                        </span>
                      )}
                      {book.pages && (
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#FAF7F2] text-[#6C6259] border border-[#EAE1D4]">
                          {book.pages} עמ׳
                        </span>
                      )}
                    </div>

                    {!isViewingSelf ? (
                      <div
                        className="flex items-center gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <a
                          href={goodreadsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[10px] font-semibold text-[#5B442A] bg-[#F4EFE7] px-2 py-1 rounded-lg inline-flex items-center gap-0.5"
                        >
                          GR
                          <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                        <button
                          type="button"
                          onClick={() => onCopyToMyWantToRead(book)}
                          className="text-[11px] font-semibold text-[#B85038] bg-[#B85038]/10 hover:bg-[#B85038]/15 px-2.5 py-1 rounded-lg inline-flex items-center gap-1"
                        >
                          <BookmarkPlus className="w-3.5 h-3.5" />
                          שמירה אצלי
                        </button>
                      </div>
                    ) : (
                      <div
                        className="flex items-center gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {book.status === "want_to_read" && (
                          <>
                            <a
                              href={evritUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[10px] font-semibold text-[#2F4B8C] bg-[#2F4B8C]/10 px-2 py-1 rounded-lg inline-flex items-center gap-0.5"
                            >
                              עברית
                              <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                            <a
                              href={libbyUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[10px] font-semibold text-[#285D4D] bg-[#285D4D]/10 px-2 py-1 rounded-lg inline-flex items-center gap-0.5"
                            >
                              ליבי
                              <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          </>
                        )}
                        <a
                          href={goodreadsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="צפייה ב-Goodreads"
                          className="text-[10px] font-semibold text-[#5B442A] bg-[#F4EFE7] hover:bg-[#EAE1D4] px-2 py-1 rounded-lg inline-flex items-center gap-0.5 transition-colors"
                        >
                          Goodreads
                          <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
