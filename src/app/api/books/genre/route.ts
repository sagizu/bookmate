import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { mapGenreTextToCanonical, normalizeHebrew } from "@/lib/catalogs";
import { BOOK_GENRES } from "@/types/book";

const genreCache = new Map<string, { genre: string | null; expiresAt: number }>();
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export async function GET(request: NextRequest) {
  const title = request.nextUrl.searchParams.get("title")?.trim() || "";
  const author = request.nextUrl.searchParams.get("author")?.trim() || "";

  if (title.length < 2 || title.length > 250) {
    return NextResponse.json({ genre: null });
  }

  const cacheKey = normalizeHebrew(`${title} ${author}`);
  const now = Date.now();
  const cached = genreCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return NextResponse.json(
      { genre: cached.genre },
      {
        headers: {
          "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800",
        },
      }
    );
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json({ genre: null });
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const prompt = `מה הז'אנר המתאים ביותר לספר "${title}"${author ? ` מאת ${author}` : ""}?
בחר אפשרות אחת בלבד בדיוק מתוך הרשימה הבאה (החזר רק את שם הז'אנר):
${BOOK_GENRES.join(" | ")}`;

    const res = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: prompt,
      config: {
        temperature: 0,
        maxOutputTokens: 60,
      },
    });

    const genre = mapGenreTextToCanonical(res.text);
    if (genreCache.size > 500) {
      const firstKey = genreCache.keys().next().value;
      if (firstKey) genreCache.delete(firstKey);
    }
    genreCache.set(cacheKey, { genre, expiresAt: now + CACHE_TTL_MS });

    return NextResponse.json(
      { genre },
      {
        headers: {
          "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800",
        },
      }
    );
  } catch {
    return NextResponse.json({ genre: null });
  }
}
