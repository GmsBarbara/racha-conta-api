const bearer = [{ bearerAuth: [] }];
const groupId = { name: 'groupId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } };

export const openapi = {
  openapi: '3.0.3',
  info: {
    title: 'Racha Conta API',
    version: '1.0.0',
    description: 'Divida despesas entre amigos. Todos os valores são em centavos.',
  },
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
  },
  paths: {
    '/auth/register': {
      post: {
        tags: ['Auth'],
        summary: 'Cria uma conta',
        requestBody: {
          content: {
            'application/json': {
              example: { name: 'Ana', email: 'ana@email.com', password: 'senha-segura' },
            },
          },
        },
        responses: { 201: { description: 'Usuário criado e token' }, 409: { description: 'E-mail já cadastrado' } },
      },
    },
    '/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Login',
        requestBody: { content: { 'application/json': { example: { email: 'ana@email.com', password: 'senha-segura' } } } },
        responses: { 200: { description: 'Token JWT' }, 401: { description: 'Credenciais inválidas' } },
      },
    },
    '/auth/me': { get: { tags: ['Auth'], summary: 'Usuário autenticado', security: bearer, responses: { 200: { description: 'OK' } } } },
    '/groups': {
      get: { tags: ['Grupos'], summary: 'Meus grupos', security: bearer, responses: { 200: { description: 'OK' } } },
      post: {
        tags: ['Grupos'],
        summary: 'Cria um grupo',
        security: bearer,
        requestBody: { content: { 'application/json': { example: { name: 'Viagem para a praia' } } } },
        responses: { 201: { description: 'Criado' } },
      },
    },
    '/groups/{groupId}': {
      get: { tags: ['Grupos'], summary: 'Detalhes e membros', security: bearer, parameters: [groupId], responses: { 200: { description: 'OK' } } },
    },
    '/groups/{groupId}/members': {
      post: {
        tags: ['Grupos'],
        summary: 'Adiciona membro pelo e-mail',
        security: bearer,
        parameters: [groupId],
        requestBody: { content: { 'application/json': { example: { email: 'bruno@email.com' } } } },
        responses: { 201: { description: 'Adicionado' }, 409: { description: 'Já é membro' } },
      },
    },
    '/groups/{groupId}/expenses': {
      get: { tags: ['Despesas'], summary: 'Lista despesas', security: bearer, parameters: [groupId], responses: { 200: { description: 'OK' } } },
      post: {
        tags: ['Despesas'],
        summary: 'Registra despesa (divisão igual ou por valores)',
        security: bearer,
        parameters: [groupId, { name: 'Idempotency-Key', in: 'header', required: false, schema: { type: 'string' } }],
        requestBody: {
          content: {
            'application/json': {
              examples: {
                igual: { value: { splitType: 'EQUAL', description: 'Mercado', amountCents: 15000 } },
                valores: {
                  value: {
                    splitType: 'EXACT',
                    description: 'Jantar',
                    amountCents: 10000,
                    shares: [
                      { userId: '00000000-0000-0000-0000-000000000001', amountCents: 6000 },
                      { userId: '00000000-0000-0000-0000-000000000002', amountCents: 4000 },
                    ],
                  },
                },
              },
            },
          },
        },
        responses: { 201: { description: 'Criada' }, 400: { description: 'Divisão inválida' } },
      },
    },
    '/groups/{groupId}/settlements': {
      get: { tags: ['Pagamentos'], summary: 'Lista pagamentos', security: bearer, parameters: [groupId], responses: { 200: { description: 'OK' } } },
      post: {
        tags: ['Pagamentos'],
        summary: 'Registra um pagamento entre membros',
        security: bearer,
        parameters: [groupId, { name: 'Idempotency-Key', in: 'header', required: false, schema: { type: 'string' } }],
        requestBody: { content: { 'application/json': { example: { toUserId: '00000000-0000-0000-0000-000000000002', amountCents: 5000 } } } },
        responses: { 201: { description: 'Registrado' } },
      },
    },
    '/groups/{groupId}/balances': {
      get: {
        tags: ['Saldos'],
        summary: 'Saldos e pagamentos sugeridos para zerar o grupo',
        security: bearer,
        parameters: [groupId],
        responses: { 200: { description: 'OK' } },
      },
    },
  },
};
