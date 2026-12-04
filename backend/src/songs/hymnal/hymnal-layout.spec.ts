import { type Glyph, splitChordRun, splitHymnal } from './hymnal-layout';

const SIZE = 10;
const CHAR = 5; // every character 5pt wide in these tests

/** A line of glyphs starting at x, one character every 5pt. */
function line(
  text: string,
  top: number,
  options: { x?: number; bold?: boolean; italic?: boolean } = {},
): Glyph[] {
  const x = options.x ?? 85;
  return [...text].map((character, index) => ({
    text: character,
    x0: x + index * CHAR,
    x1: x + (index + 1) * CHAR,
    top,
    size: SIZE,
    bold: options.bold ?? false,
    italic: options.italic ?? false,
  }));
}

const page = (...lines: Glyph[][]) => ({
  width: 595,
  height: 842,
  glyphs: lines.flat(),
});

describe('splitChordRun', () => {
  it('splits chords printed without spaces', () => {
    expect(splitChordRun('G#4G#')).toEqual([
      [0, 'G#4'],
      [3, 'G#'],
    ]);
    expect(splitChordRun('B-F#B-')?.map(([, chord]) => chord)).toEqual([
      'B-',
      'F#',
      'B-',
    ]);
    expect(splitChordRun('A4AD')?.map(([, chord]) => chord)).toEqual([
      'A4',
      'A',
      'D',
    ]);
  });

  it('rejects words', () => {
    expect(splitChordRun('Vez')).toBeNull();
    expect(splitChordRun('Louvor')).toBeNull();
  });
});

describe('splitHymnal', () => {
  it('splits hymns by heading and lines the chords up with the lyrics', () => {
    const hymns = splitHymnal([
      page(
        line('1 DOXOLOGIA. C 4/4', 70, { bold: true }),
        // "G" over the "S" of "Senhor" (character 11)
        line('C', 95, { bold: true }),
        line('G', 95, { bold: true, x: 85 + 11 * CHAR }),
        line('Justo e o Senhor', 106),
        line('2 REVERENCIA. G 3/4', 140, { bold: true }),
        line('G', 165, { bold: true }),
        line('O Senhor', 176),
      ),
    ]);

    expect(hymns).toEqual([
      {
        header: '1 DOXOLOGIA. C 4/4',
        text: '1 DOXOLOGIA. C 4/4\n\nC          G\nJusto e o Senhor\n',
        pages: [1],
      },
      {
        header: '2 REVERENCIA. G 3/4',
        text: '2 REVERENCIA. G 3/4\n\nG\nO Senhor\n',
        pages: [1],
      },
    ]);
  });

  it('separates stanzas, indents the chorus and follows the next column and page', () => {
    const hymns = splitHymnal([
      page(
        line('7 HINO. A 4/4', 70, { bold: true }),
        line('A', 95, { bold: true }),
        line('Primeira estrofe', 106),
        // chorus in italics, after a gap
        line('D', 140, { bold: true, x: 100 }),
        line('Coro aqui', 151, { italic: true, x: 100 }),
        // right column continues the hymn
        line('E', 95, { bold: true, x: 330 }),
        line('Mais coro', 106, { italic: true, x: 330 }),
      ),
      page(line('A', 95, { bold: true }), line('Segunda pagina', 106)),
    ]);

    expect(hymns).toHaveLength(1);
    expect(hymns[0].pages).toEqual([1, 2]);
    expect(hymns[0].text).toBe(
      [
        '7 HINO. A 4/4',
        '',
        'A',
        'Primeira estrofe',
        '',
        '    D',
        '    Coro aqui',
        '    E',
        '    Mais coro',
        'A',
        'Segunda pagina',
        '',
      ].join('\n'),
    );
  });

  it('joins a heading printed on two lines and drops the chords for the repeat', () => {
    const [hymn] = splitHymnal([
      page(
        line('196 GOZO, ESPLENDORES,', 70, { bold: true }),
        line('VENTURAS. E 4/4', 82, { bold: true }),
        line('A F# B ( E B F# B ) 2A Vez', 106, { bold: true }),
        line('Quem me socorrera?', 117),
      ),
    ]);

    expect(hymn.header).toBe('196 GOZO, ESPLENDORES, VENTURAS. E 4/4');
    expect(hymn.text.split('\n').slice(2, 4)).toEqual([
      'A F# B',
      'Quem me socorrera?',
    ]);
  });

  it('keeps hymn numbers with a letter and part names', () => {
    const [hymn] = splitHymnal([
      page(
        line('110-A CRER E OBSERVAR. E 3/4', 70, { bold: true }),
        line('LOUVOR', 95, { bold: true }),
        line('E', 106, { bold: true }),
        line('A ti', 117),
      ),
    ]);

    expect(hymn.header).toBe('110-A CRER E OBSERVAR. E 3/4');
    expect(hymn.text).toContain('Louvor\nE\nA ti');
  });
});
