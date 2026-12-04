import type { SongCategory } from '@/constants/categories';
import { normalizeKey } from '@/music/chordParser';
import { renumberVerses } from '@/music/combine';
import { parseHymnHeader } from '@/music/hymnHeader';
import { extractLikelyOriginalKey, parseOcrTextToStructure } from '@/music/ocrParser';
import type { CreateSongPayload } from '@/services/songs';

/** One hymn as the API reads it from a hymnal PDF. */
export interface HymnalEntry {
  /** Heading as printed: "120 DEPENDÊNCIA. G 3/4". */
  header: string;
  /** Chord sheet, heading on the first line. */
  text: string;
  pages: number[];
}

export interface ImportedHymn {
  /** "120", "110A". */
  number: string;
  timeSignature: string | null;
  pages: number[];
  song: CreateSongPayload;
  /** What the reading could not settle, for the review list. */
  warnings: string[];
}

// "120 DEPENDÊNCIA. G 3/4", "110-A CRER E OBSERVAR. E 3/4",
// "68 NECESSIDADE. D - 2/2" (D minor), "342 COMUNHÃO. B- 4/4 (1a Música)",
// "281 JESUS TRIUNFANTE. 4/4" (no key).
const HEADING_REGEX =
  /^(\d{1,4})\s*(?:-\s*([A-Z])\s+)?(.+?)[\s.,]+(?:([A-G][#b]?)\s*(-|m)?\s+)?(\d+\s*\/\s*\d+(?:\s+\d+\/\d+)?)\s*[,.]?\s*(.*)$/;

const LOWER_WORDS = new Set([
  'a', 'à', 'ao', 'as', 'com', 'da', 'das', 'de', 'do', 'dos', 'e', 'em', 'na', 'nas', 'no', 'nos',
  'o', 'os', 'ou', 'para', 'pela', 'pelo', 'por',
]);

const titleCase = (text: string) =>
  text
    .replace(/[.]+$/, '')
    .toLocaleLowerCase('pt-BR')
    .split(/\s+/)
    .filter(Boolean)
    .map((word, index) =>
      index > 0 && LOWER_WORDS.has(word) ? word : word.charAt(0).toLocaleUpperCase('pt-BR') + word.slice(1),
    )
    .join(' ');

function readHeading(header: string) {
  const match = header.trim().match(HEADING_REGEX);
  if (!match) return null;
  const [, digits, letter, rawTitle, root, minor, time, extra] = match;
  const number = digits + (letter ?? '');
  // "CRISTO VIVE ! RESSURGIU!." -> "Cristo Vive! Ressurgiu!"
  const cleanTitle = rawTitle.replace(/\s*!/g, '!').replace(/[.!]+$/, (end) => (end.includes('!') ? '!' : ''));
  const title = (parseHymnHeader(`${number} ${cleanTitle}`)?.title ?? titleCase(cleanTitle)) + (extra ? ` ${extra}` : '');
  return {
    number,
    title,
    key: root ? root + (minor ? 'm' : '') : null,
    timeSignature: time.replace(/\s+/g, ' '),
  };
}

/** Converts a hymn read from a PDF with the same parser as the photo import. */
export function hymnalEntryToSong(entry: HymnalEntry, category: SongCategory | null = 'hymn'): ImportedHymn {
  const warnings: string[] = [];
  const heading = readHeading(entry.header);
  if (!heading) warnings.push('Cabeçalho não reconhecido');

  const body = entry.text.split('\n').slice(1).join('\n');
  let structureJson: CreateSongPayload['structureJson'];
  try {
    structureJson = renumberVerses(parseOcrTextToStructure(body));
  } catch {
    structureJson = { sections: [] };
    warnings.push('Sem letra');
  }

  const originalKey =
    (heading?.key && normalizeKey(heading.key)) || extractLikelyOriginalKey(structureJson) || '';
  if (!originalKey) warnings.push('Tom não encontrado');
  const hasChords = structureJson.sections.some((section) =>
    section.lines.some((line) => line.items.some((item) => item.type === 'chord')),
  );
  if (structureJson.sections.length > 0 && !hasChords) warnings.push('Sem cifras');

  const fallbackNumber = entry.header.match(/^\d+/)?.[0] ?? '';
  return {
    number: heading?.number ?? fallbackNumber,
    timeSignature: heading?.timeSignature ?? null,
    pages: entry.pages,
    song: {
      title: heading ? `${heading.number} ${heading.title}` : titleCase(entry.header),
      originalKey,
      category,
      structureJson,
    },
    warnings,
  };
}
