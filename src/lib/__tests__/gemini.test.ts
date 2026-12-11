import { describe, expect, it } from "vitest";
import { detectRequestedGenre, getModelCandidates } from "@/lib/gemini";

describe("detectRequestedGenre", () => {
  it("detects explicit Hebrew and English genre requests", () => {
    expect(detectRequestedGenre("מדע בדיוני")).toBe("מדע בדיוני ופנטזיה");
    expect(detectRequestedGenre("רוצה ספר פנטזיה סוחף")).toBe("מדע בדיוני ופנטזיה");
    expect(detectRequestedGenre("רומן היסטורי על מלחמת העולם")).toBe("רומן היסטורי");
    expect(detectRequestedGenre("ביוגרפיה מעוררת השראה")).toBe("ביוגרפיה וזיכרונות");
    expect(detectRequestedGenre("ספר עיון או פסיכולוגיה")).toBe("עיון ופסיכולוגיה");
    expect(detectRequestedGenre("קומדיה קלילה ומצחיקה")).toBe("הומור וקליל");
  });

  it("ignores negated genres like 'בלי רומנטיקה' or 'ללא מתח', and stops negation at conjunctions", () => {
    expect(detectRequestedGenre("מתח פסיכולוגי בלי רומנטיקה")).toBe("מתח ומסתורין");
    expect(detectRequestedGenre("לא כבד אבל רומן היסטורי")).toBe("רומן היסטורי");
    expect(detectRequestedGenre("ספר היסטוריה על יוון העתיקה")).toBe("עיון ופסיכולוגיה");
    expect(detectRequestedGenre("סיפור משפחתי ללא מתח ואלימות")).toBeNull();
    expect(detectRequestedGenre("ספר קצר לסופ״ש")).toBeNull();
  });
});

describe("getModelCandidates", () => {
  it("prioritizes fast reliable Flash models with dual lite fallbacks", () => {
    const prev = process.env.GEMINI_MODEL;
    delete process.env.GEMINI_MODEL;
    try {
      expect(getModelCandidates()).toEqual([
        "gemini-3.6-flash",
        "gemini-3-flash-preview",
        "gemini-3.1-flash-lite",
        "gemini-3.5-flash-lite",
      ]);
    } finally {
      if (prev !== undefined) process.env.GEMINI_MODEL = prev;
    }
  });
});
