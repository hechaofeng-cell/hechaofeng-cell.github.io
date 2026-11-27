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

export interface Shelf {
  books: (ShelfEntry & { author: string; status: string; lang: string })[];
  games: (ShelfEntry & { platform: string; status: string })[];
  badminton: (ShelfEntry & { date: string })[];
}

export interface About {
  headline: string;
  paragraphs: string[];
  habits: { title: string; note: string }[];
  skills: { title: string; items: string[] }[];
  colophon: string;
}
