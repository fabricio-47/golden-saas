'use strict';

// Identidade da empresa desta instalação (nome, logo, endereço). Cada sistema
// (Golden, Sandes...) roda com o próprio banco, então cada um mostra a SUA marca
// em O.S., contratos, etiquetas, consulta de preço e mensagens de WhatsApp.
// Configura em Configurações → Dados da empresa.

const { db } = require('./db');

const LOGO_MAX_BYTES = 600 * 1024;
const LOGO_TIPOS = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];

function empresa() {
  const c = db.prepare('SELECT empresa_nome, empresa_logo, empresa_endereco, catalogo_titulo, catalogo_endereco1 FROM config_geral WHERE id = 1').get() || {};
  const loja = db.prepare('SELECT nome FROM lojas WHERE ativo = 1 ORDER BY id ASC LIMIT 1').get();
  return {
    nome: (c.empresa_nome || c.catalogo_titulo || (loja && loja.nome) || 'Nossa loja').trim(),
    logo: c.empresa_logo || null,
    endereco: (c.empresa_endereco || c.catalogo_endereco1 || '').trim(),
    configurado: !!c.empresa_nome,
  };
}

module.exports = { empresa, LOGO_MAX_BYTES, LOGO_TIPOS };
