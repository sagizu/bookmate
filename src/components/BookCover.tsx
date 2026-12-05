"use client";

import { useEffect, useState } from "react";
import { BookOpen } from "lucide-react";

const COVER_GRADIENTS = [
  "from-[#B85038] to-[#8C3723]",
  "from-[#2E5A4C] to-[#1D3E34]",
  "from-[#3B4C8A] to-[#263360]",
  "from-[#8C5B32] to-[#613C1E]",
  "from-[#6D466B] to-[#492C47]",
  "from-[#35637A] to-[#214254]",
];

function pickGradient(title: string): string {
  let hash = 0;
  for (let i = 0; i < title.length; i++) {
    hash = (hash * 31 + title.charCodeAt(i)) | 0;
  }
  return COVER_GRADIENTS[Math.abs(hash) % COVER_GRADIENTS.length];
}

interface BookCoverProps {
  title: string;
  author?: string;
  coverUrl?: string | null;
  size?: "xs" | "sm" | "md" | "lg";
}

export function BookCover({
  title,
  author,
  coverUrl,
  size = "md",
}: BookCoverProps) {
  const [imgError, setImgError] = useState(false);

  // Reset image error whenever a new coverUrl is selected
  useEffect(() => {
    setImgError(false);
  }, [coverUrl]);

  const dims =
    size === "xs"
      ? "w-9 h-13 rounded-md"
      : size === "sm"
      ? "w-11 h-16 rounded-lg"
      : size === "lg"
      ? "w-24 h-36 rounded-xl"
      : "w-16 h-24 rounded-xl";

  if (coverUrl && !imgError) {
    return (
      <div
        className={`${dims} shrink-0 overflow-hidden bg-[#EFE8DC] shadow-sm ring-1 ring-black/5`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={coverUrl}
          alt={title}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      className={`${dims} shrink-0 bg-gradient-to-br ${pickGradient(title)} text-white/95 shadow-sm ring-1 ring-black/10 flex flex-col justify-between p-1.5 relative overflow-hidden`}
    >
      <div className="absolute inset-y-0 right-0 w-1 bg-black/20" />
      <BookOpen className="w-3 h-3 opacity-75 shrink-0" />
      <div className="overflow-hidden">
        <p className="font-serif-he text-[9px] leading-tight font-bold line-clamp-3">
          {title}
        </p>
        {size !== "sm" && size !== "xs" && author && (
          <p className="text-[8px] opacity-75 truncate mt-0.5">{author}</p>
        )}
      </div>
    </div>
  );
}
