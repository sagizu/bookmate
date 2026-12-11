"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Bug,
  Check,
  CloudCheck,
  Library,
  Lightbulb,
  LogIn,
  LogOut,
  MessageSquareHeart,
  Share2,
  Smartphone,
  Upload,
  X,
} from "lucide-react";
import { sanitizeLibbyLibraryKey } from "@/lib/book-urls";
import { buildFeedbackIssueUrl } from "@/lib/growth";

interface AccountSettingsModalProps {
  open: boolean;
  userEmail: string | null;
  userName: string;
  isGuest: boolean;
  bookCount: number;
  libbyLibraryKey: string;
  onChangeLibbyLibraryKey: (key: string) => Promise<void>;
  onUpdateDisplayName?: (nextName: string) => Promise<void>;
  onOpenImport: () => void;
  onShareTopShelf?: () => Promise<void>;
  onClose: () => void;
  onSignOut: () => Promise<void>;
  onUpgradeToGoogle: () => Promise<void>;
  onShareApp: () => Promise<void>;
}

const LIBBY_PRESETS = [
  { key: "telaviv", label: "הספרייה הדיגיטלית הישראלית (ברירת מחדל)" },
  { key: "haifa", label: "אוניברסיטת חיפה (haifa)" },
];

export function AccountSettingsModal({
  open,
  userEmail,
  userName,
  isGuest,
  bookCount,
  libbyLibraryKey,
  onChangeLibbyLibraryKey,
  onUpdateDisplayName,
  onOpenImport,
  onShareTopShelf,
  onClose,
  onSignOut,
  onUpgradeToGoogle,
  onShareApp,
}: AccountSettingsModalProps) {
  const [confirmGuestSignOut, setConfirmGuestSignOut] = useState(false);
  const [customLibbyDraft, setCustomLibbyDraft] = useState("");
  const [savingLibby, setSavingLibby] = useState(false);
  const [displayNameDraft, setDisplayNameDraft] = useState("");
  const [savingName, setSavingName] = useState(false);
  const [nameSaved, setNameSaved] = useState(false);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) {
      setConfirmGuestSignOut(false);
      return;
    }
    const isPreset = LIBBY_PRESETS.some((p) => p.key === libbyLibraryKey);
    setCustomLibbyDraft(isPreset ? "" : libbyLibraryKey);
    setDisplayNameDraft(userName === "מצב אורח" ? "" : userName);
    setNameSaved(false);

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    const handleSaveDisplayName = async () => {
    const trimmed = displayNameDraft.trim().slice(0, 60);
    if (!trimmed || !onUpdateDisplayName || savingName) return;
    setSavingName(true);
    setNameSaved(false);
    try {
      await onUpdateDisplayName(trimmed);
      setNameSaved(true);
    } finally {
      setSavingName(false);
    }
  };

  return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, libbyLibraryKey, userName]);

  if (!open) return null;

  const handleSignOutClick = () => {
    if (isGuest && bookCount > 0 && !confirmGuestSignOut) {
      setConfirmGuestSignOut(true);
      return;
    }
    setConfirmGuestSignOut(false);
    void onSignOut();
  };

  const handleApplyLibbyKey = async (nextKey: string) => {
    const safe = sanitizeLibbyLibraryKey(nextKey);
    setSavingLibby(true);
    try {
      await onChangeLibbyLibraryKey(safe);
    } finally {
      setSavingLibby(false);
    }
  };

  const handleSaveDisplayName = async () => {
    const trimmed = displayNameDraft.trim().slice(0, 60);
    if (!trimmed || !onUpdateDisplayName || savingName) return;
    setSavingName(true);
    setNameSaved(false);
    try {
      await onUpdateDisplayName(trimmed);
      setNameSaved(true);
    } finally {
      setSavingName(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md max-h-[90dvh] bg-[#FAF7F2] rounded-t-3xl sm:rounded-3xl shadow-2xl border border-[#EAE1D4] flex flex-col overflow-hidden">
        {/* Sticky Top Header with Mobile Drag Handle */}
        <div className="bg-white border-b border-[#EAE1D4] px-5 pt-2.5 pb-3.5 shrink-0">
          <div className="w-10 h-1 rounded-full bg-[#DDD2C3] mx-auto mb-2.5 sm:hidden" />
          <div className="flex items-center justify-between">
            <h2 className="font-serif-he text-xl font-bold text-[#231F1D]">
              הגדרות וחשבון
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
        </div>

        <div className="p-5 overflow-y-auto space-y-4 safe-bottom">
          {/* Account Info */}
          <div className="bg-white rounded-2xl p-4 border border-[#EAE1D4] space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold text-sm text-[#231F1D] truncate">
                  {userName || (isGuest ? "מצב אורח" : "")}
                </p>
                <p className="text-xs text-[#6C6259] truncate mt-0.5">
                  {isGuest
                    ? "הספרים נשמרים במכשיר זה בלבד"
                    : userEmail || ""}
                </p>
                {!isGuest && (
                  <p className="text-[11px] text-[#285D4D] font-medium inline-flex items-center gap-1 mt-1">
                    <CloudCheck className="w-3.5 h-3.5" />
                    מסונכרן בענן בין כל המכשירים
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={handleSignOutClick}
                className="px-3 py-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                {isGuest ? "יציאה" : "התנתקות"}
              </button>
            </div>

            {/* Editable Display Name */}
            {onUpdateDisplayName && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSaveDisplayName();
                }}
                className="pt-2 border-t border-[#F0E9DE] space-y-1.5"
              >
                <label className="text-[11px] font-semibold text-[#6C6259] block">
                  שם תצוגה (יופיע בכותרת במקום המייל):
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={60}
                    value={displayNameDraft}
                    onChange={(e) => {
                      setDisplayNameDraft(e.target.value);
                      setNameSaved(false);
                    }}
                    placeholder="השם או הכינוי שלך..."
                    className="flex-1 h-9 px-3 rounded-xl bg-[#FAF7F2] border border-[#DED3C3] focus:border-[#B85038] text-[16px] sm:text-xs outline-none"
                  />
                  <button
                    type="submit"
                    disabled={savingName || !displayNameDraft.trim()}
                    className={`h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1 shrink-0 transition-colors disabled:opacity-40 ${
                      nameSaved
                        ? "bg-[#285D4D] text-white"
                        : "bg-[#231F1D] hover:bg-[#3A3431] text-white"
                    }`}
                  >
                    {nameSaved ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        נשמר
                      </>
                    ) : savingName ? (
                      "שומר..."
                    ) : (
                      "שמירה"
                    )}
                  </button>
                </div>
              </form>
            )}

            {confirmGuestSignOut && isGuest && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-2.5">
                <div className="flex items-start gap-2 text-xs text-amber-900 leading-relaxed">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    יציאה ממצב אורח תנתק את הגישה ל-{bookCount} הספרים שנשמרו
                    במכשיר זה. מומלץ לחבר לחשבון Google לפני היציאה.
                  </span>
                </div>
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmGuestSignOut(false);
                      void onUpgradeToGoogle();
                    }}
                    className="w-full h-10 rounded-xl bg-[#231F1D] text-white text-xs font-semibold"
                  >
                    חיבור ל-Google (שומר את הספרים)
                  </button>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmGuestSignOut(false);
                        void onSignOut();
                      }}
                      className="h-9 rounded-xl bg-red-600 text-white text-xs font-semibold"
                    >
                      יציאה בכל זאת
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmGuestSignOut(false)}
                      className="h-9 rounded-xl bg-white border border-[#DED3C3] text-[#524942] text-xs font-medium"
                    >
                      ביטול
                    </button>
                  </div>
                </div>
              </div>
            )}

            {isGuest && !confirmGuestSignOut && (
              <button
                type="button"
                onClick={onUpgradeToGoogle}
                className="w-full h-10 rounded-xl bg-[#231F1D] hover:bg-[#3A3431] text-white text-xs font-semibold flex items-center justify-center gap-2"
              >
                <LogIn className="w-3.5 h-3.5" />
                חיבור לחשבון Google לסנכרון בין מכשירים
              </button>
            )}
          </div>

          {/* Goodreads / List Import */}
          <div className="bg-white rounded-2xl p-4 border border-[#EAE1D4] flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#231F1D]">
                ייבוא ספרים לספרייה
              </h3>
              <p className="text-xs text-[#6C6259] mt-0.5">
                ייבוא קובץ CSV מ-Goodreads או הדבקת רשימת ספרים בבת אחת.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenImport();
              }}
              className="px-3.5 py-2.5 rounded-xl bg-[#FAF7F2] hover:bg-[#EFE7DA] border border-[#DED3C3] text-[#231F1D] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
            >
              <Upload className="w-3.5 h-3.5 text-[#B85038]" />
              ייבוא
            </button>
          </div>

          {/* Libby Library Setting */}
          <div className="bg-white rounded-2xl p-4 border border-[#EAE1D4] space-y-2.5">
            <div className="flex items-center gap-2">
              <Library className="w-4 h-4 text-[#285D4D]" />
              <h3 className="text-sm font-bold text-[#231F1D]">
                ספריית ליבי (OverDrive)
              </h3>
            </div>
            <p className="text-[11px] text-[#6C6259] leading-relaxed">
              הספרייה הדיגיטלית הישראלית משותפת לרוב הספריות העירוניות בארץ (תל אביב, ירושלים, רעננה, מודיעין ועוד).
            </p>
            <div className="flex flex-wrap gap-1.5">
              {LIBBY_PRESETS.map((preset) => {
                const active = libbyLibraryKey === preset.key;
                const handleSaveDisplayName = async () => {
    const trimmed = displayNameDraft.trim().slice(0, 60);
    if (!trimmed || !onUpdateDisplayName || savingName) return;
    setSavingName(true);
    setNameSaved(false);
    try {
      await onUpdateDisplayName(trimmed);
      setNameSaved(true);
    } finally {
      setSavingName(false);
    }
  };

  return (
                  <button
                    key={preset.key}
                    type="button"
                    disabled={savingLibby}
                    onClick={() => void handleApplyLibbyKey(preset.key)}
                    className={`text-[11px] font-semibold px-3 py-1.5 rounded-xl border transition-colors ${
                      active
                        ? "bg-[#285D4D] text-white border-[#285D4D]"
                        : "bg-[#FAF7F2] text-[#524942] border-[#DED3C3]"
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-2 pt-0.5">
              <input
                type="text"
                dir={customLibbyDraft ? "ltr" : "rtl"}
                value={customLibbyDraft}
                onChange={(e) => setCustomLibbyDraft(e.target.value)}
                placeholder="מזהה OverDrive אחר (למשל nypl)"
                className="flex-1 h-9 px-3 rounded-xl bg-[#FAF7F2] border border-[#DED3C3] text-[16px] sm:text-xs outline-none"
              />
              <button
                type="button"
                disabled={savingLibby || !customLibbyDraft.trim()}
                onClick={() => void handleApplyLibbyKey(customLibbyDraft)}
                className="h-9 px-3 rounded-xl bg-[#231F1D] text-white text-xs font-semibold disabled:opacity-40 shrink-0"
              >
                שמירה
              </button>
            </div>
          </div>

          {/* Share App & Top Shelf with Friends */}
          <div className="bg-white rounded-2xl p-4 border border-[#EAE1D4] space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-[#231F1D]">
                  שיתוף BookMate עם חברים
                </h3>
                <p className="text-xs text-[#6C6259] mt-0.5">
                  ספרייה פרטית נפרדת לכל חשבון (עם Google או במצב אורח).
                </p>
              </div>
              <button
                type="button"
                onClick={onShareApp}
                className="px-3.5 py-2.5 rounded-xl bg-[#B85038] hover:bg-[#973D28] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
              >
                <Share2 className="w-3.5 h-3.5" />
                שיתוף
              </button>
            </div>
            {onShareTopShelf && bookCount > 0 && (
              <button
                type="button"
                onClick={onShareTopShelf}
                className="w-full h-9 rounded-xl bg-[#FAF7F2] hover:bg-[#EFE7DA] border border-[#DED3C3] text-[#285D4D] text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <Share2 className="w-3.5 h-3.5" />
                שיתוף קישור ל&ldquo;מדף המומלץ שלי&rdquo;
              </button>
            )}
          </div>

          {/* Feedback & Bug Report */}
          <div className="bg-white rounded-2xl p-4 border border-[#EAE1D4] space-y-2.5">
            <div className="flex items-center gap-2">
              <MessageSquareHeart className="w-4 h-4 text-[#B85038]" />
              <h3 className="text-sm font-bold text-[#231F1D]">
                משוב, דיווח באג והצעות
              </h3>
            </div>
            <p className="text-xs text-[#6C6259] leading-relaxed">
              נתקלת בבעיה או יש לך רעיון שיהפוך את BookMate לטוב יותר? פתיחת דיווח מהיר (ללא שליחת פרטים אישיים).
            </p>
            <div className="grid grid-cols-2 gap-2">
              <a
                href={buildFeedbackIssueUrl("bug", {
                  isMobile:
                    typeof window !== "undefined" &&
                    window.innerWidth < 768,
                  isStandalone:
                    typeof window !== "undefined" &&
                    Boolean(
                      window.matchMedia?.("(display-mode: standalone)")?.matches
                    ),
                })}
                target="_blank"
                rel="noopener noreferrer"
                className="h-9 rounded-xl bg-[#FAF7F2] hover:bg-[#EFE7DA] border border-[#DED3C3] text-[#231F1D] text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <Bug className="w-3.5 h-3.5 text-[#B85038]" />
                דיווח על באג
              </a>
              <a
                href={buildFeedbackIssueUrl("feature", {
                  isMobile:
                    typeof window !== "undefined" &&
                    window.innerWidth < 768,
                  isStandalone:
                    typeof window !== "undefined" &&
                    Boolean(
                      window.matchMedia?.("(display-mode: standalone)")?.matches
                    ),
                })}
                target="_blank"
                rel="noopener noreferrer"
                className="h-9 rounded-xl bg-[#FAF7F2] hover:bg-[#EFE7DA] border border-[#DED3C3] text-[#285D4D] text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <Lightbulb className="w-3.5 h-3.5 text-[#285D4D]" />
                הצעה לפיצ&apos;ר
              </a>
            </div>
          </div>

          {/* PWA Install Tip */}
          <div className="bg-white rounded-2xl p-4 border border-[#EAE1D4] space-y-2">
            <div className="flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-[#B85038]" />
              <h3 className="text-sm font-bold text-[#231F1D]">
                התקנה על מסך הבית
              </h3>
            </div>
            <ul className="text-xs text-[#524942] space-y-1.5 leading-relaxed list-disc list-inside">
              <li>
                <strong>באייפון (Safari):</strong> לחיצה על כפתור השיתוף (ריבוע עם
                חץ למעלה) ← <strong>&ldquo;הוספה למסך הבית&rdquo;</strong>.
              </li>
              <li>
                <strong>באנדרואיד (Chrome):</strong> לחיצה על תפריט 3 הנקודות ←{" "}
                <strong>&ldquo;התקנת אפליקציה&rdquo;</strong>.
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
