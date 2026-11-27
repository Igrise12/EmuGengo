import { describe, expect, it } from 'vitest';
import { rubyRuns, tokenize } from './tokenize.ts';

const one = async (s: string) => {
  const t = await tokenize(s);
  return t[0];
};

describe('furigana', () => {
  it.each([
    ['食べた', [{ text: '食', rt: 'た' }, { text: 'べ' }]],
    ['見えた', [{ text: '見', rt: 'み' }, { text: 'え' }]],
    ['学校', [{ text: '学校', rt: 'がっこう' }]],
    ['コーヒー', [{ text: 'コーヒー' }]],
    ['ありがとう', [{ text: 'ありがとう' }]],
    ['お茶', [{ text: 'お' }, { text: '茶', rt: 'ちゃ' }]],
    ['取り引き', [{ text: '取', rt: 'と' }, { text: 'り' }, { text: '引', rt: 'ひ' }, { text: 'き' }]],
  ])('%s', async (word, ruby) => {
    // 食べた is two tokens (食べ + た); the first carries the kanji.
    expect((await one(word)).ruby).toEqual(ruby);
  });

  it('aligns katakana okurigana against a hiragana reading', () => {
    expect(rubyRuns('ドイツ語', 'どいつご')).toEqual([{ text: 'ドイツ' }, { text: '語', rt: 'ご' }]);
  });

  it('puts the whole reading over the word when the kana cannot be aligned', () => {
    expect(rubyRuns('行く', 'かえる')).toEqual([{ text: '行く', rt: 'かえる' }]);
  });
});

describe('tokens', () => {
  it('gives hiragana readings, romaji and particle romaji', async () => {
    const t = await tokenize('コーヒーは熱い');
    expect(t.map((x) => [x.surface, x.reading, x.romaji])).toEqual([
      ['コーヒー', 'こーひー', 'koohii'],
      ['は', 'は', 'wa'],
      ['熱い', 'あつい', 'atsui'],
    ]);
  });

  it('leaves punctuation without a reading', async () => {
    const t = await tokenize('異議あり！');
    expect(t.at(-1)).toMatchObject({ surface: '！', reading: '', romaji: '', ruby: [{ text: '！' }] });
  });

  it('keeps the base form and IPADIC labels', async () => {
    expect(await one('食べました')).toMatchObject({ base: '食べる', pos: '動詞', conjType: '一段', conjForm: '連用形' });
  });

  it('marks proper nouns as names', async () => {
    const t = await tokenize('龍一');
    expect(t[0]).toMatchObject({ isName: true, posDetail: '固有名詞' });
  });
});

describe('names list', () => {
  it('merges a listed name that kuromoji splits', async () => {
    const plain = await tokenize('成歩堂龍一は弁護士だ。');
    expect(plain.length).toBeGreaterThan(5);
    const t = await tokenize('成歩堂龍一は弁護士だ。', ['成歩堂', '成歩堂龍一']);
    expect(t.map((x) => x.surface)).toEqual(['成歩堂龍一', 'は', '弁護士', 'だ', '。']);
    // Split pieces would guess なるふどう, so no reading is better than a wrong one.
    expect(t[0]).toMatchObject({ isName: true, pos: '名詞', posDetail: '固有名詞', base: '成歩堂龍一', reading: '', ruby: [{ text: '成歩堂龍一' }] });
  });

  it('matches every occurrence, longest name first', async () => {
    const t = await tokenize('成歩堂と成歩堂龍一', ['成歩堂', '成歩堂龍一']);
    expect(t.filter((x) => x.isName).map((x) => x.surface)).toEqual(['成歩堂', '成歩堂龍一']);
  });

  it('keeps a kana name readable', async () => {
    const t = await tokenize('マヨイちゃん', ['マヨイ']);
    expect(t[0]).toMatchObject({ surface: 'マヨイ', reading: 'まよい', romaji: 'mayoi', isName: true });
  });
});
