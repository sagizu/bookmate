"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  FileSpreadsheet,
  FileText,
  Loader2,
  Upload,
  X,
} from "lucide-react";
import { isBookAlreadyInLibrary } from "@/lib/book-urls";
import type { BookWriteInput } from "@/lib/firestore-client";
import { parseFreeTextBookList, parseGoodreadsCsv } from "@/lib/import-books";
import type { Book, BookStatus } from "@/types/book";

interface ImportBooksModalProps {
  open: boolean;
  existingBooks: Book[];
  onClose: () => void;
  onImportBooks: (items: BookWriteInput[]) => Promise<void>;
}

export function ImportBooksModal({
  open,
  existingBooks,
  onClose,
  onImportBooks,
}: ImportBooksModalProps) {
  const [tab, setTab] = useState<"goodreads" | "text">("goodreads");
  const [csvFileName, setCsvFileName] = useState<string | null>(null);
  const [csvParsed, setCsvParsed] = useState<BookWriteInput[]>([]);
  const [rawText, setRawText] = useState("");
  const [textStatus, setTextStatus] = useState<BookStatus>("want_to_read");
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    setError(null);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const textParsed = useMemo(() => {
    if (!rawText.trim()) return [];
    return parseFreeTextBookList(rawText, textStatus);
  }, [rawText, textStatus]);

  const activeCandidates = tab === "goodreads" ? csvParsed : textParsed;

  const { freshBooks, duplicateCount } = useMemo(() => {
    const fresh: BookWriteInput[] = [];
    let dupes = 0;
    const seenBatch: Array<{
      title: string;
      englishTitle: string | null;
      seriesName: string | null;
      seriesOrder: number | null;
    }> = existingBooks.map((b) => ({
      title: b.title,
      englishTitle: b.englishTitle,
      seriesName: b.seriesName,
      seriesOrder: b.seriesOrder,
    }));

    for (const item of activeCandidates) {
      if (
        isBookAlreadyInLibrary(
          {
            title: item.title,
            englishTitle: item.englishTitle,
            seriesName: item.seriesName,
            seriesOrder: item.seriesOrder,
          },
          seenBatch
        )
      ) {
        dupes++;
      } else {
        fresh.push(item);
        seenBatch.push({
          title: item.title,
          englishTitle: item.englishTitle ?? null,
          seriesName: item.seriesName ?? null,
          seriesOrder: item.seriesOrder ?? null,
        });
      }
    }
    return { freshBooks: fresh, duplicateCount: dupes };
  }, [activeCandidates, existingBooks]);

  if (!open) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError("קובץ ה-CSV גדול מדי (עד 5MB).");
      return;
    }
    try {
      const content = await file.text();
      const books = parseGoodreadsCsv(content);
      if (books.length === 0) {
        setError(
          "לא נמצאו ספרים בקובץ. יש לוודא שזהו קובץ ייצוא CSV תקין מ-Goodreads (כולל עמודת Title)."
        );
        setCsvParsed([]);
        setCsvFileName(null);
        return;
      }
      setCsvFileName(file.name);
      setCsvParsed(books);
    } catch {
      setError("לא הצלחנו לקרוא את הקובץ. אפשר לנסות שוב.");
    } finally {
      e.target.value = "";
    }
  };

  const handleImport = async () => {
    if (freshBooks.length === 0 || importing) return;
    setImporting(true);
    setError(null);
    try {
      await onImportBooks(freshBooks);
      setCsvFileName(null);
      setCsvParsed([]);
      setRawText("");
      onClose();
    } catch {
      setError("אירעה שגיאה בייבוא הספרים. אפשר לנסות שוב.");
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg max-h-[90dvh] bg-[#FAF7F2] rounded-t-3xl sm:rounded-3xl shadow-2xl border border-[#EAE1D4] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="bg-white border-b border-[#EAE1D4] px-5 pt-2.5 pb-3.5 shrink-0 space-y-3">
          <div className="w-10 h-1 rounded-full bg-[#DDD2C3] mx-auto sm:hidden" />
          <div className="flex items-center justify-between">
            <h2 className="font-serif-he text-xl font-bold text-[#231F1D]">
              ייבוא ספרים לספרייה
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="סגירה"
              className="p-2 rounded-full hover:bg-[#F4EFE7] text-[#6C6259]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-[#F4EFE7]">
            <button
              type="button"
              onClick={() => {
                setTab("goodreads");
                setError(null);
              }}
              className={`h-9 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                tab === "goodreads"
                  ? "bg-white text-[#231F1D] shadow-xs"
                  : "text-[#6C6259] hover:text-[#231F1D]"
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#B85038]" />
              קובץ Goodreads
            </button>
            <button
              type="button"
              onClick={() => {
                setTab("text");
                setError(null);
              }}
              className={`h-9 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                tab === "text"
                  ? "bg-white text-[#231F1D] shadow-xs"
                  : "text-[#6C6259] hover:text-[#231F1D]"
              }`}
            >
              <FileText className="w-3.5 h-3.5 text-[#B85038]" />
              הדבקת רשימה
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          {tab === "goodreads" ? (
            <div className="space-y-3">
              <div className="bg-white rounded-2xl p-4 border border-[#EAE1D4] space-y-2 text-xs text-[#524942] leading-relaxed">
                <p className="font-bold text-[#231F1D]">
                  איך מייצאים מ-Goodreads?
                </p>
                <ol className="list-decimal list-inside space-y-1">
                  <li>נכנסים ל-Goodreads ← <strong>My Books</strong></li>
                  <li>בתפריט הצד לוחצים על <strong>Import and export</strong></li>
                  <li>לוחצים על <strong>Export Library</strong> ומעלים כאן את קובץ ה-CSV</li>
                </ol>
                <p className="text-[11px] text-[#6C6259]">
                  דירוגי 1–5 כוכבים מומרים אוטומטית לסולם 2–10 של BookMate, והייבוא מתבצע בדפדפן בלי לשלוח את הקובץ לשרת חיצוני.
                </p>
              </div>

              <label className="block cursor-pointer">
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleFileChange}
                  className="sr-only"
                />
                <div className="rounded-2xl border-2 border-dashed border-[#D6C6B2] hover:border-[#B85038] bg-white p-6 text-center space-y-2 transition-colors">
                  <Upload className="w-7 h-7 text-[#B85038] mx-auto" />
                  <p className="text-xs font-semibold text-[#231F1D]">
                    {csvFileName
                      ? `נבחר קובץ: ${csvFileName}`
                      : "לחיצה לבחירת קובץ Goodreads CSV"}
                  </p>
                  <p className="text-[11px] text-[#6C6259]">
                    תומך בעד 100 ספרים בייבוא אחד · מונע כפילויות אוטומטית
                  </p>
                </div>
              </label>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <label className="text-xs font-semibold text-[#231F1D]">
                  ספר אחד בכל שורה (למשל: שם הספר - מחבר)
                </label>
                <select
                  value={textStatus}
                  onChange={(e) => setTextStatus(e.target.value as BookStatus)}
                  aria-label="סטטוס ברירת מחדל"
                  className="h-10 px-3 rounded-xl bg-white border border-[#DED3C3] text-[16px] sm:text-xs font-medium text-[#231F1D] shrink-0"
                >
                  <option value="want_to_read">רוצה לקרוא</option>
                  <option value="read">קראתי</option>
                  <option value="reading">קריאה עכשיו</option>
                </select>
              </div>
              <textarea
                rows={7}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder={`פרויקט הייל מרי - אנדי ויר\nשלוש קומות - אשכול נבו\nחוכמת הבייגלה`}
                className="w-full p-3.5 rounded-2xl bg-white border border-[#DED3C3] focus:border-[#B85038] outline-none text-[16px] sm:text-xs leading-relaxed"
              />
            </div>
          )}

          {error && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5">
              {error}
            </p>
          )}

          {/* Live Preview */}
          {activeCandidates.length > 0 && (
            <div className="bg-white rounded-2xl p-4 border border-[#EAE1D4] space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[#285D4D]">
                  {freshBooks.length === 1
                    ? "ספר חדש אחד מוכן לייבוא"
                    : `${freshBooks.length} ספרים חדשים מוכנים לייבוא`}
                </span>
                {duplicateCount > 0 && (
                  <span className="text-[11px] text-[#6C6259]">
                    ({duplicateCount} כבר בספרייה וידולגו)
                  </span>
                )}
              </div>

              {freshBooks.length > 0 && (
                <ul className="divide-y divide-[#F4EFE7] text-xs">
                  {freshBooks.slice(0, 6).map((b, i) => (
                    <li
                      key={`${b.title}-${i}`}
                      className="py-1.5 flex items-center justify-between gap-2"
                    >
                      <span className="truncate font-medium text-[#231F1D]">
                        {b.title}
                        {b.author ? (
                          <span className="text-[#6C6259] font-normal">
                            {" "}
                            · {b.author}
                          </span>
                        ) : null}
                      </span>
                      {b.rating !== null && (
                        <span className="text-[11px] font-bold text-[#9A5D12] shrink-0">
                          ★ {b.rating}
                        </span>
                      )}
                    </li>
                  ))}
                  {freshBooks.length > 6 && (
                    <li className="pt-1.5 text-[11px] text-[#6C6259]">
                      ועוד {freshBooks.length - 6} ספרים נוספים...
                    </li>
                  )}
                </ul>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="shrink-0 bg-white border-t border-[#EAE1D4] px-5 py-3 safe-bottom">
          <button
            type="button"
            disabled={importing || freshBooks.length === 0}
            onClick={handleImport}
            className="w-full h-12 rounded-2xl bg-[#B85038] hover:bg-[#973D28] text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-sm transition-colors disabled:opacity-50"
          >
            {importing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Check className="w-4 h-4" />
            )}
            {freshBooks.length === 1
              ? "ייבוא ספר אחד לספרייה"
              : freshBooks.length > 1
              ? `ייבוא ${freshBooks.length} ספרים לספרייה`
              : "אין ספרים חדשים לייבוא"}
          </button>
        </div>
      </div>
    </div>
  );
}
