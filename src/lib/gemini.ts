import { GoogleGenAI, Type } from "@google/genai";
import {
  buildDefaultEvritAvailability,
  buildEvritSearchUrl,
  buildGoodreadsUrl,
  mapGenreTextToCanonical,
  normalizeHebrew,
  verifyLibbyBook,
} from "@/lib/catalogs";
import {
  BOOK_GENRES,
  type EvritAvailability,
  type RecommendationItem,
} from "@/types/book";

export interface LibraryBookInput {
  title: string;
  author: string;
  genre?: string | null;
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
  genre: string;
  shortSynopsis: string;
  reason: string;
  basedOn: string[];
}

function getModelCandidates(): string[] {
  const configured = process.env.GEMINI_MODEL?.trim();
  const defaults = [
    configured,
    "gemini-3.5-flash",
    "gemini-3-flash-preview",
    "gemini-3.8-flash",
    "gemini-3.5-flash-lite",
  ].filter((m): m is string => Boolean(m));
  return [...new Set(defaults)];
}

async function generateWithFallback<T>(
  ai: GoogleGenAI,
  runner: (model: string) => Promise<T>
): Promise<{ result: T; modelUsed: string }> {
  const models = getModelCandidates();
  let lastError: unknown = null;

  for (const model of models) {
    try {
      const result = await runner(model);
      return { result, modelUsed: model };
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      // Only fall back on model-not-found / unsupported / quota / overload errors
      const retryable =
        msg.includes("404") ||
        msg.includes("not found") ||
        msg.includes("NOT_FOUND") ||
        msg.includes("429") ||
        msg.includes("RESOURCE_EXHAUSTED") ||
        msg.includes("503") ||
        msg.includes("UNAVAILABLE") ||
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
    const genrePart = b.genre?.trim() ? ` (${b.genre.trim()})` : "";
    const ratingPart = b.rating ? ` [ציון: ${b.rating}/10]` : "";
    const notePart = b.notes?.trim()
      ? ` — הערה: "${b.notes.trim().slice(0, 140)}"`
      : "";
    return `- "${b.title}" מאת ${b.author || "לא צוין"}${genrePart}${ratingPart}${notePart}`;
  });
  return `### ${label}:\n${lines.join("\n")}\n`;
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

    // Extract real verified e-vrit product URLs from grounding chunks
    const groundingChunks =
      response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const evritProductChunks = groundingChunks
      .map((chunk) => ({
        uri: chunk.web?.uri || "",
        title: chunk.web?.title || "",
      }))
      .filter((c) => c.uri.includes("e-vrit.co.il/product/"));

    // Parse model JSON response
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
          // Try to find a matching direct e-vrit product URL from grounding chunks
          const matchedChunk = evritProductChunks.find((ch) => {
            const normChunkTitle = normalizeHebrew(ch.title);
            return (
              normChunkTitle.includes(norm) ||
              norm.split(" ").filter((w) => w.length > 2).every((w) => normChunkTitle.includes(w))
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

    // Also mark verified if a grounding chunk directly matches a candidate title
    for (const c of candidates) {
      const norm = normalizeHebrew(c.title);
      const current = resultMap.get(norm);
      if (current && !current.directUrl) {
        const matchedChunk = evritProductChunks.find((ch) => {
          const normChunkTitle = normalizeHebrew(ch.title);
          return normChunkTitle.includes(norm);
        });
        if (matchedChunk) {
          resultMap.set(norm, {
            verified: true,
            directUrl: matchedChunk.uri,
            searchUrl: current.searchUrl,
          });
        }
      }
    }
  } catch {
    // Graceful fallback: keep default e-vrit search URLs if grounding fails or is rate-limited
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
  const liked = readBooks.filter((b) => (b.rating ?? 0) >= 7 && (b.rating ?? 0) <= 8);
  const neutral = readBooks.filter((b) => (b.rating ?? 0) === 6);
  const disliked = readBooks.filter((b) => b.rating !== null && b.rating <= 5);
  const unratedRead = readBooks.filter((b) => b.rating === null);
  const currentlyReading = input.books.filter((b) => b.status === "reading");
  const wantToRead = input.books.filter((b) => b.status === "want_to_read");

  const excludeTitles = [
    ...input.books.map((b) => `${b.title} (${b.author})`),
    ...input.dismissed.map((d) => `${d.title} (${d.author})`),
  ];

  const tasteProfile = [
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

  const systemPrompt = `אתה מומחה ספרות עברית ומתורגמת בישראל, שמכיר לעומק את הקטלוג של אפליקציית "עברית" (e-vrit.co.il) ושל "ליבי" (הספרייה הדיגיטלית הישראלית / בית אריאלה).
המטרה שלך: להמליץ למשתמש/ת על 9 ספרים אמיתיים שפורסמו **בעברית בישראל** (מקור או תרגום מוכר ורשמי לעברית) ומתאימים במדויק לטעם האישי.

כללי ברזל:
1. אך ורק ספרים אמיתיים שיצאו לאור בעברית בישראל (ספרים שמוכרים וזמינים לרוב ב"עברית" ובספרייה הדיגיטלית הישראלית/ליבי). לעולם אל תמציא שמות תרגום בעברית לספר שלא תורגם רשמית.
2. אסור להמליץ על שום ספר שמופיע ברשימת החסימה (ספרים שכבר נקראו, בקריאה, ברשימת הקריאה או שסומנו "לא מעניין").
3. תן גיוון — לא להמליץ על אותו סופר יותר מפעם אחת.
4. לכל ספר, כתוב נימוק אישי מדויק בעברית (2 משפטים, בניסוח ניטרלי מגדרית שמתאים גם לגבר וגם לאישה) שמסביר למה הספר מתאים תוך התייחסות ישירה לספרים שדורגו גבוה.
5. כתוב את שם הספר ושם המחבר בעברית מדויקת בדיוק כפי שהספר מופיע בחנויות הספרים בישראל (בלי להוסיף שם באנגלית בסוגריים).
6. בחר את שדה genre מתוך הרשימה הבאה בלבד: ${BOOK_GENRES.join(" | ")}.`;

  const userPrompt = `${
    hasLibrary
      ? `הנה פרופיל הקריאה האישי:\n${tasteProfile}`
      : "הספרייה עדיין ריקה, אז המלץ על 9 ספרים מעולים, אהובים ומוערכים בעברית שמתאימים בדיוק לסגנון המבוקש."
  }

### הסגנון / מצב הרוח המבוקש עכשיו:
- סגנון נבחר: ${input.moodLabel} (${input.moodPromptHint})
${input.customNote?.trim() ? `- בקשה נוספת: "${input.customNote.trim()}"` : ""}

### רשימת חסימה (אסור להמליץ על אף אחד מהספרים הבאים):
${excludeTitles.length > 0 ? excludeTitles.map((t) => `- ${t}`).join("\n") : "אין עדיין"}

המלץ על 9 ספרים מעולים בעברית בלבד.`;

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
                  "השם הרשמי באנגלית (שם המקור או התרגום הרשמי לאנגלית; מחרוזת ריקה אם הספר יצא רק בעברית)",
              },
              englishAuthor: {
                type: Type.STRING,
                description: "שם המחבר באנגלית (או מחרוזת ריקה)",
              },
              genre: { type: Type.STRING, description: "ז'אנר מתוך הרשימה" },
              shortSynopsis: {
                type: Type.STRING,
                description: "תקציר קצר ומסקרן בעברית (1-2 משפטים, ללא ספוילרים)",
              },
              reason: {
                type: Type.STRING,
                description: "למה הספר מתאים לה ספציפית על בסיס הספרים שדירגה",
              },
              basedOn: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: "1-2 שמות ספרים מהספרייה שלה שההמלצה נשענת עליהם (או מערך ריק אם הספרייה ריקה)",
              },
            },
            required: ["title", "author", "genre", "shortSynopsis", "reason", "basedOn"],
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

  // Filter out anything already in user's library or dismissed (safety net)
  const excludedNorm = new Set(
    [...input.books.map((b) => b.title), ...input.dismissed.map((d) => d.title)].map(
      normalizeHebrew
    )
  );
  const seenTitles = new Set<string>();
  const filteredCandidates = candidates.filter((c) => {
    if (!c?.title?.trim()) return false;
    const norm = normalizeHebrew(c.title);
    if (excludedNorm.has(norm) || seenTitles.has(norm)) return false;
    seenTitles.add(norm);
    return true;
  });

  // Verify Libby (Tel Aviv / Beit Ariela) live in parallel!
  // Optional e-vrit Search Grounding runs only if enabled (paid/grounded tier)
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

    return {
      title: c.title.trim(),
      author: c.author.trim(),
      englishTitle: cleanEnTitle,
      englishAuthor: cleanEnAuthor,
      goodreadsUrl: buildGoodreadsUrl(
        c.title.trim(),
        c.author.trim(),
        cleanEnTitle,
        cleanEnAuthor
      ),
      genre: mapGenreTextToCanonical(c.genre) || c.genre.trim(),
      shortSynopsis: c.shortSynopsis.trim(),
      reason: c.reason.trim(),
      basedOn: Array.isArray(c.basedOn) ? c.basedOn.slice(0, 3) : [],
      coverUrl: libby.coverUrl || null,
      libby,
      evrit,
    };
  });

  // Prioritize verified books (available in Libby > in Libby catalog > verified on e-vrit)
  const scored = enriched
    .map((item, originalIndex) => {
      let score = 0;
      if (item.libby.found && item.libby.isAvailable) score += 50;
      else if (item.libby.found) score += 35;
      if (item.evrit.verified) score += 30;
      if (item.evrit.directUrl) score += 10;
      // Preserve AI's taste ranking as tiebreaker
      score -= originalIndex * 2;
      return { item, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((x) => x.item);

  return { recommendations: scored, modelUsed };
}
