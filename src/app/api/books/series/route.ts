import { NextRequest, NextResponse } from "next/server";
import { unstable_cache } from "next/cache";
import { GoogleGenAI, Type } from "@google/genai";
import { verifyFirebaseIdToken } from "@/lib/auth-server";
import {
  findAppleBooksCover,
  findGoogleBooksEnglishPages,
  findGoogleBooksHebrewPages,
  findOpenLibraryPrintInfo,
  mapGenreTextToCanonical,
  normalizeHebrew,
  pickBestCoverCandidate,
  searchBooknetHebrew,
  searchLibbyTelAviv,
  searchSteimatzkyHebrew,
} from "@/lib/catalogs";
import { generateWithFallback } from "@/lib/gemini";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import {
  BOOK_GENRES,
  type SeriesBookCandidate,
  type SeriesSearchResponse,
} from "@/types/book";

export const maxDuration = 45;

const seriesCache = new Map<
  string,
  { data: SeriesSearchResponse; expiresAt: number }
>();
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_TTL_SEC = 24 * 60 * 60;

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, idx: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  async function run() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => run())
  );
  return results;
}

async function computeSeriesLookup(
  q: string
): Promise<SeriesSearchResponse | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new Error("MISSING_GEMINI_API_KEY");
  const requestDeadline = Date.now() + 36_000;

  const ai = new GoogleGenAI({ apiKey });
  const prompt = `המשתמש/ת חיפש/ה סדרת ספרים בעברית: "${q}".
החזר את כל ספרי הסדרה המרכזיים שיצאו לאור בעברית, מסודרים בדיוק לפי סדר הקריאה (1, 2, 3...).
השתמש בשמות הספרים הרשמיים בעברית כפי שיצאו בישראל (למשל בטרילוגיית החוק הראשון של ג'ו אברקרומבי: "הלהב עצמו" / "לפני שיתלו אותם" / "טיעון המלכים האחרון"; בסדרת עוזרת הבית של פרידה מקפדן: "עוזרת הבית", "הסוד של עוזרת הבית", "עוזרת הבית צופה").

כללי פלט:
- seriesName: שם הסדרה הרשמי בעברית
- author: שם הסופר/ת בעברית
- genre: בחר בדיוק אחד מתוך: ${BOOK_GENRES.join(" | ")}
- originalLanguage: "he" / "en" / "other"
- hasOfficialEnglishEdition: true רק אם הסדרה יצאה רשמית באנגלית (מקור אנגלי או תרגום אנגלי רשמי). לעולם אל תמציא תרגום מילולי!
- books: מערך מסודר של עד 15 ספרים מרכזיים בסדרה:
  - order: מספר הכרך (1, 2, 3...)
  - title: שם הספר הרשמי בעברית
  - englishTitle: השם הרשמי באנגלית (או "" אם hasOfficialEnglishEdition=false)
  - englishAuthor: שם הסופר/ת באנגלית (או "" אם לא רלוונטי)`;

  const { result: genRes } = await generateWithFallback(
    ai,
    (model) =>
      ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          temperature: 0.1,
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              seriesName: { type: Type.STRING },
              author: { type: Type.STRING },
              genre: { type: Type.STRING },
              originalLanguage: { type: Type.STRING },
              hasOfficialEnglishEdition: { type: Type.BOOLEAN },
              books: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    order: { type: Type.INTEGER },
                    title: { type: Type.STRING },
                    englishTitle: { type: Type.STRING },
                    englishAuthor: { type: Type.STRING },
                  },
                  required: [
                    "order",
                    "title",
                    "englishTitle",
                    "englishAuthor",
                  ],
                },
              },
            },
            required: [
              "seriesName",
              "author",
              "genre",
              "originalLanguage",
              "hasOfficialEnglishEdition",
              "books",
            ],
          },
        },
      }),
    ["gemini-3-flash-preview", "gemini-3.5-flash", "gemini-3.5-flash-lite"],
    12_000,
    18_000
  );

  const rawText = (genRes.text || "{}").trim();
  const jsonMatch = rawText.match(/\{[\s\S]*\}/);
  const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : "{}") as {
    seriesName?: string;
    author?: string;
    genre?: string;
    originalLanguage?: string;
    hasOfficialEnglishEdition?: boolean;
    books?: Array<{
      order?: number;
      title?: string;
      pages?: number;
      englishTitle?: string;
      englishAuthor?: string;
    }>;
  };

  const seriesName = parsed.seriesName?.trim().slice(0, 150) || q;
  const author = parsed.author?.trim().slice(0, 200) || "";
  const genre = mapGenreTextToCanonical(parsed.genre);
  const isHebrewOriginal = parsed.originalLanguage === "he";
  const isHebrewWithoutEnglish =
    isHebrewOriginal && !parsed.hasOfficialEnglishEdition;

  const rawBooks = (parsed.books || [])
    .filter((b) => Boolean(b?.title?.trim()))
    .slice(0, 15)
    .sort((a, b) => (a.order || 999) - (b.order || 999));

  if (rawBooks.length === 0) return null;

  // 1. Pooled Hebrew catalog lookup by BOTH seriesName AND author (in parallel):
  //    Fixes series like "החוק הראשון" whose volume titles ("הלהב עצמו", "לפני שיתלו אותם")
  //    don't contain the series name, while keeping Steimatzky to at most 2 requests (no burst ban!).
  const shouldAlsoQueryAuthor =
    Boolean(author) && normalizeHebrew(author) !== normalizeHebrew(seriesName);

  const [
    seriesBooknet,
    seriesLibby,
    seriesStei,
    authorBooknet,
    authorLibby,
    authorStei,
  ] = await Promise.all([
    searchBooknetHebrew(seriesName, 16),
    searchLibbyTelAviv(seriesName, 20),
    searchSteimatzkyHebrew(seriesName, 16),
    shouldAlsoQueryAuthor
      ? searchBooknetHebrew(author, 16)
      : Promise.resolve([]),
    shouldAlsoQueryAuthor ? searchLibbyTelAviv(author, 20) : Promise.resolve([]),
    shouldAlsoQueryAuthor
      ? searchSteimatzkyHebrew(author, 16)
      : Promise.resolve([]),
  ]);

  const pooledBooknetHits = [...seriesBooknet, ...authorBooknet];
  const pooledLibbyHits = [...seriesLibby, ...authorLibby];
  const pooledSteiHits = [...seriesStei, ...authorStei];

  // 2. Enrich ALL volumes in the series (up to 15) with concurrency 5:
  //    Primary Israeli print cover (Booknet) -> Libby -> Steimatzky -> Apple Books -> Open Library
  const enrichedBooks: SeriesBookCandidate[] = await mapWithConcurrency(
    rawBooks,
    5,
    async (b, idx) => {
      const cleanTitle = b.title!.trim().slice(0, 250);
      const order =
        typeof b.order === "number" && b.order >= 1 && b.order <= 100
          ? Math.round(b.order)
          : idx + 1;
      const englishTitle = isHebrewWithoutEnglish
        ? null
        : b.englishTitle?.trim().slice(0, 250) || null;
      const englishAuthor =
        englishTitle && b.englishAuthor?.trim()
          ? b.englishAuthor.trim().slice(0, 200)
          : null;

      let coverUrl: string | null = null;
      let libbyId: string | null = null;
      let verifiedInHebrew = false;

      const booknetMatch = pickBestCoverCandidate(
        cleanTitle,
        author,
        pooledBooknetHits
      );
      if (booknetMatch) {
        coverUrl = booknetMatch.coverUrl || null;
        verifiedInHebrew = true;
      }

      const libbyMatch = pickBestCoverCandidate(
        cleanTitle,
        author,
        pooledLibbyHits
      );
      if (libbyMatch) {
        libbyId = libbyMatch.libbyId || null;
        if (!coverUrl && libbyMatch.coverUrl) {
          coverUrl = libbyMatch.coverUrl;
        }
        verifiedInHebrew = true;
      }

      const steiMatch = pickBestCoverCandidate(
        cleanTitle,
        author,
        pooledSteiHits
      );
      if (steiMatch) {
        verifiedInHebrew = true;
        if (!coverUrl && steiMatch.coverUrl) {
          coverUrl = steiMatch.coverUrl;
        }
      }

      // Zero AI guessing for pages: Google Books Hebrew -> Google Books English -> Open Library
      // Respect shared requestDeadline so 15-book series never hit Vercel 504!
      const hasBudget = () => requestDeadline - Date.now() > 4_500;
      let finalPages: number | null = null;

      if (hasBudget()) {
        try {
          const [gbHePages, appleCover] = await Promise.all([
            findGoogleBooksHebrewPages(cleanTitle, author),
            !coverUrl && englishTitle
              ? findAppleBooksCover(englishTitle, englishAuthor)
              : Promise.resolve(null),
          ]);
          finalPages = gbHePages;
          if (!coverUrl && appleCover) {
            coverUrl = appleCover;
          }
        } catch {
          // Best-effort parallel lookup
        }
      }

      if (
        hasBudget() &&
        englishTitle &&
        (!coverUrl || (finalPages === null && !isHebrewOriginal))
      ) {
        try {
          const [googleEnPages, olInfo] = await Promise.all([
            finalPages === null && !isHebrewOriginal
              ? findGoogleBooksEnglishPages(englishTitle, englishAuthor)
              : Promise.resolve(null),
            !coverUrl
              ? findOpenLibraryPrintInfo(englishTitle, englishAuthor)
              : Promise.resolve({ coverUrl: null, printPages: null }),
          ]);
          if (!coverUrl && olInfo.coverUrl) {
            coverUrl = olInfo.coverUrl;
          }
          if (finalPages === null && !isHebrewOriginal) {
            finalPages = googleEnPages ?? olInfo.printPages;
          }
        } catch {
          // Best-effort print info & cover fallback
        }
      }

      return {
        order,
        title: cleanTitle,
        pages: finalPages,
        englishTitle,
        englishAuthor,
        coverUrl,
        libbyId,
        verifiedInHebrew:
          pooledBooknetHits.length > 0 ||
          pooledLibbyHits.length > 0 ||
          pooledSteiHits.length > 0
            ? verifiedInHebrew
            : undefined,
      };
    }
  );

  return {
    seriesName,
    author,
    genre,
    books: enrichedBooks,
  };
}

async function getCrossIsolateSeries(
  cacheKey: string,
  q: string
): Promise<SeriesSearchResponse | null> {
  try {
    const cachedFn = unstable_cache(
      async () => {
        const res = await computeSeriesLookup(q);
        if (!res) throw new Error("SERIES_NOT_FOUND");
        return res;
      },
      ["book-series-v7", cacheKey],
      { revalidate: CACHE_TTL_SEC }
    );
    return await cachedFn();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg === "SERIES_NOT_FOUND") return null;
    if (msg.includes("incrementalCache")) {
      return computeSeriesLookup(q);
    }
    throw err;
  }
}

export async function GET(request: NextRequest) {
  const user = await verifyFirebaseIdToken(
    request.headers.get("authorization")
  );
  if (!user || (!user.isGuest && !user.emailVerified)) {
    return NextResponse.json(
      { error: "יש להתחבר מחדש כדי לחפש סדרות ספרים." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const q = request.nextUrl.searchParams.get("q")?.trim().slice(0, 120) || "";
  if (q.length < 2) {
    return NextResponse.json(
      { error: "יש להזין שם סדרה לחיפוש." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const cacheKey = normalizeHebrew(q);
  const now = Date.now();
  const cached = seriesCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return NextResponse.json(cached.data, {
      headers: { "Cache-Control": "private, max-age=3600" },
    });
  }

  const ip = getClientIp(request);
  const uidRate = checkRateLimit(
    `series:uid:${user.uid}`,
    user.isGuest ? 10 : 20,
    10 * 60 * 1000
  );
  const ipRate = checkRateLimit(`series:ip:${ip}`, 25, 10 * 60 * 1000);
  if (!uidRate.allowed || !ipRate.allowed) {
    const retrySec = Math.max(uidRate.retryAfterSec, ipRate.retryAfterSec);
    return NextResponse.json(
      { error: "בוצעו יותר מדי חיפושי סדרות. אפשר לנסות שוב בעוד כמה דקות." },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(retrySec),
        },
      }
    );
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json(
      { error: "שירות ה-AI אינו מוגדר כרגע." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const responseData = await getCrossIsolateSeries(cacheKey, q);
    if (!responseData) {
      return NextResponse.json(
        { error: "לא הצלחנו למצוא ספרים עבור הסדרה הזו. אפשר לנסות שם מדויק יותר." },
        { status: 404, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (seriesCache.size > 200) {
      const firstKey = seriesCache.keys().next().value;
      if (firstKey) seriesCache.delete(firstKey);
    }
    seriesCache.set(cacheKey, {
      data: responseData,
      expiresAt: now + CACHE_TTL_MS,
    });

    return NextResponse.json(responseData, {
      headers: { "Cache-Control": "private, max-age=3600" },
    });
  } catch (err) {
    console.error("Series lookup error:", err);
    return NextResponse.json(
      { error: "לא הצלחנו לטעון את הסדרה כרגע. אפשר לנסות שוב בעוד רגע." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
