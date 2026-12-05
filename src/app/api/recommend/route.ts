import { NextRequest, NextResponse } from "next/server";
import { verifyFirebaseIdToken } from "@/lib/auth-server";
import {
  generateRecommendations,
  type RecommendRequestInput,
} from "@/lib/gemini";
import { checkRateLimit } from "@/lib/rate-limit";

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    const user = await verifyFirebaseIdToken(
      request.headers.get("authorization")
    );
    if (!user || (!user.isGuest && !user.emailVerified)) {
      return NextResponse.json(
        { error: "יש להתחבר מחדש (או להמשיך כאורח) כדי לקבל המלצות AI." },
        { status: 401 }
      );
    }

    // Per-user rate limit (guests get slightly tighter cap to protect shared free tier)
    const maxPerWindow = user.isGuest ? 8 : 15;
    const rate = checkRateLimit(user.uid, maxPerWindow, 10 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          error: `הגעת למגבלת הבקשות הזמנית. אפשר לנסות שוב בעוד ${Math.ceil(rate.retryAfterSec / 60)} דקות.`,
        },
        { status: 429 }
      );
    }

    const body = (await request.json()) as Partial<RecommendRequestInput>;
    if (!body.moodLabel || !body.moodPromptHint) {
      return NextResponse.json(
        { error: "יש לבחור מצב רוח או סגנון להמלצה." },
        { status: 400 }
      );
    }

    const { recommendations, modelUsed } = await generateRecommendations({
      books: Array.isArray(body.books) ? body.books.slice(0, 200) : [],
      dismissed: Array.isArray(body.dismissed)
        ? body.dismissed.slice(0, 150)
        : [],
      moodLabel: String(body.moodLabel).slice(0, 80),
      moodPromptHint: String(body.moodPromptHint).slice(0, 300),
      customNote:
        typeof body.customNote === "string"
          ? body.customNote.slice(0, 300)
          : "",
    });

    return NextResponse.json({ recommendations, modelUsed });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message === "MISSING_GEMINI_API_KEY") {
      return NextResponse.json(
        {
          error:
            "מפתח ה-Gemini API עדיין לא הוגדר בשרת (GEMINI_API_KEY).",
        },
        { status: 503 }
      );
    }
    console.error("Recommendation API error:", err);
    return NextResponse.json(
      {
        error: "לא הצלחנו ליצור המלצות כרגע. נסה/י שוב בעוד רגע.",
        details: process.env.NODE_ENV === "development" ? message : undefined,
      },
      { status: 500 }
    );
  }
}
