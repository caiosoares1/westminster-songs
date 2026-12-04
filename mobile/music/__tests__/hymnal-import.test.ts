import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { hymnalEntryToSong } from '@/music/hymnalImport';

const entry = (header: string, body: string) => ({ header, text: `${header}\n\n${body}`, pages: [3] });

const chords = (hymn: ReturnType<typeof hymnalEntryToSong>) =>
  hymn.song.structureJson.sections.map((section) =>
    section.lines.map((line) => line.items.filter((item) => item.type === 'chord').map((item) => item.value)),
  );

describe('hymnal PDF import', () => {
  it('reads title, key and time signature from the heading', () => {
    const hymn = hymnalEntryToSong(
      entry('12 LOUVOR MATINAL. G 3/4', 'G        D\nCantamos hoje ao Senhor,\nC     G\nCom alegria e fervor.\n'),
    );

    assert.equal(hymn.number, '12');
    assert.equal(hymn.timeSignature, '3/4');
    assert.deepEqual(hymn.warnings, []);
    assert.equal(hymn.song.title, '12 Louvor Matinal');
    assert.equal(hymn.song.originalKey, 'G');
    assert.equal(hymn.song.category, 'hymn');
    assert.deepEqual(chords(hymn), [[['G', 'D'], ['C', 'G']]]);
  });

  it('reads minor keys, numbers with a letter and headings without a key', () => {
    assert.equal(hymnalEntryToSong(entry('68 PRECE. D - 2/2', 'D-\nSenhor\n')).song.originalKey, 'Dm');
    assert.equal(hymnalEntryToSong(entry('342 CEIA. B- 4/4 (1a Música)', 'B-\nVinde\n')).song.title, '342 Ceia (1a Música)');

    const lettered = hymnalEntryToSong(entry('110-A CRER E SEGUIR. E 3/4', 'E\nCrer\n'));
    assert.equal(lettered.song.title, '110A Crer e Seguir');
    assert.equal(lettered.song.originalKey, 'E');

    const noKey = hymnalEntryToSong(entry('281 FRONTE SANTA. 4/4', 'A   D\nÓ fronte\n'));
    assert.equal(noKey.song.originalKey, 'A');
    assert.equal(noKey.timeSignature, '4/4');
  });

  it('marks the indented stanza as the chorus', () => {
    const hymn = hymnalEntryToSong(
      entry(
        '30 GRANDE DEUS. A 4/4',
        'A       E\nPrimeira linha da estrofe,\nA       E\nSegunda linha da estrofe.\n\n' +
          '    D       A\n    Canta, minha alma, ao Senhor,\n    E       A\n    Grande és tu, grande és tu!\n\n' +
          'A       E\nOutra estrofe aqui cantada,\nA       E\nCom a mesma melodia.\n',
      ),
    );

    assert.deepEqual(
      hymn.song.structureJson.sections.map((section) => section.type),
      ['verse', 'chorus', 'verse 2'],
    );
  });

  it('flags what needs review', () => {
    const hymn = hymnalEntryToSong(entry('HINO SEM NUMERO', 'Só letra aqui\n'));
    assert.ok(hymn.warnings.includes('Cabeçalho não reconhecido'));
    assert.ok(hymn.warnings.includes('Sem cifras'));
    assert.ok(hymn.warnings.includes('Tom não encontrado'));
  });

  it('keeps the chosen category', () => {
    assert.equal(hymnalEntryToSong(entry('16 SALMO 16. C 4/4', 'C\nGuarda-me\n'), 'psalm').song.category, 'psalm');
  });
});
