import { NextRequest, NextResponse } from "next/server";
import { verifyFirebaseIdToken } from "@/lib/auth-server";
import {
  generateRecommendations,
  type LibraryBookInput,
  type RecommendRequestInput,
} from "@/lib/gemini";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    const user = await verifyFirebaseIdToken(
      request.headers.get("authorization")
    );
    if (!user || (!user.isGuest && !user.emailVerified)) {
      return NextResponse.json(
        { error: "יש להתחבר מחדש (או להמשיך כאורח) כדי לקבל המלצות AI." },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    // Dual-key rate limit: UID AND IP (defeats anonymous Sybil flooding!)
    const ip = getClientIp(request);
    const uidRate = checkRateLimit(
      `rec:uid:${user.uid}`,
      user.isGuest ? 8 : 15,
      10 * 60 * 1000
    );
    const ipRate = checkRateLimit(`rec:ip:${ip}`, 20, 10 * 60 * 1000);
    if (!uidRate.allowed || !ipRate.allowed) {
      const retrySec = Math.max(uidRate.retryAfterSec, ipRate.retryAfterSec);
      return NextResponse.json(
        {
          error: `הגעת למגבלת הבקשות הזמנית. אפשר לנסות שוב בעוד ${Math.ceil(retrySec / 60)} דקות.`,
        },
        {
          status: 429,
          headers: { "Retry-After": String(retrySec) },
        }
      );
    }

    // Enforce 100 KB payload limit before JSON parsing
    const contentLength = Number(request.headers.get("content-length") || "0");
    if (contentLength > 100 * 1024) {
      return NextResponse.json(
        { error: "הבקשה גדולה מדי לעיבוד." },
        { status: 413 }
      );
    }
    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, "utf8") > 100 * 1024) {
      return NextResponse.json(
        { error: "הבקשה גדולה מדי לעיבוד." },
        { status: 413 }
      );
    }
    let body: Partial<RecommendRequestInput>;
    try {
      body = JSON.parse(rawBody) as Partial<RecommendRequestInput>;
    } catch {
      return NextResponse.json(
        { error: "גוף הבקשה אינו תקין." },
        { status: 400 }
      );
    }

    if (!body.moodLabel || !body.moodPromptHint) {
      return NextResponse.json(
        { error: "יש לבחור מצב רוח או סגנון להמלצה." },
        { status: 400 }
      );
    }

    // Strictly cap every string field inside books[], dismissed[], and excludeSession[] to prevent prompt stuffing
    const safeBooks: LibraryBookInput[] = Array.isArray(body.books)
      ? body.books.slice(0, 200).map((b) => ({
          title: String(b?.title || "").slice(0, 250),
          author: String(b?.author || "").slice(0, 200),
          englishTitle:
            typeof b?.englishTitle === "string"
              ? b.englishTitle.slice(0, 250)
              : null,
          genre: typeof b?.genre === "string" ? b.genre.slice(0, 60) : null,
          pages:
            typeof b?.pages === "number" &&
            Number.isFinite(b.pages) &&
            b.pages >= 10 &&
            b.pages <= 10000
              ? Math.round(b.pages)
              : null,
          seriesName:
            typeof b?.seriesName === "string"
              ? b.seriesName.slice(0, 150)
              : null,
          seriesOrder:
            typeof b?.seriesOrder === "number" &&
            b.seriesOrder >= 1 &&
            b.seriesOrder <= 100
              ? Math.round(b.seriesOrder)
              : null,
          rating:
            typeof b?.rating === "number" && b.rating >= 1 && b.rating <= 10
              ? Math.round(b.rating)
              : null,
          status:
            b?.status === "reading" ||
            b?.status === "want_to_read" ||
            b?.status === "dnf"
              ? b.status
              : "read",
          notes: typeof b?.notes === "string" ? b.notes.slice(0, 300) : "",
          finishedAt:
            typeof b?.finishedAt === "string"
              ? b.finishedAt.trim().slice(0, 30) || null
              : null,
        }))
      : [];

    const safeDismissed = Array.isArray(body.dismissed)
      ? body.dismissed.slice(0, 150).map((d) => ({
          title: String(d?.title || "").slice(0, 250),
          author: String(d?.author || "").slice(0, 200),
        }))
      : [];

    const safeExcludeSession = Array.isArray(body.excludeSession)
      ? body.excludeSession
          .slice(0, 40)
          .map((t) => String(t || "").trim().slice(0, 250))
          .filter(Boolean)
      : [];

    const { recommendations, modelUsed } = await generateRecommendations({
      books: safeBooks,
      dismissed: safeDismissed,
      excludeSession: safeExcludeSession,
      moodLabel: String(body.moodLabel).slice(0, 80),
      moodPromptHint: String(body.moodPromptHint).slice(0, 300),
      customNote:
        typeof body.customNote === "string"
          ? body.customNote.replace(/[\r\n\t]+/g, " ").trim().slice(0, 300)
          : "",
      mode: body.mode === "tbr" ? "tbr" : "discover",
      libbyLibraryKey:
        typeof body.libbyLibraryKey === "string"
          ? body.libbyLibraryKey.trim().slice(0, 40)
          : null,
    });

    return NextResponse.json(
      { recommendations, modelUsed },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message === "MISSING_GEMINI_API_KEY") {
      return NextResponse.json(
        { error: "מפתח ה-Gemini API עדיין לא הוגדר בשרת (GEMINI_API_KEY)." },
        { status: 503, headers: { "Cache-Control": "no-store" } }
      );
    }
    console.error("Recommendation API error:", err);
    return NextResponse.json(
      {
        error: "לא הצלחנו ליצור המלצות כרגע. אפשר לנסות שוב בעוד רגע.",
        details: process.env.NODE_ENV === "development" ? message : undefined,
      },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
