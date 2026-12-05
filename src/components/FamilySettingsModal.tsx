"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  LogOut,
  Smartphone,
  Trash2,
  UserPlus,
  Users,
  X,
  Loader2,
  ShieldCheck,
  Share2,
  LogIn,
} from "lucide-react";
import {
  addAllowedEmail,
  fetchAllowedEmails,
  removeAllowedEmail,
} from "@/lib/firestore-client";
import { OWNER_EMAIL } from "@/lib/firebase";
import type { AllowedEmailEntry, UserProfile } from "@/types/book";

const STRICT_EMAIL_RE = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

interface FamilySettingsModalProps {
  open: boolean;
  userEmail: string | null;
  userName: string;
  isGuest: boolean;
  bookCount: number;
  householdProfiles: UserProfile[];
  onClose: () => void;
  onSignOut: () => Promise<void>;
  onUpgradeToGoogle: () => Promise<void>;
  onShareApp: () => Promise<void>;
}

export function FamilySettingsModal({
  open,
  userEmail,
  userName,
  isGuest,
  bookCount,
  householdProfiles,
  onClose,
  onSignOut,
  onUpgradeToGoogle,
  onShareApp,
}: FamilySettingsModalProps) {
  const isOwner =
    !isGuest && Boolean(userEmail) && userEmail!.toLowerCase() === OWNER_EMAIL;
  const [allowed, setAllowed] = useState<AllowedEmailEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmRemoveEmail, setConfirmRemoveEmail] = useState<string | null>(
    null
  );
  const [confirmGuestSignOut, setConfirmGuestSignOut] = useState(false);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Lock body scroll & handle Escape key (matching BookFormModal bottom sheet)
  useEffect(() => {
    if (!open) {
      setConfirmRemoveEmail(null);
      setConfirmGuestSignOut(false);
      setError(null);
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
    };
  }, [open]);

  // Auto-reset 2-tap member removal confirm after 3.5s
  useEffect(() => {
    if (!confirmRemoveEmail) return;
    const t = setTimeout(() => setConfirmRemoveEmail(null), 3500);
    return () => clearTimeout(t);
  }, [confirmRemoveEmail]);

  useEffect(() => {
    if (!open || !isOwner) return;
    setLoading(true);
    fetchAllowedEmails()
      .then(setAllowed)
      .catch(() => setAllowed([]))
      .finally(() => setLoading(false));
  }, [open, isOwner]);

  if (!open) return null;

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleaned = newEmail.trim().toLowerCase();
    if (!cleaned || !STRICT_EMAIL_RE.test(cleaned)) {
      setError("יש להזין כתובת מייל תקינה של חשבון Google");
      return;
    }

    setSubmitting(true);
    try {
      await addAllowedEmail(cleaned, newLabel.trim() || "בן/בת משפחה");
      setNewEmail("");
      setNewLabel("");
      const updated = await fetchAllowedEmails();
      setAllowed(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "שגיאה בהוספת משתמש");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemoveClick = async (email: string) => {
    if (confirmRemoveEmail !== email) {
      setConfirmRemoveEmail(email);
      return;
    }
    setConfirmRemoveEmail(null);
    try {
      const matchedProfile = householdProfiles.find(
        (p) => p.email?.toLowerCase() === email.toLowerCase()
      );
      await removeAllowedEmail(email, matchedProfile?.uid);
      setAllowed((prev) => prev.filter((item) => item.email !== email));
    } catch {
      setError("לא ניתן להסיר כרגע.");
    }
  };

  const handleSignOutClick = () => {
    if (isGuest && bookCount > 0 && !confirmGuestSignOut) {
      setConfirmGuestSignOut(true);
      return;
    }
    setConfirmGuestSignOut(false);
    void onSignOut();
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

        <div className="p-5 overflow-y-auto space-y-5 safe-bottom">
          {/* Account Info */}
          <div className="bg-white rounded-2xl p-4 border border-[#EAE1D4] space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold text-sm text-[#231F1D] truncate">
                  {isGuest ? "מצב אורח" : userName}
                </p>
                <p className="text-xs text-[#6C6259] truncate">
                  {isGuest
                    ? "הספרים נשמרים במכשיר זה בלבד"
                    : userEmail || ""}
                </p>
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

            {confirmGuestSignOut && isGuest && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-2.5">
                <div className="flex items-start gap-2 text-xs text-amber-900 leading-relaxed">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    יציאה ממצב אורח תנתק את הגישה ל-{bookCount} הספרים שנשמרו
                    במכשיר זה. מומלץ לחבר לחשבון Google לפני היציאה.
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmGuestSignOut(false);
                      void onUpgradeToGoogle();
                    }}
                    className="flex-1 h-9 rounded-lg bg-[#231F1D] text-white text-xs font-semibold"
                  >
                    חיבור ל-Google
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmGuestSignOut(false);
                      void onSignOut();
                    }}
                    className="px-3 h-9 rounded-lg bg-red-600 text-white text-xs font-semibold"
                  >
                    יציאה בכל זאת
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmGuestSignOut(false)}
                    className="px-2.5 h-9 rounded-lg bg-white border border-[#DED3C3] text-[#524942] text-xs font-medium"
                  >
                    ביטול
                  </button>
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
                חיבור לחשבון Google לשמירה בענן
              </button>
            )}
          </div>

          {/* Share App with Friends */}
          <div className="bg-white rounded-2xl p-4 border border-[#EAE1D4] flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#231F1D]">
                שיתוף BookMate עם חברים
              </h3>
              <p className="text-xs text-[#6C6259] mt-0.5">
                ספרייה פרטית נפרדת לכל משתמש/ת (ללא התחברות או עם Google).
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

          {/* Family Shared Library Allowlist (Owner only) */}
          {isOwner && (
            <div className="bg-white rounded-2xl p-4 border border-[#EAE1D4] space-y-3">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#B85038]" />
                <h3 className="text-sm font-bold text-[#231F1D]">
                  שיתוף ספרייה משפחתית
                </h3>
              </div>
              <p className="text-xs text-[#6C6259] leading-relaxed">
                הוספת כתובת Gmail של בן/בת הזוג מאפשרת להציץ בספריות זה של זה
                (חברים ואורחים אחרים לעולם לא רואים את הספרים שלכם).
              </p>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs bg-[#FAF7F2] px-3 py-2 rounded-xl">
                  <span className="truncate font-medium">{OWNER_EMAIL}</span>
                  <span className="text-[10px] font-semibold text-[#285D4D] inline-flex items-center gap-1 shrink-0">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    ניהול
                  </span>
                </div>

                {loading ? (
                  <div className="text-xs text-[#6C6259] py-2 text-center">
                    טוען...
                  </div>
                ) : (
                  allowed.map((entry) => {
                    const isConfirming = confirmRemoveEmail === entry.email;
                    const isConnected = householdProfiles.some(
                      (p) =>
                        p.email?.toLowerCase() === entry.email.toLowerCase()
                    );
                    return (
                      <div
                        key={entry.id}
                        className="flex items-center justify-between text-xs bg-[#FAF7F2] px-3 py-2 rounded-xl gap-2"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="font-medium text-[#231F1D] truncate">
                            {entry.email}
                          </p>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {entry.label && (
                              <span className="text-[10px] text-[#6C6259]">
                                {entry.label}
                              </span>
                            )}
                            <span
                              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${
                                isConnected
                                  ? "bg-emerald-50 text-emerald-700"
                                  : "bg-amber-50 text-amber-800"
                              }`}
                            >
                              {isConnected
                                ? "מחובר/ת ✓ (מופיע בספרייה)"
                                : "ממתין/ה להתחברות עם Google ורענון"}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveClick(entry.email)}
                          aria-label={`הסרת ${entry.email}`}
                          className={`h-9 rounded-lg text-xs font-semibold inline-flex items-center justify-center transition-all shrink-0 ${
                            isConfirming
                              ? "px-2.5 bg-red-600 text-white"
                              : "w-9 text-red-600 hover:bg-red-50"
                          }`}
                        >
                          {isConfirming ? (
                            "להסיר?"
                          ) : (
                            <Trash2 className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>

              <form onSubmit={handleAdd} className="space-y-2 pt-1">
                <input
                  type="email"
                  dir="ltr"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="name@gmail.com"
                  className="w-full h-10 px-3 rounded-xl bg-[#FAF7F2] border border-[#DED3C3] focus:border-[#B85038] outline-none text-[16px] sm:text-xs text-left"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newLabel}
                    onChange={(e) => setNewLabel(e.target.value)}
                    placeholder="שם (אופציונלי)"
                    className="flex-1 h-10 px-3 rounded-xl bg-[#FAF7F2] border border-[#DED3C3] focus:border-[#B85038] outline-none text-[16px] sm:text-xs"
                  />
                  <button
                    type="submit"
                    disabled={submitting}
                    className="h-10 px-4 rounded-xl bg-[#B85038] hover:bg-[#973D28] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                  >
                    {submitting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <UserPlus className="w-3.5 h-3.5" />
                    )}
                    הוספה
                  </button>
                </div>
                {error && <p className="text-xs text-red-600">{error}</p>}
              </form>
            </div>
          )}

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
