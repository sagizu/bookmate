import { NextRequest, NextResponse } from "next/server";
import {
  mergeAndRankSearchResults,
  normalizeHebrew,
  searchLibbyTelAviv,
  searchSimaniaHebrew,
  searchSteimatzkyHebrew,
} from "@/lib/catalogs";
import type { SearchBookResult } from "@/types/book";

const CACHE_TTL_MS = 10 * 60 * 1000;
const searchCache = new Map<
  string,
  { results: SearchBookResult[]; expiresAt: number }
>();

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get("q")?.trim() || "";
  if (q.length < 2 || q.length > 120) {
    return NextResponse.json({ results: [] });
  }

  const cacheKey = normalizeHebrew(q);
  const now = Date.now();
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return NextResponse.json(
      { results: cached.results },
      {
        headers: {
          "Cache-Control": "public, s-maxage=600, stale-while-revalidate=3600",
        },
      }
    );
  }

  const [libbyRes, steimatzkyRes, simaniaRes] = await Promise.all([
    searchLibbyTelAviv(q, 8),
    searchSteimatzkyHebrew(q, 8),
    searchSimaniaHebrew(q, 6),
  ]);

  const results = mergeAndRankSearchResults(
    q,
    [...libbyRes, ...steimatzkyRes, ...simaniaRes],
    8
  );

  if (searchCache.size > 200) {
    const firstKey = searchCache.keys().next().value;
    if (firstKey) searchCache.delete(firstKey);
  }
  searchCache.set(cacheKey, { results, expiresAt: now + CACHE_TTL_MS });

  return NextResponse.json(
    { results },
    {
      headers: {
        "Cache-Control": "public, s-maxage=600, stale-while-revalidate=3600",
      },
    }
  );
}
