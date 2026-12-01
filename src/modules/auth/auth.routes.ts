import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { z } from 'zod';
import { pool } from '../../db/pool.js';
import { env } from '../../config/env.js';
import { conflict, notFound, unauthorized } from '../../lib/errors.js';
import { currentUserId, requireAuth } from '../../middlewares/auth.js';

const registerSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.email().transform((e) => e.toLowerCase()),
  password: z.string().min(8).max(72),
});

const loginSchema = z.object({
  email: z.email().transform((e) => e.toLowerCase()),
  password: z.string().min(1),
});

type UserRow = { id: string; name: string; email: string; password_hash: string };

function signToken(userId: string): string {
  return jwt.sign({}, env.JWT_SECRET, {
    subject: userId,
    expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn'],
  });
}

export const authRoutes = Router();

authRoutes.post('/register', async (req, res) => {
  const data = registerSchema.parse(req.body);
  const passwordHash = await bcrypt.hash(data.password, 10);

  try {
    const { rows } = await pool.query<Omit<UserRow, 'password_hash'>>(
      `INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3)
       RETURNING id, name, email`,
      [data.name, data.email, passwordHash],
    );
    const user = rows[0];
    res.status(201).json({ user, token: signToken(user.id) });
  } catch (error) {
    if ((error as { code?: string }).code === '23505') throw conflict('E-mail já cadastrado');
    throw error;
  }
});

authRoutes.post('/login', async (req, res) => {
  const data = loginSchema.parse(req.body);
  const { rows } = await pool.query<UserRow>('SELECT * FROM users WHERE email = $1', [data.email]);
  const user = rows[0];

  // Mesma mensagem para e-mail inexistente e senha errada: não revela quem tem conta.
  if (!user || !(await bcrypt.compare(data.password, user.password_hash))) {
    throw unauthorized('E-mail ou senha incorretos');
  }

  res.json({ user: { id: user.id, name: user.name, email: user.email }, token: signToken(user.id) });
});

authRoutes.get('/me', requireAuth, async (req, res) => {
  const { rows } = await pool.query('SELECT id, name, email, created_at FROM users WHERE id = $1', [
    currentUserId(req),
  ]);
  if (!rows[0]) throw notFound('Usuário não encontrado');
  res.json(rows[0]);
});
