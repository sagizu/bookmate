import { normalizeHebrew } from "@/lib/book-urls";
import type { RecommendationItem } from "@/types/book";

export interface RecommendationHistoryEntry extends RecommendationItem {
  savedAt: string; // ISO timestamp
  moodLabel: string;
  customNote: string;
}

const STORAGE_PREFIX = "bookmate_rec_history_v1_";
const MAX_HISTORY_ITEMS = 60;

function getStorageKey(uid: string): string {
  const safeUid = (uid || "guest").trim().slice(0, 80) || "guest";
  return `${STORAGE_PREFIX}${safeUid}`;
}

export function loadRecHistory(uid: string): RecommendationHistoryEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(getStorageKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is RecommendationHistoryEntry =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof item.title === "string" &&
        item.title.trim().length > 0 &&
        typeof item.author === "string"
    );
  } catch {
    return [];
  }
}

function saveRecHistory(
  uid: string,
  entries: RecommendationHistoryEntry[]
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      getStorageKey(uid),
      JSON.stringify(entries.slice(0, MAX_HISTORY_ITEMS))
    );
  } catch {
    // Ignore quota / private-mode storage errors
  }
}

/**
 * Pure helper to merge newly generated AI recommendations into existing history
 * (newest first, deduplicated by normalized Hebrew title, capped at 60 items).
 */
export function mergeRecHistory(
  existing: RecommendationHistoryEntry[],
  incoming: RecommendationItem[],
  context: { moodLabel: string; customNote?: string; nowIso?: string }
): RecommendationHistoryEntry[] {
  const savedAt = context.nowIso || new Date().toISOString();
  const moodLabel = (context.moodLabel || "").trim().slice(0, 80);
  const customNote = (context.customNote || "").trim().slice(0, 150);

  const incomingEntries: RecommendationHistoryEntry[] = incoming
    .filter((item) => item?.title?.trim())
    .map((item) => ({
      ...item,
      savedAt,
      moodLabel,
      customNote,
    }));

  const seen = new Set<string>();
  const merged: RecommendationHistoryEntry[] = [];

  for (const entry of [...incomingEntries, ...existing]) {
    const key = normalizeHebrew(entry.title);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(entry);
    if (merged.length >= MAX_HISTORY_ITEMS) break;
  }

  return merged;
}

export function appendRecHistory(
  uid: string,
  incoming: RecommendationItem[],
  context: { moodLabel: string; customNote?: string }
): RecommendationHistoryEntry[] {
  const existing = loadRecHistory(uid);
  const merged = mergeRecHistory(existing, incoming, context);
  saveRecHistory(uid, merged);
  return merged;
}

export function removeRecHistoryItem(
  uid: string,
  title: string
): RecommendationHistoryEntry[] {
  const target = normalizeHebrew(title);
  const next = loadRecHistory(uid).filter(
    (entry) => normalizeHebrew(entry.title) !== target
  );
  saveRecHistory(uid, next);
  return next;
}

export function clearRecHistory(uid: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(getStorageKey(uid));
  } catch {
    // ignore
  }
}

/**
 * Compute genre counts from history entries sorted by descending frequency.
 */
export function getHistoryGenreCounts(
  entries: RecommendationHistoryEntry[]
): Array<{ genre: string; count: number }> {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    const g = (entry.genre || "אחר").trim();
    counts.set(g, (counts.get(g) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([genre, count]) => ({ genre, count }))
    .sort((a, b) => b.count - a.count || a.genre.localeCompare(b.genre, "he"));
}
