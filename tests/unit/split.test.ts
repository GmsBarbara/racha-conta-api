import { describe, expect, it } from 'vitest';
import { splitEqually, validateExactSplit } from '../../src/domain/split.js';

describe('splitEqually', () => {
  it('divide valores exatos igualmente', () => {
    expect(splitEqually(9000, ['a', 'b', 'c'])).toEqual([
      { userId: 'a', amountCents: 3000 },
      { userId: 'b', amountCents: 3000 },
      { userId: 'c', amountCents: 3000 },
    ]);
  });

  it('distribui os centavos que sobram sem perder nenhum', () => {
    const shares = splitEqually(1000, ['a', 'b', 'c']);
    expect(shares.map((s) => s.amountCents)).toEqual([334, 333, 333]);
    expect(shares.reduce((t, s) => t + s.amountCents, 0)).toBe(1000);
  });

  it('ignora participantes repetidos', () => {
    expect(splitEqually(100, ['a', 'a', 'b'])).toHaveLength(2);
  });

  it('rejeita valor inválido ou lista vazia', () => {
    expect(() => splitEqually(0, ['a'])).toThrow();
    expect(() => splitEqually(10.5, ['a'])).toThrow();
    expect(() => splitEqually(100, [])).toThrow();
  });
});

describe('validateExactSplit', () => {
  it('aceita partes que somam o total', () => {
    const shares = [
      { userId: 'a', amountCents: 600 },
      { userId: 'b', amountCents: 400 },
    ];
    expect(validateExactSplit(1000, shares)).toEqual(shares);
  });

  it('rejeita soma diferente do total', () => {
    expect(() => validateExactSplit(1000, [{ userId: 'a', amountCents: 900 }])).toThrow(/soma/);
  });

  it('rejeita participante repetido', () => {
    expect(() =>
      validateExactSplit(1000, [
        { userId: 'a', amountCents: 500 },
        { userId: 'a', amountCents: 500 },
      ]),
    ).toThrow();
  });
});
