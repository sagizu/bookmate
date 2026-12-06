"use client";

import type { Book } from "@/types/book";
import type { ReadingStats } from "@/lib/stats";

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function wrapRtlText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines && words.join(" ").length > lines.join(" ").length) {
    lines[maxLines - 1] = `${lines[maxLines - 1].slice(0, -1)}…`;
  }
  return lines;
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Canvas export failed"));
      },
      "image/png",
      0.95
    );
  });
}

/**
 * Generate a 1080x1350 Hebrew RTL "BookMate Wrapped" PNG card (100% client-side, $0).
 */
export async function generateWrappedCardBlob(
  stats: ReadingStats,
  periodLabel: string,
  userName?: string
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D context unavailable");

  // Warm parchment background gradient
  const bg = ctx.createLinearGradient(0, 0, 1080, 1350);
  bg.addColorStop(0, "#FAF5EC");
  bg.addColorStop(0.55, "#F6EDE0");
  bg.addColorStop(1, "#EFE0CC");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1080, 1350);

  // Decorative terracotta & forest-green soft circles
  ctx.fillStyle = "rgba(184, 80, 56, 0.08)";
  ctx.beginPath();
  ctx.arc(960, 160, 260, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "rgba(40, 93, 77, 0.07)";
  ctx.beginPath();
  ctx.arc(140, 1180, 280, 0, Math.PI * 2);
  ctx.fill();

  // Inner white card
  drawRoundedRect(ctx, 64, 64, 952, 1222, 48);
  ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#E6D9C7";
  ctx.stroke();

  ctx.direction = "rtl";
  ctx.textAlign = "right";

  // Top Brand Badge
  drawRoundedRect(ctx, 690, 116, 260, 54, 27);
  ctx.fillStyle = "#B85038";
  ctx.fill();
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "700 26px Heebo, Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("BookMate · סיכום קריאה", 820, 152);

  // Title
  ctx.textAlign = "right";
  ctx.fillStyle = "#231F1D";
  ctx.font = "700 62px 'Frank Ruhl Libre', Georgia, serif";
  const firstName =
    userName && !userName.startsWith("מצב ") ? userName.split(" ")[0] : "";
  ctx.fillText(
    firstName ? `השנה של ${firstName} בספרים` : "סיכום הקריאה שלי",
    950,
    250
  );

  ctx.fillStyle = "#6C6259";
  ctx.font = "500 32px Heebo, Arial, sans-serif";
  ctx.fillText(periodLabel, 950, 302);

  // 2x2 Metric Grid
  const cards = [
    {
      label: "ספרים שנקראו",
      value: String(stats.booksReadCount),
      accent: "#B85038",
    },
    {
      label: "סה״כ עמודים",
      value:
        stats.totalPages > 0
          ? stats.totalPages.toLocaleString("he-IL")
          : "—",
      accent: "#285D4D",
    },
    {
      label: "ציון ממוצע",
      value: stats.avgRating !== null ? `${stats.avgRating}/10 ★` : "—",
      accent: "#D98A2B",
    },
    {
      label: "חיסכון בליבי",
      value:
        stats.libbyCount > 0
          ? `~₪${(stats.libbyCount * 42).toLocaleString("he-IL")}`
          : `${stats.masterpiecesCount} ספרי מופת`,
      accent: "#285D4D",
    },
  ];

  cards.forEach((card, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    // RTL: col 0 on right, col 1 on left
    const x = col === 0 ? 556 : 128;
    const y = 356 + row * 214;
    drawRoundedRect(ctx, x, y, 396, 184, 30);
    ctx.fillStyle = "#FAF7F2";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#EAE1D4";
    ctx.stroke();

    ctx.textAlign = "right";
    ctx.fillStyle = "#6C6259";
    ctx.font = "600 28px Heebo, Arial, sans-serif";
    ctx.fillText(card.label, x + 360, y + 60);

    ctx.fillStyle = card.accent;
    ctx.font = "800 58px Heebo, Arial, sans-serif";
    ctx.fillText(card.value, x + 360, y + 140);
  });

  // Top Genre & Highlight Book Box
  drawRoundedRect(ctx, 128, 804, 824, 310, 32);
  ctx.fillStyle = "#231F1D";
  ctx.fill();

  ctx.textAlign = "right";
  const topGenre = stats.genreBreakdown[0]?.genre;
  ctx.fillStyle = "#E6B07B";
  ctx.font = "600 26px Heebo, Arial, sans-serif";
  ctx.fillText("תובנות מהמדף", 904, 864);

  ctx.fillStyle = "#FFFFFF";
  ctx.font = "700 36px Heebo, Arial, sans-serif";
  let lineY = 928;
  if (topGenre && topGenre !== "ללא ז'אנר") {
    ctx.fillText(`ז'אנר מוביל: ${topGenre}`, 904, lineY);
    lineY += 66;
  }
  if (stats.topBooks[0]) {
    const topLine = `ספר השנה: "${stats.topBooks[0].title}" (${stats.topBooks[0].rating}/10 ★)`;
    const wrapped = wrapRtlText(ctx, topLine, 740, 2);
    for (const ln of wrapped) {
      ctx.fillText(ln, 904, lineY);
      lineY += 52;
    }
  } else {
    ctx.fillText("הספרייה האישית שלי ב-BookMate", 904, lineY);
  }

  // Footer
  ctx.textAlign = "center";
  ctx.fillStyle = "#7D7166";
  ctx.font = "600 26px Heebo, Arial, sans-serif";
  ctx.fillText("bookmate-il.vercel.app · הספרייה האישית והמלצות AI", 540, 1226);

  return canvasToBlob(canvas);
}

/**
 * Generate a 1080x1350 Hebrew RTL single-book recommendation PNG card.
 */
export async function generateBookRecCardBlob(book: Book): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D context unavailable");

  const bg = ctx.createLinearGradient(0, 0, 1080, 1350);
  bg.addColorStop(0, "#FAF5EC");
  bg.addColorStop(1, "#EDE0CE");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1080, 1350);

  drawRoundedRect(ctx, 64, 64, 952, 1222, 48);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#E6D9C7";
  ctx.stroke();

  ctx.direction = "rtl";

  // Top Pill
  drawRoundedRect(ctx, 660, 120, 290, 56, 28);
  ctx.fillStyle = "#285D4D";
  ctx.fill();
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "700 26px Heebo, Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("המלצת ספר · BookMate", 805, 157);

  ctx.textAlign = "right";

  // Series / Genre eyebrow
  const eyebrow = [
    book.seriesName
      ? `${book.seriesName}${book.seriesOrder ? ` #${book.seriesOrder}` : ""}`
      : null,
    book.genre,
  ]
    .filter(Boolean)
    .join(" · ");

  if (eyebrow) {
    ctx.fillStyle = "#B85038";
    ctx.font = "700 32px Heebo, Arial, sans-serif";
    ctx.fillText(eyebrow, 950, 260);
  }

  // Book Title (wrapped up to 3 lines)
  ctx.fillStyle = "#231F1D";
  ctx.font = "700 76px 'Frank Ruhl Libre', Georgia, serif";
  const titleLines = wrapRtlText(ctx, book.title, 820, 3);
  let y = 360;
  for (const ln of titleLines) {
    ctx.fillText(ln, 950, y);
    y += 92;
  }

  // Author
  if (book.author) {
    ctx.fillStyle = "#6C6259";
    ctx.font = "600 38px Heebo, Arial, sans-serif";
    ctx.fillText(`מאת ${book.author}`, 950, y + 18);
    y += 88;
  }

  // Rating Badge
  if (book.rating !== null) {
    drawRoundedRect(ctx, 620, y + 10, 330, 92, 26);
    ctx.fillStyle = "#FEF3DF";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#E8C38A";
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.fillStyle = "#9A5D12";
    ctx.font = "800 46px Heebo, Arial, sans-serif";
    ctx.fillText(`הציון שלי: ${book.rating}/10 ★`, 785, y + 72);
    y += 140;
  } else {
    y += 40;
  }

  // Personal Notes Box
  if (book.notes?.trim()) {
    const boxY = Math.min(y + 20, 820);
    drawRoundedRect(ctx, 128, boxY, 822, 270, 32);
    ctx.fillStyle = "#FAF7F2";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#EAE1D4";
    ctx.stroke();

    ctx.textAlign = "right";
    ctx.fillStyle = "#3B332E";
    ctx.font = "500 34px Heebo, Arial, sans-serif";
    const noteLines = wrapRtlText(ctx, `״${book.notes.trim()}״`, 740, 4);
    let ny = boxY + 72;
    for (const ln of noteLines) {
      ctx.fillText(ln, 904, ny);
      ny += 52;
    }
  }

  // Footer
  ctx.textAlign = "center";
  ctx.fillStyle = "#7D7166";
  ctx.font = "600 26px Heebo, Arial, sans-serif";
  ctx.fillText("bookmate-il.vercel.app · לנהל ולגלות ספרים בעברית", 540, 1226);

  return canvasToBlob(canvas);
}

/**
 * Share a generated PNG card via Web Share API (WhatsApp / Instagram Stories on mobile),
 * or cleanly download the PNG on desktop browsers.
 */
export async function shareOrDownloadCard(
  blob: Blob,
  filename: string,
  title: string,
  text: string
): Promise<"shared" | "downloaded"> {
  const file = new File([blob], filename, { type: "image/png" });
  try {
    if (
      typeof navigator !== "undefined" &&
      navigator.share &&
      navigator.canShare &&
      navigator.canShare({ files: [file] })
    ) {
      await navigator.share({ title, text, files: [file] });
      return "shared";
    }
  } catch (err) {
    if ((err as Error)?.name === "AbortError") {
      return "shared";
    }
  }

  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  return "downloaded";
}
