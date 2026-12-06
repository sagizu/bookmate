import { describe, expect, it } from "vitest";
import { parseFreeTextBookList, parseGoodreadsCsv } from "@/lib/import-books";

describe("parseGoodreadsCsv", () => {
  it("parses RFC-4180 Goodreads CSV with ratings, shelves, dates, pages, and parenthesized series", () => {
    const csv = [
      'Book Id,Title,Author,My Rating,Number of Pages,Date Read,Exclusive Shelf,My Review',
      '1,"Project Hail Mary",Andy Weir,5,476,2026/02/14,read,"Amazing sci-fi, loved Rocky!"',
      '2,"The Housemaid (The Housemaid, #1)",Freida McFadden,4,336,2026/01/05,read,""',
      '3,"Dune Messiah (Dune #2)",Frank Herbert,0,256,,to-read,""',
      '4,"Slow Book",Some Author,2,500,,did-not-finish,"Too slow"',
      '5,"Current Read",Jane Doe,0,300,,currently-reading,""',
    ].join("\n");

    const books = parseGoodreadsCsv(csv);
    expect(books).toHaveLength(5);

    expect(books[0]).toMatchObject({
      title: "Project Hail Mary",
      author: "Andy Weir",
      rating: 10,
      pages: 476,
      finishedAt: "2026-02-14",
      status: "read",
      notes: "Amazing sci-fi, loved Rocky!",
    });

    expect(books[1]).toMatchObject({
      title: "The Housemaid",
      seriesName: "The Housemaid",
      seriesOrder: 1,
      rating: 8,
      status: "read",
    });

    expect(books[2]).toMatchObject({
      title: "Dune Messiah",
      seriesName: "Dune",
      seriesOrder: 2,
      rating: null,
      status: "want_to_read",
    });

    expect(books[3]).toMatchObject({
      title: "Slow Book",
      rating: 4,
      status: "dnf",
    });

    expect(books[4]).toMatchObject({
      title: "Current Read",
      status: "reading",
    });
  });

  it("handles UTF-8 BOM and rejects CSV missing a Title column", () => {
    const bad = "\uFEFFName,Writer\nFoo,Bar";
    expect(parseGoodreadsCsv(bad)).toEqual([]);
  });
});

describe("parseFreeTextBookList", () => {
  it("parses bulleted/numbered Hebrew book lines with optional author separators", () => {
    const raw = `
      1. פרויקט הייל מרי - אנדי ויר
      • שלוש קומות — אשכול נבו
      - חוכמת הבייגלה מאת אילן הייטנר
      ספר בודד בלי מחבר
    `;
    const list = parseFreeTextBookList(raw, "want_to_read");
    expect(list).toHaveLength(4);
    expect(list[0]).toMatchObject({
      title: "פרויקט הייל מרי",
      author: "אנדי ויר",
      status: "want_to_read",
    });
    expect(list[1]).toMatchObject({
      title: "שלוש קומות",
      author: "אשכול נבו",
    });
    expect(list[2]).toMatchObject({
      title: "חוכמת הבייגלה",
      author: "אילן הייטנר",
    });
    expect(list[3]).toMatchObject({
      title: "ספר בודד בלי מחבר",
      author: "",
    });
  });
});
