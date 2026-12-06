import { NextRequest, NextResponse } from "next/server";
import { unstable_cache } from "next/cache";
import { GoogleGenAI, Type } from "@google/genai";
import { verifyFirebaseIdToken } from "@/lib/auth-server";
import {
  findAppleBooksCover,
  findGoogleBooksEnglishPages,
  findGoogleBooksHebrewPages,
  findHebrewBookCover,
  findOpenLibraryPrintInfo,
  mapGenreTextToCanonical,
  normalizeHebrew,
} from "@/lib/catalogs";
import { parseNumberedHebrewTitle } from "@/lib/book-urls";
import { generateWithFallback } from "@/lib/gemini";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { BOOK_GENRES } from "@/types/book";

export const maxDuration = 35;

export interface BookMetadataResult {
  genre: string | null;
  pages: number | null;
  englishTitle: string | null;
  englishAuthor: string | null;
  seriesName: string | null;
  seriesOrder: number | null;
  coverUrl: string | null;
}

const EMPTY_METADATA: BookMetadataResult = {
  genre: null,
  pages: null,
  englishTitle: null,
  englishAuthor: null,
  seriesName: null,
  seriesOrder: null,
  coverUrl: null,
};

const metadataCache = new Map<
  string,
  { data: BookMetadataResult; coverChecked: boolean; expiresAt: number }
>();
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_TTL_SEC = 24 * 60 * 60;

async function computeBookMetadata(
  title: string,
  author: string,
  skipCover: boolean,
  cachedCoverUrl: string | null
): Promise<BookMetadataResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return EMPTY_METADATA;

  const ai = new GoogleGenAI({ apiKey });
  const parsedNum = parseNumberedHebrewTitle(title);

  // Only strip " 1" for Book #1 cover lookup; keep exact title for Volume #2+ so we never fetch Book #1's cover!
  const hebrewCoverQuery =
    parsedNum.orderHint === 1 ? parsedNum.baseTitle : title;

  const prompt = `החזר מידע מדויק על הספר הספציפי "${title}"${author ? ` מאת ${author}` : ""}.
${parsedNum.orderHint ? `(רמז: ייתכן שזהו ספר מספר ${parsedNum.orderHint} בסדרה "${parsedNum.baseTitle}")` : ""}
הקפד לא לבלבל עם ספרים אחרים של אותו סופר/ת, ולעולם אל תחליף סופר ישראלי בסופר אחר בעל שם פרטי זהה (למשל אסף ענברי הוא Assaf Inbari ולא Assaf Gavron)!

דוגמאות ייחוס:
- "עוזרת הבית 1" / פרידה מקפדן -> originalLanguage: "en", hasOfficialEnglishEdition: true, englishTitle: "The Housemaid", englishAuthor: "Freida McFadden", seriesName: "עוזרת הבית", seriesOrder: 1, genre: "מתח ומסתורין"
- "עוזרת הבית 2" / פרידה מקפדן -> originalLanguage: "en", hasOfficialEnglishEdition: true, englishTitle: "The Housemaid's Secret", englishAuthor: "Freida McFadden", seriesName: "עוזרת הבית", seriesOrder: 2, genre: "מתח ומסתורין"
- "שלוש קומות" / אשכול נבו -> originalLanguage: "he", hasOfficialEnglishEdition: true, englishTitle: "Three Floors Up", englishAuthor: "Eshkol Nevo", seriesName: "", seriesOrder: 0, genre: "פרוזה ודרמה"
- "חוכמת הבייגלה" / אילן הייטנר -> originalLanguage: "he", hasOfficialEnglishEdition: false, englishTitle: "", englishAuthor: "", seriesName: "", seriesOrder: 0, genre: "הומור וקליל"

כללי פלט:
- genre: בחר בדיוק אחד מתוך: ${BOOK_GENRES.join(" | ")}
- originalLanguage: "he" / "en" / "other"
- hasOfficialEnglishEdition: true רק אם הספר יצא רשמית באנגלית (מקור אנגלי או תרגום אנגלי רשמי). לעולם אל תמציא תרגום מילולי!
- englishTitle: השם הרשמי באנגלית (ללא מספר סדרה מיותר כמו " 1"), או "" אם hasOfficialEnglishEdition=false
- englishAuthor: שם הסופר/ת באנגלית אם englishTitle לא ריק, אחרת ""
- seriesName: שם הסדרה בעברית אם הספר חלק מסדרה, אחרת ""
- seriesOrder: מספר הספר בסדרה (1..100) או 0 אם ספר בודד`;

  // Run Gemini metadata lookup, Hebrew cover search (Booknet), AND Google Books Hebrew print pages in parallel!
  const [{ result: res }, parallelHebrewCover, googleHebrewPages] =
    await Promise.all([
      generateWithFallback(
        ai,
        (model) =>
          ai.models.generateContent({
            model,
            contents: prompt,
            config: {
              temperature: 0,
              responseMimeType: "application/json",
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  genre: { type: Type.STRING },
                  originalLanguage: { type: Type.STRING },
                  hasOfficialEnglishEdition: { type: Type.BOOLEAN },
                  englishTitle: { type: Type.STRING },
                  englishAuthor: { type: Type.STRING },
                  seriesName: { type: Type.STRING },
                  seriesOrder: { type: Type.INTEGER },
                },
                required: [
                  "genre",
                  "originalLanguage",
                  "hasOfficialEnglishEdition",
                  "englishTitle",
                  "englishAuthor",
                  "seriesName",
                  "seriesOrder",
                ],
              },
            },
          }),
        ["gemini-3-flash-preview", "gemini-3.5-flash", "gemini-3.5-flash-lite"],
        10_000,
        16_000
      ),
      skipCover
        ? Promise.resolve(null)
        : findHebrewBookCover(hebrewCoverQuery, author),
      findGoogleBooksHebrewPages(hebrewCoverQuery, author),
    ]);

  const rawText = (res.text || "{}").trim();
  const jsonMatch = rawText.match(/\{[\s\S]*\}/);
  const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : "{}") as {
    genre?: string;
    originalLanguage?: string;
    hasOfficialEnglishEdition?: boolean;
    englishTitle?: string;
    englishAuthor?: string;
    seriesName?: string;
    seriesOrder?: number;
  };

  const isHebrewOriginal = parsed.originalLanguage === "he";
  const isHebrewWithoutEnglish =
    isHebrewOriginal && !parsed.hasOfficialEnglishEdition;

  const seriesName = parsed.seriesName?.trim().slice(0, 150) || null;
  const seriesOrder =
    seriesName &&
    typeof parsed.seriesOrder === "number" &&
    Number.isFinite(parsed.seriesOrder) &&
    Math.round(parsed.seriesOrder) >= 1 &&
    Math.round(parsed.seriesOrder) <= 100
      ? Math.round(parsed.seriesOrder)
      : null;

  let englishTitle = isHebrewWithoutEnglish
    ? null
    : parsed.englishTitle?.trim().slice(0, 250) || null;
  if (englishTitle && seriesOrder) {
    const suffixRe = new RegExp(`(?:\\s*(?:Book|#)?\\s*${seriesOrder})\\s*$`, "i");
    const cleanedEn = englishTitle.replace(suffixRe, "").trim();
    if (cleanedEn.length >= 2) englishTitle = cleanedEn;
  }

  const englishAuthor =
    englishTitle && parsed.englishAuthor?.trim()
      ? parsed.englishAuthor.trim().slice(0, 200)
      : null;

  // Deterministic PRINTED book page count from Open Library for translated/international editions
  // (never overrides Hebrew-original books whose English translation may have different pagination),
  // combined in parallel with Apple Books cover lookup when Hebrew cover wasn't found.
  const needEnglishCover = !skipCover && !parallelHebrewCover && Boolean(englishTitle);
  const needEnglishPrintPages =
    googleHebrewPages === null && !isHebrewOriginal && Boolean(englishTitle);

  const [appleCover, googleEnglishPages, olInfo] = await Promise.all([
    needEnglishCover
      ? findAppleBooksCover(englishTitle, englishAuthor)
      : Promise.resolve(null),
    needEnglishPrintPages
      ? findGoogleBooksEnglishPages(englishTitle, englishAuthor)
      : Promise.resolve(null),
    needEnglishPrintPages || needEnglishCover
      ? findOpenLibraryPrintInfo(englishTitle, englishAuthor)
      : Promise.resolve({ coverUrl: null, printPages: null }),
  ]);

  const coverUrl = skipCover
    ? cachedCoverUrl
    : parallelHebrewCover || appleCover || olInfo.coverUrl;

  // Zero AI guessing for pages:
  // 1) Official Hebrew printed edition from Google Books API (langRestrict=iw)
  // 2) Fallback: Google Books English printed edition -> Open Library (for translated books)
  // 3) Otherwise null (manual entry)
  const finalPages =
    googleHebrewPages ??
    (!isHebrewOriginal ? googleEnglishPages ?? olInfo.printPages : null);

  return {
    genre: mapGenreTextToCanonical(parsed.genre),
    pages: finalPages,
    englishTitle,
    englishAuthor,
    seriesName,
    seriesOrder,
    coverUrl,
  };
}

function hasUsefulMetadata(data: BookMetadataResult): boolean {
  return Boolean(
    data.genre ||
      data.pages ||
      data.englishTitle ||
      data.seriesName ||
      data.coverUrl
  );
}

async function getCrossIsolateMetadata(
  cacheKey: string,
  title: string,
  author: string,
  skipCover: boolean,
  cachedCoverUrl: string | null
): Promise<BookMetadataResult> {
  try {
    const cachedFn = unstable_cache(
      async () => {
        const result = await computeBookMetadata(
          title,
          author,
          skipCover,
          cachedCoverUrl
        );
        // Reject empty results so unstable_cache never caches transient failures
        if (!hasUsefulMetadata(result)) {
          throw new Error("EMPTY_METADATA_RESULT");
        }
        return result;
      },
      ["book-metadata-v7", cacheKey, skipCover ? "nocover" : "full"],
      { revalidate: CACHE_TTL_SEC }
    );
    return await cachedFn();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg === "EMPTY_METADATA_RESULT") return EMPTY_METADATA;
    // Outside Next.js incremental cache (e.g. unit tests) or transient cache error -> direct call
    if (msg.includes("incrementalCache")) {
      return computeBookMetadata(title, author, skipCover, cachedCoverUrl);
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
      { ...EMPTY_METADATA, error: "unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const title = request.nextUrl.searchParams.get("title")?.trim().slice(0, 250) || "";
  const author = request.nextUrl.searchParams.get("author")?.trim().slice(0, 200) || "";
  const skipCover = request.nextUrl.searchParams.get("skipCover") === "1";

  if (title.length < 2) {
    return NextResponse.json(EMPTY_METADATA, {
      headers: { "Cache-Control": "no-store" },
    });
  }

  const cacheKey = normalizeHebrew(`${title} ${author}`);
  const now = Date.now();
  const cached = metadataCache.get(cacheKey);
  if (
    cached &&
    cached.expiresAt > now &&
    (skipCover || cached.coverChecked || cached.data.coverUrl)
  ) {
    return NextResponse.json(cached.data, {
      headers: { "Cache-Control": "no-store" },
    });
  }

  const ip = getClientIp(request);
  const uidRate = checkRateLimit(
    `meta:uid:${user.uid}`,
    user.isGuest ? 20 : 40,
    10 * 60 * 1000
  );
  const ipRate = checkRateLimit(`meta:ip:${ip}`, 45, 10 * 60 * 1000);
  if (!uidRate.allowed || !ipRate.allowed) {
    const retrySec = Math.max(uidRate.retryAfterSec, ipRate.retryAfterSec);
    return NextResponse.json(
      { ...EMPTY_METADATA, error: "rate_limited" },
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
    return NextResponse.json(EMPTY_METADATA, {
      headers: { "Cache-Control": "no-store" },
    });
  }

  try {
    const data = await getCrossIsolateMetadata(
      cacheKey,
      title,
      author,
      skipCover,
      cached?.data.coverUrl ?? null
    );

    // NEVER cache all-null responses!
    if (hasUsefulMetadata(data)) {
      if (metadataCache.size > 500) {
        const firstKey = metadataCache.keys().next().value;
        if (firstKey) metadataCache.delete(firstKey);
      }
      metadataCache.set(cacheKey, {
        data,
        coverChecked: !skipCover || Boolean(cached?.coverChecked),
        expiresAt: now + CACHE_TTL_MS,
      });

      return NextResponse.json(data, {
        headers: { "Cache-Control": "no-store" },
      });
    }

    return NextResponse.json(data, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    console.error("Metadata lookup error:", err);
    return NextResponse.json(EMPTY_METADATA, {
      headers: { "Cache-Control": "no-store" },
    });
  }
}
