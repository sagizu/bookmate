"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import {
  linkWithPopup,
  onAuthStateChanged,
  signInAnonymously,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  type User,
} from "firebase/auth";
import {
  BarChart3,
  BookOpen,
  CloudUpload,
  Library,
  Loader2,
  Plus,
  ScanBarcode,
  Settings,
  Share2,
  Sparkles,
  Upload,
  UserRound,
  X,
} from "lucide-react";
import { LibraryTab } from "@/components/LibraryTab";
import { PwaInstallBanner } from "@/components/PwaInstallBanner";
import { auth, googleProvider } from "@/lib/firebase";
import { buildSharedShelfUrl } from "@/lib/shelf-share";
import type { IsbnLookupResult } from "@/lib/isbn";
import {
  createBook,
  createBooksBatch,
  deleteBook,
  dismissRecommendation,
  fetchUserPreferences,
  patchBook,
  saveUserPreferences,
  subscribeDismissedRecommendations,
  subscribeUserBooks,
  updateBook,
  upsertUserProfile,
  type BookWriteInput,
} from "@/lib/firestore-client";
import type {
  Book,
  BookStatus,
  DismissedRecommendation,
  RecommendationItem,
} from "@/types/book";

const BookFormModal = dynamic(
  () => import("@/components/BookFormModal").then((m) => m.BookFormModal),
  { ssr: false }
);
const AccountSettingsModal = dynamic(
  () =>
    import("@/components/AccountSettingsModal").then(
      (m) => m.AccountSettingsModal
    ),
  { ssr: false }
);
const ImportBooksModal = dynamic(
  () =>
    import("@/components/ImportBooksModal").then((m) => m.ImportBooksModal),
  { ssr: false }
);
const IsbnScannerModal = dynamic(
  () =>
    import("@/components/IsbnScannerModal").then((m) => m.IsbnScannerModal),
  { ssr: false }
);
const RecommendationsTab = dynamic(
  () =>
    import("@/components/RecommendationsTab").then(
      (m) => m.RecommendationsTab
    ),
  {
    ssr: false,
    loading: () => (
      <div className="py-16 flex justify-center">
        <Loader2 className="w-6 h-6 text-[#B85038] animate-spin" />
      </div>
    ),
  }
);
const StatsTab = dynamic(
  () => import("@/components/StatsTab").then((m) => m.StatsTab),
  {
    ssr: false,
    loading: () => (
      <div className="py-16 flex justify-center">
        <Loader2 className="w-6 h-6 text-[#B85038] animate-spin" />
      </div>
    ),
  }
);

type ActiveTab = "library" | "recommend" | "stats";

export function BookMateApp() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [signingIn, setSigningIn] = useState<"google" | "guest" | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<ActiveTab>("library");

  const [myBooks, setMyBooks] = useState<Book[]>([]);
  const [myBooksLoading, setMyBooksLoading] = useState(true);
  const [booksLoadError, setBooksLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [dismissed, setDismissed] = useState<DismissedRecommendation[]>([]);

  const [formOpen, setFormOpen] = useState(false);
  const [editingBook, setEditingBook] = useState<Book | null>(null);
  const [prefillBook, setPrefillBook] = useState<{
    title: string;
    author?: string;
  } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [cloudAnnualGoal, setCloudAnnualGoal] = useState<number | null>(null);
  const [libbyLibraryKey, setLibbyLibraryKey] = useState<string>("telaviv");
  const [customDisplayName, setCustomDisplayName] = useState<string | null>(null);
  const [guestNudgeDismissed, setGuestNudgeDismissed] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.sessionStorage.getItem("bookmate_guest_nudge_dismissed") === "1";
    } catch {
      return false;
    }
  });
  const [authVersion, setAuthVersion] = useState(0);
  const [pendingGoogleSwitch, setPendingGoogleSwitch] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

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
        const guest =
          nextUser.isAnonymous || !nextUser.email || !nextUser.emailVerified;

        try {
          const prefs = await fetchUserPreferences(nextUser.uid);
          const resolvedDisplayName =
            prefs.displayName && prefs.displayName !== "מצב אורח"
              ? prefs.displayName
              : guest
              ? "מצב אורח"
              : nextUser.displayName ||
                nextUser.email?.split("@")[0] ||
                "קורא ב-BookMate";
          await upsertUserProfile({
            uid: nextUser.uid,
            displayName: resolvedDisplayName,
            email: guest ? null : nextUser.email,
            photoURL: guest ? null : nextUser.photoURL,
            isGuest: guest,
          });
          setCloudAnnualGoal(prefs.annualGoal);
          setLibbyLibraryKey(prefs.libbyLibraryKey || "telaviv");
          setCustomDisplayName(
            prefs.displayName && prefs.displayName !== "מצב אורח"
              ? prefs.displayName
              : null
          );
        } catch (err) {
          console.error("Profile sync warning:", err);
        }
      } else {
        setMyBooks([]);
        setBooksLoadError(null);
        setDismissed([]);
        setCloudAnnualGoal(null);
        setLibbyLibraryKey("telaviv");
        setCustomDisplayName(null);
        setFormOpen(false);
        setEditingBook(null);
        setImportOpen(false);
      }
      setAuthLoading(false);
    });
    return () => unsub();
  }, []);

  // Subscribe to user's personal books & dismissed recommendations
  useEffect(() => {
    if (!user) return;
    setMyBooksLoading(true);
    setBooksLoadError(null);

    const unsubMyBooks = subscribeUserBooks(
      user.uid,
      (list) => {
        setMyBooks(list);
        setBooksLoadError(null);
        setMyBooksLoading(false);
      },
      (err) => {
        console.error("Books subscription error:", err);
        setBooksLoadError("לא הצלחנו לטעון את הספרייה כרגע. אפשר לנסות שוב.");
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
  }, [user, reloadTick]);

  // Handle 1-tap Deep Link (?addTitle=...&addAuthor=...) once signed in
  useEffect(() => {
    if (!user || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const addTitle = params.get("addTitle")?.trim().slice(0, 150) || "";
    const addAuthor = params.get("addAuthor")?.trim().slice(0, 120) || "";
    if (!addTitle) return;

    setEditingBook(null);
    setPrefillBook({ title: addTitle, author: addAuthor || undefined });
    setFormOpen(true);

    // Clean deep-link params from URL so refreshing doesn't re-open the modal
    params.delete("addTitle");
    params.delete("addAuthor");
    const nextSearch = params.toString();
    const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}`;
    window.history.replaceState({}, "", cleanUrl);
  }, [user]);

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
      // Force JWT refresh so Firestore sees the newly linked email & email_verified claims!
      await linkedUser.getIdToken(true);
      setUser(linkedUser);
      setAuthVersion((v) => v + 1);
      const isNowGuest =
        linkedUser.isAnonymous || !linkedUser.email || !linkedUser.emailVerified;
      await upsertUserProfile({
        uid: linkedUser.uid,
        displayName: isNowGuest
          ? "מצב אורח"
          : linkedUser.displayName ||
            linkedUser.email?.split("@")[0] ||
            "קורא ב-BookMate",
        email: isNowGuest ? null : linkedUser.email,
        photoURL: isNowGuest ? null : linkedUser.photoURL,
        isGuest: isNowGuest,
      });
      showToast("החשבון חובר ל-Google! כל הספרים שלך נשמרו.");
    } catch (err) {
      const code = (err as { code?: string })?.code || "";
      if (code === "auth/credential-already-in-use") {
        if (myBooks.length > 0) {
          setPendingGoogleSwitch(true);
        } else {
          try {
            await signInWithPopup(auth, googleProvider);
            showToast("התחברת לחשבון ה-Google הקיים שלך.");
          } catch {
            showToast("לא ניתן היה להתחבר כרגע. אפשר לנסות שוב.");
          }
        }
      } else if (code !== "auth/popup-closed-by-user") {
        showToast("לא ניתן היה לחבר כרגע. אפשר לנסות שוב.");
      }
    }
  };

  const handleConfirmSwitchToExistingGoogle = async () => {
    setPendingGoogleSwitch(false);
    try {
      await signInWithPopup(auth, googleProvider);
      showToast("התחברת לחשבון ה-Google הקיים שלך.");
    } catch (err) {
      const code = (err as { code?: string })?.code || "";
      if (code !== "auth/popup-closed-by-user") {
        showToast("לא ניתן היה להתחבר כרגע. אפשר לנסות שוב.");
      }
    }
  };

  const handleCloseForm = useCallback(() => {
    setFormOpen(false);
    setPrefillBook(null);
  }, []);
  const handleCloseSettings = useCallback(() => setSettingsOpen(false), []);
  const handleCloseImport = useCallback(() => setImportOpen(false), []);
  const getIdToken = useCallback(
    () => (user ? user.getIdToken() : Promise.resolve("")),
    [user, authVersion]
  );

  const handleTabSelect = (tab: ActiveTab) => {
    if (activeTab === tab) {
      if (typeof window !== "undefined") {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
      return;
    }
    setActiveTab(tab);
  };

  const handleSaveAnnualGoal = async (goal: number) => {
    setCloudAnnualGoal(goal);
    if (!user) return;
    try {
      await saveUserPreferences(user.uid, { annualGoal: goal });
    } catch {
      // Local fallback already saved in StatsTab
    }
  };

  const handleChangeLibbyLibraryKey = async (key: string) => {
    setLibbyLibraryKey(key);
    if (!user) return;
    try {
      await saveUserPreferences(user.uid, { libbyLibraryKey: key });
      showToast("הגדרת ספריית ליבי עודכנה!");
    } catch {
      showToast("לא הצלחנו לשמור את ההגדרה בענן כרגע.");
    }
  };

  const handleImportBooks = async (items: BookWriteInput[]) => {
    if (!user || items.length === 0) return;
    const count = await createBooksBatch(user.uid, items);
    showToast(
      count === 1
        ? "יובא ספר אחד לספרייה!"
        : `יובאו ${count} ספרים לספרייה!`
    );
  };

  const handleQuickStatusChange = async (
    book: Book,
    nextStatus: BookStatus
  ) => {
    if (!user) return;
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
      2,
      "0"
    )}-${String(now.getDate()).padStart(2, "0")}`;
    await patchBook(user.uid, book.id, {
      status: nextStatus,
      ...(nextStatus === "read" && !book.finishedAt ? { finishedAt: today } : {}),
    });
    showToast(
      nextStatus === "reading"
        ? `"${book.title}" הועבר לקריאה עכשיו!`
        : `"${book.title}" סומן כנקרא! לחיצה עליו תאפשר לדרג.`
    );
  };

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
            await patchBook(user.uid, book.id, {
              coverUrl: data.coverUrl,
              ...(!book.pages && data.pages ? { pages: data.pages } : {}),
              ...(!book.englishTitle && data.englishTitle
                ? { englishTitle: data.englishTitle }
                : {}),
              ...(!book.englishAuthor && data.englishAuthor
                ? { englishAuthor: data.englishAuthor }
                : {}),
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

  const handleShareTopShelf = async () => {
    const origin =
      typeof window !== "undefined"
        ? window.location.origin
        : "https://bookmate-il.vercel.app";
    const ownerName =
      user && !user.isAnonymous ? user.displayName || user.email || "" : "";
    const url = buildSharedShelfUrl(origin, ownerName, myBooks);
    if (!url) {
      showToast("יש להוסיף לפחות ספר אחד שנקרא כדי לשתף את המדף המומלץ.");
      return;
    }
    try {
      if (typeof navigator !== "undefined" && navigator.share) {
        await navigator.share({
          title: "המדף המומלץ שלי ב-BookMate",
          text: "הנה הספרים שהכי אהבתי ב-BookMate 📚",
          url,
        });
        return;
      }
    } catch (err) {
      if ((err as Error)?.name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(url);
      showToast("קישור ל'מדף המומלץ שלי' הועתק! אפשר לשלוח לחברים 📲");
    } catch {
      window.prompt("העתיקו את הקישור למדף המומלץ:", url);
    }
  };

  const handleBulkEnrichBooks = async (targets: Book[]) => {
    if (!user || targets.length === 0) return;
    const token = await user.getIdToken();
    let updated = 0;

    // Gentle batches of 2 to respect free-tier rate limits
    for (let i = 0; i < targets.length; i += 2) {
      const chunk = targets.slice(i, i + 2);
      await Promise.all(
        chunk.map(async (book) => {
          try {
            const params = new URLSearchParams({ title: book.title });
            if (book.author) params.set("author", book.author);
            if (book.coverUrl) params.set("skipCover", "1");
            const res = await fetch(`/api/books/metadata?${params.toString()}`, {
              cache: "no-store",
              headers: token ? { Authorization: `Bearer ${token}` } : undefined,
            });
            if (!res.ok) return;
            const data = (await res.json()) as {
              coverUrl?: string | null;
              genre?: string | null;
              pages?: number | null;
              englishTitle?: string | null;
              englishAuthor?: string | null;
              seriesName?: string | null;
              seriesOrder?: number | null;
            };
            const patch: Partial<BookWriteInput> = {};
            if (!book.coverUrl && data.coverUrl) patch.coverUrl = data.coverUrl;
            if (!book.genre && data.genre) patch.genre = data.genre;
            if (!book.pages && data.pages) patch.pages = data.pages;
            if (!book.englishTitle && data.englishTitle)
              patch.englishTitle = data.englishTitle;
            if (!book.englishAuthor && data.englishAuthor)
              patch.englishAuthor = data.englishAuthor;
            if (!book.seriesName && data.seriesName) {
              patch.seriesName = data.seriesName;
              if (data.seriesOrder) patch.seriesOrder = data.seriesOrder;
            }
            if (Object.keys(patch).length > 0) {
              await patchBook(user.uid, book.id, patch);
              updated++;
            }
          } catch {
            // Skip individual book errors gracefully
          }
        })
      );
    }

    showToast(
      updated > 0
        ? `הושלמו פרטים וכריכות עבור ${updated} ספרים!`
        : "לא נמצאו פרטים חדשים להשלמה כרגע."
    );
  };

  const handleMarkRecommendationRead = async (rec: RecommendationItem) => {
    if (!user) return;
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
      2,
      "0"
    )}-${String(now.getDate()).padStart(2, "0")}`;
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
      status: "read",
      notes: "",
      source: rec.libby.found ? "libby" : "evrit",
      libbyId: rec.libby.libbyId,
      finishedAt: today,
    });
    showToast(`"${rec.title}" נוסף ל'קראתי' — אפשר לדרג אותו בספרייה!`);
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
            <h1 className="font-logo text-3xl font-bold text-[#231F1D]">
              BookMate
            </h1>
            <p className="text-sm text-[#6C6259] leading-relaxed">
              המדף החכם לקוראים בעברית — ספרייה אישית, זמינות חיה בליבי והמלצות AI מדויקות.
            </p>
          </div>

          <ul className="text-right space-y-2 bg-[#FAF7F2] rounded-2xl p-3.5 border border-[#EFE7DA] text-xs text-[#3B332E]">
            <li className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-lg bg-[#285D4D]/12 text-[#285D4D] flex items-center justify-center shrink-0">
                <ScanBarcode className="w-3.5 h-3.5" />
              </span>
              <span>
                <strong>סריקת ברקוד בחנות</strong> — בדיקה בשנייה אם הספר זמין בחינם בליבי
              </span>
            </li>
            <li className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-lg bg-[#B85038]/12 text-[#B85038] flex items-center justify-center shrink-0">
                <Sparkles className="w-3.5 h-3.5" />
              </span>
              <span>
                <strong>המלצות AI בעברית</strong> — לפי הדירוגים, ההערות והז&apos;אנר שבא לך
              </span>
            </li>
            <li className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-lg bg-[#D98A2B]/15 text-[#9E6014] flex items-center justify-center shrink-0">
                <Upload className="w-3.5 h-3.5" />
              </span>
              <span>
                <strong>מעקב סדרות וייבוא מ-Goodreads</strong> — 100% חינם, גם בלי הרשמה
              </span>
            </li>
          </ul>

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
  const fallbackName = isGuest
    ? "מצב אורח"
    : user.displayName || user.email?.split("@")[0] || "קורא ב-BookMate";
  const resolvedUserName = customDisplayName || fallbackName;
  const headerGreeting =
    !customDisplayName && isGuest
      ? "מצב אורח"
      : `שלום, ${resolvedUserName.split(" ")[0]}`;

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
              <h1 className="font-logo text-xl font-bold text-[#231F1D] leading-none">
                BookMate
              </h1>
              <p className="text-[11px] text-[#6C6259] mt-0.5">
                {headerGreeting}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              aria-label="סריקת ברקוד ISBN"
              title="סריקת ברקוד ספר"
              className="w-10 h-10 rounded-xl bg-white border border-[#EAE1D4] hover:bg-[#F4EFE7] flex items-center justify-center text-[#524942] transition-colors"
            >
              <ScanBarcode className="w-4 h-4 text-[#285D4D]" />
            </button>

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
      <main className="flex-1 px-4 pt-4 pb-28 space-y-3">
        {/* Gentle dismissible Guest Cloud-Backup Nudge at 3+ books */}
        {isGuest && myBooks.length >= 3 && !guestNudgeDismissed && (
          <div className="bg-amber-50/90 border border-amber-200 rounded-2xl p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <div className="flex items-start justify-between gap-2 min-w-0">
              <div className="flex items-start gap-2 min-w-0">
                <CloudUpload className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <p className="text-xs text-amber-950 leading-snug">
                  יש לך כבר {myBooks.length} ספרים במצב אורח — חיבור ל-Google יגבה אותם בענן ויסנכרן בין מכשירים.
                </p>
              </div>
              <button
                type="button"
                aria-label="סגירת הודעה"
                onClick={() => {
                  setGuestNudgeDismissed(true);
                  try {
                    window.sessionStorage.setItem(
                      "bookmate_guest_nudge_dismissed",
                      "1"
                    );
                  } catch {
                    // ignore
                  }
                }}
                className="min-w-[36px] min-h-[36px] -m-1.5 flex items-center justify-center text-amber-700 hover:text-amber-950 shrink-0 sm:hidden"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleUpgradeGuestToGoogle}
                className="w-full sm:w-auto h-9 px-3.5 rounded-xl bg-[#231F1D] text-white text-xs font-semibold"
              >
                גיבוי ב-Google
              </button>
              <button
                type="button"
                aria-label="סגירת הודעה"
                onClick={() => {
                  setGuestNudgeDismissed(true);
                  try {
                    window.sessionStorage.setItem(
                      "bookmate_guest_nudge_dismissed",
                      "1"
                    );
                  } catch {
                    // ignore
                  }
                }}
                className="hidden sm:flex min-w-[36px] min-h-[36px] items-center justify-center text-amber-700 hover:text-amber-950"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Smart PWA Install Banner (hidden in standalone mode or while guest backup nudge is active) */}
        {!(isGuest && myBooks.length >= 3 && !guestNudgeDismissed) && (
          <PwaInstallBanner bookCount={myBooks.length} />
        )}

        {activeTab === "library" ? (
          <LibraryTab
            books={myBooks}
            loading={myBooksLoading}
            loadError={booksLoadError}
            libbyLibraryKey={libbyLibraryKey}
            onRetryLoad={() => setReloadTick((t) => t + 1)}
            onOpenAdd={() => {
              setEditingBook(null);
              setFormOpen(true);
            }}
            onOpenImport={() => setImportOpen(true)}
            onEditBook={(book) => {
              setEditingBook(book);
              setFormOpen(true);
            }}
            onQuickStatusChange={handleQuickStatusChange}
            onFillSeriesCovers={handleFillSeriesCovers}
            onBulkEnrichBooks={handleBulkEnrichBooks}
            onGoToRecommend={() => setActiveTab("recommend")}
          />
        ) : activeTab === "recommend" ? (
          <RecommendationsTab
            userId={user.uid}
            books={myBooks}
            dismissed={dismissed}
            libbyLibraryKey={libbyLibraryKey}
            getIdToken={getIdToken}
            onSaveWantToRead={handleSaveRecommendation}
            onMarkAlreadyRead={handleMarkRecommendationRead}
            onStartReadingBook={(book) =>
              handleQuickStatusChange(book, "reading")
            }
            onDismissItem={handleDismissRecommendation}
          />
        ) : (
          <StatsTab
            books={myBooks}
            userName={
              isGuest ? "" : user.displayName || user.email || ""
            }
            isGuest={isGuest}
            cloudAnnualGoal={cloudAnnualGoal}
            onSaveAnnualGoal={handleSaveAnnualGoal}
            onEditBook={(book) => {
              setEditingBook(book);
              setFormOpen(true);
            }}
            onOpenAdd={() => {
              setEditingBook(null);
              setFormOpen(true);
            }}
            onNotify={showToast}
          />
        )}
      </main>

      {/* Bottom Navigation Bar */}
      <nav
        aria-label="ניווט ראשי"
        className="fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#EAE1D4] safe-bottom"
      >
        <div className="max-w-2xl mx-auto px-3 pt-2 pb-1 grid grid-cols-4 items-center gap-1.5">
          <button
            type="button"
            aria-current={activeTab === "library" ? "page" : undefined}
            onClick={() => handleTabSelect("library")}
            className={`flex flex-col items-center justify-center py-1.5 rounded-2xl transition-colors ${
              activeTab === "library"
                ? "text-[#B85038] bg-[#B85038]/10 font-bold"
                : "text-[#6C6259] hover:text-[#231F1D]"
            }`}
          >
            <Library className="w-5 h-5" />
            <span className="text-[11px] mt-0.5">הספרייה</span>
          </button>

          <button
            type="button"
            onClick={() => {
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
            aria-current={activeTab === "recommend" ? "page" : undefined}
            onClick={() => handleTabSelect("recommend")}
            className={`flex flex-col items-center justify-center py-1.5 rounded-2xl transition-colors ${
              activeTab === "recommend"
                ? "text-[#B85038] bg-[#B85038]/10 font-bold"
                : "text-[#6C6259] hover:text-[#231F1D]"
            }`}
          >
            <Sparkles className="w-5 h-5" />
            <span className="text-[11px] mt-0.5">המלצות AI</span>
          </button>

          <button
            type="button"
            aria-current={activeTab === "stats" ? "page" : undefined}
            onClick={() => handleTabSelect("stats")}
            className={`flex flex-col items-center justify-center py-1.5 rounded-2xl transition-colors ${
              activeTab === "stats"
                ? "text-[#B85038] bg-[#B85038]/10 font-bold"
                : "text-[#6C6259] hover:text-[#231F1D]"
            }`}
          >
            <BarChart3 className="w-5 h-5" />
            <span className="text-[11px] mt-0.5">סיכום</span>
          </button>
        </div>
      </nav>

      {/* Modals (lazy-loaded & mounted only when opened) */}
      {formOpen && (
        <BookFormModal
          open={formOpen}
          editingBook={editingBook}
          prefillBook={prefillBook}
          existingBooks={myBooks}
          getIdToken={getIdToken}
          onClose={handleCloseForm}
          onSave={handleSaveBook}
          onSaveSeries={handleSaveSeries}
          onDelete={handleDeleteBook}
          onNotify={showToast}
        />
      )}

      {settingsOpen && (
        <AccountSettingsModal
          open={settingsOpen}
          userEmail={user.email}
          userName={resolvedUserName}
          isGuest={isGuest}
          bookCount={myBooks.length}
          libbyLibraryKey={libbyLibraryKey}
          onChangeLibbyLibraryKey={handleChangeLibbyLibraryKey}
          onUpdateDisplayName={async (nextName) => {
            const clean = nextName.trim().slice(0, 60);
            if (!clean) return;
            await saveUserPreferences(user.uid, { displayName: clean });
            try {
              await updateProfile(user, { displayName: clean });
            } catch {
              // Firestore already persisted the displayName
            }
            setCustomDisplayName(clean);
            showToast(`שם התצוגה עודכן ל-"${clean}"`);
          }}
          onOpenImport={() => setImportOpen(true)}
          onShareTopShelf={handleShareTopShelf}
          onClose={handleCloseSettings}
          onSignOut={handleSignOut}
          onUpgradeToGoogle={handleUpgradeGuestToGoogle}
          onShareApp={handleShareApp}
        />
      )}

      {importOpen && (
        <ImportBooksModal
          open={importOpen}
          existingBooks={myBooks}
          onClose={handleCloseImport}
          onImportBooks={handleImportBooks}
        />
      )}

      {scannerOpen && (
        <IsbnScannerModal
          open={scannerOpen}
          existingBooks={myBooks}
          libbyLibraryKey={libbyLibraryKey}
          getIdToken={getIdToken}
          onClose={() => setScannerOpen(false)}
          onQuickSaveWantToRead={async (item: IsbnLookupResult) => {
            if (!user || !item.title) return;
            await createBook(user.uid, {
              title: item.title,
              author: item.author || "",
              genre: item.genre,
              pages: item.pages,
              coverUrl: item.coverUrl,
              status: "want_to_read",
              rating: null,
              notes: "",
              source: "print",
              libbyId: item.libby?.libbyId || null,
              finishedAt: null,
            });
            showToast(`"${item.title}" נשמר ב"רוצה לקרוא"`);
          }}
          onOpenFullForm={(item: IsbnLookupResult) => {
            setScannerOpen(false);
            setEditingBook(null);
            setPrefillBook({
              title: item.title || "",
              author: item.author || undefined,
            });
            setFormOpen(true);
          }}
        />
      )}

      {/* Confirmation when linking Guest to an ALREADY-EXISTING Google account */}
      {pendingGoogleSwitch && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPendingGoogleSwitch(false);
          }}
        >
          <div className="w-full max-w-sm bg-white rounded-3xl p-5 border border-[#EAE1D4] shadow-2xl space-y-3.5">
            <h3 className="font-serif-he text-lg font-bold text-[#231F1D]">
              לחשבון Google זה כבר קיימת ספרייה
            </h3>
            <p className="text-xs text-[#524942] leading-relaxed">
              מעבר לחשבון Google הקיים יחליף את התצוגה לספרייה השמורה בו, ו-
              {myBooks.length} הספרים שבמצב האורח הנוכחי לא יועברו אליו. להמשיך?
            </p>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleConfirmSwitchToExistingGoogle}
                className="flex-1 h-10 rounded-xl bg-[#B85038] hover:bg-[#973D28] text-white text-xs font-semibold"
              >
                מעבר לחשבון הקיים
              </button>
              <button
                type="button"
                onClick={() => setPendingGoogleSwitch(false)}
                className="px-4 h-10 rounded-xl bg-[#FAF7F2] border border-[#DED3C3] text-[#524942] text-xs font-semibold"
              >
                ביטול
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 bg-[#231F1D] text-white text-xs font-medium px-4 py-2.5 rounded-full shadow-lg max-w-[calc(100vw-2rem)] text-center pointer-events-none">
          {toast}
        </div>
      )}
    </div>
  );
}
