"use client";

import { useEffect, useRef, useState } from "react";
import {
  Check,
  Loader2,
  Search,
  Trash2,
  X,
  BookMarked,
  Sparkles,
  Tag,
} from "lucide-react";
import { BookCover } from "@/components/BookCover";
import { RatingPicker } from "@/components/RatingPicker";
import type { BookWriteInput } from "@/lib/firestore-client";
import {
  BOOK_GENRES,
  type Book,
  type BookSource,
  type BookStatus,
  type SearchBookResult,
} from "@/types/book";

interface BookFormModalProps {
  open: boolean;
  editingBook: Book | null;
  onClose: () => void;
  onSave: (data: BookWriteInput, existingId?: string) => Promise<void>;
  onDelete?: (bookId: string) => Promise<void>;
}

const STATUS_OPTIONS: Array<{ value: BookStatus; label: string }> = [
  { value: "read", label: "קראתי" },
  { value: "reading", label: "קורא/ת עכשיו" },
  { value: "want_to_read", label: "רוצה לקרוא" },
];

const SOURCE_OPTIONS: Array<{ value: BookSource; label: string }> = [
  { value: "evrit", label: "עברית" },
  { value: "libby", label: "ליבי" },
  { value: "print", label: "מודפס" },
  { value: "other", label: "אחר" },
];

export function BookFormModal({
  open,
  editingBook,
  onClose,
  onSave,
  onDelete,
}: BookFormModalProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchBookResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);

  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [genre, setGenre] = useState<string | null>(null);
  const [detectingGenre, setDetectingGenre] = useState(false);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [rating, setRating] = useState<number | null>(null);
  const [status, setStatus] = useState<BookStatus>("read");
  const [source, setSource] = useState<BookSource | null>("evrit");
  const [libbyId, setLibbyId] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [finishedAt, setFinishedAt] = useState<string>("");

  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const searchAbortRef = useRef<AbortController | null>(null);
  const searchCacheRef = useRef<Map<string, SearchBookResult[]>>(new Map());
  const genreAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSearchQuery("");
    setSearchResults([]);
    setShowDropdown(false);
    setDetectingGenre(false);

    if (editingBook) {
      setTitle(editingBook.title);
      setAuthor(editingBook.author);
      setGenre(editingBook.genre || null);
      setCoverUrl(editingBook.coverUrl);
      setRating(editingBook.rating);
      setStatus(editingBook.status);
      setSource(editingBook.source);
      setLibbyId(editingBook.libbyId);
      setNotes(editingBook.notes);
      setFinishedAt(editingBook.finishedAt || "");
    } else {
      setTitle("");
      setAuthor("");
      setGenre(null);
      setCoverUrl(null);
      setRating(null);
      setStatus("read");
      setSource("evrit");
      setLibbyId(null);
      setNotes("");
      setFinishedAt(new Date().toISOString().slice(0, 10));
    }
  }, [open, editingBook]);

  // Fast debounced autocomplete search with client-side caching
  useEffect(() => {
    if (!open || editingBook) return;
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      setSearching(false);
      return;
    }

    const cached = searchCacheRef.current.get(q);
    if (cached) {
      setSearchResults(cached);
      setShowDropdown(true);
      setSearching(false);
      return;
    }

    const timer = setTimeout(async () => {
      searchAbortRef.current?.abort();
      const ctrl = new AbortController();
      searchAbortRef.current = ctrl;
      setSearching(true);

      try {
        const res = await fetch(
          `/api/books/search?q=${encodeURIComponent(q)}`,
          { signal: ctrl.signal }
        );
        if (!res.ok) throw new Error("Search failed");
        const data = (await res.json()) as { results?: SearchBookResult[] };
        const items = data.results || [];
        searchCacheRef.current.set(q, items);
        setSearchResults(items);
        setShowDropdown(true);
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setSearchResults([]);
        }
      } finally {
        setSearching(false);
      }
    }, 180);

    return () => clearTimeout(timer);
  }, [searchQuery, open, editingBook]);

  const detectGenreInBackground = async (bookTitle: string, bookAuthor: string) => {
    if (!bookTitle.trim()) return;
    genreAbortRef.current?.abort();
    const ctrl = new AbortController();
    genreAbortRef.current = ctrl;
    setDetectingGenre(true);

    try {
      const params = new URLSearchParams({ title: bookTitle.trim() });
      if (bookAuthor.trim()) params.set("author", bookAuthor.trim());
      const res = await fetch(`/api/books/genre?${params.toString()}`, {
        signal: ctrl.signal,
      });
      if (!res.ok) return;
      const data = (await res.json()) as { genre?: string | null };
      if (data.genre) {
        setGenre(data.genre);
      }
    } catch {
      // Ignore abort / network errors
    } finally {
      setDetectingGenre(false);
    }
  };

  if (!open) return null;

  const handleSelectResult = (item: SearchBookResult) => {
    setTitle(item.title);
    setAuthor(item.author);
    setCoverUrl(item.coverUrl);
    if (item.libbyId) {
      setLibbyId(item.libbyId);
      setSource("libby");
    }
    if (item.genre) {
      setGenre(item.genre);
    } else {
      setGenre(null);
      void detectGenreInBackground(item.title, item.author);
    }
    setSearchQuery("");
    setShowDropdown(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError("יש להזין שם ספר");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onSave(
        {
          title: title.trim(),
          author: author.trim(),
          genre,
          coverUrl,
          rating: status === "want_to_read" ? null : rating,
          status,
          source,
          libbyId,
          notes: notes.trim(),
          finishedAt: status === "read" && finishedAt ? finishedAt : null,
        },
        editingBook?.id
      );
      onClose();
    } catch (err) {
      console.error("Book save failed:", err);
      const code = (err as { code?: string })?.code || "";
      if (code === "permission-denied") {
        setError("אין הרשאת שמירה לחשבון זה. נסה/י להתנתק ולהתחבר מחדש.");
      } else if (err instanceof Error && err.message) {
        setError(`שגיאה בשמירת הספר: ${err.message}`);
      } else {
        setError("שגיאה בשמירת הספר. נסה/י שוב.");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!editingBook || !onDelete) return;
    if (!window.confirm(`למחוק את "${editingBook.title}" מהספרייה?`)) return;
    setDeleting(true);
    try {
      await onDelete(editingBook.id);
      onClose();
    } catch (err) {
      console.error(err);
      setError("לא ניתן היה למחוק את הספר.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[2px] p-0 sm:p-4">
      <div
        className="w-full max-w-lg max-h-[92dvh] bg-[#FAF7F2] rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden border border-[#EAE1D4]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 bg-white border-b border-[#EAE1D4]">
          <div className="flex items-center gap-2">
            <BookMarked className="w-5 h-5 text-[#B85038]" />
            <h2 className="font-serif-he text-xl font-bold text-[#231F1D]">
              {editingBook ? "עריכת ספר" : "הוספת ספר חדש"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="סגור"
            className="p-2 rounded-full hover:bg-[#F4EFE7] text-[#6C6259]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <form
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto px-5 py-4 space-y-5"
        >
          {/* Fast Autocomplete Search (for new books) */}
          {!editingBook && (
            <div className="space-y-2 relative">
              <label className="text-xs font-semibold text-[#6C6259] flex items-center gap-1.5">
                <Search className="w-3.5 h-3.5 text-[#B85038]" />
                חיפוש מהיר (ממלא אוטומטית שם, מחבר, כריכה וז&apos;אנר)
              </label>
              <div className="relative">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onFocus={() => {
                    if (searchResults.length > 0) setShowDropdown(true);
                  }}
                  placeholder="הקלד/י שם ספר או מחבר בעברית..."
                  className="w-full h-11 pr-10 pl-10 rounded-xl bg-white border border-[#DED3C3] focus:border-[#B85038] focus:ring-2 focus:ring-[#B85038]/15 outline-none text-sm"
                />
                <Search className="w-4 h-4 text-[#9B8F82] absolute right-3.5 top-3.5" />
                {searching && (
                  <Loader2 className="w-4 h-4 text-[#B85038] animate-spin absolute left-3.5 top-3.5" />
                )}
              </div>

              {showDropdown && searchResults.length > 0 && (
                <div className="bg-white rounded-2xl border border-[#EAE1D4] shadow-lg max-h-60 overflow-y-auto divide-y divide-[#F2ECE2]">
                  {searchResults.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectResult(item)}
                      className="w-full flex items-center gap-3 p-2.5 text-right hover:bg-[#FAF7F2] transition-colors"
                    >
                      <BookCover
                        title={item.title}
                        author={item.author}
                        coverUrl={item.coverUrl}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-sm text-[#231F1D] truncate">
                          {item.title}
                        </p>
                        <p className="text-xs text-[#6C6259] truncate">
                          {item.author || "מחבר לא צוין"}
                        </p>
                        <div className="flex items-center gap-1.5 flex-wrap mt-1">
                          {item.source === "libby" ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#285D4D] bg-[#285D4D]/10 px-2 py-0.5 rounded-full">
                              קיים בליבי בית אריאלה
                              {item.libbyAvailable ? " · זמין!" : ""}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#6C6259] bg-[#F4EFE7] px-2 py-0.5 rounded-full">
                              {item.source === "steimatzky"
                                ? "קטלוג ספרים בעברית"
                                : "מאגר סימניה"}
                            </span>
                          )}
                          {item.genre && (
                            <span className="text-[10px] font-medium text-[#B85038] bg-[#B85038]/10 px-2 py-0.5 rounded-full">
                              {item.genre}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {showDropdown &&
                !searching &&
                searchQuery.trim().length >= 2 &&
                searchResults.length === 0 && (
                  <p className="text-xs text-[#6C6259] px-1">
                    לא נמצאו תוצאות אוטומטיות — אפשר פשוט להזין את הפרטים ידנית למטה.
                  </p>
                )}
            </div>
          )}

          {/* Selected preview + Title & Author */}
          <div className="flex gap-3.5 items-start bg-white p-3.5 rounded-2xl border border-[#EAE1D4]">
            <BookCover
              title={title || "ספר חדש"}
              author={author}
              coverUrl={coverUrl}
              size="md"
            />
            <div className="flex-1 space-y-2.5 min-w-0">
              <div>
                <label className="text-xs font-medium text-[#6C6259] block mb-1">
                  שם הספר *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="למשל: שלוש קומות"
                  className="w-full h-10 px-3 rounded-xl bg-[#FAF7F2] border border-[#E5DACB] focus:border-[#B85038] outline-none text-sm font-medium"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-[#6C6259] block mb-1">
                  סופר/ת
                </label>
                <input
                  type="text"
                  value={author}
                  onChange={(e) => setAuthor(e.target.value)}
                  placeholder="למשל: אשכול נבו"
                  className="w-full h-10 px-3 rounded-xl bg-[#FAF7F2] border border-[#E5DACB] focus:border-[#B85038] outline-none text-sm"
                />
              </div>
            </div>
          </div>

          {/* Genre Picker (auto-filled or selectable) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-sm font-medium text-[#231F1D] flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 text-[#B85038]" />
                ז&apos;אנר
                {detectingGenre && (
                  <span className="text-[11px] font-normal text-[#B85038] inline-flex items-center gap-1">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    מזהה אוטומטית...
                  </span>
                )}
              </label>
              {title.trim().length >= 2 && !detectingGenre && (
                <button
                  type="button"
                  onClick={() => void detectGenreInBackground(title, author)}
                  className="text-[11px] font-semibold text-[#B85038] hover:underline inline-flex items-center gap-1"
                >
                  <Sparkles className="w-3 h-3" />
                  זהה ז&apos;אנר אוטומטית
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {BOOK_GENRES.map((g) => {
                const active = genre === g;
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGenre(active ? null : g)}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium transition-all ${
                      active
                        ? "bg-[#B85038] text-white shadow-xs"
                        : "bg-white text-[#524942] border border-[#EAE1D4] hover:bg-[#F4EFE7]"
                    }`}
                  >
                    {g}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Status */}
          <div className="space-y-2">
            <label className="text-sm font-medium text-[#231F1D]">סטטוס</label>
            <div className="grid grid-cols-3 gap-2">
              {STATUS_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setStatus(opt.value)}
                  className={`h-10 rounded-xl text-sm font-medium transition-all ${
                    status === opt.value
                      ? "bg-[#231F1D] text-white shadow-sm"
                      : "bg-white text-[#524942] border border-[#EAE1D4] hover:bg-[#F4EFE7]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Rating 1-10 */}
          {status !== "want_to_read" && (
            <div className="bg-white p-3.5 rounded-2xl border border-[#EAE1D4]">
              <RatingPicker value={rating} onChange={setRating} />
            </div>
          )}

          {/* Source (e-vrit / Libby / Print) */}
          <div className="space-y-2">
            <label className="text-sm font-medium text-[#231F1D]">
              איפה קראת / מתכנן/ת לקרוא?
            </label>
            <div className="grid grid-cols-4 gap-2">
              {SOURCE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() =>
                    setSource(source === opt.value ? null : opt.value)
                  }
                  className={`h-9 rounded-xl text-xs font-medium transition-all ${
                    source === opt.value
                      ? opt.value === "libby"
                        ? "bg-[#285D4D] text-white"
                        : opt.value === "evrit"
                        ? "bg-[#2F4B8C] text-white"
                        : "bg-[#B85038] text-white"
                      : "bg-white text-[#524942] border border-[#EAE1D4]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Notes (helps AI personalize!) */}
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-[#231F1D] flex items-center gap-1.5">
              הערות אישיות
              <span className="text-[11px] font-normal text-[#6C6259] inline-flex items-center gap-0.5">
                <Sparkles className="w-3 h-3 text-[#D98A2B]" />
                עוזר ל-AI לדייק המלצות
              </span>
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="מה אהבת או פחות התחברת? (למשל: דמויות נהדרות, סוף מפתיע, קצת איטי בהתחלה...)"
              className="w-full p-3 rounded-xl bg-white border border-[#DED3C3] focus:border-[#B85038] outline-none text-sm resize-none"
            />
          </div>

          {/* Finished date */}
          {status === "read" && (
            <div className="flex items-center justify-between bg-white px-3.5 py-2.5 rounded-xl border border-[#EAE1D4]">
              <label className="text-xs font-medium text-[#6C6259]">
                תאריך סיום קריאה (אופציונלי)
              </label>
              <input
                type="date"
                value={finishedAt}
                onChange={(e) => setFinishedAt(e.target.value)}
                className="text-xs bg-transparent text-[#231F1D] outline-none"
              />
            </div>
          )}

          {error && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
              {error}
            </p>
          )}

          {/* Footer actions */}
          <div className="flex items-center gap-2.5 pt-1 pb-2 safe-bottom">
            <button
              type="submit"
              disabled={saving || deleting}
              className="flex-1 h-12 rounded-2xl bg-[#B85038] hover:bg-[#973D28] text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-sm transition-colors disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Check className="w-4 h-4" />
              )}
              {editingBook ? "שמירת שינויים" : "הוספה לספרייה"}
            </button>

            {editingBook && onDelete && (
              <button
                type="button"
                onClick={handleDelete}
                disabled={saving || deleting}
                aria-label="מחק ספר"
                className="h-12 w-12 rounded-2xl bg-red-50 hover:bg-red-100 text-red-700 flex items-center justify-center border border-red-200 transition-colors disabled:opacity-60"
              >
                {deleting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Trash2 className="w-4 h-4" />
                )}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
