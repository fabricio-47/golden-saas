'use strict';

const { loginLayout, layout } = require('./layout');
const { escapeHtml } = require('../utils');

function loginPage({ error, email, sucesso } = {}) {
  return loginLayout({
    title: 'Entrar',
    error,
    children: `
      ${sucesso ? `<div style="background:#e7f6ec;color:#1f6b3a;padding:11px 13px;border-radius:8px;font-size:14px;margin-bottom:14px;">${sucesso.replace(/</g, '&lt;')}</div>` : ''}
      <form method="POST" action="/login">
        <div class="field">
          <label for="email">E-mail</label>
          <input type="email" id="email" name="email" value="${email ? email.replace(/"/g, '&quot;') : ''}" required autofocus>
        </div>
        <div class="field">
          <label for="password">Senha</label>
          <input type="password" id="password" name="password" required>
        </div>
        <button class="btn" type="submit" style="width:100%;">Entrar</button>
      </form>
      ${process.env.DEMO_LOGIN === '1' ? '<p class="hint">Acesso de demonstração:<br>admin@goldensaas.com / golden123</p>' : ''}
    `,
  });
}

function minhaSenhaPage({ user, flash, csrfToken, obrigatoria }) {
  return layout({
    title: 'Minha senha',
    activeNav: '',
    user,
    flash,
    children: `
      <div class="page-header"><div><h1>Minha senha</h1>
        <p class="subtitle">${escapeHtml(user.email)}</p></div></div>
      ${obrigatoria ? '<div class="flash flash-error">Sua senha é a padrão de fábrica ou muito fraca. Troque agora para continuar usando o sistema.</div>' : ''}
      <div class="card">
        <form method="POST" action="/minha-senha">
          <input type="hidden" name="csrf" value="${escapeHtml(csrfToken)}">
          <div class="form-grid">
            <div class="field"><label for="senha_atual">Senha atual</label><input type="password" id="senha_atual" name="senha_atual" required autocomplete="current-password"></div>
            <div class="field"><label for="senha_nova">Nova senha (mínimo 8)</label><input type="password" id="senha_nova" name="senha_nova" required minlength="8" autocomplete="new-password"></div>
            <div class="field"><label for="senha_nova2">Repetir a nova senha</label><input type="password" id="senha_nova2" name="senha_nova2" required minlength="8" autocomplete="new-password"></div>
          </div>
          <div class="actions-row"><button class="btn" type="submit">Trocar senha</button></div>
        </form>
      </div>`,
  });
}

module.exports = { loginPage, minhaSenhaPage };
