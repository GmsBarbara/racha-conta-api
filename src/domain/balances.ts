export type ExpenseInput = {
  payerId: string;
  amountCents: number;
  shares: { userId: string; amountCents: number }[];
};

export type SettlementInput = {
  fromUserId: string;
  toUserId: string;
  amountCents: number;
};

export type Payment = { fromUserId: string; toUserId: string; amountCents: number };

/**
 * Calcula o saldo de cada membro.
 * Positivo = tem a receber. Negativo = deve.
 */
export function computeBalances(
  memberIds: string[],
  expenses: ExpenseInput[],
  settlements: SettlementInput[],
): Map<string, number> {
  const balances = new Map<string, number>(memberIds.map((id) => [id, 0]));
  const add = (userId: string, delta: number) =>
    balances.set(userId, (balances.get(userId) ?? 0) + delta);

  for (const expense of expenses) {
    add(expense.payerId, expense.amountCents);
    for (const share of expense.shares) {
      add(share.userId, -share.amountCents);
    }
  }

  // Quem paga uma dívida reduz o que deve; quem recebe reduz o que tem a receber.
  for (const settlement of settlements) {
    add(settlement.fromUserId, settlement.amountCents);
    add(settlement.toUserId, -settlement.amountCents);
  }

  return balances;
}

/**
 * Sugere o menor número prático de pagamentos para zerar os saldos.
 * Estratégia gulosa: quem mais deve paga para quem mais tem a receber,
 * até todos ficarem zerados. Gera no máximo (n - 1) pagamentos.
 */
export function simplifyDebts(balances: Map<string, number>): Payment[] {
  const creditors = [...balances]
    .filter(([, value]) => value > 0)
    .map(([userId, value]) => ({ userId, value }))
    .sort((a, b) => b.value - a.value);
  const debtors = [...balances]
    .filter(([, value]) => value < 0)
    .map(([userId, value]) => ({ userId, value: -value }))
    .sort((a, b) => b.value - a.value);

  const payments: Payment[] = [];
  let i = 0;
  let j = 0;

  while (i < debtors.length && j < creditors.length) {
    const debtor = debtors[i];
    const creditor = creditors[j];
    const amount = Math.min(debtor.value, creditor.value);

    payments.push({ fromUserId: debtor.userId, toUserId: creditor.userId, amountCents: amount });

    debtor.value -= amount;
    creditor.value -= amount;
    if (debtor.value === 0) i++;
    if (creditor.value === 0) j++;
  }

  return payments;
}
