import { NextRequest, NextResponse } from "next/server";
import {
  normalizeHebrew,
  searchGoogleBooksHebrew,
  searchLibbyTelAviv,
  searchOpenLibraryHebrew,
} from "@/lib/catalogs";
import type { SearchBookResult } from "@/types/book";

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get("q")?.trim() || "";
  if (q.length < 2) {
    return NextResponse.json({ results: [] });
  }

  const [libbyRes, googleRes, openLibRes] = await Promise.all([
    searchLibbyTelAviv(q, 8),
    searchGoogleBooksHebrew(q, 6),
    searchOpenLibraryHebrew(q, 6),
  ]);

  // Merge and deduplicate by normalized title, prioritizing Libby Tel Aviv (has live availability + crisp Hebrew covers)
  const merged: SearchBookResult[] = [];
  const seen = new Set<string>();

  for (const item of [...libbyRes, ...googleRes, ...openLibRes]) {
    const key = normalizeHebrew(item.title);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
    if (merged.length >= 10) break;
  }

  return NextResponse.json({ results: merged });
}
