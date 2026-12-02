'use strict';

const { layout } = require('./layout');
const { escapeHtml, formatMoney } = require('../utils');

// Tabela de comissão por faixa de preço da moto (usada pelos vendedores no modo "tabela").
function comissaoTabelaPage({ user, flash, faixas = [], texto, csrfToken }) {
  const valor = texto != null ? texto : faixas.map((f) => `${f.valor_minimo} ${f.comissao}`).join('\n');
  const exemplo = faixas.map((f) => `<tr><td>a partir de ${formatMoney(f.valor_minimo)}</td><td style="text-align:right;">${formatMoney(f.comissao)}</td></tr>`).join('');
  return layout({
    title: 'Tabela de comissão',
    activeNav: 'relatorios',
    user,
    flash,
    children: `
      <div class="page-header"><div><h1>Tabela de comissão das motos</h1><p class="subtitle">Para vendedores configurados com "Tabela por faixa de preço" no cadastro de usuário.</p></div></div>
      <div class="card">
        <form method="POST" action="/comissoes/tabela">
          <input type="hidden" name="csrf" value="${escapeHtml(csrfToken)}">
          <div class="field">
            <label for="faixas">Uma faixa por linha: preço da moto e comissão</label>
            <textarea id="faixas" name="faixas" rows="10" style="font-family:monospace;">${escapeHtml(valor)}</textarea>
            <small class="muted">Vale a maior faixa que o preço de venda alcançou. Ex.: moto vendida a R$ 7.400 cai na faixa de 7290. Abaixo da menor faixa não paga comissão.</small>
          </div>
          <div class="actions-row"><button class="btn" type="submit">Salvar tabela</button><a class="btn btn-secondary" href="/relatorios">Voltar</a></div>
        </form>
      </div>
      <div class="card"><h2 style="margin-top:0;">Tabela atual</h2><table><thead><tr><th>Preço da moto</th><th style="text-align:right;">Comissão</th></tr></thead><tbody>${exemplo || '<tr><td colspan="2" class="muted">Sem faixas.</td></tr>'}</tbody></table></div>
    `,
  });
}

module.exports = { comissaoTabelaPage };
