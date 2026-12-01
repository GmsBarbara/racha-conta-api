import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';
import { migrate } from '../../src/db/migrate.js';

const app = createApp();

async function register(name: string, email: string) {
  const res = await request(app).post('/auth/register').send({ name, email, password: 'senha-segura' });
  expect(res.status).toBe(201);
  return { id: res.body.user.id as string, token: res.body.token as string };
}

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

beforeAll(async () => {
  await migrate();
});

beforeEach(async () => {
  await pool.query(
    'TRUNCATE idempotency_keys, settlements, expense_shares, expenses, group_members, groups, users CASCADE',
  );
});

afterAll(async () => {
  await pool.end();
});

describe('auth', () => {
  it('cadastra, faz login e retorna o usuário atual', async () => {
    await register('Ana', 'ana@email.com');

    const login = await request(app).post('/auth/login').send({ email: 'ANA@email.com', password: 'senha-segura' });
    expect(login.status).toBe(200);

    const me = await request(app).get('/auth/me').set(auth(login.body.token));
    expect(me.body.email).toBe('ana@email.com');
  });

  it('não aceita e-mail duplicado nem senha errada', async () => {
    await register('Ana', 'ana@email.com');
    const dup = await request(app).post('/auth/register').send({ name: 'Ana', email: 'ana@email.com', password: 'senha-segura' });
    expect(dup.status).toBe(409);

    const wrong = await request(app).post('/auth/login').send({ email: 'ana@email.com', password: 'errada123' });
    expect(wrong.status).toBe(401);
  });

  it('bloqueia rotas sem token', async () => {
    const res = await request(app).get('/groups');
    expect(res.status).toBe(401);
  });
});

describe('fluxo de um grupo', () => {
  it('divide despesas, calcula saldos e zera após os pagamentos', async () => {
    const ana = await register('Ana', 'ana@email.com');
    const bia = await register('Bia', 'bia@email.com');
    const caio = await register('Caio', 'caio@email.com');

    const group = await request(app).post('/groups').set(auth(ana.token)).send({ name: 'Viagem' });
    expect(group.status).toBe(201);
    const groupId = group.body.id;

    for (const email of ['bia@email.com', 'caio@email.com']) {
      const res = await request(app).post(`/groups/${groupId}/members`).set(auth(ana.token)).send({ email });
      expect(res.status).toBe(201);
    }

    // Ana paga R$ 300 de hospedagem, dividido igualmente.
    const hotel = await request(app)
      .post(`/groups/${groupId}/expenses`)
      .set(auth(ana.token))
      .send({ splitType: 'EQUAL', description: 'Hospedagem', amountCents: 30000 });
    expect(hotel.status).toBe(201);

    // Bia paga R$ 60 de jantar: Bia 10, Caio 50.
    const dinner = await request(app)
      .post(`/groups/${groupId}/expenses`)
      .set(auth(bia.token))
      .send({
        splitType: 'EXACT',
        description: 'Jantar',
        amountCents: 6000,
        shares: [
          { userId: bia.id, amountCents: 1000 },
          { userId: caio.id, amountCents: 5000 },
        ],
      });
    expect(dinner.status).toBe(201);

    const balances = await request(app).get(`/groups/${groupId}/balances`).set(auth(caio.token));
    const byUser = Object.fromEntries(balances.body.balances.map((b: { userId: string; balanceCents: number }) => [b.userId, b.balanceCents]));
    expect(byUser).toEqual({ [ana.id]: 20000, [bia.id]: -5000, [caio.id]: -15000 });

    // Cada um paga o que foi sugerido.
    const tokens: Record<string, string> = { [ana.id]: ana.token, [bia.id]: bia.token, [caio.id]: caio.token };
    for (const p of balances.body.suggestedPayments) {
      const res = await request(app)
        .post(`/groups/${groupId}/settlements`)
        .set(auth(tokens[p.fromUserId]))
        .send({ toUserId: p.toUserId, amountCents: p.amountCents });
      expect(res.status).toBe(201);
    }

    const after = await request(app).get(`/groups/${groupId}/balances`).set(auth(ana.token));
    expect(after.body.balances.every((b: { balanceCents: number }) => b.balanceCents === 0)).toBe(true);
    expect(after.body.suggestedPayments).toEqual([]);
  });

  it('rejeita divisão cuja soma não bate com o total', async () => {
    const ana = await register('Ana', 'ana@email.com');
    const { body: group } = await request(app).post('/groups').set(auth(ana.token)).send({ name: 'Casa' });

    const res = await request(app)
      .post(`/groups/${group.id}/expenses`)
      .set(auth(ana.token))
      .send({ splitType: 'EXACT', description: 'Luz', amountCents: 1000, shares: [{ userId: ana.id, amountCents: 900 }] });
    expect(res.status).toBe(400);
  });

  it('não deixa quem está fora do grupo ver os dados', async () => {
    const ana = await register('Ana', 'ana@email.com');
    const intrusa = await register('Eva', 'eva@email.com');
    const { body: group } = await request(app).post('/groups').set(auth(ana.token)).send({ name: 'Casa' });

    const res = await request(app).get(`/groups/${group.id}/balances`).set(auth(intrusa.token));
    expect(res.status).toBe(403);
  });

  it('não grava o mesmo pagamento duas vezes com Idempotency-Key', async () => {
    const ana = await register('Ana', 'ana@email.com');
    const bia = await register('Bia', 'bia@email.com');
    const { body: group } = await request(app).post('/groups').set(auth(ana.token)).send({ name: 'Casa' });
    await request(app).post(`/groups/${group.id}/members`).set(auth(ana.token)).send({ email: 'bia@email.com' });

    const send = () =>
      request(app)
        .post(`/groups/${group.id}/settlements`)
        .set({ ...auth(bia.token), 'Idempotency-Key': 'pagamento-123' })
        .send({ toUserId: ana.id, amountCents: 5000 });

    const first = await send();
    const second = await send();

    expect(second.body.id).toBe(first.body.id);
    expect(second.headers['idempotent-replayed']).toBe('true');

    const list = await request(app).get(`/groups/${group.id}/settlements`).set(auth(ana.token));
    expect(list.body).toHaveLength(1);
  });
});
