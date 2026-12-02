'use strict';

const { layout } = require('./layout');
const { formatMoney } = require('../utils');

function configCaixaPage({ user, flash, senhaConfigurada, csrfToken, sessaoAtivo = false, limiteDiferenca = 10, cartao = { parcelas: 10 } }) {
  const statusBadge = senhaConfigurada
    ? '<span class="badge badge-ok">Senha configurada</span>'
    : '<span class="badge badge-desativada">Sem senha definida</span>';

  return layout({
    title: 'Caixa',
    activeNav: 'config-caixa',
    user,
    flash,
    children: `
      <div class="page-header">
        <div>
          <h1>Caixa</h1>
          <p class="subtitle">Senha usada pelo caixa para dar baixa (confirmar o pagamento) de uma venda</p>
        </div>
        <div style="margin-top:4px;">${statusBadge}</div>
      </div>

      <div class="card" style="border-left:4px solid ${sessaoAtivo ? '#1f6b3a' : '#8a6d1f'};">
        <h2 style="margin-top:0;">Abertura e fechamento de caixa ${sessaoAtivo ? '<span class="badge badge-ok">Ligado</span>' : '<span class="badge badge-desativada">Desligado</span>'}</h2>
        <p class="muted" style="margin-top:-4px;">
          Ligado: cada operador abre o caixa da loja com fundo de troco, a baixa das vendas entra no caixa dele
          (pelo login, sem senha única), registra sangria/suprimento e fecha com contagem cega. Diferença acima do limite
          exige justificativa, e a Direção confere em <a class="link-btn" href="/caixa/relatorio">Fechamentos de caixa</a>.
          Quem pode operar o caixa é definido no módulo <strong>Caixa</strong> em <a class="link-btn" href="/niveis">Níveis de permissão</a>.
        </p>
        <form method="POST" action="/configuracoes/caixa/sessao">
          <input type="hidden" name="csrf" value="${csrfToken}">
          <div class="form-grid">
            <div class="field">
              <label for="caixa_sessao_ativo">Usar abertura e fechamento de caixa</label>
              <select id="caixa_sessao_ativo" name="caixa_sessao_ativo">
                <option value="0" ${sessaoAtivo ? '' : 'selected'}>Não (baixa com a senha do caixa)</option>
                <option value="1" ${sessaoAtivo ? 'selected' : ''}>Sim (caixa por loja e operador)</option>
              </select>
            </div>
            <div class="field">
              <label for="caixa_limite_diferenca">Diferença aceita sem justificativa (R$)</label>
              <input type="number" id="caixa_limite_diferenca" name="caixa_limite_diferenca" min="0" step="0.01" value="${(Number(limiteDiferenca) || 0).toFixed(2)}">
              <small class="muted">Hoje: ${formatMoney(limiteDiferenca)}</small>
            </div>
          </div>
          <div class="actions-row"><button class="btn" type="submit">Salvar</button></div>
        </form>
      </div>

      <div class="card">
        <h2 style="margin-top:0;">Cartão de crédito (parcelamento)</h2>
        <p class="muted" style="margin-top:-4px;">
          O <strong>Preço no cartão</strong> de cada produto é dividido nas parcelas sem acréscimo.
          Para oferecer mais parcelas com acréscimo, informe quantas e a taxa da maquininha: o total é o
          <strong>preço à vista + taxa</strong>. Sem taxa, essa opção não aparece.
          Os valores aparecem na <a class="link-btn" href="/consulta-preco">Consulta de preço</a>.
        </p>
        <form method="POST" action="/configuracoes/caixa/cartao">
          <input type="hidden" name="csrf" value="${csrfToken}">
          <div class="form-grid">
            <div class="field">
              <label for="cartao_parcelas">Máx. parcelas sem acréscimo</label>
              <input type="number" id="cartao_parcelas" name="cartao_parcelas" min="1" max="24" step="1" value="${Number(cartao.parcelas) || 10}">
            </div>
            <div class="field">
              <label for="cartao_parcelas_max">Parcelamento com acréscimo (nº de parcelas)</label>
              <input type="number" id="cartao_parcelas_max" name="cartao_parcelas_max" min="2" max="24" step="1" value="${cartao.parcelasMaxCfg || ''}" placeholder="Ex.: 18 (vazio = não oferece)">
            </div>
            <div class="field">
              <label for="cartao_taxa_max">Taxa da maquininha nessa opção (%)</label>
              <input type="number" id="cartao_taxa_max" name="cartao_taxa_max" min="0" max="100" step="0.01" value="${cartao.taxaMaxCfg != null ? cartao.taxaMaxCfg : ''}" placeholder="Taxa total cobrada">
            </div>
          </div>
          <div class="actions-row"><button class="btn" type="submit">Salvar cartão</button></div>
        </form>
      </div>

      ${sessaoAtivo ? '<div class="card"><p class="muted" style="margin:0;">Com o caixa por operador ligado, a senha abaixo não é usada na baixa. Ela volta a valer se você desligar.</p></div>' : ''}

      <div class="card">
        <p class="muted" style="margin-top:0;">
          O vendedor lança a venda, mas ela fica <strong>"Aguardando pagamento"</strong>. Só o caixa confirma o
          recebimento clicando em <strong>"Dar baixa"</strong> na venda e digitando esta senha. Guarde a senha com quem
          é responsável pelo caixa. ${senhaConfigurada ? '' : '<strong>Enquanto não houver senha, a baixa é feita sem exigir senha.</strong>'}
        </p>
      </div>

      <div class="card">
        <form method="POST" action="/configuracoes/caixa">
          <input type="hidden" name="csrf" value="${csrfToken}">
          <div class="form-grid">
            <div class="field">
              <label for="senha">${senhaConfigurada ? 'Nova senha do caixa' : 'Definir senha do caixa'}</label>
              <input type="password" id="senha" name="senha" autocomplete="new-password" required minlength="4" placeholder="Mínimo 4 caracteres">
            </div>
            <div class="field">
              <label for="senha2">Repetir a senha</label>
              <input type="password" id="senha2" name="senha2" autocomplete="new-password" required minlength="4">
            </div>
          </div>
          <div class="actions-row">
            <button class="btn" type="submit">${senhaConfigurada ? 'Trocar senha do caixa' : 'Salvar senha do caixa'}</button>
          </div>
        </form>
      </div>
    `,
  });
}

module.exports = { configCaixaPage };
