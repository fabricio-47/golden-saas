'use strict';

const { layout } = require('./layout');
const { escapeHtml, formatMoney, formatDate, formatDateOnly } = require('../utils');

// Tela do VENDEDOR: só a própria comissão e os próprios pagamentos.
function minhasComissoesPage({ user, flash, de, ate, minha, pagamentos = [], csrfToken }) {
  const pctTxt = (p) => (p === 'tabela' ? 'tabela' : p ? String(p).replace('.', ',') + '%' : '—');
  const pendentes = pagamentos.filter((p) => p.status === 'aguardando');

  const pendCards = pendentes
    .map(
      (p) => `
      <div class="card" id="pag-${p.id}" style="border-left:4px solid #c9a227;">
        <h2 style="margin-top:0;">💰 Comissão paga: ${formatMoney(p.valor)}</h2>
        <p class="muted" style="margin-top:-4px;">Período ${escapeHtml(formatDateOnly(p.periodo_de))} a ${escapeHtml(formatDateOnly(p.periodo_ate))} · registrado por ${escapeHtml(p.pago_por_nome || 'gerência')} em ${escapeHtml(formatDate(p.pago_em))}</p>
        ${p.observacoes ? `<p>${escapeHtml(p.observacoes)}</p>` : ''}
        <form method="POST" action="/comissoes/${p.id}/confirmar" style="margin:0;">
          <input type="hidden" name="csrf" value="${escapeHtml(csrfToken)}">
          <div class="form-grid" style="align-items:end;">
            <div class="field">
              <label for="senha-${p.id}">Digite sua senha para confirmar que recebeu</label>
              <input type="password" id="senha-${p.id}" name="senha" required autocomplete="current-password">
            </div>
            <div class="field"><label>&nbsp;</label><button class="btn" type="submit">Confirmar recebimento</button></div>
          </div>
          <p class="muted" style="margin:6px 0 0;">Só confirme se o dinheiro já chegou. Se o valor estiver errado, não confirme e fale com a gerência.</p>
        </form>
      </div>`
    )
    .join('');

  const itens = minha
    ? minha.itens
        .map(
          (i) => `<tr><td>${escapeHtml(i.tipo)}</td><td>${escapeHtml(i.ref || '')}</td><td>${escapeHtml(formatDateOnly(String(i.data || '').slice(0, 10)))}</td><td>${i.cliente ? escapeHtml(i.cliente) : '<span class="muted">sem cliente</span>'}</td><td>${escapeHtml(i.descricao || '')}</td><td style="text-align:right;">${formatMoney(i.base)}</td><td style="text-align:right;">${pctTxt(i.pct)}</td><td style="text-align:right;">${i.pago ? formatMoney(i.valor) : '<span class="muted">parcela não paga</span>'}</td></tr>`
        )
        .join('')
    : '';

  const status = { aguardando: '<span class="badge badge-orcamento">Aguardando sua confirmação</span>', confirmado: '<span class="badge badge-ok">Recebido</span>' };
  const histRows = pagamentos
    .map(
      (p) => `<tr><td>${escapeHtml(formatDateOnly(p.periodo_de))} a ${escapeHtml(formatDateOnly(p.periodo_ate))}</td><td style="text-align:right;">${formatMoney(p.valor)}</td><td>${escapeHtml(formatDate(p.pago_em))}</td><td>${status[p.status] || escapeHtml(p.status)}</td><td>${p.confirmado_em ? escapeHtml(formatDate(p.confirmado_em)) : '—'}</td></tr>`
    )
    .join('');

  return layout({
    title: 'Minhas comissões',
    activeNav: 'minhas-comissoes',
    user,
    flash,
    children: `
      <div class="page-header"><div><h1>Minhas comissões</h1><p class="subtitle">Só você vê esta tela.</p></div></div>
      ${pendCards}
      <div class="card">
        <form method="GET" action="/minhas-comissoes" class="form-grid" style="align-items:end;">
          <div class="field"><label for="de">De</label><input type="date" id="de" name="de" value="${escapeHtml(de)}"></div>
          <div class="field"><label for="ate">Até</label><input type="date" id="ate" name="ate" value="${escapeHtml(ate)}"></div>
          <div class="field"><label>&nbsp;</label><button class="btn" type="submit">Ver período</button></div>
        </form>
      </div>
      <div class="stat-grid">
        <div class="stat-card"><div class="num">${formatMoney(minha ? minha.cMoto : 0)}</div><div class="label">Motos</div></div>
        <div class="stat-card"><div class="num">${formatMoney(minha ? minha.cLoc : 0)}</div><div class="label">Locação (1ª parcela)</div></div>
        <div class="stat-card"><div class="num">${formatMoney(minha ? minha.cSeg : 0)}</div><div class="label">Adesão de seguro</div></div>
        <div class="stat-card"><div class="num" style="color:#1f6b3a;">${formatMoney(minha ? minha.total : 0)}</div><div class="label">Total no período</div></div>
      </div>
      <div class="card" style="margin-top:16px;">
        <h2 style="margin-top:0;">O que entrou no período</h2>
        ${itens ? `<table><thead><tr><th>Tipo</th><th>Ref.</th><th>Data</th><th>Cliente</th><th>Item</th><th style="text-align:right;">Base</th><th style="text-align:right;">%</th><th style="text-align:right;">Comissão</th></tr></thead><tbody>${itens}</tbody></table>` : '<p class="muted">Nada no período.</p>'}
      </div>
      <div class="card">
        <h2 style="margin-top:0;">Pagamentos recebidos</h2>
        ${histRows ? `<table><thead><tr><th>Período</th><th style="text-align:right;">Valor</th><th>Pago em</th><th>Situação</th><th>Confirmado em</th></tr></thead><tbody>${histRows}</tbody></table>` : '<p class="muted">Nenhum pagamento ainda.</p>'}
      </div>
    `,
  });
}

module.exports = { minhasComissoesPage };
