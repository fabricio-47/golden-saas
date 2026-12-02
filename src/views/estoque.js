'use strict';

const { layout } = require('./layout');
const { escapeHtml, formatMoney } = require('../utils');

const CATEGORIAS_SUGERIDAS = [
  'Bateria',
  'Controladora',
  'Motor',
  'Freios',
  'Pneus e câmaras',
  'Elétrica / Fiação',
  'Transmissão',
  'Outro',
];

function estoqueBadge(peca) {
  if (peca.quantidade <= 0) return '<span class="badge badge-atencao">Sem estoque</span>';
  if (peca.quantidade <= peca.estoque_minimo) return '<span class="badge" style="background:#fde8d8;color:var(--warn);">Estoque baixo</span>';
  return '<span class="badge badge-ok">OK</span>';
}

function pecasListPage({ user, flash, pecas, csrfToken, lojas, lojaFiltroId, mostrarColunaLoja, podeAlterar = true, podeGerenciar = true }) {
  const rows = pecas
    .map(
      (p) => `
    <tr data-busca="${escapeHtml([p.nome, p.categoria, p.codigo_barras, p.numero_serie, p.fornecedor_nome, p.loja_nome, (p.cores || []).map((c) => c.cor).join(' ')].filter(Boolean).join(' ').toLowerCase())}">
      <td><a class="link-btn" href="/estoque/${p.id}/editar">${escapeHtml(p.nome)}</a>${p.codigo_barras ? `<div class="muted">Cód. barras: ${escapeHtml(p.codigo_barras)}</div>` : ''}${p.numero_serie ? `<div class="muted">Série: ${escapeHtml(p.numero_serie)}</div>` : ''}${p.fornecedor_nome ? `<div class="muted">Fornecedor: ${escapeHtml(p.fornecedor_nome)}</div>` : ''}${p.cores && p.cores.length ? `<div class="muted">Cores: ${p.cores.map((c) => `${escapeHtml(c.cor)} (${c.quantidade})`).join(', ')}</div>` : ''}</td>
      ${mostrarColunaLoja ? `<td>${escapeHtml(p.loja_nome || '-')}</td>` : ''}
      <td>${escapeHtml(p.categoria || '-')}</td>
      <td>${p.quantidade}</td>
      <td>${estoqueBadge(p)}</td>
      <td>${p.custo_unitario !== null ? formatMoney(p.custo_unitario) : '-'}</td>
      <td>${formatMoney(p.preco_venda)}</td>
      <td>
        <div class="actions-row" style="margin:0;gap:8px;">
          ${p.__podeEditar ? `<a class="btn btn-sm btn-secondary" href="/estoque/${p.id}/editar">Editar</a>` : ''}
          <a class="btn btn-sm btn-secondary" href="/transferencias/novo?peca_id=${p.id}">Transferir</a>
          ${
            p.__podeEditar
              ? `<form method="POST" action="/estoque/${p.id}/excluir" onsubmit="return confirm('Excluir este produto do estoque?');">
            <input type="hidden" name="csrf" value="${escapeHtml(csrfToken)}">
            <button class="btn btn-sm btn-danger" type="submit">Excluir</button>
          </form>`
              : ''
          }
        </div>
      </td>
    </tr>`
    )
    .join('');

  const lojaFilterHtml =
    lojas && lojas.length > 1
      ? `<form method="GET" action="/estoque" class="actions-row" style="margin-top:0;margin-bottom:20px;">
          <select name="loja_id" onchange="this.form.submit()">
            <option value="">Todas as lojas que posso ver</option>
            ${lojas.map((l) => `<option value="${l.id}" ${String(lojaFiltroId) === String(l.id) ? 'selected' : ''}>${escapeHtml(l.nome)}</option>`).join('')}
          </select>
        </form>`
      : '';

  const totalPecas = pecas.length;
  const valorEstoque = pecas.reduce((sum, p) => sum + p.quantidade * (p.custo_unitario !== null && p.custo_unitario !== undefined ? p.custo_unitario : 0), 0);
  const estoqueBaixoCount = pecas.filter((p) => p.quantidade <= p.estoque_minimo).length;

  const statsHtml = `
      <div class="stat-grid">
        <div class="stat-card"><div class="num">${totalPecas}</div><div class="label">Produtos cadastrados${lojaFiltroId || (lojas && lojas.length > 1) ? ' (nesta visão)' : ''}</div></div>
        <div class="stat-card"><div class="num">${formatMoney(valorEstoque)}</div><div class="label">Valor em estoque (custo)</div></div>
        <div class="stat-card"><div class="num">${estoqueBaixoCount}</div><div class="label">Itens com estoque baixo ou zerado</div></div>
      </div>`;

  return layout({
    title: 'Estoque',
    activeNav: 'estoque',
    user,
    flash,
    children: `
      <div class="page-header">
        <div>
          <h1>Estoque de Produtos</h1>
          <p class="subtitle">Controle de quantidade, custo e preço de venda dos produtos da oficina</p>
        </div>
        <div class="actions-row" style="margin:0;">
          <a class="btn btn-secondary" href="/estoque/exportar">Exportar (Excel)</a>
          ${podeGerenciar ? `<a class="btn btn-secondary" href="/estoque/entrada">Registrar Entrada</a>
          <a class="btn" href="/estoque/novo">+ Novo Produto</a>` : ''}
        </div>
      </div>
      ${statsHtml}
      ${lojaFilterHtml}
      <div class="card">
        ${
          pecas.length
            ? `<div class="field" style="margin-bottom:12px;">
          <input type="text" id="estq_busca" placeholder="🔎 Buscar por nome, categoria, código de barras ou cor..." autocomplete="off" oninput="estqFiltra()">
          <p class="muted" id="estq_busca_msg" style="margin:4px 0 0;min-height:14px;"></p>
        </div>
        <table>
          <thead><tr><th>Produto</th>${mostrarColunaLoja ? '<th>Loja</th>' : ''}<th>Categoria</th><th>Qtd.</th><th>Situação</th><th>Custo</th><th>Preço de venda</th><th></th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        <div class="empty" id="estq_sem_resultado" style="display:none;">Nenhum produto bate com a busca.</div>`
            : '<div class="empty">Nenhum produto cadastrado ainda. <a class="link-btn" href="/estoque/novo">Cadastrar o primeiro</a></div>'
        }
      </div>
      <script>
        function estqFiltra() {
          var termo = (document.getElementById('estq_busca').value || '').toLowerCase().trim();
          var linhas = document.querySelectorAll('tr[data-busca]');
          var visiveis = 0;
          linhas.forEach(function (tr) {
            var match = !termo || tr.getAttribute('data-busca').indexOf(termo) !== -1;
            tr.style.display = match ? '' : 'none';
            if (match) visiveis++;
          });
          var msg = document.getElementById('estq_busca_msg');
          if (msg) msg.textContent = termo ? (visiveis + ' produto(s) encontrado(s)') : '';
          var semRes = document.getElementById('estq_sem_resultado');
          if (semRes) semRes.style.display = (termo && visiveis === 0) ? 'block' : 'none';
        }
      </script>
    `,
  });
}

function corRowHtml(i, cor, quantidade) {
  return `
    <div class="cor-row" style="display:flex;gap:8px;align-items:center;margin-bottom:8px;">
      <input type="text" name="cor_nome" placeholder="Cor (ex: Preto)" value="${escapeHtml(cor || '')}" style="flex:2;">
      <input type="number" name="cor_quantidade" min="0" step="1" placeholder="Qtd." value="${quantidade !== undefined && quantidade !== null ? quantidade : ''}" style="flex:1;">
      <button type="button" class="btn btn-sm btn-danger" onclick="this.closest('.cor-row').remove(); recalcQuantidadeTotal();">Remover</button>
    </div>`;
}

function entradaEstoqueFormPage({ user, flash, pecas, csrfToken, lojas, lojaFixaNome, fornecedores, pecaSelecionadaId }) {
  const datalistOptions = CATEGORIAS_SUGERIDAS.map((c) => `<option value="${escapeHtml(c)}">`).join('');
  const fornecedorOptions = (fornecedores || [])
    .map((f) => `<option value="${f.id}">${escapeHtml(f.nome)}</option>`)
    .join('');
  const produtoOptions = (pecas || [])
    .map((p) => `<option value="${p.id}" ${String(pecaSelecionadaId) === String(p.id) ? 'selected' : ''}>${escapeHtml(p.nome)}${p.loja_nome ? ` (${escapeHtml(p.loja_nome)})` : ''} — em estoque: ${p.quantidade}</option>`)
    .join('');

  const lojaFieldHtml = lojaFixaNome
    ? `<div class="field">
        <label>Loja</label>
        <input type="text" value="${escapeHtml(lojaFixaNome)}" disabled>
      </div>`
    : `<div class="field">
        <label for="loja_id">Loja *</label>
        <select id="loja_id" name="loja_id" required onchange="document.getElementById('produto_id').dispatchEvent(new Event('change'))">
          ${lojas.map((l) => `<option value="${l.id}">${escapeHtml(l.nome)}</option>`).join('')}
        </select>
      </div>`;

  return layout({
    title: 'Registrar Entrada de Estoque',
    activeNav: 'entrada-estoque',
    user,
    flash,
    children: `
      <div class="page-header">
        <div>
          <h1>Registrar entrada de estoque</h1>
          <p class="subtitle">Chegou mercadoria nova? Registre aqui — a quantidade entra no estoque e, se você informar o custo, o lançamento em Contas a Pagar é criado automaticamente.</p>
        </div>
      </div>
      <div class="card">
        <form method="POST" action="/estoque/entrada">
          <input type="hidden" name="csrf" value="${csrfToken}">
          <div class="form-grid">
            ${lojaFieldHtml}
            <div class="field full">
              <label for="produto_id">Produto</label>
              <select id="produto_id" name="produto_id" onchange="alternarNovoProduto(this.value)">
                <option value="">— Produto novo (ainda não cadastrado) —</option>
                ${produtoOptions}
              </select>
            </div>
            <div id="campos-produto-novo" class="field full" style="display:none;">
              <div class="form-grid" style="padding:0;">
                <div class="field full">
                  <label for="nome">Nome do produto novo *</label>
                  <input type="text" id="nome" name="nome" placeholder="Ex: Pastilha de freio (par)">
                </div>
                <div class="field">
                  <label for="categoria">Categoria</label>
                  <input type="text" id="categoria" name="categoria" list="categorias-sugeridas">
                  <datalist id="categorias-sugeridas">${datalistOptions}</datalist>
                </div>
                <div class="field">
                  <label for="estoque_minimo">Estoque mínimo</label>
                  <input type="number" id="estoque_minimo" name="estoque_minimo" min="0" step="1" value="1">
                </div>
                <div class="field">
                  <label for="preco_venda">Preço à vista / dinheiro (R$) *</label>
                  <input type="number" id="preco_venda" name="preco_venda" min="0" step="0.01">
                </div>
                <div class="field">
                  <label for="preco_cartao">Preço no cartão — parcelado sem acréscimo (R$)</label>
                  <input type="number" id="preco_cartao" name="preco_cartao" min="0" step="0.01">
                </div>
              </div>
            </div>
            <div class="field">
              <label for="quantidade">Quantidade que está chegando *</label>
              <input type="number" id="quantidade" name="quantidade" min="1" step="1" required>
            </div>
            <div class="field">
              <label for="custo_unitario">Custo unitário desta entrada (R$)</label>
              <input type="number" id="custo_unitario" name="custo_unitario" min="0" step="0.01">
              <p class="muted" style="margin-top:4px;">Se preencher, gera automaticamente um lançamento em Contas a Pagar no valor total (quantidade × custo).</p>
            </div>
            <div class="field">
              <label for="fornecedor_id">Fornecedor</label>
              <select id="fornecedor_id" name="fornecedor_id">
                <option value="">Nenhum</option>
                ${fornecedorOptions}
              </select>
            </div>
            <div class="field">
              <label for="vencimento">Vencimento do pagamento</label>
              <input type="date" id="vencimento" name="vencimento">
            </div>
            <div class="field">
              <label for="forma_pagamento">Forma de pagamento</label>
              <input type="text" id="forma_pagamento" name="forma_pagamento" placeholder="Ex: Boleto, Pix, Cartão">
            </div>
            <div class="field full">
              <label for="observacoes">Observações</label>
              <textarea id="observacoes" name="observacoes"></textarea>
            </div>
          </div>
          <div class="actions-row">
            <button class="btn" type="submit">Registrar entrada</button>
            <a class="btn btn-secondary" href="/estoque">Cancelar</a>
          </div>
        </form>
      </div>
      <script>
        function alternarNovoProduto(valor) {
          var bloco = document.getElementById('campos-produto-novo');
          var nome = document.getElementById('nome');
          var precoVenda = document.getElementById('preco_venda');
          var ehNovo = !valor;
          bloco.style.display = ehNovo ? 'block' : 'none';
          if (nome) nome.required = ehNovo;
          if (precoVenda) precoVenda.required = ehNovo;
        }
        alternarNovoProduto(document.getElementById('produto_id').value);
      </script>
    `,
  });
}

function pecaFormPage({ user, flash, peca, csrfToken, lojas, lojaFixaNome, fornecedores, cores }) {
  const isEdit = !!peca;
  const coresIniciais = cores && cores.length ? cores : [];
  const datalistOptions = CATEGORIAS_SUGERIDAS.map((c) => `<option value="${escapeHtml(c)}">`).join('');
  const fornecedorOptions = (fornecedores || [])
    .map((f) => `<option value="${f.id}" ${peca && String(peca.fornecedor_id) === String(f.id) ? 'selected' : ''}>${escapeHtml(f.nome)}</option>`)
    .join('');

  const lojaFieldHtml = lojaFixaNome
    ? `<div class="field">
        <label>Loja</label>
        <input type="text" value="${escapeHtml(lojaFixaNome)}" disabled>
        <p class="muted" style="margin-top:4px;">Você só pode cadastrar produtos na sua própria loja. Pra levar estoque a outra loja, use "Transferir".</p>
      </div>`
    : `<div class="field">
        <label for="loja_id">Loja *</label>
        <select id="loja_id" name="loja_id" required>
          ${lojas.map((l) => `<option value="${l.id}" ${peca && peca.loja_id === l.id ? 'selected' : ''}>${escapeHtml(l.nome)}</option>`).join('')}
        </select>
      </div>`;

  const semLojaAtivaHtml =
    !lojaFixaNome && lojas.length === 0
      ? `<div class="flash flash-error">Não há nenhuma loja ativa cadastrada. <a class="link-btn" href="/lojas">Cadastre ou reative uma loja em Configurações → Lojas</a> antes de cadastrar um produto.</div>`
      : '';

  return layout({
    title: isEdit ? `Editar ${peca.nome}` : 'Novo Produto',
    activeNav: 'estoque',
    user,
    flash,
    children: `
      <div class="page-header">
        <div>
          <h1>${isEdit ? 'Editar produto' : 'Novo produto'}</h1>
          <p class="subtitle">Cadastro de produto no estoque</p>
        </div>
      </div>
      ${semLojaAtivaHtml}
      <div class="card">
        <form method="POST" action="${isEdit ? `/estoque/${peca.id}` : '/estoque'}" enctype="multipart/form-data">
          <input type="hidden" name="csrf" value="${csrfToken}">
          <div class="form-grid">
            <div class="field full">
              <label for="nome">Nome do produto *</label>
              <input type="text" id="nome" name="nome" required value="${escapeHtml(peca ? peca.nome : '')}" placeholder="Ex: Pastilha de freio (par)">
            </div>
            ${lojaFieldHtml}
            <div class="field">
              <label for="categoria">Categoria</label>
              <input type="text" id="categoria" name="categoria" list="categorias-sugeridas" value="${escapeHtml(peca ? peca.categoria : '')}">
              <datalist id="categorias-sugeridas">${datalistOptions}</datalist>
            </div>
            <div class="field">
              <label for="numero_serie">Número de série (opcional)</label>
              <input type="text" id="numero_serie" name="numero_serie" value="${escapeHtml(peca ? peca.numero_serie : '')}" placeholder="Para produtos rastreáveis, ex: baterias">
            </div>
            <div class="field">
              <label for="codigo_barras">Código de barras</label>
              <input type="text" id="codigo_barras" name="codigo_barras" value="${escapeHtml(peca ? peca.codigo_barras || '' : '')}" placeholder="${peca && peca.codigo_barras ? '' : 'Deixe em branco para gerar automático'}">
              ${peca && peca.codigo_barras ? `<p class="muted" style="margin-top:4px;"><a class="link-btn" href="/etiquetas?produto=${peca.id}">Imprimir etiqueta</a></p>` : '<p class="muted" style="margin-top:4px;">Em branco = o sistema gera um EAN-13 automático.</p>'}
            </div>
            <div class="field">
              <label for="quantidade">Quantidade em estoque *</label>
              <input type="number" id="quantidade" name="quantidade" min="0" step="1" required value="${peca ? peca.quantidade : 0}">
              <p class="muted" id="quantidade-hint" style="margin-top:4px;display:none;">Calculada automaticamente pela soma das cores abaixo.</p>
            </div>
            <div class="field">
              <label for="estoque_minimo">Estoque mínimo (avisa quando chegar nesse valor)</label>
              <input type="number" id="estoque_minimo" name="estoque_minimo" min="0" step="1" value="${peca ? peca.estoque_minimo : 1}">
            </div>
            <div class="field full">
              <label>Cores deste produto (opcional)</label>
              <p class="muted" style="margin-top:0;">Se esse produto vem em mais de uma cor, cadastre cada cor com a quantidade que você tem. A "Quantidade em estoque" acima passa a ser calculada sozinha, somando as cores.</p>
              <div id="cores-container">
                ${coresIniciais
                  .map(
                    (c, i) => corRowHtml(i, c.cor, c.quantidade)
                  )
                  .join('')}
              </div>
              <button type="button" class="btn btn-sm btn-secondary" onclick="adicionarCorRow()">+ Adicionar cor</button>
            </div>
            <div class="field">
              <label for="custo_unitario">Custo unitário — quanto você paga (R$)</label>
              <input type="number" id="custo_unitario" name="custo_unitario" min="0" step="0.01" value="${peca && peca.custo_unitario !== null ? peca.custo_unitario : ''}">
            </div>
            <div class="field">
              <label for="preco_venda">Preço à vista / dinheiro (R$) *</label>
              <input type="number" id="preco_venda" name="preco_venda" min="0" step="0.01" required value="${peca ? peca.preco_venda : ''}">
            </div>
            <div class="field">
              <label for="preco_cartao">Preço no cartão — parcelado sem acréscimo (R$)</label>
              <input type="number" id="preco_cartao" name="preco_cartao" min="0" step="0.01" value="${peca && peca.preco_cartao != null ? peca.preco_cartao : ''}">
            </div>
            <div class="field">
              <label for="fornecedor_id">Fornecedor</label>
              <select id="fornecedor_id" name="fornecedor_id">
                <option value="">Nenhum</option>
                ${fornecedorOptions}
              </select>
            </div>
            <div class="field full">
              <label for="observacoes">Observações</label>
              <textarea id="observacoes" name="observacoes">${escapeHtml(peca ? peca.observacoes : '')}</textarea>
            </div>
          </div>

          <details style="margin-top:20px;" ${peca && (peca.motor_serial || peca.controladora_serial || peca.bateria_serial || peca.chassi_numero || peca.e_veiculo) ? 'open' : ''}>
            <summary style="cursor:pointer;font-weight:600;font-size:16px;">Dados técnicos (opcional — para motos/scooters)</summary>
            <p class="muted" style="margin-top:6px;">Preencha quando o produto for uma moto ou scooter que você vende. Para peças comuns, pode deixar em branco.</p>
            <div class="field full" style="margin:6px 0 14px;">
              <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-weight:600;">
                <input type="checkbox" name="e_veiculo" value="1" ${peca && peca.e_veiculo ? 'checked' : ''} style="width:auto;">
                É um veículo (moto/scooter) — pedir o chassi na hora da venda
              </label>
              <small class="muted">Marcado: ao vender este produto, o sistema pede o número do chassi da unidade e cadastra a moto em Veículos no nome do cliente.</small>
            </div>
            <div class="form-grid">
              <div class="field">
                <label for="motor_serial">Número de série do motor</label>
                <input type="text" id="motor_serial" name="motor_serial" value="${escapeHtml(peca ? peca.motor_serial || '' : '')}">
              </div>
              <div class="field">
                <label for="controladora_serial">Número de série da controladora</label>
                <input type="text" id="controladora_serial" name="controladora_serial" value="${escapeHtml(peca ? peca.controladora_serial || '' : '')}">
              </div>
              <div class="field">
                <label for="bateria_serial">Número de série da bateria</label>
                <input type="text" id="bateria_serial" name="bateria_serial" value="${escapeHtml(peca ? peca.bateria_serial || '' : '')}">
              </div>
              <div class="field">
                <label for="chassi_numero">Número do chassi</label>
                <input type="text" id="chassi_numero" name="chassi_numero" value="${escapeHtml(peca ? peca.chassi_numero || '' : '')}">
              </div>
            </div>
          </details>

          <details style="margin-top:20px;" ${peca && (peca.ficha_motor || peca.ficha_autonomia || peca.ficha_velocidade || peca.ficha_bateria || peca.ficha_pneu || peca.ficha_peso || peca.ficha_recarga || peca.catalogo_visivel) ? 'open' : ''}>
            <summary style="cursor:pointer;font-weight:600;font-size:16px;">Ficha técnica e catálogo (opcional — para motos/scooters)</summary>
            <p class="muted" style="margin-top:6px;">Esses dados aparecem no card da Consulta de preço e na vitrine do catálogo.</p>
            <div class="form-grid">
              <div class="field">
                <label for="ficha_motor">Motor</label>
                <input type="text" id="ficha_motor" name="ficha_motor" placeholder="Ex.: 1000W" value="${escapeHtml(peca ? peca.ficha_motor || '' : '')}">
              </div>
              <div class="field">
                <label for="ficha_autonomia">Autonomia</label>
                <input type="text" id="ficha_autonomia" name="ficha_autonomia" placeholder="Ex.: 45-55 km" value="${escapeHtml(peca ? peca.ficha_autonomia || '' : '')}">
              </div>
              <div class="field">
                <label for="ficha_velocidade">Velocidade máx.</label>
                <input type="text" id="ficha_velocidade" name="ficha_velocidade" placeholder="Ex.: 32 km/h" value="${escapeHtml(peca ? peca.ficha_velocidade || '' : '')}">
              </div>
              <div class="field">
                <label for="ficha_bateria">Bateria</label>
                <input type="text" id="ficha_bateria" name="ficha_bateria" placeholder="Ex.: 60V 32Ah Lítio" value="${escapeHtml(peca ? peca.ficha_bateria || '' : '')}">
              </div>
              <div class="field">
                <label for="ficha_pneu">Pneu / Aro</label>
                <input type="text" id="ficha_pneu" name="ficha_pneu" placeholder="Ex.: Aro 12" value="${escapeHtml(peca ? peca.ficha_pneu || '' : '')}">
              </div>
              <div class="field">
                <label for="ficha_peso">Peso suportado</label>
                <input type="text" id="ficha_peso" name="ficha_peso" placeholder="Ex.: 180 kg" value="${escapeHtml(peca ? peca.ficha_peso || '' : '')}">
              </div>
              <div class="field">
                <label for="ficha_recarga">Recarga</label>
                <input type="text" id="ficha_recarga" name="ficha_recarga" placeholder="Ex.: 6-8h" value="${escapeHtml(peca ? peca.ficha_recarga || '' : '')}">
              </div>
              <div class="field">
                <label for="catalogo_destaque">Selo de destaque</label>
                <input type="text" id="catalogo_destaque" name="catalogo_destaque" placeholder="Ex.: Black Friday" value="${escapeHtml(peca ? peca.catalogo_destaque || '' : '')}">
              </div>
            </div>
            <label style="display:flex;align-items:center;gap:8px;font-weight:normal;margin-top:8px;">
              <input type="checkbox" name="catalogo_visivel" value="1" ${peca && peca.catalogo_visivel ? 'checked' : ''} style="width:auto;"> Mostrar este produto na vitrine do catálogo
            </label>
          </details>

          <h2 style="margin-top:24px;">Foto do produto</h2>
          <p class="muted" style="margin-top:-6px;">Aparece na Consulta de preço e na lista de produtos. Opcional — JPG, PNG ou WEBP.</p>
          ${
            peca && peca.foto_caminho
              ? `<div style="margin-bottom:10px;">
                   <img src="/uploads/${escapeHtml(peca.foto_caminho)}" alt="Foto do produto" style="max-width:160px;max-height:160px;border-radius:8px;border:1px solid var(--border);object-fit:cover;">
                   <label style="display:flex;align-items:center;gap:6px;margin-top:8px;font-size:13px;color:var(--text-muted);"><input type="checkbox" name="remover_foto" value="1" style="width:auto;"> Remover a foto atual</label>
                 </div>`
              : ''
          }
          <div class="form-grid">
            <div class="field full">
              <label for="foto">${peca && peca.foto_caminho ? 'Trocar foto (envie uma nova)' : 'Enviar foto'}</label>
              <input type="file" id="foto" name="foto" accept="image/*">
            </div>
          </div>

          <h2 style="margin-top:24px;">Dados fiscais (para NF-e)</h2>
          <p class="muted" style="margin-top:-6px;">Preencha <strong>com o contador</strong>. Se deixar em branco, a emissão usa os padrões de Configurações → Fiscal.</p>
          <div class="form-grid">
            <div class="field">
              <label for="ncm">NCM</label>
              <input type="text" id="ncm" name="ncm" value="${escapeHtml(peca ? peca.ncm || '' : '')}" placeholder="Ex.: 8714.99.00">
            </div>
            <div class="field">
              <label for="cfop">CFOP</label>
              <input type="text" id="cfop" name="cfop" value="${escapeHtml(peca ? peca.cfop || '' : '')}" placeholder="Ex.: 5102">
            </div>
            <div class="field">
              <label for="csosn">CSOSN / CST</label>
              <input type="text" id="csosn" name="csosn" value="${escapeHtml(peca ? peca.csosn || '' : '')}" placeholder="Ex.: 102">
            </div>
            <div class="field">
              <label for="origem_mercadoria">Origem</label>
              <select id="origem_mercadoria" name="origem_mercadoria">
                <option value="">(usar padrão)</option>
                <option value="0" ${peca && Number(peca.origem_mercadoria) === 0 ? 'selected' : ''}>0 — Nacional</option>
                <option value="1" ${peca && Number(peca.origem_mercadoria) === 1 ? 'selected' : ''}>1 — Estrangeira (importação direta)</option>
                <option value="2" ${peca && Number(peca.origem_mercadoria) === 2 ? 'selected' : ''}>2 — Estrangeira (mercado interno)</option>
              </select>
            </div>
            <div class="field">
              <label for="unidade_comercial">Unidade comercial</label>
              <input type="text" id="unidade_comercial" name="unidade_comercial" value="${escapeHtml(peca ? peca.unidade_comercial || '' : '')}" placeholder="UN, PC, PAR...">
            </div>
          </div>

          <div class="actions-row">
            <button class="btn" type="submit">${isEdit ? 'Salvar alterações' : 'Cadastrar produto'}</button>
            <a class="btn btn-secondary" href="/estoque">Cancelar</a>
          </div>
        </form>
      </div>
      <script>
        function adicionarCorRow() {
          var container = document.getElementById('cores-container');
          var div = document.createElement('div');
          div.innerHTML = ${JSON.stringify(corRowHtml(0, '', ''))};
          container.appendChild(div.firstElementChild);
          recalcQuantidadeTotal();
        }
        function recalcQuantidadeTotal() {
          var rows = document.querySelectorAll('#cores-container .cor-row');
          var qtdInput = document.getElementById('quantidade');
          var hint = document.getElementById('quantidade-hint');
          var temCor = false;
          var soma = 0;
          rows.forEach(function (row) {
            var nome = row.querySelector('input[name="cor_nome"]').value.trim();
            var qtd = parseInt(row.querySelector('input[name="cor_quantidade"]').value, 10) || 0;
            if (nome) {
              temCor = true;
              soma += qtd;
            }
          });
          if (temCor) {
            qtdInput.value = soma;
            qtdInput.readOnly = true;
            hint.style.display = 'block';
          } else {
            qtdInput.readOnly = false;
            hint.style.display = 'none';
          }
        }
        document.getElementById('cores-container').addEventListener('input', recalcQuantidadeTotal);
        recalcQuantidadeTotal();
      </script>
    `,
  });
}

module.exports = { pecasListPage, pecaFormPage, entradaEstoqueFormPage, CATEGORIAS_SUGERIDAS };
