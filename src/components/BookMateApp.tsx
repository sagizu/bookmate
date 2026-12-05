"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  linkWithPopup,
  onAuthStateChanged,
  signInAnonymously,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from "firebase/auth";
import {
  BarChart3,
  BookOpen,
  Library,
  Loader2,
  Plus,
  Settings,
  Share2,
  Sparkles,
  UserRound,
} from "lucide-react";
import { BookFormModal } from "@/components/BookFormModal";
import { FamilySettingsModal } from "@/components/FamilySettingsModal";
import { LibraryTab } from "@/components/LibraryTab";
import { RecommendationsTab } from "@/components/RecommendationsTab";
import { StatsTab } from "@/components/StatsTab";
import { isBookAlreadyInLibrary } from "@/lib/book-urls";
import { auth, googleProvider } from "@/lib/firebase";
import {
  checkIsHouseholdMember,
  createBook,
  createBooksBatch,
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

type ActiveTab = "library" | "recommend" | "stats";

export function BookMateApp() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [signingIn, setSigningIn] = useState<"google" | "guest" | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isHousehold, setIsHousehold] = useState(false);

  const [activeTab, setActiveTab] = useState<ActiveTab>("library");
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [viewingUid, setViewingUid] = useState<string>("");

  const [myBooks, setMyBooks] = useState<Book[]>([]);
  const [partnerBooks, setPartnerBooks] = useState<Book[]>([]);
  const [myBooksLoading, setMyBooksLoading] = useState(true);
  const [partnerBooksLoading, setPartnerBooksLoading] = useState(false);
  const [dismissed, setDismissed] = useState<DismissedRecommendation[]>([]);

  const [formOpen, setFormOpen] = useState(false);
  const [editingBook, setEditingBook] = useState<Book | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const copyingPartnerRef = useRef<Set<string>>(new Set());

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  // Listen to Firebase Auth state (Google + Anonymous Guest)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthError(null);

      if (nextUser) {
        setViewingUid(nextUser.uid);
        const guest =
          nextUser.isAnonymous || !nextUser.email || !nextUser.emailVerified;
        const householdMember = guest
          ? false
          : await checkIsHouseholdMember(
              nextUser.email,
              nextUser.emailVerified
            );
        setIsHousehold(householdMember);

        try {
          await upsertUserProfile({
            uid: nextUser.uid,
            displayName: guest
              ? "אורח/ת"
              : nextUser.displayName ||
                nextUser.email?.split("@")[0] ||
                "קורא/ת",
            email: guest ? null : nextUser.email,
            photoURL: guest ? null : nextUser.photoURL,
            isGuest: guest,
            isHousehold: householdMember,
          });
        } catch (err) {
          console.error("Profile sync warning:", err);
        }
      } else {
        setIsHousehold(false);
        setProfiles([]);
        setMyBooks([]);
        setPartnerBooks([]);
        setDismissed([]);
        setViewingUid("");
        setFormOpen(false);
        setEditingBook(null);
      }
      setAuthLoading(false);
    });
    return () => unsub();
  }, []);

  // Subscribe to household profiles ONLY for verified household members
  useEffect(() => {
    if (!user || !isHousehold) {
      setProfiles([]);
      return;
    }

    const unsubProfiles = subscribeHouseholdProfiles(
      (list) => setProfiles(list),
      (err) => console.error("Household profiles error:", err)
    );
    return () => unsubProfiles();
  }, [user, isHousehold]);

  // Subscribe to my books & dismissed recommendations (stable: never tears down when peeking at partner!)
  useEffect(() => {
    if (!user) return;
    setMyBooksLoading(true);

    const unsubMyBooks = subscribeUserBooks(
      user.uid,
      (list) => {
        setMyBooks(list);
        setMyBooksLoading(false);
      },
      (err) => {
        console.error("Books subscription error:", err);
        setMyBooksLoading(false);
      }
    );

    const unsubDismissed = subscribeDismissedRecommendations(
      user.uid,
      setDismissed
    );

    return () => {
      unsubMyBooks();
      unsubDismissed();
    };
  }, [user]);

  // Subscribe to partner's books ONLY when peeking at another household member
  useEffect(() => {
    if (!user || !viewingUid || viewingUid === user.uid) {
      setPartnerBooks([]);
      setPartnerBooksLoading(false);
      return;
    }

    setPartnerBooksLoading(true);
    const unsub = subscribeUserBooks(
      viewingUid,
      (list) => {
        setPartnerBooks(list);
        setPartnerBooksLoading(false);
      },
      () => setPartnerBooksLoading(false)
    );
    return () => unsub();
  }, [user, viewingUid]);

  const viewedBooks =
    !user || !viewingUid || viewingUid === user.uid ? myBooks : partnerBooks;
  const booksLoading =
    !user || !viewingUid || viewingUid === user.uid
      ? myBooksLoading
      : partnerBooksLoading;

  const handleGoogleSignIn = async () => {
    setSigningIn("google");
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code || "";
      if (code === "auth/popup-blocked" || code === "auth/cancelled-popup-request") {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch {
          setAuthError("לא ניתן לפתוח חלון התחברות. אפשר לנסות שוב.");
        }
      } else if (code !== "auth/popup-closed-by-user") {
        setAuthError(
          `שגיאה בהתחברות עם Google (${code || "unknown"}). אפשר גם להמשיך ללא התחברות.`
        );
      }
    } finally {
      setSigningIn(null);
    }
  };

  const handleGuestSignIn = async () => {
    setSigningIn("guest");
    setAuthError(null);
    try {
      await signInAnonymously(auth);
      showToast("נכנסת במצב אורח — אפשר להתחיל להוסיף ספרים!");
    } catch (err) {
      console.error("Guest sign-in error:", err);
      setAuthError("לא הצלחנו לפתוח מצב אורח כרגע. אפשר לנסות שוב.");
    } finally {
      setSigningIn(null);
    }
  };

  const handleUpgradeGuestToGoogle = async () => {
    if (!user) return;
    setSettingsOpen(false);
    try {
      const cred = await linkWithPopup(user, googleProvider);
      const linkedUser = cred.user;
      setUser(linkedUser);
      const isNowGuest =
        linkedUser.isAnonymous || !linkedUser.email || !linkedUser.emailVerified;
      const householdMember = isNowGuest
        ? false
        : await checkIsHouseholdMember(
            linkedUser.email,
            linkedUser.emailVerified
          );
      setIsHousehold(householdMember);
      await upsertUserProfile({
        uid: linkedUser.uid,
        displayName: isNowGuest
          ? "אורח/ת"
          : linkedUser.displayName ||
            linkedUser.email?.split("@")[0] ||
            "קורא/ת",
        email: isNowGuest ? null : linkedUser.email,
        photoURL: isNowGuest ? null : linkedUser.photoURL,
        isGuest: isNowGuest,
        isHousehold: householdMember,
      });
      showToast("החשבון חובר ל-Google! כל הספרים שלך נשמרו.");
    } catch (err) {
      const code = (err as { code?: string })?.code || "";
      if (code === "auth/credential-already-in-use") {
        try {
          await signInWithPopup(auth, googleProvider);
          showToast("התחברת לחשבון ה-Google הקיים שלך.");
        } catch {
          showToast("לא ניתן היה להתחבר כרגע. אפשר לנסות שוב.");
        }
      } else if (code !== "auth/popup-closed-by-user") {
        showToast("לא ניתן היה לחבר כרגע. אפשר לנסות שוב.");
      }
    }
  };

  const handleCloseForm = useCallback(() => setFormOpen(false), []);
  const handleCloseSettings = useCallback(() => setSettingsOpen(false), []);
  const getIdToken = useCallback(
    () => (user ? user.getIdToken() : Promise.resolve("")),
    [user]
  );

  const handleShareApp = async () => {
    const shareUrl =
      typeof window !== "undefined"
        ? window.location.origin
        : "https://bookmate-il.vercel.app";
    const shareData = {
      title: "BookMate — ספריית ספרים והמלצות AI",
      text: "אפליקציה חינמית ונוחה לניהול הספרים שקראתם עם המלצות AI מותאמות לספרים בעברית (עברית וליבי) 📚✨",
      url: shareUrl,
    };

    try {
      if (typeof navigator !== "undefined" && navigator.share) {
        await navigator.share(shareData);
        return;
      }
    } catch (err) {
      // Ignore user cancel
      if ((err as Error)?.name === "AbortError") return;
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast("הקישור הועתק! אפשר לשלוח לחברים 📲");
    } catch {
      window.prompt("העתיקו את הקישור לשיתוף:", shareUrl);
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

  const handleSaveSeries = async (items: BookWriteInput[]) => {
    if (!user) return;
    const count = await createBooksBatch(user.uid, items);
    showToast(`נוספו ${count} ספרים מהסדרה לספרייה!`);
  };

  const handleDeleteBook = async (bookId: string) => {
    if (!user) return;
    await deleteBook(user.uid, bookId);
    showToast("הספר נמחק מהספרייה");
  };

  const handleFillSeriesCovers = async (seriesBooks: Book[]) => {
    if (!user) return;
    const missing = seriesBooks.filter((b) => !b.coverUrl);
    if (missing.length === 0) return;

    const token = await user.getIdToken();
    let filled = 0;

    // Fetch missing covers in small batches of 3 to stay fast & gentle on free-tier limits
    for (let i = 0; i < missing.length; i += 3) {
      const chunk = missing.slice(i, i + 3);
      await Promise.all(
        chunk.map(async (book) => {
          try {
            const params = new URLSearchParams({ title: book.title });
            if (book.author) params.set("author", book.author);
            const res = await fetch(`/api/books/metadata?${params.toString()}`, {
              headers: token ? { Authorization: `Bearer ${token}` } : undefined,
            });
            if (!res.ok) return;
            const data = (await res.json()) as {
              coverUrl?: string | null;
              pages?: number | null;
              englishTitle?: string | null;
              englishAuthor?: string | null;
            };
            if (!data.coverUrl) return;
            await updateBook(user.uid, book.id, {
              title: book.title,
              author: book.author,
              genre: book.genre,
              pages: book.pages ?? data.pages ?? null,
              englishTitle: book.englishTitle ?? data.englishTitle ?? null,
              englishAuthor: book.englishAuthor ?? data.englishAuthor ?? null,
              seriesName: book.seriesName,
              seriesOrder: book.seriesOrder,
              coverUrl: data.coverUrl,
              rating: book.rating,
              status: book.status,
              notes: book.notes,
              source: book.source,
              libbyId: book.libbyId,
              finishedAt: book.finishedAt,
            });
            filled++;
          } catch {
            // Skip individual failures gracefully
          }
        })
      );
    }

    showToast(
      filled > 0
        ? `הושלמו ${filled} כריכות לסדרה!`
        : "לא נמצאו כריכות נוספות כרגע — אפשר לנסות שוב בעוד רגע."
    );
  };

  const handleCopyPartnerBook = async (book: Book) => {
    if (!user) return;
    if (copyingPartnerRef.current.has(book.id)) return;
    const alreadyExists = isBookAlreadyInLibrary(
      {
        title: book.title,
        englishTitle: book.englishTitle,
        seriesName: book.seriesName,
        seriesOrder: book.seriesOrder,
      },
      myBooks
    );
    if (alreadyExists) {
      showToast("הספר כבר קיים בספרייה שלך");
      return;
    }
    copyingPartnerRef.current.add(book.id);
    try {
      await createBook(user.uid, {
        title: book.title,
        author: book.author,
        genre: book.genre,
        pages: book.pages,
        englishTitle: book.englishTitle,
        englishAuthor: book.englishAuthor,
        seriesName: book.seriesName,
        seriesOrder: book.seriesOrder,
        coverUrl: book.coverUrl,
        rating: null,
        status: "want_to_read",
        notes: "",
        source: book.source,
        libbyId: book.libbyId,
        finishedAt: null,
      });
      showToast(`"${book.title}" נוסף ל"רוצה לקרוא" שלך`);
    } catch (err) {
      console.error("Copy partner book failed:", err);
      showToast("לא הצלחנו לשמור את הספר כרגע. אפשר לנסות שוב.");
    } finally {
      copyingPartnerRef.current.delete(book.id);
    }
  };

  const handleSaveRecommendation = async (rec: RecommendationItem) => {
    if (!user) return;
    await createBook(user.uid, {
      title: rec.title,
      author: rec.author,
      genre: rec.genre || null,
      pages: null,
      englishTitle: rec.englishTitle || null,
      englishAuthor: rec.englishAuthor || null,
      seriesName: rec.seriesName || null,
      seriesOrder: rec.seriesOrder || null,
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

  // Sign-In / Guest Entry Screen
  if (!user) {
    return (
      <main className="min-h-dvh flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-sm bg-white rounded-3xl p-7 border border-[#EAE1D4] shadow-sm text-center space-y-5">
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

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={signingIn !== null}
              className="w-full h-12 rounded-2xl bg-[#231F1D] hover:bg-[#3A3431] text-white font-semibold text-sm flex items-center justify-center gap-2.5 shadow-sm transition-all active:scale-[0.99] disabled:opacity-60"
            >
              {signingIn === "google" ? (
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

            <button
              type="button"
              onClick={handleGuestSignIn}
              disabled={signingIn !== null}
              className="w-full h-12 rounded-2xl bg-[#FAF7F2] hover:bg-[#F1E9DD] text-[#231F1D] border border-[#DED3C3] font-semibold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.99] disabled:opacity-60"
            >
              {signingIn === "guest" ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#B85038]" />
              ) : (
                <UserRound className="w-4 h-4 text-[#B85038]" />
              )}
              המשך ללא התחברות (מצב אורח)
            </button>
          </div>

          {authError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl p-3">
              {authError}
            </p>
          )}

          <p className="text-[11px] text-[#9B8F82] leading-relaxed">
            התחברות עם Google מסנכרנת את הספרייה בין מכשירים. במצב אורח ניתן
            להתחיל מיד ולחבר לחשבון Google בהמשך.
          </p>
        </div>
      </main>
    );
  }

  const isGuest = user.isAnonymous || !user.email || !user.emailVerified;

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
                {isGuest
                  ? "מצב אורח"
                  : `שלום, ${(user.displayName || user.email || "").split(" ")[0]}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleShareApp}
              aria-label="שיתוף האפליקציה"
              title="שיתוף עם חברים"
              className="h-10 px-3 rounded-xl bg-white border border-[#EAE1D4] hover:bg-[#F4EFE7] flex items-center gap-1.5 text-xs font-semibold text-[#524942] transition-colors"
            >
              <Share2 className="w-4 h-4 text-[#B85038]" />
              <span className="hidden sm:inline">שיתוף</span>
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="הגדרות וחשבון"
              className="w-10 h-10 rounded-xl bg-white border border-[#EAE1D4] hover:bg-[#F4EFE7] flex items-center justify-center text-[#524942] transition-colors"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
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
            onFillSeriesCovers={handleFillSeriesCovers}
            onGoToRecommend={() => setActiveTab("recommend")}
          />
        ) : activeTab === "recommend" ? (
          <RecommendationsTab
            books={myBooks}
            dismissed={dismissed}
            getIdToken={getIdToken}
            onSaveWantToRead={handleSaveRecommendation}
            onDismissItem={handleDismissRecommendation}
          />
        ) : (
          <StatsTab
            books={myBooks}
            userName={
              isGuest ? "מצב אורח" : user.displayName || user.email || "קורא/ת"
            }
            onEditBook={(book) => {
              setEditingBook(book);
              setFormOpen(true);
            }}
            onNotify={showToast}
          />
        )}
      </main>

      {/* Bottom Navigation Bar */}
      <nav className="fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#EAE1D4] safe-bottom">
        <div className="max-w-2xl mx-auto px-3 pt-2 pb-1 grid grid-cols-4 items-center gap-1.5">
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

          <button
            type="button"
            onClick={() => {
              setViewingUid(user.uid);
              setEditingBook(null);
              setFormOpen(true);
            }}
            aria-label="הוספת ספר"
            className="h-11 mx-1 rounded-2xl bg-[#B85038] hover:bg-[#973D28] text-white font-semibold text-xs inline-flex items-center justify-center gap-1 shadow-sm active:scale-95 transition-all"
          >
            <Plus className="w-4 h-4" />
            <span>הוספה</span>
          </button>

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

          <button
            type="button"
            onClick={() => setActiveTab("stats")}
            className={`flex flex-col items-center justify-center py-1.5 rounded-2xl transition-colors ${
              activeTab === "stats"
                ? "text-[#B85038] font-bold"
                : "text-[#6C6259] hover:text-[#231F1D]"
            }`}
          >
            <BarChart3 className="w-5 h-5" />
            <span className="text-[11px] mt-0.5">סיכום</span>
          </button>
        </div>
      </nav>

      {/* Modals */}
      <BookFormModal
        open={formOpen}
        editingBook={editingBook}
        existingBooks={myBooks}
        getIdToken={getIdToken}
        onClose={handleCloseForm}
        onSave={handleSaveBook}
        onSaveSeries={handleSaveSeries}
        onDelete={handleDeleteBook}
      />

      <FamilySettingsModal
        open={settingsOpen}
        userEmail={user.email}
        userName={user.displayName || user.email || "מצב אורח"}
        isGuest={isGuest}
        bookCount={myBooks.length}
        householdProfiles={profiles}
        onClose={handleCloseSettings}
        onSignOut={handleSignOut}
        onUpgradeToGoogle={handleUpgradeGuestToGoogle}
        onShareApp={handleShareApp}
      />

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 bg-[#231F1D] text-white text-xs font-medium px-4 py-2.5 rounded-full shadow-lg max-w-[calc(100vw-2rem)] text-center pointer-events-none">
          {toast}
        </div>
      )}
    </div>
  );
}
