"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CloudCheck,
  LogIn,
  LogOut,
  Share2,
  Smartphone,
  X,
} from "lucide-react";

interface FamilySettingsModalProps {
  open: boolean;
  userEmail: string | null;
  userName: string;
  isGuest: boolean;
  bookCount: number;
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
  onClose,
  onSignOut,
  onUpgradeToGoogle,
  onShareApp,
}: FamilySettingsModalProps) {
  const [confirmGuestSignOut, setConfirmGuestSignOut] = useState(false);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) {
      setConfirmGuestSignOut(false);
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

  if (!open) return null;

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

        <div className="p-5 overflow-y-auto space-y-4 safe-bottom">
          {/* Account Info */}
          <div className="bg-white rounded-2xl p-4 border border-[#EAE1D4] space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold text-sm text-[#231F1D] truncate">
                  {isGuest ? "מצב אורח" : userName}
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
                חיבור לחשבון Google לסנכרון בין מכשירים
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
