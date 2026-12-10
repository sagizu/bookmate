"use client";

import { useEffect, useRef, useState } from "react";
import {
  BookMarked,
  Check,
  ExternalLink,
  FileText,
  Layers,
  Loader2,
  Plus,
  Search,
  Share2,
  Sparkles,
  Star,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { BookCover } from "@/components/BookCover";
import { RatingPicker } from "@/components/RatingPicker";
import {
  buildGoodreadsUrl,
  isBookAlreadyInLibrary,
} from "@/lib/book-urls";
import { generateBookRecCardBlob, shareOrDownloadCard } from "@/lib/share-card";
import { buildAddBookDeepLink } from "@/lib/shelf-share";
import type { BookWriteInput } from "@/lib/firestore-client";
import {
  BOOK_GENRES,
  type Book,
  type BookSource,
  type BookStatus,
  type SearchBookResult,
  type SeriesSearchResponse,
} from "@/types/book";

interface BookFormModalProps {
  open: boolean;
  editingBook: Book | null;
  prefillBook?: { title: string; author?: string } | null;
  existingBooks: Book[];
  getIdToken: () => Promise<string>;
  onClose: () => void;
  onSave: (data: BookWriteInput, existingId?: string) => Promise<void>;
  onSaveSeries: (books: BookWriteInput[]) => Promise<void>;
  onDelete?: (bookId: string) => Promise<void>;
  onNotify?: (msg: string) => void;
}

const STATUS_OPTIONS: Array<{ value: BookStatus; label: string; short: string }> = [
  { value: "read", label: "קראתי", short: "קראתי" },
  { value: "reading", label: "קריאה עכשיו", short: "בקריאה" },
  { value: "want_to_read", label: "רוצה לקרוא", short: "רוצה" },
  { value: "dnf", label: "נטשתי באמצע", short: "נטשתי" },
];

const SOURCE_OPTIONS: Array<{ value: BookSource; label: string }> = [
  { value: "evrit", label: "עברית" },
  { value: "libby", label: "ליבי" },
  { value: "print", label: "מודפס" },
  { value: "other", label: "אחר" },
];

interface CachedSearch {
  results: SearchBookResult[];
  suggestions: string[];
}

interface SeriesDraftItem {
  key: string;
  order: number;
  title: string;
  pages: number | null;
  englishTitle: string | null;
  englishAuthor: string | null;
  coverUrl: string | null;
  libbyId: string | null;
  verifiedInHebrew?: boolean;
  selected: boolean;
  alreadyInLibrary: boolean;
  status: BookStatus;
  rating: number | null;
}

function getLocalDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function BookFormModal({
  open,
  editingBook,
  prefillBook,
  existingBooks,
  getIdToken,
  onClose,
  onSave,
  onSaveSeries,
  onDelete,
  onNotify,
}: BookFormModalProps) {
  const [mode, setMode] = useState<"single" | "series">("single");

  // Single book search state
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchBookResult[]>([]);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [searching, setSearching] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);

  // Single book form fields
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [genre, setGenre] = useState<string | null>(null);
  const [pages, setPages] = useState<string>("");
  const [englishTitle, setEnglishTitle] = useState<string | null>(null);
  const [englishAuthor, setEnglishAuthor] = useState<string | null>(null);
  const [seriesName, setSeriesName] = useState("");
  const [seriesOrder, setSeriesOrder] = useState("");
  const [detectingMeta, setDetectingMeta] = useState(false);
  const [metaNotice, setMetaNotice] = useState<string | null>(null);
  const [pagesLookupState, setPagesLookupState] = useState<
    "idle" | "hebrew" | "not_found"
  >("idle");
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [rating, setRating] = useState<number | null>(null);
  const [status, setStatus] = useState<BookStatus>("read");
  const [source, setSource] = useState<BookSource | null>("evrit");
  const [libbyId, setLibbyId] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [finishedAt, setFinishedAt] = useState<string>("");

  // Series mode state
  const [seriesQuery, setSeriesQuery] = useState("");
  const [searchingSeries, setSearchingSeries] = useState(false);
  const [seriesDraftName, setSeriesDraftName] = useState("");
  const [seriesDraftAuthor, setSeriesDraftAuthor] = useState("");
  const [seriesDraftGenre, setSeriesDraftGenre] = useState<string | null>(null);
  const [seriesDraftSource, setSeriesDraftSource] = useState<BookSource | null>(
    "evrit"
  );
  const [seriesItems, setSeriesItems] = useState<SeriesDraftItem[]>([]);
  const [expandedRatingKey, setExpandedRatingKey] = useState<string | null>(null);
  const [seriesError, setSeriesError] = useState<string | null>(null);

  // Shared action state
  const [saving, setSaving] = useState(false);
  const [sharingCard, setSharingCard] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const searchAbortRef = useRef<AbortController | null>(null);
  const searchCacheRef = useRef<Map<string, CachedSearch>>(new Map());
  const metaAbortRef = useRef<AbortController | null>(null);
  const seriesAbortRef = useRef<AbortController | null>(null);
  const submitLockRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Lock body scroll + Escape key close + abort pending fetches ONLY when open toggles
  useEffect(() => {
    if (!open) {
      searchAbortRef.current?.abort();
      metaAbortRef.current?.abort();
      seriesAbortRef.current?.abort();
      return;
    }

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
      searchAbortRef.current?.abort();
      metaAbortRef.current?.abort();
      seriesAbortRef.current?.abort();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSeriesError(null);
    setMetaNotice(null);
    setPagesLookupState("idle");
    setConfirmDelete(false);
    setSearchQuery("");
    setSearchResults([]);
    setSuggestions([]);
    setShowDropdown(false);
    setDetectingMeta(false);
    setExpandedRatingKey(null);
    submitLockRef.current = false;

    if (editingBook) {
      setMode("single");
      setTitle(editingBook.title);
      setAuthor(editingBook.author);
      setGenre(editingBook.genre || null);
      setPages(editingBook.pages ? String(editingBook.pages) : "");
      setEnglishTitle(editingBook.englishTitle || null);
      setEnglishAuthor(editingBook.englishAuthor || null);
      setSeriesName(editingBook.seriesName || "");
      setSeriesOrder(
        editingBook.seriesOrder ? String(editingBook.seriesOrder) : ""
      );
      setCoverUrl(editingBook.coverUrl);
      setRating(editingBook.rating);
      setStatus(editingBook.status);
      setSource(editingBook.source);
      setLibbyId(editingBook.libbyId);
      setNotes(editingBook.notes);
      setFinishedAt(editingBook.finishedAt || "");
    } else {
      setMode("single");
      const initTitle = prefillBook?.title?.trim() || "";
      const initAuthor = prefillBook?.author?.trim() || "";
      setTitle(initTitle);
      setAuthor(initAuthor);
      setGenre(null);
      setPages("");
      setEnglishTitle(null);
      setEnglishAuthor(null);
      setSeriesName("");
      setSeriesOrder("");
      setCoverUrl(null);
      setRating(null);
      setStatus(initTitle ? "want_to_read" : "read");
      setSource("evrit");
      setLibbyId(null);
      setNotes("");
      setFinishedAt(getLocalDateString());

      // Reset series draft
      setSeriesQuery("");
      setSeriesDraftName("");
      setSeriesDraftAuthor("");
      setSeriesDraftGenre(null);
      setSeriesDraftSource("evrit");
      setSeriesItems([]);

      if (initTitle) {
        void detectMetadataInBackground(initTitle, initAuthor, false, false, false);
      }
    }
  }, [open, editingBook, prefillBook]);

  // Auto-reset 2-tap delete confirm after 3.5s
  useEffect(() => {
    if (!confirmDelete) return;
    const t = setTimeout(() => setConfirmDelete(false), 3500);
    return () => clearTimeout(t);
  }, [confirmDelete]);

  // Fast debounced prefix autocomplete with client-side cache (never caches empty results)
  useEffect(() => {
    if (!open || editingBook || mode !== "single") return;
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      setSuggestions([]);
      setSearching(false);
      return;
    }

    const cached = searchCacheRef.current.get(q);
    if (cached) {
      setSearchResults(cached.results);
      setSuggestions(cached.suggestions);
      setShowDropdown(true);
      setSearching(false);
      return;
    }

    const timer = setTimeout(async () => {
      searchAbortRef.current?.abort();
      const ctrl = new AbortController();
      searchAbortRef.current = ctrl;
      setSearching(true);
      setShowDropdown(true);

      try {
        const res = await fetch(
          `/api/books/search?q=${encodeURIComponent(q)}`,
          { signal: ctrl.signal }
        );
        if (!res.ok) throw new Error("Search failed");
        const data = (await res.json()) as {
          results?: SearchBookResult[];
          suggestions?: string[];
        };
        const payload: CachedSearch = {
          results: data.results || [],
          suggestions: data.suggestions || [],
        };
        if (payload.results.length > 0 || payload.suggestions.length > 0) {
          searchCacheRef.current.set(q, payload);
        }
        if (searchAbortRef.current === ctrl) {
          setSearchResults(payload.results);
          setSuggestions(payload.suggestions);
          setShowDropdown(true);
        }
      } catch (err) {
        if ((err as Error).name !== "AbortError" && searchAbortRef.current === ctrl) {
          setSearchResults([]);
          setSuggestions([]);
        }
      } finally {
        if (searchAbortRef.current === ctrl) {
          setSearching(false);
        }
      }
    }, 220);

    return () => clearTimeout(timer);
  }, [searchQuery, open, editingBook, mode]);

  const detectMetadataInBackground = async (
    bookTitle: string,
    bookAuthor: string,
    keepExistingGenre = false,
    manualTrigger = false,
    hasCoverAlready = false
  ) => {
    if (!bookTitle.trim()) return;
    metaAbortRef.current?.abort();
    const ctrl = new AbortController();
    metaAbortRef.current = ctrl;
    setDetectingMeta(true);
    setMetaNotice(null);

    try {
      const token = await getIdToken();
      const params = new URLSearchParams({ title: bookTitle.trim() });
      if (bookAuthor.trim()) params.set("author", bookAuthor.trim());
      if (hasCoverAlready) params.set("skipCover", "1");
      const res = await fetch(`/api/books/metadata?${params.toString()}`, {
        signal: ctrl.signal,
        cache: "no-store",
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!res.ok) {
        if (manualTrigger && metaAbortRef.current === ctrl) {
          setMetaNotice("לא הצלחנו להשלים פרטים כרגע — אפשר להזין ידנית.");
        }
        return;
      }
      const data = (await res.json()) as {
        genre?: string | null;
        pages?: number | null;
        englishTitle?: string | null;
        englishAuthor?: string | null;
        seriesName?: string | null;
        seriesOrder?: number | null;
        coverUrl?: string | null;
      };
      if (metaAbortRef.current !== ctrl) return;

      let filledCount = 0;
      if (data.genre && (!keepExistingGenre || manualTrigger)) {
        setGenre(data.genre);
        filledCount++;
      }
      if (data.pages) {
        setPages((prev) => {
          if (manualTrigger || !prev) {
            setPagesLookupState("hebrew");
            return String(data.pages);
          }
          return prev;
        });
        filledCount++;
      } else if (manualTrigger || !pages) {
        setPagesLookupState("not_found");
      }
      if (data.coverUrl) {
        setCoverUrl((prev) => (manualTrigger || !prev ? data.coverUrl! : prev));
        filledCount++;
      }
      if (data.englishTitle) {
        setEnglishTitle(data.englishTitle);
        filledCount++;
      }
      if (data.englishAuthor) {
        setEnglishAuthor(data.englishAuthor);
      }
      if (data.seriesName) {
        setSeriesName((prev) => (manualTrigger || !prev ? data.seriesName! : prev));
      }
      if (data.seriesOrder) {
        setSeriesOrder((prev) =>
          manualTrigger || !prev ? String(data.seriesOrder) : prev
        );
      }

      if (manualTrigger) {
        setMetaNotice(
          filledCount > 0
            ? "פרטי הספר הושלמו אוטומטית!"
            : "לא נמצא מידע נוסף — אפשר לעדכן ידנית."
        );
      }
    } catch (err) {
      if (
        (err as Error).name !== "AbortError" &&
        manualTrigger &&
        metaAbortRef.current === ctrl
      ) {
        setMetaNotice("שגיאה בהשלמת הפרטים — אפשר להזין ידנית.");
      }
    } finally {
      if (metaAbortRef.current === ctrl) {
        setDetectingMeta(false);
      }
    }
  };

  if (!open) return null;

  const handleSelectResult = (item: SearchBookResult) => {
    setTitle(item.title);
    setAuthor(item.author);
    setCoverUrl(item.coverUrl);
    setPages("");
    setEnglishTitle(null);
    setEnglishAuthor(null);
    setSeriesName("");
    setSeriesOrder("");
    setMetaNotice(null);
    // Always reset libbyId so switching from a Libby item to Steimatzky doesn't leak old libbyId
    setLibbyId(item.libbyId || null);
    if (item.libbyId) {
      setSource("libby");
    }
    const hasGenre = Boolean(item.genre);
    setGenre(item.genre || null);
    void detectMetadataInBackground(
      item.title,
      item.author,
      hasGenre,
      false,
      Boolean(item.coverUrl)
    );
    setSearchQuery("");
    setShowDropdown(false);
  };

  const handleSearchSeries = async (
    e?: React.FormEvent,
    overrideQuery?: string
  ) => {
    e?.preventDefault();
    const q = (overrideQuery ?? seriesQuery).trim();
    if (overrideQuery !== undefined) setSeriesQuery(overrideQuery);
    if (q.length < 2) {
      setSeriesError("יש להזין שם סדרה לחיפוש (למשל: טרילוגיית החוק הראשון)");
      return;
    }

    seriesAbortRef.current?.abort();
    const ctrl = new AbortController();
    seriesAbortRef.current = ctrl;
    setSearchingSeries(true);
    setSeriesError(null);
    setExpandedRatingKey(null);
    try {
      const token = await getIdToken();
      const res = await fetch(`/api/books/series?q=${encodeURIComponent(q)}`, {
        signal: ctrl.signal,
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      const contentType = res.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) {
        throw new Error("החיפוש לקח יותר מדי זמן. אפשר לנסות שוב בעוד רגע.");
      }
      const data = (await res.json()) as Partial<SeriesSearchResponse> & {
        error?: string;
      };
      if (seriesAbortRef.current !== ctrl) return;
      if (!res.ok || !data.books || data.books.length === 0) {
        throw new Error(data.error || "לא נמצאו ספרים לסדרה זו");
      }

      const sName = data.seriesName || q;
      setSeriesDraftName(sName);
      setSeriesDraftAuthor(data.author || "");
      setSeriesDraftGenre(data.genre || null);

      const items: SeriesDraftItem[] = data.books.map((b, idx) => {
        const exists = isBookAlreadyInLibrary(
          {
            title: b.title,
            englishTitle: b.englishTitle,
            seriesName: sName,
            seriesOrder: b.order,
          },
          existingBooks
        );
        return {
          key: `${b.order}-${idx}-${b.title}`,
          order: b.order,
          title: b.title,
          pages: b.pages,
          englishTitle: b.englishTitle,
          englishAuthor: b.englishAuthor,
          coverUrl: b.coverUrl,
          libbyId: b.libbyId,
          verifiedInHebrew: b.verifiedInHebrew,
          selected: !exists,
          alreadyInLibrary: exists,
          status: "read",
          rating: null,
        };
      });

      setSeriesItems(items);
    } catch (err) {
      if ((err as Error).name !== "AbortError" && seriesAbortRef.current === ctrl) {
        setSeriesError(
          err instanceof Error
            ? err.message
            : "שגיאה בחיפוש הסדרה. אפשר לנסות שוב."
        );
      }
    } finally {
      if (seriesAbortRef.current === ctrl) {
        setSearchingSeries(false);
      }
    }
  };

  const handleAddManualSeriesVolume = () => {
    const nextOrder =
      seriesItems.length > 0
        ? Math.max(...seriesItems.map((x) => x.order)) + 1
        : 1;
    setSeriesItems((prev) => [
      ...prev,
      {
        key: `manual-${Date.now()}`,
        order: nextOrder,
        title: "",
        pages: null,
        englishTitle: null,
        englishAuthor: null,
        coverUrl: null,
        libbyId: null,
        selected: true,
        alreadyInLibrary: false,
        status: "want_to_read",
        rating: null,
      },
    ]);
  };

  const applyBulkSeriesStatus = (nextStatus: BookStatus) => {
    setSeriesItems((prev) =>
      prev.map((item) =>
        item.selected
          ? {
              ...item,
              status: nextStatus,
              rating: nextStatus === "want_to_read" ? null : item.rating,
            }
          : item
      )
    );
  };

  const selectedSeriesCount = seriesItems.filter(
    (item) => item.selected && item.title.trim().length > 0
  ).length;

  const handleSubmitSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current) return;
    if (!title.trim()) {
      setError("יש להזין שם ספר");
      return;
    }

    const parsedPages = pages.trim() ? parseInt(pages.trim(), 10) : null;
    if (parsedPages !== null && (parsedPages < 1 || parsedPages > 10000)) {
      setError("מספר העמודים חייב להיות בין 1 ל-10,000");
      return;
    }
    const parsedOrder = seriesOrder.trim()
      ? parseInt(seriesOrder.trim(), 10)
      : null;

    submitLockRef.current = true;
    setSaving(true);
    setError(null);
    try {
      await onSave(
        {
          title: title.trim(),
          author: author.trim(),
          genre,
          pages: parsedPages,
          englishTitle,
          englishAuthor,
          seriesName: seriesName.trim() || null,
          seriesOrder:
            seriesName.trim() && parsedOrder && parsedOrder >= 1 && parsedOrder <= 100
              ? parsedOrder
              : null,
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
        setError("אין הרשאת שמירה לחשבון זה. אפשר להתנתק ולהתחבר מחדש.");
      } else if (err instanceof Error && err.message) {
        setError(`שגיאה בשמירת הספר: ${err.message}`);
      } else {
        setError("שגיאה בשמירת הספר. אפשר לנסות שוב.");
      }
    } finally {
      setSaving(false);
      submitLockRef.current = false;
    }
  };

  const handleSubmitSeries = async () => {
    if (submitLockRef.current) return;
    const chosen = seriesItems.filter(
      (item) => item.selected && item.title.trim().length > 0
    );
    if (chosen.length === 0) {
      setSeriesError("יש לבחור לפחות ספר אחד מהסדרה להוספה.");
      return;
    }

    submitLockRef.current = true;
    setSaving(true);
    setSeriesError(null);
    try {
      const today = getLocalDateString();
      const sName = seriesDraftName.trim() || seriesQuery.trim() || null;
      const payloads: BookWriteInput[] = chosen.map((item) => ({
        title: item.title.trim(),
        author: seriesDraftAuthor.trim(),
        genre: seriesDraftGenre,
        pages: item.pages,
        englishTitle: item.englishTitle,
        englishAuthor: item.englishAuthor,
        seriesName: sName,
        seriesOrder: item.order,
        coverUrl: item.coverUrl,
        rating: item.status === "want_to_read" ? null : item.rating,
        status: item.status,
        notes: "",
        source: item.libbyId ? "libby" : seriesDraftSource,
        libbyId: item.libbyId,
        finishedAt: item.status === "read" ? today : null,
      }));
      await onSaveSeries(payloads);
      onClose();
    } catch (err) {
      console.error("Series save failed:", err);
      setSeriesError("לא הצלחנו לשמור את הסדרה כרגע. אפשר לנסות שוב.");
    } finally {
      setSaving(false);
      submitLockRef.current = false;
    }
  };

  const handleDeleteClick = async () => {
    if (!editingBook || !onDelete) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setDeleting(true);
    try {
      await onDelete(editingBook.id);
      onClose();
    } catch (err) {
      console.error(err);
      setError("לא ניתן היה למחוק את הספר.");
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  const handleShareBookCard = async () => {
    if (!editingBook || sharingCard) return;
    setSharingCard(true);
    try {
      const origin =
        typeof window !== "undefined"
          ? window.location.origin
          : "https://bookmate-il.vercel.app";
      const deepLink = buildAddBookDeepLink(origin, editingBook.title, editingBook.author);
      const blob = await generateBookRecCardBlob(editingBook);
      const result = await shareOrDownloadCard(
        blob,
        `bookmate-${editingBook.title.slice(0, 24)}.png`,
        `המלצת ספר: ${editingBook.title}`,
        `ממליץ על "${editingBook.title}"${editingBook.author ? ` מאת ${editingBook.author}` : ""}${editingBook.rating ? ` (${editingBook.rating}/10 ★)` : ""} — לשמירה בלחיצה ב-BookMate:\n${deepLink}`
      );
      if (result === "downloaded") {
        onNotify?.("כרטיס ההמלצה הורד כתמונה — אפשר לשלוח בוואטסאפ או בסטורי!");
      }
    } catch {
      onNotify?.("לא הצלחנו ליצור כרטיס תמונה כרגע.");
    } finally {
      setSharingCard(false);
    }
  };

  const goodreadsPreviewUrl = title.trim()
    ? buildGoodreadsUrl(title, author, englishTitle, englishAuthor)
    : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[92dvh] bg-[#FAF7F2] rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden border border-[#EAE1D4]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile Drag Handle */}
        <div className="bg-white pt-2 sm:hidden">
          <div className="w-10 h-1 rounded-full bg-[#DED3C3] mx-auto" />
        </div>

        {/* Header + Mode Switcher */}
        <div className="px-5 py-3.5 bg-white border-b border-[#EAE1D4] space-y-3 shrink-0">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              {mode === "series" ? (
                <Layers className="w-5 h-5 text-[#B85038]" />
              ) : (
                <BookMarked className="w-5 h-5 text-[#B85038]" />
              )}
              <h2 className="font-serif-he text-xl font-bold text-[#231F1D]">
                {editingBook
                  ? "עריכת ספר"
                  : mode === "series"
                  ? "הוספת סדרת ספרים"
                  : "הוספת ספר חדש"}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="סגירה"
              className="p-2 rounded-full hover:bg-[#F4EFE7] text-[#6C6259]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Segmented Control (only when adding) */}
          {!editingBook && (
            <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-[#F4EFE7]">
              <button
                type="button"
                onClick={() => setMode("single")}
                className={`h-9 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                  mode === "single"
                    ? "bg-white text-[#231F1D] shadow-xs"
                    : "text-[#6C6259] hover:text-[#231F1D]"
                }`}
              >
                <BookMarked className="w-3.5 h-3.5" />
                ספר בודד
              </button>
              <button
                type="button"
                onClick={() => setMode("series")}
                className={`h-9 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                  mode === "series"
                    ? "bg-white text-[#B85038] shadow-xs"
                    : "text-[#6C6259] hover:text-[#231F1D]"
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                סדרת ספרים
              </button>
            </div>
          )}
        </div>

        {/* ============================================================
            MODE 1: SINGLE BOOK FORM
           ============================================================ */}
        {mode === "single" ? (
          <>
            <form
              id="single-book-form"
              onSubmit={handleSubmitSingle}
              className="flex-1 overflow-y-auto px-5 py-4 space-y-5"
            >
              {/* Fast Prefix Autocomplete Search (for new books) */}
              {!editingBook && (
                <div className="space-y-2 relative">
                  <label className="text-xs font-semibold text-[#6C6259] flex items-center gap-1.5">
                    <Search className="w-3.5 h-3.5 text-[#B85038]" />
                    חיפוש מהיר (ממלא שם, מחבר, כריכה, ז&apos;אנר, עמודים וסדרה)
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      onFocus={() => {
                        if (searchResults.length > 0 || suggestions.length > 0) {
                          setShowDropdown(true);
                        }
                      }}
                      placeholder="הקלדת שם ספר או מחבר לחיפוש..."
                      className="w-full h-11 pr-10 pl-10 rounded-xl bg-white border border-[#DED3C3] focus:border-[#B85038] focus:ring-2 focus:ring-[#B85038]/15 outline-none text-[16px] sm:text-sm"
                    />
                    <Search className="w-4 h-4 text-[#9B8F82] absolute right-3.5 top-3.5" />
                    {searching ? (
                      <Loader2 className="w-4 h-4 text-[#B85038] animate-spin absolute left-3.5 top-3.5" />
                    ) : searchQuery ? (
                      <button
                        type="button"
                        onClick={() => {
                          searchAbortRef.current?.abort();
                          setSearchQuery("");
                          setSearchResults([]);
                          setSuggestions([]);
                          setShowDropdown(false);
                        }}
                        aria-label="ניקוי חיפוש"
                        className="p-1.5 text-[#9B8F82] hover:text-[#231F1D] absolute left-2 top-2"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    ) : null}
                  </div>

                  {showDropdown &&
                    (suggestions.length > 0 || searchResults.length > 0) && (
                      <div className="bg-white rounded-2xl border border-[#EAE1D4] shadow-lg max-h-72 overflow-y-auto divide-y divide-[#F2ECE2]">
                        {suggestions.length > 0 && (
                          <div className="p-2.5 bg-[#FAF7F2]/70 flex items-center gap-1.5 flex-wrap">
                            <span className="text-[10px] font-semibold text-[#6C6259]">
                              השלמות:
                            </span>
                            {suggestions.slice(0, 4).map((s) => (
                              <button
                                key={s}
                                type="button"
                                onClick={() => setSearchQuery(s)}
                                className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-white border border-[#DED3C3] hover:border-[#B85038] text-[#231F1D] transition-colors"
                              >
                                {s}
                              </button>
                            ))}
                          </div>
                        )}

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
                                    קיים בליבי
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
                    searchResults.length === 0 &&
                    suggestions.length === 0 && (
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
                      onChange={(e) => {
                        const next = e.target.value;
                        setTitle(next);
                        metaAbortRef.current?.abort();
                        setDetectingMeta(false);
                        setEnglishTitle(null);
                        setEnglishAuthor(null);
                        setLibbyId(null);
                        if (!editingBook) {
                          setCoverUrl(null);
                        }
                      }}
                      placeholder="למשל: שלוש קומות"
                      className="w-full h-10 px-3 rounded-xl bg-[#FAF7F2] border border-[#E5DACB] focus:border-[#B85038] outline-none text-[16px] sm:text-sm font-medium"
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
                      className="w-full h-10 px-3 rounded-xl bg-[#FAF7F2] border border-[#E5DACB] focus:border-[#B85038] outline-none text-[16px] sm:text-sm"
                    />
                  </div>
                </div>
              </div>

              {/* Genre Picker */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-sm font-medium text-[#231F1D] flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5 text-[#B85038]" />
                    ז&apos;אנר
                    {detectingMeta && (
                      <span className="text-[11px] font-normal text-[#B85038] inline-flex items-center gap-1">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        משלים פרטים...
                      </span>
                    )}
                  </label>
                  {title.trim().length >= 2 && !detectingMeta && (
                    <button
                      type="button"
                      onClick={() =>
                        void detectMetadataInBackground(
                          title,
                          author,
                          false,
                          true,
                          false
                        )
                      }
                      className="text-[11px] font-semibold text-[#B85038] hover:underline inline-flex items-center gap-1"
                    >
                      <Sparkles className="w-3 h-3" />
                      השלמה אוטומטית
                    </button>
                  )}
                </div>

                {metaNotice && (
                  <p className="text-[11px] text-[#285D4D] bg-[#285D4D]/10 px-3 py-1.5 rounded-xl">
                    {metaNotice}
                  </p>
                )}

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

              {/* Pages + Goodreads Preview Row */}
              <div className="space-y-1">
                <div className="grid grid-cols-[1.35fr_1fr] gap-2">
                  <div className="bg-white px-3 py-2.5 rounded-xl border border-[#EAE1D4] flex items-center justify-between gap-1.5 min-w-0">
                    <label className="text-xs font-medium text-[#6C6259] inline-flex items-center gap-1 shrink-0">
                      <FileText className="w-3.5 h-3.5 text-[#9B8F82] shrink-0" />
                      <span>עמודים</span>
                      {pagesLookupState === "hebrew" && pages && (
                        <span className="text-[10px] font-semibold text-[#285D4D] bg-[#285D4D]/10 px-1.5 py-0.5 rounded-full">
                          עברית
                        </span>
                      )}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={10000}
                      inputMode="numeric"
                      value={pages}
                      onChange={(e) => {
                        setPages(e.target.value);
                        setPagesLookupState("idle");
                      }}
                      placeholder="ידני"
                      className="w-16 min-w-0 text-left text-[16px] sm:text-xs font-semibold bg-[#FAF7F2] px-1.5 py-1 rounded-lg border border-[#E5DACB] outline-none"
                    />
                  </div>

                  {goodreadsPreviewUrl ? (
                    <a
                      href={goodreadsPreviewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="bg-[#F4EFE7] hover:bg-[#EAE1D4] px-3.5 py-2.5 rounded-xl border border-[#E2D6C5] flex items-center justify-center gap-1.5 text-xs font-semibold text-[#5B442A] transition-colors"
                    >
                      <span>Goodreads</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  ) : (
                    <div className="bg-[#FAF7F2] px-3.5 py-2.5 rounded-xl border border-dashed border-[#E2D6C5] flex items-center justify-center text-[11px] text-[#9B8F82]">
                      קישור Goodreads
                    </div>
                  )}
                </div>
                {pagesLookupState === "not_found" && !pages && (
                  <p className="text-[11px] text-[#9B8F82] px-1">
                    לא נמצא מספר עמודים למהדורה העברית — אפשר להזין ידנית
                  </p>
                )}
              </div>

              {/* Optional Series Link Row */}
              <div className="grid grid-cols-3 gap-2 bg-white p-3 rounded-xl border border-[#EAE1D4]">
                <div className="col-span-2">
                  <label className="text-[11px] font-medium text-[#6C6259] block mb-1">
                    סדרה (אופציונלי)
                  </label>
                  <input
                    type="text"
                    value={seriesName}
                    onChange={(e) => setSeriesName(e.target.value)}
                    placeholder="למשל: עוזרת הבית"
                    className="w-full h-9 px-2.5 rounded-lg bg-[#FAF7F2] border border-[#E5DACB] outline-none text-[16px] sm:text-xs"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-medium text-[#6C6259] block mb-1">
                    ספר מס&apos;
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    inputMode="numeric"
                    value={seriesOrder}
                    onChange={(e) => setSeriesOrder(e.target.value)}
                    placeholder="1"
                    className="w-full h-9 px-2.5 rounded-lg bg-[#FAF7F2] border border-[#E5DACB] outline-none text-[16px] sm:text-xs text-center"
                  />
                </div>
              </div>

              {/* Status */}
              <div className="space-y-2">
                <label className="text-sm font-medium text-[#231F1D]">
                  סטטוס
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {STATUS_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setStatus(opt.value)}
                      className={`h-10 rounded-xl text-xs sm:text-sm font-medium transition-all ${
                        status === opt.value
                          ? opt.value === "dnf"
                            ? "bg-amber-700 text-white shadow-sm"
                            : "bg-[#231F1D] text-white shadow-sm"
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

              {/* Source */}
              <div className="space-y-2">
                <label className="text-sm font-medium text-[#231F1D]">
                  מקור הקריאה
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

              {/* Notes */}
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
                  className="w-full p-3 rounded-xl bg-white border border-[#DED3C3] focus:border-[#B85038] outline-none text-[16px] sm:text-sm resize-none"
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
                    className="text-[16px] sm:text-xs bg-transparent text-[#231F1D] outline-none"
                  />
                </div>
              )}

              {error && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                  {error}
                </p>
              )}
            </form>

            {/* Sticky Bottom Footer (Single Mode) */}
            <div className="shrink-0 bg-white border-t border-[#EAE1D4] px-5 py-3 safe-bottom flex items-center gap-2.5">
              <button
                type="submit"
                form="single-book-form"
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

              {editingBook && (
                <button
                  type="button"
                  onClick={handleShareBookCard}
                  disabled={saving || deleting || sharingCard}
                  aria-label="שיתוף כרטיס המלצה"
                  title="שיתוף כרטיס המלצה (תמונה + קישור)"
                  className="h-12 w-12 rounded-2xl bg-[#FAF7F2] hover:bg-[#EFE7DA] text-[#B85038] border border-[#DED3C3] flex items-center justify-center shrink-0 disabled:opacity-60"
                >
                  {sharingCard ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Share2 className="w-4 h-4" />
                  )}
                </button>
              )}

              {editingBook && onDelete && (
                <button
                  type="button"
                  onClick={handleDeleteClick}
                  disabled={saving || deleting}
                  aria-label="מחיקת ספר"
                  className={`h-12 rounded-2xl font-semibold text-xs flex items-center justify-center gap-1.5 border transition-all disabled:opacity-60 ${
                    confirmDelete
                      ? "px-3.5 bg-red-600 text-white border-red-700"
                      : "w-12 bg-red-50 hover:bg-red-100 text-red-700 border-red-200"
                  }`}
                >
                  {deleting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : confirmDelete ? (
                    <span>למחוק?</span>
                  ) : (
                    <Trash2 className="w-4 h-4" />
                  )}
                </button>
              )}
            </div>
          </>
        ) : (
          /* ============================================================
             MODE 2: BOOK SERIES BATCH ADD
             ============================================================ */
          <>
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {/* Series Search Form */}
              <form onSubmit={handleSearchSeries} className="space-y-2">
                <label className="text-xs font-semibold text-[#6C6259] flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-[#B85038]" />
                  חיפוש סדרת ספרים (למשל: טרילוגיית החוק הראשון, הארי פוטר, עוזרת הבית)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={seriesQuery}
                    onChange={(e) => setSeriesQuery(e.target.value)}
                    placeholder="שם הסדרה בעברית..."
                    className="flex-1 h-11 px-3.5 rounded-xl bg-white border border-[#DED3C3] focus:border-[#B85038] outline-none text-[16px] sm:text-sm"
                  />
                  <button
                    type="submit"
                    disabled={searchingSeries}
                    className="h-11 px-4 rounded-xl bg-[#231F1D] hover:bg-[#3A3431] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-60"
                  >
                    {searchingSeries ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Search className="w-4 h-4" />
                    )}
                    חיפוש סדרה
                  </button>
                </div>
              </form>

              {searchingSeries && (
                <div className="bg-white rounded-2xl p-6 border border-[#EAE1D4] text-center space-y-2">
                  <Loader2 className="w-6 h-6 text-[#B85038] animate-spin mx-auto" />
                  <p className="text-xs font-semibold text-[#231F1D]">
                    מאתר את כל הספרים בסדרה לפי סדר הקריאה...
                  </p>
                  <p className="text-[11px] text-[#6C6259]">
                    משלים שמות בעברית, עמודים, כריכות ו-Goodreads
                  </p>
                </div>
              )}

              {seriesError && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5">
                  {seriesError}
                </p>
              )}

              {/* Loaded Series List */}
              {!searchingSeries && seriesItems.length > 0 && (
                <div className="space-y-3.5">
                  {/* Series Header & Bulk Controls */}
                  <div className="bg-white rounded-2xl p-3.5 border border-[#EAE1D4] space-y-3">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[11px] text-[#6C6259] block mb-0.5">
                          שם הסדרה
                        </label>
                        <input
                          type="text"
                          value={seriesDraftName}
                          onChange={(e) => setSeriesDraftName(e.target.value)}
                          className="w-full h-9 px-2.5 rounded-lg bg-[#FAF7F2] border border-[#E5DACB] text-[16px] sm:text-xs font-semibold outline-none"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-[#6C6259] block mb-0.5">
                          מחבר
                        </label>
                        <input
                          type="text"
                          value={seriesDraftAuthor}
                          onChange={(e) => setSeriesDraftAuthor(e.target.value)}
                          className="w-full h-9 px-2.5 rounded-lg bg-[#FAF7F2] border border-[#E5DACB] text-[16px] sm:text-xs outline-none"
                        />
                      </div>
                    </div>

                    {/* Series Genre & Source Selectors */}
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[11px] text-[#6C6259] block mb-0.5">
                          ז&apos;אנר הסדרה
                        </label>
                        <select
                          value={seriesDraftGenre || ""}
                          onChange={(e) =>
                            setSeriesDraftGenre(e.target.value || null)
                          }
                          className="w-full h-9 px-2 rounded-lg bg-[#FAF7F2] border border-[#E5DACB] text-[16px] sm:text-xs outline-none"
                        >
                          <option value="">ללא ז&apos;אנר</option>
                          {BOOK_GENRES.map((g) => (
                            <option key={g} value={g}>
                              {g}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-[11px] text-[#6C6259] block mb-0.5">
                          מקור קריאה
                        </label>
                        <select
                          value={seriesDraftSource || ""}
                          onChange={(e) =>
                            setSeriesDraftSource(
                              (e.target.value as BookSource) || null
                            )
                          }
                          className="w-full h-9 px-2 rounded-lg bg-[#FAF7F2] border border-[#E5DACB] text-[16px] sm:text-xs outline-none"
                        >
                          {SOURCE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* Bulk status quick buttons */}
                    <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-[#F4EFE7]">
                      <span className="text-[11px] font-semibold text-[#6C6259]">
                        נבחרו {selectedSeriesCount} מתוך {seriesItems.length}:
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => applyBulkSeriesStatus("read")}
                          className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-[#FAF7F2] hover:bg-[#EFE7DA] text-[#231F1D] border border-[#E5DACB]"
                        >
                          הכל &ldquo;קראתי&rdquo;
                        </button>
                        <button
                          type="button"
                          onClick={() => applyBulkSeriesStatus("want_to_read")}
                          className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-[#FAF7F2] hover:bg-[#EFE7DA] text-[#231F1D] border border-[#E5DACB]"
                        >
                          הכל &ldquo;רוצה לקרוא&rdquo;
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Individual Book Rows with Per-Book Status & Rating */}
                  <div className="space-y-2">
                    {seriesItems.map((item) => {
                      const isRatingOpen = expandedRatingKey === item.key;
                      return (
                        <div
                          key={item.key}
                          className={`bg-white rounded-2xl p-3 border transition-all ${
                            item.selected
                              ? "border-[#D6C6B2]"
                              : "border-[#EAE1D4] opacity-60"
                          }`}
                        >
                          <div className="flex items-start gap-2.5">
                            <button
                              type="button"
                              role="checkbox"
                              aria-checked={item.selected}
                              aria-label={`בחירת ${item.title || `ספר ${item.order}`}`}
                              onClick={() =>
                                setSeriesItems((prev) =>
                                  prev.map((x) =>
                                    x.key === item.key
                                      ? { ...x, selected: !x.selected }
                                      : x
                                  )
                                )
                              }
                              className="min-h-[36px] min-w-[36px] -m-1.5 flex items-center justify-center shrink-0"
                            >
                              <span
                                className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center transition-colors ${
                                  item.selected
                                    ? "bg-[#B85038] border-[#B85038] text-white"
                                    : "bg-white border-[#CFC3B3]"
                                }`}
                              >
                                {item.selected && <Check className="w-3.5 h-3.5" />}
                              </span>
                            </button>

                            <BookCover
                              title={item.title || `ספר ${item.order}`}
                              author={seriesDraftAuthor}
                              coverUrl={item.coverUrl}
                              size="xs"
                            />

                            <div className="flex-1 min-w-0 space-y-2">
                              <div className="flex items-center gap-1.5">
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-[#B85038]/12 text-[#B85038] shrink-0">
                                  #{item.order}
                                </span>
                                <input
                                  type="text"
                                  value={item.title}
                                  onChange={(e) =>
                                    setSeriesItems((prev) =>
                                      prev.map((x) =>
                                        x.key === item.key
                                          ? { ...x, title: e.target.value }
                                          : x
                                      )
                                    )
                                  }
                                  placeholder="שם הכרך..."
                                  className="flex-1 min-w-0 font-semibold text-[16px] sm:text-sm text-[#231F1D] bg-transparent border-b border-transparent focus:border-[#DED3C3] outline-none"
                                />
                                {item.key.startsWith("manual-") && (
                                  <button
                                    type="button"
                                    aria-label="הסרת כרך ידני"
                                    onClick={() =>
                                      setSeriesItems((prev) =>
                                        prev.filter((x) => x.key !== item.key)
                                      )
                                    }
                                    className="p-1 rounded-lg text-[#9B8F82] hover:text-red-600 hover:bg-red-50 shrink-0"
                                  >
                                    <X className="w-4 h-4" />
                                  </button>
                                )}
                              </div>

                              <div className="flex items-center gap-1.5 flex-wrap">
                                {item.alreadyInLibrary && (
                                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                                    כבר בספרייה
                                  </span>
                                )}
                                {item.pages && (
                                  <span className="text-[10px] text-[#6C6259]">
                                    {item.pages} עמ׳
                                  </span>
                                )}
                                {item.verifiedInHebrew === false && (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                                    טרם אומת בעברית
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Full-width per-book controls bar (avoids 360px horizontal squeeze) */}
                          {item.selected && (
                            <div className="mt-2.5 pt-2.5 border-t border-[#F4EFE7] space-y-2">
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <div className="grid grid-cols-4 gap-0.5 flex-1 min-w-[200px] rounded-xl bg-[#FAF7F2] p-0.5 border border-[#EAE1D4]">
                                  {STATUS_OPTIONS.map((opt) => (
                                    <button
                                      key={opt.value}
                                      type="button"
                                      onClick={() =>
                                        setSeriesItems((prev) =>
                                          prev.map((x) =>
                                            x.key === item.key
                                              ? {
                                                  ...x,
                                                  status: opt.value,
                                                  rating:
                                                    opt.value === "want_to_read"
                                                      ? null
                                                      : x.rating,
                                                }
                                              : x
                                          )
                                        )
                                      }
                                      className={`py-1.5 px-1 rounded-lg text-[11px] font-medium transition-colors text-center ${
                                        item.status === opt.value
                                          ? opt.value === "dnf"
                                            ? "bg-amber-700 text-white"
                                            : "bg-[#231F1D] text-white"
                                          : "text-[#6C6259]"
                                      }`}
                                    >
                                      {opt.short}
                                    </button>
                                  ))}
                                </div>

                                {item.status !== "want_to_read" && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedRatingKey(
                                        isRatingOpen ? null : item.key
                                      )
                                    }
                                    className={`h-8 px-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-1 border transition-colors shrink-0 ${
                                      item.rating !== null
                                        ? "bg-[#D98A2B]/15 text-[#9A5D12] border-[#D98A2B]/30"
                                        : "bg-[#FAF7F2] text-[#524942] border-[#DED3C3]"
                                    }`}
                                  >
                                    <Star className="w-3.5 h-3.5 fill-current" />
                                    {item.rating !== null
                                      ? `${item.rating}/10`
                                      : "דירוג 1–10"}
                                  </button>
                                )}
                              </div>

                              {isRatingOpen && item.status !== "want_to_read" && (
                                <RatingPicker
                                  compact
                                  value={item.rating}
                                  onChange={(val) => {
                                    setSeriesItems((prev) =>
                                      prev.map((x) =>
                                        x.key === item.key
                                          ? { ...x, rating: val }
                                          : x
                                      )
                                    );
                                    setExpandedRatingKey(null);
                                  }}
                                />
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={handleAddManualSeriesVolume}
                    className="w-full h-10 rounded-xl bg-white hover:bg-[#F4EFE7] border border-dashed border-[#DED3C3] text-xs font-semibold text-[#524942] inline-flex items-center justify-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    הוספת כרך נוסף ידנית
                  </button>
                </div>
              )}

              {/* Friendly initial prompt when no series searched yet */}
              {!searchingSeries && seriesItems.length === 0 && !seriesError && (
                <div className="bg-white rounded-2xl p-5 border border-[#EAE1D4] text-center space-y-3">
                  <Layers className="w-8 h-8 text-[#B85038] mx-auto opacity-85" />
                  <p className="text-xs text-[#6C6259] leading-relaxed">
                    חיפוש סדרה מאפשר להוסיף את כל הספרים שלה בבת אחת, ולסמן בנפרד
                    לכל כרך את הסטטוס והציון האישי.
                  </p>
                  <div className="flex flex-wrap justify-center gap-1.5">
                    {["טרילוגיית החוק הראשון", "הארי פוטר", "עוזרת הבית"].map(
                      (ex) => (
                        <button
                          key={ex}
                          type="button"
                          onClick={() => void handleSearchSeries(undefined, ex)}
                          className="text-[11px] font-medium px-3 py-1.5 rounded-full bg-[#FAF7F2] hover:bg-[#F1E9DD] border border-[#E5DACB] text-[#231F1D]"
                        >
                          {ex}
                        </button>
                      )
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Sticky Bottom Footer (Series Mode) */}
            <div className="shrink-0 bg-white border-t border-[#EAE1D4] px-5 py-3 safe-bottom">
              <button
                type="button"
                disabled={saving || selectedSeriesCount === 0}
                onClick={handleSubmitSeries}
                className="w-full h-12 rounded-2xl bg-[#B85038] hover:bg-[#973D28] text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-sm transition-colors disabled:opacity-50"
              >
                {saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Check className="w-4 h-4" />
                )}
                {selectedSeriesCount === 1
                  ? "הוספת ספר אחד לספרייה"
                  : selectedSeriesCount > 1
                  ? `הוספת ${selectedSeriesCount} ספרים לספרייה`
                  : "יש לבחור ספרים מהסדרה להוספה"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
