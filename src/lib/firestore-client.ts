import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import type {
  Book,
  BookSource,
  BookStatus,
  DismissedRecommendation,
} from "@/types/book";

function toDate(val: unknown): Date {
  if (val instanceof Timestamp) return val.toDate();
  if (val instanceof Date) return val;
  return new Date();
}

export function sanitizeHttpUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim().slice(0, 1500);
  if (/[\s\r\n]/.test(trimmed)) return null;
  if (/^https?:\/\/[^/\s]+(\/[^\s]*)?$/i.test(trimmed)) {
    // Always store HTTPS so CSP (img-src 'self' https:) never blocks saved covers
    return trimmed.replace(/^https?:\/\//i, "https://");
  }
  return null;
}

export interface BookWriteInput {
  title: string;
  author: string;
  genre?: string | null;
  pages?: number | null;
  englishTitle?: string | null;
  englishAuthor?: string | null;
  seriesName?: string | null;
  seriesOrder?: number | null;
  coverUrl: string | null;
  rating: number | null;
  status: BookStatus;
  notes: string;
  source: BookSource | null;
  libbyId: string | null;
  finishedAt: string | null;
}

const VALID_STATUSES: BookStatus[] = ["read", "reading", "want_to_read", "dnf"];
const VALID_SOURCES: BookSource[] = ["evrit", "libby", "print", "other"];

/**
 * Pure payload normalizer that strictly matches firestore.rules validation constraints.
 */
export function normalizeBookPayload(input: BookWriteInput) {
  const title = input.title.trim().slice(0, 250);
  if (!title) {
    throw new Error("יש להזין שם ספר");
  }

  const status: BookStatus = VALID_STATUSES.includes(input.status)
    ? input.status
    : "read";

  const source: BookSource | null =
    input.source && VALID_SOURCES.includes(input.source) ? input.source : null;

  const rating =
    input.rating !== null &&
    Number.isFinite(input.rating) &&
    Math.round(input.rating) >= 1 &&
    Math.round(input.rating) <= 10
      ? Math.round(input.rating)
      : null;

  const pages =
    input.pages !== null &&
    input.pages !== undefined &&
    Number.isFinite(input.pages) &&
    Math.round(input.pages) >= 1 &&
    Math.round(input.pages) <= 10000
      ? Math.round(input.pages)
      : null;

  const seriesName = input.seriesName
    ? input.seriesName.trim().slice(0, 150) || null
    : null;

  const seriesOrder =
    seriesName &&
    input.seriesOrder !== null &&
    input.seriesOrder !== undefined &&
    Number.isFinite(input.seriesOrder) &&
    Number.isInteger(input.seriesOrder) &&
    input.seriesOrder >= 1 &&
    input.seriesOrder <= 100
      ? input.seriesOrder
      : null;

  return {
    title,
    author: input.author.trim().slice(0, 200),
    genre: input.genre ? input.genre.trim().slice(0, 60) || null : null,
    pages,
    englishTitle: input.englishTitle
      ? input.englishTitle.trim().slice(0, 250) || null
      : null,
    englishAuthor: input.englishAuthor
      ? input.englishAuthor.trim().slice(0, 200) || null
      : null,
    seriesName,
    seriesOrder,
    coverUrl: sanitizeHttpUrl(input.coverUrl),
    rating,
    status,
    notes: input.notes.trim().slice(0, 2000),
    source,
    libbyId: input.libbyId ? input.libbyId.trim().slice(0, 100) || null : null,
    finishedAt: input.finishedAt
      ? input.finishedAt.trim().slice(0, 30) || null
      : null,
  };
}

export async function upsertUserProfile(profile: {
  uid: string;
  displayName: string;
  email: string | null;
  photoURL: string | null;
  isGuest: boolean;
}): Promise<void> {
  const ref = doc(db, "users", profile.uid);
  const safeName =
    (
      profile.displayName ||
      (profile.email ? profile.email.split("@")[0] : "אורח/ת")
    )
      .trim()
      .slice(0, 100) || "אורח/ת";

  await setDoc(
    ref,
    {
      displayName: safeName,
      email: profile.isGuest ? null : profile.email,
      photoURL: sanitizeHttpUrl(profile.photoURL),
      isGuest: profile.isGuest,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

export interface UserPreferences {
  annualGoal: number | null;
  libbyLibraryKey: string | null;
  displayName: string | null;
}

export async function fetchUserPreferences(uid: string): Promise<UserPreferences> {
  try {
    const snap = await getDoc(doc(db, "users", uid));
    if (!snap.exists()) {
      return { annualGoal: null, libbyLibraryKey: null, displayName: null };
    }
    const data = snap.data();
    const goal =
      typeof data.annualGoal === "number" &&
      data.annualGoal >= 1 &&
      data.annualGoal <= 365
        ? Math.round(data.annualGoal)
        : null;
    const libbyKey =
      typeof data.libbyLibraryKey === "string" &&
      /^[a-z0-9-]{1,40}$/.test(data.libbyLibraryKey)
        ? data.libbyLibraryKey
        : null;
    const displayName =
      typeof data.displayName === "string" && data.displayName.trim().length > 0
        ? data.displayName.trim().slice(0, 100)
        : null;
    return { annualGoal: goal, libbyLibraryKey: libbyKey, displayName };
  } catch {
    return { annualGoal: null, libbyLibraryKey: null, displayName: null };
  }
}

export async function saveUserPreferences(
  uid: string,
  prefs: Partial<UserPreferences>
): Promise<void> {
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if ("annualGoal" in prefs) {
    payload.annualGoal =
      typeof prefs.annualGoal === "number" &&
      prefs.annualGoal >= 1 &&
      prefs.annualGoal <= 365
        ? Math.round(prefs.annualGoal)
        : null;
  }
  if ("libbyLibraryKey" in prefs) {
    const cleaned = prefs.libbyLibraryKey?.trim().toLowerCase() || null;
    payload.libbyLibraryKey =
      cleaned && /^[a-z0-9-]{1,40}$/.test(cleaned) ? cleaned : null;
  }
  if ("displayName" in prefs) {
    const cleanedName = prefs.displayName?.trim().slice(0, 100) || "";
    if (cleanedName.length >= 1) {
      payload.displayName = cleanedName;
    }
  }
  await updateDoc(doc(db, "users", uid), payload);
}

export function subscribeUserBooks(
  uid: string,
  onData: (books: Book[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, "users", uid, "books"),
    orderBy("updatedAt", "desc"),
    limit(500)
  );
  return onSnapshot(
    q,
    (snap) => {
      const books: Book[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          title: String(data.title || ""),
          author: String(data.author || ""),
          genre: typeof data.genre === "string" ? data.genre : null,
          pages: typeof data.pages === "number" ? data.pages : null,
          englishTitle:
            typeof data.englishTitle === "string" ? data.englishTitle : null,
          englishAuthor:
            typeof data.englishAuthor === "string" ? data.englishAuthor : null,
          seriesName:
            typeof data.seriesName === "string" ? data.seriesName : null,
          seriesOrder:
            typeof data.seriesOrder === "number" ? data.seriesOrder : null,
          coverUrl: typeof data.coverUrl === "string" ? data.coverUrl : null,
          rating: typeof data.rating === "number" ? data.rating : null,
          status: (data.status as BookStatus) || "read",
          notes: String(data.notes || ""),
          source: (data.source as BookSource | null) ?? null,
          libbyId: typeof data.libbyId === "string" ? data.libbyId : null,
          finishedAt: typeof data.finishedAt === "string" ? data.finishedAt : null,
          createdAt: toDate(data.createdAt),
          updatedAt: toDate(data.updatedAt),
        };
      });
      onData(books);
    },
    (err) => onError?.(err)
  );
}

export async function createBook(
  uid: string,
  input: BookWriteInput
): Promise<string> {
  const payload = normalizeBookPayload(input);
  const now = serverTimestamp();
  const ref = await addDoc(collection(db, "users", uid, "books"), {
    ...payload,
    createdAt: now,
    updatedAt: now,
  });
  return ref.id;
}

/**
 * Atomically add multiple books (e.g. a whole book series) using Firestore writeBatch
 * so partial failures never leave half a series behind.
 */
export async function createBooksBatch(
  uid: string,
  inputs: BookWriteInput[]
): Promise<number> {
  if (inputs.length === 0) return 0;
  const bounded = inputs.slice(0, 100);
  // Validate & normalize every book BEFORE starting the batch
  const payloads = bounded.map((item) => normalizeBookPayload(item));

  const batch = writeBatch(db);
  const colRef = collection(db, "users", uid, "books");
  const now = serverTimestamp();

  for (const payload of payloads) {
    const newDocRef = doc(colRef);
    batch.set(newDocRef, {
      ...payload,
      createdAt: now,
      updatedAt: now,
    });
  }

  await batch.commit();
  return payloads.length;
}

export async function updateBook(
  uid: string,
  bookId: string,
  input: BookWriteInput
): Promise<void> {
  const payload = normalizeBookPayload(input);
  const ref = doc(db, "users", uid, "books", bookId);
  await updateDoc(ref, {
    ...payload,
    updatedAt: serverTimestamp(),
  });
}

export interface BookPatchInput {
  coverUrl?: string | null;
  pages?: number | null;
  englishTitle?: string | null;
  englishAuthor?: string | null;
  genre?: string | null;
  status?: BookStatus;
  rating?: number | null;
  finishedAt?: string | null;
}

/**
 * Narrow partial update so background cover/metadata fills or 1-tap status changes
 * never overwrite unrelated fields edited concurrently by the user.
 */
export async function patchBook(
  uid: string,
  bookId: string,
  patch: BookPatchInput
): Promise<void> {
  const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if ("coverUrl" in patch) {
    clean.coverUrl = sanitizeHttpUrl(patch.coverUrl);
  }
  if ("pages" in patch) {
    clean.pages =
      patch.pages !== null &&
      patch.pages !== undefined &&
      Number.isFinite(patch.pages) &&
      Math.round(patch.pages) >= 1 &&
      Math.round(patch.pages) <= 10000
        ? Math.round(patch.pages)
        : null;
  }
  if ("englishTitle" in patch) {
    clean.englishTitle = patch.englishTitle
      ? patch.englishTitle.trim().slice(0, 250) || null
      : null;
  }
  if ("englishAuthor" in patch) {
    clean.englishAuthor = patch.englishAuthor
      ? patch.englishAuthor.trim().slice(0, 200) || null
      : null;
  }
  if ("genre" in patch) {
    clean.genre = patch.genre ? patch.genre.trim().slice(0, 60) || null : null;
  }
  if ("status" in patch && patch.status && VALID_STATUSES.includes(patch.status)) {
    clean.status = patch.status;
  }
  if ("rating" in patch) {
    clean.rating =
      patch.rating !== null &&
      patch.rating !== undefined &&
      Number.isFinite(patch.rating) &&
      Math.round(patch.rating) >= 1 &&
      Math.round(patch.rating) <= 10
        ? Math.round(patch.rating)
        : null;
  }
  if ("finishedAt" in patch) {
    clean.finishedAt = patch.finishedAt
      ? patch.finishedAt.trim().slice(0, 30) || null
      : null;
  }
  await updateDoc(doc(db, "users", uid, "books", bookId), clean);
}

export async function deleteBook(uid: string, bookId: string): Promise<void> {
  await deleteDoc(doc(db, "users", uid, "books", bookId));
}

export function subscribeDismissedRecommendations(
  uid: string,
  onData: (items: DismissedRecommendation[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, "users", uid, "dismissedRecommendations"),
    orderBy("createdAt", "desc"),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: DismissedRecommendation[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          title: String(data.title || ""),
          author: String(data.author || ""),
          createdAt: toDate(data.createdAt),
        };
      });
      onData(items);
    },
    (err) => {
      if (onError) onError(err);
      else console.warn("Dismissed recommendations listener warning:", err);
    }
  );
}

export async function dismissRecommendation(
  uid: string,
  title: string,
  author: string
): Promise<void> {
  const cleanTitle = title.trim().slice(0, 250);
  if (!cleanTitle) return;
  await addDoc(collection(db, "users", uid, "dismissedRecommendations"), {
    title: cleanTitle,
    author: author.trim().slice(0, 200),
    createdAt: serverTimestamp(),
  });
}
