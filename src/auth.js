'use strict';

const crypto = require('node:crypto');
const { db, hashPassword } = require('./db');
const { parseCookies } = require('./utils');

// Sessões gravadas no banco (tabela auth_sessoes): sobrevivem a deploy e a
// reinício do servidor. O cookie guarda o id; o banco guarda só o hash dele.
// Os dados do usuário (nível, loja, ativo) são lidos a cada requisição, então
// desativar um usuário ou mudar o nível vale na hora.
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 horas

function hashId(sessionId) {
  return crypto.createHash('sha256').update(String(sessionId)).digest('hex');
}

function createSession(user, opts = {}) {
  const sessionId = crypto.randomBytes(24).toString('hex');
  const csrfToken = crypto.randomBytes(16).toString('hex');
  db.prepare('DELETE FROM auth_sessoes WHERE expira_em < ?').run(Date.now());
  db.prepare('INSERT INTO auth_sessoes (id_hash, user_id, csrf_token, trocar_senha, expira_em) VALUES (?, ?, ?, ?, ?)').run(
    hashId(sessionId), user.id, csrfToken, opts.trocarSenha ? 1 : 0, Date.now() + SESSION_TTL_MS
  );
  return sessionId;
}

function destroySession(sessionId) {
  db.prepare('DELETE FROM auth_sessoes WHERE id_hash = ?').run(hashId(sessionId));
}

// Encerra as outras sessões do usuário (ex.: depois de trocar a senha).
function destroyOtherSessions(userId, keepSessionId) {
  db.prepare('DELETE FROM auth_sessoes WHERE user_id = ? AND id_hash != ?').run(userId, hashId(keepSessionId || ''));
}

function setTrocarSenha(sessionId, flag) {
  db.prepare('UPDATE auth_sessoes SET trocar_senha = ? WHERE id_hash = ?').run(flag ? 1 : 0, hashId(sessionId));
}

function getSession(req) {
  const cookies = parseCookies(req);
  const sessionId = cookies.golden_session;
  if (!sessionId) return null;
  const row = db
    .prepare(
      `SELECT s.csrf_token, s.trocar_senha, s.expira_em, u.id AS user_id, u.email, u.name, u.role, u.nivel_id, u.loja_id,
              u.pode_ver_outras_lojas, u.ativo
       FROM auth_sessoes s JOIN users u ON u.id = s.user_id WHERE s.id_hash = ?`
    )
    .get(hashId(sessionId));
  if (!row) return null;
  if (row.expira_em < Date.now() || !row.ativo) {
    destroySession(sessionId);
    return null;
  }
  return {
    sessionId,
    userId: row.user_id,
    email: row.email,
    name: row.name,
    role: row.role,
    nivel_id: row.nivel_id,
    loja_id: row.loja_id,
    pode_ver_outras_lojas: row.pode_ver_outras_lojas,
    csrfToken: row.csrf_token,
    trocarSenha: !!row.trocar_senha,
    expiresAt: row.expira_em,
  };
}

function verifyPassword(email, password) {
  const user = db.prepare('SELECT * FROM users WHERE email = ? AND ativo = 1').get(email);
  if (!user) return null;
  const hash = hashPassword(password, user.password_salt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(user.password_hash, 'hex');
  if (a.length !== b.length) return null;
  if (!crypto.timingSafeEqual(a, b)) return null;
  return user;
}

function setSessionCookie(res, sessionId) {
  res.setHeader('Set-Cookie', `golden_session=${sessionId}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_TTL_MS / 1000}`);
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', 'golden_session=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
}

module.exports = {
  createSession,
  destroySession,
  destroyOtherSessions,
  setTrocarSenha,
  getSession,
  verifyPassword,
  setSessionCookie,
  clearSessionCookie,
};
