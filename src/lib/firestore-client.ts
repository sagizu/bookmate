import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  type Unsubscribe,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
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

export async function upsertUserProfile(profile: {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string | null;
}): Promise<void> {
  const ref = doc(db, "users", profile.uid);
  await setDoc(
    ref,
    {
      displayName: (profile.displayName || profile.email.split("@")[0]).slice(0, 100),
      email: profile.email,
      photoURL: profile.photoURL ? profile.photoURL.slice(0, 1500) : null,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

export function subscribeHouseholdProfiles(
  onData: (profiles: UserProfile[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const col = collection(db, "users");
  return onSnapshot(
    col,
    (snap) => {
      const list: UserProfile[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          uid: d.id,
          displayName: String(data.displayName || data.email || "משתמש"),
          email: String(data.email || ""),
          photoURL: typeof data.photoURL === "string" ? data.photoURL : null,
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
    orderBy("updatedAt", "desc")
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

export interface BookWriteInput {
  title: string;
  author: string;
  coverUrl: string | null;
  rating: number | null;
  status: BookStatus;
  notes: string;
  source: BookSource | null;
  libbyId: string | null;
  finishedAt: string | null;
}

export async function createBook(
  uid: string,
  input: BookWriteInput
): Promise<string> {
  const now = serverTimestamp();
  const ref = await addDoc(collection(db, "users", uid, "books"), {
    title: input.title.trim().slice(0, 250),
    author: input.author.trim().slice(0, 200),
    coverUrl: input.coverUrl ? input.coverUrl.trim().slice(0, 1500) : null,
    rating:
      input.rating !== null && input.rating >= 1 && input.rating <= 10
        ? Math.round(input.rating)
        : null,
    status: input.status,
    notes: input.notes.trim().slice(0, 2000),
    source: input.source,
    libbyId: input.libbyId ? input.libbyId.slice(0, 100) : null,
    finishedAt: input.finishedAt ? input.finishedAt.slice(0, 30) : null,
    createdAt: now,
    updatedAt: now,
  });
  return ref.id;
}

export async function updateBook(
  uid: string,
  bookId: string,
  input: BookWriteInput
): Promise<void> {
  const ref = doc(db, "users", uid, "books", bookId);
  await updateDoc(ref, {
    title: input.title.trim().slice(0, 250),
    author: input.author.trim().slice(0, 200),
    coverUrl: input.coverUrl ? input.coverUrl.trim().slice(0, 1500) : null,
    rating:
      input.rating !== null && input.rating >= 1 && input.rating <= 10
        ? Math.round(input.rating)
        : null,
    status: input.status,
    notes: input.notes.trim().slice(0, 2000),
    source: input.source,
    libbyId: input.libbyId ? input.libbyId.slice(0, 100) : null,
    finishedAt: input.finishedAt ? input.finishedAt.slice(0, 30) : null,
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
    orderBy("createdAt", "desc")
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
  await addDoc(collection(db, "users", uid, "dismissedRecommendations"), {
    title: title.trim().slice(0, 250),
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

export async function addAllowedEmail(
  email: string,
  label: string
): Promise<void> {
  const normalized = email.trim().toLowerCase();
  if (!normalized || !normalized.includes("@")) {
    throw new Error("כתובת מייל לא תקינה");
  }
  await setDoc(doc(db, "allowedEmails", normalized), {
    email: normalized,
    label: label.trim().slice(0, 60) || "בן/בת משפחה",
    addedAt: serverTimestamp(),
  });
}

export async function removeAllowedEmail(email: string): Promise<void> {
  const normalized = email.trim().toLowerCase();
  await deleteDoc(doc(db, "allowedEmails", normalized));
}
