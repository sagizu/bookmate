import { NextRequest, NextResponse } from "next/server";
import { verifyFirebaseIdToken } from "@/lib/auth-server";
import {
  generateRecommendations,
  type RecommendRequestInput,
} from "@/lib/gemini";

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    const user = await verifyFirebaseIdToken(
      request.headers.get("authorization")
    );
    if (!user || !user.emailVerified) {
      return NextResponse.json(
        { error: "יש להתחבר מחדש כדי לקבל המלצות AI." },
        { status: 401 }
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
      moodLabel: body.moodLabel,
      moodPromptHint: body.moodPromptHint,
      customNote: typeof body.customNote === "string" ? body.customNote.slice(0, 300) : "",
    });

    return NextResponse.json({ recommendations, modelUsed });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message === "MISSING_GEMINI_API_KEY") {
      return NextResponse.json(
        {
          error:
            "מפתח ה-Gemini API עדיין לא הוגדר בשרת (GEMINI_API_KEY). יש להוסיף אותו בהגדרות Vercel.",
        },
        { status: 503 }
      );
    }
    console.error("Recommendation API error:", err);
    return NextResponse.json(
      {
        error:
          "לא הצלחנו ליצור המלצות כרגע. נסי שוב בעוד רגע.",
        details: process.env.NODE_ENV === "development" ? message : undefined,
      },
      { status: 500 }
    );
  }
}
