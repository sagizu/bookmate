import {
  buildEvritSearchUrl,
  buildGoodreadsUrl,
  buildLibbyDirectUrl,
  buildLibbySearchUrl,
  normalizeHebrew,
  parseNumberedHebrewTitle,
  sanitizeLibbyLibraryKey,
} from "@/lib/book-urls";
import {
  BOOK_GENRES,
  type EvritAvailability,
  type LibbyAvailability,
  type SearchBookResult,
} from "@/types/book";

export {
  buildEvritSearchUrl,
  buildGoodreadsUrl,
  buildLibbyDirectUrl,
  buildLibbySearchUrl,
  normalizeHebrew,
};

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function getOverdriveThunderBase(libraryKey?: string | null): string {
  const key = sanitizeLibbyLibraryKey(libraryKey);
  return `https://thunder.api.overdrive.com/v2/libraries/${key}/media`;
}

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
  subjects?: Array<{ id?: string; name?: string }>;
  covers?: {
    cover300Wide?: { href?: string };
    cover150Wide?: { href?: string };
    cover510Wide?: { href?: string };
  };
}

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-fA-F]+);/g, (orig, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff
        ? String.fromCodePoint(cp)
        : orig;
    })
    .replace(/&#(\d+);/g, (orig, dec) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff
        ? String.fromCodePoint(cp)
        : orig;
    })
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

/**
 * Clean OverDrive Hebrew titles that often append an English translation in parentheses,
 * e.g. "שלוש קומות‏ (The Reasonable Person)" -> "שלוש קומות"
 * Preserves numeric volume suffixes like "עוזרת הבית (1)".
 */
export function cleanHebrewTitle(rawTitle: string): string {
  const withoutRlm = rawTitle.replace(/[\u200E\u200F\u202A-\u202E]/g, "").trim();
  const hasHebrew = /[\u0590-\u05FF]/.test(withoutRlm);
  if (!hasHebrew) return withoutRlm;

  // Only strip trailing parenthetical when it actually contains Latin letters (an English translation)
  const stripped = withoutRlm
    .replace(/\s*\((?=[^)]*[A-Za-z])[A-Za-z0-9\s'".,:;!?&/-]+\)\s*$/, "")
    .trim();
  return stripped || withoutRlm;
}

/**
 * Score how relevant a book result is to the user's Hebrew search query (0..100).
 * Results scoring below 35 should be discarded to avoid unrelated noise.
 */
export function scoreSearchRelevance(
  query: string,
  title: string,
  author: string
): number {
  const normQ = normalizeHebrew(query);
  const normTitle = normalizeHebrew(title);
  const normAuthor = normalizeHebrew(author);
  if (!normQ || !normTitle) return 0;

  if (normTitle === normQ) return 100;
  if (normTitle.startsWith(normQ)) return 90;
  if (normTitle.includes(normQ)) return 78;
  if (normAuthor && normAuthor === normQ) return 75;
  if (normAuthor && normAuthor.includes(normQ)) return 65;

  // Retain single-digit volume numbers ("1", "2", "3") so "עוזרת הבית 2" doesn't match book 1 equally
  const qTokens = normQ
    .split(" ")
    .filter((t) => t.length >= 2 || /^\d+$/.test(t));
  if (qTokens.length === 0) return 0;

  const combined = `${normTitle} ${normAuthor}`;
  const titleWords = normTitle.split(" ");
  const hasToken = (text: string, words: string[], tok: string) =>
    /^\d+$/.test(tok) ? words.includes(tok) : text.includes(tok);

  const titleHits = qTokens.filter((t) =>
    hasToken(normTitle, titleWords, t)
  ).length;
  const combinedWords = combined.split(" ");
  const combinedHits = qTokens.filter((t) =>
    hasToken(combined, combinedWords, t)
  ).length;

  if (titleHits === qTokens.length) return 68;
  if (combinedHits === qTokens.length) return 58;

  const ratio = combinedHits / qTokens.length;
  if (qTokens.length >= 2 && ratio >= 0.6) return 40;
  if (qTokens.length === 1 && titleHits === 1) return 50;

  return 0;
}

const BOOKNET_BUNDLE_OR_DIGITAL_RE =
  /(?:מהדורה דיגיטלית|ספר דיגיטלי|מארז|סט\s|3\s*ב-?1|2\s*ב-?1|טרילוגיה|אוסף)/i;

/**
 * Parse Booknet (Tzomet Sfarim — booknet.co.il) Israeli printed catalog HTML
 * into clean Hebrew book results with direct CDN print covers.
 * Strictly filters out digital editions and multi-book bundles/box sets.
 */
export function parseBooknetHtml(html: string, limit = 8): SearchBookResult[] {
  const results: SearchBookResult[] = [];
  const seenIds = new Set<string>();
  const prodRe =
    /<a[^>]+href=['"](\/מוצרים\/[^'"]+-(\d{5,14}))['"][^>]*>[\s\S]{0,1200}?<h3[^>]*class="productTitle"[^>]*>([^<]+)<\/h3>/g;
  let m: RegExpExecArray | null;

  while ((m = prodRe.exec(html)) !== null && results.length < limit) {
    const productId = m[2];
    if (!productId || seenIds.has(productId)) continue;
    // Skip Russian-language imported ISBNs (978-5-...) sold on Booknet
    if (/^9785\d+/.test(productId)) continue;

    const rawTitle = decodeHtmlEntities(m[3]).replace(/\s+/g, " ").trim();
    if (!rawTitle || !/[\u0590-\u05FF]/.test(rawTitle)) continue;
    if (BOOKNET_BUNDLE_OR_DIGITAL_RE.test(rawTitle)) continue;

    // Clean Booknet's "title \ series N" notation into a readable Hebrew title
    // e.g. "עוזרת הבית \ עוזרת הבית 1" -> "עוזרת הבית 1"
    const parts = rawTitle.split(/\s*\\\s*/).map((s) => s.trim()).filter(Boolean);
    let title = rawTitle;
    if (parts.length === 2) {
      const leftNorm = normalizeHebrew(parts[0]);
      const rightNorm = normalizeHebrew(parts[1]);
      title = rightNorm.startsWith(leftNorm) ? parts[1] : `${parts[0]} ${parts[1]}`;
    }

    const after = html.slice(m.index + m[0].length, m.index + m[0].length + 500);
    const authorM = after.match(/product-author['"][^>]*>([^<]+)</);
    const author = authorM
      ? decodeHtmlEntities(authorM[1]).replace(/\u00A0/g, " ").trim()
      : "";

    seenIds.add(productId);
    results.push({
      id: `booknet-${productId}`,
      title,
      author,
      coverUrl: `https://cdn.booknet.co.il/images/site/products/jpg/${productId}.jpg`,
      source: "steimatzky",
    });
  }

  return results;
}

/**
 * Search Booknet (Tzomet Sfarim) — primary Israeli printed book catalog for crisp Hebrew covers.
 */
export async function searchBooknetHebrew(
  query: string,
  limit = 8
): Promise<SearchBookResult[]> {
  try {
    const url = `https://www.booknet.co.il/%D7%97%D7%99%D7%A4%D7%95%D7%A9?q=${encodeURIComponent(query)}`;
    const res = await fetch(url, {
      headers: {
        "User-Agent": USER_AGENT,
        "Accept-Language": "he-IL,he;q=0.9",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(4500),
      next: { revalidate: 600 },
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location") || "";
      let followUrl: URL;
      try {
        followUrl = new URL(loc, "https://www.booknet.co.il");
      } catch {
        return [];
      }
      if (
        followUrl.protocol !== "https:" ||
        (followUrl.hostname !== "www.booknet.co.il" &&
          followUrl.hostname !== "booknet.co.il")
      ) {
        return [];
      }
      const followRes = await fetch(followUrl.toString(), {
        headers: {
          "User-Agent": USER_AGENT,
          "Accept-Language": "he-IL,he;q=0.9",
        },
        redirect: "manual",
        signal: AbortSignal.timeout(3000),
        next: { revalidate: 600 },
      });
      if (!followRes.ok) return [];
      return parseBooknetHtml(await followRes.text(), limit);
    }
    if (!res.ok) return [];
    const html = await res.text();
    return parseBooknetHtml(html, limit);
  } catch {
    return [];
  }
}

/**
 * Parse Steimatzky catalog search HTML into structured Hebrew book results with covers
 */
export function parseSteimatzkyHtml(html: string, limit = 8): SearchBookResult[] {
  const results: SearchBookResult[] = [];
  const regex = /product_data='(\{[^']+\})'/g;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(html)) !== null && results.length < limit) {
    try {
      const parsed = JSON.parse(match[1]) as {
        sku?: string;
        name?: string;
        image?: string;
      };
      const title = (parsed.name || "").trim();
      if (!title || !/[\u0590-\u05FF]/.test(title)) continue;

      // Look ahead within the same product card (~2500 chars) for the author link
      const slice = html.slice(match.index, match.index + 3200);
      const authorMatch = slice.match(
        /<div class="author">[\s\S]*?<a[^>]*>([^<]+)<\/a>/
      );
      const author = authorMatch
        ? decodeHtmlEntities(authorMatch[1]).trim()
        : "";

      const coverUrl =
        parsed.image && /^https?:\/\/[^/\s]+/i.test(parsed.image)
          ? parsed.image.replace(/^https?:\/\//i, "https://")
          : null;

      results.push({
        id: `steimatzky-${parsed.sku || results.length}`,
        title,
        author,
        coverUrl,
        source: "steimatzky",
      });
    } catch {
      // Skip malformed card
    }
  }

  return results;
}

/**
 * Parse Simania search page meta description ("ספר א מאת מחבר א, ספר ב מאת מחבר ב ועוד X ספרים במאגר סימניה")
 */
export function parseSimaniaMetaDescription(
  html: string,
  limit = 6
): SearchBookResult[] {
  const metaMatch = html.match(
    /<meta\s+name="description"\s+content="([^"]+)"/i
  );
  if (!metaMatch) return [];

  const desc = decodeHtmlEntities(metaMatch[1]).trim();
  if (!desc.includes("מאת")) return [];

  // Strip trailing "ועוד X ספרים במאגר סימניה"
  const cleaned = desc.replace(/\s*ועוד\s+\d+\s+ספרים\s+במאגר\s+סימניה\s*$/, "");
  const segments = cleaned.split(/\s*,\s*/);

  const results: SearchBookResult[] = [];
  for (const seg of segments) {
    if (results.length >= limit) break;
    const parts = seg.split(/\s+מאת\s+/);
    if (parts.length < 2) continue;
    const title = parts[0].replace(/\s+/g, " ").trim();
    const author = parts.slice(1).join(" מאת ").replace(/\s+/g, " ").trim();
    if (!title || !/[\u0590-\u05FF]/.test(title)) continue;

    results.push({
      id: `simania-${results.length}-${normalizeHebrew(title).slice(0, 20)}`,
      title,
      author,
      coverUrl: null,
      source: "simania",
    });
  }

  return results;
}

/**
 * Map OverDrive / Libby English subject tags into our canonical Hebrew genre list
 */
export function mapOverdriveSubjectsToGenre(
  subjects?: Array<{ name?: string }>
): string | null {
  if (!subjects || subjects.length === 0) return null;
  const joined = subjects
    .map((s) => (s.name || "").toLowerCase())
    .join(" | ");

  if (
    joined.includes("thriller") ||
    joined.includes("mystery") ||
    joined.includes("suspense") ||
    joined.includes("crime")
  ) {
    return "מתח ומסתורין";
  }
  if (joined.includes("romance")) {
    return "רומן רומנטי";
  }
  if (
    joined.includes("fantasy") ||
    joined.includes("science fiction") ||
    joined.includes("sci-fi")
  ) {
    return "מדע בדיוני ופנטזיה";
  }
  if (joined.includes("historical fiction")) {
    return "רומן היסטורי";
  }
  if (
    joined.includes("biography") ||
    joined.includes("autobiography") ||
    joined.includes("memoir")
  ) {
    return "ביוגרפיה וזיכרונות";
  }
  if (joined.includes("humor") || joined.includes("comedy")) {
    return "הומור וקליל";
  }
  if (
    joined.includes("young adult") ||
    joined.includes("juvenile") ||
    joined.includes("children")
  ) {
    return "נוער וילדים";
  }
  if (
    joined.includes("nonfiction") ||
    joined.includes("psychology") ||
    joined.includes("self-improvement") ||
    joined.includes("business") ||
    joined.includes("history") ||
    joined.includes("science") ||
    joined.includes("philosophy")
  ) {
    return "עיון ופסיכולוגיה";
  }
  if (joined.includes("fiction") || joined.includes("literature")) {
    return "פרוזה ודרמה";
  }
  return null;
}

/**
 * Match a raw Hebrew/free-text genre string to our canonical genre list when possible
 */
export function mapGenreTextToCanonical(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/["'״׳*`.\n\r]/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) return null;

  for (const canonical of BOOK_GENRES) {
    if (cleaned === canonical || cleaned.includes(canonical)) {
      return canonical;
    }
  }

  if (cleaned.includes("מתח") || cleaned.includes("בלש") || cleaned.includes("מסתורין")) {
    return "מתח ומסתורין";
  }
  if (cleaned.includes("רומנט")) return "רומן רומנטי";
  if (cleaned.includes("פנטזי") || cleaned.includes("מדע בדיוני")) return "מדע בדיוני ופנטזיה";
  if (cleaned.includes("היסטור")) return "רומן היסטורי";
  if (cleaned.includes("ביוגרפ") || cleaned.includes("זיכרונ")) return "ביוגרפיה וזיכרונות";
  if (cleaned.includes("הומור") || cleaned.includes("קומדי") || cleaned.includes("קליל")) return "הומור וקליל";
  if (cleaned.includes("נוער") || cleaned.includes("ילדים")) return "נוער וילדים";
  if (cleaned.includes("עיון") || cleaned.includes("פסיכולוג") || cleaned.includes("מדע") || cleaned.includes("עסקים")) {
    return "עיון ופסיכולוגיה";
  }
  if (cleaned.includes("פרוזה") || cleaned.includes("דרמה") || cleaned.includes("רומן")) {
    return "פרוזה ודרמה";
  }

  // Reject placeholder/unrecognized responses rather than polluting UI with non-canonical strings
  return null;
}

/**
 * Fast lightweight Hebrew prefix autocomplete suggestions from Steimatzky's 1KB suggest API
 */
export async function fetchSteimatzkySuggestions(
  query: string,
  limit = 5
): Promise<string[]> {
  try {
    const url = `https://www.steimatzky.co.il/search/ajax/suggest/?q=${encodeURIComponent(query)}`;
    const res = await fetch(url, {
      headers: {
        "User-Agent": USER_AGENT,
        "Accept-Language": "he-IL,he;q=0.9",
        "X-Requested-With": "XMLHttpRequest",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(2500),
      next: { revalidate: 600 },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as Array<{ title?: string; num_results?: string }>;
    if (!Array.isArray(data)) return [];

    const normQ = normalizeHebrew(query);
    const seen = new Set<string>();
    const out: string[] = [];

    // Preserve Steimatzky's popularity order (most-searched books come first),
    // filtering only obvious format suffixes ("מודפס"/"קינדל") and short fragments
    for (const item of data) {
      const raw = (item.title || "").trim();
      const norm = normalizeHebrew(raw);
      if (!raw || !norm || norm === normQ || seen.has(norm)) continue;
      if (
        raw.includes("מודפס") ||
        raw.includes("קינדל") ||
        norm.length <= normQ.length
      ) {
        continue;
      }
      const qWords = normQ.split(" ").filter((w) => w.length >= 2);
      const matchesPrefix =
        norm.startsWith(normQ) ||
        (qWords.length > 0 && qWords.every((w) => norm.includes(w)));
      if (!matchesPrefix) continue;

      seen.add(norm);
      out.push(raw);
      if (out.length >= limit) break;
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Search Steimatzky Israeli book catalog (titles, authors, crisp Hebrew covers)
 */
export async function searchSteimatzkyHebrew(
  query: string,
  limit = 8
): Promise<SearchBookResult[]> {
  try {
    const url = `https://www.steimatzky.co.il/catalogsearch/result/?q=${encodeURIComponent(query)}`;
    const res = await fetch(url, {
      headers: {
        "User-Agent": USER_AGENT,
        "Accept-Language": "he-IL,he;q=0.9",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(3500),
      next: { revalidate: 600 },
    });
    // Bail out immediately on non-Steimatzky or abuse redirects (SSRF + anti-burst guard)
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location") || "";
      if (!loc || loc.includes("abuse.")) return [];
      let followUrl: URL;
      try {
        followUrl = new URL(loc, "https://www.steimatzky.co.il");
      } catch {
        return [];
      }
      if (
        followUrl.protocol !== "https:" ||
        (followUrl.hostname !== "www.steimatzky.co.il" &&
          followUrl.hostname !== "steimatzky.co.il")
      ) {
        return [];
      }
      const followRes = await fetch(followUrl.toString(), {
        headers: {
          "User-Agent": USER_AGENT,
          "Accept-Language": "he-IL,he;q=0.9",
        },
        redirect: "manual",
        signal: AbortSignal.timeout(3000),
        next: { revalidate: 600 },
      });
      if (!followRes.ok) return [];
      return parseSteimatzkyHtml(await followRes.text(), limit);
    }
    if (!res.ok) return [];
    const html = await res.text();
    return parseSteimatzkyHtml(html, limit);
  } catch {
    return [];
  }
}

/**
 * Search Simania (Israel's largest Hebrew book database)
 */
export async function searchSimaniaHebrew(
  query: string,
  limit = 6
): Promise<SearchBookResult[]> {
  try {
    const url = `https://simania.co.il/searchBooks.php?query=${encodeURIComponent(query)}`;
    const res = await fetch(url, {
      headers: {
        "User-Agent": USER_AGENT,
        "Accept-Language": "he-IL,he;q=0.9",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(3200),
      next: { revalidate: 600 },
    });
    if (!res.ok) return [];
    const html = await res.text();
    return parseSimaniaMetaDescription(html, limit);
  } catch {
    return [];
  }
}

/**
 * Search Israel Digital ("telaviv") or a custom OverDrive/Libby public catalog
 */
export async function searchLibbyTelAviv(
  query: string,
  perPage = 8,
  libraryKey?: string | null
): Promise<SearchBookResult[]> {
  try {
    const url = `${getOverdriveThunderBase(libraryKey)}?query=${encodeURIComponent(query)}&perPage=${perPage}`;
    const res = await fetch(url, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(4000),
      next: { revalidate: 600 },
    });

    if (!res.ok) return [];
    const data = (await res.json()) as { items?: OverdriveItem[] };
    const items = data.items || [];

    return items
      .filter((item) => {
        const isHeLang = item.languages?.some((l) => l.id === "he");
        const hasHeChars =
          /[\u0590-\u05FF]/.test(item.title || "") ||
          /[\u0590-\u05FF]/.test(item.firstCreatorName || "");
        return isHeLang || hasHeChars;
      })
      .map((item) => ({
        id: `libby-${item.id}`,
        title: cleanHebrewTitle(item.title || ""),
        author: (item.firstCreatorName || "")
          .replace(/[\u200E\u200F]/g, "")
          .trim(),
        genre: mapOverdriveSubjectsToGenre(item.subjects),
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
 * Merge, deduplicate, relevance-filter, and rank search results across Hebrew catalogs
 */
export function mergeAndRankSearchResults(
  query: string,
  candidates: SearchBookResult[],
  maxResults = 8
): SearchBookResult[] {
  const byTitle = new Map<string, { item: SearchBookResult; score: number }>();

  for (const item of candidates) {
    // Normalize ktiv male/haser (e.g. "מישהו לרוץ איתו" vs "מישהו לרוץ אתו") for clean dedup
    const key = normalizeHebrew(item.title)
      .replace(/יי+/g, "י")
      .replace(/וו+/g, "ו")
      .replace(/([א-ת])י([א-ת])/g, "$1$2");
    if (!key) continue;

    const relevance = scoreSearchRelevance(query, item.title, item.author);
    if (relevance < 35) continue;

    // Small bonus for Libby availability & cover art
    const bonus =
      (item.source === "libby" ? 4 : 0) +
      (item.coverUrl ? 3 : 0) +
      (item.author ? 2 : 0);
    const totalScore = relevance + bonus;

    const existing = byTitle.get(key);
    if (!existing) {
      byTitle.set(key, { item: { ...item }, score: totalScore });
    } else {
      // Enrich existing entry with missing cover / author / Libby info
      const merged: SearchBookResult = {
        ...existing.item,
        author: existing.item.author || item.author,
        genre: existing.item.genre || item.genre || null,
        coverUrl: existing.item.coverUrl || item.coverUrl,
        libbyId: existing.item.libbyId || item.libbyId,
        libbyAvailable: existing.item.libbyAvailable ?? item.libbyAvailable,
        libbyCopies: existing.item.libbyCopies || item.libbyCopies,
        libbyWaitDays: existing.item.libbyWaitDays ?? item.libbyWaitDays,
        source:
          existing.item.source === "libby" || item.source === "libby"
            ? "libby"
            : existing.item.source,
      };
      byTitle.set(key, {
        item: merged,
        score: Math.max(existing.score, totalScore),
      });
    }
  }

  return [...byTitle.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, maxResults)
    .map((x) => x.item);
}

function hasConflictingVolumeNumber(
  targetTitle: string,
  candidateTitle: string
): boolean {
  const targetOrder = parseNumberedHebrewTitle(targetTitle).orderHint;
  const candOrder = parseNumberedHebrewTitle(candidateTitle).orderHint;
  if (targetOrder != null && candOrder != null && targetOrder !== candOrder) {
    return true;
  }
  // Volume #2+ must never match an unnumbered title (which is typically Book #1)
  if (
    (targetOrder != null && targetOrder > 1 && candOrder === null) ||
    (candOrder != null && candOrder > 1 && targetOrder === null)
  ) {
    return true;
  }
  return false;
}

function normalizeTranslit(input: string): string {
  return normalizeHebrew(input)
    .replace(/יי+/g, "י")
    .replace(/וו+/g, "ו");
}

/**
 * Looser Hebrew normalization for ktiv male/haser ("מוקף באידיוטים" vs "מוקף באדיוטים",
 * "אילן הייטנר" vs "אילן היטנר", "תומאס" vs "תומס").
 */
function normalizeHebrewKtiv(input: string): string {
  return normalizeTranslit(input)
    .split(" ")
    .map((word) => {
      if (word.length < 4 || !/[\u0590-\u05FF]/.test(word)) return word;
      return word[0] + word.slice(1, -1).replace(/[יוא]/g, "") + word[word.length - 1];
    })
    .join(" ");
}

/**
 * Check if two Hebrew/Latin words are within 1 character edit (insert/delete/substitute/transpose),
 * catching catalog transliteration typos like "מיכאלידס" vs "מיכאלדיס".
 */
function isWithinOneEditOrSwap(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length < 4 || b.length < 4) return false;

  // Adjacent transposition check ("מיכאלידס" <-> "מיכאלדיס")
  if (a.length === b.length) {
    const diffs: number[] = [];
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) diffs.push(i);
    }
    if (diffs.length === 1) return true;
    if (
      diffs.length === 2 &&
      diffs[1] === diffs[0] + 1 &&
      a[diffs[0]] === b[diffs[1]] &&
      a[diffs[1]] === b[diffs[0]]
    ) {
      return true;
    }
    return false;
  }

  // 1 insertion/deletion
  const shorter = a.length < b.length ? a : b;
  const longer = a.length < b.length ? b : a;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < shorter.length && j < longer.length) {
    if (shorter[i] === longer[j]) {
      i++;
      j++;
    } else {
      edits++;
      if (edits > 1) return false;
      j++;
    }
  }
  return true;
}

function scoreAuthorCompatibility(
  targetAuthor?: string | null,
  candidateAuthor?: string | null
): number {
  const normTarget = normalizeTranslit(targetAuthor || "");
  const normCand = normalizeTranslit(candidateAuthor || "");
  if (!normTarget || !normCand) return 0;

  if (normCand.includes(normTarget) || normTarget.includes(normCand)) {
    return 40;
  }
  const ktivTarget = normalizeHebrewKtiv(targetAuthor || "");
  const ktivCand = normalizeHebrewKtiv(candidateAuthor || "");
  if (ktivTarget && ktivCand && (ktivCand.includes(ktivTarget) || ktivTarget.includes(ktivCand))) {
    return 35;
  }
  const targetLast = normTarget.split(" ").filter(Boolean).pop() || "";
  const candLast = normCand.split(" ").filter(Boolean).pop() || "";
  if (
    (targetLast.length >= 3 && normCand.includes(targetLast)) ||
    (candLast.length >= 3 && normTarget.includes(candLast))
  ) {
    return 25;
  }
  if (
    targetLast.length >= 4 &&
    candLast.length >= 4 &&
    (isWithinOneEditOrSwap(targetLast, candLast) ||
      isWithinOneEditOrSwap(
        normalizeHebrewKtiv(targetLast),
        normalizeHebrewKtiv(candLast)
      ))
  ) {
    return 22;
  }
  return -60;
}

/**
 * Verify if a specific Hebrew book exists in Israel Digital (or custom) Libby catalog
 */
export async function verifyLibbyBook(
  title: string,
  author: string,
  libraryKey?: string | null
): Promise<LibbyAvailability> {
  const safeKey = sanitizeLibbyLibraryKey(libraryKey);
  const searchUrl = buildLibbySearchUrl(title, safeKey);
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
    const url = `${getOverdriveThunderBase(safeKey)}?query=${encodeURIComponent(query)}&perPage=8`;
    const res = await fetch(url, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(5000),
      next: { revalidate: 300 },
    });

    if (!res.ok) return empty;
    const data = (await res.json()) as { items?: OverdriveItem[] };
    const items = data.items || [];
    if (items.length === 0) return empty;

    const normTargetTitle = normalizeHebrew(title);
    const parsedTarget = parseNumberedHebrewTitle(title);
    const normTargetBase = normalizeHebrew(parsedTarget.baseTitle);
    const targetWordCount = normTargetTitle.split(" ").filter(Boolean).length;

    let best: { item: OverdriveItem; score: number } | null = null;

    for (const item of items) {
      const cleanTitle = cleanHebrewTitle(item.title || "");
      const normTitle = normalizeHebrew(cleanTitle);

      const isHebrew =
        /[\u0590-\u05FF]/.test(cleanTitle) ||
        item.languages?.some((l) => l.id === "he");
      if (!isHebrew) continue;

      // Never cross-match different volumes in a series (e.g., Book #2 vs Book #1)
      if (hasConflictingVolumeNumber(title, cleanTitle)) continue;

      const parsedCand = parseNumberedHebrewTitle(cleanTitle);
      const normCandBase = normalizeHebrew(parsedCand.baseTitle);
      const candWordCount = normTitle.split(" ").filter(Boolean).length;
      const wordDiff = Math.abs(targetWordCount - candWordCount);

      let score = 0;
      if (normTitle === normTargetTitle) {
        score += 100;
      } else if (
        normCandBase === normTargetBase &&
        (parsedTarget.orderHint === 1 || parsedCand.orderHint === 1)
      ) {
        // "עוזרת הבית 1" <-> "עוזרת הבית"
        score += 90;
      } else if (
        (normTitle.includes(normTargetTitle) ||
          normTargetTitle.includes(normTitle)) &&
        wordDiff <= 1
      ) {
        score += 65;
      } else {
        const targetWords = normTargetTitle
          .split(" ")
          .filter((w) => w.length > 1 || /^\d+$/.test(w));
        const matchedWords = targetWords.filter((w) => normTitle.includes(w));
        if (
          targetWords.length > 0 &&
          wordDiff <= 1 &&
          matchedWords.length / targetWords.length >= 0.75
        ) {
          score += 50;
        }
      }

      if (score === 0) {
        const ktivTarget = normalizeHebrewKtiv(title);
        const ktivCand = normalizeHebrewKtiv(cleanTitle);
        if (ktivTarget && ktivCand && ktivCand === ktivTarget) {
          score += 90;
        } else if (
          ktivTarget &&
          ktivCand &&
          wordDiff <= 1 &&
          (ktivCand.includes(ktivTarget) || ktivTarget.includes(ktivCand))
        ) {
          score += 65;
        }
      }

      if (score === 0) continue;

      score += scoreAuthorCompatibility(author, item.firstCreatorName || "");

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
      directUrl: buildLibbyDirectUrl(match.id, safeKey),
      searchUrl,
    };
  } catch {
    return empty;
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

export function pickBestCoverCandidate(
  title: string,
  author: string | null | undefined,
  candidates: SearchBookResult[]
): SearchBookResult | null {
  const normTargetTitle = normalizeHebrew(title);
  const targetWordCount = normTargetTitle.split(" ").filter(Boolean).length;
  let best: { item: SearchBookResult; score: number } | null = null;

  for (const h of candidates) {
    if (!h.coverUrl) continue;
    if (hasConflictingVolumeNumber(title, h.title)) continue;

    const rel = scoreSearchRelevance(title, h.title, h.author);
    if (rel < 55) continue;

    const authorScore = scoreAuthorCompatibility(author, h.author);
    if (authorScore < 0) continue;

    // Guard short 1-2 word titles from matching unrelated longer subtitles when author isn't verified
    const candWordCount = normalizeHebrew(h.title).split(" ").filter(Boolean).length;
    if (authorScore === 0 && targetWordCount <= 2 && Math.abs(candWordCount - targetWordCount) > 2) {
      continue;
    }

    const total = rel + authorScore;
    if (!best || total > best.score) {
      best = { item: h, score: total };
    }
  }

  return best?.item || null;
}

/**
 * Search Hebrew printed book catalogs: Booknet (Tzomet Sfarim) as primary Israeli source,
 * with Steimatzky & Libby as fallbacks.
 */
export async function findHebrewBookCover(
  title: string,
  author?: string | null,
  options?: { skipLibby?: boolean }
): Promise<string | null> {
  try {
    const [booknetHits, steiHits, libbyHits] = await Promise.all([
      searchBooknetHebrew(title, 6),
      searchSteimatzkyHebrew(title, 4),
      options?.skipLibby ? Promise.resolve([]) : searchLibbyTelAviv(title, 4),
    ]);

    const bestBooknet = pickBestCoverCandidate(title, author, booknetHits);
    if (bestBooknet?.coverUrl) return bestBooknet.coverUrl;

    const bestStei = pickBestCoverCandidate(title, author, steiHits);
    if (bestStei?.coverUrl) return bestStei.coverUrl;

    const bestLibby = pickBestCoverCandidate(title, author, libbyHits);
    if (bestLibby?.coverUrl) return bestLibby.coverUrl;
  } catch {
    // Graceful fallback
  }
  return null;
}

export interface OpenLibraryPrintInfo {
  coverUrl: string | null;
  printPages: number | null;
}

interface GoogleBooksVolumeItem {
  volumeInfo?: {
    title?: string;
    subtitle?: string;
    authors?: string[];
    pageCount?: number;
    language?: string;
    industryIdentifiers?: Array<{ type?: string; identifier?: string }>;
  };
}

function pickBestHebrewGoogleBooksPages(
  cleanTitle: string,
  cleanAuthor: string,
  items: GoogleBooksVolumeItem[]
): number | null {
  const ktivTarget = normalizeHebrewKtiv(cleanTitle);
  let best: { pages: number; score: number } | null = null;

  for (const item of items) {
    const v = item.volumeInfo;
    if (!v?.title) continue;
    const fullText = `${v.title} ${v.subtitle || ""}`.trim();
    if (
      BOOKNET_BUNDLE_OR_DIGITAL_RE.test(fullText) ||
      APPLE_NOISE_RE.test(fullText)
    ) {
      continue;
    }

    const pages =
      typeof v.pageCount === "number" &&
      Number.isFinite(v.pageCount) &&
      v.pageCount >= 30 &&
      v.pageCount <= 3000
        ? Math.round(v.pageCount)
        : null;
    if (pages === null) continue;

    const isHebrew =
      v.language === "iw" ||
      v.language === "he" ||
      /[\u0590-\u05FF]/.test(v.title);
    if (!isHebrew) continue;

    if (hasConflictingVolumeNumber(cleanTitle, v.title)) continue;

    const authorsJoined = (v.authors || []).join(" ");
    let rel = scoreSearchRelevance(cleanTitle, v.title, authorsJoined);
    if (rel < 65 && ktivTarget) {
      const ktivCand = normalizeHebrewKtiv(v.title);
      if (ktivCand === ktivTarget) rel = 95;
      else if (ktivCand.startsWith(ktivTarget) || ktivTarget.startsWith(ktivCand)) {
        rel = Math.max(rel, 80);
      }
    }
    if (rel < 65) continue;

    const authorScore = scoreAuthorCompatibility(cleanAuthor, authorsJoined);
    if (authorScore < 0) continue;

    // Prefer official Israeli print ISBNs (978965...)
    const hasIsraeliIsbn = (v.industryIdentifiers || []).some((id) =>
      (id.identifier || "").startsWith("978965")
    );
    const total = rel + authorScore + (hasIsraeliIsbn ? 12 : 0);
    if (!best || total > best.score) {
      best = { pages, score: total };
    }
  }

  return best?.pages ?? null;
}

/**
 * Deterministic Hebrew printed-edition page count via Google Books API (server-side only).
 * Automatically retries with title-only query if `title + author` returns empty (e.g. "מוקף באידיוטים"),
 * and matches ktiv male/haser & 1-edit transliteration typos (e.g. "מיכאלידס"/"מיכאלדיס").
 * Never falls back to English editions and never guesses.
 */
export async function findGoogleBooksHebrewPages(
  title: string,
  author?: string | null
): Promise<number | null> {
  const apiKey = process.env.GOOGLE_BOOKS_API_KEY?.trim();
  const cleanTitle = title.trim();
  if (!apiKey || cleanTitle.length < 2) return null;

  const cleanAuthor = (author || "").trim();
  let rateOrServerLimited = false;
  const runQuery = async (query: string): Promise<GoogleBooksVolumeItem[]> => {
    if (rateOrServerLimited) return [];
    const url = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(
      query
    )}&langRestrict=iw&maxResults=10&printType=books`;
    const res = await fetch(url, {
      headers: {
        "User-Agent": "BookMateApp/1.0",
        Accept: "application/json",
        "X-Goog-Api-Key": apiKey,
      },
      signal: AbortSignal.timeout(4000),
      next: { revalidate: 86400 },
    });
    if (res.status === 429 || res.status >= 500) {
      rateOrServerLimited = true;
      return [];
    }
    if (!res.ok) return [];
    const data = (await res.json()) as { items?: GoogleBooksVolumeItem[] };
    return data.items || [];
  };

  try {
    const tried = new Set<string>();
    const tryQuery = async (query: string): Promise<number | null> => {
      const q = query.trim();
      if (!q || tried.has(q)) return null;
      tried.add(q);
      const items = await runQuery(q);
      return pickBestHebrewGoogleBooksPages(cleanTitle, cleanAuthor, items);
    };

    if (cleanAuthor) {
      const matched = await tryQuery(`${cleanTitle} ${cleanAuthor}`);
      if (matched !== null) return matched;
    }

    // Fallback 1: title-only query (handles author transliteration differences like "תומאס"/"תומס" or "מיכאלידס"/"מיכאלדיס")
    const titleMatched = await tryQuery(cleanTitle);
    if (titleMatched !== null) return titleMatched;

    // Fallback 2: first title word + author last name (handles European/non-IL Google Books geo-indexing
    // when the catalog uses ktiv haser in later title words, e.g. "מוקף באידיוטים" vs "מוקף באדיוטים")
    if (cleanAuthor) {
      const firstTitleWord = normalizeHebrew(cleanTitle).split(" ").filter(Boolean)[0] || "";
      const authorLast = normalizeHebrew(cleanAuthor).split(" ").filter(Boolean).pop() || "";
      if (firstTitleWord.length >= 2 && authorLast.length >= 2) {
        const pairMatched = await tryQuery(`${firstTitleWord} ${authorLast}`);
        if (pairMatched !== null) return pairMatched;
      }
    }

    // Fallback 3: ktiv-haser title variant (e.g. "באידיוטים" -> "באדיוטים", "בייגלה" -> "ביגלה")
    const ktivHaserTitle = cleanTitle
      .replace(/יי+/g, "י")
      .replace(/וו+/g, "ו")
      .replace(/([\u0590-\u05FF])אי/g, "$1א");
    if (ktivHaserTitle !== cleanTitle) {
      const ktivMatched = await tryQuery(ktivHaserTitle);
      if (ktivMatched !== null) return ktivMatched;
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Deterministic English printed-edition page count fallback via Google Books API (`langRestrict=en`).
 * Strictly rejects box sets, bundles, summaries, and mismatched titles/authors.
 */
export async function findGoogleBooksEnglishPages(
  englishTitle?: string | null,
  englishAuthor?: string | null
): Promise<number | null> {
  const apiKey = process.env.GOOGLE_BOOKS_API_KEY?.trim();
  const cleanTitle = (englishTitle || "").trim();
  if (!apiKey || cleanTitle.length < 2) return null;

  try {
    const cleanAuthor = (englishAuthor || "").trim();
    const query = cleanAuthor ? `${cleanTitle} ${cleanAuthor}` : cleanTitle;
    const url = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(
      query
    )}&langRestrict=en&maxResults=10&printType=books`;
    const res = await fetch(url, {
      headers: {
        "User-Agent": "BookMateApp/1.0",
        Accept: "application/json",
        "X-Goog-Api-Key": apiKey,
      },
      signal: AbortSignal.timeout(4000),
      next: { revalidate: 86400 },
    });
    if (!res.ok) return null;

    const data = (await res.json()) as {
      items?: Array<{
        volumeInfo?: {
          title?: string;
          authors?: string[];
          pageCount?: number;
        };
      }>;
    };

    const FOREIGN_EDITION_RE =
      /\((?:tamil|hindi|spanish|french|german|russian|arabic|italian|portuguese|marathi|telugu|gujarati|bengali)\)/i;
    const targetNorm = normalizeEnglishForMatch(cleanTitle);
    const targetWords = targetNorm.split(" ").filter((w) => w.length > 1);
    const authorLast =
      normalizeHebrew(cleanAuthor).split(" ").filter(Boolean).pop() || "";

    for (const item of data.items || []) {
      const v = item.volumeInfo;
      if (!v?.title) continue;
      if (APPLE_NOISE_RE.test(v.title) || FOREIGN_EDITION_RE.test(v.title)) continue;
      const pages =
        typeof v.pageCount === "number" &&
        Number.isFinite(v.pageCount) &&
        v.pageCount >= 20 &&
        v.pageCount <= 3000
          ? Math.round(v.pageCount)
          : null;
      if (pages === null) continue;

      if (authorLast.length >= 3 && Array.isArray(v.authors) && v.authors.length > 0) {
        const joined = normalizeHebrew(v.authors.join(" "));
        if (joined && !joined.includes(authorLast)) continue;
      }

      const primary = v.title.split(/\s*(?::|\(|—|–|\s-\s)\s*/)[0] || v.title;
      const candPrimary = normalizeEnglishForMatch(primary);
      const candFull = normalizeEnglishForMatch(v.title);
      if (candPrimary === targetNorm || candFull === targetNorm) {
        return pages;
      }
      if (targetWords.length > 0) {
        const candWords = candPrimary.split(" ").filter((w) => w.length > 1);
        const candSet = new Set(candWords);
        const matched = targetWords.filter((w) => candSet.has(w)).length;
        const extra = candWords.filter((w) => !targetWords.includes(w)).length;
        if (
          (targetWords.length <= 2 && matched === targetWords.length && extra === 0) ||
          (targetWords.length > 2 && matched / targetWords.length >= 0.75 && extra <= 1)
        ) {
          return pages;
        }
      }
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Deterministic printed-edition lookup via Open Library (median print pages + cover fallback).
 * Strictly validates title & author last name to avoid box-sets or wrong editions.
 */
export async function findOpenLibraryPrintInfo(
  englishTitle?: string | null,
  englishAuthor?: string | null
): Promise<OpenLibraryPrintInfo> {
  const empty: OpenLibraryPrintInfo = { coverUrl: null, printPages: null };
  if (!englishTitle?.trim()) return empty;
  try {
    const params = new URLSearchParams({
      title: englishTitle.trim(),
      limit: "5",
      fields: "cover_i,title,author_name,number_of_pages_median",
    });
    if (englishAuthor?.trim()) {
      params.set("author", englishAuthor.trim());
    }
    const olRes = await fetch(
      `https://openlibrary.org/search.json?${params.toString()}`,
      {
        headers: { "User-Agent": "BookMateApp/1.0" },
        signal: AbortSignal.timeout(5000),
        next: { revalidate: 86400 },
      }
    );
    if (!olRes.ok) return empty;
    const olData = (await olRes.json()) as {
      docs?: Array<{
        cover_i?: number;
        title?: string;
        author_name?: string[];
        number_of_pages_median?: number;
      }>;
    };
    const normEnTitle = normalizeHebrew(englishTitle);
    const enTitleWords = normEnTitle.split(" ").filter((w) => w.length > 1);
    const normEnAuthorLast =
      normalizeHebrew(englishAuthor || "")
        .split(" ")
        .filter(Boolean)
        .pop() || "";

    const matchedDocs = (olData.docs || []).filter((d) => {
      const docTitle = normalizeHebrew(d.title || "");
      if (!docTitle) return false;
      const docWords = docTitle.split(" ").filter((w) => w.length > 1);
      const wordDiff = Math.abs(docWords.length - enTitleWords.length);
      const titleMatches =
        docTitle === normEnTitle ||
        ((docTitle.includes(normEnTitle) || normEnTitle.includes(docTitle)) &&
          wordDiff <= 1) ||
        (enTitleWords.length > 0 &&
          wordDiff <= 1 &&
          enTitleWords.filter((w) => docWords.includes(w)).length /
            enTitleWords.length >=
            0.75);
      if (!titleMatches) return false;

      if (
        normEnAuthorLast &&
        Array.isArray(d.author_name) &&
        d.author_name.length > 0
      ) {
        const joinedAuthors = normalizeHebrew(d.author_name.join(" "));
        if (joinedAuthors && !joinedAuthors.includes(normEnAuthorLast)) {
          return false;
        }
      }
      return true;
    });

    const coverDoc = matchedDocs.find((d) => typeof d.cover_i === "number");
    const pagesDoc = matchedDocs.find(
      (d) =>
        typeof d.number_of_pages_median === "number" &&
        Number.isFinite(d.number_of_pages_median) &&
        d.number_of_pages_median >= 20 &&
        d.number_of_pages_median <= 3000
    );

    return {
      coverUrl: coverDoc?.cover_i
        ? `https://covers.openlibrary.org/b/id/${coverDoc.cover_i}-M.jpg?default=false`
        : null,
      printPages: pagesDoc?.number_of_pages_median
        ? Math.round(pagesDoc.number_of_pages_median)
        : null,
    };
  } catch {
    return empty;
  }
}

/**
 * Fallback: Open Library cover using verified official English title/author,
 * with `?default=false` so missing covers trigger `<BookCover>` fallback instead of 1x1 GIFs.
 */
export async function findOpenLibraryBookCover(
  englishTitle?: string | null,
  englishAuthor?: string | null
): Promise<string | null> {
  const info = await findOpenLibraryPrintInfo(englishTitle, englishAuthor);
  return info.coverUrl;
}

const APPLE_NOISE_RE =
  /\b(summary|study guide|shmoop|box\s*set|boxed\s*set|complete\s+collection|collection|trilogy|trilogie|sammelband|omnibus|bundle|3\s*in\s*1|2\s*in\s*1|coloring book|trivia|companion|unofficial|analysis|workbook|myths and symbols)\b/i;

function normalizeEnglishForMatch(input: string): string {
  return normalizeHebrew(input)
    .replace(/\bphilosopher\b/g, "sorcerer")
    .replace(/\bphilosophers\b/g, "sorcerer")
    .replace(/\bsorcerers\b/g, "sorcerer")
    .replace(/\b(the|and|of|a|an|in|to|for|enhanced|edition|book|novel)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Fast (~300ms), keyless, high-res official book covers via Apple Books Search API.
 * Strictly validates author last name + title word overlap and filters out study guides.
 */
export async function findAppleBooksCover(
  englishTitle?: string | null,
  englishAuthor?: string | null
): Promise<string | null> {
  if (!englishTitle?.trim()) return null;
  try {
    const term = [englishTitle.trim(), englishAuthor?.trim() || ""]
      .filter(Boolean)
      .join(" ");
    const res = await fetch(
      `https://itunes.apple.com/search?media=ebook&country=US&limit=8&term=${encodeURIComponent(term)}`,
      {
        headers: { "User-Agent": "BookMateApp/1.0" },
        signal: AbortSignal.timeout(3500),
        next: { revalidate: 86400 },
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      results?: Array<{
        trackName?: string;
        artistName?: string;
        artworkUrl100?: string;
      }>;
    };

    const targetNorm = normalizeEnglishForMatch(englishTitle);
    const targetWords = targetNorm.split(" ").filter((w) => w.length > 1);
    const authorLast =
      normalizeHebrew(englishAuthor || "")
        .split(" ")
        .filter(Boolean)
        .pop() || "";

    const hit = (data.results || []).find((r) => {
      const rawTitle = r.trackName || "";
      const art = r.artworkUrl100 || "";
      if (!art.startsWith("https://")) return false;
      if (APPLE_NOISE_RE.test(rawTitle)) return false;

      if (authorLast.length >= 3) {
        const artistNorm = normalizeHebrew(r.artistName || "");
        if (artistNorm && !artistNorm.includes(authorLast)) return false;
      }

      // Strip subtitle after ':', ' - ', or '(' so "The Housemaid: An Addictive Thriller" matches
      // while sequels like "The Housemaid's Secret" or "Dune Messiah" do NOT match Book #1!
      const primaryRawTitle = rawTitle.split(/\s*(?::|\(|—|–|\s-\s)\s*/)[0] || rawTitle;
      const candPrimaryNorm = normalizeEnglishForMatch(primaryRawTitle);
      const candFullNorm = normalizeEnglishForMatch(rawTitle);
      if (!candPrimaryNorm) return false;
      if (candPrimaryNorm === targetNorm || candFullNorm === targetNorm) {
        return true;
      }
      if (targetWords.length === 0) return false;

      const candWords = candPrimaryNorm.split(" ").filter((w) => w.length > 1);
      const candWordSet = new Set(candWords);
      const matched = targetWords.filter((w) => candWordSet.has(w)).length;
      const extraWords = candWords.filter((w) => !targetWords.includes(w)).length;
      // Strict precision + recall: never let a sequel with extra title words match a short Book #1 title
      if (targetWords.length <= 2) {
        return matched === targetWords.length && extraWords === 0;
      }
      return matched / targetWords.length >= 0.75 && extraWords <= 1;
    });

    if (hit?.artworkUrl100) {
      return hit.artworkUrl100.replace(/\/\d+x\d+bb\./, "/400x600bb.");
    }
  } catch {
    // Graceful fallback to Open Library
  }
  return null;
}

/**
 * Reliable English-edition cover lookup: Apple Books (~300ms high-res) -> Open Library fallback.
 */
export async function findEnglishBookCover(
  englishTitle?: string | null,
  englishAuthor?: string | null
): Promise<string | null> {
  if (!englishTitle?.trim()) return null;
  const [appleCover, olCover] = await Promise.all([
    findAppleBooksCover(englishTitle, englishAuthor),
    findOpenLibraryBookCover(englishTitle, englishAuthor),
  ]);
  return appleCover || olCover;
}

/**
 * Find the best real book cover image for a Hebrew book (Steimatzky Hebrew cover ->
 * Libby Tel Aviv Hebrew cover -> Apple Books -> Open Library via official English title).
 */
export async function findBestBookCover(
  title: string,
  author?: string | null,
  englishTitle?: string | null,
  englishAuthor?: string | null,
  options?: { skipLibby?: boolean }
): Promise<string | null> {
  const hebrewCover = await findHebrewBookCover(title, author, options);
  if (hebrewCover) return hebrewCover;
  return findEnglishBookCover(englishTitle, englishAuthor);
}
