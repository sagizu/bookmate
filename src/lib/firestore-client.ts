import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from "firebase/firestore";
import { db, OWNER_EMAIL } from "@/lib/firebase";
import type {
  AllowedEmailEntry,
  Book,
  BookSource,
  BookStatus,
  DismissedRecommendation,
  UserProfile,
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
  if (/^https?:\/\/.+/i.test(trimmed)) {
    return trimmed.replace(/^https?/i, (proto) => proto.toLowerCase());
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

export async function checkIsHouseholdMember(
  email: string | null | undefined,
  emailVerified: boolean
): Promise<boolean> {
  if (!email || !emailVerified) return false;
  const lower = email.trim().toLowerCase();
  if (OWNER_EMAIL && lower === OWNER_EMAIL) return true;
  try {
    const snap = await getDoc(doc(db, "allowedEmails", lower));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function upsertUserProfile(profile: {
  uid: string;
  displayName: string;
  email: string | null;
  photoURL: string | null;
  isGuest: boolean;
  isHousehold: boolean;
}): Promise<void> {
  const ref = doc(db, "users", profile.uid);
  const safeName =
    (
      profile.displayName ||
      (profile.email ? profile.email.split("@")[0] : "אורח")
    )
      .trim()
      .slice(0, 100) || "אורח";

  await setDoc(
    ref,
    {
      displayName: safeName,
      email: profile.isGuest ? null : profile.email,
      photoURL: sanitizeHttpUrl(profile.photoURL),
      isGuest: profile.isGuest,
      isHousehold: profile.isGuest ? false : profile.isHousehold,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

export function subscribeHouseholdProfiles(
  onData: (profiles: UserProfile[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, "users"), where("isHousehold", "==", true));
  return onSnapshot(
    q,
    (snap) => {
      const list: UserProfile[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          uid: d.id,
          displayName: String(data.displayName || data.email || "משתמש"),
          email: typeof data.email === "string" ? data.email : null,
          photoURL: typeof data.photoURL === "string" ? data.photoURL : null,
          isGuest: Boolean(data.isGuest),
          isHousehold: Boolean(data.isHousehold),
        };
      });
      onData(list);
    },
    (err) => onError?.(err)
  );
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

export async function deleteBook(uid: string, bookId: string): Promise<void> {
  await deleteDoc(doc(db, "users", uid, "books", bookId));
}

export function subscribeDismissedRecommendations(
  uid: string,
  onData: (items: DismissedRecommendation[]) => void
): Unsubscribe {
  const q = query(
    collection(db, "users", uid, "dismissedRecommendations"),
    orderBy("createdAt", "desc"),
    limit(200)
  );
  return onSnapshot(q, (snap) => {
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
  });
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

export async function fetchAllowedEmails(): Promise<AllowedEmailEntry[]> {
  const snap = await getDocs(collection(db, "allowedEmails"));
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      email: String(data.email || d.id),
      label: String(data.label || ""),
      addedAt: toDate(data.addedAt),
    };
  });
}

const STRICT_EMAIL_RE = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

export async function addAllowedEmail(
  email: string,
  label: string
): Promise<void> {
  const normalized = email.trim().toLowerCase();
  if (
    normalized.length < 3 ||
    normalized.length > 254 ||
    !STRICT_EMAIL_RE.test(normalized)
  ) {
    throw new Error("כתובת מייל לא תקינה");
  }
  const cleanLabel = label.trim().slice(0, 60) || "בן/בת משפחה";
  const ref = doc(db, "allowedEmails", normalized);
  const existing = await getDoc(ref);
  if (existing.exists()) {
    await updateDoc(ref, { label: cleanLabel });
    return;
  }
  await setDoc(ref, {
    email: normalized,
    label: cleanLabel,
    addedAt: serverTimestamp(),
  });
}

export async function removeAllowedEmail(
  email: string,
  memberUid?: string | null
): Promise<void> {
  const normalized = email.trim().toLowerCase();
  await deleteDoc(doc(db, "allowedEmails", normalized));
  if (memberUid) {
    try {
      await updateDoc(doc(db, "users", memberUid), {
        isHousehold: false,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Best-effort: firestore.rules also re-checks allowedEmails on reads
    }
  }
}
