import type { Book } from "@/types/book";
import type { ReadingStats } from "@/lib/stats";

export interface SharedShelfBook {
  t: string; // title
  a: string; // author
  r: number | null; // rating 1..10
  g?: string | null; // genre
}

export interface SharedShelfPayload {
  n: string; // sharer display name
  b: SharedShelfBook[]; // up to 12 top books
}

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(encoded: string): string {
  const padded = encoded
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(encoded.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Encode the user's top-rated books (8-10, up to 12 books) into a compact,
 * zero-database-cost URL token for `/shelf?d=...`.
 */
export function encodeSharedShelf(
  ownerName: string,
  books: Book[]
): string | null {
  const topBooks = books
    .filter((b) => b.status === "read" && (b.rating ?? 0) >= 8)
    .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))
    .slice(0, 12);

  const source =
    topBooks.length > 0
      ? topBooks
      : books.filter((b) => b.status === "read").slice(0, 10);

  if (source.length === 0) return null;

  const payload: SharedShelfPayload = {
    n: (ownerName || "קורא ב-BookMate").trim().slice(0, 40),
    b: source.map((b) => ({
      t: b.title.trim().slice(0, 100),
      a: b.author.trim().slice(0, 60),
      r: b.rating,
      g: b.genre ? b.genre.slice(0, 40) : null,
    })),
  };

  return toBase64Url(JSON.stringify(payload));
}

export function decodeSharedShelf(token: string | null | undefined): SharedShelfPayload | null {
  if (!token || token.length > 4000) return null;
  try {
    const raw = JSON.parse(fromBase64Url(token)) as Partial<SharedShelfPayload>;
    if (!raw || typeof raw.n !== "string" || !Array.isArray(raw.b)) return null;

    const books: SharedShelfBook[] = raw.b
      .slice(0, 12)
      .filter((x) => x && typeof x.t === "string" && x.t.trim().length > 0)
      .map((x) => ({
        t: String(x.t).trim().slice(0, 120),
        a: typeof x.a === "string" ? x.a.trim().slice(0, 80) : "",
        r:
          typeof x.r === "number" && Number.isFinite(x.r) && x.r >= 1 && x.r <= 10
            ? Math.round(x.r)
            : null,
        g: typeof x.g === "string" ? x.g.trim().slice(0, 50) || null : null,
      }));

    if (books.length === 0) return null;
    return {
      n: raw.n.trim().slice(0, 40) || "קורא ב-BookMate",
      b: books,
    };
  } catch {
    return null;
  }
}

export function buildAddBookDeepLink(
  origin: string,
  title: string,
  author?: string | null
): string {
  const params = new URLSearchParams({ addTitle: title.trim().slice(0, 150) });
  if (author?.trim()) {
    params.set("addAuthor", author.trim().slice(0, 120));
  }
  return `${origin.replace(/\/$/, "")}/?${params.toString()}`;
}

export function buildSharedShelfUrl(
  origin: string,
  ownerName: string,
  books: Book[]
): string | null {
  const token = encodeSharedShelf(ownerName, books);
  if (!token) return null;
  return `${origin.replace(/\/$/, "")}/shelf?d=${encodeURIComponent(token)}`;
}

// Re-export type for convenience in StatsTab
export type { ReadingStats };
