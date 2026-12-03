'use strict';

const { layout } = require('./layout');
const { escapeHtml, formatMoney, formatDateOnly, formatDate } = require('../utils');

const FORMA_TXT = { pix: 'Pix', dinheiro: 'Dinheiro', transferencia: 'Transferência' };
const pctTxt = (p) => (p === 'tabela' ? 'tabela' : p ? String(p).replace('.', ',') + '%' : '—');

// Lista curta dos clientes que geraram a comissão, embaixo do nome do vendedor.
// Ex.: "Moto: João Silva · Seguro: João Silva · Locação: Maria".
function clientesResumo(itens) {
  const vistos = new Set();
  const partes = [];
  for (const i of itens || []) {
    if (!i.pago) continue;
    const tipo = String(i.tipo || '').startsWith('Locação') ? 'Locação' : i.tipo;
    const nome = i.cliente || 'sem cliente';
    const chave = tipo + '|' + nome;
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    partes.push(`${escapeHtml(tipo)}: <strong>${escapeHtml(nome)}</strong>`);
  }
  return partes.length ? `<div class="muted" style="font-size:12px;margin-top:4px;line-height:1.5;">${partes.join(' · ')}</div>` : '';
}

// Situação da comissão de um vendedor no período: 'apagar', 'aguardando', 'confirmado' ou 'zero'.
function situacao(c, pagamentosCom) {
  const pg = (pagamentosCom || []).find((p) => p.vendedor_id === c.id && (c.lojaId == null || p.loja_id == null || String(p.loja_id) === String(c.lojaId)));
  if (pg) return pg.status === 'confirmado' ? 'confirmado' : 'aguardando';
  return 'apagar'; // todo funcionário sem pagamento no período tem o botão de pagar
}

// Bloco "Comissões no período" — usado em Relatórios e em Financeiro → Comissões a pagar.
// `volta` diz para qual tela o "Paguei"/"Cancelar" devolve.
// Sem `loja` (ex.: Relatórios) o card só mostra; pagar/cancelar é em Financeiro → Comissões a pagar, loja por loja.
function comissoesCard({ comissoes = { lista: [], locSemVendedor: 0 }, pagamentosCom = [], de, ate, csrfToken = '', volta = '/relatorios', titulo = 'Comissões no período', loja = null, todas = false }) {
  const comLista = (comissoes && comissoes.lista) || [];
  const voltaInput = `<input type="hidden" name="volta" value="${escapeHtml(volta)}">`;
  const podePagar = !!loja || todas;
  const voltaLoja = `<input type="hidden" name="volta_loja" value="${todas ? 'todas' : (loja ? loja.id : '')}">`;
  const comRows = comLista
    .map((c) => {
      const det = c.itens
        .map((i) => `<tr><td>${escapeHtml(i.tipo)}</td><td>${escapeHtml(i.ref || '')}</td><td>${escapeHtml(formatDateOnly(String(i.data || '').slice(0, 10)))}</td><td>${i.cliente ? escapeHtml(i.cliente) : '<span class="muted">sem cliente</span>'}</td><td>${escapeHtml(i.descricao || '')}</td><td style="text-align:right;">${formatMoney(i.base)}</td><td style="text-align:right;">${pctTxt(i.pct)}</td><td style="text-align:right;">${i.pago ? formatMoney(i.valor) : '<span class="muted">parcela não paga</span>'}</td></tr>`)
        .join('');
      const sit = situacao(c, pagamentosCom);
      let acao = '';
      if (sit === 'confirmado') acao = '<span class="badge badge-ok">Pago e confirmado</span>';
      else if (sit === 'aguardando') acao = '<span class="badge badge-orcamento">Pago · aguardando confirmação</span>';
      else if (sit === 'apagar' && !podePagar) acao = '<a class="link-btn" href="/comissoes">Pagar em Comissões a pagar</a>';
      else if (sit === 'apagar') {
        const semPct = (c.modoMoto !== 'tabela' && !c.pctMoto) || !c.pctLoc || !c.pctSeg;
        const avisoPct = semPct ? `<div style="font-size:12px;color:#a1352a;margin-top:4px;">⚠ % de comissão não configurado. <a class="link-btn" href="/usuarios/${c.id}/editar">Configurar</a></div>` : '';
        const nomeJs = escapeHtml(c.nome).replace(/'/g, '');
        acao = `<form method="POST" action="/comissoes/pagar" style="margin:0;display:flex;flex-direction:column;gap:6px;align-items:flex-end;" onsubmit="var v=this.valor.value.trim();if(!v){alert('Informe o valor a pagar.');return false;}var calc='${c.total.toFixed(2).replace('.', ',')}';if(v.replace(/\\./g,'')!==calc&&!this.observacoes.value.trim()){alert('Valor diferente do calculado (R$ '+calc+'): escreva o motivo.');this.observacoes.focus();return false;}return confirm('Registrar pagamento de R$ ' + v + ' para ${nomeJs} em ' + this.forma_pagamento.options[this.forma_pagamento.selectedIndex].text + '? Entra em Contas a Pagar desta loja como pago (dinheiro sai do seu caixa como sangria) e ele recebe o aviso para confirmar com a senha.');">
          <input type="hidden" name="csrf" value="${escapeHtml(csrfToken)}"><input type="hidden" name="vendedor_id" value="${c.id}">
          <input type="hidden" name="loja_id" value="${c.lojaId || (loja && loja.id) || ''}">${voltaLoja}
          <input type="hidden" name="de" value="${escapeHtml(de)}"><input type="hidden" name="ate" value="${escapeHtml(ate)}">${voltaInput}
          <div style="display:flex;gap:6px;align-items:center;">
            <input name="valor" inputmode="decimal" placeholder="Valor R$" value="${c.total > 0 ? c.total.toFixed(2).replace('.', ',') : ''}" style="width:110px;text-align:right;" title="Calculado: ${formatMoney(c.total)}. Pode alterar (com motivo).">
            <select name="forma_pagamento" required style="width:auto;"><option value="">Forma…</option><option value="pix">Pix</option><option value="dinheiro">Dinheiro (sai do caixa)</option><option value="transferencia">Transferência</option></select>
            <button class="btn btn-sm" type="submit">💰 Pagar</button>
          </div>
          <input name="observacoes" placeholder="Motivo (obrigatório se mudar o valor)" style="width:100%;max-width:330px;font-size:12px;">
          ${avisoPct}</form>`;
      }
      return `
    <tr>
      <td>${escapeHtml(c.nome)}${todas && c.lojaNome ? `<div style="font-size:12px;font-weight:600;color:#9a6b00;">${escapeHtml(c.lojaNome)}</div>` : ''}${clientesResumo(c.itens)}</td>
      <td style="text-align:right;">${c.modoMoto === 'tabela' ? `${c.qtdMoto} moto(s) pela tabela = <strong>${formatMoney(c.cMoto)}</strong>` : `${formatMoney(c.baseMoto)} × ${pctTxt(c.pctMoto)} = <strong>${formatMoney(c.cMoto)}</strong>`}</td>
      <td style="text-align:right;">${formatMoney(c.baseLoc)} × ${pctTxt(c.pctLoc)} = <strong>${formatMoney(c.cLoc)}</strong></td>
      <td style="text-align:right;">${formatMoney(c.baseSeg)} × ${pctTxt(c.pctSeg)} = <strong>${formatMoney(c.cSeg)}</strong></td>
      <td style="text-align:right;font-weight:700;">${formatMoney(c.total)}</td>
      <td style="text-align:right;">${acao}</td>
    </tr>
    <tr><td colspan="6" style="padding-top:0;"><details><summary class="muted" style="cursor:pointer;">Ver o que entrou (${c.itens.length})</summary>
      <table style="margin-top:6px;"><thead><tr><th>Tipo</th><th>Ref.</th><th>Data</th><th>Cliente</th><th>Item</th><th style="text-align:right;">Base</th><th style="text-align:right;">%</th><th style="text-align:right;">Comissão</th></tr></thead><tbody>${det}</tbody></table>
    </details></td></tr>`;
    })
    .join('');
  const comTotal = comLista.reduce((s, c) => s + c.total, 0);

  return `
      <div class="card" style="margin-top:4px;">
        <div class="page-header" style="margin-bottom:12px;">
          <div><h2 style="margin:0;">${escapeHtml(titulo)}</h2><p class="subtitle" style="margin:0;">Motos e seguro: vendas pagas (baixa no período). Locação: 1ª parcela, só depois de paga. Percentuais e modo (% ou tabela) no cadastro de cada usuário. <a class="link-btn" href="/comissoes/tabela">Editar tabela de faixas</a></p></div>
        </div>
        ${
          comRows
            ? `<table><thead><tr><th>Vendedor</th><th style="text-align:right;">Motos</th><th style="text-align:right;">Locação (1ª parcela)</th><th style="text-align:right;">Adesão de seguro</th><th style="text-align:right;">Total</th><th></th></tr></thead><tbody>${comRows}</tbody>
               <tfoot><tr><td style="font-weight:700;">Total</td><td></td><td></td><td></td><td style="text-align:right;font-weight:700;">${formatMoney(comTotal)}</td><td></td></tr></tfoot></table>`
            : '<p class="muted">Nenhuma comissão no período.</p>'
        }
        ${(pagamentosCom || []).length ? `<h3 style="margin:18px 0 6px;">Pagamentos de comissão que cobrem este período</h3>
          <table><thead><tr><th>Vendedor</th><th>Período</th><th style="text-align:right;">Valor</th><th>Forma</th><th>Pago em</th><th>Pago por</th><th>Situação</th><th></th></tr></thead><tbody>${pagamentosCom.map((p) => `<tr><td>${escapeHtml(p.vendedor_nome)}${todas && p.loja_nome ? `<div class="muted" style="font-size:12px;">${escapeHtml(p.loja_nome)}</div>` : ''}</td><td>${escapeHtml(formatDateOnly(p.periodo_de))} a ${escapeHtml(formatDateOnly(p.periodo_ate))}</td><td style="text-align:right;">${formatMoney(p.valor)}</td><td>${escapeHtml(FORMA_TXT[p.forma_pagamento] || '—')}</td><td>${escapeHtml(formatDate(p.pago_em))}</td><td>${escapeHtml(p.pago_por_nome || '')}</td><td>${p.status === 'confirmado' ? `<span class="badge badge-ok">Confirmado ${escapeHtml(formatDate(p.confirmado_em))}</span>` : '<span class="badge badge-orcamento">Aguardando o vendedor</span>'}</td><td>${p.status === 'aguardando' && podePagar ? `<form method="POST" action="/comissoes/${p.id}/cancelar" style="margin:0;" onsubmit="return confirm('Cancelar este pagamento de comissão? O lançamento em Contas a Pagar também sai e, se foi em dinheiro com o caixa ainda aberto, a sangria é desfeita.');"><input type="hidden" name="csrf" value="${escapeHtml(csrfToken)}">${voltaInput}${voltaLoja}<button class="btn btn-secondary btn-sm" type="submit">Cancelar</button></form>` : ''}</td></tr>`).join('')}</tbody></table>
          <p class="muted" style="margin:6px 0 0;">O valor pago fica gravado com o cálculo do momento. Se uma venda mudar depois, cancele (enquanto não confirmado) e pague de novo.</p>` : ''}
        ${comissoes && comissoes.locSemVendedor ? `<p class="muted" style="margin:10px 0 0;">⚠ ${comissoes.locSemVendedor} locação(ões) no período sem vendedor — não entram na comissão. <a class="link-btn" href="/comissoes/locacoes-sem-vendedor?de=${escapeHtml(de)}&ate=${escapeHtml(ate)}">Definir vendedor em lote</a></p>` : ''}
      </div>`;
}

// Financeiro → Comissões a pagar.
function comissoesPagarPage({ user, flash, de, ate, comissoes, pagamentosCom = [], csrfToken = '', loja = null, lojas = [], todas = false }) {
  const lista = (comissoes && comissoes.lista) || [];
  let aPagar = 0; let qtdAPagar = 0; let aguardando = 0; let confirmado = 0;
  for (const c of lista) {
    const sit = situacao(c, pagamentosCom);
    if (sit === 'apagar' && c.total > 0) { aPagar += c.total; qtdAPagar += 1; }
  }
  for (const p of pagamentosCom) {
    if (p.status === 'confirmado') confirmado += Number(p.valor) || 0;
    else if (p.status === 'aguardando') aguardando += Number(p.valor) || 0;
  }
  const tile = (rotulo, valor, sub, cor) => `
        <div class="card" style="flex:1;min-width:200px;margin:0;">
          <div class="muted" style="font-size:13px;">${rotulo}</div>
          <div style="font-size:24px;font-weight:700;color:${cor};">${formatMoney(valor)}</div>
          <div class="muted" style="font-size:12px;">${sub}</div>
        </div>`;

  return layout({
    title: 'Comissões a pagar',
    activeNav: 'comissoes-pagar',
    user,
    flash,
    children: `
      <div class="page-header">
        <div>
          <h1>Comissões a pagar</h1>
          <p class="subtitle">${todas ? '<strong>Todas as lojas</strong> · ' : loja && loja.nome ? `<strong>${escapeHtml(loja.nome)}</strong> · ` : ''}Quanto cada vendedor tem a receber no período, o que já foi pago e o que falta. Cada loja paga as suas comissões, separada das outras.</p>
        </div>
      </div>

      <div class="card">
        <form method="GET" action="/comissoes" class="form-grid" style="align-items:end;">
          <div class="field">
            <label for="de">De</label>
            <input type="date" id="de" name="de" value="${escapeHtml(de)}">
          </div>
          <div class="field">
            <label for="ate">Até</label>
            <input type="date" id="ate" name="ate" value="${escapeHtml(ate)}">
          </div>
          ${lojas.length > 1 ? `<div class="field">
            <label for="loja">Loja</label>
            <select id="loja" name="loja">${todas || loja ? `<option value="todas"${todas ? ' selected' : ''}>Todas as lojas</option>` : ''}${lojas.map((l) => `<option value="${l.id}"${loja && String(loja.id) === String(l.id) ? ' selected' : ''}>${escapeHtml(l.nome)}</option>`).join('')}</select>
          </div>` : ''}
          <div class="field">
            <button class="btn" type="submit">Ver período</button>
          </div>
        </form>
      </div>

      <div style="display:flex;gap:12px;flex-wrap:wrap;margin:4px 0 12px;">
        ${tile('A pagar', aPagar, `${qtdAPagar} vendedor(es) sem pagamento no período`, '#a1352a')}
        ${tile('Pago · aguardando confirmação', aguardando, 'vendedor ainda não confirmou com a senha', '#9a6b00')}
        ${tile('Pago e confirmado', confirmado, 'recebimento confirmado pelo vendedor', '#1f6b3a')}
      </div>

      ${loja || todas ? comissoesCard({ comissoes, pagamentosCom, de, ate, csrfToken, volta: '/comissoes', titulo: 'Por vendedor', loja, todas }) : '<div class="card"><p class="muted">Nenhuma loja ativa cadastrada.</p></div>'}
    `,
  });
}

// Locações sem vendedor: definir o vendedor de várias de uma vez.
function locacoesSemVendedorPage({ user, flash, de, ate, locs = [], vendedores = [], csrfToken = '' }) {
  const opts = vendedores.map((v) => `<option value="${v.id}">${escapeHtml(v.name)}</option>`).join('');
  const rows = locs.map((l) => `
      <tr>
        <td><input type="checkbox" name="loc_ids" value="${l.id}" class="lsv-ck"></td>
        <td><a class="link-btn" href="/locacoes/${l.id}/editar">#${l.id}</a></td>
        <td>${escapeHtml(formatDateOnly(String(l.data_saida || '').slice(0, 10)))}</td>
        <td>${escapeHtml(l.cliente_nome || 'sem cliente')}</td>
        <td>${escapeHtml(l.modelo || '')}</td>
        <td style="text-align:right;">${l.parcela_valor != null ? formatMoney(l.parcela_valor) : '—'}</td>
        <td>${l.parcela_paga ? '<span class="badge badge-ok">paga</span>' : '<span class="muted">em aberto</span>'}</td>
      </tr>`).join('');
  return layout({
    title: 'Locações sem vendedor',
    activeNav: 'comissoes-pagar',
    user,
    flash,
    children: `
      <div class="page-header"><div>
        <h1>Locações sem vendedor</h1>
        <p class="subtitle">Sem vendedor a locação não gera comissão. Marque as locações, escolha o vendedor e salve. <a class="link-btn" href="/comissoes?de=${escapeHtml(de)}&ate=${escapeHtml(ate)}">Voltar para Comissões a pagar</a></p>
      </div></div>
      <div class="card">
        <form method="GET" action="/comissoes/locacoes-sem-vendedor" class="form-grid" style="align-items:end;">
          <div class="field"><label for="de">Saída de</label><input type="date" id="de" name="de" value="${escapeHtml(de)}"></div>
          <div class="field"><label for="ate">Até</label><input type="date" id="ate" name="ate" value="${escapeHtml(ate)}"></div>
          <div class="field"><button class="btn" type="submit">Ver período</button></div>
        </form>
      </div>
      <div class="card">
        ${locs.length ? `<form method="POST" action="/comissoes/locacoes-sem-vendedor" onsubmit="var n=this.querySelectorAll('.lsv-ck:checked').length;if(!n){alert('Marque pelo menos uma locação.');return false;}return confirm('Definir ' + this.vendedor_id.options[this.vendedor_id.selectedIndex].text + ' como vendedor de ' + n + ' locação(ões)?');">
          <input type="hidden" name="csrf" value="${escapeHtml(csrfToken)}"><input type="hidden" name="de" value="${escapeHtml(de)}"><input type="hidden" name="ate" value="${escapeHtml(ate)}">
          <div class="form-grid" style="align-items:end;margin-bottom:10px;">
            <div class="field"><label for="vendedor_id">Vendedor para as marcadas</label><select id="vendedor_id" name="vendedor_id" required><option value="">Escolha…</option>${opts}</select></div>
            <div class="field"><button class="btn" type="submit">Salvar vendedor</button></div>
          </div>
          <table><thead><tr><th><input type="checkbox" title="Marcar todas" onclick="document.querySelectorAll('.lsv-ck').forEach(function(c){c.checked=this.checked;}, this)"></th><th>Locação</th><th>Saída</th><th>Cliente</th><th>Moto</th><th style="text-align:right;">1ª parcela</th><th>Situação</th></tr></thead><tbody>${rows}</tbody></table>
        </form>
        <p class="muted" style="margin:8px 0 0;">${locs.length} locação(ões) sem vendedor no período. A comissão de locação entra quando a 1ª parcela está paga.</p>` : '<p class="muted">Nenhuma locação sem vendedor neste período. 👍</p>'}
      </div>`,
  });
}

module.exports = { locacoesSemVendedorPage, comissoesCard, comissoesPagarPage };
