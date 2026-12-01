import { describe, expect, it } from 'vitest';
import { computeBalances, simplifyDebts } from '../../src/domain/balances.js';
import { splitEqually } from '../../src/domain/split.js';

describe('computeBalances', () => {
  it('quem pagou fica com saldo positivo e os demais negativo', () => {
    const balances = computeBalances(
      ['ana', 'bia', 'caio'],
      [{ payerId: 'ana', amountCents: 9000, shares: splitEqually(9000, ['ana', 'bia', 'caio']) }],
      [],
    );
    expect(Object.fromEntries(balances)).toEqual({ ana: 6000, bia: -3000, caio: -3000 });
  });

  it('pagamentos reduzem a dívida', () => {
    const balances = computeBalances(
      ['ana', 'bia'],
      [{ payerId: 'ana', amountCents: 2000, shares: splitEqually(2000, ['ana', 'bia']) }],
      [{ fromUserId: 'bia', toUserId: 'ana', amountCents: 1000 }],
    );
    expect(Object.fromEntries(balances)).toEqual({ ana: 0, bia: 0 });
  });

  it('a soma dos saldos é sempre zero', () => {
    const balances = computeBalances(
      ['a', 'b', 'c', 'd'],
      [
        { payerId: 'a', amountCents: 1001, shares: splitEqually(1001, ['a', 'b', 'c']) },
        { payerId: 'd', amountCents: 777, shares: splitEqually(777, ['a', 'b', 'c', 'd']) },
      ],
      [{ fromUserId: 'b', toUserId: 'a', amountCents: 100 }],
    );
    expect([...balances.values()].reduce((t, v) => t + v, 0)).toBe(0);
  });
});

describe('simplifyDebts', () => {
  it('não sugere nada quando todos estão zerados', () => {
    expect(simplifyDebts(new Map([['a', 0], ['b', 0]]))).toEqual([]);
  });

  it('gera pagamentos que zeram todos os saldos', () => {
    const balances = new Map([
      ['ana', 5000],
      ['bia', -2000],
      ['caio', -1000],
      ['duda', -2000],
    ]);
    const payments = simplifyDebts(balances);

    const after = new Map(balances);
    for (const p of payments) {
      after.set(p.fromUserId, (after.get(p.fromUserId) ?? 0) + p.amountCents);
      after.set(p.toUserId, (after.get(p.toUserId) ?? 0) - p.amountCents);
    }
    expect([...after.values()].every((v) => v === 0)).toBe(true);
    expect(payments.length).toBeLessThanOrEqual(balances.size - 1);
  });

  it('evita pagamentos em cadeia desnecessários', () => {
    // bia deve 10 para ana e ana deve 10 para caio -> basta bia pagar caio.
    const payments = simplifyDebts(new Map([['ana', 0], ['bia', -1000], ['caio', 1000]]));
    expect(payments).toEqual([{ fromUserId: 'bia', toUserId: 'caio', amountCents: 1000 }]);
  });
});
