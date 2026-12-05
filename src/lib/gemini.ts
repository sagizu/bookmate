import { GoogleGenAI, Type } from "@google/genai";
import {
  buildDefaultEvritAvailability,
  buildEvritSearchUrl,
  buildGoodreadsUrl,
  findBestBookCover,
  mapGenreTextToCanonical,
  normalizeHebrew,
  verifyLibbyBook,
} from "@/lib/catalogs";
import { parseNumberedHebrewTitle } from "@/lib/book-urls";
import {
  BOOK_GENRES,
  type EvritAvailability,
  type RecommendationItem,
} from "@/types/book";

export interface LibraryBookInput {
  title: string;
  author: string;
  genre?: string | null;
  seriesName?: string | null;
  seriesOrder?: number | null;
  rating: number | null;
  status: "read" | "reading" | "want_to_read";
  notes?: string;
}

export interface RecommendRequestInput {
  books: LibraryBookInput[];
  dismissed: Array<{ title: string; author: string }>;
  moodLabel: string;
  moodPromptHint: string;
  customNote?: string;
}

interface RawCandidate {
  title: string;
  author: string;
  englishTitle?: string;
  englishAuthor?: string;
  seriesName?: string;
  seriesOrder?: number;
  genre: string;
  shortSynopsis: string;
  reason: string;
  basedOn: string[];
}

export function getModelCandidates(customOrder?: string[]): string[] {
  const configured = process.env.GEMINI_MODEL?.trim();
  const base = customOrder || [
    configured,
    "gemini-3.5-flash",
    "gemini-3-flash-preview",
    "gemini-3.5-flash-lite",
    "gemini-3.8-flash",
  ];
  return [...new Set(base.filter((m): m is string => Boolean(m)))];
}

export async function generateWithFallback<T>(
  ai: GoogleGenAI,
  runner: (model: string) => Promise<T>,
  customOrder?: string[]
): Promise<{ result: T; modelUsed: string }> {
  const models = getModelCandidates(customOrder);
  let lastError: unknown = null;

  for (const model of models) {
    try {
      const result = await runner(model);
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

function formatBooksSection(
  label: string,
  books: LibraryBookInput[]
): string {
  if (books.length === 0) return "";
  const lines = books.map((b) => {
    const seriesPart = b.seriesName
      ? ` [סדרה: ${b.seriesName}${b.seriesOrder ? ` #${b.seriesOrder}` : ""}]`
      : "";
    const genrePart = b.genre?.trim() ? ` (${b.genre.trim()})` : "";
    const ratingPart = b.rating ? ` [ציון: ${b.rating}/10]` : "";
    const notePart = b.notes?.trim()
      ? ` — הערה: "${b.notes.trim().slice(0, 220)}"`
      : "";
    return `- "${b.title}" מאת ${b.author || "לא צוין"}${seriesPart}${genrePart}${ratingPart}${notePart}`;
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
    const normS = normalizeHebrew(b.seriesName);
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
    const hasDisliked = readInSeries.some(
      (b) => b.rating !== null && b.rating <= 5
    );
    if (hasDisliked) {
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
      const readOrders = readInSeries
        .map((b) => b.seriesOrder)
        .filter((o): o is number => typeof o === "number" && o >= 1);
      if (readOrders.length > 0) {
        const maxReadOrder = Math.max(...readOrders);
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

    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        tools: [{ googleSearch: {} }],
        temperature: 0.1,
      },
    });

    const groundingChunks =
      response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const evritProductChunks = groundingChunks
      .map((chunk) => ({
        uri: chunk.web?.uri || "",
        title: chunk.web?.title || "",
      }))
      .filter((c) => c.uri.includes("e-vrit.co.il/product/"));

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
  const loved = readBooks.filter((b) => (b.rating ?? 0) >= 9);
  const liked = readBooks.filter(
    (b) => (b.rating ?? 0) >= 7 && (b.rating ?? 0) <= 8
  );
  const neutral = readBooks.filter((b) => (b.rating ?? 0) === 6);
  const disliked = readBooks.filter((b) => b.rating !== null && b.rating <= 5);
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
  const avoidedAuthors = [
    ...new Set(
      disliked
        .map((b) => b.author.trim())
        .filter((a) => Boolean(a))
    ),
  ];

  const seriesCtx = buildSeriesContext(input.books);

  const excludeTitles = [
    ...input.books.map((b) => `${b.title} (${b.author})`),
    ...input.dismissed.map((d) => `${d.title} (${d.author})`),
  ];

  const tasteProfile = [
    favGenres.length > 0
      ? `### ז'אנרים מועדפים (מציונים 7-10): ${favGenres.join(", ")}\n`
      : "",
    avoidedAuthors.length > 0
      ? `### סופרים להימנע מהם (דורגו 1-5): ${avoidedAuthors.join(", ")}\n`
      : "",
    seriesCtx.openLovedSeriesLines.length > 0
      ? `### סדרות אהובות פתוחות להמשך ישיר (שלב 1-2 לכל היותר אם מתאים למצב הרוח ויצא בעברית):\n${seriesCtx.openLovedSeriesLines.join("\n")}\n`
      : "",
    formatBooksSection("אהב/ה מאוד (ציון 9-10 — ספרי מופת אישיים)", loved),
    formatBooksSection("אהב/ה (ציון 7-8)", liked),
    formatBooksSection("אהב/ה במידה בינונית (ציון 6)", neutral),
    formatBooksSection("פחות התחבר/ה (ציון 1-5 — להימנע מהסגנון הזה!)", disliked),
    formatBooksSection("נקרא ללא ציון", unratedRead),
    formatBooksSection("קורא/ת כרגע", currentlyReading),
    formatBooksSection("כבר ברשימת 'רוצה לקרוא'", wantToRead),
  ]
    .filter(Boolean)
    .join("\n");

  const hasLibrary = input.books.length > 0;

  const systemPrompt = `אתה אוצר ספרות מומחה ("תולעת ספרים") לשוק הספרים העברי בישראל, שמכיר לעומק את הקטלוג של אפליקציית "עברית" (e-vrit.co.il) ושל "ליבי" (הספרייה הדיגיטלית הישראלית / בית אריאלה).
המטרה שלך: להמליץ למשתמש/ת על 9 ספרים אמיתיים שפורסמו **בעברית בישראל** (מקור או תרגום מוכר ורשמי לעברית) ומתאימים במדויק לטעם האישי.

כללי ברזל:
1. אך ורק ספרים אמיתיים שיצאו לאור בעברית בישראל. לעולם אל תמציא שמות תרגום בעברית לספר שלא תורגם רשמית.
2. אסור להמליץ על שום ספר שמופיע ברשימת החסימה (כולל שמות עם/בלי מספר כרך כמו "עוזרת הבית" / "עוזרת הבית 1"), ואסור להמליץ על סופרים או סדרות שקיבלו ציון 1-5.
3. חוקי סדרות (חובה!): לעולם אל תמליץ על ספר #2 ומעלה בסדרה אלא אם הספר הקודם בסדרה (N-1) כבר נקרא. בסדרה חדשה שהקורא/ת טרם התחיל/ה — מותר להמליץ אך ורק על ספר #1.
4. גיוון ואנטי-קלישאות: לכל היותר ספר אחד מכל סופר/ת. מתוך 9 ההמלצות, שלב 3-4 ספרים מוכרים ואהובים + 3-4 פנינים ספרותיות פחות נדושות (לא רק אותה רשימת BookTok שחוקה) + 2-3 ספרי מקור ישראלי איכותיים (ואם נבחר "מקור ישראלי" — כל 9 הספרים חייבים להיכתב במקור בעברית ע"י סופרים ישראלים).
5. נתח לעומק את ההערות האישיות — הן משקפות בדיוק מה הקורא/ת אוהב/ת או דוחה (קצב, סגנון, סופים, רגישויות).
6. לכל ספר, כתוב נימוק אישי מדויק בעברית (2 משפטים, בניסוח ניטרלי מגדרית שמתאים גם לגבר וגם לאישה) שמסביר למה הספר מתאים תוך התייחסות ישירה לספרים שדורגו גבוה.
7. כתוב את שם הספר ושם המחבר בעברית מדויקת (בלי להוסיף שם באנגלית בסוגריים). בחר את genre אך ורק מתוך: ${BOOK_GENRES.join(" | ")}.`;

  const userPrompt = `${
    hasLibrary
      ? `הנה פרופיל הקריאה האישי:\n${tasteProfile}`
      : "הספרייה עדיין ריקה, אז המלץ על 9 ספרים מעולים, אהובים ומגוונים בעברית שמתאימים בדיוק לסגנון המבוקש."
  }

### הסגנון / מצב הרוח המבוקש עכשיו:
- סגנון נבחר: ${input.moodLabel} (${input.moodPromptHint})
${input.customNote?.trim() ? `- בקשה נוספת: "${input.customNote.trim()}"` : ""}

### רשימת חסימה (אסור להמליץ על אף אחד מהספרים הבאים):
${excludeTitles.length > 0 ? excludeTitles.map((t) => `- ${t}`).join("\n") : "אין עדיין"}

המלץ על 9 ספרים מעולים בעברית בלבד, מדורגים מההתאמה הגבוהה ביותר (#1) ומטה.`;

  const { result: genRes, modelUsed } = await generateWithFallback(ai, (model) =>
    ai.models.generateContent({
      model,
      contents: userPrompt,
      config: {
        systemInstruction: systemPrompt,
        temperature: 0.7,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING, description: "שם הספר המדויק בעברית" },
              author: { type: Type.STRING, description: "שם המחבר בעברית" },
              englishTitle: {
                type: Type.STRING,
                description:
                  "השם הרשמי באנגלית (שם המקור או תרגום רשמי מוכר לאנגלית; מחרוזת ריקה אם ספר ישראלי שלא תורגם)",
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
              "genre",
              "shortSynopsis",
              "reason",
              "basedOn",
            ],
          },
        },
      },
    })
  );

  const rawText = genRes.text || "[]";
  let candidates: RawCandidate[] = [];
  try {
    candidates = JSON.parse(rawText) as RawCandidate[];
  } catch {
    const match = rawText.match(/\[[\s\S]*\]/);
    candidates = match ? (JSON.parse(match[0]) as RawCandidate[]) : [];
  }

  // Build strict exclusion sets (including base titles without trailing volume numbers!)
  const excludedNorm = new Set<string>();
  for (const t of [
    ...input.books.map((b) => b.title),
    ...input.dismissed.map((d) => d.title),
  ]) {
    excludedNorm.add(normalizeHebrew(t));
    const parsed = parseNumberedHebrewTitle(t);
    if (parsed.orderHint === 1) {
      excludedNorm.add(normalizeHebrew(parsed.baseTitle));
    }
  }

  const seenTitles = new Set<string>();
  const seenAuthors = new Set<string>();

  const filteredCandidates = candidates.filter((c) => {
    if (!c?.title?.trim()) return false;
    const normTitle = normalizeHebrew(c.title);
    const baseNorm = normalizeHebrew(parseNumberedHebrewTitle(c.title).baseTitle);
    const normAuthor = normalizeHebrew(c.author || "");

    if (
      excludedNorm.has(normTitle) ||
      (excludedNorm.has(baseNorm) && (!c.seriesOrder || c.seriesOrder === 1)) ||
      seenTitles.has(normTitle)
    ) {
      return false;
    }

    // Enforce max 1 recommendation per author
    if (normAuthor && seenAuthors.has(normAuthor)) {
      return false;
    }

    // Enforce series rules in TypeScript!
    const normSeries = c.seriesName?.trim()
      ? normalizeHebrew(c.seriesName)
      : "";
    const order =
      typeof c.seriesOrder === "number" && c.seriesOrder >= 1
        ? Math.round(c.seriesOrder)
        : null;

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

  // Verify Libby (Tel Aviv / Beit Ariela) live in parallel!
  const useSearchGrounding =
    process.env.ENABLE_GEMINI_SEARCH_GROUNDING === "true";

  const [libbyResults, evritMap] = await Promise.all([
    Promise.all(
      filteredCandidates.map((c) => verifyLibbyBook(c.title, c.author))
    ),
    useSearchGrounding
      ? verifyBooksOnEvritWithSearch(ai, modelUsed, filteredCandidates)
      : Promise.resolve(new Map<string, EvritAvailability>()),
  ]);

  const enriched: RecommendationItem[] = filteredCandidates.map((c, idx) => {
    const libby = libbyResults[idx];
    const evrit =
      evritMap.get(normalizeHebrew(c.title)) || {
        verified: false,
        directUrl: null,
        searchUrl: buildEvritSearchUrl(c.title, c.author),
      };

    const cleanEnTitle = c.englishTitle?.trim() || null;
    const cleanEnAuthor = c.englishAuthor?.trim() || null;
    const cleanSeriesName = c.seriesName?.trim() || null;
    const cleanSeriesOrder =
      cleanSeriesName &&
      typeof c.seriesOrder === "number" &&
      c.seriesOrder >= 1 &&
      c.seriesOrder <= 100
        ? Math.round(c.seriesOrder)
        : null;

    return {
      title: c.title.trim(),
      author: c.author.trim(),
      englishTitle: cleanEnTitle,
      englishAuthor: cleanEnAuthor,
      seriesName: cleanSeriesName,
      seriesOrder: cleanSeriesOrder,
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

  // Enrich missing covers on the final 6 recommendations in parallel (Steimatzky -> Open Library)
  const scored = await Promise.all(
    topScored.map(async (item) => {
      if (item.coverUrl) return item;
      const cover = await findBestBookCover(
        item.title,
        item.author,
        item.englishTitle,
        item.englishAuthor
      );
      return cover ? { ...item, coverUrl: cover } : item;
    })
  );

  return { recommendations: scored, modelUsed };
}
