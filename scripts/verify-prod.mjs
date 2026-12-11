#!/usr/bin/env node
/**
 * BookMate Production Regression Gate (`npm run verify:prod`)
 *
 * Verifies ALL critical live production flows on https://bookmate-il.vercel.app:
 *  1. Home page HTTP 200 + security/camera/analytics headers
 *  2. POST /api/recommend (32 rated books + custom genre "מדע בדיוני")
 *  3. POST /api/recommend (32 rated books + default mood "סוחף ומרתק")
 *  4. GET /api/books/metadata (Hebrew-only pages: 277, 336, null + Booknet covers)
 *  5. GET /api/books/isbn (Israeli Danacode exact match + garbage rejection + invalid 400)
 *  6. GET /api/books/search (Hebrew autocomplete results)
 *
 * Always creates & deletes its temporary anonymous Firebase user in `finally`.
 * Exits with code 1 if ANY check fails.
 */

import fs from "node:fs";
import path from "node:path";

const BASE_URL = (process.env.BOOKMATE_BASE_URL || "https://bookmate-il.vercel.app").replace(/\/$/, "");

function loadFirebaseApiKey() {
  if (process.env.NEXT_PUBLIC_FIREBASE_API_KEY) {
    return process.env.NEXT_PUBLIC_FIREBASE_API_KEY.trim();
  }
  const envPath = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) {
    throw new Error("Missing NEXT_PUBLIC_FIREBASE_API_KEY (not in env or .env.local)");
  }
  const envText = fs.readFileSync(envPath, "utf8");
  const match = envText.match(/^NEXT_PUBLIC_FIREBASE_API_KEY=(.+)$/m);
  if (!match) {
    throw new Error("NEXT_PUBLIC_FIREBASE_API_KEY not found in .env.local");
  }
  return match[1].trim().replace(/^["']|["']$/g, "");
}

const SAMPLE_32_BOOKS = Array.from({ length: 32 }, (_, i) => ({
  title: `ספר לדוגמה ${i + 1}`,
  author: `מחבר ${i + 1}`,
  genre: i % 2 === 0 ? "פרוזה ודרמה" : "מתח ומסתורין",
  rating: i < 15 ? 9 : 8,
  status: "read",
  notes: "ספר מעולה עם קצב טוב ודמויות עמוקות",
}));

async function main() {
  const firebaseApiKey = loadFirebaseApiKey();
  const checks = [];
  const record = (name, ok, detail) => {
    checks.push({ name, ok, detail });
    console.log(`${ok ? "PASS" : "FAIL"} | ${name} | ${detail}`);
  };

  // 1. Home page + security headers
  const homeRes = await fetch(BASE_URL);
  const csp = homeRes.headers.get("content-security-policy") || "";
  const perm = homeRes.headers.get("permissions-policy") || "";
  record(
    "Home & Security Headers",
    homeRes.status === 200 &&
      perm.includes("camera=(self)") &&
      csp.includes("va.vercel-scripts.com"),
    `status=${homeRes.status}, camera=(self)=${perm.includes("camera=(self)")}, analyticsCsp=${csp.includes("va.vercel-scripts.com")}`
  );

  // Sign in temporary anonymous Firebase user
  const signUpRes = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${encodeURIComponent(firebaseApiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ returnSecureToken: true }),
    }
  );
  if (!signUpRes.ok) {
    throw new Error(`Failed to create temp anonymous user: HTTP ${signUpRes.status}`);
  }
  const { idToken } = await signUpRes.json();

  try {
    // 2. POST /api/recommend — 32 books + custom genre ("מדע בדיוני")
    {
      const t0 = Date.now();
      const res = await fetch(`${BASE_URL}/api/recommend`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          books: SAMPLE_32_BOOKS,
          dismissed: [],
          moodLabel: "סוחף ומרתק",
          moodPromptHint: "ספר שאי אפשר להניח מהיד",
          customNote: "מדע בדיוני",
          mode: "discover",
          libbyLibraryKey: "telaviv",
        }),
      });
      const data = await res.json();
      const recs = data.recommendations || [];
      const sciFiCount = recs.filter((r) => r.genre === "מדע בדיוני ופנטזיה").length;
      record(
        "AI Recommend (32 books + Sci-Fi customNote)",
        res.status === 200 && recs.length >= 4 && sciFiCount === recs.length,
        `status=${res.status}, ms=${Date.now() - t0}, model=${data.modelUsed || "none"}, onGenre=${sciFiCount}/${recs.length}`
      );
    }

    // 3. POST /api/recommend — 32 books + default mood
    {
      const t0 = Date.now();
      const res = await fetch(`${BASE_URL}/api/recommend`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          books: SAMPLE_32_BOOKS,
          dismissed: [],
          moodLabel: "סוחף ומרתק",
          moodPromptHint: "ספר שאי אפשר להניח מהיד",
          customNote: "",
          mode: "discover",
          libbyLibraryKey: "telaviv",
        }),
      });
      const data = await res.json();
      const recs = data.recommendations || [];
      record(
        "AI Recommend (32 books + default mood)",
        res.status === 200 && recs.length >= 4,
        `status=${res.status}, ms=${Date.now() - t0}, model=${data.modelUsed || "none"}, count=${recs.length}`
      );
    }

    // 4. GET /api/books/metadata — Hebrew-only page counts + Booknet covers
    for (const [title, author, expectedPages] of [
      ["מוקף באידיוטים", "תומס אריקסון", 277],
      ["המטופלת השקטה", "אלכס מיכאלידס", 336],
      ["עוזרת הבית 1", "פרידה מקפדן", null],
    ]) {
      const url = new URL(`${BASE_URL}/api/books/metadata`);
      url.searchParams.set("title", title);
      url.searchParams.set("author", author);
      const res = await fetch(url.toString(), {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = await res.json();
      const coverOk = typeof data.coverUrl === "string" && data.coverUrl.includes("cdn.booknet.co.il");
      record(
        `Metadata (${title})`,
        res.status === 200 && (data.pages ?? null) === expectedPages && coverOk,
        `status=${res.status}, pages=${data.pages ?? null} (expected ${expectedPages}), booknetCover=${coverOk}`
      );
    }

    // 5. GET /api/books/isbn — Israeli Danacode exact match + garbage rejection + invalid 400
    {
      const validRes = await fetch(`${BASE_URL}/api/books/isbn?isbn=0036200060278`, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const validData = await validRes.json();
      record(
        "Danacode Exact Match (0036200060278)",
        validRes.status === 200 && validData.found === true && validData.pages === 336,
        `status=${validRes.status}, title=${validData.title}, pages=${validData.pages}`
      );

      const fuzzyRes = await fetch(`${BASE_URL}/api/books/isbn?isbn=0012345678901`, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const fuzzyData = await fuzzyRes.json();
      record(
        "Danacode Garbage Rejection (0012345678901)",
        fuzzyRes.status === 200 && fuzzyData.found === false,
        `status=${fuzzyRes.status}, found=${fuzzyData.found}`
      );

      const badRes = await fetch(`${BASE_URL}/api/books/isbn?isbn=12345`, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      record(
        "Invalid Barcode 400 (12345)",
        badRes.status === 400,
        `status=${badRes.status}`
      );
    }

    // 6. GET /api/books/search — Hebrew autocomplete
    {
      const res = await fetch(
        `${BASE_URL}/api/books/search?q=${encodeURIComponent("שלוש קומות")}`,
        { headers: { Authorization: `Bearer ${idToken}` } }
      );
      const data = await res.json();
      const count = Array.isArray(data.results) ? data.results.length : 0;
      record(
        "Hebrew Search (שלוש קומות)",
        res.status === 200 && count > 0,
        `status=${res.status}, results=${count}`
      );
    }
  } finally {
    await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:delete?key=${encodeURIComponent(firebaseApiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
      }
    ).catch(() => {});
  }

  const failed = checks.filter((c) => !c.ok);
  console.log(`\nSummary: ${checks.length - failed.length}/${checks.length} checks passed.`);
  if (failed.length > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Production regression gate crashed:", err);
  process.exit(1);
});
