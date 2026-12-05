import { NextRequest, NextResponse } from "next/server";
import {
  mergeAndRankSearchResults,
  searchLibbyTelAviv,
  searchSimaniaHebrew,
  searchSteimatzkyHebrew,
} from "@/lib/catalogs";

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get("q")?.trim() || "";
  if (q.length < 2 || q.length > 120) {
    return NextResponse.json({ results: [] });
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

  return NextResponse.json({ results });
}
