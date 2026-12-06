export type BookStatus = "read" | "reading" | "want_to_read" | "dnf";

export type BookSource = "evrit" | "libby" | "print" | "other";

export const BOOK_GENRES = [
  "פרוזה ודרמה",
  "מתח ומסתורין",
  "רומן רומנטי",
  "מדע בדיוני ופנטזיה",
  "רומן היסטורי",
  "עיון ופסיכולוגיה",
  "ביוגרפיה וזיכרונות",
  "הומור וקליל",
  "נוער וילדים",
  "אחר",
] as const;

export type BookGenre = (typeof BOOK_GENRES)[number];

export interface Book {
  id: string;
  title: string;
  author: string;
  genre: string | null;
  pages: number | null;
  englishTitle: string | null;
  englishAuthor: string | null;
  seriesName: string | null;
  seriesOrder: number | null; // 1..100
  coverUrl: string | null;
  rating: number | null; // 1..10
  status: BookStatus;
  notes: string;
  source: BookSource | null;
  libbyId: string | null;
  finishedAt: string | null; // YYYY-MM-DD
  createdAt: Date;
  updatedAt: Date;
}

export interface SeriesBookCandidate {
  order: number;
  title: string;
  pages: number | null;
  englishTitle: string | null;
  englishAuthor: string | null;
  coverUrl: string | null;
  libbyId: string | null;
  verifiedInHebrew?: boolean;
}

export interface SeriesSearchResponse {
  seriesName: string;
  author: string;
  genre: string | null;
  books: SeriesBookCandidate[];
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string | null;
  photoURL: string | null;
  isGuest?: boolean;
  annualGoal?: number | null;
  libbyLibraryKey?: string | null;
}

export type RecommendMode = "discover" | "tbr";

export interface DismissedRecommendation {
  id: string;
  title: string;
  author: string;
  createdAt: Date;
}

export interface SearchBookResult {
  id: string;
  title: string;
  author: string;
  genre?: string | null;
  coverUrl: string | null;
  source: "libby" | "steimatzky" | "simania" | "google_books";
  libbyId?: string | null;
  libbyAvailable?: boolean;
  libbyCopies?: string;
  libbyWaitDays?: number | null;
  mediaType?: "ebook" | "audiobook";
}

export interface LibbyAvailability {
  found: boolean;
  isAvailable: boolean;
  availableCopies: number;
  ownedCopies: number;
  estimatedWaitDays: number | null;
  mediaType: "ebook" | "audiobook" | null;
  libbyId: string | null;
  matchedTitle: string | null;
  coverUrl: string | null;
  directUrl: string | null;
  searchUrl: string;
}

export interface EvritAvailability {
  verified: boolean;
  directUrl: string | null;
  searchUrl: string;
}

export interface RecommendationItem {
  title: string;
  author: string;
  englishTitle?: string | null;
  englishAuthor?: string | null;
  seriesName?: string | null;
  seriesOrder?: number | null;
  estimatedPages?: number | null;
  vibeTags?: string[];
  goodreadsUrl?: string;
  reason: string;
  shortSynopsis: string;
  genre: string;
  basedOn: string[];
  coverUrl: string | null;
  libby: LibbyAvailability;
  evrit: EvritAvailability;
}

export interface MoodOption {
  id: string;
  label: string;
  emoji: string;
  promptHint: string;
}

export const MOOD_OPTIONS: MoodOption[] = [
  {
    id: "gripping",
    label: "סוחף ומרתק",
    emoji: "🔥",
    promptHint: "ספר סוחף שאי אפשר להניח מהיד, קצב טוב ועלילה מושכת",
  },
  {
    id: "thriller",
    label: "מתח ומסתורין",
    emoji: "🕵️‍♀️",
    promptHint: "ספר מתח, בלש או מתח פסיכולוגי חכם ומותח",
  },
  {
    id: "light",
    label: "קליל וכיפי",
    emoji: "☀️",
    promptHint: "ספר קליל, שנון, מהנה ונעים לקריאה, לא כבד מדי",
  },
  {
    id: "emotional",
    label: "מרגש ודרמטי",
    emoji: "💛",
    promptHint: "רומן עמוק, מרגש ואנושי עם דמויות חזקות שנשארות בלב",
  },
  {
    id: "series_next",
    label: "המשך / סדרה",
    emoji: "📚",
    promptHint:
      "המשכים ישירים לסדרות אהובות מהספרייה (הספר הבא בלבד), או ספר ראשון (#1 בלבד) בסדרה סוחפת חדשה בעברית",
  },
  {
    id: "israeli",
    label: "מקור ישראלי",
    emoji: "🇮🇱",
    promptHint:
      "ספרות מקור ישראלית בלבד שנכתבה במקור בעברית על ידי סופר/ת ישראלי/ת (ללא תרגומים כלל)",
  },
  {
    id: "short",
    label: "קצר וקולע",
    emoji: "⚡",
    promptHint:
      "ספר קצר יחסית (עד ~240 עמודים) או נובלה מהודקת שאפשר לסיים בכמה ערבים",
  },
  {
    id: "nonfiction",
    label: "עיון והשראה",
    emoji: "🧠",
    promptHint:
      "ספר עיון מרתק, ביוגרפיה, פסיכולוגיה, היסטוריה או מדע פופולרי בעברית",
  },
  {
    id: "surprise",
    label: "הפתעה",
    emoji: "✨",
    promptHint:
      "פנינים ספרותיות מפתיעות ופחות מובנות מאליהן שמתאימות בול לטעם האישי — הימנע מרבי-מכר נדושים מדי",
  },
];
