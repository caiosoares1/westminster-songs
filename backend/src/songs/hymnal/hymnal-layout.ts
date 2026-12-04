/**
 * Turns the text of a printed hymnal (two columns per page, a bold heading
 * such as "120 DEPENDÊNCIA. G 3/4", bold chord lines over the lyrics and the
 * chorus in italics) into one plain chord sheet per hymn.
 *
 * Each chord line is re-spaced so that every chord sits at the character of
 * the lyric printed under it, and chorus lines are indented: that is the
 * text the app's chord-sheet parser reads (the same one used for photos).
 */

/** One character on the page, in points from the top-left corner. */
export interface Glyph {
  text: string;
  x0: number;
  x1: number;
  top: number;
  size: number;
  bold: boolean;
  italic: boolean;
}

export interface HymnalPage {
  width: number;
  height: number;
  glyphs: Glyph[];
}

export interface HymnalEntry {
  /** Heading as printed: "120 DEPENDÊNCIA. G 3/4". */
  header: string;
  /** Chord sheet, heading on the first line. */
  text: string;
  /** Pages (1-based) the hymn is printed on. */
  pages: number[];
}

export interface Line {
  top: number;
  text: string;
  /** x of each character of `text`. */
  xs: number[];
  x0: number;
  x1: number;
  bold: boolean;
  italic: boolean;
  page: number;
  /** Distance from the line above in the same column; null at the top. */
  gap: number | null;
}

const HEADER_REGEX = /^(\d{1,3})(?:\s*-\s*[A-Z](?=\s))?\s+\S/;
/** Above this vertical gap (points) a blank line separates stanzas. */
const GAP_BLANK = 16.5;
/** A lyric line printed with no chords leaves an empty chord row (~2 lines). */
const GAP_BLANK_LYRIC = 29;
const CHORUS_INDENT = '    ';
const UNIT_REGEX =
  /[A-G](?:#|b)?(?:maj|dim|aug|sus|add|m|-|\d{1,2}|\+|°|º|[oO](?![a-z]))*(?:\/[A-G](?:#|b)?)?/y;
/** "( E B F# B ) 2A Vez": chords for the repeat, which the app cannot show. */
const REPEAT_CHORDS_REGEX = /\(|\)\s*\d\s*[aAª]|\b\d\s*[aAª]\s*V/;
/** Footer area (page numbers). */
const FOOTER_HEIGHT = 40;

/** "G#4G#" -> [[0, "G#4"], [3, "G#"]]; null when the token isn't made of chords. */
export function splitChordRun(token: string): [number, string][] | null {
  const units: [number, string][] = [];
  let position = 0;
  while (position < token.length) {
    if ('()'.includes(token[position])) {
      position += 1;
      continue;
    }
    UNIT_REGEX.lastIndex = position;
    const match = UNIT_REGEX.exec(token);
    if (!match) return null;
    units.push([position, match[0]]);
    position = UNIT_REGEX.lastIndex;
  }
  return units.length > 0 ? units : null;
}

/** Chords of a chord line with their x; a lone "-" belongs to the chord before it. */
function chordWords(
  text: string,
  xs: number[],
): { units: { x: number; text: string }[]; bad: number; total: number } {
  const words: { text: string; xs: number[] }[] = [];
  let current: { text: string; xs: number[] } | null = null;
  [...text].forEach((character, index) => {
    if (character === ' ') {
      current = null;
      return;
    }
    if (!current) {
      current = { text: '', xs: [] };
      words.push(current);
    }
    current.text += character;
    current.xs.push(xs[index]);
  });

  const merged: { text: string; xs: number[] }[] = [];
  for (const word of words) {
    const previous = merged[merged.length - 1];
    if (previous && /^-+$/.test(word.text)) {
      previous.text += '-';
      previous.xs.push(word.xs[0]);
      continue;
    }
    if (word.text.replace(/[()]/g, '')) merged.push(word);
  }

  const units: { x: number; text: string }[] = [];
  let bad = 0;
  for (const word of merged) {
    const parts = splitChordRun(word.text);
    if (!parts) {
      bad += 1;
      units.push({ x: word.xs[0], text: word.text });
      continue;
    }
    for (const [index, unit] of parts)
      units.push({ x: word.xs[index], text: unit });
  }
  return { units, bad, total: merged.length };
}

function isChordLine(line: Pick<Line, 'text' | 'xs' | 'bold'>): boolean {
  if (!line.bold) return false;
  const { bad, total } = chordWords(line.text, line.xs);
  return total > 0 && bad <= total * 0.2;
}

function groupLines(glyphs: Glyph[], page: number): Line[] {
  const rows: { top: number; glyphs: Glyph[] }[] = [];
  const sorted = [...glyphs].sort(
    (a, b) => Math.round(a.top) - Math.round(b.top) || a.x0 - b.x0,
  );
  for (const glyph of sorted) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(last.top - glyph.top) < 3) last.glyphs.push(glyph);
    else if (glyph.text.trim() || last)
      rows.push({ top: glyph.top, glyphs: [glyph] });
  }

  const lines: Line[] = [];
  for (const row of rows) {
    const glyphsInRow = row.glyphs.sort((a, b) => a.x0 - b.x0);
    let text = '';
    const xs: number[] = [];
    let previous: Glyph | null = null;
    for (const glyph of glyphsInRow) {
      if (glyph.text === ' ') {
        if (text && !text.endsWith(' ')) {
          text += ' ';
          xs.push(glyph.x0);
        }
        previous = glyph;
        continue;
      }
      if (
        previous &&
        previous.text !== ' ' &&
        glyph.x0 - previous.x1 > glyph.size * 0.22 &&
        !text.endsWith(' ')
      ) {
        text += ' ';
        xs.push(previous.x1);
      }
      text += glyph.text;
      xs.push(glyph.x0);
      previous = glyph;
    }
    if (!text.trim()) continue;
    const inked = glyphsInRow.filter((glyph) => glyph.text.trim());
    const share = (flag: 'bold' | 'italic') =>
      inked.filter((glyph) => glyph[flag]).length / inked.length;
    const trimmed = text.trimEnd();
    lines.push({
      top: row.top,
      text: trimmed,
      xs: xs.slice(0, trimmed.length),
      x0: glyphsInRow[0].x0,
      x1: Math.max(...glyphsInRow.map((glyph) => glyph.x1)),
      bold: share('bold') > 0.6,
      italic: share('italic') > 0.6,
      page,
      gap: null,
    });
  }
  lines.forEach((line, index) => {
    line.gap = index > 0 ? line.top - lines[index - 1].top : null;
  });
  return lines;
}

/** Chord line re-spaced to the lyric's character columns. */
function placeChords(chordLine: Line, lyricLine: Line): string {
  const { units } = chordWords(chordLine.text, chordLine.xs);
  const lyricXs = lyricLine.xs;
  const last = lyricXs[lyricXs.length - 1];
  const average =
    lyricXs.length > 1 ? (last - lyricXs[0]) / (lyricXs.length - 1) : 4.5;
  let out = '';
  for (const unit of units) {
    const x = unit.x + 1.5;
    let index = 0;
    lyricXs.forEach((lyricX, position) => {
      if (lyricX <= x) index = position;
    });
    if (x > last + average) {
      index = lyricLine.text.length + Math.floor((x - last) / average);
    }
    if (out && index <= out.length) index = out.length + 1;
    out = out.padEnd(index) + unit.text;
  }
  return out;
}

const titleCase = (text: string) =>
  text
    .toLocaleLowerCase('pt-BR')
    .replace(
      /(^|\s)(\p{L})/gu,
      (_, space: string, letter: string) =>
        space + letter.toLocaleUpperCase('pt-BR'),
    );

const squash = (text: string) => text.replace(/\s+/g, ' ').trim();

function sheetText(header: string, hymnLines: Line[]): string {
  // Chords for the repeat ("( ... ) 2A Vez") are dropped; the main ones stay.
  const lines: Line[] = [];
  for (const line of hymnLines) {
    if (line.bold && /^\s*V(ez|\.)?\s*$/.test(line.text)) continue;
    const repeat = line.bold ? REPEAT_CHORDS_REGEX.exec(line.text) : null;
    if (repeat) {
      const cut = line.text.slice(0, repeat.index).trimEnd();
      if (!cut) continue;
      lines.push({
        ...line,
        text: cut,
        xs: line.xs.slice(0, cut.length),
        gap: Math.min(line.gap ?? 0, GAP_BLANK),
      });
      continue;
    }
    lines.push(line);
  }

  const out = [header, ''];
  let previousLyric: Line | null = null;
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    const limit = line.bold ? GAP_BLANK : GAP_BLANK_LYRIC;
    if (line.gap !== null && line.gap > limit && out[out.length - 1] !== '')
      out.push('');
    const indent = line.italic ? CHORUS_INDENT : '';
    const next = lines[index + 1];

    if (isChordLine(line)) {
      if (next && !next.bold && (next.gap ?? 99) < GAP_BLANK) {
        const nextIndent = next.italic ? CHORUS_INDENT : '';
        out.push(nextIndent + placeChords(line, next), nextIndent + next.text);
        previousLyric = next;
        index += 2;
        continue;
      }
      out.push(
        indent +
          chordWords(line.text, line.xs)
            .units.map((unit) => unit.text)
            .join('  '),
      );
      previousLyric = null;
      index += 1;
      continue;
    }

    if (line.bold) {
      // Part name printed in bold ("LOUVOR", "Coro 3/4").
      if (out[out.length - 1] !== '') out.push('');
      out.push(
        titleCase(
          line.text
            .replace(/\s*\d+\/\d+\s*/g, ' ')
            .trim()
            .replace(/:$/, ''),
        ),
      );
      previousLyric = null;
      index += 1;
      continue;
    }

    // Lyric line with no chords right after a long one: it wrapped.
    if (
      previousLyric &&
      (line.gap ?? 99) < GAP_BLANK &&
      previousLyric.x1 > previousLyric.x0 + 135
    ) {
      out[out.length - 1] += ` ${line.text.trim()}`;
      previousLyric = null;
      index += 1;
      continue;
    }

    out.push(indent + line.text);
    previousLyric = null;
    index += 1;
  }
  return `${out.join('\n').trim()}\n`;
}

/** Lines of one page (1-based number), left column first. */
export function pageLines(page: HymnalPage, number: number): Line[] {
  const glyphs = page.glyphs.filter(
    (glyph) => glyph.top < page.height - FOOTER_HEIGHT,
  );
  const middle = page.width / 2 - 5;
  return [
    ...groupLines(
      glyphs.filter((glyph) => glyph.x0 < middle),
      number,
    ),
    ...groupLines(
      glyphs.filter((glyph) => glyph.x0 >= middle),
      number,
    ),
  ];
}

/** Splits the pages of a hymnal into one chord sheet per hymn. */
export function splitHymnal(pages: HymnalPage[]): HymnalEntry[] {
  return splitHymnalLines(
    pages.flatMap((page, index) => pageLines(page, index + 1)),
  );
}

/** Same as splitHymnal, from the lines of every page in reading order. */
export function splitHymnalLines(stream: Line[]): HymnalEntry[] {
  const hymns: { header: string; lines: Line[]; pages: number[] }[] = [];
  let current: (typeof hymns)[number] | null = null;
  for (const line of stream) {
    const isHeader =
      line.bold &&
      HEADER_REGEX.test(line.text) &&
      !isChordLine(line) &&
      /[A-ZÀ-Ú]{3}/.test(line.text);
    if (isHeader) {
      current = { header: squash(line.text), lines: [], pages: [line.page] };
      hymns.push(current);
      continue;
    }
    if (!current) continue;
    // Heading wrapped onto a second line: "196 GOZO, ESPLENDORES," / "VENTURAS. E 4/4".
    if (
      current.lines.length === 0 &&
      line.bold &&
      !/\d\/\d/.test(current.header) &&
      !isChordLine(line)
    ) {
      current.header += ` ${squash(line.text)}`;
      continue;
    }
    if (!current.pages.includes(line.page)) current.pages.push(line.page);
    current.lines.push(line);
  }

  return hymns.map((hymn) => ({
    header: hymn.header,
    text: sheetText(hymn.header, hymn.lines),
    pages: hymn.pages,
  }));
}
