import {
  getCollection,
  getEntry,
  type CollectionEntry,
} from "astro:content";
import { calculateReadingStats } from "./wordCount";

export type BookEntry = CollectionEntry<"books">;
export type ChapterEntry = CollectionEntry<"chapters">;

export interface BookWithChapters {
  book: BookEntry;
  chapters: ChapterEntry[];
}

const compareBooksByUpdated = (a: BookEntry, b: BookEntry) =>
  b.data.updated.getTime() - a.data.updated.getTime() ||
  a.data.title.localeCompare(b.data.title, "zh-CN");

const compareChapters = (a: ChapterEntry, b: ChapterEntry) =>
  a.data.order - b.data.order || a.id.localeCompare(b.id);

let booksPromise: Promise<BookEntry[]> | undefined;
let chaptersByBookPromise: Promise<Map<string, ChapterEntry[]>> | undefined;

function loadSortedBooks(): Promise<BookEntry[]> {
  if (!booksPromise) {
    booksPromise = getCollection("books").then((books) =>
      [...books].sort(compareBooksByUpdated),
    );
  }
  return booksPromise;
}

function loadChaptersByBook(): Promise<Map<string, ChapterEntry[]>> {
  if (!chaptersByBookPromise) {
    chaptersByBookPromise = getCollection("chapters").then((chapters) => {
      const grouped = new Map<string, ChapterEntry[]>();
      for (const chapter of chapters) {
        const list = grouped.get(chapter.data.book);
        if (list) list.push(chapter);
        else grouped.set(chapter.data.book, [chapter]);
      }
      for (const list of grouped.values()) {
        list.sort(compareChapters);
      }
      return grouped;
    });
  }
  return chaptersByBookPromise;
}

/** Return every book, newest update first. Optionally cap the result length. */
export async function getBooksByUpdated(limit?: number): Promise<BookEntry[]> {
  const books = await loadSortedBooks();
  if (limit === undefined) return books;
  return books.slice(0, Math.max(0, Math.trunc(limit)));
}

/** Alias used by pages that need the full, consistently ordered catalogue. */
export const getAllBooks = getBooksByUpdated;

/** Look up a book by its stable public slug. */
export async function getBookBySlug(
  slug: string,
): Promise<BookEntry | undefined> {
  return getEntry("books", slug);
}

/** Return the lead featured book used by the library home page. */
export async function getFeaturedBook(): Promise<BookEntry | undefined> {
  const books = await getBooksByUpdated();
  return books.find((book) => book.data.featured);
}

/** Return the chapters for a book in their declared reading order. */
export async function getChaptersByBookSlug(
  bookSlug: string,
): Promise<ChapterEntry[]> {
  const grouped = await loadChaptersByBook();
  return grouped.get(bookSlug) ?? [];
}

/** Extract the route-safe chapter slug from a chapter collection entry. */
export function getChapterSlug(chapter: ChapterEntry): string {
  return chapter.id.split("/").at(-1) ?? chapter.id;
}

/** Load a book and its ordered table of contents together. */
export async function getBookWithChapters(
  bookSlug: string,
): Promise<BookWithChapters | undefined> {
  const [book, chapters] = await Promise.all([
    getBookBySlug(bookSlug),
    getChaptersByBookSlug(bookSlug),
  ]);

  if (!book) return undefined;
  return { book, chapters };
}

/** Calculate aggregate word count and reading stats for an entire book */
export function calculateBookStats(chapters: ChapterEntry[]) {
  let totalCharacters = 0;
  for (const chapter of chapters) {
    const stats = calculateReadingStats(chapter.body || "");
    totalCharacters += stats.totalCount;
  }

  let formattedTotal = "";
  if (totalCharacters >= 10000) {
    formattedTotal = (totalCharacters / 10000).toFixed(1).replace(/\.0$/, "") + " 万字";
  } else if (totalCharacters >= 1000) {
    formattedTotal = totalCharacters.toLocaleString("zh-CN") + " 字";
  } else {
    formattedTotal = `${totalCharacters} 字`;
  }

  const estimatedHours = (totalCharacters / 350 / 60).toFixed(1).replace(/\.0$/, "");

  return {
    totalCharacters,
    formattedTotal,
    estimatedHours,
  };
}
