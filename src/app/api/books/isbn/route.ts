import { NextRequest, NextResponse } from "next/server";
import { verifyFirebaseIdToken } from "@/lib/auth-server";
import { lookupBookByBarcode, normalizeBookBarcode } from "@/lib/isbn";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

export const maxDuration = 20;

export async function GET(request: NextRequest) {
  const user = await verifyFirebaseIdToken(
    request.headers.get("authorization")
  );
  if (!user || (!user.isGuest && !user.emailVerified)) {
    return NextResponse.json(
      { found: false, error: "unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const rawCode = request.nextUrl.searchParams.get("isbn") || "";
  const barcode = normalizeBookBarcode(rawCode);
  if (!barcode) {
    return NextResponse.json(
      {
        found: false,
        error:
          "מספר ברקוד לא תקין (יש להזין דאנאקוד ישראלי או ISBN בן 10–13 ספרות).",
      },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const ip = getClientIp(request);
  const uidRate = checkRateLimit(
    `isbn:uid:${user.uid}`,
    user.isGuest ? 20 : 40,
    10 * 60 * 1000
  );
  const ipRate = checkRateLimit(`isbn:ip:${ip}`, 45, 10 * 60 * 1000);
  if (!uidRate.allowed || !ipRate.allowed) {
    const retrySec = Math.max(uidRate.retryAfterSec, ipRate.retryAfterSec);
    return NextResponse.json(
      { found: false, error: "rate_limited" },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(retrySec),
        },
      }
    );
  }

  const libbyLibraryKey =
    request.nextUrl.searchParams.get("libbyLibraryKey")?.trim().slice(0, 40) ||
    null;

  try {
    const result = await lookupBookByBarcode(barcode, libbyLibraryKey);
    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    console.error("ISBN lookup error:", err);
    return NextResponse.json(
      { found: false, isbn: barcode.code, error: "lookup_failed" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
