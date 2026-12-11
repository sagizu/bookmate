"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  BookmarkPlus,
  Camera,
  Check,
  CheckCircle2,
  ExternalLink,
  ImagePlus,
  Loader2,
  Pencil,
  RotateCcw,
  ScanBarcode,
  Search,
  X,
} from "lucide-react";
import { BookCover } from "@/components/BookCover";
import {
  buildEvritSearchUrl,
  isBookAlreadyInLibrary,
} from "@/lib/book-urls";
import { normalizeBookBarcode, type IsbnLookupResult } from "@/lib/isbn";
import type { Book } from "@/types/book";

interface IsbnScannerModalProps {
  open: boolean;
  existingBooks: Book[];
  libbyLibraryKey: string;
  getIdToken: () => Promise<string>;
  onClose: () => void;
  onQuickSaveWantToRead: (item: IsbnLookupResult) => Promise<void>;
  onOpenFullForm: (item: IsbnLookupResult) => void;
}

interface NativeBarcodeDetector {
  detect: (
    source: HTMLVideoElement | ImageBitmap | HTMLImageElement
  ) => Promise<Array<{ rawValue?: string }>>;
}

export function IsbnScannerModal({
  open,
  existingBooks,
  libbyLibraryKey,
  getIdToken,
  onClose,
  onQuickSaveWantToRead,
  onOpenFullForm,
}: IsbnScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const controlsRef = useRef<{ stop: () => void } | null>(null);
  const nativeTimerRef = useRef<number | null>(null);
  const lastScannedRef = useRef<string | null>(null);
  const candidateFrameRef = useRef<{ code: string; count: number }>({
    code: "",
    count: 0,
  });

  const [cameraState, setCameraState] = useState<
    "idle" | "starting" | "scanning" | "denied" | "unsupported"
  >("idle");
  const [detectedCode, setDetectedCode] = useState<string | null>(null);
  const [manualIsbn, setManualIsbn] = useState("");
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [result, setResult] = useState<IsbnLookupResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [scanTick, setScanTick] = useState(0);

  const stopCamera = useCallback(() => {
    if (nativeTimerRef.current !== null) {
      window.clearInterval(nativeTimerRef.current);
      nativeTimerRef.current = null;
    }
    try {
      controlsRef.current?.stop();
    } catch {
      // ignore teardown errors
    }
    controlsRef.current = null;
    const videoEl = videoRef.current;
    if (videoEl?.srcObject instanceof MediaStream) {
      for (const track of videoEl.srcObject.getTracks()) {
        track.stop();
      }
      videoEl.srcObject = null;
    }
  }, []);

  const lookupCode = useCallback(
    async (rawCode: string) => {
      const normalized = normalizeBookBarcode(rawCode);
      if (!normalized) {
        setLookupError(
          `נקלט קוד "${rawCode.trim()}" אך הוא אינו דאנאקוד ישראלי או ISBN תקין.`
        );
        return;
      }

      stopCamera();
      setDetectedCode(normalized.code);
      setLookupLoading(true);
      setLookupError(null);
      setResult(null);
      setSaved(false);

      try {
        const token = await getIdToken();
        const url = `/api/books/isbn?isbn=${encodeURIComponent(
          rawCode.trim()
        )}&libbyLibraryKey=${encodeURIComponent(libbyLibraryKey)}`;
        const res = await fetch(url, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        const data = (await res.json()) as IsbnLookupResult & {
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || "שגיאה בחיפוש הספר לפי ברקוד.");
        }
        if (!data.found) {
          setLookupError(
            `נקלט הברקוד ${normalized.code}, אך הספר לא נמצא בקטלוגים לפי ברקוד. אפשר לחפש אותו לפי שם הספר בלשונית הוספה.`
          );
          return;
        }
        setResult(data);
      } catch (err) {
        setLookupError(
          err instanceof Error
            ? err.message
            : "לא הצלחנו לשלוף מידע עבור הברקוד כרגע."
        );
      } finally {
        setLookupLoading(false);
      }
    },
    [getIdToken, libbyLibraryKey, stopCamera]
  );

  // Start rear camera barcode reader when modal opens and no result is displayed
  useEffect(() => {
    if (!open || result || lookupLoading) return;
    if (typeof window === "undefined") return;

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraState("unsupported");
      return;
    }

    let cancelled = false;
    lastScannedRef.current = null;
    candidateFrameRef.current = { code: "", count: 0 };
    setDetectedCode(null);
    setCameraState("starting");

    const onBarcodeDetected = (rawText: string, requireConsensus = false) => {
      const text = rawText.trim();
      if (!text || text === lastScannedRef.current) return;
      const valid = normalizeBookBarcode(text);
      if (!valid) {
        setDetectedCode(`זוהה קוד (${text}) — נסו לכוון לברקוד הספר`);
        return;
      }
      if (requireConsensus) {
        if (candidateFrameRef.current.code === text) {
          candidateFrameRef.current.count += 1;
        } else {
          candidateFrameRef.current = { code: text, count: 1 };
        }
        if (candidateFrameRef.current.count < 2) {
          setDetectedCode(`מאמת ברקוד (${valid.code})...`);
          return;
        }
      }
      lastScannedRef.current = text;
      if (navigator.vibrate) {
        try {
          navigator.vibrate(40);
        } catch {
          // ignore
        }
      }
      void lookupCode(text);
    };

    const startScanner = async () => {
      try {
        // Path A: Native hardware-accelerated BarcodeDetector (Android Chrome / Edge)
        const BarcodeDetectorCtor = (
          window as unknown as {
            BarcodeDetector?: new (opts: {
              formats: string[];
            }) => NativeBarcodeDetector;
          }
        ).BarcodeDetector;

        if (BarcodeDetectorCtor && videoRef.current) {
          const stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: "environment" },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: false,
          });
          if (cancelled) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          const videoEl = videoRef.current;
          videoEl.srcObject = stream;
          await videoEl.play();
          setCameraState("scanning");

          const detector = new BarcodeDetectorCtor({
            formats: ["ean_13", "ean_8", "code_128", "upc_a"],
          });

          let busy = false;
          nativeTimerRef.current = window.setInterval(async () => {
            if (cancelled || busy || videoEl.readyState < 2) return;
            busy = true;
            try {
              const hits = await detector.detect(videoEl);
              if (hits.length > 0 && hits[0].rawValue) {
                onBarcodeDetected(hits[0].rawValue, true);
              }
            } catch {
              // ignore frame errors
            } finally {
              busy = false;
            }
          }, 180);
          return;
        }

        // Path B: @zxing/browser fallback (iPhone Safari / Firefox) with CODE_128 + EAN_13 + TRY_HARDER
        const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] =
          await Promise.all([
            import("@zxing/browser"),
            import("@zxing/library"),
          ]);
        if (cancelled || !videoRef.current) return;

        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [
          BarcodeFormat.EAN_13,
          BarcodeFormat.EAN_8,
          BarcodeFormat.CODE_128,
          BarcodeFormat.UPC_A,
        ]);
        hints.set(DecodeHintType.TRY_HARDER, true);

        const reader = new BrowserMultiFormatReader(hints, {
          delayBetweenScanAttempts: 180,
        });

        const controls = await reader.decodeFromConstraints(
          {
            video: {
              facingMode: { ideal: "environment" },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
          },
          videoRef.current,
          (scanResult) => {
            if (cancelled || !scanResult) return;
            const text = scanResult.getText()?.trim();
            if (text) onBarcodeDetected(text);
          }
        );

        if (cancelled) {
          controls.stop();
          return;
        }
        controlsRef.current = controls;
        setCameraState("scanning");
      } catch (err) {
        if (cancelled) return;
        const name = err instanceof Error ? err.name : "";
        if (
          name === "NotAllowedError" ||
          name === "PermissionDeniedError" ||
          name === "SecurityError"
        ) {
          setCameraState("denied");
        } else {
          setCameraState("unsupported");
        }
      }
    };

    void startScanner();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, result, lookupLoading, scanTick, lookupCode, stopCamera]);

  // Decode a sharp still photo taken with the phone's native autofocus camera (ideal for iPhone Safari!)
  const handlePhotoCapture = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    stopCamera();
    setLookupLoading(true);
    setLookupError(null);
    setDetectedCode("מפענח ברקוד מהתמונה...");

    const objectUrl = URL.createObjectURL(file);
    try {
      let decoded: string | null = null;

      // Try native BarcodeDetector first if supported
      const BarcodeDetectorCtor = (
        window as unknown as {
          BarcodeDetector?: new (opts: {
            formats: string[];
          }) => NativeBarcodeDetector;
        }
      ).BarcodeDetector;

      if (BarcodeDetectorCtor && typeof createImageBitmap === "function") {
        try {
          const bitmap = await createImageBitmap(file);
          const detector = new BarcodeDetectorCtor({
            formats: ["ean_13", "ean_8", "code_128", "upc_a"],
          });
          const hits = await detector.detect(bitmap);
          bitmap.close();
          if (hits[0]?.rawValue) decoded = hits[0].rawValue.trim();
        } catch {
          // fallback to zxing
        }
      }

      if (!decoded) {
        const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] =
          await Promise.all([
            import("@zxing/browser"),
            import("@zxing/library"),
          ]);
        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [
          BarcodeFormat.EAN_13,
          BarcodeFormat.EAN_8,
          BarcodeFormat.CODE_128,
          BarcodeFormat.UPC_A,
        ]);
        hints.set(DecodeHintType.TRY_HARDER, true);
        const reader = new BrowserMultiFormatReader(hints);
        const res = await reader.decodeFromImageUrl(objectUrl);
        decoded = res.getText()?.trim() || null;
      }

      if (!decoded) {
        setLookupLoading(false);
        setDetectedCode(null);
        setLookupError(
          "לא הצלחנו לזהות ברקוד בתמונה. נסו לצלם מקרוב ובאור טוב, או להקליד את המספר למטה."
        );
        return;
      }

      await lookupCode(decoded);
    } catch {
      setLookupLoading(false);
      setDetectedCode(null);
      setLookupError(
        "לא זוהה ברקוד חד בתמונה. נסו לצלם מקרוב יותר או להקליד את המספר שמתחת לברקוד."
      );
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  };

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        stopCamera();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, stopCamera]);

  if (!open) return null;

  const alreadyInLibrary = result?.title
    ? isBookAlreadyInLibrary(
        { title: result.title, englishTitle: null },
        existingBooks
      )
    : false;

  const handleRescan = () => {
    setResult(null);
    setLookupError(null);
    setDetectedCode(null);
    setSaved(false);
    setManualIsbn("");
    setScanTick((t) => t + 1);
  };

  const handleSaveWant = async () => {
    if (!result || saving || saved) return;
    setSaving(true);
    try {
      await onQuickSaveWantToRead(result);
      setSaved(true);
    } catch {
      setLookupError("לא הצלחנו לשמור את הספר כרגע. אפשר לנסות שוב.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          stopCamera();
          onClose();
        }
      }}
    >
      <div className="w-full sm:max-w-md bg-[#FAF7F2] rounded-t-3xl sm:rounded-3xl border border-[#EAE1D4] shadow-2xl overflow-hidden max-h-[92dvh] flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 bg-white border-b border-[#EAE1D4] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-[#B85038]/10 text-[#B85038] flex items-center justify-center">
              <ScanBarcode className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-serif-he text-base font-bold text-[#231F1D] leading-tight">
                סריקת ברקוד (דאנאקוד / ISBN)
              </h2>
              <p className="text-[11px] text-[#6C6259]">
                בדיקה מיידית בספרייה שלך ובליבי
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            aria-label="סגירת סורק ברקוד"
            className="w-9 h-9 rounded-xl bg-[#FAF7F2] hover:bg-[#EFE7DA] flex items-center justify-center text-[#524942]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3.5 overflow-y-auto">
          {/* Hidden native camera photo input for crisp autofocus decoding */}
          <input
            ref={photoInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(e) => void handlePhotoCapture(e)}
            className="hidden"
          />

          {/* Camera Viewfinder (when no result yet) */}
          {!result && !lookupLoading && (
            <div className="space-y-2">
              <div className="relative rounded-2xl overflow-hidden bg-[#1A1715] aspect-[16/10] flex items-center justify-center border border-[#2F2A27]">
                <video
                  ref={videoRef}
                  muted
                  playsInline
                  className={`w-full h-full object-cover ${
                    cameraState === "scanning" ? "opacity-100" : "opacity-0"
                  }`}
                />

                {cameraState === "scanning" && (
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                    <div className="w-60 h-28 rounded-2xl border-2 border-[#B85038] shadow-[0_0_0_999px_rgba(0,0,0,0.42)] relative">
                      <div className="absolute inset-x-3 top-1/2 h-0.5 bg-[#B85038]/80 animate-pulse" />
                    </div>
                    <span className="mt-3 text-[11px] font-medium text-white bg-black/60 px-3 py-1 rounded-full">
                      {detectedCode || "יש לכוון לברקוד (דאנאקוד או ISBN) בגב הספר"}
                    </span>
                  </div>
                )}

                {cameraState === "starting" && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white/80 text-xs">
                    <Loader2 className="w-6 h-6 animate-spin text-[#B85038]" />
                    <span>מפעיל מצלמה...</span>
                  </div>
                )}

                {(cameraState === "denied" || cameraState === "unsupported") && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-5 gap-2 text-white/85">
                    <Camera className="w-6 h-6 text-[#D98A2B]" />
                    <p className="text-xs font-semibold">
                      {cameraState === "denied"
                        ? "לא ניתנה הרשאת מצלמה בדפדפן"
                        : "המצלמה החיה לא זמינה במכשיר זה"}
                    </p>
                    <p className="text-[11px] text-white/65">
                      אפשר לצלם תמונה של הברקוד או להקליד את המספר למטה.
                    </p>
                  </div>
                )}
              </div>

              {/* Crisp still-photo capture fallback (great for iPhone Safari autofocus!) */}
              <button
                type="button"
                onClick={() => photoInputRef.current?.click()}
                className="w-full h-10 rounded-xl bg-white hover:bg-[#F4EFE7] border border-[#DED3C3] text-[#231F1D] text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <ImagePlus className="w-4 h-4 text-[#B85038]" />
                לא נקלט? צילום תמונה חדה של הברקוד
              </button>
            </div>
          )}

          {/* Loading Lookup */}
          {lookupLoading && (
            <div className="bg-white rounded-2xl border border-[#EAE1D4] p-6 flex flex-col items-center justify-center gap-2.5 text-center">
              <Loader2 className="w-6 h-6 text-[#B85038] animate-spin" />
              <p className="text-xs font-semibold text-[#231F1D]">
                {detectedCode
                  ? `נקלט ברקוד ${detectedCode} — מחפש ספר ובודק בליבי...`
                  : "מחפש את הספר ובודק זמינות בליבי..."}
              </p>
            </div>
          )}

          {/* Error */}
          {lookupError && (
            <div className="bg-red-50 border border-red-200 text-red-800 rounded-2xl p-3 text-xs leading-relaxed flex items-start justify-between gap-2">
              <span>{lookupError}</span>
              <button
                type="button"
                onClick={handleRescan}
                className="text-[11px] font-bold underline shrink-0"
              >
                סריקה שוב
              </button>
            </div>
          )}

          {/* Result Card */}
          {result && (
            <div className="bg-white rounded-2xl border border-[#EAE1D4] p-4 space-y-3.5 shadow-xs">
              <div className="flex items-start gap-3">
                <BookCover
                  title={result.title || ""}
                  author={result.author || ""}
                  coverUrl={result.coverUrl}
                  size="md"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <h3 className="font-serif-he text-base font-bold text-[#231F1D] leading-snug">
                    {result.title}
                  </h3>
                  {result.author && (
                    <p className="text-xs text-[#6C6259]">{result.author}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {result.genre && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#FAF7F2] border border-[#EAE1D4] text-[#524942]">
                        {result.genre}
                      </span>
                    )}
                    {result.pages && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#285D4D]/10 text-[#285D4D]">
                        {result.pages} עמ׳ (עברית)
                      </span>
                    )}
                    <span className="text-[10px] font-mono text-[#9B8F82]" dir="ltr">
                      {result.isbn}
                    </span>
                  </div>
                </div>
              </div>

              {/* Status Badges: Already in Library + Libby Availability */}
              <div className="flex flex-wrap gap-2">
                {alreadyInLibrary && (
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#285D4D]/12 text-[#285D4D] text-xs font-bold">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    כבר בספרייה שלך!
                  </div>
                )}

                {result.libby?.found ? (
                  <a
                    href={result.libby.directUrl || result.libby.searchUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold transition-colors ${
                      result.libby.isAvailable
                        ? "bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100"
                        : "bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100"
                    }`}
                  >
                    <span>
                      {result.libby.isAvailable
                        ? `זמין עכשיו בחינם בליבי (${result.libby.availableCopies}/${result.libby.ownedCopies})`
                        : result.libby.estimatedWaitDays
                        ? `בליבי · המתנה ~${result.libby.estimatedWaitDays} ימים`
                        : "קיים בליבי (ברשימת המתנה)"}
                    </span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                ) : (
                  <a
                    href={buildEvritSearchUrl(
                      result.title || "",
                      result.author || ""
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#FAF7F2] border border-[#EAE1D4] text-[#524942] text-xs font-semibold hover:bg-[#EFE7DA]"
                  >
                    <span>חיפוש באפליקציית עברית</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>

              {/* Actions */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                {!alreadyInLibrary && (
                  <button
                    type="button"
                    disabled={saving || saved}
                    onClick={() => void handleSaveWant()}
                    className={`h-10 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                      saved
                        ? "bg-[#285D4D] text-white"
                        : "bg-[#B85038] hover:bg-[#973D28] text-white"
                    } disabled:opacity-75`}
                  >
                    {saving ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : saved ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <BookmarkPlus className="w-3.5 h-3.5" />
                    )}
                    {saved ? 'נשמר ב"רוצה לקרוא"' : 'שמירה ל"רוצה לקרוא"'}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    onOpenFullForm(result);
                  }}
                  className="h-10 rounded-xl bg-[#FAF7F2] hover:bg-[#EFE7DA] border border-[#DED3C3] text-[#231F1D] text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  <Pencil className="w-3.5 h-3.5 text-[#B85038]" />
                  {alreadyInLibrary ? "פתיחה בטופס הוספה" : "דירוג / הוספה מלאה"}
                </button>
              </div>

              <button
                type="button"
                onClick={handleRescan}
                className="w-full h-9 rounded-xl text-xs font-semibold text-[#6C6259] hover:text-[#231F1D] hover:bg-[#FAF7F2] flex items-center justify-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                סריקת ספר נוסף
              </button>
            </div>
          )}

          {/* Manual Danacode / ISBN Input Fallback */}
          {!result && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (manualIsbn.trim()) {
                  void lookupCode(manualIsbn);
                }
              }}
              className="bg-white rounded-2xl border border-[#EAE1D4] p-3 space-y-2"
            >
              <label className="text-[11px] font-semibold text-[#6C6259] block">
                או הקלדת דאנאקוד / ISBN ידנית (המספר שמתחת לברקוד):
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  dir="ltr"
                  inputMode="numeric"
                  value={manualIsbn}
                  onChange={(e) => setManualIsbn(e.target.value)}
                  placeholder="362-60278 / 9789655740462"
                  className="flex-1 h-10 px-3 rounded-xl bg-[#FAF7F2] border border-[#DED3C3] focus:border-[#B85038] outline-none text-[16px] sm:text-xs font-mono"
                />
                <button
                  type="submit"
                  disabled={lookupLoading || !manualIsbn.trim()}
                  className="h-10 px-3.5 rounded-xl bg-[#231F1D] hover:bg-[#3A3431] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 shrink-0"
                >
                  <Search className="w-3.5 h-3.5" />
                  חיפוש
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
