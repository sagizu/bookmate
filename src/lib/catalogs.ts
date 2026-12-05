import type {
  EvritAvailability,
  LibbyAvailability,
  SearchBookResult,
} from "@/types/book";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const LIBBY_LIBRARY_KEY = "telaviv";
const OVERDRIVE_THUNDER_BASE = `https://thunder.api.overdrive.com/v2/libraries/${LIBBY_LIBRARY_KEY}/media`;

interface OverdriveItem {
  id: string;
  title: string;
  firstCreatorName?: string;
  isAvailable?: boolean;
  availableCopies?: number;
  ownedCopies?: number;
  estimatedWaitDays?: number;
  type?: { id?: string };
  languages?: Array<{ id?: string; name?: string }>;
  covers?: {
    cover300Wide?: { href?: string };
    cover150Wide?: { href?: string };
    cover510Wide?: { href?: string };
  };
}

/**
 * Clean OverDrive Hebrew titles that often append an English translation in parentheses,
 * e.g. "שלוש קומות‏ (The Reasonable Person)" -> "שלוש קומות"
 */
export function cleanHebrewTitle(rawTitle: string): string {
  const withoutRlm = rawTitle.replace(/[\u200E\u200F\u202A-\u202E]/g, "").trim();
  const hasHebrew = /[\u0590-\u05FF]/.test(withoutRlm);
  if (!hasHebrew) return withoutRlm;

  // Strip trailing parenthetical if it contains only Latin / ASCII characters
  const stripped = withoutRlm.replace(/\s*\([A-Za-z0-9\s'".,:;!?&/-]+\)\s*$/, "").trim();
  return stripped || withoutRlm;
}

export function normalizeHebrew(input: string): string {
  return input
    .replace(/[\u0591-\u05C7]/g, "") // remove niqqud
    .replace(/[\u200E\u200F\u202A-\u202E]/g, "")
    .replace(/["'״׳`.,:;!?()\[\]\-–—/\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function buildEvritSearchUrl(title: string, author?: string): string {
  const q = author ? `${title} ${author}`.trim() : title.trim();
  return `https://www.e-vrit.co.il/?search=${encodeURIComponent(q)}`;
}

export function buildLibbySearchUrl(query: string): string {
  return `https://telaviv.overdrive.com/search?query=${encodeURIComponent(query.trim())}`;
}

export function buildLibbyDirectUrl(libbyId: string): string {
  return `https://telaviv.overdrive.com/media/${encodeURIComponent(libbyId)}`;
}

/**
 * Search Tel Aviv (Beit Ariela) Libby / OverDrive public catalog
 */
export async function searchLibbyTelAviv(
  query: string,
  perPage = 8
): Promise<SearchBookResult[]> {
  try {
    const url = `${OVERDRIVE_THUNDER_BASE}?query=${encodeURIComponent(query)}&perPage=${perPage}`;
    const res = await fetch(url, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(7000),
      next: { revalidate: 300 },
    });

    if (!res.ok) return [];
    const data = (await res.json()) as { items?: OverdriveItem[] };
    const items = data.items || [];

    return items
      .filter((item) => {
        // Keep Hebrew titles or items tagged with Hebrew language
        const isHeLang = item.languages?.some((l) => l.id === "he");
        const hasHeChars =
          /[\u0590-\u05FF]/.test(item.title || "") ||
          /[\u0590-\u05FF]/.test(item.firstCreatorName || "");
        return isHeLang || hasHeChars;
      })
      .map((item) => ({
        id: `libby-${item.id}`,
        title: cleanHebrewTitle(item.title || ""),
        author: (item.firstCreatorName || "").replace(/[\u200E\u200F]/g, "").trim(),
        coverUrl:
          item.covers?.cover300Wide?.href ||
          item.covers?.cover150Wide?.href ||
          null,
        source: "libby" as const,
        libbyId: item.id,
        libbyAvailable: Boolean(item.isAvailable),
        libbyCopies:
          typeof item.availableCopies === "number" &&
          typeof item.ownedCopies === "number"
            ? `${item.availableCopies}/${item.ownedCopies}`
            : undefined,
        libbyWaitDays:
          typeof item.estimatedWaitDays === "number"
            ? item.estimatedWaitDays
            : null,
        mediaType: item.type?.id === "audiobook" ? "audiobook" : "ebook",
      }));
  } catch {
    return [];
  }
}

/**
 * Verify if a specific Hebrew book exists in Tel Aviv (Beit Ariela) Libby catalog
 */
export async function verifyLibbyBook(
  title: string,
  author: string
): Promise<LibbyAvailability> {
  const searchUrl = buildLibbySearchUrl(title);
  const empty: LibbyAvailability = {
    found: false,
    isAvailable: false,
    availableCopies: 0,
    ownedCopies: 0,
    estimatedWaitDays: null,
    mediaType: null,
    libbyId: null,
    matchedTitle: null,
    coverUrl: null,
    directUrl: null,
    searchUrl,
  };

  try {
    const query = title.trim();
    const url = `${OVERDRIVE_THUNDER_BASE}?query=${encodeURIComponent(query)}&perPage=8`;
    const res = await fetch(url, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(7000),
    });

    if (!res.ok) return empty;
    const data = (await res.json()) as { items?: OverdriveItem[] };
    const items = data.items || [];
    if (items.length === 0) return empty;

    const normTargetTitle = normalizeHebrew(title);
    const normTargetAuthor = normalizeHebrew(author);
    const authorLastWord = normTargetAuthor.split(" ").filter(Boolean).pop() || "";

    // Score each candidate for best Hebrew match (prefer ebook over audiobook when equal)
    let best: { item: OverdriveItem; score: number } | null = null;

    for (const item of items) {
      const cleanTitle = cleanHebrewTitle(item.title || "");
      const normTitle = normalizeHebrew(cleanTitle);
      const normAuthor = normalizeHebrew(item.firstCreatorName || "");

      const isHebrew =
        /[\u0590-\u05FF]/.test(cleanTitle) ||
        item.languages?.some((l) => l.id === "he");
      if (!isHebrew) continue;

      let score = 0;
      if (normTitle === normTargetTitle) {
        score += 100;
      } else if (
        normTitle.includes(normTargetTitle) ||
        normTargetTitle.includes(normTitle)
      ) {
        score += 65;
      } else {
        // Word overlap check
        const targetWords = normTargetTitle.split(" ").filter((w) => w.length > 1);
        const matchedWords = targetWords.filter((w) => normTitle.includes(w));
        if (targetWords.length > 0 && matchedWords.length / targetWords.length >= 0.7) {
          score += 45;
        }
      }

      if (score === 0) continue;

      if (normTargetAuthor && normAuthor) {
        if (
          normAuthor.includes(normTargetAuthor) ||
          normTargetAuthor.includes(normAuthor)
        ) {
          score += 40;
        } else if (authorLastWord.length >= 3 && normAuthor.includes(authorLastWord)) {
          score += 25;
        } else {
          // Author completely mismatched -> penalize heavily
          score -= 50;
        }
      }

      if (item.type?.id === "ebook") score += 5;
      if (item.isAvailable) score += 3;

      if (score >= 55 && (!best || score > best.score)) {
        best = { item, score };
      }
    }

    if (!best) return empty;

    const match = best.item;
    return {
      found: true,
      isAvailable: Boolean(match.isAvailable),
      availableCopies: match.availableCopies ?? 0,
      ownedCopies: match.ownedCopies ?? 0,
      estimatedWaitDays:
        typeof match.estimatedWaitDays === "number"
          ? match.estimatedWaitDays
          : null,
      mediaType: match.type?.id === "audiobook" ? "audiobook" : "ebook",
      libbyId: match.id,
      matchedTitle: cleanHebrewTitle(match.title || ""),
      coverUrl:
        match.covers?.cover300Wide?.href ||
        match.covers?.cover150Wide?.href ||
        null,
      directUrl: buildLibbyDirectUrl(match.id),
      searchUrl,
    };
  } catch {
    return empty;
  }
}

/**
 * Search Open Library (free, no key) as secondary fallback for Hebrew books
 */
export async function searchOpenLibraryHebrew(
  query: string,
  limit = 6
): Promise<SearchBookResult[]> {
  try {
    const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&limit=${limit}&fields=key,title,author_name,cover_i,language`;
    const res = await fetch(url, {
      headers: { "User-Agent": "BookMateApp/1.0" },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      docs?: Array<{
        key: string;
        title?: string;
        author_name?: string[];
        cover_i?: number;
        language?: string[];
      }>;
    };

    return (data.docs || [])
      .filter((doc) => {
        const hasHe =
          /[\u0590-\u05FF]/.test(doc.title || "") ||
          doc.language?.includes("heb");
        return hasHe && Boolean(doc.title);
      })
      .map((doc) => ({
        id: `ol-${doc.key}`,
        title: (doc.title || "").trim(),
        author: (doc.author_name?.[0] || "").trim(),
        coverUrl: doc.cover_i
          ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg`
          : null,
        source: "open_library" as const,
      }));
  } catch {
    return [];
  }
}

/**
 * Search Google Books API when an API key is configured (optional, free tier 1000/day)
 */
export async function searchGoogleBooksHebrew(
  query: string,
  limit = 6
): Promise<SearchBookResult[]> {
  const apiKey = process.env.GOOGLE_BOOKS_API_KEY;
  if (!apiKey) return [];
  try {
    const url = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(query)}&langRestrict=he&maxResults=${limit}&key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      items?: Array<{
        id: string;
        volumeInfo?: {
          title?: string;
          authors?: string[];
          imageLinks?: { thumbnail?: string; smallThumbnail?: string };
        };
      }>;
    };

    return (data.items || [])
      .filter((item) => Boolean(item.volumeInfo?.title))
      .map((item) => {
        const rawCover =
          item.volumeInfo?.imageLinks?.thumbnail ||
          item.volumeInfo?.imageLinks?.smallThumbnail ||
          null;
        return {
          id: `gb-${item.id}`,
          title: (item.volumeInfo?.title || "").trim(),
          author: (item.volumeInfo?.authors?.join(", ") || "").trim(),
          coverUrl: rawCover ? rawCover.replace(/^http:/, "https:") : null,
          source: "google_books" as const,
        };
      });
  } catch {
    return [];
  }
}

export function buildDefaultEvritAvailability(
  title: string,
  author?: string
): EvritAvailability {
  return {
    verified: false,
    directUrl: null,
    searchUrl: buildEvritSearchUrl(title, author),
  };
}
