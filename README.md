# Racha Conta API

![CI](https://github.com/GmsBarbara/racha-conta-api/actions/workflows/ci.yml/badge.svg)

API REST para dividir despesas entre amigos. Você cria um grupo, registra quem pagou o quê e a API calcula quanto cada pessoa deve, sugerindo o menor número de pagamentos para zerar as contas.

## Funcionalidades

- Cadastro e login com **JWT** e senha com hash (bcrypt)
- Grupos com membros convidados por e-mail
- Despesas com divisão **igual** ou por **valores definidos** para cada pessoa
- Saldo de cada membro e **pagamentos sugeridos** para quitar o grupo
- Registro de pagamentos entre membros, com **Idempotency-Key** para evitar cobrança em dobro
- Eventos publicados numa **fila (BullMQ + Redis)** e processados por um worker de notificações
- Documentação interativa com **Swagger** em `/docs`

## Stack

Node.js 22 · TypeScript · Express 5 · PostgreSQL · Redis/BullMQ · Zod · Vitest · Supertest · Docker · GitHub Actions

## Decisões técnicas

| Decisão | Por quê |
| --- | --- |
| Valores em **centavos (inteiro)** | Evita erros de arredondamento de ponto flutuante com dinheiro. |
| Sobra de centavos distribuída aos primeiros participantes | R$ 10,00 entre 3 vira 3,34 + 3,33 + 3,33: a soma sempre bate com o total. |
| **Transação** ao gravar despesa e suas partes | Ou grava tudo, ou nada. Nunca fica uma despesa sem a divisão. |
| **Idempotency-Key** em despesas e pagamentos | Se o app reenviar a mesma requisição (ex.: falha de rede), ela não é gravada duas vezes. |
| Simplificação gulosa das dívidas | Quem mais deve paga para quem mais tem a receber. Gera no máximo *n − 1* pagamentos. |
| Regra de negócio em `src/domain` sem acesso a banco | Funções puras, fáceis de testar e de reaproveitar. |
| SQL puro com `pg` e migrações versionadas | Controle total das consultas e dos índices. |
| Fila opcional | Sem `REDIS_URL`, os eventos só são registrados no log, o que simplifica testes e desenvolvimento. |

## Como rodar

### Com Docker (API, worker, PostgreSQL e Redis)

```bash
docker compose up --build
```

A API sobe em `http://localhost:3333` e a documentação em `http://localhost:3333/docs`.

### Localmente

```bash
cp .env.example .env   # ajuste as variáveis
npm install
npm run migrate
npm run dev            # API
npm run worker         # worker de notificações (precisa do Redis)
```

## Testes

```bash
npm test          # unitários + integração (precisa de um PostgreSQL em DATABASE_URL)
npm run test:unit # só as regras de negócio
```

Os testes de integração sobem a aplicação com Supertest e cobrem o fluxo completo: cadastro, grupo, despesas, saldos, pagamentos, permissões e idempotência. O CI roda lint, checagem de tipos, testes e build a cada push.

## Exemplo de uso

```bash
# 1. Cadastro
curl -X POST localhost:3333/auth/register -H "Content-Type: application/json" \
  -d '{"name":"Ana","email":"ana@email.com","password":"senha-segura"}'

# 2. Criar grupo (use o token retornado)
curl -X POST localhost:3333/groups -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -d '{"name":"Viagem para a praia"}'

# 3. Registrar despesa dividida igualmente entre todos do grupo
curl -X POST localhost:3333/groups/$GROUP_ID/expenses -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"splitType":"EQUAL","description":"Hospedagem","amountCents":30000}'

# 4. Ver saldos e pagamentos sugeridos
curl localhost:3333/groups/$GROUP_ID/balances -H "Authorization: Bearer $TOKEN"
```

Resposta de saldos:

```json
{
  "balances": [
    { "userId": "…", "name": "Ana", "balanceCents": 20000 },
    { "userId": "…", "name": "Bia", "balanceCents": -5000 },
    { "userId": "…", "name": "Caio", "balanceCents": -15000 }
  ],
  "suggestedPayments": [
    { "fromUserId": "<Caio>", "toUserId": "<Ana>", "amountCents": 15000 },
    { "fromUserId": "<Bia>", "toUserId": "<Ana>", "amountCents": 5000 }
  ]
}
```

## Endpoints

| Método | Rota | Descrição |
| --- | --- | --- |
| POST | `/auth/register` | Cria conta |
| POST | `/auth/login` | Login |
| GET | `/auth/me` | Usuário autenticado |
| GET / POST | `/groups` | Lista / cria grupos |
| GET | `/groups/:groupId` | Detalhes e membros |
| POST | `/groups/:groupId/members` | Adiciona membro por e-mail |
| GET / POST | `/groups/:groupId/expenses` | Lista / registra despesas |
| GET / POST | `/groups/:groupId/settlements` | Lista / registra pagamentos |
| GET | `/groups/:groupId/balances` | Saldos e pagamentos sugeridos |
| GET | `/health` | Verificação de saúde |

## Estrutura

```
src/
├── domain/        # regras de negócio puras (divisão e saldos)
├── modules/       # rotas por recurso: auth, groups, expenses, settlements
├── middlewares/   # autenticação, idempotência e tratamento de erros
├── db/            # conexão, transações e migrações SQL
├── lib/           # logger, erros e fila
├── workers/       # consumidor da fila de notificações
└── docs/          # especificação OpenAPI
tests/
├── unit/          # regras de negócio
└── integration/   # API de ponta a ponta com banco real
```

## Licença

MIT
