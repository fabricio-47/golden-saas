'use strict';

const { layout } = require('./layout');
const { escapeHtml, formatMoney, formatDate } = require('../utils');

const TIPOS = {
  entrada: { txt: 'Entrada (dinheiro)', cor: '#1f6b3a', sinal: '+' },
  comissao: { txt: 'Comissão paga em dinheiro', cor: '#9a6b00', sinal: '−' },
  despesa: { txt: 'Despesa paga em dinheiro', cor: '#6b4a9a', sinal: '−' },
  fechamento: { txt: 'Recebido pelo diretor', cor: '#a1352a', sinal: '−' },
};

// Caixa em espécie por loja: o que entrou em dinheiro, o que saiu pagando
// comissão, o que o diretor já recebeu e quanto ainda falta receber de cada loja.
function caixaEspeciePage({ user, flash, de, ate, loja = null, lojas = [], todas = false, linhas = [], movimentos = [], csrfToken, podeFechar }) {
  const soma = (k) => linhas.reduce((s, l) => s + (Number(l[k]) || 0), 0);
  const lojaSel = todas ? 'todas' : loja ? String(loja.id) : '';
  const lojasFechar = linhas.filter((l) => l.id != null);

  const linhasHtml = linhas
    .map((l) => `
      <tr>
        <td><strong>${escapeHtml(l.nome)}</strong></td>
        <td style="text-align:right;color:#1f6b3a;">${formatMoney(l.entrou)}</td>
        <td style="text-align:right;color:#9a6b00;">${l.comissao ? '− ' + formatMoney(l.comissao) : '—'}</td>
        <td style="text-align:right;color:#6b4a9a;">${l.despesa ? '− ' + formatMoney(l.despesa) : '—'}</td>
        <td style="text-align:right;color:#a1352a;">${l.recebido ? formatMoney(l.recebido) : '—'}</td>
        <td style="text-align:right;font-weight:700;${l.aReceber > 0 ? 'color:#8a6d1f;' : l.aReceber < 0 ? 'color:#a1352a;' : ''}">${formatMoney(l.aReceber)}</td>
      </tr>`)
    .join('');

  const movHtml = (movimentos || [])
    .map((mv) => {
      const t = TIPOS[mv.tipo_cx] || TIPOS.entrada;
      return `
      <tr>
        <td>${formatDate(mv.created_at)}</td>
        <td>${escapeHtml(mv.loja_nome || 'Sem loja')}</td>
        <td><span style="color:${t.cor};font-weight:600;">${t.txt}</span></td>
        <td>${escapeHtml(mv.descricao || '-')}${mv.venda_id ? ` <a class="link-btn" href="/vendas/${mv.venda_id}">(venda)</a>` : ''}</td>
        <td style="text-align:right;font-weight:600;color:${t.cor};">${t.sinal} ${formatMoney(mv.valor)}</td>
      </tr>`;
    })
    .join('');

  return layout({
    title: 'Caixa em espécie',
    activeNav: 'caixa-especie',
    user,
    flash,
    children: `
      <div class="page-header">
        <div>
          <h1>Caixa em espécie</h1>
          <p class="subtitle">Dinheiro físico de cada loja: o que entrou, o que o diretor já recebeu e o que falta receber</p>
        </div>
      </div>

      <div class="card">
        <form method="GET" action="/financeiro/caixa-especie" class="form-grid" style="align-items:end;">
          <div class="field"><label for="de">De</label><input type="date" id="de" name="de" value="${escapeHtml(de)}"></div>
          <div class="field"><label for="ate">Até</label><input type="date" id="ate" name="ate" value="${escapeHtml(ate)}"></div>
          ${lojas.length > 1 ? `<div class="field"><label for="loja">Loja</label>
            <select id="loja" name="loja">${todas || loja ? `<option value="todas"${todas ? ' selected' : ''}>Todas as lojas</option>` : ''}${lojas.map((l) => `<option value="${l.id}"${lojaSel === String(l.id) ? ' selected' : ''}>${escapeHtml(l.nome)}</option>`).join('')}</select></div>` : ''}
          <div class="field"><button class="btn" type="submit">Ver período</button></div>
        </form>
      </div>

      <div class="stat-grid">
        <div class="stat-card" style="border-left:4px solid #8a6d1f;">
          <div class="num" style="color:#8a6d1f;">${formatMoney(soma('aReceber'))}</div>
          <div class="label">A receber (saldo até ${escapeHtml(ate.split('-').reverse().join('/'))})</div>
        </div>
        <div class="stat-card" style="border-left:4px solid #a1352a;">
          <div class="num" style="color:#a1352a;">${formatMoney(soma('recebido'))}</div>
          <div class="label">Recebido pelo diretor no período</div>
        </div>
        <div class="stat-card" style="border-left:4px solid #1f6b3a;">
          <div class="num" style="color:#1f6b3a;">${formatMoney(soma('entrou'))}</div>
          <div class="label">Entrou em dinheiro no período</div>
        </div>
      </div>

      <div class="card">
        <h2 style="margin-top:0;">Por loja</h2>
        ${linhasHtml ? `<table>
          <thead><tr><th>Loja</th><th style="text-align:right;">Entrou em dinheiro</th><th style="text-align:right;">Comissão paga em dinheiro</th><th style="text-align:right;">Despesas em dinheiro</th><th style="text-align:right;">Recebido pelo diretor</th><th style="text-align:right;">A receber</th></tr></thead>
          <tbody>${linhasHtml}</tbody>
          ${linhas.length > 1 ? `<tfoot><tr><td style="font-weight:700;">Total</td><td style="text-align:right;font-weight:700;">${formatMoney(soma('entrou'))}</td><td style="text-align:right;font-weight:700;">${soma('comissao') ? '− ' + formatMoney(soma('comissao')) : '—'}</td><td style="text-align:right;font-weight:700;">${soma('despesa') ? '− ' + formatMoney(soma('despesa')) : '—'}</td><td style="text-align:right;font-weight:700;">${formatMoney(soma('recebido'))}</td><td style="text-align:right;font-weight:700;">${formatMoney(soma('aReceber'))}</td></tr></tfoot>` : ''}
        </table>
        <p class="muted" style="margin:8px 0 0;">Entrou, comissão e recebido são do período escolhido. "A receber" é o saldo acumulado até a data final: dinheiro que entrou, menos comissões e despesas pagas em dinheiro, e que ainda não chegou ao diretor. Sangria "entregue ao diretor" não desconta aqui: registre o recebimento abaixo quando pegar o dinheiro.</p>` : '<p class="muted">Nenhuma loja para mostrar.</p>'}
      </div>

      ${
        podeFechar && lojasFechar.length
          ? `<div class="card">
        <h2 style="margin-top:0;">Receber dinheiro da loja (diretor)</h2>
        <p class="muted" style="margin-top:-4px;">Ao pegar o dinheiro físico, escolha a loja e informe o valor conferido. Abate o "a receber" daquela loja.</p>
        <form method="POST" action="/financeiro/caixa-especie/fechar" onsubmit="return confirm('Confirmar o recebimento de R$ ' + this.valor.value + ' da loja ' + this.loja_id.options[this.loja_id.selectedIndex].text + '?');">
          <input type="hidden" name="csrf" value="${escapeHtml(csrfToken)}">
          <input type="hidden" name="de" value="${escapeHtml(de)}"><input type="hidden" name="ate" value="${escapeHtml(ate)}"><input type="hidden" name="volta_loja" value="${escapeHtml(lojaSel || 'todas')}">
          <div class="form-grid">
            <div class="field">
              <label for="loja_id">Loja</label>
              <select id="loja_id" name="loja_id" required onchange="var o=this.options[this.selectedIndex];document.getElementById('valor').value=o.getAttribute('data-saldo')||'';">
                ${lojasFechar.length > 1 ? '<option value="">Escolha a loja…</option>' : ''}
                ${lojasFechar.map((l) => `<option value="${l.id}" data-saldo="${Math.max(0, l.aReceber).toFixed(2)}">${escapeHtml(l.nome)} — a receber ${formatMoney(l.aReceber)}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label for="valor">Valor recebido em espécie (R$)</label>
              <input type="number" id="valor" name="valor" min="0.01" step="0.01" value="${lojasFechar.length === 1 ? Math.max(0, lojasFechar[0].aReceber).toFixed(2) : ''}" required>
            </div>
            <div class="field">
              <label for="obs">Observação (opcional)</label>
              <input type="text" id="obs" name="obs" placeholder="Ex.: Conferido e guardado no cofre">
            </div>
          </div>
          <button class="btn" type="submit">Registrar recebimento</button>
        </form>
      </div>`
          : ''
      }

      <div class="card">
        <h2>Movimentações no período</h2>
        ${
          movHtml
            ? `<table>
          <thead><tr><th>Data</th><th>Loja</th><th>Tipo</th><th>Descrição</th><th style="text-align:right;">Valor</th></tr></thead>
          <tbody>${movHtml}</tbody>
        </table>`
            : '<div class="empty">Nenhuma movimentação em dinheiro neste período.</div>'
        }
      </div>
    `,
  });
}

module.exports = { caixaEspeciePage };
