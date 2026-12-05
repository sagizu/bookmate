import { NextRequest, NextResponse } from "next/server";
import { buildEvritSearchUrl, verifyLibbyBook } from "@/lib/catalogs";

export async function GET(request: NextRequest) {
  const title = request.nextUrl.searchParams.get("title")?.trim() || "";
  const author = request.nextUrl.searchParams.get("author")?.trim() || "";

  if (!title) {
    return NextResponse.json({ error: "Missing title" }, { status: 400 });
  }

  const libby = await verifyLibbyBook(title, author);
  return NextResponse.json({
    libby,
    evritSearchUrl: buildEvritSearchUrl(title, author),
  });
}
