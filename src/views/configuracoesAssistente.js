'use strict';

const { layout } = require('./layout');
const { escapeHtml, formatDate } = require('../utils');

// Configurações → Assistente IA: regras/respostas da empresa que a IA usa para
// responder a equipe, e as últimas perguntas feitas (para ver as dúvidas do time).
function configAssistentePage({ user, flash, instrucoes = '', perguntas = [], ligado = true, csrfToken }) {
  const rows = perguntas.map((p) => `
      <tr>
        <td style="white-space:nowrap;">${escapeHtml(formatDate(p.created_at))}</td>
        <td>${escapeHtml(p.usuario || '-')}</td>
        <td>${escapeHtml(p.pergunta || '')}</td>
        <td>${p.erro ? `<span class="badge badge-desativada" title="${escapeHtml(p.erro)}">não respondeu</span><div class="muted" style="font-size:11px;max-width:260px;">${escapeHtml(String(p.erro).slice(0, 120))}</div>` : '<span class="badge badge-ok">respondida</span>'}</td>
      </tr>`).join('');
  return layout({
    title: 'Assistente IA',
    activeNav: 'config-assistente',
    user,
    flash,
    children: `
      <div class="page-header"><div>
        <h1>Assistente IA</h1>
        <p class="subtitle">O botão "Assistente" (canto da tela) responde dúvidas de uso do sistema para qualquer usuário. Aqui você ensina as regras da empresa e vê o que a equipe está perguntando.</p>
      </div></div>
      ${ligado ? '' : '<div class="card" style="border-left:4px solid #a1352a;"><strong>Assistente desligado:</strong> falta a variável GEMINI_API_KEY no Render (Environment).</div>'}
      <div class="card">
        <h2 style="margin-top:0;">Regras e respostas da empresa</h2>
        <p class="muted" style="margin-top:-4px;">Escreva do jeito que você explicaria para um funcionário novo: uma regra por linha. A IA usa isso nas respostas e dá prioridade a essas regras sobre o manual. Vale só para este sistema.</p>
        <form method="POST" action="/configuracoes/assistente">
          <input type="hidden" name="csrf" value="${escapeHtml(csrfToken)}">
          <textarea name="ia_instrucoes" rows="14" maxlength="20000" style="width:100%;font-family:inherit;" placeholder="Ex.:&#10;- Locação nova é lançada só no Golden SaaS. O WSYS é só para consulta.&#10;- Plano Minha Moto: 28 meses, entrada de R$ 600 + parcela semanal.&#10;- Documentos obrigatórios na locação: RG/CNH frente e verso, selfie com a CNH e comprovante de residência.&#10;- Dúvida de preço ou desconto: falar com o gerente antes de fechar.">${escapeHtml(instrucoes)}</textarea>
          <button class="btn" type="submit" style="margin-top:8px;">Salvar regras</button>
        </form>
      </div>
      <div class="card">
        <h2 style="margin-top:0;">Últimas perguntas da equipe</h2>
        <p class="muted" style="margin-top:-4px;">Pergunta repetida aqui = ponto que precisa de treinamento ou de uma regra nova acima.</p>
        ${rows ? `<table><thead><tr><th>Quando</th><th>Quem</th><th>Pergunta</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="muted">Ninguém perguntou nada ainda.</p>'}
      </div>`,
  });
}

module.exports = { configAssistentePage };
