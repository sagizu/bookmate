import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import {
  buildDefaultEvritAvailability,
  buildEvritSearchUrl,
  buildGoodreadsUrl,
  findBestBookCover,
  mapGenreTextToCanonical,
  normalizeHebrew,
  verifyLibbyBook,
} from "@/lib/catalogs";
import {
  isBookAlreadyInLibrary,
  normalizeSeriesName,
  parseNumberedHebrewTitle,
  sanitizeLibbyLibraryKey,
} from "@/lib/book-urls";
import {
  BOOK_GENRES,
  type EvritAvailability,
  type RecommendMode,
  type RecommendationItem,
} from "@/types/book";

export interface LibraryBookInput {
  title: string;
  author: string;
  englishTitle?: string | null;
  genre?: string | null;
  pages?: number | null;
  seriesName?: string | null;
  seriesOrder?: number | null;
  rating: number | null;
  status: "read" | "reading" | "want_to_read" | "dnf";
  notes?: string;
  finishedAt?: string | null;
}

export interface RecommendRequestInput {
  books: LibraryBookInput[];
  dismissed: Array<{ title: string; author: string }>;
  excludeSession?: string[];
  moodLabel: string;
  moodPromptHint: string;
  customNote?: string;
  mode?: RecommendMode;
  libbyLibraryKey?: string | null;
}

interface RawCandidate {
  title: string;
  author: string;
  originalLanguage?: string;
  hasOfficialEnglishEdition?: boolean;
  englishTitle?: string;
  englishAuthor?: string;
  seriesName?: string;
  seriesOrder?: number;
  estimatedPages?: number;
  vibeTags?: string[];
  genre: string;
  shortSynopsis: string;
  reason: string;
  basedOn: string[];
}

export function getModelCandidates(customOrder?: string[]): string[] {
  const configured = process.env.GEMINI_MODEL?.trim();
  const base = customOrder
    ? [configured, ...customOrder]
    : [
        configured,
        "gemini-3-flash-preview",
        "gemini-3.5-flash-lite",
        "gemini-3.1-flash-lite",
      ];
  return [...new Set(base.filter((m): m is string => Boolean(m)))];
}

/**
 * Detect if the user's customNote explicitly requests a specific canonical genre
 * (ignoring negated phrases like "בלי רומנטיקה" / "ללא מתח").
 */
export function detectRequestedGenre(customNote?: string | null): string | null {
  const raw = (customNote || "").trim();
  if (!raw) return null;
  // Strip negated clauses ("בלי ...", "ללא ...", "לא ...") up to punctuation or conjunctions ("אבל", "אך", "עם", "רק")
  const positive = raw
    .replace(
      /(?:^|[\s,;.])(?:בלי|ללא|לא|מבלי)\s+(?:(?!(?:אבל|אך|עם|ורק|רק)(?:\s|$))[^,.;])+/g,
      " "
    )
    .toLowerCase();

  if (/(?:מדע בדיוני|מד"ב|מד״ב|פנטזיה|דיסטופיה|sci-?fi|fantasy)/.test(positive)) {
    return "מדע בדיוני ופנטזיה";
  }
  if (/(?:מתח|מסתורין|בילוש|בלשי|thriller|mystery|crime)/.test(positive)) {
    return "מתח ומסתורין";
  }
  if (/(?:רומנטי|אהבה|רומנטיקה|romance)/.test(positive)) {
    return "רומן רומנטי";
  }
  // Distinguish non-fiction history ("ספר היסטוריה", "היסטוריה") from historical fiction ("רומן היסטורי")
  if (/(?:רומן היסטורי|סיפורת היסטורית|מלחמת העולם|שואה|historical fiction|historical novel)/.test(positive)) {
    return "רומן היסטורי";
  }
  if (/(?:ספר היסטוריה|ספרי היסטוריה|היסטוריה(?:\s|$))/.test(positive)) {
    return "עיון ופסיכולוגיה";
  }
  if (/(?:היסטורי|historical)/.test(positive)) {
    return "רומן היסטורי";
  }
  if (/(?:ביוגרפי|אוטוביוגרפי|זיכרונות|ממואר|biography|memoir)/.test(positive)) {
    return "ביוגרפיה וזיכרונות";
  }
  if (/(?:עיון|פסיכולוגיה|עסקים|כלכלה|פילוסופיה|מדע פופולרי|התפתחות אישית|non-?fiction)/.test(positive)) {
    return "עיון ופסיכולוגיה";
  }
  if (/(?:הומור|קומדיה|מצחיק|קליל|humor|comedy)/.test(positive)) {
    return "הומור וקליל";
  }
  if (/(?:נוער|ילדים|young adult|\bya\b)/.test(positive)) {
    return "נוער וילדים";
  }
  if (/(?:פרוזה|דרמה|ספרות יפה)/.test(positive)) {
    return "פרוזה ודרמה";
  }
  return null;
}

function withAttemptTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return promise;
  let timer: ReturnType<typeof setTimeout> | undefined;
  return new Promise<T>((resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Gemini request timeout after ${timeoutMs}ms`));
    }, timeoutMs);
    promise.then(
      (val) => {
        if (timer) clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        if (timer) clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export async function generateWithFallback<T>(
  ai: GoogleGenAI,
  runner: (model: string) => Promise<T>,
  customOrder?: string[],
  timeoutMs = 20_000,
  totalBudgetMs?: number
): Promise<{ result: T; modelUsed: string }> {
  const models = getModelCandidates(customOrder);
  const deadline =
    typeof totalBudgetMs === "number" && totalBudgetMs > 0
      ? Date.now() + totalBudgetMs
      : null;
  let lastError: unknown = null;

  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    const remainingModels = models.length - i;
    let attemptTimeout = timeoutMs;
    if (deadline !== null) {
      const remaining = deadline - Date.now();
      if (remaining <= 0 || (lastError !== null && remaining < 1_000)) {
        break;
      }
      // Guarantee that remaining fallback models are never starved to < 10s
      const reservedForRest =
        remainingModels > 1 ? Math.min(10_000 * (remainingModels - 1), remaining * 0.55) : 0;
      const maxForThisAttempt = Math.max(1_000, Math.floor(remaining - reservedForRest));
      attemptTimeout = Math.min(timeoutMs, remaining, maxForThisAttempt);
    }

    try {
      const result = await withAttemptTimeout(runner(model), attemptTimeout);
      return { result, modelUsed: model };
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const retryable =
        msg.includes("404") ||
        msg.includes("not found") ||
        msg.includes("NOT_FOUND") ||
        msg.includes("429") ||
        msg.includes("RESOURCE_EXHAUSTED") ||
        msg.includes("503") ||
        msg.includes("UNAVAILABLE") ||
        msg.includes("timeout") ||
        msg.includes("aborted") ||
        msg.includes("unsupported");
      if (!retryable) {
        throw err;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Failed to get response from Gemini models");
}

/**
 * Only avoid an author if they have at least one disliked (<=5) or DNF book
 * AND no liked/loved books (>=7) — preventing a single miss from blocking a favorite author.
 */
export function computeAvoidedAuthors(books: LibraryBookInput[]): string[] {
  const authorRatings = new Map<string, { display: string; max: number; min: number }>();
  for (const b of books) {
    const effectiveRating =
      b.status === "dnf" ? (b.rating ?? 2) : b.status === "read" ? b.rating : null;
    if (effectiveRating === null) continue;
    const display = b.author.trim();
    const norm = normalizeHebrew(display);
    if (!norm) continue;
    const entry = authorRatings.get(norm);
    if (!entry) {
      authorRatings.set(norm, {
        display,
        max: effectiveRating,
        min: effectiveRating,
      });
    } else {
      entry.max = Math.max(entry.max, effectiveRating);
      entry.min = Math.min(entry.min, effectiveRating);
    }
  }
  const avoided: string[] = [];
  for (const info of authorRatings.values()) {
    if (info.min <= 5 && info.max <= 5) {
      avoided.push(info.display);
    }
  }
  return avoided;
}

function formatBooksSection(
  label: string,
  books: LibraryBookInput[],
  markRecentTopN = 0
): string {
  if (books.length === 0) return "";
  const lines = books.map((b, idx) => {
    const seriesPart = b.seriesName
      ? ` [סדרה: ${b.seriesName}${b.seriesOrder ? ` #${b.seriesOrder}` : ""}]`
      : "";
    const genrePart = b.genre?.trim() ? ` (${b.genre.trim()})` : "";
    const ratingPart = b.rating ? ` [ציון: ${b.rating}/10]` : "";
    const recentPart =
      markRecentTopN > 0 && idx < markRecentTopN && b.finishedAt
        ? ` [נקרא לאחרונה: ${b.finishedAt}]`
        : "";
    const notePart = b.notes?.trim()
      ? ` — הערה: "${b.notes.trim().slice(0, 220)}"`
      : "";
    return `- "${b.title}" מאת ${b.author || "לא צוין"}${seriesPart}${genrePart}${ratingPart}${recentPart}${notePart}`;
  });
  return `### ${label}:\n${lines.join("\n")}\n`;
}

export interface SeriesContextSummary {
  openLovedSeriesLines: string[];
  blockedSeriesNames: Set<string>;
  readSeriesOrders: Map<string, Set<number>>;
}

/**
 * Deterministic series analysis for series-aware recommendations.
 */
export function buildSeriesContext(books: LibraryBookInput[]): SeriesContextSummary {
  const bySeries = new Map<
    string,
    { displayName: string; author: string; books: LibraryBookInput[] }
  >();
  const readSeriesOrders = new Map<string, Set<number>>();

  for (const b of books) {
    if (!b.seriesName?.trim()) continue;
    const normS = normalizeSeriesName(b.seriesName);
    if (!normS) continue;
    const entry = bySeries.get(normS) || {
      displayName: b.seriesName.trim(),
      author: b.author.trim(),
      books: [],
    };
    entry.books.push(b);
    bySeries.set(normS, entry);

    if (
      (b.status === "read" || b.status === "reading") &&
      typeof b.seriesOrder === "number" &&
      b.seriesOrder >= 1
    ) {
      const set = readSeriesOrders.get(normS) || new Set<number>();
      set.add(b.seriesOrder);
      readSeriesOrders.set(normS, set);
    }
  }

  const openLovedSeriesLines: string[] = [];
  const blockedSeriesNames = new Set<string>();

  for (const [normS, info] of bySeries.entries()) {
    const readInSeries = info.books.filter((b) => b.status === "read");
    const hasDnf = info.books.some((b) => b.status === "dnf");
    const hasDisliked = readInSeries.some(
      (b) => b.rating !== null && b.rating <= 5
    );
    if (hasDnf || hasDisliked) {
      blockedSeriesNames.add(normS);
      continue;
    }

    const ratings = readInSeries
      .map((b) => b.rating)
      .filter((r): r is number => typeof r === "number");
    const maxRating = ratings.length > 0 ? Math.max(...ratings) : 0;
    const avgRating =
      ratings.length > 0
        ? ratings.reduce((a, c) => a + c, 0) / ratings.length
        : 0;

    if (maxRating >= 9 || avgRating >= 8.5) {
      const orderedRead = readInSeries.filter(
        (b): b is LibraryBookInput & { seriesOrder: number } =>
          typeof b.seriesOrder === "number" && b.seriesOrder >= 1
      );
      if (orderedRead.length > 0) {
        const latestRead = orderedRead.reduce((best, cur) =>
          cur.seriesOrder > best.seriesOrder ? cur : best
        );
        // If the most recently read volume dropped to <= 6, stop pushing sequels automatically!
        if (latestRead.rating !== null && latestRead.rating <= 6) {
          continue;
        }
        const maxReadOrder = latestRead.seriesOrder;
        const nextOrder = maxReadOrder + 1;
        const alreadyHaveNext = info.books.some(
          (b) => b.seriesOrder === nextOrder
        );
        if (!alreadyHaveNext) {
          openLovedSeriesLines.push(
            `- סדרת "${info.displayName}" (${info.author || "לא צוין"}): נקרא עד #${maxReadOrder} [ציון ממוצע ${avgRating.toFixed(1)}/10] ← הספר הבא להמשך הוא #${nextOrder} בלבד.`
          );
        }
      }
    }
  }

  return { openLovedSeriesLines, blockedSeriesNames, readSeriesOrders };
}

/**
 * Use Gemini with Google Search Grounding to verify which candidate books exist on e-vrit.co.il
 */
async function verifyBooksOnEvritWithSearch(
  ai: GoogleGenAI,
  model: string,
  candidates: RawCandidate[]
): Promise<Map<string, EvritAvailability>> {
  const resultMap = new Map<string, EvritAvailability>();
  for (const c of candidates) {
    resultMap.set(
      normalizeHebrew(c.title),
      buildDefaultEvritAvailability(c.title, c.author)
    );
  }

  try {
    const listText = candidates
      .map((c, idx) => `${idx + 1}. "${c.title}" מאת ${c.author}`)
      .join("\n");

    const prompt = `בדוק בחיפוש גוגל אילו מהספרים הבאים קיימים למכירה באתר "עברית" (site:e-vrit.co.il).
רשימת הספרים:
${listText}

החזר אך ורק JSON תקין (ללא טקסט נוסף או markdown) בפורמט:
[{"title": "שם הספר בדיוק כמו ברשימה", "foundOnEvrit": true/false}]`;

    const response = await withAttemptTimeout(
      ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
          temperature: 0.1,
        },
      }),
      8_000
    );

    const groundingChunks =
      response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const evritProductChunks = groundingChunks
      .map((chunk) => ({
        uri: chunk.web?.uri || "",
        title: chunk.web?.title || "",
      }))
      .filter((c) => {
        try {
          const parsedUrl = new URL(c.uri);
          return (
            parsedUrl.protocol === "https:" &&
            (parsedUrl.hostname === "e-vrit.co.il" ||
              parsedUrl.hostname === "www.e-vrit.co.il") &&
            parsedUrl.pathname.startsWith("/product/")
          );
        } catch {
          return false;
        }
      });

    const rawText = (response.text || "").trim();
    const jsonMatch = rawText.match(/\[[\s\S]*\]/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]) as Array<{
        title?: string;
        foundOnEvrit?: boolean;
      }>;
      for (const item of parsed) {
        if (!item.title) continue;
        const norm = normalizeHebrew(item.title);
        const existing = resultMap.get(norm);
        if (existing && item.foundOnEvrit) {
          const matchedChunk = evritProductChunks.find((ch) => {
            const normChunkTitle = normalizeHebrew(ch.title);
            return (
              normChunkTitle.includes(norm) ||
              norm
                .split(" ")
                .filter((w) => w.length > 2)
                .every((w) => normChunkTitle.includes(w))
            );
          });
          resultMap.set(norm, {
            verified: true,
            directUrl: matchedChunk?.uri || null,
            searchUrl: existing.searchUrl,
          });
        }
      }
    }
  } catch {
    // Graceful fallback
  }

  return resultMap;
}

export async function generateRecommendations(
  input: RecommendRequestInput
): Promise<{ recommendations: RecommendationItem[]; modelUsed: string }> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("MISSING_GEMINI_API_KEY");
  }

  const ai = new GoogleGenAI({ apiKey });

  const readBooks = input.books.filter((b) => b.status === "read");
  const loved = readBooks
    .filter((b) => (b.rating ?? 0) >= 9)
    .sort((a, b) => (b.finishedAt || "").localeCompare(a.finishedAt || ""));
  const liked = readBooks
    .filter((b) => (b.rating ?? 0) >= 7 && (b.rating ?? 0) <= 8)
    .sort((a, b) => (b.finishedAt || "").localeCompare(a.finishedAt || ""));
  const neutral = readBooks.filter((b) => (b.rating ?? 0) === 6);
  const disliked = readBooks.filter((b) => b.rating !== null && b.rating <= 5);
  const dnfBooks = input.books.filter((b) => b.status === "dnf");
  const unratedRead = readBooks.filter((b) => b.rating === null);
  const currentlyReading = input.books.filter((b) => b.status === "reading");
  const wantToRead = input.books.filter((b) => b.status === "want_to_read");

  // Synthesize high-signal taste summary (favorite genres + disliked authors)
  const favGenres = [
    ...new Set(
      [...loved, ...liked]
        .map((b) => b.genre?.trim())
        .filter((g): g is string => Boolean(g))
    ),
  ];
  const avoidedAuthors = computeAvoidedAuthors(input.books);
  const avoidedAuthorsNorm = new Set(
    avoidedAuthors.map((a) => normalizeHebrew(a)).filter(Boolean)
  );

  const seriesCtx = buildSeriesContext(input.books);

  const sessionExcluded = (input.excludeSession || [])
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 40);

  const excludeTitles = [
    ...input.books.map((b) => `${b.title} (${b.author})`),
    ...input.dismissed.map((d) => `${d.title} (${d.author})`),
    ...sessionExcluded,
  ];

  const libbyLibraryKey = sanitizeLibbyLibraryKey(input.libbyLibraryKey);
  const isTbrMode = input.mode === "tbr" && wantToRead.length > 0;

  // Keep prompt lean & fast even for power readers with 100-200 books
  const tasteProfile = [
    favGenres.length > 0
      ? `### ז'אנרים מועדפים (מציונים 7-10): ${favGenres.join(", ")}\n`
      : "",
    avoidedAuthors.length > 0
      ? `### סופרים להימנע מהם (דורגו 1-5): ${avoidedAuthors.join(", ")}\n`
      : "",
    !isTbrMode && seriesCtx.openLovedSeriesLines.length > 0
      ? `### סדרות אהובות פתוחות להמשך ישיר (שלב 1-2 לכל היותר אם מתאים למצב הרוח ויצא בעברית):\n${seriesCtx.openLovedSeriesLines.join("\n")}\n`
      : "",
    formatBooksSection(
      "אהובים מאוד (ציון 9-10 — מסודרים מהאחרון שנקרא)",
      loved.slice(0, 18),
      3
    ),
    formatBooksSection("אהובים (ציון 7-8)", liked.slice(0, 12)),
    formatBooksSection("אהובים במידה בינונית (ציון 6)", neutral.slice(0, 8)),
    formatBooksSection(
      "פחות התחברתי (ציון 1-5 — להימנע מהסגנון הזה!)",
      disliked.slice(0, 15)
    ),
    formatBooksSection(
      "נטשתי באמצע (לא סיימתי — להימנע מהסגנון ומהסדרה!)",
      dnfBooks.slice(0, 15)
    ),
    formatBooksSection("נקרא ללא ציון", unratedRead.slice(0, 10)),
    formatBooksSection("בקריאה כרגע", currentlyReading.slice(0, 10)),
    !isTbrMode
      ? formatBooksSection(
          "כבר ברשימת 'רוצה לקרוא' (אין להמליץ עליהם שוב, אך משקפים כיוונים מסקרנים עכשיו)",
          wantToRead.slice(0, 20)
        )
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  const hasLibrary = input.books.length > 0;

  const cleanCustomNote = (input.customNote || "").trim();
  const requestedGenre = !isTbrMode ? detectRequestedGenre(cleanCustomNote) : null;

  const systemPrompt = isTbrMode
    ? `אתה אוצר ספרות אישי ("תולעת ספרים") שעוזר לבחור את הספר הבא מתוך רשימת "רוצה לקרוא" הקיימת של הקורא/ת!
המטרה שלך: לבחור אך ורק מתוך רשימת "רוצה לקרוא" שסופקה את 4 הספרים המתאימים ביותר למצב הרוח המבוקש ולטעם האישי (מדורגים מההתאמה הגבוהה ביותר #1 ומטה).

כללי ברזל:
1. אסור בתכלית האיסור להמציא או להציע ספר שלא מופיע במפורש ברשימת "רוצה לקרוא" שסופקה! החזר את שם הספר ושם המחבר בדיוק כפי שהם מופיעים ברשימה.
2. אם צוינה "בקשה מפורשת" של הקורא/ת — היא בעדיפות עליונה מעל מצב הרוח הכללי!
3. כתוב לכל ספר נימוק אישי משכנע (2 משפטים בעברית, בניסוח ניטרלי מגדרית) למה כדאי לשלוף דווקא אותו מהרשימה עכשיו על סמך הטעם ומצב הרוח.
4. הוסף 2-3 תגיות אווירה קצרות בעברית (vibeTags, 1-2 מילים כ"א, למשל: "קצב מהיר", "טוויסט בסוף", "מרגש", "הומור חד", "קצר וקולע") והערכת עמודים (estimatedPages).
5. בחר genre מתוך: ${BOOK_GENRES.join(" | ")}.`
    : `אתה אוצר ספרות מומחה ("תולעת ספרים") לשוק הספרים העברי בישראל, שמכיר לעומק את הקטלוג של אפליקציית "עברית" (e-vrit.co.il) ושל "ליבי" (הספרייה הדיגיטלית הישראלית).
המטרה שלך: להמליץ על 8 ספרים אמיתיים שפורסמו **בעברית בישראל** (מקור או תרגום מוכר ורשמי לעברית) ומתאימים במדויק לבקשה ולטעם האישי.

כללי ברזל:
1. עדיפות עליונה לבקשה המפורשת: אם הקורא/ת כתב/ה בקשה מפורשת (במיוחד ז'אנר ספציפי, נושא או מגבלה) — כל 8 הספרים חייבים לענות עליה ב-100%, גם אם היא שונה מהז'אנרים ההיסטוריים בספרייה או ממצב הרוח הכללי!
2. אך ורק ספרים אמיתיים שיצאו לאור בעברית בישראל. לעולם אל תמציא שמות תרגום בעברית לספר שלא תורגם רשמית.
3. אסור להמליץ על שום ספר שמופיע ברשימת החסימה (כולל שמות עם/בלי מספר כרך כמו "עוזרת הבית" / "עוזרת הבית 1"), ואסור להמליץ על סופרים או סדרות שקיבלו ציון 1-5 בלבד.
4. חוקי סדרות (חובה!): לעולם אל תמליץ על ספר #2 ומעלה בסדרה אלא אם הספר הקודם בסדרה (N-1) כבר נקרא. בסדרה חדשה שטרם הותחלה — מותר להמליץ אך ורק על ספר #1.
5. גיוון ואנטי-קלישאות: לכל היותר ספר אחד מכל סופר/ת. שלב ספרים מוכרים ואהובים לצד פנינים ספרותיות פחות נדושות (ואם נבחר "מקור ישראלי" — כל 8 הספרים חייבים להיכתב במקור בעברית ע"י סופרים ישראלים).
6. נתח לעומק את ההערות האישיות — הן משקפות בדיוק מה הקורא/ת אוהב/ת או דוחה (קצב, סגנון, סופים, רגישויות).
7. לכל ספר, כתוב נימוק אישי מדויק בעברית (2 משפטים, בניסוח ניטרלי מגדרית שמתאים גם לגבר וגם לאישה) שמסביר למה הספר מתאים, וצרף 2-3 תגיות אווירה קצרות (vibeTags) והערכת עמודים (estimatedPages).
8. כתוב את שם הספר ושם המחבר בעברית מדויקת (בלי להוסיף שם באנגלית בסוגריים). בחר את genre אך ורק מתוך: ${BOOK_GENRES.join(" | ")}.`;

  const userPrompt = isTbrMode
    ? `${hasLibrary ? `פרופיל הטעם האישי:\n${tasteProfile}\n` : ""}
### רשימת "רוצה לקרוא" (בחר אך ורק מתוך הספרים הבאים!):
${wantToRead
  .slice(0, 60)
  .map(
    (b, i) =>
      `${i + 1}. "${b.title}" מאת ${b.author || "לא צוין"}${b.genre ? ` (${b.genre})` : ""}${b.pages ? ` [${b.pages} עמ׳]` : ""}${b.seriesName ? ` [סדרה: ${b.seriesName}${b.seriesOrder ? ` #${b.seriesOrder}` : ""}]` : ""}${b.notes?.trim() ? ` — הערה: "${b.notes.trim().slice(0, 140)}"` : ""}`
  )
  .join("\n")}

${cleanCustomNote ? `### בקשה מפורשת של הקורא/ת (עדיפות עליונה!):\n- "${cleanCustomNote}"\n\n` : ""}### מצב הרוח המבוקש עכשיו:
- סגנון נבחר: ${input.moodLabel} (${input.moodPromptHint})
${sessionExcluded.length > 0 && wantToRead.length > 4 ? `- העדף ספרים אחרים מאלה שכבר הוצגו הרגע: ${sessionExcluded.join(", ")}` : ""}

בחר את ${Math.min(4, wantToRead.length)} הספרים הכי מתאימים מתוך רשימת "רוצה לקרוא" שלמעלה, מדורגים מ-#1 ומטה.`
    : `${
        hasLibrary
          ? `הנה פרופיל הקריאה האישי:\n${tasteProfile}`
          : "הספרייה עדיין ריקה, אז המלץ על 8 ספרים מעולים, אהובים ומגוונים בעברית שמתאימים בדיוק לבקשה ולסגנון המבוקש."
      }

${
  cleanCustomNote
    ? `### בקשה מפורשת של הקורא/ת (עדיפות עליונה #1 — חובה למלא ב-100%!):
- הקורא/ת ביקש/ה במפורש: "${cleanCustomNote}"${
        requestedGenre
          ? `\n- הז'אנר המבוקש במפורש הוא "${requestedGenre}" — כל 8 ההמלצות חייבות להשתייך לז'אנר "${requestedGenre}" (ולסמן genre: "${requestedGenre}")!`
          : ""
      }
- הבקשה הזו גוברת על הז'אנרים ההיסטוריים שבספרייה ועל מצב הרוח הכללי!

`
    : ""
}### הסגנון / מצב הרוח המבוקש עכשיו:
- סגנון נבחר: ${input.moodLabel} (${input.moodPromptHint})

### רשימת חסימה (אסור להמליץ על אף אחד מהספרים הבאים):
${excludeTitles.length > 0 ? excludeTitles.map((t) => `- ${t}`).join("\n") : "אין עדיין"}

המלץ על 8 ספרים מעולים בעברית בלבד, מדורגים מההתאמה הגבוהה ביותר (#1) ומטה.`;

  const { result: genRes, modelUsed } = await generateWithFallback(
    ai,
    (model) =>
      ai.models.generateContent({
        model,
        contents: userPrompt,
        config: {
          systemInstruction: systemPrompt,
          temperature: isTbrMode ? 0.35 : 0.65,
          responseMimeType: "application/json",
          ...(!model.includes("lite")
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } }
            : {}),
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING, description: "שם הספר המדויק בעברית" },
                author: { type: Type.STRING, description: "שם המחבר בעברית" },
                originalLanguage: {
                  type: Type.STRING,
                  description: 'שפת המקור של הספר: "he" / "en" / "other"',
                },
                hasOfficialEnglishEdition: {
                  type: Type.BOOLEAN,
                  description:
                    "true רק אם הספר יצא רשמית באנגלית (מקור אנגלי או תרגום אנגלי רשמי). לעולם אל תמציא תרגום מילולי!",
                },
                englishTitle: {
                  type: Type.STRING,
                  description:
                    'השם הרשמי באנגלית, או "" אם hasOfficialEnglishEdition=false',
                },
                englishAuthor: {
                  type: Type.STRING,
                  description: "שם המחבר באנגלית (או מחרוזת ריקה)",
                },
                seriesName: {
                  type: Type.STRING,
                  description: "שם הסדרה בעברית אם הספר חלק מסדרה, אחרת מחרוזת ריקה",
                },
                seriesOrder: {
                  type: Type.INTEGER,
                  description: "מספר הכרך בסדרה (1, 2, 3...) או 0 אם ספר בודד",
                },
                estimatedPages: {
                  type: Type.INTEGER,
                  description: "הערכת מספר עמודים במהדורה העברית (שלם 50..1500, או 0 אם לא ידוע)",
                },
                vibeTags: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description:
                    '2-3 תגיות אווירה קצרות בעברית (1-2 מילים כ"א), למשל: ["קצב מהיר", "טוויסט בסוף"]',
                },
                genre: { type: Type.STRING, description: "ז'אנר מתוך הרשימה" },
                shortSynopsis: {
                  type: Type.STRING,
                  description: "תקציר קצר ומסקרן בעברית (1-2 משפטים, ללא ספוילרים)",
                },
                reason: {
                  type: Type.STRING,
                  description:
                    "למה הספר מתאים ספציפית על בסיס הדירוגים וההערות (בניסוח ניטרלי מגדרית)",
                },
                basedOn: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description:
                    "1-2 שמות ספרים מהספרייה שההמלצה נשענת עליהם (או מערך ריק אם הספרייה ריקה)",
                },
              },
              required: [
                "title",
                "author",
                "originalLanguage",
                "hasOfficialEnglishEdition",
                "estimatedPages",
                "vibeTags",
                "genre",
                "shortSynopsis",
                "reason",
                "basedOn",
              ],
            },
          },
        },
      }),
    undefined,
    18_000,
    40_000
  );

  const rawText = genRes.text || "[]";
  let candidates: RawCandidate[] = [];
  try {
    candidates = JSON.parse(rawText) as RawCandidate[];
  } catch {
    const match = rawText.match(/\[[\s\S]*\]/);
    candidates = match ? (JSON.parse(match[0]) as RawCandidate[]) : [];
  }

  // Build strict exclusion sets (library, dismissed, and session-seen titles!)
  const excludedNorm = new Set<string>();
  for (const t of [
    ...input.books.map((b) => b.title),
    ...input.dismissed.map((d) => d.title),
    ...sessionExcluded,
  ]) {
    excludedNorm.add(normalizeHebrew(t));
    const parsed = parseNumberedHebrewTitle(t);
    if (parsed.orderHint === 1) {
      excludedNorm.add(normalizeHebrew(parsed.baseTitle));
    }
  }

  const libraryForDedup = input.books.map((b) => ({
    title: b.title,
    englishTitle: b.englishTitle ?? null,
    seriesName: b.seriesName ?? null,
    seriesOrder: b.seriesOrder ?? null,
  }));

  const isIsraeliOriginalMood =
    input.moodLabel.includes("מקור ישראלי") ||
    input.moodPromptHint.includes("ספרות מקור ישראלית בלבד");

  const seenTitles = new Set<string>();
  const seenAuthors = new Set<string>();

  const tbrNormalized = new Set(
    wantToRead.map((b) => normalizeHebrew(b.title)).filter(Boolean)
  );

  // Reject non-Hebrew script hallucinations (Arabic/Cyrillic characters inside Hebrew titles/authors)
  const FOREIGN_SCRIPT_HALLUCINATION_RE = /[\u0600-\u06FF\u0400-\u04FF]/;

  const filteredCandidates = candidates.filter((c) => {
    if (!c?.title?.trim()) return false;
    if (
      FOREIGN_SCRIPT_HALLUCINATION_RE.test(c.title) ||
      FOREIGN_SCRIPT_HALLUCINATION_RE.test(c.author || "")
    ) {
      return false;
    }
    const normTitle = normalizeHebrew(c.title);
    if (seenTitles.has(normTitle)) return false;

    if (isTbrMode) {
      // Strictly keep only books that are actually in the user's want_to_read list!
      const matchesTbr =
        tbrNormalized.has(normTitle) ||
        wantToRead.some((b) => {
          const nb = normalizeHebrew(b.title);
          return nb && (nb.includes(normTitle) || normTitle.includes(nb));
        });
      if (!matchesTbr) return false;
      seenTitles.add(normTitle);
      return true;
    }

    if (
      isIsraeliOriginalMood &&
      c.originalLanguage?.toLowerCase() !== "he"
    ) {
      return false;
    }
    const baseNorm = normalizeHebrew(parseNumberedHebrewTitle(c.title).baseTitle);
    const normAuthor = normalizeHebrew(c.author || "");
    const cleanSeriesName = c.seriesName?.trim() || null;
    const order =
      typeof c.seriesOrder === "number" && c.seriesOrder >= 1
        ? Math.round(c.seriesOrder)
        : null;

    if (
      excludedNorm.has(normTitle) ||
      (excludedNorm.has(baseNorm) && (!order || order === 1))
    ) {
      return false;
    }

    // Full symmetric dedup against library (Hebrew title, English title, and (seriesName, seriesOrder))
    if (
      isBookAlreadyInLibrary(
        {
          title: c.title,
          englishTitle: c.englishTitle?.trim() || null,
          seriesName: cleanSeriesName,
          seriesOrder: order,
        },
        libraryForDedup
      )
    ) {
      return false;
    }

    // Enforce avoided authors (those rated <= 5 with no liked books) and max 1 per author
    if (normAuthor && (seenAuthors.has(normAuthor) || avoidedAuthorsNorm.has(normAuthor))) {
      return false;
    }

    // Enforce series rules in TypeScript using normalized series names!
    const normSeries = cleanSeriesName ? normalizeSeriesName(cleanSeriesName) : "";

    if (normSeries && seriesCtx.blockedSeriesNames.has(normSeries)) {
      return false;
    }
    if (normSeries && order && order > 1) {
      const readOrders = seriesCtx.readSeriesOrders.get(normSeries);
      if (!readOrders || !readOrders.has(order - 1)) {
        return false; // Never recommend Book #2+ if N-1 wasn't read!
      }
    }

    seenTitles.add(normTitle);
    if (normAuthor) seenAuthors.add(normAuthor);
    return true;
  });

  // When the user explicitly requested a genre in customNote, enforce it when enough on-genre matches exist
  const finalCandidates =
    requestedGenre &&
    filteredCandidates.filter(
      (c) => mapGenreTextToCanonical(c.genre) === requestedGenre
    ).length >= 3
      ? filteredCandidates.filter(
          (c) => mapGenreTextToCanonical(c.genre) === requestedGenre
        )
      : filteredCandidates;

  // Verify Libby live in parallel using the user's configured library key!
  const useSearchGrounding =
    process.env.ENABLE_GEMINI_SEARCH_GROUNDING === "true";

  const [libbyResults, evritMap] = await Promise.all([
    Promise.all(
      finalCandidates.map((c) =>
        verifyLibbyBook(c.title, c.author, libbyLibraryKey)
      )
    ),
    useSearchGrounding
      ? verifyBooksOnEvritWithSearch(ai, modelUsed, finalCandidates)
      : Promise.resolve(new Map<string, EvritAvailability>()),
  ]);

  const enriched: RecommendationItem[] = finalCandidates.map((c, idx) => {
    const libby = libbyResults[idx];
    const evrit =
      evritMap.get(normalizeHebrew(c.title)) || {
        verified: false,
        directUrl: null,
        searchUrl: buildEvritSearchUrl(c.title, c.author),
      };

    const isHebrewWithoutEnglish =
      c.originalLanguage?.toLowerCase() === "he" &&
      c.hasOfficialEnglishEdition === false;
    const cleanEnTitle = isHebrewWithoutEnglish
      ? null
      : c.englishTitle?.trim() || null;
    const cleanEnAuthor =
      cleanEnTitle && c.englishAuthor?.trim() ? c.englishAuthor.trim() : null;
    const cleanSeriesName = c.seriesName?.trim() || null;
    const cleanSeriesOrder =
      cleanSeriesName &&
      typeof c.seriesOrder === "number" &&
      c.seriesOrder >= 1 &&
      c.seriesOrder <= 100
        ? Math.round(c.seriesOrder)
        : null;
    const estimatedPages =
      typeof c.estimatedPages === "number" &&
      Number.isFinite(c.estimatedPages) &&
      c.estimatedPages >= 40 &&
      c.estimatedPages <= 2500
        ? Math.round(c.estimatedPages)
        : null;
    const vibeTags = Array.isArray(c.vibeTags)
      ? c.vibeTags
          .map((t) => String(t || "").trim().slice(0, 24))
          .filter(Boolean)
          .slice(0, 3)
      : [];

    return {
      title: c.title.trim(),
      author: c.author.trim(),
      englishTitle: cleanEnTitle,
      englishAuthor: cleanEnAuthor,
      seriesName: cleanSeriesName,
      seriesOrder: cleanSeriesOrder,
      estimatedPages,
      vibeTags,
      goodreadsUrl: buildGoodreadsUrl(
        c.title.trim(),
        c.author.trim(),
        cleanEnTitle,
        cleanEnAuthor
      ),
      genre: mapGenreTextToCanonical(c.genre) || "פרוזה ודרמה",
      shortSynopsis: c.shortSynopsis.trim(),
      reason: c.reason.trim(),
      basedOn: Array.isArray(c.basedOn) ? c.basedOn.slice(0, 3) : [],
      coverUrl: libby.coverUrl || null,
      libby,
      evrit,
    };
  });

  // Taste rank leads ((N - idx) * 5), while Libby availability gives a balanced bonus (+12 / +6)
  // so top e-vrit matches aren't displaced by lower-ranked Libby books!
  const total = enriched.length;
  const topScored = enriched
    .map((item, originalIndex) => {
      let score = (total - originalIndex) * 5;
      if (item.libby.found && item.libby.isAvailable) score += 12;
      else if (item.libby.found) score += 6;
      if (item.evrit.verified) score += 8;
      if (item.evrit.directUrl) score += 4;
      return { item, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((x) => x.item);

  // Enrich missing covers on the final 6 recommendations in parallel with a 7s soft cap
  // so slow cover hosts never push /api/recommend past Vercel's 60s maxDuration!
  const scored = await Promise.all(
    topScored.map(async (item) => {
      if (item.coverUrl) return item;
      const cover = await withAttemptTimeout(
        findBestBookCover(
          item.title,
          item.author,
          item.englishTitle,
          item.englishAuthor,
          { skipLibby: true }
        ),
        7_000
      ).catch(() => null);
      return cover ? { ...item, coverUrl: cover } : item;
    })
  );

  return { recommendations: scored, modelUsed };
}
