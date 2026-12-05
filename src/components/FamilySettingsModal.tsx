"use client";

import { useEffect, useState } from "react";
import {
  LogOut,
  Smartphone,
  Trash2,
  UserPlus,
  Users,
  X,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import {
  addAllowedEmail,
  fetchAllowedEmails,
  removeAllowedEmail,
} from "@/lib/firestore-client";
import { OWNER_EMAIL } from "@/lib/firebase";
import type { AllowedEmailEntry } from "@/types/book";

interface FamilySettingsModalProps {
  open: boolean;
  userEmail: string;
  userName: string;
  onClose: () => void;
  onSignOut: () => Promise<void>;
}

export function FamilySettingsModal({
  open,
  userEmail,
  userName,
  onClose,
  onSignOut,
}: FamilySettingsModalProps) {
  const isOwner = userEmail.toLowerCase() === OWNER_EMAIL;
  const [allowed, setAllowed] = useState<AllowedEmailEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    if (!cleaned || !cleaned.includes("@")) {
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

  const handleRemove = async (email: string) => {
    if (!window.confirm(`להסיר את הגישה של ${email}?`)) return;
    try {
      await removeAllowedEmail(email);
      setAllowed((prev) => prev.filter((item) => item.email !== email));
    } catch {
      setError("לא ניתן להסיר כרגע.");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[2px] p-0 sm:p-4">
      <div className="w-full max-w-md max-h-[90dvh] bg-[#FAF7F2] rounded-t-3xl sm:rounded-3xl shadow-2xl border border-[#EAE1D4] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 bg-white border-b border-[#EAE1D4]">
          <h2 className="font-serif-he text-xl font-bold text-[#231F1D]">
            הגדרות וחשבון
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="סגור"
            className="p-2 rounded-full hover:bg-[#F4EFE7] text-[#6C6259]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 safe-bottom">
          {/* Account Info */}
          <div className="bg-white rounded-2xl p-4 border border-[#EAE1D4] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-semibold text-sm text-[#231F1D] truncate">
                {userName}
              </p>
              <p className="text-xs text-[#6C6259] truncate">{userEmail}</p>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              className="px-3 py-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              התנתק
            </button>
          </div>

          {/* Family Allowlist Manager (Owner only) */}
          {isOwner && (
            <div className="bg-white rounded-2xl p-4 border border-[#EAE1D4] space-y-3">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#B85038]" />
                <h3 className="text-sm font-bold text-[#231F1D]">
                  בני משפחה מורשים
                </h3>
              </div>
              <p className="text-xs text-[#6C6259] leading-relaxed">
                האפליקציה פרטית. הוסף כאן את כתובת ה-Gmail של אשתך כדי שתוכל
                להתחבר עם Google, לנהל ספרייה אישית ולהציץ גם בספרייה שלך.
              </p>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs bg-[#FAF7F2] px-3 py-2 rounded-xl">
                  <span className="truncate font-medium">{OWNER_EMAIL}</span>
                  <span className="text-[10px] font-semibold text-[#285D4D] inline-flex items-center gap-1 shrink-0">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    מנהל
                  </span>
                </div>

                {loading ? (
                  <div className="text-xs text-[#6C6259] py-2 text-center">
                    טוען...
                  </div>
                ) : (
                  allowed.map((entry) => (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between text-xs bg-[#FAF7F2] px-3 py-2 rounded-xl gap-2"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-[#231F1D] truncate">
                          {entry.email}
                        </p>
                        {entry.label && (
                          <p className="text-[10px] text-[#6C6259]">
                            {entry.label}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemove(entry.email)}
                        aria-label="הסר"
                        className="p-1.5 rounded-lg text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={handleAdd} className="space-y-2 pt-1">
                <input
                  type="email"
                  dir="ltr"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="wife@gmail.com"
                  className="w-full h-10 px-3 rounded-xl bg-[#FAF7F2] border border-[#DED3C3] focus:border-[#B85038] outline-none text-xs text-left"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newLabel}
                    onChange={(e) => setNewLabel(e.target.value)}
                    placeholder="שם (אופציונלי)"
                    className="flex-1 h-10 px-3 rounded-xl bg-[#FAF7F2] border border-[#DED3C3] focus:border-[#B85038] outline-none text-xs"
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
                    הוסף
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
                <strong>באייפון (Safari):</strong> לחצו על כפתור השיתוף (ריבוע עם
                חץ למעלה) ← <strong>&ldquo;הוסף למסך הבית&rdquo;</strong>.
              </li>
              <li>
                <strong>באנדרואיד (Chrome):</strong> לחצו על תפריט 3 הנקודות ←{" "}
                <strong>&ldquo;התקן אפליקציה&rdquo;</strong>.
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
