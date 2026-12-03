'use strict';

const { layout } = require('./layout');
const { escapeHtml } = require('../utils');

// Configurações → Dados da empresa: o nome, a logo e o endereço que saem nos
// documentos (O.S., contrato de locação, consulta de preço, etiquetas, WhatsApp).
function configEmpresaPage({ user, flash, emp, csrfToken }) {
  return layout({
    title: 'Dados da empresa',
    activeNav: 'config-empresa',
    user,
    flash,
    children: `
      <div class="page-header">
        <div>
          <h1>Dados da empresa</h1>
          <p class="subtitle">Nome, logo e endereço que aparecem na O.S. impressa, no contrato de locação, na consulta de preço, nas etiquetas e nas mensagens de WhatsApp. Vale só para este sistema.</p>
        </div>
      </div>
      ${emp.configurado ? '' : '<div class="card" style="border-left:4px solid #9a6b00;"><strong>Ainda não configurado.</strong> <span class="muted">Enquanto isso os documentos usam o nome do catálogo ou da primeira loja, e saem sem logo.</span></div>'}
      <div class="card">
        <form method="POST" action="/configuracoes/empresa" enctype="multipart/form-data" class="form-grid">
          <input type="hidden" name="csrf" value="${escapeHtml(csrfToken)}">
          <div class="field">
            <label for="empresa_nome">Nome da empresa</label>
            <input type="text" id="empresa_nome" name="empresa_nome" required maxlength="80" value="${escapeHtml(emp.configurado ? emp.nome : '')}" placeholder="Como o cliente conhece a loja">
          </div>
          <div class="field">
            <label for="empresa_endereco">Endereço curto (vai no WhatsApp)</label>
            <input type="text" id="empresa_endereco" name="empresa_endereco" maxlength="120" value="${escapeHtml(emp.endereco)}" placeholder="Ex.: Av. Principal, 100 — Centro">
          </div>
          <div class="field">
            <label for="empresa_logo">Logo (PNG, JPG, WEBP ou SVG, até 600 KB)</label>
            <input type="file" id="empresa_logo" name="empresa_logo" accept="image/png,image/jpeg,image/webp,image/svg+xml">
            ${emp.logo ? `<div style="margin-top:8px;display:flex;align-items:center;gap:12px;"><img src="${escapeHtml(emp.logo)}" alt="Logo atual" style="max-height:60px;max-width:220px;background:#fff;padding:4px;border:1px solid #ddd;"><label style="font-weight:normal;"><input type="checkbox" name="remover_logo" value="1"> remover logo</label></div>` : '<p class="muted" style="margin:6px 0 0;">Sem logo: os documentos mostram só o nome.</p>'}
          </div>
          <div class="field">
            <button class="btn" type="submit">Salvar</button>
          </div>
        </form>
      </div>`,
  });
}

module.exports = { configEmpresaPage };
