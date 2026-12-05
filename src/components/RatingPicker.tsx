"use client";

import { Star } from "lucide-react";

const RATING_LABELS: Record<number, string> = {
  1: "לא התחברתי בכלל",
  2: "מאכזב",
  3: "חלש",
  4: "פחות אהבתי",
  5: "סביר",
  6: "חביב",
  7: "טוב מאוד",
  8: "אהבתי מאוד!",
  9: "מעולה ממש!",
  10: "יצירת מופת!",
};

interface RatingPickerProps {
  value: number | null;
  onChange: (val: number | null) => void;
  compact?: boolean;
}

export function RatingPicker({
  value,
  onChange,
  compact = false,
}: RatingPickerProps) {
  if (compact) {
    return (
      <div className="grid grid-cols-5 gap-1.5 pt-2" dir="ltr">
        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((num) => {
          const active = value === num;
          const isHigh = num >= 8;
          return (
            <button
              key={num}
              type="button"
              onClick={() => onChange(active ? null : num)}
              className={`h-9 rounded-lg font-semibold text-xs transition-all active:scale-95 ${
                active
                  ? isHigh
                    ? "bg-[#B85038] text-white shadow-xs"
                    : "bg-[#231F1D] text-white shadow-xs"
                  : "bg-[#F4EFE7] text-[#3B332E] hover:bg-[#EAE1D4]"
              }`}
            >
              {num}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between">
        <label className="text-sm font-medium text-[#231F1D] flex items-center gap-1.5">
          <Star className="w-4 h-4 text-[#D98A2B] fill-[#D98A2B]" />
          ציון (1–10)
        </label>
        <div className="flex items-center gap-2">
          {value !== null && (
            <span className="text-xs font-medium text-[#B85038] bg-[#B85038]/10 px-2.5 py-0.5 rounded-full">
              {value}/10 · {RATING_LABELS[value]}
            </span>
          )}
          {value !== null && (
            <button
              type="button"
              onClick={() => onChange(null)}
              className="text-xs text-[#6C6259] hover:text-[#231F1D] underline"
            >
              איפוס
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-5 gap-1.5" dir="ltr">
        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((num) => {
          const active = value === num;
          const isHigh = num >= 8;
          return (
            <button
              key={num}
              type="button"
              onClick={() => onChange(active ? null : num)}
              className={`h-11 rounded-xl font-semibold text-sm transition-all active:scale-95 ${
                active
                  ? isHigh
                    ? "bg-[#B85038] text-white shadow-sm ring-2 ring-[#B85038]/30"
                    : "bg-[#231F1D] text-white shadow-sm"
                  : "bg-[#F4EFE7] text-[#3B332E] hover:bg-[#EAE1D4]"
              }`}
            >
              {num}
            </button>
          );
        })}
      </div>
    </div>
  );
}
