import { NextRequest, NextResponse } from "next/server";
import {
  fetchSteimatzkySuggestions,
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
  { results: SearchBookResult[]; suggestions: string[]; expiresAt: number }
>();

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get("q")?.trim() || "";
  if (q.length < 2 || q.length > 120) {
    return NextResponse.json({ results: [], suggestions: [] });
  }

  const cacheKey = normalizeHebrew(q);
  const now = Date.now();
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return NextResponse.json(
      { results: cached.results, suggestions: cached.suggestions },
      {
        headers: {
          "Cache-Control": "public, s-maxage=600, stale-while-revalidate=3600",
        },
      }
    );
  }

  const [libbyRes, steimatzkyRes, simaniaRes, suggestions] = await Promise.all([
    searchLibbyTelAviv(q, 8),
    searchSteimatzkyHebrew(q, 8),
    searchSimaniaHebrew(q, 6),
    fetchSteimatzkySuggestions(q, 5),
  ]);

  let candidates: SearchBookResult[] = [
    ...libbyRes,
    ...steimatzkyRes,
    ...simaniaRes,
  ];
  let results = mergeAndRankSearchResults(q, candidates, 8);

  // True prefix autocomplete fallback: if the user typed a partial prefix (e.g. "סיפור מצ")
  // and initial search yielded < 2 matches, expand using the top Hebrew completion suggestion ("סיפור מצחיק")!
  if (results.length < 2 && suggestions.length > 0) {
    const topSuggestion = suggestions[0];
    if (normalizeHebrew(topSuggestion) !== cacheKey) {
      const [expLibby, expStei, expSimania] = await Promise.all([
        searchLibbyTelAviv(topSuggestion, 5),
        searchSteimatzkyHebrew(topSuggestion, 5),
        searchSimaniaHebrew(topSuggestion, 4),
      ]);
      candidates = [...candidates, ...expLibby, ...expStei, ...expSimania];
      results = mergeAndRankSearchResults(q, candidates, 8);
      if (results.length === 0) {
        results = mergeAndRankSearchResults(topSuggestion, candidates, 8);
      }
    }
  }

  if (searchCache.size > 200) {
    const firstKey = searchCache.keys().next().value;
    if (firstKey) searchCache.delete(firstKey);
  }
  searchCache.set(cacheKey, {
    results,
    suggestions,
    expiresAt: now + CACHE_TTL_MS,
  });

  return NextResponse.json(
    { results, suggestions },
    {
      headers: {
        "Cache-Control": "public, s-maxage=600, stale-while-revalidate=3600",
      },
    }
  );
}
