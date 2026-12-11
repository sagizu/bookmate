export const PWA_DISMISS_STORAGE_KEY = "bookmate_pwa_install_dismissed_at";
export const PWA_DISMISS_COOLDOWN_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
export const GITHUB_ISSUES_NEW_URL = "https://github.com/sagizu/bookmate/issues/new";

export type FeedbackKind = "bug" | "feature";

/**
 * Detect iOS Safari (iPhone/iPad/iPod) where `beforeinstallprompt` is unsupported
 * and users install PWAs via Share -> Add to Home Screen.
 */
export function isIosSafariUserAgent(userAgent: string): boolean {
  const ua = userAgent || "";
  const isIos = /iPad|iPhone|iPod/i.test(ua);
  const isWebKit = /WebKit/i.test(ua);
  const isOtherBrowser = /CriOS|FxiOS|OPiOS|EdgiOS/i.test(ua);
  return isIos && isWebKit && !isOtherBrowser;
}

/**
 * Returns true if a dismissed timestamp is still within the 14-day cooldown window.
 */
export function isWithinDismissCooldown(
  dismissedAtRaw: string | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!dismissedAtRaw) return false;
  const ts = Number(dismissedAtRaw);
  if (!Number.isFinite(ts) || ts <= 0) return false;
  return nowMs - ts < PWA_DISMISS_COOLDOWN_MS;
}

/**
 * Build a privacy-safe pre-filled GitHub Issue URL for bug reports or feature requests.
 * Never includes personal data, email, user ID, or book titles.
 */
export function buildFeedbackIssueUrl(
  kind: FeedbackKind,
  context?: { isStandalone?: boolean; isMobile?: boolean }
): string {
  const deviceLabel = context?.isMobile ? "Mobile" : "Desktop";
  const modeLabel = context?.isStandalone ? "PWA (Installed)" : "Browser";

  const title =
    kind === "bug"
      ? "[Bug] תיאור קצר של הבעיה"
      : "[Feature] רעיון לשיפור ב-BookMate";

  const body =
    kind === "bug"
      ? [
          "### מה קרה?",
          "(אפשר לתאר בקצרה מה ניסיתם לעשות ומה קרה בפועל)",
          "",
          "### צילום מסך (אופציונלי)",
          "(אפשר לגרור או לצרף כאן צילום מסך)",
          "",
          "---",
          `סביבה: ${deviceLabel} · ${modeLabel} · BookMate Web`,
        ].join("\n")
      : [
          "### מה הרעיון או הפיצ'ר שיעזור לך?",
          "(ספרו בקצרה מה חסר או איך אפשר לשפר את החוויה)",
          "",
          "---",
          `סביבה: ${deviceLabel} · ${modeLabel} · BookMate Web`,
        ].join("\n");

  const params = new URLSearchParams({ title, body });
  return `${GITHUB_ISSUES_NEW_URL}?${params.toString()}`;
}
