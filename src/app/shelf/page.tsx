import type { Metadata } from "next";
import Link from "next/link";
import { BookOpen, BookmarkPlus, ExternalLink, Sparkles, Star } from "lucide-react";
import { buildEvritSearchUrl, buildGoodreadsUrl } from "@/lib/book-urls";
import { buildAddBookDeepLink, decodeSharedShelf } from "@/lib/shelf-share";

interface ShelfPageProps {
  searchParams: Promise<{ d?: string }>;
}

export async function generateMetadata({
  searchParams,
}: ShelfPageProps): Promise<Metadata> {
  const params = await searchParams;
  const shelf = decodeSharedShelf(params.d);
  if (!shelf) {
    return {
      title: "מדף מומלצים — BookMate",
    };
  }
  const title = `המדף המומלץ של ${shelf.n} — BookMate`;
  const description = `${shelf.b.length} ספרים אהובים במיוחד — אפשר לשמור כל ספר לרשימת "רוצה לקרוא" בלחיצה.`;
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      siteName: "BookMate",
      locale: "he_IL",
      type: "website",
    },
  };
}

export default async function SharedShelfPage({ searchParams }: ShelfPageProps) {
  const params = await searchParams;
  const shelf = decodeSharedShelf(params.d);

  if (!shelf) {
    return (
      <main className="min-h-dvh flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-md bg-white rounded-3xl p-7 border border-[#EAE1D4] shadow-sm text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-[#FAF7F2] border border-[#EAE1D4] mx-auto flex items-center justify-center text-[#B85038]">
            <BookOpen className="w-7 h-7" />
          </div>
          <h1 className="font-serif-he text-2xl font-bold text-[#231F1D]">
            הקישור למדף אינו תקין או פג תוקף
          </h1>
          <p className="text-xs text-[#6C6259] leading-relaxed">
            אפשר לפתוח את BookMate בחינם, לנהל את הספרייה האישית ולקבל המלצות AI בעברית.
          </p>
          <Link
            href="/"
            className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-2xl bg-[#B85038] hover:bg-[#973D28] text-white text-sm font-semibold shadow-sm"
          >
            <Sparkles className="w-4 h-4" />
            מעבר ל-BookMate
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-dvh max-w-2xl mx-auto px-4 py-6 space-y-5">
      {/* Header Card */}
      <header className="bg-gradient-to-l from-[#B85038]/12 via-white to-[#285D4D]/10 rounded-3xl p-5 border border-[#EAE1D4] space-y-3">
        <div className="flex items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-[#231F1D] font-logo font-bold text-lg"
          >
            <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#C75B42] to-[#9E3E28] inline-flex items-center justify-center text-white">
              <BookOpen className="w-4 h-4" />
            </span>
            BookMate
          </Link>
          <Link
            href="/"
            className="h-9 px-3.5 rounded-xl bg-[#231F1D] hover:bg-[#3A3431] text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5" />
            פתיחת ספרייה משלי
          </Link>
        </div>

        <div>
          <h1 className="font-serif-he text-2xl font-bold text-[#231F1D]">
            המדף המומלץ של {shelf.n}
          </h1>
          <p className="text-xs text-[#6C6259] mt-1">
            {shelf.b.length} ספרים אהובים במיוחד · לחיצה על &ldquo;שמירה אצלי&rdquo; תוסיף את הספר ישר לספרייה שלך ב-BookMate.
          </p>
        </div>
      </header>

      {/* Books List */}
      <section className="space-y-3">
        {shelf.b.map((book, idx) => {
          const addLink = buildAddBookDeepLink("", book.t, book.a);
          const evritUrl = buildEvritSearchUrl(book.t, book.a);
          const grUrl = buildGoodreadsUrl(book.t, book.a);
          return (
            <article
              key={`${book.t}-${idx}`}
              className="bg-white rounded-2xl p-4 border border-[#EAE1D4] space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] font-bold text-[#B85038]">
                      #{idx + 1}
                    </span>
                    {book.g && (
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#B85038]/10 text-[#973D28]">
                        {book.g}
                      </span>
                    )}
                  </div>
                  <h2 className="font-serif-he text-lg font-bold text-[#231F1D] mt-0.5">
                    {book.t}
                  </h2>
                  {book.a && (
                    <p className="text-xs text-[#6C6259] mt-0.5">{book.a}</p>
                  )}
                </div>
                {book.r !== null && (
                  <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold bg-[#D98A2B]/15 text-[#9A5D12]">
                    <Star className="w-3.5 h-3.5 fill-current" />
                    {book.r}/10
                  </span>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#F4EFE7] flex-wrap">
                <Link
                  href={addLink}
                  className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[#B85038] hover:bg-[#973D28] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs"
                >
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  שמירה אצלי ב-BookMate
                </Link>

                <div className="flex items-center gap-1.5">
                  <a
                    href={evritUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-[#2F4B8C]/10 text-[#2F4B8C] text-[11px] font-semibold inline-flex items-center gap-1"
                  >
                    עברית
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  <a
                    href={grUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-[#F4EFE7] text-[#5B442A] text-[11px] font-semibold inline-flex items-center gap-1"
                  >
                    Goodreads
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
            </article>
          );
        })}
      </section>
    </main>
  );
}
