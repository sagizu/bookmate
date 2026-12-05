"use client";

import { useEffect, useState } from "react";
import {
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from "firebase/auth";
import {
  BookOpen,
  Library,
  Loader2,
  Plus,
  Settings,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { BookFormModal } from "@/components/BookFormModal";
import { FamilySettingsModal } from "@/components/FamilySettingsModal";
import { LibraryTab } from "@/components/LibraryTab";
import { RecommendationsTab } from "@/components/RecommendationsTab";
import { auth, googleProvider, OWNER_EMAIL } from "@/lib/firebase";
import {
  createBook,
  deleteBook,
  dismissRecommendation,
  subscribeDismissedRecommendations,
  subscribeHouseholdProfiles,
  subscribeUserBooks,
  updateBook,
  upsertUserProfile,
  type BookWriteInput,
} from "@/lib/firestore-client";
import type {
  Book,
  DismissedRecommendation,
  RecommendationItem,
  UserProfile,
} from "@/types/book";

type ActiveTab = "library" | "recommend";

export function BookMateApp() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [accessDenied, setAccessDenied] = useState(false);

  const [activeTab, setActiveTab] = useState<ActiveTab>("library");
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [viewingUid, setViewingUid] = useState<string>("");

  const [myBooks, setMyBooks] = useState<Book[]>([]);
  const [viewedBooks, setViewedBooks] = useState<Book[]>([]);
  const [booksLoading, setBooksLoading] = useState(true);
  const [dismissed, setDismissed] = useState<DismissedRecommendation[]>([]);

  const [formOpen, setFormOpen] = useState(false);
  const [editingBook, setEditingBook] = useState<Book | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3000);
  };

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAccessDenied(false);
      setAuthError(null);

      if (nextUser && nextUser.email) {
        setViewingUid(nextUser.uid);
        try {
          await upsertUserProfile({
            uid: nextUser.uid,
            displayName:
              nextUser.displayName || nextUser.email.split("@")[0] || "קורא",
            email: nextUser.email,
            photoURL: nextUser.photoURL,
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.includes("permission-denied") || msg.includes("PERMISSION_DENIED")) {
            setAccessDenied(true);
          }
        }
      }
      setAuthLoading(false);
    });
    return () => unsub();
  }, []);

  // Subscribe to household profiles, my books, and dismissed recs
  useEffect(() => {
    if (!user || accessDenied) return;

    const unsubProfiles = subscribeHouseholdProfiles(
      (list) => setProfiles(list),
      (err) => {
        if (err.message.includes("permission-denied")) {
          setAccessDenied(true);
        }
      }
    );

    const unsubMyBooks = subscribeUserBooks(
      user.uid,
      (list) => {
        setMyBooks(list);
        if (viewingUid === user.uid) {
          setViewedBooks(list);
          setBooksLoading(false);
        }
      },
      (err) => {
        if (err.message.includes("permission-denied")) {
          setAccessDenied(true);
        }
        setBooksLoading(false);
      }
    );

    const unsubDismissed = subscribeDismissedRecommendations(
      user.uid,
      setDismissed
    );

    return () => {
      unsubProfiles();
      unsubMyBooks();
      unsubDismissed();
    };
  }, [user, accessDenied, viewingUid]);

  // Subscribe to partner's books when peeking
  useEffect(() => {
    if (!user || accessDenied || !viewingUid) return;
    if (viewingUid === user.uid) {
      setViewedBooks(myBooks);
      setBooksLoading(false);
      return;
    }

    setBooksLoading(true);
    const unsub = subscribeUserBooks(
      viewingUid,
      (list) => {
        setViewedBooks(list);
        setBooksLoading(false);
      },
      () => setBooksLoading(false)
    );
    return () => unsub();
  }, [user, accessDenied, viewingUid, myBooks]);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code || "";
      if (
        code === "auth/popup-blocked" ||
        code === "auth/cancelled-popup-request"
      ) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch {
          setAuthError("לא ניתן לפתוח חלון התחברות. נסה שוב.");
        }
      } else if (code !== "auth/popup-closed-by-user") {
        setAuthError("שגיאה בהתחברות עם Google. ודאו ש-Google Sign-In מופעל.");
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    setSettingsOpen(false);
    await signOut(auth);
  };

  const handleSaveBook = async (data: BookWriteInput, existingId?: string) => {
    if (!user) return;
    if (existingId) {
      await updateBook(user.uid, existingId, data);
      showToast("הספר עודכן בהצלחה");
    } else {
      await createBook(user.uid, data);
      showToast("הספר נוסף לספרייה!");
    }
  };

  const handleDeleteBook = async (bookId: string) => {
    if (!user) return;
    await deleteBook(user.uid, bookId);
    showToast("הספר נמחק מהספרייה");
  };

  const handleCopyPartnerBook = async (book: Book) => {
    if (!user) return;
    const alreadyExists = myBooks.some(
      (b) => b.title.trim() === book.title.trim()
    );
    if (alreadyExists) {
      showToast("הספר כבר קיים בספרייה שלך");
      return;
    }
    await createBook(user.uid, {
      title: book.title,
      author: book.author,
      coverUrl: book.coverUrl,
      rating: null,
      status: "want_to_read",
      notes: "",
      source: book.source,
      libbyId: book.libbyId,
      finishedAt: null,
    });
    showToast(`"${book.title}" נוסף ל"רוצה לקרוא" שלך`);
  };

  const handleSaveRecommendation = async (rec: RecommendationItem) => {
    if (!user) return;
    await createBook(user.uid, {
      title: rec.title,
      author: rec.author,
      coverUrl: rec.coverUrl,
      rating: null,
      status: "want_to_read",
      notes: "",
      source: rec.libby.found ? "libby" : "evrit",
      libbyId: rec.libby.libbyId,
      finishedAt: null,
    });
    showToast(`"${rec.title}" נשמר לרשימת הקריאה`);
  };

  const handleDismissRecommendation = async (rec: RecommendationItem) => {
    if (!user) return;
    await dismissRecommendation(user.uid, rec.title, rec.author);
    showToast("רשמנו לפנינו — לא נמליץ על הספר הזה שוב");
  };

  // Loading state
  if (authLoading) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center gap-3 text-[#6C6259]">
        <Loader2 className="w-8 h-8 text-[#B85038] animate-spin" />
        <p className="text-sm font-medium">טוען את BookMate...</p>
      </div>
    );
  }

  // Sign-In Screen
  if (!user) {
    return (
      <main className="min-h-dvh flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-sm bg-white rounded-3xl p-7 border border-[#EAE1D4] shadow-sm text-center space-y-6">
          <div className="space-y-3">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-[#C75B42] to-[#9E3E28] mx-auto flex items-center justify-center text-white shadow-md">
              <BookOpen className="w-8 h-8" />
            </div>
            <h1 className="font-serif-he text-3xl font-bold text-[#231F1D]">
              BookMate
            </h1>
            <p className="text-sm text-[#6C6259] leading-relaxed">
              הספרייה האישית שלכם עם ציונים והמלצות AI מדויקות לספרים ב&ldquo;עברית&rdquo;
              וב&ldquo;ליבי&rdquo; (בית אריאלה).
            </p>
          </div>

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={signingIn}
            className="w-full h-12 rounded-2xl bg-[#231F1D] hover:bg-[#3A3431] text-white font-semibold text-sm flex items-center justify-center gap-2.5 shadow-sm transition-all active:scale-[0.99] disabled:opacity-60"
          >
            {signingIn ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <svg className="w-4 h-4" viewBox="0 0 24 24">
                <path
                  fill="#EA4335"
                  d="M12 5.04c1.9 0 3.63.65 4.98 1.93l3.73-3.73C18.45 1.15 15.48 0 12 0 7.31 0 3.25 2.69 1.28 6.61l4.35 3.38C6.65 7.01 9.11 5.04 12 5.04z"
                />
                <path
                  fill="#4285F4"
                  d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58l3.76 2.91c2.2-2.03 3.66-5.02 3.66-8.73z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.63 14.01a7.07 7.07 0 0 1 0-4.02L1.28 6.61a12 12 0 0 0 0 10.78l4.35-3.38z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.76-2.91c-1.08.72-2.45 1.16-4.17 1.16-2.89 0-5.35-1.97-6.37-4.63l-4.35 3.38C3.25 21.31 7.31 24 12 24z"
                />
              </svg>
            )}
            התחברות עם Google
          </button>

          {authError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl p-3">
              {authError}
            </p>
          )}

          <p className="text-[11px] text-[#9B8F82]">
            גישה פרטית לבני המשפחה המורשים בלבד
          </p>
        </div>
      </main>
    );
  }

  // Access Denied (user not in household allowlist yet)
  if (accessDenied) {
    return (
      <main className="min-h-dvh flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-sm bg-white rounded-3xl p-7 border border-[#EAE1D4] text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-amber-50 text-amber-700 mx-auto flex items-center justify-center">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <h2 className="font-serif-he text-xl font-bold text-[#231F1D]">
            החשבון ממתין לאישור משפחתי
          </h2>
          <p className="text-xs text-[#6C6259] leading-relaxed">
            התחברת עם <strong dir="ltr">{user.email}</strong>. כדי להיכנס ל-BookMate,
            בקשי מבעל החשבון ({OWNER_EMAIL}) להוסיף את המייל שלך דרך כפתור ההגדרות
            באפליקציה.
          </p>
          <div className="flex gap-2 justify-center pt-1">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2.5 rounded-xl bg-[#B85038] text-white text-xs font-semibold"
            >
              בדוק שוב
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="px-4 py-2.5 rounded-xl bg-[#FAF7F2] border border-[#EAE1D4] text-xs font-semibold text-[#524942]"
            >
              החלף חשבון
            </button>
          </div>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-dvh flex flex-col max-w-2xl mx-auto">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 bg-[#FAF7F2]/92 backdrop-blur-md border-b border-[#EAE1D4]/80 px-4 py-3 safe-top">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#C75B42] to-[#9E3E28] flex items-center justify-center text-white shadow-xs">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-serif-he text-xl font-bold text-[#231F1D] leading-none">
                BookMate
              </h1>
              <p className="text-[11px] text-[#6C6259] mt-0.5">
                שלום, {(user.displayName || user.email || "").split(" ")[0]}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="הגדרות וחשבון"
            className="w-10 h-10 rounded-xl bg-white border border-[#EAE1D4] hover:bg-[#F4EFE7] flex items-center justify-center text-[#524942] transition-colors"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 px-4 pt-4 pb-28">
        {activeTab === "library" ? (
          <LibraryTab
            currentUid={user.uid}
            viewingUid={viewingUid || user.uid}
            profiles={profiles}
            books={viewedBooks}
            loading={booksLoading}
            onSelectViewingUid={setViewingUid}
            onOpenAdd={() => {
              setEditingBook(null);
              setFormOpen(true);
            }}
            onEditBook={(book) => {
              setEditingBook(book);
              setFormOpen(true);
            }}
            onCopyToMyWantToRead={handleCopyPartnerBook}
            onGoToRecommend={() => setActiveTab("recommend")}
          />
        ) : (
          <RecommendationsTab
            books={myBooks}
            dismissed={dismissed}
            getIdToken={() => user.getIdToken()}
            onSaveWantToRead={handleSaveRecommendation}
            onDismissItem={handleDismissRecommendation}
          />
        )}
      </main>

      {/* Bottom Navigation Bar */}
      <nav className="fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#EAE1D4] safe-bottom">
        <div className="max-w-2xl mx-auto px-4 pt-2 pb-1 grid grid-cols-3 items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("library")}
            className={`flex flex-col items-center justify-center py-1.5 rounded-2xl transition-colors ${
              activeTab === "library"
                ? "text-[#B85038] font-bold"
                : "text-[#6C6259] hover:text-[#231F1D]"
            }`}
          >
            <Library className="w-5 h-5" />
            <span className="text-[11px] mt-0.5">הספרייה</span>
          </button>

          {/* Center Add Book Button */}
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => {
                setViewingUid(user.uid);
                setEditingBook(null);
                setFormOpen(true);
              }}
              aria-label="הוספת ספר"
              className="h-12 px-5 rounded-2xl bg-[#B85038] hover:bg-[#973D28] text-white font-semibold text-xs inline-flex items-center gap-1.5 shadow-md active:scale-95 transition-all"
            >
              <Plus className="w-5 h-5" />
              <span>הוסף ספר</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab("recommend")}
            className={`flex flex-col items-center justify-center py-1.5 rounded-2xl transition-colors ${
              activeTab === "recommend"
                ? "text-[#B85038] font-bold"
                : "text-[#6C6259] hover:text-[#231F1D]"
            }`}
          >
            <Sparkles className="w-5 h-5" />
            <span className="text-[11px] mt-0.5">המלצות AI</span>
          </button>
        </div>
      </nav>

      {/* Modals */}
      <BookFormModal
        open={formOpen}
        editingBook={editingBook}
        onClose={() => setFormOpen(false)}
        onSave={handleSaveBook}
        onDelete={handleDeleteBook}
      />

      <FamilySettingsModal
        open={settingsOpen}
        userEmail={user.email || ""}
        userName={user.displayName || user.email || ""}
        onClose={() => setSettingsOpen(false)}
        onSignOut={handleSignOut}
      />

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 bg-[#231F1D] text-white text-xs font-medium px-4 py-2.5 rounded-full shadow-lg whitespace-nowrap">
          {toast}
        </div>
      )}
    </div>
  );
}
