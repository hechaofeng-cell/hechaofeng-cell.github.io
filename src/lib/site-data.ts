export interface Project {
  id: string;
  title: string;
  summary: string;
  tags: string[];
  status: string;
  year: number;
  githubUrl: string;
  demoUrl: string;
  featured: boolean;
}

interface ShelfEntry {
  id: string;
  title: string;
  note: string;
}

export interface ShelfCustomItem {
  id: string;
  title: string;
  tag?: string;
  meta?: string;
  note: string;
}

export interface ShelfCustomCategory {
  id: string;
  title: string;
  label?: string;
  items: ShelfCustomItem[];
}

export interface Shelf {
  books: (ShelfEntry & { author: string; status: string; lang: string })[];
  games: (ShelfEntry & { platform: string; status: string })[];
  badminton: (ShelfEntry & { date: string })[];
  custom?: ShelfCustomCategory[];
}

export interface About {
  headline: string;
  paragraphs: string[];
  habits: { title: string; note: string }[];
  skills: { title: string; items: string[] }[];
  colophon: string;
}
