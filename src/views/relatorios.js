'use strict';

const { layout } = require('./layout');
const { escapeHtml, formatMoney, formatDateOnly, formatDate } = require('../utils');

const OS_STATUS = { orcamento: 'Orçamento', execucao: 'Execução', concluida: 'Concluída' };

function relatoriosPage({
  user,
  flash,
  de,
  ate,
  osList,
  osTotal,
  vendasList,
  vendasTotal,
  vendasPorVendedor = [],
  comissoes = { lista: [], locSemVendedor: 0 },
  pagamentosCom = [],
  csrfToken = '',
  locacoesList = [],
  locacoesTotal = 0,
  recebido,
  pago,
  resultado,
}) {
  const corValor = (v) => (v >= 0 ? '#1f6b3a' : '#a1352a');

  const osRows = osList
    .map(
      (o) => `
    <tr>
      <td><a class="link-btn" href="/os/${o.id}">${escapeHtml(o.numero)}</a></td>
      <td>${formatDateOnly(o.data_entrada)}</td>
      <td>${escapeHtml(o.cliente_nome)}</td>
      <td>${escapeHtml(o.marca || '')} ${escapeHtml(o.modelo || '')}</td>
      <td>${o.tecnico_nome ? escapeHtml(o.tecnico_nome) : '<span class="muted">—</span>'}</td>
      <td>${OS_STATUS[o.status] || o.status}</td>
      <td style="text-align:right;">${formatMoney(o.valor)}</td>
    </tr>`
    )
    .join('');

  const vendasRows = vendasList
    .map(
      (v) => `
    <tr>
      <td><a class="link-btn" href="/vendas/${v.id}">${escapeHtml(v.numero)}</a></td>
      <td>${formatDateOnly(v.created_at)}</td>
      <td>${escapeHtml(v.cliente_nome)}</td>
      <td>${v.vendedor_nome ? escapeHtml(v.vendedor_nome) : '<span class="muted">—</span>'}</td>
      <td>${escapeHtml(v.status)}</td>
      <td style="text-align:right;">${formatMoney(v.valor_total)}</td>
    </tr>`
    )
    .join('');

  const locacoesRows = locacoesList
    .map(
      (l) => `
    <tr>
      <td><a class="link-btn" href="/locacoes/${l.id}">#${l.id}</a></td>
      <td>${formatDateOnly(l.data_saida)}</td>
      <td>${escapeHtml(l.cliente_nome || '—')}</td>
      <td>${escapeHtml(l.modelo || '')}</td>
      <td>${escapeHtml(l.placa || l.chassi || '')}</td>
      <td>${escapeHtml(l.status || '')}</td>
      <td style="text-align:right;">${formatMoney(l.valor_combinado)}</td>
    </tr>`
    )
    .join('');

  const vendedorRows = (vendasPorVendedor || [])
    .map(
      (vd) => `
    <tr>
      <td>${escapeHtml(vd.nome)}</td>
      <td style="text-align:right;">${vd.qtd}</td>
      <td style="text-align:right;">${formatMoney(vd.total)}</td>
    </tr>`
    )
    .join('');

  const q = `de=${encodeURIComponent(de)}&ate=${encodeURIComponent(ate)}`;

  const pctTxt = (p) => (p === 'tabela' ? 'tabela' : p ? String(p).replace('.', ',') + '%' : '—');
  const comLista = (comissoes && comissoes.lista) || [];
  const comRows = comLista
    .map((c) => {
      const det = c.itens
        .map((i) => `<tr><td>${escapeHtml(i.tipo)}</td><td>${escapeHtml(i.ref || '')}</td><td>${escapeHtml(formatDateOnly(String(i.data || '').slice(0, 10)))}</td><td>${escapeHtml(i.cliente || '')}</td><td>${escapeHtml(i.descricao || '')}</td><td style="text-align:right;">${formatMoney(i.base)}</td><td style="text-align:right;">${pctTxt(i.pct)}</td><td style="text-align:right;">${i.pago ? formatMoney(i.valor) : '<span class="muted">parcela não paga</span>'}</td></tr>`)
        .join('');
      return `
    <tr>
      <td>${escapeHtml(c.nome)}</td>
      <td style="text-align:right;">${c.modoMoto === 'tabela' ? `${c.qtdMoto} moto(s) pela tabela = <strong>${formatMoney(c.cMoto)}</strong>` : `${formatMoney(c.baseMoto)} × ${pctTxt(c.pctMoto)} = <strong>${formatMoney(c.cMoto)}</strong>`}</td>
      <td style="text-align:right;">${formatMoney(c.baseLoc)} × ${pctTxt(c.pctLoc)} = <strong>${formatMoney(c.cLoc)}</strong></td>
      <td style="text-align:right;">${formatMoney(c.baseSeg)} × ${pctTxt(c.pctSeg)} = <strong>${formatMoney(c.cSeg)}</strong></td>
      <td style="text-align:right;font-weight:700;">${formatMoney(c.total)}</td>
      <td style="text-align:right;">${(() => {
        const pg = (pagamentosCom || []).find((p) => p.vendedor_id === c.id);
        if (pg) return pg.status === 'confirmado' ? '<span class="badge badge-ok">Pago e confirmado</span>' : '<span class="badge badge-orcamento">Pago · aguardando confirmação</span>';
        if (c.total <= 0) return '';
        return `<form method="POST" action="/comissoes/pagar" style="margin:0;" onsubmit="return confirm('Registrar pagamento de ${formatMoney(c.total)} para ${escapeHtml(c.nome).replace(/'/g, '')}? Ele vai receber o aviso para confirmar com a senha.');">
          <input type="hidden" name="csrf" value="${escapeHtml(csrfToken)}"><input type="hidden" name="vendedor_id" value="${c.id}">
          <input type="hidden" name="de" value="${escapeHtml(de)}"><input type="hidden" name="ate" value="${escapeHtml(ate)}">
          <button class="btn btn-sm" type="submit">💰 Paguei</button></form>`;
      })()}</td>
    </tr>
    <tr><td colspan="6" style="padding-top:0;"><details><summary class="muted" style="cursor:pointer;">Ver o que entrou (${c.itens.length})</summary>
      <table style="margin-top:6px;"><thead><tr><th>Tipo</th><th>Ref.</th><th>Data</th><th>Cliente</th><th>Item</th><th style="text-align:right;">Base</th><th style="text-align:right;">%</th><th style="text-align:right;">Comissão</th></tr></thead><tbody>${det}</tbody></table>
    </details></td></tr>`;
    })
    .join('');
  const comTotal = comLista.reduce((s, c) => s + c.total, 0);

  return layout({
    title: 'Relatórios',
    activeNav: 'relatorios',
    user,
    flash,
    children: `
      <div class="page-header">
        <div>
          <h1>Relatórios</h1>
          <p class="subtitle">Resumo por período, com exportação para planilha (CSV)</p>
        </div>
      </div>

      <div class="card">
        <form method="GET" action="/relatorios" class="form-grid" style="align-items:end;">
          <div class="field">
            <label for="de">De</label>
            <input type="date" id="de" name="de" value="${escapeHtml(de)}">
          </div>
          <div class="field">
            <label for="ate">Até</label>
            <input type="date" id="ate" name="ate" value="${escapeHtml(ate)}">
          </div>
          <div class="field">
            <label>&nbsp;</label>
            <button class="btn" type="submit">Aplicar período</button>
          </div>
        </form>
      </div>

      <h2 style="margin:24px 0 12px;">Resumo financeiro do período</h2>
      <div class="stat-grid">
        <div class="stat-card"><div class="num" style="color:#1f6b3a;">${formatMoney(recebido)}</div><div class="label">Recebido</div></div>
        <div class="stat-card"><div class="num" style="color:#a1352a;">${formatMoney(pago)}</div><div class="label">Pago</div></div>
        <div class="stat-card"><div class="num" style="color:${corValor(resultado)};">${formatMoney(resultado)}</div><div class="label">Resultado</div></div>
      </div>

      <div class="card" style="margin-top:24px;">
        <div class="page-header" style="margin-bottom:12px;">
          <div><h2 style="margin:0;">Ordens de Serviço no período</h2><p class="subtitle" style="margin:0;">${osList.length} O.S. · total ${formatMoney(osTotal)}</p></div>
          <a class="btn btn-secondary btn-sm" href="/relatorios/export?tipo=os&${q}">⬇ Exportar CSV</a>
        </div>
        ${
          osList.length
            ? `<table><thead><tr><th>Número</th><th>Entrada</th><th>Cliente</th><th>Veículo</th><th>Técnico</th><th>Status</th><th style="text-align:right;">Valor</th></tr></thead><tbody>${osRows}</tbody></table>`
            : '<p class="muted">Nenhuma O.S. no período.</p>'
        }
      </div>

      <div class="card" style="margin-top:4px;">
        <div class="page-header" style="margin-bottom:12px;">
          <div><h2 style="margin:0;">Vendas por vendedor</h2><p class="subtitle" style="margin:0;">Quanto cada vendedor vendeu no período.</p></div>
        </div>
        ${
          vendedorRows
            ? `<table><thead><tr><th>Vendedor</th><th style="text-align:right;">Vendas</th><th style="text-align:right;">Total</th></tr></thead><tbody>${vendedorRows}</tbody>
               <tfoot><tr><td style="font-weight:700;">Total</td><td style="text-align:right;font-weight:700;">${vendasList.length}</td><td style="text-align:right;font-weight:700;">${formatMoney(vendasTotal)}</td></tr></tfoot></table>`
            : '<p class="muted">Nenhuma venda no período.</p>'
        }
      </div>

      <div class="card" style="margin-top:4px;">
        <div class="page-header" style="margin-bottom:12px;">
          <div><h2 style="margin:0;">Comissões no período</h2><p class="subtitle" style="margin:0;">Motos e seguro: vendas pagas (baixa no período). Locação: 1ª parcela, só depois de paga. Percentuais e modo (% ou tabela) no cadastro de cada usuário. <a class="link-btn" href="/comissoes/tabela">Editar tabela de faixas</a></p></div>
        </div>
        ${
          comRows
            ? `<table><thead><tr><th>Vendedor</th><th style="text-align:right;">Motos</th><th style="text-align:right;">Locação (1ª parcela)</th><th style="text-align:right;">Adesão de seguro</th><th style="text-align:right;">Total</th><th></th></tr></thead><tbody>${comRows}</tbody>
               <tfoot><tr><td style="font-weight:700;">Total</td><td></td><td></td><td></td><td style="text-align:right;font-weight:700;">${formatMoney(comTotal)}</td><td></td></tr></tfoot></table>`
            : '<p class="muted">Nenhuma comissão no período.</p>'
        }
        ${(pagamentosCom || []).length ? `<h3 style="margin:18px 0 6px;">Pagamentos de comissão que cobrem este período</h3>
          <table><thead><tr><th>Vendedor</th><th>Período</th><th style="text-align:right;">Valor</th><th>Pago em</th><th>Situação</th><th></th></tr></thead><tbody>${pagamentosCom.map((p) => `<tr><td>${escapeHtml(p.vendedor_nome)}</td><td>${escapeHtml(formatDateOnly(p.periodo_de))} a ${escapeHtml(formatDateOnly(p.periodo_ate))}</td><td style="text-align:right;">${formatMoney(p.valor)}</td><td>${escapeHtml(formatDate(p.pago_em))}</td><td>${p.status === 'confirmado' ? `<span class="badge badge-ok">Confirmado ${escapeHtml(formatDate(p.confirmado_em))}</span>` : '<span class="badge badge-orcamento">Aguardando o vendedor</span>'}</td><td>${p.status === 'aguardando' ? `<form method="POST" action="/comissoes/${p.id}/cancelar" style="margin:0;" onsubmit="return confirm('Cancelar este pagamento de comissão?');"><input type="hidden" name="csrf" value="${escapeHtml(csrfToken)}"><button class="btn btn-secondary btn-sm" type="submit">Cancelar</button></form>` : ''}</td></tr>`).join('')}</tbody></table>
          <p class="muted" style="margin:6px 0 0;">O valor pago fica gravado com o cálculo do momento. Se uma venda mudar depois, cancele (enquanto não confirmado) e pague de novo.</p>` : ''}
        ${comissoes && comissoes.locSemVendedor ? `<p class="muted" style="margin:10px 0 0;">⚠ ${comissoes.locSemVendedor} locação(ões) no período sem vendedor — não entram na comissão. Defina o vendedor em Locação → Editar.</p>` : ''}
      </div>

      <div class="card" style="margin-top:4px;">
        <div class="page-header" style="margin-bottom:12px;">
          <div><h2 style="margin:0;">Vendas no período</h2><p class="subtitle" style="margin:0;">${vendasList.length} venda(s) · total ${formatMoney(vendasTotal)}</p></div>
          <a class="btn btn-secondary btn-sm" href="/relatorios/export?tipo=vendas&${q}">⬇ Exportar CSV</a>
        </div>
        ${
          vendasList.length
            ? `<table><thead><tr><th>Número</th><th>Data</th><th>Cliente</th><th>Vendedor</th><th>Status</th><th style="text-align:right;">Valor</th></tr></thead><tbody>${vendasRows}</tbody></table>`
            : '<p class="muted">Nenhuma venda no período.</p>'
        }
      </div>

      <div class="card" style="margin-top:4px;">
        <div class="page-header" style="margin-bottom:12px;">
          <div><h2 style="margin:0;">Locações no período</h2><p class="subtitle" style="margin:0;">${locacoesList.length} locação(ões) · total ${formatMoney(locacoesTotal)} · pela data de saída</p></div>
        </div>
        ${
          locacoesList.length
            ? `<table><thead><tr><th>Locação</th><th>Saída</th><th>Cliente</th><th>Modelo</th><th>Placa/chassi</th><th>Status</th><th style="text-align:right;">Valor total</th></tr></thead><tbody>${locacoesRows}</tbody></table>`
            : '<p class="muted">Nenhuma locação no período.</p>'
        }
      </div>

      <div class="card" style="margin-top:4px;">
        <div class="page-header" style="margin-bottom:0;">
          <div><h2 style="margin:0;">Movimentações financeiras</h2><p class="subtitle" style="margin:0;">Exporte os recebimentos e pagamentos do período.</p></div>
          <div class="actions-row" style="margin-top:0;">
            <a class="btn btn-secondary btn-sm" href="/relatorios/export?tipo=recebimentos&${q}">⬇ Recebimentos</a>
            <a class="btn btn-secondary btn-sm" href="/relatorios/export?tipo=pagamentos&${q}">⬇ Pagamentos</a>
          </div>
        </div>
      </div>
    `,
  });
}

module.exports = { relatoriosPage };
