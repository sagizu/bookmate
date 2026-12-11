import { describe, expect, it } from "vitest";
import {
  buildFeedbackIssueUrl,
  isIosSafariUserAgent,
  isWithinDismissCooldown,
  PWA_DISMISS_COOLDOWN_MS,
} from "@/lib/growth";

describe("growth helpers", () => {
  it("detects iOS Safari while excluding Chrome/Firefox on iOS and Android", () => {
    expect(
      isIosSafariUserAgent(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
      )
    ).toBe(true);
    expect(
      isIosSafariUserAgent(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0.0.0 Mobile/15E148 Safari/604.1"
      )
    ).toBe(false);
    expect(
      isIosSafariUserAgent(
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36"
      )
    ).toBe(false);
  });

  it("enforces 14-day PWA banner dismiss cooldown", () => {
    const now = 1_800_000_000_000;
    expect(isWithinDismissCooldown(null, now)).toBe(false);
    expect(isWithinDismissCooldown("invalid", now)).toBe(false);
    expect(isWithinDismissCooldown(String(now - 60_000), now)).toBe(true);
    expect(
      isWithinDismissCooldown(String(now - PWA_DISMISS_COOLDOWN_MS - 1000), now)
    ).toBe(false);
  });

  it("builds clean privacy-safe GitHub issue URLs for bug and feature feedback", () => {
    const bugUrl = new URL(
      buildFeedbackIssueUrl("bug", {
        isMobile: true,
        isStandalone: true,
      })
    );
    expect(bugUrl.origin + bugUrl.pathname).toBe(
      "https://github.com/sagizu/bookmate/issues/new"
    );
    expect(bugUrl.searchParams.get("title")).toContain("[Bug]");
    expect(bugUrl.searchParams.get("body")).toContain("Mobile · PWA (Installed)");

    const featureUrl = new URL(
      buildFeedbackIssueUrl("feature", {
        isMobile: false,
        isStandalone: false,
      })
    );
    expect(featureUrl.searchParams.get("title")).toContain("[Feature]");
    expect(featureUrl.searchParams.get("body")).toContain("Desktop · Browser");
  });
});
