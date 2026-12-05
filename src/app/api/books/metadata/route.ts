import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI, Type } from "@google/genai";
import { mapGenreTextToCanonical, normalizeHebrew } from "@/lib/catalogs";
import { BOOK_GENRES } from "@/types/book";

export interface BookMetadataResult {
  genre: string | null;
  pages: number | null;
  englishTitle: string | null;
  englishAuthor: string | null;
}

const metadataCache = new Map<
  string,
  { data: BookMetadataResult; expiresAt: number }
>();
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export async function GET(request: NextRequest) {
  const title = request.nextUrl.searchParams.get("title")?.trim() || "";
  const author = request.nextUrl.searchParams.get("author")?.trim() || "";

  if (title.length < 2 || title.length > 250) {
    return NextResponse.json({
      genre: null,
      pages: null,
      englishTitle: null,
      englishAuthor: null,
    });
  }

  const cacheKey = normalizeHebrew(`${title} ${author}`);
  const now = Date.now();
  const cached = metadataCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return NextResponse.json(cached.data, {
      headers: {
        "Cache-Control":
          "public, s-maxage=86400, stale-while-revalidate=604800",
      },
    });
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json({
      genre: null,
      pages: null,
      englishTitle: null,
      englishAuthor: null,
    });
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const model = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash";
    const prompt = `החזר מידע מדויק על הספר הספציפי "${title}"${author ? ` מאת ${author}` : ""}.
הקפד לא לבלבל עם ספרים אחרים של אותו סופר/ת!
- genre: בחר אפשרות אחת בלבד מתוך הרשימה הבאה: ${BOOK_GENRES.join(" | ")}
- pages: מספר העמודים המשוער במהדורה העברית (מספר שלם בין 50 ל-2000; אם לא ידוע החזר 0)
- englishTitle: השם הרשמי המדויק באנגלית של הספר הזה בלבד (השם המקורי באנגלית אם הספר תורגם לעברית, או שם מהדורה אנגלית רשמית מפורסמת שיצאה לאור באנגלית). כלל ברזל: לעולם אל תמציא תרגום מילולי לאנגלית של ספר ישראלי! אם הספר נכתב במקור בעברית ולא יצא רשמית באנגלית — החזר מחרוזת ריקה "".
- englishAuthor: שם הסופר/ת באנגלית (רק אם החזרת englishTitle לא ריק, אחרת "")`;

    const res = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        temperature: 0,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            genre: { type: Type.STRING },
            pages: { type: Type.INTEGER },
            englishTitle: { type: Type.STRING },
            englishAuthor: { type: Type.STRING },
          },
          required: ["genre", "pages", "englishTitle", "englishAuthor"],
        },
      },
    });

    const parsed = JSON.parse(res.text || "{}") as {
      genre?: string;
      pages?: number;
      englishTitle?: string;
      englishAuthor?: string;
    };

    const pages =
      typeof parsed.pages === "number" &&
      Number.isFinite(parsed.pages) &&
      parsed.pages >= 10 &&
      parsed.pages <= 10000
        ? Math.round(parsed.pages)
        : null;

    const data: BookMetadataResult = {
      genre: mapGenreTextToCanonical(parsed.genre),
      pages,
      englishTitle: parsed.englishTitle?.trim().slice(0, 250) || null,
      englishAuthor: parsed.englishAuthor?.trim().slice(0, 200) || null,
    };

    if (metadataCache.size > 500) {
      const firstKey = metadataCache.keys().next().value;
      if (firstKey) metadataCache.delete(firstKey);
    }
    metadataCache.set(cacheKey, { data, expiresAt: now + CACHE_TTL_MS });

    return NextResponse.json(data, {
      headers: {
        "Cache-Control":
          "public, s-maxage=86400, stale-while-revalidate=604800",
      },
    });
  } catch {
    return NextResponse.json({
      genre: null,
      pages: null,
      englishTitle: null,
      englishAuthor: null,
    });
  }
}
