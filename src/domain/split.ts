export type Share = { userId: string; amountCents: number };

/**
 * Divide um valor igualmente entre os participantes.
 * Os centavos que sobram vão, um a um, para os primeiros da lista,
 * então a soma das partes é sempre igual ao total.
 *
 * Ex.: R$ 10,00 entre 3 pessoas -> 334, 333, 333.
 */
export function splitEqually(amountCents: number, participantIds: string[]): Share[] {
  if (!Number.isInteger(amountCents) || amountCents <= 0) {
    throw new Error('O valor deve ser um inteiro positivo em centavos');
  }
  const unique = [...new Set(participantIds)];
  if (unique.length === 0) {
    throw new Error('Informe ao menos um participante');
  }

  const base = Math.floor(amountCents / unique.length);
  const remainder = amountCents % unique.length;

  return unique.map((userId, index) => ({
    userId,
    amountCents: base + (index < remainder ? 1 : 0),
  }));
}

/** Valida uma divisão com valores definidos para cada pessoa. */
export function validateExactSplit(amountCents: number, shares: Share[]): Share[] {
  const ids = shares.map((s) => s.userId);
  if (new Set(ids).size !== ids.length) {
    throw new Error('Cada participante só pode aparecer uma vez');
  }
  if (shares.some((s) => !Number.isInteger(s.amountCents) || s.amountCents < 0)) {
    throw new Error('Cada parte deve ser um inteiro não negativo em centavos');
  }
  const sum = shares.reduce((total, s) => total + s.amountCents, 0);
  if (sum !== amountCents) {
    throw new Error(`A soma das partes (${sum}) é diferente do total (${amountCents})`);
  }
  return shares;
}
