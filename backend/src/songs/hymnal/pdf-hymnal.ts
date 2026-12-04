import type { Glyph, HymnalEntry, Line } from './hymnal-layout';
import { pageLines, splitHymnalLines } from './hymnal-layout';

// Relative glyph widths of a Times-like serif (1/1000 em). pdf.js gives the
// width of each text run, not of each character: these spread it over the
// characters so the chords can be lined up with the right syllable.
const WIDTHS: Record<string, number> = {
  ' ': 250,
  a: 444,
  b: 500,
  c: 444,
  d: 500,
  e: 444,
  f: 333,
  g: 500,
  h: 500,
  i: 278,
  j: 278,
  k: 500,
  l: 278,
  m: 778,
  n: 500,
  o: 500,
  p: 500,
  q: 500,
  r: 333,
  s: 389,
  t: 278,
  u: 500,
  v: 500,
  w: 722,
  x: 500,
  y: 500,
  z: 444,
  A: 722,
  B: 667,
  C: 667,
  D: 722,
  E: 611,
  F: 556,
  G: 722,
  H: 722,
  I: 333,
  J: 389,
  K: 722,
  L: 611,
  M: 889,
  N: 722,
  O: 722,
  P: 556,
  Q: 722,
  R: 667,
  S: 556,
  T: 611,
  U: 722,
  V: 722,
  W: 944,
  X: 722,
  Y: 722,
  Z: 611,
  ',': 250,
  '.': 250,
  ';': 278,
  ':': 278,
  '!': 333,
  '?': 444,
  '-': 333,
  '(': 333,
  ')': 333,
  '/': 278,
  '#': 500,
  "'": 333,
  '’': 333,
  '"': 444,
  '“': 444,
  '”': 444,
  '—': 1000,
  '–': 500,
};

function glyphWidth(character: string): number {
  if (/\d/.test(character)) return 500;
  const base = character.normalize('NFD').charAt(0);
  return WIDTHS[character] ?? WIDTHS[base] ?? 500;
}

interface PdfTextItem {
  str: string;
  transform: number[];
  width: number;
  fontName: string;
}

/**
 * Text lines of every page, from the PDF's own text (not OCR). Each page's
 * characters are turned into lines right away, to keep memory low.
 */
export async function readPdfLines(data: Uint8Array): Promise<Line[]> {
  // ES module: with "module": "nodenext" this stays a real import() in the
  // CommonJS build.
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loadingTask = pdfjs.getDocument({
    data,
    fontExtraProperties: true,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  });
  const pdf = await loadingTask.promise;

  const lines: Line[] = [];
  // Real font names (…-BoldMT, …-ItalicMT), by pdf.js font id. They are only
  // known once a page's drawing operations are loaded, which is costly, so
  // that is done only for pages that use a font not seen yet.
  const fontNames = new Map<string, string>();
  try {
    for (let number = 1; number <= pdf.numPages; number += 1) {
      const page = await pdf.getPage(number);
      const content = await page.getTextContent();
      const [, , width, height] = page.view;
      const fontIds = Object.keys(content.styles);
      if (fontIds.some((id) => !fontNames.has(id))) {
        await page.getOperatorList();
        for (const id of fontIds) {
          let name = '';
          try {
            name = String(
              (page.commonObjs.get(id) as { name?: string })?.name ?? '',
            );
          } catch {
            // font not loaded: read as regular text
          }
          fontNames.set(id, name);
        }
      }

      const glyphs: Glyph[] = [];
      for (const item of content.items as PdfTextItem[]) {
        if (!('str' in item) || !item.str) continue;
        const [scaleX, , , scaleY, x, y] = item.transform;
        const size = Math.abs(scaleY) || Math.abs(scaleX);
        const name = fontNames.get(item.fontName) ?? '';
        const bold = /bold|black|heavy|semibold/i.test(name);
        const italic = /italic|oblique/i.test(name);
        const characters = [...item.str];
        const total = characters.reduce(
          (sum, character) => sum + glyphWidth(character),
          0,
        );
        const scale = total > 0 ? item.width / total : 0;
        let cursor = x;
        for (const character of characters) {
          const advance = glyphWidth(character) * scale;
          glyphs.push({
            text: character,
            x0: cursor,
            x1: cursor + advance,
            top: height - y - size,
            size,
            bold,
            italic,
          });
          cursor += advance;
        }
      }
      lines.push(...pageLines({ width, height, glyphs }, number));
      page.cleanup();
    }
  } finally {
    await loadingTask.destroy();
  }
  return lines;
}

export async function readHymnalPdf(data: Uint8Array): Promise<HymnalEntry[]> {
  return splitHymnalLines(await readPdfLines(data));
}
