'use strict';

const { layout } = require('./layout');
const { escapeHtml, formatMoney, formatDate } = require('../utils');

const FORMAS = [
  ['dinheiro', 'Dinheiro'],
  ['pix', 'Pix'],
  ['debito', 'Cartão de débito'],
  ['credito', 'Cartão de crédito'],
  ['outros', 'Boleto / outros'],
];
const FORMA_LABEL = Object.fromEntries(FORMAS);

const STATUS = {
  aberto: '<span class="badge badge-execucao">Aberto</span>',
  fechado: '<span class="badge badge-orcamento">Fechado · aguardando conferência</span>',
  conferido: '<span class="badge badge-ok">Conferido</span>',
};

function cents(v) {
  return Math.round((Number(v) || 0) * 100);
}
function diferencaSessao(s, forma) {
  return (cents(s['cont_' + forma]) - cents(s['esp_' + forma])) / 100;
}
function maiorDiferenca(s) {
  return Math.max(...FORMAS.map(([f]) => Math.abs(diferencaSessao(s, f))));
}
function difHtml(v) {
  if (Math.abs(v) < 0.005) return '<span style="color:#1f6b3a;">R$ 0,00</span>';
  const cor = v < 0 ? '#a1352a' : '#8a6d00';
  return `<strong style="color:${cor};">${v < 0 ? 'Falta ' : 'Sobra '}${formatMoney(Math.abs(v))}</strong>`;
}

// ---------------- Tela principal do operador ----------------
function caixaPage({ user, flash, csrfToken, ativo, lojas, abertas, recentes, pendente, limite, podeGerir }) {
  if (!ativo) {
    return layout({
      title: 'Caixa',
      activeNav: 'caixa',
      user,
      flash,
      children: `
        <div class="page-header"><div><h1>Abrir / fechar caixa</h1></div></div>
        <div class="card">
          <p>A abertura e o fechamento de caixa estão <strong>desligados</strong> nesta empresa.</p>
          ${podeGerir ? '<p><a class="btn" href="/configuracoes/caixa">Ligar em Configurações &gt; Caixa</a></p>' : '<p class="muted">Peça para a Direção ligar em Configurações &gt; Caixa.</p>'}
        </div>`,
    });
  }

  const lojasComCaixaAberto = new Set(abertas.map((a) => String(a.loja_id)));
  const lojasLivres = lojas.filter((l) => !lojasComCaixaAberto.has(String(l.id)));

  const abrirCard = pendente
    ? `<div class="card" style="border-left:4px solid #a1352a;">
         <h2 style="margin-top:0;">Justificativa pendente</h2>
         <p>O caixa #${pendente.id} fechou com diferença acima de ${formatMoney(limite)}. Justifique antes de abrir outro caixa.</p>
         <a class="btn" href="/caixa/${pendente.id}">Justificar agora</a>
       </div>`
    : lojasLivres.length
    ? `<div class="card">
         <h2 style="margin-top:0;">Abrir caixa</h2>
         <p class="muted" style="margin-top:-4px;">Conte o dinheiro que está na gaveta antes de começar (fundo de troco).</p>
         <form method="POST" action="/caixa/abrir">
           <input type="hidden" name="csrf" value="${escapeHtml(csrfToken)}">
           <div class="form-grid">
             <div class="field"><label for="loja_id">Loja</label>
               <select id="loja_id" name="loja_id" required>
                 ${lojasLivres.map((l) => `<option value="${l.id}">${escapeHtml(l.nome)}</option>`).join('')}
               </select>
             </div>
             <div class="field"><label for="fundo_troco">Fundo de troco (R$)</label>
               <input type="number" id="fundo_troco" name="fundo_troco" min="0" step="0.01" value="0.00" required>
             </div>
           </div>
           <button class="btn" type="submit">Abrir caixa</button>
         </form>
       </div>`
    : abertas.length
    ? ''
    : '<div class="card"><p class="muted">Seu usuário não tem loja liberada para abrir caixa.</p></div>';

  const abertasHtml = abertas
    .map((a) => {
      const movRows = (a.movimentos || [])
        .map(
          (mv) => `<tr><td>${formatDate(mv.created_at)}</td><td>${mv.tipo === 'sangria' ? (mv.destino === 'despesa' ? 'Sangria — despesa' : mv.destino === 'diretor' ? 'Sangria — ao diretor' : 'Sangria (saída)') : 'Suprimento (entrada)'}</td><td>${escapeHtml(mv.descricao || '')}</td><td style="text-align:right;">${mv.tipo === 'sangria' ? '−' : '+'} ${formatMoney(mv.valor)}</td></tr>`
        )
        .join('');
      return `
      <div class="card" style="border-left:4px solid #2c6ea8;">
        <h2 style="margin-top:0;">Caixa #${a.id} — ${escapeHtml(a.loja_nome || '')} ${STATUS.aberto}</h2>
        <p class="muted" style="margin-top:-4px;">Aberto em ${formatDate(a.aberto_em)} · fundo de troco ${formatMoney(a.fundo_troco)} · ${a.qtdVendas} venda(s) recebida(s) nesta sessão.</p>

        <h3>Sangria / suprimento</h3>
        <form method="POST" action="/caixa/${a.id}/movimento">
          <input type="hidden" name="csrf" value="${escapeHtml(csrfToken)}">
          <div class="form-grid">
            <div class="field"><label>Tipo</label>
              <select name="tipo" required onchange="var d=this.form.querySelector('.cx-destino');d.style.display=this.value==='sangria'?'':'none';d.querySelector('select').required=this.value==='sangria';">
                <option value="sangria">Sangria — tirar dinheiro da gaveta</option>
                <option value="suprimento">Suprimento — colocar dinheiro na gaveta (troco)</option>
              </select>
            </div>
            <div class="field cx-destino"><label>Para onde foi o dinheiro?</label>
              <select name="destino" required>
                <option value="">Escolha…</option>
                <option value="diretor">Entregue ao diretor / cofre</option>
                <option value="despesa">Despesa da loja (pagou algo)</option>
              </select>
            </div>
            <div class="field"><label>Valor (R$)</label><input type="number" name="valor" min="0.01" step="0.01" required></div>
            <div class="field"><label>Motivo (obrigatório)</label><input type="text" name="motivo" required maxlength="200" placeholder="Ex.: levado ao cofre pelo gerente"></div>
          </div>
          <button class="btn btn-secondary btn-sm" type="submit">Registrar</button>
        </form>
        ${movRows ? `<table style="margin-top:10px;"><thead><tr><th>Data</th><th>Tipo</th><th>Motivo</th><th style="text-align:right;">Valor</th></tr></thead><tbody>${movRows}</tbody></table>` : ''}

        <h3 style="margin-top:20px;">Fechar caixa (contagem cega)</h3>
        <p class="muted" style="margin-top:-4px;">Conte a gaveta e some os comprovantes da maquininha, do Pix e de boletos/outros (vendas, O.S. e parcelas de locação). Informe o que você <strong>contou</strong> — o sistema compara com o esperado depois de fechar. Use 0 quando não houver.</p>
        <form method="POST" action="/caixa/${a.id}/fechar" onsubmit="return confirm('Fechar o caixa com esses valores? Depois de fechado não dá pra alterar.');">
          <input type="hidden" name="csrf" value="${escapeHtml(csrfToken)}">
          <div class="form-grid">
            ${FORMAS.map(([f, label]) => `<div class="field"><label>${label} contado (R$)</label><input type="number" name="cont_${f}" min="0" step="0.01" required></div>`).join('')}
          </div>
          <button class="btn btn-danger" type="submit">Fechar caixa</button>
        </form>
      </div>`;
    })
    .join('');

  const recentesRows = (recentes || [])
    .map(
      (r) => `<tr><td><a class="link-btn" href="/caixa/${r.id}">#${r.id}</a></td><td>${escapeHtml(r.loja_nome || '-')}</td><td>${formatDate(r.aberto_em)}</td><td>${formatDate(r.fechado_em)}</td><td>${STATUS[r.status] || escapeHtml(r.status)}</td><td>${difHtml(diferencaSessao(r, 'dinheiro'))}</td></tr>`
    )
    .join('');

  return layout({
    title: 'Caixa',
    activeNav: 'caixa',
    user,
    flash,
    children: `
      <div class="page-header">
        <div>
          <h1>Abrir / fechar caixa</h1>
          <p class="subtitle">Um caixa por loja e por operador. A baixa das vendas só entra num caixa aberto.</p>
        </div>
        <div class="actions-row" style="margin-top:0;"><a class="btn btn-secondary btn-sm" href="/caixa/relatorio">Fechamentos</a></div>
      </div>
      ${abertasHtml}
      ${abrirCard}
      <div class="card">
        <h2>Meus últimos fechamentos</h2>
        ${recentesRows ? `<table><thead><tr><th>Caixa</th><th>Loja</th><th>Aberto</th><th>Fechado</th><th>Status</th><th>Diferença (dinheiro)</th></tr></thead><tbody>${recentesRows}</tbody></table>` : '<div class="empty">Nenhum caixa fechado ainda.</div>'}
      </div>`,
  });
}

// ---------------- Detalhe / resumo de uma sessão ----------------
function caixaSessaoPage({ user, flash, csrfToken, sessao: s, esperadoAgora, vendas, movimentos, gestor, limite, ehOperador, osSessao = [], parcelasDinheiro = [] }) {
  const aberto = s.status === 'aberto';
  const linhasResumo = FORMAS.map(([f, label]) => {
    if (aberto) {
      return `<tr><td>${label}</td><td style="text-align:right;">${formatMoney(esperadoAgora ? esperadoAgora[f] : 0)}</td><td style="text-align:right;">—</td><td>—</td></tr>`;
    }
    return `<tr><td>${label}</td><td style="text-align:right;">${formatMoney(s['esp_' + f])}</td><td style="text-align:right;">${formatMoney(s['cont_' + f])}</td><td>${difHtml(diferencaSessao(s, f))}</td></tr>`;
  }).join('');

  const acimaLimite = !aberto && maiorDiferenca(s) > (Number(limite) || 0) + 0.004;

  const justificarCard =
    s.status === 'fechado' && ehOperador && acimaLimite && !s.justificativa
      ? `<div class="card" style="border-left:4px solid #a1352a;">
           <h2 style="margin-top:0;">Justifique a diferença</h2>
           <p class="muted" style="margin-top:-4px;">A diferença passou do limite de ${formatMoney(limite)}. Explique o que aconteceu — sem isso você não abre outro caixa.</p>
           <form method="POST" action="/caixa/${s.id}/justificar">
             <input type="hidden" name="csrf" value="${escapeHtml(csrfToken)}">
             <div class="field"><textarea name="justificativa" rows="3" required minlength="5" style="width:100%;"></textarea></div>
             <button class="btn" type="submit">Enviar justificativa</button>
           </form>
         </div>`
      : '';

  const conferirCard =
    s.status === 'fechado' && gestor && !ehOperador
      ? `<div class="card" style="border-left:4px solid #1f6b3a;">
           <h2 style="margin-top:0;">Conferência da Direção</h2>
           <p class="muted" style="margin-top:-4px;">Confira o dinheiro físico e os comprovantes. ${acimaLimite && !s.justificativa ? '<strong>O operador ainda não justificou a diferença.</strong>' : ''}</p>
           <form method="POST" action="/caixa/${s.id}/conferir" onsubmit="return confirm('Marcar este caixa como conferido?');">
             <input type="hidden" name="csrf" value="${escapeHtml(csrfToken)}">
             <div class="field"><label>Observação (opcional)</label><input type="text" name="obs" maxlength="200"></div>
             <button class="btn" type="submit">Marcar como conferido</button>
           </form>
         </div>`
      : '';

  const vendasRows = (vendas || [])
    .map((v) => {
      const formas = (v.pagamentos || []).map((p) => `${FORMA_LABEL[p.forma] || escapeHtml(p.forma)} ${formatMoney(p.valor)}`).join(' + ');
      return `<tr><td><a class="link-btn" href="/vendas/${v.id}">${escapeHtml(v.numero)}</a></td><td>${escapeHtml(v.cliente_nome || '-')}</td><td>${formatDate(v.finalizada_at)}</td><td>${formas || '-'}${Number(v.troco) > 0 ? ` <span class="muted">(troco ${formatMoney(v.troco)})</span>` : ''}</td><td style="text-align:right;">${formatMoney(v.valor_total)}</td></tr>`;
    })
    .join('');
  const osRows = (osSessao || [])
    .map((o) => {
      const formas = (o.pagamentos || []).map((p) => `${FORMA_LABEL[p.forma] || escapeHtml(p.forma)} ${formatMoney(p.valor)}`).join(' + ');
      return `<tr><td><a class="link-btn" href="/os/${o.id}">${escapeHtml(o.numero)}</a></td><td>${escapeHtml(o.cliente_nome || '-')}</td><td>${formatDate(o.pago_em)}</td><td>${formas || '-'}${Number(o.troco) > 0 ? ` <span class="muted">(troco ${formatMoney(o.troco)})</span>` : ''}</td><td style="text-align:right;">${formatMoney(o.total)}</td></tr>`;
    })
    .join('');
  const parcRows = (parcelasDinheiro || [])
    .map((mv) => `<tr><td>${formatDate(mv.created_at)}</td><td>${escapeHtml(mv.descricao || '')}</td><td>${FORMA_LABEL[mv.forma || 'dinheiro'] || escapeHtml(mv.forma || '')}</td><td style="text-align:right;">${formatMoney(mv.valor)}</td></tr>`)
    .join('');
  const movRows = (movimentos || [])
    .map((mv) => `<tr><td>${formatDate(mv.created_at)}</td><td>${mv.tipo === 'sangria' ? (mv.destino === 'despesa' ? 'Sangria — despesa' : mv.destino === 'diretor' ? 'Sangria — ao diretor' : 'Sangria') : 'Suprimento'}</td><td>${escapeHtml(mv.descricao || '')}</td><td style="text-align:right;">${mv.tipo === 'sangria' ? '−' : '+'} ${formatMoney(mv.valor)}</td></tr>`)
    .join('');

  return layout({
    title: `Caixa #${s.id}`,
    activeNav: 'caixa-relatorio',
    user,
    flash,
    children: `
      <div class="page-header">
        <div>
          <h1>Caixa #${s.id} ${STATUS[s.status] || ''}</h1>
          <p class="subtitle">Loja: ${escapeHtml(s.loja_nome || '-')} · Operador: ${escapeHtml(s.operador_nome || '-')} · Aberto em ${formatDate(s.aberto_em)}${s.fechado_em ? ` · Fechado em ${formatDate(s.fechado_em)}` : ''} · Fundo de troco ${formatMoney(s.fundo_troco)}</p>
        </div>
        <div class="actions-row" style="margin-top:0;"><a class="btn btn-secondary btn-sm" href="/caixa/relatorio">Voltar</a></div>
      </div>
      ${justificarCard}
      <div class="card">
        <h2 style="margin-top:0;">${aberto ? 'Esperado até agora (só a Direção vê com o caixa aberto)' : 'Esperado x contado'}</h2>
        <table>
          <thead><tr><th>Forma</th><th style="text-align:right;">Esperado</th><th style="text-align:right;">Contado</th><th>Diferença</th></tr></thead>
          <tbody>${linhasResumo}</tbody>
        </table>
        <p class="muted" style="margin-top:8px;">Dinheiro esperado = fundo de troco + dinheiro recebido (vendas, O.S. e parcelas de locação, já sem o troco) + suprimentos − sangrias. As outras formas somam vendas, O.S. e parcelas de locação recebidas nesta sessão.</p>
        ${s.justificativa ? `<p><strong>Justificativa do operador:</strong> ${escapeHtml(s.justificativa)}</p>` : ''}
        ${s.status === 'conferido' ? `<p><strong>Conferido</strong> por ${escapeHtml(s.conferido_nome || '-')} em ${formatDate(s.conferido_em)}${s.conferido_obs ? ` — ${escapeHtml(s.conferido_obs)}` : ''}.</p>` : ''}
      </div>
      ${conferirCard}
      <div class="card">
        <h2>Vendas recebidas nesta sessão</h2>
        ${vendasRows ? `<table><thead><tr><th>Venda</th><th>Cliente</th><th>Baixa</th><th>Pagamento</th><th style="text-align:right;">Total</th></tr></thead><tbody>${vendasRows}</tbody></table>` : '<div class="empty">Nenhuma venda recebida nesta sessão.</div>'}
      </div>
      ${osRows ? `<div class="card"><h2>O.S. recebidas nesta sessão</h2><table><thead><tr><th>O.S.</th><th>Cliente</th><th>Baixa</th><th>Pagamento</th><th style="text-align:right;">Total</th></tr></thead><tbody>${osRows}</tbody></table></div>` : ''}
      ${parcRows ? `<div class="card"><h2>Parcelas de locação recebidas</h2><table><thead><tr><th>Data</th><th>Descrição</th><th>Forma</th><th style="text-align:right;">Valor</th></tr></thead><tbody>${parcRows}</tbody></table></div>` : ''}
      <div class="card">
        <h2>Sangrias e suprimentos</h2>
        ${movRows ? `<table><thead><tr><th>Data</th><th>Tipo</th><th>Motivo</th><th style="text-align:right;">Valor</th></tr></thead><tbody>${movRows}</tbody></table>` : '<div class="empty">Nenhuma sangria ou suprimento.</div>'}
      </div>`,
  });
}

// ---------------- Relatório de fechamentos ----------------
function caixaRelatorioPage({ user, flash, sessoes, filtros, lojas, operadores, gestor, limite }) {
  const tot = { esp: 0, cont: 0 };
  const rows = (sessoes || [])
    .map((s) => {
      const aberto = s.status === 'aberto';
      const difDin = aberto ? null : diferencaSessao(s, 'dinheiro');
      const maior = aberto ? 0 : maiorDiferenca(s);
      if (!aberto) {
        for (const [f] of FORMAS) {
          tot.esp += Number(s['esp_' + f]) || 0;
          tot.cont += Number(s['cont_' + f]) || 0;
        }
      }
      const alerta = !aberto && maior > (Number(limite) || 0) + 0.004;
      return `<tr${alerta ? ' style="background:#fbeeee;"' : ''}>
        <td><a class="link-btn" href="/caixa/${s.id}">#${s.id}</a></td>
        <td>${escapeHtml(s.loja_nome || '-')}</td>
        <td>${escapeHtml(s.operador_nome || '-')}</td>
        <td>${formatDate(s.aberto_em)}</td>
        <td>${formatDate(s.fechado_em)}</td>
        <td>${STATUS[s.status] || escapeHtml(s.status)}</td>
        <td style="text-align:right;">${aberto ? '—' : formatMoney(FORMAS.reduce((t, [f]) => t + (Number(s['esp_' + f]) || 0), 0))}</td>
        <td>${aberto ? '—' : difHtml(difDin)}</td>
        <td>${alerta ? (s.justificativa ? 'Justificada' : '<strong style="color:#a1352a;">Sem justificativa</strong>') : ''}</td>
      </tr>`;
    })
    .join('');

  const sel = (v, atual) => (String(v) === String(atual) ? 'selected' : '');
  return layout({
    title: 'Fechamentos de caixa',
    activeNav: 'caixa-relatorio',
    user,
    flash,
    children: `
      <div class="page-header">
        <div>
          <h1>Fechamentos de caixa</h1>
          <p class="subtitle">Esperado x contado por dia, loja e operador. Linhas em vermelho passaram do limite de ${formatMoney(limite)}.</p>
        </div>
      </div>
      <div class="card">
        <form method="GET" action="/caixa/relatorio" style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end;margin:0;">
          <div class="field" style="margin:0;"><label>De</label><input type="date" name="de" value="${escapeHtml(filtros.de || '')}"></div>
          <div class="field" style="margin:0;"><label>Até</label><input type="date" name="ate" value="${escapeHtml(filtros.ate || '')}"></div>
          <div class="field" style="margin:0;"><label>Loja</label>
            <select name="loja_id"><option value="">Todas</option>${lojas.map((l) => `<option value="${l.id}" ${sel(l.id, filtros.loja_id)}>${escapeHtml(l.nome)}</option>`).join('')}</select>
          </div>
          ${gestor ? `<div class="field" style="margin:0;"><label>Operador</label>
            <select name="operador_id"><option value="">Todos</option>${operadores.map((o) => `<option value="${o.id}" ${sel(o.id, filtros.operador_id)}>${escapeHtml(o.name)}</option>`).join('')}</select>
          </div>` : ''}
          <button class="btn btn-sm" type="submit">Filtrar</button>
        </form>
      </div>
      <div class="card">
        ${rows ? `<table>
          <thead><tr><th>Caixa</th><th>Loja</th><th>Operador</th><th>Aberto</th><th>Fechado</th><th>Status</th><th style="text-align:right;">Esperado (todas as formas)</th><th>Diferença em dinheiro</th><th></th></tr></thead>
          <tbody>${rows}</tbody>
          <tfoot><tr><td colspan="6" style="font-weight:700;">Total dos fechados</td><td style="text-align:right;font-weight:700;">${formatMoney(tot.esp)}</td><td colspan="2">Contado: <strong>${formatMoney(tot.cont)}</strong> · Diferença: ${difHtml(tot.cont - tot.esp)}</td></tr></tfoot>
        </table>` : '<div class="empty">Nenhum caixa no período.</div>'}
      </div>`,
  });
}

module.exports = { caixaPage, caixaSessaoPage, caixaRelatorioPage };
