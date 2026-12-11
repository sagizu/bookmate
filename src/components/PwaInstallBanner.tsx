"use client";

import { useEffect, useState } from "react";
import { Download, Share, Smartphone, X } from "lucide-react";
import {
  isIosSafariUserAgent,
  isWithinDismissCooldown,
  PWA_DISMISS_STORAGE_KEY,
} from "@/lib/growth";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface PwaInstallBannerProps {
  bookCount: number;
}

export function PwaInstallBanner({ bookCount }: PwaInstallBannerProps) {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [iosSafari, setIosSafari] = useState(false);
  const [dismissed, setDismissed] = useState(true);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const standalone =
      window.matchMedia?.("(display-mode: standalone)")?.matches ||
      Boolean(
        (window.navigator as Navigator & { standalone?: boolean }).standalone
      );
    if (standalone) return;

    try {
      const saved = window.localStorage.getItem(PWA_DISMISS_STORAGE_KEY);
      if (isWithinDismissCooldown(saved)) return;
    } catch {
      // ignore storage errors
    }

    const isIos = isIosSafariUserAgent(window.navigator.userAgent);
    if (isIos) {
      setIosSafari(true);
      setDismissed(false);
    }

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setDismissed(false);
    };

    const handleInstalled = () => {
      setDeferredPrompt(null);
      setDismissed(true);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, []);

  // Only show after the reader has added at least 1 book (avoid cluttering first-time landing)
  if (bookCount < 1 || dismissed || (!deferredPrompt && !iosSafari)) {
    return null;
  }

  const handleDismiss = () => {
    setDismissed(true);
    try {
      window.localStorage.setItem(PWA_DISMISS_STORAGE_KEY, String(Date.now()));
    } catch {
      // ignore
    }
  };

  const handleInstallClick = async () => {
    if (!deferredPrompt || installing) return;
    setInstalling(true);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setDismissed(true);
      }
      setDeferredPrompt(null);
    } catch {
      // ignore
    } finally {
      setInstalling(false);
    }
  };

  return (
    <div className="bg-white border border-[#EAE1D4] rounded-2xl p-3 shadow-xs flex items-start justify-between gap-2.5">
      <div className="flex items-start gap-2.5 min-w-0">
        <div className="w-8 h-8 rounded-xl bg-[#B85038]/10 text-[#B85038] flex items-center justify-center shrink-0 mt-0.5">
          <Smartphone className="w-4 h-4" />
        </div>
        <div className="min-w-0 space-y-1">
          <p className="text-xs font-bold text-[#231F1D]">
            התקנת BookMate על מסך הבית
          </p>
          {deferredPrompt ? (
            <p className="text-[11px] text-[#6C6259] leading-snug">
              גישה מהירה בלחיצה אחת כמו אפליקציה — בלי לחפש בדפדפן.
            </p>
          ) : (
            <p className="text-[11px] text-[#6C6259] leading-snug">
              באייפון: לחיצה על כפתור השיתוף{" "}
              <Share className="w-3 h-3 inline text-[#B85038] -mt-0.5" /> למטה ←{" "}
              <strong className="text-[#231F1D]">
                &ldquo;הוספה למסך הבית&rdquo;
              </strong>
              .
            </p>
          )}
          {deferredPrompt && (
            <button
              type="button"
              disabled={installing}
              onClick={() => void handleInstallClick()}
              className="mt-1 h-8 px-3 rounded-xl bg-[#B85038] hover:bg-[#973D28] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              <Download className="w-3.5 h-3.5" />
              {installing ? "מתקין..." : "התקנה מהירה"}
            </button>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={handleDismiss}
        aria-label="סגירת הצעת התקנה"
        className="min-w-[32px] min-h-[32px] -m-1 flex items-center justify-center text-[#9B8F82] hover:text-[#231F1D] shrink-0"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
