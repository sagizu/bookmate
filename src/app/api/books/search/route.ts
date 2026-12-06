import { NextRequest, NextResponse } from "next/server";
import {
  fetchSteimatzkySuggestions,
  mergeAndRankSearchResults,
  normalizeHebrew,
  searchBooknetHebrew,
  searchLibbyTelAviv,
  searchSimaniaHebrew,
  searchSteimatzkyHebrew,
} from "@/lib/catalogs";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import type { SearchBookResult } from "@/types/book";

export const maxDuration = 15;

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

  const ip = getClientIp(request);
  const rate = checkRateLimit(`search:${ip}`, 60, 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json(
      { results: [], suggestions: [] },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(rate.retryAfterSec),
        },
      }
    );
  }

  const [booknetRes, libbyRes, steimatzkyRes, simaniaRes, suggestions] =
    await Promise.all([
      searchBooknetHebrew(q, 8),
      searchLibbyTelAviv(q, 8),
      searchSteimatzkyHebrew(q, 8),
      searchSimaniaHebrew(q, 6),
      fetchSteimatzkySuggestions(q, 5),
    ]);

  let candidates: SearchBookResult[] = [
    ...booknetRes,
    ...libbyRes,
    ...steimatzkyRes,
    ...simaniaRes,
  ];
  let results = mergeAndRankSearchResults(q, candidates, 8);

  if (results.length < 2 && suggestions.length > 0) {
    const topSuggestion = suggestions[0];
    if (normalizeHebrew(topSuggestion) !== cacheKey) {
      const [expLibby, expStei] = await Promise.all([
        searchLibbyTelAviv(topSuggestion, 5),
        searchSteimatzkyHebrew(topSuggestion, 5),
      ]);
      candidates = [...candidates, ...expLibby, ...expStei];
      results = mergeAndRankSearchResults(q, candidates, 8);
      if (results.length === 0) {
        results = mergeAndRankSearchResults(topSuggestion, candidates, 8);
      }
    }
  }

  // Only cache non-empty responses so transient upstream timeouts never poison the cache!
  if (results.length > 0 || suggestions.length > 0) {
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

  return NextResponse.json(
    { results: [], suggestions: [] },
    { headers: { "Cache-Control": "no-store" } }
  );
}
