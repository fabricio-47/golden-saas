'use strict';

// Todo o sistema trabalha no horário de Brasília. Sem isso o servidor (UTC)
// vira o dia às 21h: parcela que vence hoje aparecia como "1d atraso".
process.env.TZ = process.env.TZ || 'America/Sao_Paulo';

const http = require('node:http');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { URL } = require('node:url');

const { db, hashPassword } = require('./src/db');
const {
  createSession,
  destroySession,
  destroyOtherSessions,
  setTrocarSenha,
  getSession,
  verifyPassword,
  setSessionCookie,
  clearSessionCookie,
} = require('./src/auth');
const { readBody, parseFormBody, escapeHtml, formatMoney, formatBytes } = require('./src/utils');
const { readRawBody, getBoundary, parseMultipart } = require('./src/multipart');
const {
  saveUploadedFile,
  saveDocumentFile,
  saveReceiptFile,
  saveBufferAsUpload,
  deleteUploadedFile,
  resolveUploadPath,
  mimeForPath,
  MAX_REQUEST_BYTES,
} = require('./src/uploads');
const { sendMail, isConfigured: mailConfigured } = require('./src/mailer');
const { gerarPdfAssinado } = require('./src/contratosPdf');
const {
  MODULOS,
  listNiveis,
  getNivel,
  getNivelPermissoesMap,
  createNivel,
  renameNivel,
  deleteNivel,
  setPermissoesMatrix,
  userCanAccessModulo,
  hasManagementAccess,
  podeAlterarExcluir,
  setPodeAlterar,
  countUsuariosAtivosComAcesso,
  canSeeAllLojas,
  canSeeLoja,
  canEditLoja,
} = require('./src/roles');

const { loginPage, minhaSenhaPage } = require('./src/views/login');
const { licencaPage } = require('./src/views/licenca');
const { dashboardPage } = require('./src/views/dashboard');
const { clientesListPage, clienteFormPage, clienteShowPage } = require('./src/views/clientes');
const { bicicletasListPage, bicicletaFormPage, bicicletaShowPage } = require('./src/views/bicicletas');
const {
  ordensListPage,
  ordemFormPage,
  ordemShowPage,
  ordemPainelPage,
  ordemImprimirPage,
  STATUS_LABELS,
  totalValor,
  formaPagamentoLabel,
} = require('./src/views/ordens');
const { pecasListPage, pecaFormPage, entradaEstoqueFormPage } = require('./src/views/estoque');
const { usuariosListPage, usuarioFormPage } = require('./src/views/usuarios');
const { niveisPage } = require('./src/views/niveis');
const { auditoriaPage } = require('./src/views/auditoria');
const { lojasListPage, lojaFormPage } = require('./src/views/lojas');
const { transferenciasListPage, transferenciaFormPage } = require('./src/views/transferencias');
const { fornecedoresListPage, fornecedorFormPage } = require('./src/views/fornecedores');
const { transportadorasListPage, transportadoraFormPage } = require('./src/views/transportadoras');
const { camposExtrasListPage, campoExtraFormPage } = require('./src/views/camposExtras');
const { garantiaConsultaPage, garantiaFormPage, garantiaPrazosPage } = require('./src/views/garantias');
const { catalogoPublicoPage, catalogoConfigPage } = require('./src/views/catalogo');
const { frotaPainelPage, frotaFormPage, cobrancaPage, locacaoEditarPage } = require('./src/views/frota');
const { handleLocacaoPro, syncModelo, SQL_LOC_ATIVA_DA_UNIDADE, normChassi, bateBusca } = require('./src/locacaoRoutes');
// Data de hoje em Brasília (o servidor roda em UTC: depois das 21h o date('now') já é amanhã).
const { TIPOS_OCORRENCIA } = require('./src/views/locacaoPro');
// Gestão da locação: Configurações ou o módulo "Locação: gestão" no nível do usuário.
const gestaoLocacao = (u) => hasManagementAccess(u) || userCanAccessModulo(u, 'locacao_gestao');
const hojeSP = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
const { handleCrm, handleCrmWebhook } = require('./src/crmRoutes');
const { handleIa } = require('./src/iaRoutes');
const { somenteCrm } = require('./src/crmSegmentos');
const { funcionariosListPage, funcionarioFormPage } = require('./src/views/funcionarios');
const { convitePage } = require('./src/views/convite');
const { financeiroResumoPage } = require('./src/views/financeiro');
const { orcamentosListPage, orcamentoFormPage, orcamentoShowPage } = require('./src/views/orcamentos');
const { relatoriosPage } = require('./src/views/relatorios');
const { minhasComissoesPage } = require('./src/views/minhasComissoes');
const { comissaoTabelaPage } = require('./src/views/comissaoTabela');
const { comissoesPagarPage, locacoesSemVendedorPage } = require('./src/views/comissoesPagar');
const { configEmpresaPage } = require('./src/views/configuracoesEmpresa');
const { configAssistentePage } = require('./src/views/configuracoesAssistente');
const { empresa, LOGO_MAX_BYTES, LOGO_TIPOS } = require('./src/empresa');
const { contasPagarListPage, contaPagarFormPage } = require('./src/views/contasPagar');
const { contasReceberListPage, contaReceberFormPage } = require('./src/views/contasReceber');
const { vendasListPage, vendaFormPage, vendaShowPage } = require('./src/views/vendas');
const { consultaPrecoPage } = require('./src/views/consultaPreco');
const { etiquetasPage } = require('./src/views/etiquetas');
const { tiposServicoListPage, tipoServicoFormPage } = require('./src/views/servicos');
const {
  contratosListPage,
  contratoFormPage,
  contratoShowPage,
  contratoAssinarPage,
  contratoJaProcessadoPage,
  contratoAssinadoPage,
} = require('./src/views/contratos');
const { backupPage } = require('./src/views/backup');
const { runAutoBackup, buildFullBackupZip, readState: readBackupState } = require('./src/backup');
const { configFiscalPage } = require('./src/views/configuracoesFiscais');
const { configCaixaPage } = require('./src/views/configuracoesCaixa');
const { caixaEspeciePage } = require('./src/views/caixaEspecie');
const { caixaPage, caixaSessaoPage, caixaRelatorioPage } = require('./src/views/caixa');
const focus = require('./src/focus');

const PORT = process.env.PORT || 3000;

// ---------- helpers ----------

// Transient flash messages keyed by sessionId (cleared after being read once)
const flashStore = new Map();
function setFlash(sessionId, type, message) {
  if (!sessionId) return;
  flashStore.set(sessionId, { type, message });
}
function takeFlash(sessionId) {
  if (!sessionId) return null;
  const f = flashStore.get(sessionId);
  flashStore.delete(sessionId);
  return f || null;
}

// ---------------- Integração fiscal (NF-e / Focus NFe) ----------------
// ---------------- Caixa (senha para dar baixa) ----------------
function getConfigGeral() {
  return db.prepare('SELECT * FROM config_geral WHERE id = 1').get() || {};
}
function cartaoConfig() {
  const c = getConfigGeral();
  const parcelas = Number(c.cartao_parcelas) >= 1 ? Number(c.cartao_parcelas) : 10;
  const max = Number(c.cartao_parcelas_max) > parcelas ? Number(c.cartao_parcelas_max) : null;
  const taxa = c.cartao_taxa_max != null && c.cartao_taxa_max !== '' ? Number(c.cartao_taxa_max) : null;
  const ativo = !!(max && taxa != null);
  return { parcelas, parcelasMax: ativo ? max : null, taxaMax: ativo ? taxa : null, parcelasMaxCfg: max, taxaMaxCfg: taxa };
}
function senhaCaixaConfigurada() {
  const c = getConfigGeral();
  return !!(c.senha_caixa_hash && c.senha_caixa_salt);
}
function validarSenhaCaixa(senha) {
  const c = getConfigGeral();
  if (!c.senha_caixa_hash || !c.senha_caixa_salt) return false;
  return hashPassword(senha || '', c.senha_caixa_salt) === c.senha_caixa_hash;
}
function setSenhaCaixa(senha) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = hashPassword(senha, salt);
  db.prepare("UPDATE config_geral SET senha_caixa_hash = ?, senha_caixa_salt = ?, atualizado_em = datetime('now') WHERE id = 1").run(hash, salt);
}

// Configuração das etiquetas de código de barras (padrão da loja, vale em todos os PCs).
function getEtiquetaConfig() {
  const c = getConfigGeral();
  return {
    larguraMm: Number(c.etq_largura_mm) || 50,
    alturaMm: Number(c.etq_altura_mm) || 30,
    mostrarNome: c.etq_mostrar_nome == null ? 1 : Number(c.etq_mostrar_nome),
    mostrarPreco: c.etq_mostrar_preco == null ? 1 : Number(c.etq_mostrar_preco),
    mostrarCodigo: c.etq_mostrar_codigo == null ? 1 : Number(c.etq_mostrar_codigo),
    mostrarLoja: c.etq_mostrar_loja == null ? 0 : Number(c.etq_mostrar_loja),
    fontePx: Number(c.etq_fonte_px) || 13,
    colunas: Number(c.etq_colunas) || 0,
  };
}
function setEtiquetaConfig(body) {
  const clamp = (v, min, max, def) => {
    const n = Number(String(v).replace(',', '.'));
    if (!isFinite(n)) return def;
    return Math.max(min, Math.min(max, n));
  };
  const larguraMm = clamp(body.etq_largura_mm, 10, 200, 50);
  const alturaMm = clamp(body.etq_altura_mm, 8, 200, 30);
  const fontePx = Math.round(clamp(body.etq_fonte_px, 6, 40, 13));
  const colunas = Math.round(clamp(body.etq_colunas, 0, 10, 0));
  const flag = (v) => (v === '1' || v === 'on' || v === 'true' ? 1 : 0);
  db.prepare(
    `UPDATE config_geral SET etq_largura_mm = ?, etq_altura_mm = ?, etq_mostrar_nome = ?, etq_mostrar_preco = ?, etq_mostrar_codigo = ?, etq_mostrar_loja = ?, etq_fonte_px = ?, etq_colunas = ?, atualizado_em = datetime('now') WHERE id = 1`
  ).run(
    larguraMm,
    alturaMm,
    flag(body.etq_mostrar_nome),
    flag(body.etq_mostrar_preco),
    flag(body.etq_mostrar_codigo),
    flag(body.etq_mostrar_loja),
    fontePx,
    colunas
  );
}

// ---------------- Licença (trava por período, liberação por código) ----------------
// Ativa só quando LICENSE_ENABLED=1 (na sua instância própria fica desligada).
function licencaAtivada() {
  return process.env.LICENSE_ENABLED === '1';
}

// Módulo de LOCAÇÃO de motos: só liga quando LOCACAO_ENABLED=1 na instância.
// Cliente que só tem oficina não vê o módulo; o dono liga ao provisionar.
function locacaoAtiva() {
  return process.env.LOCACAO_ENABLED === '1' || process.env.LOCACAO_ENABLED === 'true';
}
function licenseSecret() {
  return process.env.LICENSE_SECRET || 'golden-saas-chave-padrao-troque-no-servidor';
}
function hojeISO() {
  return new Date().toLocaleDateString('en-CA');
}
function getLicencaAte() {
  const c = getConfigGeral();
  return c.licenca_ativa_ate || null;
}
function licencaValida() {
  const ate = getLicencaAte();
  if (!ate) return false;
  return hojeISO() <= ate;
}
function diasRestantesLicenca() {
  const ate = getLicencaAte();
  if (!ate) return 0;
  const d1 = new Date(hojeISO() + 'T00:00:00');
  const d2 = new Date(ate + 'T00:00:00');
  return Math.round((d2 - d1) / 86400000);
}
function assinaDataLicenca(ymd) {
  return crypto.createHmac('sha256', licenseSecret()).update(ymd).digest('hex').slice(0, 8).toUpperCase();
}
function gerarCodigoLicenca(dateIso) {
  const ymd = String(dateIso).replace(/-/g, '');
  return 'GS-' + ymd + '-' + assinaDataLicenca(ymd);
}
function validarCodigoLicenca(code) {
  if (!code) return null;
  const limpo = String(code).trim().toUpperCase().replace(/\s+/g, '').replace(/^GS-/, '');
  const parts = limpo.split('-');
  if (parts.length !== 2) return null;
  const ymd = parts[0];
  const sig = parts[1];
  if (!/^\d{8}$/.test(ymd)) return null;
  if (assinaDataLicenca(ymd) !== sig) return null;
  const iso = ymd.slice(0, 4) + '-' + ymd.slice(4, 6) + '-' + ymd.slice(6, 8);
  const d = new Date(iso + 'T00:00:00');
  if (isNaN(d.getTime())) return null;
  return iso;
}
function setLicencaAte(dateIso, plano) {
  db.prepare("UPDATE config_geral SET licenca_ativa_ate = ?, licenca_plano = ?, atualizado_em = datetime('now') WHERE id = 1").run(dateIso, plano || 'ativo');
}

// Caixa em espécie (dinheiro físico): saldo = entradas - fechamentos.
function saldoCaixaEspecie() {
  const r = db
    .prepare("SELECT COALESCE(SUM(CASE WHEN tipo='entrada' THEN valor WHEN tipo='fechamento' THEN -valor ELSE 0 END), 0) s FROM caixa_movimentos")
    .get();
  return r.s || 0;
}
function registrarEntradaCaixa(valor, vendaId, descricao, usuarioId) {
  if (!valor || valor <= 0) return;
  db.prepare("INSERT INTO caixa_movimentos (tipo, valor, venda_id, descricao, usuario_id) VALUES ('entrada', ?, ?, ?, ?)")
    .run(valor, vendaId || null, descricao || null, usuarioId || null);
}

// ---------------- Frota: nome do modelo sempre no mesmo padrão ----------------
// Salva em MAIÚSCULAS, sem espaço sobrando ("golden  city " -> "GOLDEN CITY"), e
// não deixa existir dois modelos com o mesmo nome (ignora acento, caixa e o
// "GOLDEN"/"GOLD" da marca).
function padraoNomeModelo(nome) {
  return String(nome || '').replace(/\s+/g, ' ').trim().toUpperCase();
}
// Mesma chave do importador do WSYS: "GOLDEN CITY" = "City", "X13 GOLD" = "X13".
function chaveNomeModelo(nome) {
  return padraoNomeModelo(nome).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\b(GOLDEN|GOLD)\b/g, '').replace(/[^A-Z0-9]/g, '');
}
function modeloComMesmoNome(nome, exceto) {
  const chave = chaveNomeModelo(nome);
  return db.prepare('SELECT id, identificacao FROM frota').all().find((f) => f.id !== exceto && chaveNomeModelo(f.identificacao) === chave) || null;
}

// ---------------- Abertura / fechamento de caixa (sessões) ----------------
const FORMAS_CAIXA = ['dinheiro', 'pix', 'debito', 'credito', 'outros'];
// Só estas valem como forma de pagamento em venda/O.S.; 'outros' (boleto etc.) vem da locação.
const FORMAS_VENDA = ['dinheiro', 'pix', 'debito', 'credito'];
function caixaSessaoAtivo() {
  return Number(getConfigGeral().caixa_sessao_ativo) === 1;
}
function caixaLimiteDiferenca() {
  const v = Number(getConfigGeral().caixa_limite_diferenca);
  return isFinite(v) && v >= 0 ? v : 10;
}
// Com sessões de caixa ligadas, quem dá baixa é o operador logado (com o caixa
// aberto) — a senha única do caixa deixa de ser usada.
function senhaCaixaExigida() {
  return senhaCaixaConfigurada() && !caixaSessaoAtivo();
}
function centavos(v) {
  return Math.round((Number(v) || 0) * 100);
}
function sessaoCaixaAberta(userId, lojaId) {
  if (!userId || !lojaId) return null;
  return db
    .prepare("SELECT * FROM caixa_sessoes WHERE operador_id = ? AND loja_id = ? AND status = 'aberto' ORDER BY id DESC LIMIT 1")
    .get(userId, lojaId) || null;
}
function sessoesAbertasDoUsuario(userId) {
  return db
    .prepare(
      `SELECT s.*, l.nome AS loja_nome FROM caixa_sessoes s LEFT JOIN lojas l ON l.id = s.loja_id
       WHERE s.operador_id = ? AND s.status = 'aberto' ORDER BY s.id ASC`
    )
    .all(userId);
}
// Sessão fechada com diferença acima do limite e sem justificativa: o operador
// precisa justificar antes de abrir outro caixa.
function sessaoPendenteJustificativa(userId) {
  const limite = centavos(caixaLimiteDiferenca());
  const fechadas = db
    .prepare("SELECT * FROM caixa_sessoes WHERE operador_id = ? AND status = 'fechado' AND (justificativa IS NULL OR justificativa = '') ORDER BY id DESC LIMIT 20")
    .all(userId);
  return fechadas.find((s) => maiorDiferencaSessao(s) > limite) || null;
}
function maiorDiferencaSessao(s) {
  return Math.max(
    ...FORMAS_CAIXA.map((f) => Math.abs(centavos(s['cont_' + f]) - centavos(s['esp_' + f])))
  );
}
// Valor esperado na gaveta/maquininha para cada forma de pagamento da sessão.
// Dinheiro vem do livro de movimentos (entradas já descontam o troco: vendas,
// O.S. e parcelas de locação em dinheiro). Pix/cartão vêm dos pagamentos das
// vendas e O.S. que receberam baixa nesta sessão.
function esperadoSessaoCaixa(sessao) {
  const tot = { dinheiro: 0, pix: 0, debito: 0, credito: 0, outros: 0 };
  const somar = (rows) => {
    for (const r of rows) if (Object.prototype.hasOwnProperty.call(tot, r.forma) && r.forma !== 'dinheiro') tot[r.forma] += r.total;
  };
  somar(
    db.prepare(
      `SELECT p.forma, COALESCE(SUM(p.valor), 0) AS total FROM venda_pagamentos p
       JOIN vendas v ON v.id = p.venda_id
       WHERE v.caixa_sessao_id = ? AND v.status = 'concluida' GROUP BY p.forma`
    ).all(sessao.id)
  );
  somar(
    db.prepare(
      `SELECT p.forma, COALESCE(SUM(p.valor), 0) AS total FROM os_pagamentos p
       JOIN ordens_servico o ON o.id = p.os_id
       WHERE o.caixa_sessao_id = ? AND o.pago_em IS NOT NULL GROUP BY p.forma`
    ).all(sessao.id)
  );
  // Recebimentos que não são dinheiro e não vêm de venda/O.S. (parcelas de locação em pix, cartão, boleto...).
  somar(db.prepare("SELECT forma, COALESCE(SUM(valor), 0) AS total FROM caixa_movimentos WHERE sessao_id = ? AND tipo = 'recebimento' GROUP BY forma").all(sessao.id));
  const mov = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN tipo = 'entrada' THEN valor ELSE 0 END), 0) AS entradas,
              COALESCE(SUM(CASE WHEN tipo = 'suprimento' THEN valor ELSE 0 END), 0) AS suprimentos,
              COALESCE(SUM(CASE WHEN tipo = 'sangria' THEN valor ELSE 0 END), 0) AS sangrias
       FROM caixa_movimentos WHERE sessao_id = ?`
    )
    .get(sessao.id);
  tot.dinheiro = Math.round(((Number(sessao.fundo_troco) || 0) + mov.entradas + mov.suprimentos - mov.sangrias) * 100) / 100;
  for (const f of ['pix', 'debito', 'credito', 'outros']) tot[f] = Math.round(tot[f] * 100) / 100;
  return { ...tot, entradasDinheiro: mov.entradas, suprimentos: mov.suprimentos, sangrias: mov.sangrias };
}
// Confere a lista de pagamentos contra o total. Troco só sai do dinheiro.
function conferePagamentos(total, pagamentos) {
  if (!pagamentos.length) return { erro: 'Informe como o cliente pagou (forma e valor) antes de dar baixa.' };
  const totalC = centavos(total);
  const pagoC = pagamentos.reduce((s, p) => s + centavos(p.valor), 0);
  const dinheiroC = pagamentos.filter((p) => p.forma === 'dinheiro').reduce((s, p) => s + centavos(p.valor), 0);
  if (pagoC < totalC) {
    return { erro: `Os pagamentos somam ${formatMoney(pagoC / 100)}, mas o total é ${formatMoney(totalC / 100)}. Falta ${formatMoney((totalC - pagoC) / 100)}.` };
  }
  const trocoC = pagoC - totalC;
  if (trocoC > dinheiroC) {
    return { erro: `Os pagamentos passam do total em ${formatMoney(trocoC / 100)}. Só dá troco de dinheiro — corrija os valores de pix/cartão.` };
  }
  return { trocoC, dinheiroC };
}
// Converte a forma escrita na locação ("PIX", "Cartão de crédito", "Boleto"...) para a do caixa.
function formaCaixaDeTexto(txt) {
  const t = String(txt || '').trim().toLowerCase();
  if (!t) return null;
  if (t.startsWith('dinheiro') || t === 'especie' || t === 'espécie') return 'dinheiro';
  if (t.startsWith('pix')) return 'pix';
  if (t.includes('débito') || t.includes('debito')) return 'debito';
  if (t.startsWith('cart') || t.includes('crédito') || t.includes('credito')) return 'credito';
  return 'outros';
}
// Recebimento fora de venda/O.S. (parcela de locação). Com o caixa ligado, toda
// forma de pagamento entra no caixa aberto do operador: dinheiro vira entrada
// (vai pro "Caixa em espécie"); pix/cartão/boleto ficam registrados pra conferir
// no fechamento.
function caixaEntradaAvulsa({ user, valor, descricao, parcelaId, formaTexto }) {
  if (!caixaSessaoAtivo()) return { ok: true, sessao: null, registrado: false };
  const forma = formaCaixaDeTexto(formaTexto);
  if (!forma) return { ok: false, erro: 'Escolha a forma de pagamento.' };
  if (!userCanAccessModulo(user, 'caixa')) {
    return { ok: false, erro: 'Todo recebimento entra no caixa, e seu usuário não tem permissão de caixa.' };
  }
  const sessao = sessoesAbertasDoUsuario(user.id)[0];
  if (!sessao) return { ok: false, erro: 'Abra o seu caixa antes de receber (Financeiro > Abrir/fechar caixa).' };
  db.prepare('INSERT INTO caixa_movimentos (tipo, valor, descricao, usuario_id, sessao_id, loja_id, parcela_id, forma) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(forma === 'dinheiro' ? 'entrada' : 'recebimento', valor, descricao, user.id, sessao.id, sessao.loja_id, parcelaId || null, forma);
  return { ok: true, sessao, registrado: true };
}
// Desfaz o recebimento de uma parcela no caixa, só se aquele caixa ainda estiver aberto.
function caixaEstornoParcela(parcelaId) {
  const mv = db
    .prepare("SELECT m.*, s.status AS sessao_status FROM caixa_movimentos m LEFT JOIN caixa_sessoes s ON s.id = m.sessao_id WHERE m.parcela_id = ? AND m.tipo IN ('entrada', 'recebimento') ORDER BY m.id DESC LIMIT 1")
    .get(parcelaId);
  if (!mv) return { ok: true };
  if (mv.sessao_id && mv.sessao_status !== 'aberto') {
    return { ok: false, erro: `Este recebimento entrou no caixa #${mv.sessao_id}, que já foi fechado. Não dá pra estornar — lance o ajuste com a Direção.` };
  }
  db.prepare('DELETE FROM caixa_movimentos WHERE id = ?').run(mv.id);
  return { ok: true };
}
function parcelaNoCaixa(parcelaId) {
  return !!db.prepare("SELECT 1 FROM caixa_movimentos WHERE parcela_id = ? AND tipo IN ('entrada', 'recebimento')").get(parcelaId);
}
// Lê a lista de pagamentos informada no formulário (mesmo formato da tela de venda).
function parsePagamentosForm(raw) {
  let lista = [];
  try {
    lista = JSON.parse(raw || '[]');
  } catch (_e) {
    lista = [];
  }
  return (Array.isArray(lista) ? lista : [])
    .filter((p) => p && FORMAS_VENDA.includes(p.forma) && Number(p.valor) > 0)
    .map((p) => ({
      forma: p.forma,
      valor: Math.round(Number(p.valor) * 100) / 100,
      parcelas: p.forma === 'credito' ? Math.max(1, parseInt(p.parcelas, 10) || 1) : null,
    }));
}
// Situação do caixa para a tela da venda (mostra se dá pra dar baixa e onde).
function caixaInfoParaVenda(user, venda) {
  if (!caixaSessaoAtivo()) return { modo: false };
  return {
    modo: true,
    podeCaixa: userCanAccessModulo(user, 'caixa'),
    temLoja: !!venda.loja_id,
    sessao: venda.loja_id ? sessaoCaixaAberta(user.id, venda.loja_id) : null,
  };
}
// Dá baixa (confirma o recebimento) numa venda. Regras únicas para o
// "Criar e receber" e para o botão "Dar baixa" da tela da venda.
// pagamentosNovos: lista informada na baixa (substitui a da venda) ou null.
function darBaixaVenda({ venda, user, body, files, pagamentosNovos }) {
  let sessao = null;
  if (caixaSessaoAtivo()) {
    if (!userCanAccessModulo(user, 'caixa')) {
      return { ok: false, erro: 'Seu usuário não tem permissão de caixa. Peça para quem opera o caixa dar a baixa.' };
    }
    if (!venda.loja_id) {
      return { ok: false, erro: 'Esta venda está sem loja ("Geral"). Com o caixa por loja ligado, a baixa precisa ser feita numa loja.' };
    }
    sessao = sessaoCaixaAberta(user.id, venda.loja_id);
    if (!sessao) {
      return { ok: false, erro: 'Você não tem caixa aberto nesta loja. Abra o caixa em Financeiro > Abrir/fechar caixa antes de dar baixa.' };
    }
  } else if (senhaCaixaConfigurada() && !validarSenhaCaixa(body.senha_caixa)) {
    return { ok: false, erro: 'Senha do caixa incorreta. A baixa não foi feita.' };
  }

  const pagamentos =
    pagamentosNovos && pagamentosNovos.length
      ? pagamentosNovos
      : db.prepare('SELECT * FROM venda_pagamentos WHERE venda_id = ?').all(venda.id);
  const conf = conferePagamentos(venda.valor_total, pagamentos);
  if (conf.erro) return { ok: false, erro: conf.erro };
  const { trocoC, dinheiroC } = conf;

  const temDigital = pagamentos.some((p) => ['pix', 'debito', 'credito'].includes(p.forma));
  let compSaved = null;
  if (temDigital) {
    const compFile = (files || []).find((f) => f.fieldName === 'comprovante' && f.data && f.data.length > 0);
    if (!compFile) {
      return { ok: false, erro: 'Esta venda tem pagamento digital (pix/cartão). Anexe o comprovante do pagamento na conta da empresa para dar baixa.' };
    }
    compSaved = saveReceiptFile('venda', venda.id, compFile);
    if (!compSaved) return { ok: false, erro: 'Comprovante inválido. Envie um PDF, JPG ou PNG.' };
  }

  db.exec('BEGIN');
  try {
    if (pagamentosNovos && pagamentosNovos.length) {
      db.prepare('DELETE FROM venda_pagamentos WHERE venda_id = ?').run(venda.id);
      const insPg = db.prepare('INSERT INTO venda_pagamentos (venda_id, forma, valor, parcelas) VALUES (?, ?, ?, ?)');
      for (const p of pagamentosNovos) insPg.run(venda.id, p.forma, p.valor, p.parcelas);
    }
    const formaResumo = pagamentos.length === 1 ? pagamentos[0].forma : 'misto';
    const parcelasResumo = pagamentos.length === 1 ? pagamentos[0].parcelas || null : null;
    db.prepare(
      `UPDATE vendas SET status = 'concluida', finalizada_at = datetime('now'), forma_pagamento = ?, parcelas = ?,
         troco = ?, caixa_sessao_id = ?, baixa_por = ? WHERE id = ?`
    ).run(formaResumo, parcelasResumo, trocoC ? trocoC / 100 : null, sessao ? sessao.id : null, user.id, venda.id);
    if (compSaved) {
      db.prepare('UPDATE vendas SET comprovante_caminho = ?, comprovante_nome = ? WHERE id = ?').run(compSaved.caminho_arquivo, compSaved.nome_arquivo, venda.id);
    }
    // Dinheiro que fica na empresa (já descontado o troco) entra no "Caixa em espécie".
    const dinheiroLiquido = (dinheiroC - trocoC) / 100;
    if (dinheiroLiquido > 0) {
      db.prepare("INSERT INTO caixa_movimentos (tipo, valor, venda_id, descricao, usuario_id, sessao_id, loja_id) VALUES ('entrada', ?, ?, ?, ?, ?, ?)")
        .run(dinheiroLiquido, venda.id, `Venda ${venda.numero}`, user.id, sessao ? sessao.id : null, venda.loja_id || null);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  const vendaAtualizada = db.prepare('SELECT * FROM vendas WHERE id = ?').get(venda.id);
  try {
    gerarContasReceberDaVenda(vendaAtualizada, user);
  } catch (err) {
    console.error('[contas-receber] Falha ao gerar parcelas a partir da Venda:', err);
  }
  return { ok: true, troco: trocoC / 100 };
}

function caixaInfoParaOS(user) {
  if (!caixaSessaoAtivo()) return { modo: false };
  return { modo: true, podeCaixa: userCanAccessModulo(user, 'caixa'), temLoja: true, sessao: sessoesAbertasDoUsuario(user.id)[0] || null };
}
function totalOS(os) {
  return Math.max(0, (Number(os.valor_pecas) || 0) + (Number(os.valor_mao_obra) || 0) - (Number(os.desconto) || 0));
}
// Recebimento (baixa) da O.S.: mesmas regras da venda.
function darBaixaOS({ os, user, body, files, pagamentos }) {
  if (os.pago_em) return { ok: false, erro: 'Esta O.S. já foi recebida.' };
  const total = totalOS(os);
  if (total <= 0) return { ok: false, erro: 'O.S. sem valor — preencha produtos/mão de obra antes de receber.' };
  let sessao = null;
  if (caixaSessaoAtivo()) {
    if (!userCanAccessModulo(user, 'caixa')) return { ok: false, erro: 'Seu usuário não tem permissão de caixa.' };
    sessao = sessoesAbertasDoUsuario(user.id)[0] || null;
    if (!sessao) return { ok: false, erro: 'Você não tem caixa aberto. Abra o caixa em Financeiro > Abrir/fechar caixa.' };
  } else if (senhaCaixaConfigurada() && !validarSenhaCaixa(body.senha_caixa)) {
    return { ok: false, erro: 'Senha do caixa incorreta. A baixa não foi feita.' };
  }
  const conf = conferePagamentos(total, pagamentos);
  if (conf.erro) return { ok: false, erro: conf.erro };
  const { trocoC, dinheiroC } = conf;
  let compSaved = null;
  if (pagamentos.some((p) => p.forma !== 'dinheiro')) {
    const compFile = (files || []).find((f) => f.fieldName === 'comprovante' && f.data && f.data.length > 0);
    if (!compFile) return { ok: false, erro: 'Pagamento digital (pix/cartão): anexe o comprovante para dar baixa.' };
    compSaved = saveReceiptFile('os', os.id, compFile);
    if (!compSaved) return { ok: false, erro: 'Comprovante inválido. Envie um PDF, JPG ou PNG.' };
  }
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM os_pagamentos WHERE os_id = ?').run(os.id);
    const ins = db.prepare('INSERT INTO os_pagamentos (os_id, forma, valor, parcelas) VALUES (?, ?, ?, ?)');
    for (const p of pagamentos) ins.run(os.id, p.forma, p.valor, p.parcelas);
    const forma = pagamentos.length === 1 ? pagamentos[0].forma : 'misto';
    const parcelas = pagamentos.length === 1 ? pagamentos[0].parcelas || null : null;
    db.prepare(
      `UPDATE ordens_servico SET pago_em = datetime('now'), forma_pagamento = ?, parcelas = ?, troco = ?, caixa_sessao_id = ?, baixa_por = ?,
         comprovante_caminho = COALESCE(?, comprovante_caminho), comprovante_nome = COALESCE(?, comprovante_nome), updated_at = datetime('now') WHERE id = ?`
    ).run(forma, parcelas, trocoC ? trocoC / 100 : null, sessao ? sessao.id : null, user.id,
      compSaved ? compSaved.caminho_arquivo : null, compSaved ? compSaved.nome_arquivo : null, os.id);
    const dinheiroLiquido = (dinheiroC - trocoC) / 100;
    if (dinheiroLiquido > 0) {
      db.prepare("INSERT INTO caixa_movimentos (tipo, valor, descricao, usuario_id, sessao_id, loja_id, os_id) VALUES ('entrada', ?, ?, ?, ?, ?, ?)")
        .run(dinheiroLiquido, `O.S. ${os.numero}`, user.id, sessao ? sessao.id : null, sessao ? sessao.loja_id : user.loja_id || null, os.id);
    }
    // Crédito parcelado gera as parcelas a receber (se ainda não existirem).
    const jaTem = db.prepare('SELECT COUNT(*) c FROM contas_receber WHERE ordem_servico_id = ?').get(os.id).c;
    if (!jaTem) {
      for (const p of pagamentos) {
        if (p.forma === 'credito' && p.parcelas > 1) {
          inserirParcelasAReceber({ parcelas: p.parcelas, total: p.valor, lojaId: sessao ? sessao.loja_id : user.loja_id, clienteId: os.cliente_id, ordemServicoId: os.id, origemLabel: `O.S. ${os.numero}` });
        }
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return { ok: true, troco: trocoC / 100 };
}

// ---------------- Código de barras (EAN-13) ----------------
function ean13CheckDigit(d12) {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += parseInt(d12[i], 10) * (i % 2 === 0 ? 1 : 3);
  return String((10 - (sum % 10)) % 10);
}
// Gera um EAN-13 interno único (prefixo 2 = uso interno da loja).
function gerarCodigoBarrasUnico() {
  for (let tent = 0; tent < 40; tent++) {
    let base = '2';
    for (let i = 0; i < 11; i++) base += Math.floor(Math.random() * 10);
    const cod = base + ean13CheckDigit(base);
    if (!db.prepare('SELECT 1 FROM pecas WHERE codigo_barras = ?').get(cod)) return cod;
  }
  return null;
}
function normalizaCodigoBarras(raw) {
  const s = String(raw || '').trim();
  return s || null;
}

function getConfigFiscal() {
  return (
    db.prepare('SELECT * FROM config_fiscal WHERE id = 1').get() || {
      ambiente: 'homologacao',
      regime_tributario: 1,
      origem_padrao: 0,
      unidade_padrao: 'UN',
    }
  );
}
const { focusCreds, buildNfePayload } = require('./src/nfePayload');
// Mapeia a resposta da Focus para as colunas nfe_* da venda.
function applyNfeResponse(vendaId, ambiente, data) {
  if (!data) return;
  const status = data.status || null;
  const chave = data.chave_nfe || null;
  const numero = data.numero != null ? String(data.numero) : null;
  const serie = data.serie != null ? String(data.serie) : null;
  // Guarda o CAMINHO relativo (não a URL completa): o download passa pelo nosso
  // proxy, que anexa o token da Focus. Link direto no navegador daria 401.
  const danfe = data.caminho_danfe || null;
  const xml = data.caminho_xml_nota_fiscal || null;
  let msg = data.mensagem_sefaz || null;
  if (!msg && Array.isArray(data.erros)) {
    msg = data.erros.map((e) => (e && e.mensagem ? e.mensagem : JSON.stringify(e))).join(' | ');
  }
  if (!msg && data.mensagem) msg = data.mensagem;
  db.prepare(
    `UPDATE vendas SET
       nfe_status = ?,
       nfe_chave = COALESCE(?, nfe_chave),
       nfe_numero = COALESCE(?, nfe_numero),
       nfe_serie = COALESCE(?, nfe_serie),
       nfe_danfe_url = COALESCE(?, nfe_danfe_url),
       nfe_xml_url = COALESCE(?, nfe_xml_url),
       nfe_mensagem = ?,
       nfe_ambiente = ?
     WHERE id = ?`
  ).run(status, chave, numero, serie, danfe, xml, msg, ambiente, vendaId);
}

// Manda a NF-e autorizada para o e-mail do cliente via Focus.
// auto=true: só em PRODUÇÃO e só uma vez (nota de teste nunca vai pro cliente).
// Retorna { ok, msg } — nunca lança.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
async function enviarNfeEmail(vendaId, { auto = false } = {}) {
  try {
    const venda = db.prepare('SELECT * FROM vendas WHERE id = ?').get(vendaId);
    if (!venda || venda.nfe_status !== 'autorizado' || !venda.nfe_ref) {
      return { ok: false, msg: 'A NF-e precisa estar autorizada para ser enviada.' };
    }
    const ambiente = venda.nfe_ambiente || 'homologacao';
    if (auto && (ambiente !== 'producao' || venda.nfe_email_enviado_em)) return { ok: false, msg: null };
    const cliente = venda.cliente_id ? db.prepare('SELECT * FROM clientes WHERE id = ?').get(venda.cliente_id) : null;
    const emails = String((cliente && cliente.email) || '')
      .split(/[;,\s]+/)
      .map((e) => e.trim())
      .filter((e) => EMAIL_RE.test(e));
    if (!emails.length) {
      return { ok: false, msg: 'O cliente não tem e-mail válido cadastrado — a NF-e não foi enviada. Cadastre o e-mail e use "Enviar por e-mail".' };
    }
    const config = getConfigFiscal();
    const token = ambiente === 'producao' ? config.focus_token_producao : config.focus_token_homologacao;
    const r = await focus.enviarEmailNfe({ ambiente, token }, venda.nfe_ref, emails);
    if (r.status >= 200 && r.status < 300) {
      db.prepare("UPDATE vendas SET nfe_email_enviado_em = datetime('now'), nfe_email_para = ? WHERE id = ?").run(emails.join(', '), vendaId);
      return { ok: true, msg: `NF-e enviada por e-mail para ${emails.join(', ')}.` };
    }
    const detalhe = (r.data && (r.data.mensagem || r.data.codigo)) || `HTTP ${r.status}`;
    return { ok: false, msg: 'A Focus não conseguiu enviar o e-mail: ' + detalhe };
  } catch (err) {
    console.error('[nfe] Falha ao enviar NF-e por e-mail:', err);
    return { ok: false, msg: 'Falha ao enviar a NF-e por e-mail: ' + (err && err.message ? err.message : 'erro desconhecido.') };
  }
}

// Baixa o DANFE (PDF) ou o XML da Focus usando o token, e serve ao navegador.
async function servirArquivoNfe(res, vendaId, tipo, user) {
  const venda = db.prepare('SELECT * FROM vendas WHERE id = ?').get(vendaId);
  if (!venda) return notFound(res);
  if (!canSeeLoja(user, venda.loja_id)) return forbidden(res);
  const caminho = tipo === 'xml' ? venda.nfe_xml_url : venda.nfe_danfe_url;
  if (!caminho) return notFound(res);
  const config = getConfigFiscal();
  const ambiente = venda.nfe_ambiente || 'homologacao';
  const token = ambiente === 'producao' ? config.focus_token_producao : config.focus_token_homologacao;
  try {
    const r = await focus.baixarArquivo({ ambiente, token }, caminho);
    if (r.status !== 200) {
      return send(res, 502, `<h1>Não foi possível baixar o arquivo</h1><p>A Focus respondeu HTTP ${r.status}.</p><p><a href="/vendas/${vendaId}">Voltar</a></p>`);
    }
    const isXml = tipo === 'xml';
    res.writeHead(200, {
      'Content-Type': r.contentType || (isXml ? 'application/xml' : 'application/pdf'),
      'Content-Disposition': `inline; filename="nfe-${venda.numero}.${isXml ? 'xml' : 'pdf'}"`,
    });
    res.end(r.buffer);
  } catch (err) {
    console.error('[nfe] Falha ao baixar arquivo da Focus:', err);
    return send(res, 502, `<h1>Falha ao baixar</h1><pre>${escapeHtml(err.message)}</pre><p><a href="/vendas/${vendaId}">Voltar</a></p>`);
  }
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', ...headers });
  res.end(body);
}

function redirect(res, location) {
  res.writeHead(302, { Location: location });
  res.end();
}

// Exporta uma lista como CSV que o Excel abre direto (separador ';' e BOM UTF-8,
// padrão do Excel em português). Sem dependências.
function enviarCsv(res, filename, headers, rows) {
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const linhas = [headers.map(esc).join(';')];
  for (const r of rows) linhas.push(r.map(esc).join(';'));
  const csv = '﻿' + linhas.join('\r\n');
  res.writeHead(200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${filename}"`,
  });
  res.end(csv);
}
function dataArquivo() {
  return new Date().toLocaleDateString('en-CA');
}

// ---------------- Campos extras (campos personalizados do cliente) ----------------
function getCamposExtras(entidade) {
  return db.prepare('SELECT * FROM campos_extras WHERE entidade = ? AND ativo = 1 ORDER BY ordem ASC, id ASC').all(entidade || 'cliente');
}
function getValoresCliente(clienteId) {
  const map = {};
  if (!clienteId) return map;
  for (const r of db.prepare('SELECT campo_id, valor FROM campos_extras_valores WHERE cliente_id = ?').all(clienteId)) {
    map[r.campo_id] = r.valor;
  }
  return map;
}
function valoresDoBody(body) {
  const map = {};
  for (const c of getCamposExtras('cliente')) {
    const v = body['campo_extra_' + c.id];
    if (v !== undefined) map[c.id] = v;
  }
  return map;
}
function salvarValoresCliente(clienteId, body) {
  const campos = getCamposExtras('cliente');
  const up = db.prepare(
    'INSERT INTO campos_extras_valores (campo_id, cliente_id, valor) VALUES (?, ?, ?) ON CONFLICT(campo_id, cliente_id) DO UPDATE SET valor = excluded.valor'
  );
  for (const c of campos) {
    const v = (body['campo_extra_' + c.id] || '').toString().trim();
    up.run(c.id, clienteId, v || null);
  }
}

// Busca garantias cujo chassi ou qualquer número de série bate (parcial) com o termo.
// CPF/CNPJ não pode repetir entre clientes (compara só os dígitos).
function clienteComMesmoCpf(cpf, ignorarId) {
  const d = String(cpf || '').replace(/\D/g, '');
  if (d.length < 11) return null;
  return db
    .prepare("SELECT id, nome FROM clientes WHERE REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(cpf_cnpj,''),'.',''),'-',''),'/',''),' ','') = ? AND id <> ?")
    .get(d, ignorarId || 0) || null;
}
function salvarDocsCliente(clienteId, body) {
  const t = (v) => (v === undefined || v === null ? null : String(v).trim() || null);
  db.prepare(
    'UPDATE clientes SET telefone2=?, rede_social=?, cnh=?, cnh_validade=?, rg=?, rg_orgao=?, rg_uf=?, data_nascimento=? WHERE id=?'
  ).run(t(body.telefone2), t(body.rede_social), t(body.cnh), t(body.cnh_validade), t(body.rg), t(body.rg_orgao), t(body.rg_uf) ? t(body.rg_uf).toUpperCase() : null, t(body.data_nascimento), clienteId);
}
function buscarGarantias(termo) {
  const t = '%' + String(termo || '').trim() + '%';
  return db
    .prepare(
      `SELECT g.*, c.nome AS cliente_nome
       FROM garantias g
       LEFT JOIN clientes c ON c.id = g.cliente_id
       WHERE g.chassi_numero LIKE ? OR g.motor_serial LIKE ? OR g.controladora_serial LIKE ? OR g.bateria_serial LIKE ?
       ORDER BY g.data_venda DESC`
    )
    .all(t, t, t, t);
}
// Lê os campos da garantia a partir do corpo do formulário.
function garantiaDoBody(body) {
  const mes = (v) => {
    const n = parseInt(v, 10);
    return Number.isFinite(n) && String(v).trim() !== '' ? n : null;
  };
  const txt = (v) => {
    const s = (v || '').toString().trim();
    return s || null;
  };
  return {
    cliente_id: toIntOrNull(body.cliente_id),
    produto_id: toIntOrNull(body.produto_id),
    descricao_produto: (body.descricao_produto || '').toString().trim(),
    chassi_numero: txt(body.chassi_numero),
    motor_serial: txt(body.motor_serial),
    controladora_serial: txt(body.controladora_serial),
    bateria_serial: txt(body.bateria_serial),
    data_venda: (body.data_venda || '').toString().trim(),
    meses_motor: mes(body.meses_motor),
    meses_bateria: mes(body.meses_bateria),
    meses_controladora: mes(body.meses_controladora),
    meses_geral: mes(body.meses_geral),
    observacoes: txt(body.observacoes),
  };
}

function notFound(res) {
  send(res, 404, '<h1>404 - Página não encontrada</h1><a href="/">Voltar</a>');
}

function forbidden(res) {
  send(res, 403, '<h1>403 - Você não tem permissão para acessar esta página.</h1><a href="/">Voltar</a>');
}

// Bloqueia uma ação de editar/excluir quando o nível não pode. Retorna true
// (e já responde) se bloqueou; o chamador faz `if (bloqueado) return;`.
function bloqueiaAlterar(res, user) {
  if (podeAlterarExcluir(user)) return false;
  send(res, 403, '<h1>Sem permissão</h1><p>Seu nível pode criar e visualizar, mas não editar nem excluir produtos, ordens de serviço ou cancelar notas. Fale com a gerência.</p><p><a href="javascript:history.back()">Voltar</a></p>');
  return true;
}

// Bloqueia a CRIAÇÃO de O.S. quando o nível não tem acesso ao módulo de O.S.
// Criar é liberado para quem enxerga o módulo; editar/excluir continua em bloqueiaAlterar.
function bloqueiaCriarOS(res, user) {
  if (userCanAccessModulo(user, 'os')) return false;
  send(res, 403, '<h1>Sem permissão</h1><p>Seu nível não tem acesso às Ordens de Serviço. Fale com a gerência.</p><p><a href="javascript:history.back()">Voltar</a></p>');
  return true;
}

// Bloqueia uma ação restrita à gerência (Direção/Gerência): criar produto e
// dar entrada de estoque. Retorna true (e já responde) se bloqueou.
function bloqueiaGerencia(res, user) {
  if (hasManagementAccess(user)) return false;
  send(res, 403, '<h1>Sem permissão</h1><p>Cadastrar produtos e dar entrada de estoque é só para a gerência (Direção/Gerência). Fale com a gerência.</p><p><a href="javascript:history.back()">Voltar</a></p>');
  return true;
}

function getBackupRecipients() {
  // Envia backup para todo mundo com acesso ao módulo "Configurações"
  // (equivalente ao antigo "só Direção", agora generalizado para o novo
  // sistema de níveis de permissão customizáveis).
  return db
    .prepare(
      `SELECT u.email FROM users u
       JOIN nivel_permissoes np ON np.nivel_id = u.nivel_id AND np.modulo = 'configuracoes'
       WHERE u.ativo = 1 AND np.pode_ver = 1 AND u.email IS NOT NULL AND u.email != ''`
    )
    .all()
    .map((r) => r.email);
}

function clientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded) return forwarded.split(',')[0].trim();
  return req.socket && req.socket.remoteAddress ? req.socket.remoteAddress : '';
}

function novoContratoToken() {
  return crypto.randomBytes(24).toString('hex');
}

function sha256Hex(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function decodePngDataUrl(dataUrl) {
  if (!dataUrl || !dataUrl.startsWith('data:image/png;base64,')) return null;
  const base64 = dataUrl.slice('data:image/png;base64,'.length);
  try {
    return Buffer.from(base64, 'base64');
  } catch (_e) {
    return null;
  }
}

function baseUrlFromReq(req) {
  const proto = req.headers['x-forwarded-proto'] || 'https';
  return `${proto}://${req.headers.host}`;
}

function matchRoute(pattern, pathname) {
  const patternParts = pattern.split('/').filter(Boolean);
  const pathParts = pathname.split('/').filter(Boolean);
  if (patternParts.length !== pathParts.length) return null;
  const params = {};
  for (let i = 0; i < patternParts.length; i++) {
    const pp = patternParts[i];
    if (pp.startsWith(':')) {
      params[pp.slice(1)] = decodeURIComponent(pathParts[i]);
    } else if (pp !== pathParts[i]) {
      return null;
    }
  }
  return params;
}

// Próximo número sequencial (OS-0001, VD-0001, ORC-0001...).
// Usa o MAIOR número já usado + 1, e não COUNT(*) + 1: se algum registro for
// apagado, COUNT + 1 repete um número existente e o INSERT quebra com
// "UNIQUE constraint failed". Também pula números ocupados por segurança.
function proximoNumeroSequencial(tabela, prefixo) {
  const row = db
    .prepare(`SELECT MAX(CAST(SUBSTR(numero, ?) AS INTEGER)) AS m FROM ${tabela} WHERE numero LIKE ?`)
    .get(prefixo.length + 1, prefixo + '%');
  let n = (row && row.m ? row.m : 0) + 1;
  const existe = db.prepare(`SELECT 1 FROM ${tabela} WHERE numero = ?`);
  while (existe.get(prefixo + String(n).padStart(4, '0'))) n++;
  return prefixo + String(n).padStart(4, '0');
}

function nextOSNumber() {
  return proximoNumeroSequencial('ordens_servico', 'OS-');
}

function parseChecklistFromBody(body) {
  const checklist = [];
  let idx = 0;
  while (body['checklist_item_' + idx] !== undefined) {
    checklist.push({
      item: body['checklist_item_' + idx],
      status: body['checklist_status_' + idx] === 'atencao' ? 'atencao' : 'ok',
      observacao: body['checklist_obs_' + idx] || '',
    });
    idx++;
  }
  return checklist;
}

const PRIORIDADES_OS = ['baixa', 'normal', 'alta', 'urgente'];

// Confere se o id de técnico informado corresponde a um funcionário existente;
// devolve o id (número) ou null, evitando gravar um FK inválido na O.S.
function validTecnicoId(raw) {
  const id = parseInt(raw, 10);
  if (!id || isNaN(id)) return null;
  const f = db.prepare('SELECT id FROM funcionarios WHERE id = ?').get(id);
  return f ? id : null;
}

function toIntOrNull(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = parseInt(v, 10);
  return isNaN(n) ? null : n;
}
function toFloatOrNull(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = parseFloat(v);
  return isNaN(n) ? null : n;
}

// Lê os pares cor_nome / cor_quantidade do form de peça (Estoque) e devolve
// só as linhas com nome preenchido, já normalizadas. parseFormBody devolve
// string quando só veio um valor, ou array quando vieram vários com o
// mesmo name — por isso normalizamos tudo pra array primeiro.
function parseCoresFromBody(body) {
  const nomes = body.cor_nome === undefined ? [] : (Array.isArray(body.cor_nome) ? body.cor_nome : [body.cor_nome]);
  const quantidades = body.cor_quantidade === undefined ? [] : (Array.isArray(body.cor_quantidade) ? body.cor_quantidade : [body.cor_quantidade]);
  const cores = [];
  for (let i = 0; i < nomes.length; i++) {
    const cor = (nomes[i] || '').trim();
    if (!cor) continue;
    cores.push({ cor, quantidade: toIntOrNull(quantidades[i]) || 0 });
  }
  return cores;
}

function salvarCoresPeca(pecaId, cores) {
  db.prepare('DELETE FROM peca_cores WHERE peca_id = ?').run(pecaId);
  if (!cores.length) return;
  const ins = db.prepare('INSERT INTO peca_cores (peca_id, cor, quantidade) VALUES (?, ?, ?)');
  for (const c of cores) ins.run(pecaId, c.cor, c.quantidade);
}

// Anexa a cada produto a lista de cores cadastradas (nome + quantidade), pra
// telas de venda/O.S. mostrarem o seletor de cor e baixarem da cor certa.
function pecasComCores(pecas) {
  const getCores = db.prepare('SELECT cor, quantidade FROM peca_cores WHERE peca_id = ? ORDER BY cor ASC');
  return (pecas || []).map((p) => ({ ...p, cores: getCores.all(p.id) }));
}
// Baixa (ou devolve, com sinal negativo) a quantidade de uma cor específica.
// Trava de estoque: não deixa sair produto que não tem saldo (no total e na cor).
// itens: [{ peca_id, qtd, cor }]. Devolve a mensagem de erro ou null.
function faltaEstoque(itens) {
  const porPeca = new Map();
  const porCor = new Map();
  for (const it of itens || []) {
    const id = Number(it.peca_id);
    if (!id) continue;
    const q = Math.max(1, parseInt(it.qtd, 10) || 1);
    porPeca.set(id, (porPeca.get(id) || 0) + q);
    const cor = (it.cor || '').toString().trim();
    if (cor) porCor.set(id + '|' + cor, (porCor.get(id + '|' + cor) || 0) + q);
  }
  for (const [id, q] of porPeca) {
    const peca = db.prepare('SELECT id, nome, quantidade FROM pecas WHERE id = ?').get(id);
    if (!peca) continue;
    const saldo = Number(peca.quantidade) || 0;
    if (q > saldo) {
      return saldo > 0
        ? `Estoque insuficiente de "${peca.nome}": tem ${saldo}, você tentou tirar ${q}.`
        : `"${peca.nome}" está sem estoque (saldo ${saldo}). Dê entrada no estoque antes de vender/usar.`;
    }
  }
  for (const [chave, q] of porCor) {
    const [id, cor] = [Number(chave.split('|')[0]), chave.slice(chave.indexOf('|') + 1)];
    const row = db.prepare('SELECT pc.quantidade, p.nome FROM peca_cores pc JOIN pecas p ON p.id = pc.peca_id WHERE pc.peca_id = ? AND pc.cor = ?').get(id, cor);
    if (row && q > (Number(row.quantidade) || 0)) {
      return `Estoque insuficiente de "${row.nome}" na cor ${cor}: tem ${Number(row.quantidade) || 0}, você tentou tirar ${q}.`;
    }
  }
  return null;
}
function ajustaEstoqueCor(pecaId, cor, delta) {
  if (!cor || !delta) return;
  const row = db.prepare('SELECT id FROM peca_cores WHERE peca_id = ? AND cor = ?').get(pecaId, cor);
  if (row) db.prepare("UPDATE peca_cores SET quantidade = quantidade - ?, updated_at = datetime('now') WHERE id = ?").run(delta, row.id);
}

function recomputeValorPecas(osId) {
  const soma = db
    .prepare('SELECT COALESCE(SUM(quantidade * preco_unitario), 0) as total FROM os_pecas WHERE ordem_servico_id = ?')
    .get(osId).total;
  const os = db.prepare('SELECT valor_mao_obra, desconto FROM ordens_servico WHERE id = ?').get(osId);
  const valorMaoObra = os ? Number(os.valor_mao_obra) || 0 : 0;
  const desconto = os ? Number(os.desconto) || 0 : 0;
  db.prepare(
    `UPDATE ordens_servico SET valor_pecas = ?, valor_estimado = ?, updated_at = datetime('now') WHERE id = ?`
  ).run(soma, Math.max(0, soma + valorMaoObra - desconto), osId);
}

function recomputeValorMaoObra(osId) {
  const soma = db
    .prepare('SELECT COALESCE(SUM(valor), 0) as total FROM os_servicos WHERE ordem_servico_id = ?')
    .get(osId).total;
  const os = db.prepare('SELECT valor_pecas, desconto FROM ordens_servico WHERE id = ?').get(osId);
  const valorPecas = os ? Number(os.valor_pecas) || 0 : 0;
  const desconto = os ? Number(os.desconto) || 0 : 0;
  db.prepare(
    `UPDATE ordens_servico SET valor_mao_obra = ?, valor_estimado = ?, updated_at = datetime('now') WHERE id = ?`
  ).run(soma, Math.max(0, soma + valorPecas - desconto), osId);
}

// Insere as parcelas de um crédito parcelado (sem checar duplicidade — quem
// chama garante isso). Separa a lógica de divisão e vencimentos pra poder ser
// reusada por vendas com pagamento misto (vários créditos na mesma venda).
function inserirParcelasAReceber({ parcelas, total, lojaId, clienteId, ordemServicoId, vendaId, origemLabel }) {
  if (!parcelas || parcelas < 1 || !total || total <= 0) return;
  const valorParcela = Math.round((total / parcelas) * 100) / 100;
  const somaParcelasAnteriores = Math.round(valorParcela * (parcelas - 1) * 100) / 100;
  const ultimaParcela = Math.round((total - somaParcelasAnteriores) * 100) / 100;
  const insert = db.prepare(
    `INSERT INTO contas_receber (descricao, valor, vencimento, loja_id, cliente_id, ordem_servico_id, venda_id, numero_parcela, total_parcelas)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (let n = 1; n <= parcelas; n++) {
    const venc = new Date();
    venc.setDate(venc.getDate() + 30 * n);
    const vencStr = venc.toISOString().slice(0, 10);
    const valor = n === parcelas ? ultimaParcela : valorParcela;
    insert.run(`Parcela ${n}/${parcelas} - ${origemLabel}`, valor, vencStr, lojaId || null, clienteId, ordemServicoId || null, vendaId || null, n, parcelas);
  }
}

function gerarParcelasAReceber({ formaPagamento, parcelas, total, lojaId, clienteId, ordemServicoId, vendaId, origemLabel }) {
  if (formaPagamento !== 'credito' || !parcelas || parcelas < 1) return;
  if (!total || total <= 0) return;
  const jaExiste = ordemServicoId
    ? db.prepare('SELECT COUNT(*) c FROM contas_receber WHERE ordem_servico_id = ?').get(ordemServicoId).c
    : db.prepare('SELECT COUNT(*) c FROM contas_receber WHERE venda_id = ?').get(vendaId).c;
  if (jaExiste > 0) return;
  inserirParcelasAReceber({ parcelas, total, lojaId, clienteId, ordemServicoId, vendaId, origemLabel });
}

function gerarContasReceberDaOS(os, user) {
  gerarParcelasAReceber({
    formaPagamento: os.forma_pagamento,
    parcelas: os.parcelas,
    total: totalValor(os),
    lojaId: user.loja_id,
    clienteId: os.cliente_id,
    ordemServicoId: os.id,
    origemLabel: `O.S. ${os.numero}`,
  });
}

function gerarContasReceberDaVenda(venda, user) {
  const pagamentos = db.prepare('SELECT * FROM venda_pagamentos WHERE venda_id = ?').all(venda.id);
  if (pagamentos.length > 0) {
    // Pagamento misto: só a parte no crédito parcelado gera contas a receber.
    // O resto (dinheiro/pix/débito/crédito à vista) é recebido na hora.
    const jaExiste = db.prepare('SELECT COUNT(*) c FROM contas_receber WHERE venda_id = ?').get(venda.id).c;
    if (jaExiste > 0) return;
    for (const p of pagamentos) {
      if (p.forma === 'credito' && p.parcelas && p.parcelas > 1 && p.valor > 0) {
        inserirParcelasAReceber({
          parcelas: p.parcelas,
          total: p.valor,
          lojaId: venda.loja_id,
          clienteId: venda.cliente_id,
          vendaId: venda.id,
          origemLabel: `Venda ${venda.numero}`,
        });
      }
    }
    return;
  }
  // Compat: vendas antigas sem linhas de pagamento usam a forma única.
  gerarParcelasAReceber({
    formaPagamento: venda.forma_pagamento,
    parcelas: venda.parcelas,
    total: venda.valor_total,
    lojaId: venda.loja_id,
    clienteId: venda.cliente_id,
    vendaId: venda.id,
    origemLabel: `Venda ${venda.numero}`,
  });
}

function nextOrcamentoNumber() {
  return proximoNumeroSequencial('orcamentos', 'ORC-');
}

function recomputeOrcamentoTotal(orcamentoId) {
  const total = db
    .prepare('SELECT COALESCE(SUM(quantidade * preco_unitario), 0) as t FROM orcamento_itens WHERE orcamento_id = ?')
    .get(orcamentoId).t;
  db.prepare("UPDATE orcamentos SET valor_total = ?, updated_at = datetime('now') WHERE id = ?").run(total, orcamentoId);
}

// Período de um relatório: usa os parâmetros de/ate ou, por padrão, do 1º dia
// do mês corrente até hoje (horário de São Paulo).
function relatorioPeriodo(url) {
  const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  const de = url.searchParams.get('de') || hoje.slice(0, 8) + '01';
  const ate = url.searchParams.get('ate') || hoje;
  return { de, ate };
}

// Busca os dados dos relatórios no período, respeitando a visibilidade de loja.
// ---------------- COMISSÕES ----------------
// Regras por vendedor (cadastro do usuário, em %):
//  - motos: itens de veículo (cadastro de veículo ou produto da categoria scooter/moto)
//    em vendas PAGAS (baixa no período);
//  - seguro: itens com "SEGURO" no nome (ex.: Adesão Seguro Transite) nessas vendas;
//  - locação: parcela nº 1 das locações que o vendedor fechou (saída no período),
//    só se essa parcela já estiver paga.
// lojaId: só o que é daquela loja (vendas da loja; locações de vendedor da loja).
function calcularComissoes(user, de, ate, { todasLojas = false, lojaId = null } = {}) {
  const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const pct = (v) => (v != null && v !== '' ? Number(v) || 0 : 0);
  const faixas = db.prepare('SELECT valor_minimo, comissao FROM comissao_faixas ORDER BY valor_minimo DESC').all();
  // Tabela: vale a maior faixa cujo mínimo o preço da moto alcança; abaixo da menor faixa = 0.
  const comissaoPorFaixa = (preco) => { const f = faixas.find((x) => (Number(preco) || 0) >= x.valor_minimo); return f ? f.comissao : 0; };
  const lojaPrincipalId = lojaId ? (db.prepare('SELECT MIN(id) AS id FROM lojas').get() || {}).id : null;
  const vendedores = new Map();
  const get = (u) => {
    if (!vendedores.has(u.id)) {
      vendedores.set(u.id, {
        id: u.id, nome: u.name, modoMoto: u.comissao_moto_modo === 'tabela' ? 'tabela' : 'pct', cMotoTabela: 0, qtdMoto: 0,
        pctMoto: pct(u.comissao_moto_pct), pctLoc: pct(u.comissao_locacao_pct), pctSeg: pct(u.comissao_seguro_pct),
        baseMoto: 0, baseSeg: 0, baseLoc: 0, itens: [],
      });
    }
    return vendedores.get(u.id);
  };
  const itens = db.prepare(
    `SELECT vi.*, v.numero, v.loja_id, v.finalizada_at, c.nome AS cliente_nome, p.categoria AS peca_categoria,
            u.id AS u_id, u.name AS u_name, u.comissao_moto_pct, u.comissao_moto_modo, u.comissao_locacao_pct, u.comissao_seguro_pct
     FROM venda_itens vi
     JOIN vendas v ON v.id = vi.venda_id
     JOIN users u ON u.id = v.vendedor_id
     LEFT JOIN clientes c ON c.id = v.cliente_id
     LEFT JOIN pecas p ON p.id = vi.peca_id
     WHERE v.status = 'concluida' AND v.finalizada_at IS NOT NULL
       AND date(v.finalizada_at, '-3 hours') BETWEEN ? AND ?
     ORDER BY v.finalizada_at ASC, vi.id ASC`
  ).all(de, ate).filter((i) => (lojaId ? String(i.loja_id) === String(lojaId) : (todasLojas || canSeeLoja(user, i.loja_id))));
  for (const it of itens) {
    const cat = String(it.peca_categoria || '').toLowerCase();
    const nome = String(it.nome_peca || '').toUpperCase();
    const sub = r2((Number(it.quantidade) || 1) * (Number(it.preco_unitario) || 0));
    const ehSeguro = nome.includes('SEGURO');
    const ehMoto = !ehSeguro && (!!it.bicicleta_id || cat.includes('scooter') || cat.includes('moto'));
    if (!ehMoto && !ehSeguro) continue;
    const vd = get({ id: it.u_id, name: it.u_name, comissao_moto_pct: it.comissao_moto_pct, comissao_moto_modo: it.comissao_moto_modo, comissao_locacao_pct: it.comissao_locacao_pct, comissao_seguro_pct: it.comissao_seguro_pct });
    if (ehMoto && vd.modoMoto === 'tabela') {
      const qtd = Number(it.quantidade) || 1;
      const valor = r2(qtd * comissaoPorFaixa(it.preco_unitario));
      vd.baseMoto += sub; vd.cMotoTabela += valor; vd.qtdMoto += qtd;
      vd.itens.push({ tipo: 'Moto', ref: it.numero, cliente: it.cliente_nome, descricao: it.nome_peca, data: it.finalizada_at, base: sub, pct: 'tabela', valor, pago: true });
      continue;
    }
    const p = ehMoto ? vd.pctMoto : vd.pctSeg;
    if (ehMoto) vd.baseMoto += sub; else vd.baseSeg += sub;
    vd.itens.push({ tipo: ehMoto ? 'Moto' : 'Seguro', ref: it.numero, cliente: it.cliente_nome, descricao: it.nome_peca, data: it.finalizada_at, base: sub, pct: p, valor: r2(sub * p / 100), pago: true });
  }
  const locs = db.prepare(
    `SELECT l.id, l.data_saida, c.nome AS cliente_nome, f.identificacao AS modelo, pc.valor AS parcela_valor, pc.pago AS parcela_paga,
            u.loja_id AS u_loja_id, u.id AS u_id, u.name AS u_name, u.comissao_moto_pct, u.comissao_moto_modo, u.comissao_locacao_pct, u.comissao_seguro_pct
     FROM locacoes l
     JOIN users u ON u.id = l.vendedor_id
     LEFT JOIN clientes c ON c.id = l.cliente_id
     LEFT JOIN frota f ON f.id = l.frota_id
     LEFT JOIN locacao_parcelas pc ON pc.locacao_id = l.id AND pc.numero = 1
     WHERE date(l.data_saida) BETWEEN ? AND ? AND COALESCE(l.status, '') <> 'cancelada'
     ORDER BY l.data_saida ASC, l.id ASC`
  ).all(de, ate);
  for (const l of locs) {
    // Locação não tem loja própria: vale a loja do vendedor (vendedor sem loja = loja principal).
    if (lojaId && String(l.u_loja_id || lojaPrincipalId) !== String(lojaId)) continue;
    const vd = get({ id: l.u_id, name: l.u_name, comissao_moto_pct: l.comissao_moto_pct, comissao_moto_modo: l.comissao_moto_modo, comissao_locacao_pct: l.comissao_locacao_pct, comissao_seguro_pct: l.comissao_seguro_pct });
    const base = r2(l.parcela_valor);
    const paga = !!l.parcela_paga;
    if (paga) vd.baseLoc += base;
    vd.itens.push({ tipo: 'Locação (1ª parcela)', ref: '#' + l.id, cliente: l.cliente_nome, descricao: l.modelo || '', data: l.data_saida, base, pct: vd.pctLoc, valor: paga ? r2(base * vd.pctLoc / 100) : 0, pago: paga });
  }
  const lista = [...vendedores.values()].map((v) => {
    const cMoto = v.modoMoto === 'tabela' ? r2(v.cMotoTabela) : r2(v.baseMoto * v.pctMoto / 100);
    const cSeg = r2(v.baseSeg * v.pctSeg / 100);
    const cLoc = r2(v.baseLoc * v.pctLoc / 100);
    return { ...v, baseMoto: r2(v.baseMoto), baseSeg: r2(v.baseSeg), baseLoc: r2(v.baseLoc), cMoto, cSeg, cLoc, total: r2(cMoto + cSeg + cLoc) };
  }).sort((a, b) => b.total - a.total);
  const semVendedor = db.prepare(
    "SELECT COUNT(*) c FROM locacoes WHERE vendedor_id IS NULL AND date(data_saida) BETWEEN ? AND ? AND COALESCE(status, '') <> 'cancelada'"
  ).get(de, ate).c;
  return { lista, locSemVendedor: semVendedor };
}

// Comissão de UM vendedor no período (todas as lojas) — usada para pagar e
// para a tela "Minhas comissões" (o vendedor só enxerga a própria).
function comissaoDoVendedor(vendedorId, de, ate, lojaId = null) {
  const r = calcularComissoes(null, de, ate, { todasLojas: true, lojaId });
  return r.lista.find((c) => c.id === vendedorId) || null;
}
function pagamentosComissao(where, params) {
  return db.prepare(
    `SELECT cp.*, u.name AS vendedor_nome, p.name AS pago_por_nome, lj.nome AS loja_nome
     FROM comissao_pagamentos cp JOIN users u ON u.id = cp.vendedor_id LEFT JOIN users p ON p.id = cp.pago_por
     LEFT JOIN lojas lj ON lj.id = cp.loja_id
     WHERE ${where} ORDER BY cp.pago_em DESC, cp.id DESC`
  ).all(...params);
}
// Loja da tela de comissões: quem é de uma loja só enxerga a própria (mesmo com
// "ver outras lojas"); quem enxerga todas escolhe uma loja por vez.
const FORMAS_COMISSAO = { pix: 'Pix', dinheiro: 'Dinheiro', transferencia: 'Transferência' };
function lojaDaComissao(user, lojaPedida) {
  const lojas = db.prepare('SELECT id, nome FROM lojas WHERE ativo = 1 ORDER BY nome ASC').all();
  if (!canSeeAllLojas(user)) {
    const propria = lojas.find((l) => String(l.id) === String(user.loja_id)) || (user.loja_id ? { id: user.loja_id, nome: '' } : null);
    return { loja: propria, lojas: propria ? [propria] : [] };
  }
  // Quem enxerga todas: "todas" (padrão) ou uma loja específica.
  if (lojaPedida == null || lojaPedida === '' || lojaPedida === 'todas') return { loja: null, lojas, todas: lojas.length > 0 };
  const loja = lojas.find((l) => String(l.id) === String(lojaPedida)) || null;
  return loja ? { loja, lojas } : { loja: null, lojas, todas: lojas.length > 0 };
}
// Limite de tentativas de senha na confirmação (por usuário, em memória).
const tentativasConfirmacao = new Map();

function queryRelatorios(user, de, ate) {
  const osRows = db
    .prepare(
      `SELECT os.*, c.nome as cliente_nome, b.marca, b.modelo, f.nome as tecnico_nome
       FROM ordens_servico os
       JOIN clientes c ON c.id = os.cliente_id
       JOIN bicicletas b ON b.id = os.bicicleta_id
       LEFT JOIN funcionarios f ON f.id = os.tecnico_id
       WHERE os.ativo = 1 AND date(os.data_entrada) BETWEEN ? AND ?
       ORDER BY os.data_entrada ASC, os.id ASC`
    )
    .all(de, ate)
    .map((o) => ({ ...o, valor: (Number(o.valor_pecas) || 0) + (Number(o.valor_mao_obra) || 0) }));
  const vendas = db
    .prepare(
      `SELECT v.*, c.nome as cliente_nome, u.name as vendedor_nome FROM vendas v JOIN clientes c ON c.id = v.cliente_id
       LEFT JOIN users u ON u.id = v.vendedor_id
       WHERE date(v.created_at) BETWEEN ? AND ? ORDER BY v.created_at ASC, v.id ASC`
    )
    .all(de, ate)
    .filter((v) => canSeeLoja(user, v.loja_id));
  const receb = db
    .prepare(
      `SELECT cr.*, c.nome as cliente_nome FROM contas_receber cr LEFT JOIN clientes c ON c.id = cr.cliente_id
       WHERE cr.status = 'recebido' AND cr.recebido_em IS NOT NULL AND date(cr.recebido_em) BETWEEN ? AND ?
       ORDER BY cr.recebido_em ASC`
    )
    .all(de, ate)
    .filter((r) => canSeeLoja(user, r.loja_id));
  const pagam = db
    .prepare(
      `SELECT cp.*, f.nome as fornecedor_nome FROM contas_pagar cp LEFT JOIN fornecedores f ON f.id = cp.fornecedor_id
       WHERE cp.status = 'pago' AND cp.pago_em IS NOT NULL AND date(cp.pago_em) BETWEEN ? AND ?
       ORDER BY cp.pago_em ASC`
    )
    .all(de, ate)
    .filter((p) => canSeeLoja(user, p.loja_id));
  return { osRows, vendas, receb, pagam };
}

// Monta e envia um CSV (delimitador ';' e BOM, pra abrir com acento no Excel pt-BR).
function sendCsv(res, filename, headers, rows) {
  const esc = (v) => '"' + String(v === null || v === undefined ? '' : v).replace(/"/g, '""') + '"';
  const linhas = [headers.map(esc).join(';'), ...rows.map((r) => r.map(esc).join(';'))];
  const body = '﻿' + linhas.join('\r\n');
  res.writeHead(200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${filename}"`,
  });
  res.end(body);
}

function nextVendaNumber() {
  return proximoNumeroSequencial('vendas', 'VD-');
}

function replaceBicicletaMedia(bicicletaId, tipo, file) {
  if (!file || !file.data || file.data.length === 0) return;
  const saved = saveUploadedFile('bicicleta', bicicletaId, file);
  if (!saved) return;
  const existing = db.prepare('SELECT * FROM bicicleta_midias WHERE bicicleta_id = ? AND tipo = ?').get(bicicletaId, tipo);
  if (existing) {
    deleteUploadedFile(existing.caminho_arquivo);
    db.prepare('DELETE FROM bicicleta_midias WHERE id = ?').run(existing.id);
  }
  db.prepare(
    'INSERT INTO bicicleta_midias (bicicleta_id, tipo, tipo_arquivo, nome_arquivo, caminho_arquivo) VALUES (?, ?, ?, ?, ?)'
  ).run(bicicletaId, tipo, saved.tipo_arquivo, saved.nome_arquivo, saved.caminho_arquivo);
}

// Salva/troca/remove a foto de um produto (peça). Uma foto por produto.
function salvarFotoPeca(pecaId, files, body) {
  const peca = db.prepare('SELECT foto_caminho FROM pecas WHERE id = ?').get(pecaId);
  const fotoAtual = peca ? peca.foto_caminho : null;
  if (body && body.remover_foto === '1' && fotoAtual) {
    deleteUploadedFile(fotoAtual);
    db.prepare('UPDATE pecas SET foto_caminho = NULL WHERE id = ?').run(pecaId);
  }
  const fotoFile = (files || []).find((f) => f.fieldName === 'foto' && f.data && f.data.length > 0);
  if (fotoFile) {
    const saved = saveUploadedFile('peca', pecaId, fotoFile);
    if (saved) {
      if (fotoAtual) deleteUploadedFile(fotoAtual);
      db.prepare('UPDATE pecas SET foto_caminho = ? WHERE id = ?').run(saved.caminho_arquivo, pecaId);
    }
  }
}

function buildOsEmailContent(os, clienteNome, tipo) {
  const checklist = os.checklist_json ? JSON.parse(os.checklist_json) : [];
  const checklistHtml = checklist
    .map(
      (c) =>
        `<li>${escapeHtml(c.item)}: <strong>${c.status === 'ok' ? 'OK' : 'Atenção'}</strong>${
          c.observacao ? ' — ' + escapeHtml(c.observacao) : ''
        }</li>`
    )
    .join('');
  const total = totalValor(os);
  const intro =
    tipo === 'finalizado'
      ? `Olá ${escapeHtml(clienteNome)}, seu veículo já está pronto! Segue o resumo do serviço realizado na O.S. ${escapeHtml(os.numero)}.`
      : `Olá ${escapeHtml(clienteNome)}, segue o resumo da Ordem de Serviço ${escapeHtml(os.numero)}.`;
  const subject =
    tipo === 'finalizado'
      ? `Seu veículo está pronto! - O.S. ${os.numero} - Golden SaaS`
      : `Resumo da O.S. ${os.numero} - Golden SaaS`;

  const html = `
    <div style="font-family:Arial,sans-serif;color:#222;max-width:600px;">
      <h2 style="color:#8a6d1f;margin-bottom:4px;">Golden SaaS</h2>
      <p>${intro}</p>
      <p><strong>Veículo:</strong> ${escapeHtml(os.marca || '')} ${escapeHtml(os.modelo)}</p>
      <p><strong>Status:</strong> ${STATUS_LABELS[os.status] || os.status}</p>
      ${os.problema_relatado ? `<p><strong>Problema relatado:</strong> ${escapeHtml(os.problema_relatado)}</p>` : ''}
      <h3 style="margin-bottom:4px;">Checklist de entrada</h3>
      <ul>${checklistHtml || '<li>Nenhum item registrado.</li>'}</ul>
      <h3 style="margin-bottom:4px;">Diagnóstico técnico</h3>
      <p>${os.diagnostico ? escapeHtml(os.diagnostico) : 'Não informado.'}</p>
      <h3 style="margin-bottom:4px;">Serviços realizados</h3>
      <p>${os.servicos_realizados ? escapeHtml(os.servicos_realizados) : 'Não informado.'}</p>
      <h3 style="margin-bottom:4px;">Valores</h3>
      <p>
        Produtos: ${formatMoney(os.valor_pecas)}<br>
        Mão de obra: ${formatMoney(os.valor_mao_obra)}<br>
        <strong>Total: ${formatMoney(total)}</strong><br>
        Forma de pagamento: ${formaPagamentoLabel(os)}
      </p>
      <p style="margin-top:24px;color:#888;font-size:12px;">Enviado automaticamente pelo Golden SaaS.</p>
    </div>`;
  const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  return { subject, html, text };
}

// ---------- request handler ----------

const SENHAS_PADRAO = ['golden123', '123456', 'admin', 'senha123'];
const PUBLIC_PATHS = new Set(['/api/crm/lead', '/login', '/licenca', '/catalogo', '/manifest.webmanifest', '/sw.js', '/icon-192.png', '/icon-512.png']);
const pwa = require('./src/assets/pwa');

async function handler(req, res) {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const pathname = url.pathname;
    const method = req.method;

    const session = getSession(req);
    const user = session
      ? {
          id: session.userId,
          name: session.name,
          email: session.email,
          role: session.role,
          nivel_id: session.nivel_id,
          loja_id: session.loja_id,
          pode_ver_outras_lojas: session.pode_ver_outras_lojas,
        }
      : null;

    // Senha padrão/fraca: nada funciona até trocar (só a própria tela de senha e sair).
    if (session && session.trocarSenha && pathname !== '/minha-senha' && pathname !== '/logout') {
      return method === 'GET' ? redirect(res, '/minha-senha') : forbidden(res);
    }

    // O catálogo público e as fotos de produto (pasta peca-*) ficam acessíveis
    // sem login nem licença. Só fotos de produto — comprovantes e contratos não.
    const isFotoProdutoPublica = pathname.startsWith('/uploads/peca-');

    // --- licença (trava por período, só quando LICENSE_ENABLED=1) ---
    if (licencaAtivada()) {
      const liberaSempre = pathname === '/licenca' || pathname === '/logout' || isFotoProdutoPublica || PUBLIC_PATHS.has(pathname);
      if (!licencaValida() && !liberaSempre) {
        return redirect(res, '/licenca');
      }
      if (user && licencaValida()) {
        const dias = diasRestantesLicenca();
        if (dias <= 7) {
          user.licencaAviso = {
            critico: dias <= 3,
            texto:
              dias <= 0
                ? 'Seu período de uso vence hoje. Contate o fornecedor para renovar.'
                : 'Seu período de uso vence em ' + dias + (dias === 1 ? ' dia' : ' dias') + '. Contate o fornecedor para renovar.',
          };
        }
      }
    }

    // --- auth gate ---
    // /contratos/assinar/... é a página pública que o CLIENTE abre pelo link
    // (e-mail/WhatsApp), sem estar logado no sistema.
    const isContratoPublico = pathname.startsWith('/contratos/assinar/');
    const isConvitePublico = pathname.startsWith('/convite/');
    if (!PUBLIC_PATHS.has(pathname) && !isContratoPublico && !isConvitePublico && !isFotoProdutoPublica && !user) {
      return redirect(res, '/login');
    }

    // --- module gate ---
    // Cada nível de permissão liga/desliga o acesso a cada módulo (tela
    // "Níveis de permissão"). Antes, esse checkbox só era respeitado pelas
    // rotas de Configurações (Lojas/Usuários/Níveis/Auditoria/Backup/
    // Fornecedores/Tipos de Serviço); as demais telas eram acessíveis via
    // URL direta independente do que estivesse marcado. Este bloco fecha
    // essa brecha mapeando cada prefixo de rota pro módulo correspondente
    // e checando userCanAccessModulo antes de despachar pra rota.
    const PREFIXO_MODULO = [
      ['/clientes', 'clientes'],
      ['/bicicletas', 'bicicletas'],
      ['/os', 'os'],
      ['/garantias', 'os'],
      ['/servicos', 'os'],
      ['/orcamentos', 'vendas'],
      ['/consulta-preco', 'vendas'],
      ['/vendas', 'vendas'],
      ['/transferencias', 'estoque'],
      ['/etiquetas', 'estoque'],
      ['/estoque', 'estoque'],
      ['/fornecedores', 'estoque'],
      ['/transportadoras', 'estoque'],
      ['/contas-pagar', 'financeiro'],
      ['/contas-receber', 'financeiro'],
      ['/financeiro', 'financeiro'],
      ['/caixa', 'caixa'],
      ['/crm', 'crm'],
      ['/frota', 'locacao'],
      ['/locacao', 'locacao'],
      ['/parcelas', 'locacao'],
    ];
    if (user && !isContratoPublico) {
      if (pathname === '/' && !userCanAccessModulo(user, 'painel')) {
        return forbidden(res);
      }
      for (const [prefixo, modulo] of PREFIXO_MODULO) {
        if (pathname.startsWith(prefixo) && !userCanAccessModulo(user, modulo)) {
          return forbidden(res);
        }
      }
    }

    // Modo "só CRM": qualquer tela fora do CRM/clientes/administração volta para o CRM.
    if (user && somenteCrm()) {
      const PERMITIDO = ['/crm', '/clientes', '/usuarios', '/niveis', '/auditoria', '/backup', '/logout', '/licenca', '/convite', '/minha-senha', '/minhas-comissoes', '/comissoes', '/uploads', '/manifest.webmanifest', '/sw.js', '/icon-'];
      if (pathname === '/' || !PERMITIDO.some((p) => pathname.startsWith(p))) {
        return method === 'GET' ? redirect(res, '/crm') : forbidden(res);
      }
    }

    // Entrada de leads externos no CRM (Zapier, site, Lead Ads) — lê o corpo cru.
    if (pathname === '/api/crm/lead') return handleCrmWebhook(req, res, url, send);

    let body = {};
    let files = [];
    if (method === 'POST') {
      const contentType = req.headers['content-type'] || '';
      if (contentType.startsWith('multipart/form-data')) {
        const boundary = getBoundary(contentType);
        if (boundary) {
          let raw;
          try {
            raw = await readRawBody(req, MAX_REQUEST_BYTES);
          } catch (err) {
            if (err.message === 'ARQUIVO_MUITO_GRANDE') {
              return send(res, 413, '<h1>Arquivo(s) muito grande(s)</h1><p>O total enviado passou do limite (80MB). Tente enviar menos arquivos por vez.</p><a href="javascript:history.back()">Voltar</a>');
            }
            throw err;
          }
          const parsed = parseMultipart(raw, boundary);
          body = parsed.fields;
          files = parsed.files;
        }
      } else {
        const raw = await readBody(req);
        body = parseFormBody(raw);
      }
    }

    // CSRF check for all authenticated POSTs
    if (method === 'POST' && user) {
      if (!body.csrf || body.csrf !== session.csrfToken) {
        return send(res, 403, '<h1>403 - Token de segurança inválido. Volte e tente novamente.</h1><a href="/">Voltar</a>');
      }
    }

    // ---------------- PWA (app instalável) ----------------
    if (pathname === '/manifest.webmanifest' && method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'public, max-age=86400' });
      res.end(pwa.MANIFEST);
      return;
    }
    if (pathname === '/sw.js' && method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(pwa.SERVICE_WORKER);
      return;
    }
    if (pathname === '/icon-192.png' && method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=604800' });
      res.end(pwa.ICON_192);
      return;
    }
    if (pathname === '/icon-512.png' && method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=604800' });
      res.end(pwa.ICON_512);
      return;
    }

    // ---------------- PUBLIC ROUTES ----------------
    if (pathname === '/login' && method === 'GET') {
      if (user) return redirect(res, '/');
      return send(res, 200, loginPage({}));
    }

    if (pathname === '/login' && method === 'POST') {
      const { email, password } = body;
      const emailNorm = (email || '').trim().toLowerCase();
      const found = verifyPassword(emailNorm, password || '');
      db.prepare('INSERT INTO login_audit (email_tentativo, user_id, sucesso, ip) VALUES (?, ?, ?, ?)').run(
        emailNorm, found ? found.id : null, found ? 1 : 0, clientIp(req)
      );
      if (!found) {
        return send(res, 200, loginPage({ error: 'E-mail ou senha inválidos.', email }));
      }
      // Senha padrão de fábrica (golden123) ou fraca: entra, mas é obrigado a trocar antes de usar o sistema.
      const senhaFraca = SENHAS_PADRAO.includes(String(password || '')) || String(password || '').length < 6;
      const sessionId = createSession(found, { trocarSenha: senhaFraca });
      setSessionCookie(res, sessionId);
      return redirect(res, senhaFraca ? '/minha-senha' : '/');
    }

    if (pathname === '/minha-senha' && method === 'GET') {
      if (!user) return redirect(res, '/login');
      return send(res, 200, minhaSenhaPage({ user, flash: takeFlash(session.sessionId), csrfToken: session.csrfToken, obrigatoria: session.trocarSenha }));
    }
    if (pathname === '/minha-senha' && method === 'POST') {
      if (!user) return redirect(res, '/login');
      if (!body.csrf || body.csrf !== session.csrfToken) return forbidden(res);
      const atual = String(body.senha_atual || '');
      const nova = String(body.senha_nova || '');
      const nova2 = String(body.senha_nova2 || '');
      const erroSenha = (msg) => {
        setFlash(session.sessionId, 'error', msg);
        return redirect(res, '/minha-senha');
      };
      if (!verifyPassword(user.email, atual)) return erroSenha('Senha atual incorreta.');
      if (nova.length < 8) return erroSenha('A nova senha precisa ter pelo menos 8 caracteres.');
      if (nova !== nova2) return erroSenha('As duas senhas novas não conferem.');
      if (nova === atual) return erroSenha('A nova senha precisa ser diferente da atual.');
      if (SENHAS_PADRAO.includes(nova)) return erroSenha('Essa senha é conhecida demais. Escolha outra.');
      const salt = crypto.randomBytes(16).toString('hex');
      db.prepare('UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?').run(hashPassword(nova, salt), salt, user.id);
      setTrocarSenha(session.sessionId, false);
      destroyOtherSessions(user.id, session.sessionId);
      setFlash(session.sessionId, 'success', 'Senha trocada. Os outros aparelhos logados com seu usuário foram desconectados.');
      return redirect(res, '/');
    }

    if (pathname === '/logout' && method === 'POST') {
      if (session) destroySession(session.sessionId);
      clearSessionCookie(res);
      return redirect(res, '/login');
    }

    if (pathname === '/licenca' && method === 'GET') {
      const valida = licencaAtivada() ? licencaValida() : true;
      return send(res, 200, licencaPage({ valida, dias: diasRestantesLicenca(), ate: getLicencaAte(), erro: null, logado: !!user, csrfToken: session ? session.csrfToken : '' }));
    }

    if (pathname === '/licenca' && method === 'POST') {
      const iso = validarCodigoLicenca(body.codigo);
      const render = (erro) =>
        send(res, 200, licencaPage({ valida: licencaAtivada() ? licencaValida() : true, dias: diasRestantesLicenca(), ate: getLicencaAte(), erro, logado: !!user, csrfToken: session ? session.csrfToken : '' }));
      if (!iso) return render('Código inválido. Confira o código com o fornecedor.');
      if (iso < hojeISO()) return render('Esse código é de uma data que já passou. Peça um código novo ao fornecedor.');
      setLicencaAte(iso, 'ativo');
      return redirect(res, user ? '/' : '/login');
    }

    // ---------------- ARQUIVOS ENVIADOS ----------------
    let m;
    // ---------------- CONVITE DE ACESSO (público, funcionário cria a senha) ----------------
    if ((m = matchRoute('/convite/:token', pathname)) && method === 'GET') {
      const convite = db.prepare('SELECT * FROM convites_acesso WHERE token = ?').get(m.token);
      if (!convite || convite.usado_em || convite.expira_em <= new Date().toISOString().slice(0, 19).replace('T', ' ')) {
        return send(res, 410, convitePage({ nome: '', email: '', token: m.token, erro: 'Este convite não é válido ou já expirou. Peça um novo para a empresa.' }));
      }
      const func = convite.funcionario_id ? db.prepare('SELECT nome FROM funcionarios WHERE id = ?').get(convite.funcionario_id) : null;
      return send(res, 200, convitePage({ nome: func ? func.nome : '', email: convite.email, token: m.token }));
    }

    if ((m = matchRoute('/convite/:token', pathname)) && method === 'POST') {
      const convite = db.prepare('SELECT * FROM convites_acesso WHERE token = ?').get(m.token);
      const func = convite && convite.funcionario_id ? db.prepare('SELECT * FROM funcionarios WHERE id = ?').get(convite.funcionario_id) : null;
      const nome = func ? func.nome : '';
      const render = (erro) => send(res, 400, convitePage({ nome, email: (body.email || convite && convite.email) || '', token: m.token, erro }));
      if (!convite || convite.usado_em || convite.expira_em <= new Date().toISOString().slice(0, 19).replace('T', ' ')) {
        return send(res, 410, convitePage({ nome, email: '', token: m.token, erro: 'Este convite não é válido ou já expirou.' }));
      }
      const email = (body.email || '').trim().toLowerCase();
      const senha = body.senha || '';
      const senha2 = body.senha2 || '';
      if (email !== (convite.email || '').trim().toLowerCase()) return render('Confirme o mesmo e-mail que recebeu o convite.');
      if (senha.length < 6) return render('A senha precisa ter pelo menos 6 caracteres.');
      if (senha !== senha2) return render('As senhas não conferem.');
      if (db.prepare('SELECT id FROM users WHERE lower(email) = ?').get(email)) {
        return render('Já existe um usuário com este e-mail. Fale com a empresa.');
      }
      const salt = crypto.randomBytes(16).toString('hex');
      const hash = hashPassword(senha, salt);
      const nomeUser = func ? func.nome : email;
      const infoUser = db.prepare(
        'INSERT INTO users (name, email, password_hash, password_salt, nivel_id, loja_id, pode_ver_outras_lojas, ativo) VALUES (?, ?, ?, ?, ?, ?, 0, 1)'
      ).run(nomeUser, email, hash, salt, convite.nivel_id || null, convite.loja_id || null);
      if (func) db.prepare('UPDATE funcionarios SET user_id = ? WHERE id = ?').run(infoUser.lastInsertRowid, func.id);
      db.prepare("UPDATE convites_acesso SET usado_em = datetime('now') WHERE id = ?").run(convite.id);
      return send(res, 200, loginPage({ sucesso: 'Acesso criado com sucesso! Agora é só entrar com seu e-mail e a senha que você escolheu.', email }));
    }

    if ((m = matchRoute('/uploads/:folder/:filename', pathname)) && method === 'GET') {
      const fullPath = resolveUploadPath(`${m.folder}/${m.filename}`);
      if (!fullPath || !fs.existsSync(fullPath)) return notFound(res);
      res.writeHead(200, { 'Content-Type': mimeForPath(fullPath) });
      fs.createReadStream(fullPath).pipe(res);
      return;
    }

    // ---------------- DASHBOARD ----------------
    if (pathname === '/' && method === 'GET') {
      const counts = {
        orcamento: db.prepare("SELECT COUNT(*) c FROM ordens_servico WHERE status='orcamento' AND ativo=1").get().c,
        execucao: db.prepare("SELECT COUNT(*) c FROM ordens_servico WHERE status='execucao' AND ativo=1").get().c,
        concluida: db.prepare("SELECT COUNT(*) c FROM ordens_servico WHERE status='concluida' AND ativo=1").get().c,
        clientes: db.prepare('SELECT COUNT(*) c FROM clientes').get().c,
        bicicletas: db.prepare('SELECT COUNT(*) c FROM bicicletas').get().c,
      };
      const recentOS = db
        .prepare(
          `SELECT os.*, c.nome as cliente_nome, b.marca, b.modelo
           FROM ordens_servico os
           JOIN clientes c ON c.id = os.cliente_id
           JOIN bicicletas b ON b.id = os.bicicleta_id
           WHERE os.ativo = 1
           ORDER BY os.created_at DESC LIMIT 8`
        )
        .all();
      const lowBatteryBikes = db
        .prepare(
          `SELECT bi.*, c.nome as cliente_nome
           FROM bicicletas bi JOIN clientes c ON c.id = bi.cliente_id
           WHERE bi.bateria_soh_percent IS NOT NULL AND bi.bateria_soh_percent < 90
           ORDER BY bi.bateria_soh_percent ASC LIMIT 8`
        )
        .all();
      const pecasBaixoEstoque = db
        .prepare('SELECT * FROM pecas WHERE quantidade <= estoque_minimo ORDER BY quantidade ASC LIMIT 10')
        .all();
      return send(res, 200, dashboardPage({ user, flash: takeFlash(session.sessionId), counts, recentOS, lowBatteryBikes, pecasBaixoEstoque, podeAlterar: podeAlterarExcluir(user), podeCriarOS: userCanAccessModulo(user, 'os') }));
    }

    // ---------------- CLIENTES ----------------
    if (pathname === '/clientes' && method === 'GET') {
      const qCli = (url.searchParams.get('q') || '').trim();
      const baseCli = `SELECT c.*, (SELECT COUNT(*) FROM bicicletas b WHERE b.cliente_id = c.id) as total_bicicletas FROM clientes c`;
      const clientes = qCli
        ? db.prepare(`${baseCli} WHERE c.nome LIKE ? OR c.telefone LIKE ? OR c.cpf_cnpj LIKE ? OR c.email LIKE ? ORDER BY c.nome ASC`).all(`%${qCli}%`, `%${qCli}%`, `%${qCli}%`, `%${qCli}%`)
        : db.prepare(`${baseCli} ORDER BY c.created_at DESC`).all();
      return send(res, 200, clientesListPage({ user, flash: takeFlash(session.sessionId), clientes, q: qCli }));
    }

    if (pathname === '/clientes/exportar' && method === 'GET') {
      const clientes = db.prepare('SELECT * FROM clientes ORDER BY nome ASC').all();
      const rows = clientes.map((c) => [
        c.nome, c.cpf_cnpj || '', c.telefone || '', c.email || '',
        [c.logradouro, c.numero, c.bairro].filter(Boolean).join(', ') || c.endereco || '',
        c.municipio || '', c.uf || '', c.observacoes || '',
      ]);
      return enviarCsv(res, `clientes-${dataArquivo()}.csv`,
        ['Nome', 'CPF/CNPJ', 'Telefone', 'E-mail', 'Endereço', 'Município', 'UF', 'Observações'], rows);
    }

    if (pathname === '/clientes/novo' && method === 'GET') {
      return send(res, 200, clienteFormPage({ user, flash: takeFlash(session.sessionId), cliente: null, csrfToken: session.csrfToken, camposExtras: getCamposExtras('cliente'), valores: {} }));
    }

    if (pathname === '/clientes/criar-rapido' && method === 'POST') {
      const nomeRapido = (body.nome || '').trim();
      if (!nomeRapido) {
        return send(res, 400, JSON.stringify({ ok: false, error: 'Nome é obrigatório.' }), { 'Content-Type': 'application/json; charset=utf-8' });
      }
      const infoRapido = db.prepare('INSERT INTO clientes (nome, telefone) VALUES (?, ?)').run(nomeRapido, (body.telefone || '').trim() || null);
      return send(res, 200, JSON.stringify({ ok: true, id: infoRapido.lastInsertRowid, nome: nomeRapido }), { 'Content-Type': 'application/json; charset=utf-8' });
    }

    if (pathname === '/clientes' && method === 'POST') {
      if (!body.nome || !body.nome.trim()) {
        return send(res, 400, clienteFormPage({ user, flash: { type: 'error', message: 'Nome é obrigatório.' }, cliente: body, csrfToken: session.csrfToken, camposExtras: getCamposExtras('cliente'), valores: valoresDoBody(body) }));
      }
      const dupCpf = clienteComMesmoCpf(body.cpf_cnpj, 0);
      if (dupCpf) {
        return send(res, 400, clienteFormPage({ user, flash: { type: 'error', message: `Já existe cliente com esse CPF/CNPJ: ${dupCpf.nome} (#${dupCpf.id}).` }, cliente: body, csrfToken: session.csrfToken, camposExtras: getCamposExtras('cliente'), valores: valoresDoBody(body) }));
      }
      const info = db
        .prepare(
          `INSERT INTO clientes
             (nome, telefone, email, endereco, observacoes,
              cpf_cnpj, ie, cep, logradouro, numero, complemento, bairro, municipio, codigo_municipio, uf)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          body.nome.trim(), body.telefone || '', body.email || '', body.endereco || '', body.observacoes || '',
          (body.cpf_cnpj || '').trim() || null, (body.ie || '').trim() || null, (body.cep || '').trim() || null,
          (body.logradouro || '').trim() || null, (body.numero || '').trim() || null, (body.complemento || '').trim() || null,
          (body.bairro || '').trim() || null, (body.municipio || '').trim() || null, (body.codigo_municipio || '').trim() || null,
          (body.uf || '').trim().toUpperCase() || null
        );
      salvarDocsCliente(info.lastInsertRowid, body);
      salvarValoresCliente(info.lastInsertRowid, body);
      setFlash(session.sessionId, 'success', 'Cliente cadastrado com sucesso.');
      return redirect(res, `/clientes/${info.lastInsertRowid}`);
    }

    if ((m = matchRoute('/clientes/:id/editar', pathname)) && method === 'GET') {
      const cliente = db.prepare('SELECT * FROM clientes WHERE id = ?').get(m.id);
      if (!cliente) return notFound(res);
      return send(res, 200, clienteFormPage({ user, flash: takeFlash(session.sessionId), cliente, csrfToken: session.csrfToken, camposExtras: getCamposExtras('cliente'), valores: getValoresCliente(cliente.id) }));
    }

    if ((m = matchRoute('/clientes/:id/excluir', pathname)) && method === 'POST') {
      // Excluir cliente apagava em cascata vendas, O.S., orçamentos, contratos
      // e veículos, e deixava locações sem dono. Só exclui cliente sem histórico.
      const conta = (sql) => db.prepare(sql).get(m.id).c;
      const vinculos = [
        [conta('SELECT COUNT(*) c FROM vendas WHERE cliente_id = ?'), 'venda(s)'],
        [conta('SELECT COUNT(*) c FROM ordens_servico WHERE cliente_id = ?'), 'O.S.'],
        [conta('SELECT COUNT(*) c FROM orcamentos WHERE cliente_id = ?'), 'orçamento(s)'],
        [conta('SELECT COUNT(*) c FROM contratos WHERE cliente_id = ?'), 'contrato(s)'],
        [conta('SELECT COUNT(*) c FROM locacoes WHERE cliente_id = ?'), 'locação(ões)'],
        [conta('SELECT COUNT(*) c FROM contas_receber WHERE cliente_id = ?'), 'conta(s) a receber'],
      ].filter(([n]) => n > 0).map(([n, nome]) => `${n} ${nome}`);
      if (vinculos.length) {
        setFlash(session.sessionId, 'error', `Este cliente não pode ser excluído: tem ${vinculos.join(', ')}. Vendas só podem ser canceladas.`);
        return redirect(res, `/clientes/${m.id}`);
      }
      db.prepare('DELETE FROM clientes WHERE id = ?').run(m.id);
      setFlash(session.sessionId, 'success', 'Cliente excluído.');
      return redirect(res, '/clientes');
    }

    if ((m = matchRoute('/clientes/:id', pathname)) && method === 'POST') {
      const cliente = db.prepare('SELECT * FROM clientes WHERE id = ?').get(m.id);
      if (!cliente) return notFound(res);
      if (!body.nome || !body.nome.trim()) {
        return send(res, 400, clienteFormPage({ user, flash: { type: 'error', message: 'Nome é obrigatório.' }, cliente: { ...cliente, ...body }, csrfToken: session.csrfToken, camposExtras: getCamposExtras('cliente'), valores: valoresDoBody(body) }));
      }
      const dupCpf2 = clienteComMesmoCpf(body.cpf_cnpj, cliente.id);
      if (dupCpf2) {
        return send(res, 400, clienteFormPage({ user, flash: { type: 'error', message: `Já existe cliente com esse CPF/CNPJ: ${dupCpf2.nome} (#${dupCpf2.id}).` }, cliente: { ...cliente, ...body }, csrfToken: session.csrfToken, camposExtras: getCamposExtras('cliente'), valores: valoresDoBody(body) }));
      }
      db.prepare(
        `UPDATE clientes SET
           nome=?, telefone=?, email=?, endereco=?, observacoes=?,
           cpf_cnpj=?, ie=?, cep=?, logradouro=?, numero=?, complemento=?, bairro=?, municipio=?, codigo_municipio=?, uf=?
         WHERE id=?`
      ).run(
        body.nome.trim(), body.telefone || '', body.email || '', body.endereco || '', body.observacoes || '',
        (body.cpf_cnpj || '').trim() || null, (body.ie || '').trim() || null, (body.cep || '').trim() || null,
        (body.logradouro || '').trim() || null, (body.numero || '').trim() || null, (body.complemento || '').trim() || null,
        (body.bairro || '').trim() || null, (body.municipio || '').trim() || null, (body.codigo_municipio || '').trim() || null,
        (body.uf || '').trim().toUpperCase() || null, m.id
      );
      salvarDocsCliente(m.id, body);
      salvarValoresCliente(m.id, body);
      setFlash(session.sessionId, 'success', 'Cliente atualizado.');
      return redirect(res, `/clientes/${m.id}`);
    }

    if ((m = matchRoute('/clientes/:id', pathname)) && method === 'GET') {
      const cliente = db.prepare('SELECT * FROM clientes WHERE id = ?').get(m.id);
      if (!cliente) return notFound(res);
      const bicicletas = db.prepare('SELECT * FROM bicicletas WHERE cliente_id = ? ORDER BY created_at DESC').all(m.id);
      const ordensServico = db.prepare('SELECT * FROM ordens_servico WHERE cliente_id = ? ORDER BY created_at DESC').all(m.id);
      return send(res, 200, clienteShowPage({ user, flash: takeFlash(session.sessionId), cliente, bicicletas, ordensServico, csrfToken: session.csrfToken }));
    }

    // ---------------- BICICLETAS ----------------
    if (pathname === '/bicicletas' && method === 'GET') {
      const bicicletas = db
        .prepare(
          `SELECT b.*, c.nome as cliente_nome FROM bicicletas b JOIN clientes c ON c.id = b.cliente_id ORDER BY b.created_at DESC`
        )
        .all();
      return send(res, 200, bicicletasListPage({ user, flash: takeFlash(session.sessionId), bicicletas }));
    }

    if (pathname === '/bicicletas/novo' && method === 'GET') {
      const clientes = db.prepare('SELECT * FROM clientes ORDER BY nome ASC').all();
      if (!clientes.length) {
        setFlash(session.sessionId, 'error', 'Cadastre um cliente antes de adicionar um veículo.');
        return redirect(res, '/clientes/novo');
      }
      return send(
        res,
        200,
        bicicletaFormPage({ user, flash: takeFlash(session.sessionId), bicicleta: null, clientes, defaultClienteId: url.searchParams.get('cliente_id'), csrfToken: session.csrfToken, midias: [] })
      );
    }

    if (pathname === '/bicicletas' && method === 'POST') {
      const clientes = db.prepare('SELECT * FROM clientes ORDER BY nome ASC').all();
      const tipoVeiculo = body.tipo_veiculo === 'moto' ? 'moto' : 'bicicleta';
      const fotoChassiFile = files.find((f) => f.fieldName === 'foto_chassi' && f.data && f.data.length > 0);
      const fotoBateriaFile = files.find((f) => f.fieldName === 'foto_bateria_serial' && f.data && f.data.length > 0);

      if (!body.cliente_id || !body.modelo || !body.modelo.trim()) {
        return send(res, 400, bicicletaFormPage({ user, flash: { type: 'error', message: 'Cliente e modelo são obrigatórios.' }, bicicleta: { ...body, tipo_veiculo: tipoVeiculo }, clientes, defaultClienteId: body.cliente_id, csrfToken: session.csrfToken, midias: [] }));
      }
      if (tipoVeiculo === 'moto' && (!fotoChassiFile || !fotoBateriaFile)) {
        return send(res, 400, bicicletaFormPage({ user, flash: { type: 'error', message: 'Para motos elétricas é obrigatório anexar a foto do chassi e a foto do número de série da bateria.' }, bicicleta: { ...body, tipo_veiculo: tipoVeiculo }, clientes, defaultClienteId: body.cliente_id, csrfToken: session.csrfToken, midias: [] }));
      }

      const info = db
        .prepare(
          `INSERT INTO bicicletas (cliente_id, tipo_veiculo, marca, modelo, cor, motor_serial, controladora_serial, bateria_serial, chassi_numero, bateria_soh_percent, bateria_ciclos_carga, km_estimado, observacoes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          body.cliente_id, tipoVeiculo, body.marca || '', body.modelo.trim(), body.cor || '',
          body.motor_serial || '', body.controladora_serial || '', body.bateria_serial || '', body.chassi_numero || '',
          toIntOrNull(body.bateria_soh_percent), toIntOrNull(body.bateria_ciclos_carga), toIntOrNull(body.km_estimado),
          body.observacoes || ''
        );
      const newId = info.lastInsertRowid;
      if (fotoChassiFile) replaceBicicletaMedia(newId, 'chassi', fotoChassiFile);
      if (fotoBateriaFile) replaceBicicletaMedia(newId, 'bateria_serial', fotoBateriaFile);

      setFlash(session.sessionId, 'success', 'Veículo cadastrado com sucesso.');
      return redirect(res, `/bicicletas/${newId}`);
    }

    if ((m = matchRoute('/bicicletas/:id/editar', pathname)) && method === 'GET') {
      const bicicleta = db.prepare('SELECT * FROM bicicletas WHERE id = ?').get(m.id);
      if (!bicicleta) return notFound(res);
      const clientes = db.prepare('SELECT * FROM clientes ORDER BY nome ASC').all();
      const midias = db.prepare('SELECT * FROM bicicleta_midias WHERE bicicleta_id = ?').all(m.id);
      return send(res, 200, bicicletaFormPage({ user, flash: takeFlash(session.sessionId), bicicleta, clientes, csrfToken: session.csrfToken, midias }));
    }

    if ((m = matchRoute('/bicicletas/:id/excluir', pathname)) && method === 'POST') {
      db.prepare('DELETE FROM bicicletas WHERE id = ?').run(m.id);
      setFlash(session.sessionId, 'success', 'Veículo excluído.');
      return redirect(res, '/bicicletas');
    }

    if ((m = matchRoute('/bicicletas/:id', pathname)) && method === 'POST') {
      const bicicleta = db.prepare('SELECT * FROM bicicletas WHERE id = ?').get(m.id);
      if (!bicicleta) return notFound(res);
      const clientes = db.prepare('SELECT * FROM clientes ORDER BY nome ASC').all();
      const midiasExistentes = db.prepare('SELECT * FROM bicicleta_midias WHERE bicicleta_id = ?').all(m.id);
      const tipoVeiculo = body.tipo_veiculo === 'moto' ? 'moto' : 'bicicleta';
      const fotoChassiFile = files.find((f) => f.fieldName === 'foto_chassi' && f.data && f.data.length > 0);
      const fotoBateriaFile = files.find((f) => f.fieldName === 'foto_bateria_serial' && f.data && f.data.length > 0);
      const jaTemChassi = midiasExistentes.some((mm) => mm.tipo === 'chassi');
      const jaTemBateria = midiasExistentes.some((mm) => mm.tipo === 'bateria_serial');

      if (!body.cliente_id || !body.modelo || !body.modelo.trim()) {
        return send(res, 400, bicicletaFormPage({ user, flash: { type: 'error', message: 'Cliente e modelo são obrigatórios.' }, bicicleta: { ...bicicleta, ...body, tipo_veiculo: tipoVeiculo }, clientes, csrfToken: session.csrfToken, midias: midiasExistentes }));
      }
      if (tipoVeiculo === 'moto' && ((!fotoChassiFile && !jaTemChassi) || (!fotoBateriaFile && !jaTemBateria))) {
        return send(res, 400, bicicletaFormPage({ user, flash: { type: 'error', message: 'Para motos elétricas é obrigatório anexar a foto do chassi e a foto do número de série da bateria.' }, bicicleta: { ...bicicleta, ...body, tipo_veiculo: tipoVeiculo }, clientes, csrfToken: session.csrfToken, midias: midiasExistentes }));
      }

      db.prepare(
        `UPDATE bicicletas SET cliente_id=?, tipo_veiculo=?, marca=?, modelo=?, cor=?, motor_serial=?, controladora_serial=?, bateria_serial=?, chassi_numero=?, bateria_soh_percent=?, bateria_ciclos_carga=?, km_estimado=?, observacoes=? WHERE id=?`
      ).run(
        body.cliente_id, tipoVeiculo, body.marca || '', body.modelo.trim(), body.cor || '',
        body.motor_serial || '', body.controladora_serial || '', body.bateria_serial || '', body.chassi_numero || '',
        toIntOrNull(body.bateria_soh_percent), toIntOrNull(body.bateria_ciclos_carga), toIntOrNull(body.km_estimado),
        body.observacoes || '', m.id
      );
      if (fotoChassiFile) replaceBicicletaMedia(m.id, 'chassi', fotoChassiFile);
      if (fotoBateriaFile) replaceBicicletaMedia(m.id, 'bateria_serial', fotoBateriaFile);

      setFlash(session.sessionId, 'success', 'Veículo atualizado.');
      return redirect(res, `/bicicletas/${m.id}`);
    }

    if ((m = matchRoute('/bicicletas/:id', pathname)) && method === 'GET') {
      const bicicleta = db
        .prepare(`SELECT b.*, c.nome as cliente_nome FROM bicicletas b JOIN clientes c ON c.id = b.cliente_id WHERE b.id = ?`)
        .get(m.id);
      if (!bicicleta) return notFound(res);
      const ordensServico = db.prepare('SELECT * FROM ordens_servico WHERE bicicleta_id = ? ORDER BY created_at DESC').all(m.id);
      const midias = db.prepare('SELECT * FROM bicicleta_midias WHERE bicicleta_id = ?').all(m.id);
      return send(res, 200, bicicletaShowPage({ user, flash: takeFlash(session.sessionId), bicicleta, ordensServico, midias, csrfToken: session.csrfToken, podeAlterar: podeAlterarExcluir(user), podeCriarOS: userCanAccessModulo(user, 'os') }));
    }

    // ---------------- ESTOQUE ----------------
    if (pathname === '/estoque' && method === 'GET') {
      const todasLojas = db.prepare('SELECT * FROM lojas WHERE ativo = 1 ORDER BY nome ASC').all();
      const lojasVisiveis = todasLojas.filter((l) => canSeeLoja(user, l.id));
      const lojaFiltroId = url.searchParams.get('loja_id') || '';

      const PECAS_SELECT = 'SELECT p.*, l.nome as loja_nome, f.nome as fornecedor_nome FROM pecas p LEFT JOIN lojas l ON l.id = p.loja_id LEFT JOIN fornecedores f ON f.id = p.fornecedor_id';
      let pecas;
      if (lojaFiltroId) {
        pecas = canSeeLoja(user, lojaFiltroId)
          ? db.prepare(`${PECAS_SELECT} WHERE p.loja_id = ? ORDER BY p.nome ASC`).all(lojaFiltroId)
          : [];
      } else if (canSeeAllLojas(user)) {
        pecas = db.prepare(`${PECAS_SELECT} ORDER BY p.nome ASC`).all();
      } else {
        const idsVisiveis = lojasVisiveis.map((l) => l.id);
        if (idsVisiveis.length) {
          const placeholders = idsVisiveis.map(() => '?').join(',');
          pecas = db.prepare(`${PECAS_SELECT} WHERE p.loja_id IN (${placeholders}) ORDER BY p.nome ASC`).all(...idsVisiveis);
        } else {
          pecas = [];
        }
      }
      const getCoresPeca = db.prepare('SELECT id, cor, quantidade FROM peca_cores WHERE peca_id = ? ORDER BY cor ASC');
      const podeAlt = podeAlterarExcluir(user);
      pecas.forEach((p) => {
        p.__podeEditar = canEditLoja(user, p.loja_id) && podeAlt;
        p.cores = getCoresPeca.all(p.id);
      });

      return send(res, 200, pecasListPage({
        user,
        flash: takeFlash(session.sessionId),
        pecas,
        csrfToken: session.csrfToken,
        lojas: lojasVisiveis,
        lojaFiltroId,
        mostrarColunaLoja: lojasVisiveis.length > 1,
        podeAlterar: podeAlt,
        podeGerenciar: hasManagementAccess(user),
      }));
    }

    if (pathname === '/estoque/exportar' && method === 'GET') {
      const sel = 'SELECT p.*, l.nome as loja_nome FROM pecas p LEFT JOIN lojas l ON l.id = p.loja_id';
      const pecasExp = canSeeAllLojas(user)
        ? db.prepare(`${sel} ORDER BY p.nome ASC`).all()
        : db.prepare(`${sel} WHERE p.loja_id = ? ORDER BY p.nome ASC`).all(user.loja_id);
      const num = (v) => (v === null || v === undefined || v === '' ? '' : (Number(v) || 0).toFixed(2).replace('.', ','));
      const rows = pecasExp.map((p) => [
        p.nome, p.categoria || '', p.codigo_barras || '', p.quantidade, p.estoque_minimo,
        num(p.custo_unitario), num(p.preco_venda), num(p.preco_cartao), p.loja_nome || '',
      ]);
      return enviarCsv(res, `produtos-${dataArquivo()}.csv`,
        ['Nome', 'Categoria', 'Código de barras', 'Quantidade', 'Estoque mínimo', 'Custo (R$)', 'Preço à vista (R$)', 'Preço no cartão (R$)', 'Loja'], rows);
    }

    if (pathname === '/estoque/novo' && method === 'GET') {
      if (bloqueiaGerencia(res, user)) return;
      const lojaPropria = user.loja_id ? db.prepare('SELECT * FROM lojas WHERE id = ?').get(user.loja_id) : null;
      const lojas = canSeeAllLojas(user) ? db.prepare('SELECT * FROM lojas WHERE ativo = 1 ORDER BY nome ASC').all() : [];
      const fornecedores = db.prepare('SELECT * FROM fornecedores WHERE ativo = 1 ORDER BY nome ASC').all();
      return send(res, 200, pecaFormPage({
        user,
        flash: takeFlash(session.sessionId),
        peca: null,
        csrfToken: session.csrfToken,
        lojas,
        lojaFixaNome: canSeeAllLojas(user) ? null : (lojaPropria ? lojaPropria.nome : null),
        fornecedores,
        cores: [],
      }));
    }

    if (pathname === '/estoque' && method === 'POST') {
      if (bloqueiaGerencia(res, user)) return;
      const lojaPropria = user.loja_id ? db.prepare('SELECT * FROM lojas WHERE id = ?').get(user.loja_id) : null;
      const lojas = canSeeAllLojas(user) ? db.prepare('SELECT * FROM lojas WHERE ativo = 1 ORDER BY nome ASC').all() : [];
      const fornecedores = db.prepare('SELECT * FROM fornecedores WHERE ativo = 1 ORDER BY nome ASC').all();
      const lojaFixaNome = canSeeAllLojas(user) ? null : (lojaPropria ? lojaPropria.nome : null);
      const lojaIdEscolhida = canSeeAllLojas(user) ? toIntOrNull(body.loja_id) : user.loja_id;
      const fornecedorId = toIntOrNull(body.fornecedor_id);
      const cores = parseCoresFromBody(body);

      if (!body.nome || !body.nome.trim() || !lojaIdEscolhida) {
        return send(res, 400, pecaFormPage({ user, flash: { type: 'error', message: 'Nome do produto e loja são obrigatórios.' }, peca: body, csrfToken: session.csrfToken, lojas, lojaFixaNome, fornecedores, cores }));
      }
      const precoVenda = toFloatOrNull(body.preco_venda) || 0;
      const quantidadeTotal = cores.length ? cores.reduce((sum, c) => sum + c.quantidade, 0) : (toIntOrNull(body.quantidade) || 0);
      const origemPeca = body.origem_mercadoria === '' || body.origem_mercadoria == null ? null : Number(body.origem_mercadoria);
      // Código de barras: usa o informado (ex.: do fabricante) ou gera um EAN-13.
      let codigoBarras = normalizaCodigoBarras(body.codigo_barras);
      if (codigoBarras && db.prepare('SELECT 1 FROM pecas WHERE codigo_barras = ?').get(codigoBarras)) {
        setFlash(session.sessionId, 'error', `Já existe um produto com o código de barras ${codigoBarras}.`);
        return redirect(res, '/estoque/novo');
      }
      if (!codigoBarras) codigoBarras = gerarCodigoBarrasUnico();
      const info = db
        .prepare(
          `INSERT INTO pecas (nome, categoria, numero_serie, quantidade, estoque_minimo, custo_unitario, preco_venda, preco_pix, preco_cartao, observacoes, loja_id, fornecedor_id,
                              ncm, cfop, csosn, origem_mercadoria, unidade_comercial, codigo_barras,
                              motor_serial, controladora_serial, bateria_serial, chassi_numero,
                              ficha_motor, ficha_autonomia, ficha_velocidade, ficha_bateria, ficha_pneu, ficha_peso, ficha_recarga, catalogo_visivel, catalogo_destaque, e_veiculo)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          body.nome.trim(), body.categoria || '', body.numero_serie || '',
          quantidadeTotal, toIntOrNull(body.estoque_minimo) || 0,
          toFloatOrNull(body.custo_unitario), precoVenda, toFloatOrNull(body.preco_pix), toFloatOrNull(body.preco_cartao), body.observacoes || '', lojaIdEscolhida, fornecedorId,
          (body.ncm || '').trim() || null, (body.cfop || '').trim() || null, (body.csosn || '').trim() || null,
          origemPeca, (body.unidade_comercial || '').trim() || null, codigoBarras,
          (body.motor_serial || '').trim() || null, (body.controladora_serial || '').trim() || null, (body.bateria_serial || '').trim() || null, (body.chassi_numero || '').trim() || null,
          (body.ficha_motor || '').trim() || null, (body.ficha_autonomia || '').trim() || null, (body.ficha_velocidade || '').trim() || null, (body.ficha_bateria || '').trim() || null, (body.ficha_pneu || '').trim() || null, (body.ficha_peso || '').trim() || null, (body.ficha_recarga || '').trim() || null, body.catalogo_visivel === '1' ? 1 : 0, (body.catalogo_destaque || '').trim() || null, (body.e_veiculo === '1' ? 1 : 0)
        );
      salvarCoresPeca(info.lastInsertRowid, cores);
      salvarFotoPeca(info.lastInsertRowid, files, body);
      setFlash(session.sessionId, 'success', 'Produto cadastrado no estoque.');
      return redirect(res, `/estoque/${info.lastInsertRowid}/editar`);
    }

    if (pathname === '/estoque/entrada' && method === 'GET') {
      if (bloqueiaGerencia(res, user)) return;
      const lojaPropria = user.loja_id ? db.prepare('SELECT * FROM lojas WHERE id = ?').get(user.loja_id) : null;
      const lojas = canSeeAllLojas(user) ? db.prepare('SELECT * FROM lojas WHERE ativo = 1 ORDER BY nome ASC').all() : [];
      const fornecedores = db.prepare('SELECT * FROM fornecedores WHERE ativo = 1 ORDER BY nome ASC').all();
      const todasLojas = db.prepare('SELECT * FROM lojas WHERE ativo = 1 ORDER BY nome ASC').all();
      const lojasVisiveis = todasLojas.filter((l) => canSeeLoja(user, l.id));
      const lojaIdsVisiveis = lojasVisiveis.map((l) => l.id);
      let pecas = [];
      if (lojaIdsVisiveis.length) {
        const placeholders = lojaIdsVisiveis.map(() => '?').join(',');
        pecas = db
          .prepare(`SELECT p.*, l.nome as loja_nome FROM pecas p LEFT JOIN lojas l ON l.id = p.loja_id WHERE p.loja_id IN (${placeholders}) ORDER BY p.nome ASC`)
          .all(...lojaIdsVisiveis);
      }
      const pecaSelecionadaId = toIntOrNull(url.searchParams.get('peca_id'));
      return send(res, 200, entradaEstoqueFormPage({
        user, flash: takeFlash(session.sessionId), pecas, csrfToken: session.csrfToken,
        lojas, lojaFixaNome: canSeeAllLojas(user) ? null : (lojaPropria ? lojaPropria.nome : null),
        fornecedores, pecaSelecionadaId,
      }));
    }

    if (pathname === '/estoque/entrada' && method === 'POST') {
      if (bloqueiaGerencia(res, user)) return;
      const lojaPropria = user.loja_id ? db.prepare('SELECT * FROM lojas WHERE id = ?').get(user.loja_id) : null;
      const lojas = canSeeAllLojas(user) ? db.prepare('SELECT * FROM lojas WHERE ativo = 1 ORDER BY nome ASC').all() : [];
      const fornecedores = db.prepare('SELECT * FROM fornecedores WHERE ativo = 1 ORDER BY nome ASC').all();
      const lojaFixaNome = canSeeAllLojas(user) ? null : (lojaPropria ? lojaPropria.nome : null);
      const lojaIdEscolhida = canSeeAllLojas(user) ? toIntOrNull(body.loja_id) : user.loja_id;
      const todasLojas2 = db.prepare('SELECT * FROM lojas WHERE ativo = 1 ORDER BY nome ASC').all();
      const pecasParaForm = todasLojas2.filter((l) => canSeeLoja(user, l.id)).length
        ? db.prepare('SELECT p.*, l.nome as loja_nome FROM pecas p LEFT JOIN lojas l ON l.id = p.loja_id ORDER BY p.nome ASC').all()
        : [];

      const rerenderComErro = (mensagem) =>
        send(res, 400, entradaEstoqueFormPage({
          user, flash: { type: 'error', message: mensagem }, pecas: pecasParaForm, csrfToken: session.csrfToken,
          lojas, lojaFixaNome, fornecedores, pecaSelecionadaId: body.produto_id,
        }));

      if (!lojaIdEscolhida) return rerenderComErro('Selecione a loja.');
      const quantidadeEntrada = toIntOrNull(body.quantidade) || 0;
      if (quantidadeEntrada <= 0) return rerenderComErro('Informe a quantidade que está chegando (maior que zero).');

      const pecaId = toIntOrNull(body.produto_id);
      const custoUnitario = toFloatOrNull(body.custo_unitario);
      const fornecedorId = toIntOrNull(body.fornecedor_id);
      let peca;

      if (pecaId) {
        peca = db.prepare('SELECT * FROM pecas WHERE id = ?').get(pecaId);
        if (!peca) return rerenderComErro('Produto não encontrado.');
        if (!canEditLoja(user, peca.loja_id)) return forbidden(res);
        db.prepare(
          `UPDATE pecas SET quantidade = quantidade + ?, custo_unitario = COALESCE(?, custo_unitario), fornecedor_id = COALESCE(?, fornecedor_id), updated_at = datetime('now') WHERE id = ?`
        ).run(quantidadeEntrada, custoUnitario, fornecedorId, peca.id);
        peca = db.prepare('SELECT * FROM pecas WHERE id = ?').get(pecaId);
      } else {
        if (!body.nome || !body.nome.trim()) return rerenderComErro('Informe o nome do produto novo.');
        const precoVenda = toFloatOrNull(body.preco_venda) || 0;
        const info = db
          .prepare(
            `INSERT INTO pecas (nome, categoria, quantidade, estoque_minimo, custo_unitario, preco_venda, preco_pix, preco_cartao, loja_id, fornecedor_id)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            body.nome.trim(), body.categoria || '', quantidadeEntrada, toIntOrNull(body.estoque_minimo) || 0,
            custoUnitario, precoVenda, toFloatOrNull(body.preco_pix), toFloatOrNull(body.preco_cartao), lojaIdEscolhida, fornecedorId
          );
        peca = db.prepare('SELECT * FROM pecas WHERE id = ?').get(info.lastInsertRowid);
      }

      const valorTotal = quantidadeEntrada * (custoUnitario || 0);
      let contaPagarId = null;
      if (valorTotal > 0) {
        const infoConta = db
          .prepare(
            `INSERT INTO contas_pagar (descricao, valor, vencimento, forma_pagamento, loja_id, fornecedor_id, observacoes)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            `Entrada de estoque: ${peca.nome} (${quantidadeEntrada} un)`, valorTotal, body.vencimento || null,
            body.forma_pagamento || '', lojaIdEscolhida, fornecedorId, body.observacoes || ''
          );
        contaPagarId = infoConta.lastInsertRowid;
      }

      db.prepare(
        `INSERT INTO entradas_estoque (peca_id, nome_produto, quantidade, custo_unitario, valor_total, loja_id, fornecedor_id, conta_pagar_id, observacoes, criado_por)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        peca.id, peca.nome, quantidadeEntrada, custoUnitario, valorTotal, lojaIdEscolhida, fornecedorId,
        contaPagarId, body.observacoes || '', user.id
      );

      setFlash(
        session.sessionId, 'success',
        contaPagarId
          ? `Entrada registrada: +${quantidadeEntrada} un. de "${peca.nome}". Lançamento de ${formatMoney(valorTotal)} criado em Contas a Pagar.`
          : `Entrada registrada: +${quantidadeEntrada} un. de "${peca.nome}". Nenhum custo informado, nenhum lançamento financeiro foi criado.`
      );
      return redirect(res, '/estoque');
    }

    if ((m = matchRoute('/estoque/:id/editar', pathname)) && method === 'GET') {
      const peca = db.prepare('SELECT * FROM pecas WHERE id = ?').get(m.id);
      if (!peca) return notFound(res);
      if (!canEditLoja(user, peca.loja_id)) return forbidden(res);
      const lojaPropria = user.loja_id ? db.prepare('SELECT * FROM lojas WHERE id = ?').get(user.loja_id) : null;
      const lojas = canSeeAllLojas(user) ? db.prepare('SELECT * FROM lojas WHERE ativo = 1 ORDER BY nome ASC').all() : [];
      const fornecedores = db.prepare('SELECT * FROM fornecedores WHERE ativo = 1 ORDER BY nome ASC').all();
      const cores = db.prepare('SELECT id, cor, quantidade FROM peca_cores WHERE peca_id = ? ORDER BY cor ASC').all(peca.id);
      return send(res, 200, pecaFormPage({
        user,
        flash: takeFlash(session.sessionId),
        peca,
        csrfToken: session.csrfToken,
        lojas,
        lojaFixaNome: canSeeAllLojas(user) ? null : (lojaPropria ? lojaPropria.nome : null),
        fornecedores,
        cores,
      }));
    }

    if ((m = matchRoute('/estoque/:id/excluir', pathname)) && method === 'POST') {
      if (bloqueiaAlterar(res, user)) return;
      const peca = db.prepare('SELECT * FROM pecas WHERE id = ?').get(m.id);
      if (!peca) return notFound(res);
      if (!canEditLoja(user, peca.loja_id)) return forbidden(res);
      db.prepare('DELETE FROM pecas WHERE id = ?').run(m.id);
      setFlash(session.sessionId, 'success', 'Produto excluído do estoque.');
      return redirect(res, '/estoque');
    }

    if ((m = matchRoute('/estoque/:id', pathname)) && method === 'POST') {
      if (bloqueiaAlterar(res, user)) return;
      const peca = db.prepare('SELECT * FROM pecas WHERE id = ?').get(m.id);
      if (!peca) return notFound(res);
      if (!canEditLoja(user, peca.loja_id)) return forbidden(res);
      const lojaPropria = user.loja_id ? db.prepare('SELECT * FROM lojas WHERE id = ?').get(user.loja_id) : null;
      const lojas = canSeeAllLojas(user) ? db.prepare('SELECT * FROM lojas WHERE ativo = 1 ORDER BY nome ASC').all() : [];
      const fornecedores = db.prepare('SELECT * FROM fornecedores WHERE ativo = 1 ORDER BY nome ASC').all();
      const lojaFixaNome = canSeeAllLojas(user) ? null : (lojaPropria ? lojaPropria.nome : null);
      const lojaIdEscolhida = canSeeAllLojas(user) ? (toIntOrNull(body.loja_id) || peca.loja_id) : peca.loja_id;
      const fornecedorId = toIntOrNull(body.fornecedor_id);
      const cores = parseCoresFromBody(body);

      if (!body.nome || !body.nome.trim()) {
        return send(res, 400, pecaFormPage({ user, flash: { type: 'error', message: 'Nome do produto é obrigatório.' }, peca: { ...peca, ...body }, csrfToken: session.csrfToken, lojas, lojaFixaNome, fornecedores, cores }));
      }
      const precoVenda = toFloatOrNull(body.preco_venda) || 0;
      const quantidadeTotal = cores.length ? cores.reduce((sum, c) => sum + c.quantidade, 0) : (toIntOrNull(body.quantidade) || 0);
      const origemPecaUp = body.origem_mercadoria === '' || body.origem_mercadoria == null ? null : Number(body.origem_mercadoria);
      // Código de barras: mantém/edita; gera um EAN-13 se ficou vazio; valida duplicata.
      let codigoBarrasUp = normalizaCodigoBarras(body.codigo_barras);
      if (codigoBarrasUp && db.prepare('SELECT 1 FROM pecas WHERE codigo_barras = ? AND id != ?').get(codigoBarrasUp, m.id)) {
        setFlash(session.sessionId, 'error', `Já existe outro produto com o código de barras ${codigoBarrasUp}.`);
        return redirect(res, `/estoque/${m.id}/editar`);
      }
      if (!codigoBarrasUp) codigoBarrasUp = gerarCodigoBarrasUnico();
      db.prepare(
        `UPDATE pecas SET nome=?, categoria=?, numero_serie=?, quantidade=?, estoque_minimo=?, custo_unitario=?, preco_venda=?, preco_pix=?, preco_cartao=?, observacoes=?, loja_id=?, fornecedor_id=?,
           ncm=?, cfop=?, csosn=?, origem_mercadoria=?, unidade_comercial=?, codigo_barras=?,
           motor_serial=?, controladora_serial=?, bateria_serial=?, chassi_numero=?,
           ficha_motor=?, ficha_autonomia=?, ficha_velocidade=?, ficha_bateria=?, ficha_pneu=?, ficha_peso=?, ficha_recarga=?, catalogo_visivel=?, catalogo_destaque=?, e_veiculo=?, updated_at=datetime('now') WHERE id=?`
      ).run(
        body.nome.trim(), body.categoria || '', body.numero_serie || '',
        quantidadeTotal, toIntOrNull(body.estoque_minimo) || 0,
        toFloatOrNull(body.custo_unitario), precoVenda, toFloatOrNull(body.preco_pix), toFloatOrNull(body.preco_cartao), body.observacoes || '', lojaIdEscolhida, fornecedorId,
        (body.ncm || '').trim() || null, (body.cfop || '').trim() || null, (body.csosn || '').trim() || null,
        origemPecaUp, (body.unidade_comercial || '').trim() || null, codigoBarrasUp,
        (body.motor_serial || '').trim() || null, (body.controladora_serial || '').trim() || null, (body.bateria_serial || '').trim() || null, (body.chassi_numero || '').trim() || null,
        (body.ficha_motor || '').trim() || null, (body.ficha_autonomia || '').trim() || null, (body.ficha_velocidade || '').trim() || null, (body.ficha_bateria || '').trim() || null, (body.ficha_pneu || '').trim() || null, (body.ficha_peso || '').trim() || null, (body.ficha_recarga || '').trim() || null, body.catalogo_visivel === '1' ? 1 : 0, (body.catalogo_destaque || '').trim() || null, (body.e_veiculo === '1' ? 1 : 0), m.id
      );
      salvarCoresPeca(m.id, cores);
      salvarFotoPeca(m.id, files, body);
      setFlash(session.sessionId, 'success', 'Produto atualizado.');
      return redirect(res, `/estoque/${m.id}/editar`);
    }

    // ---------------- LOJAS (Direção e Gerência apenas) ----------------
    if (pathname === '/lojas' && method === 'GET') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const lojas = db.prepare('SELECT * FROM lojas ORDER BY nome ASC').all();
      return send(res, 200, lojasListPage({ user, flash: takeFlash(session.sessionId), lojas }));
    }

    if (pathname === '/lojas/novo' && method === 'GET') {
      if (!hasManagementAccess(user)) return forbidden(res);
      return send(res, 200, lojaFormPage({ user, flash: takeFlash(session.sessionId), loja: null, csrfToken: session.csrfToken }));
    }

    if (pathname === '/lojas' && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res);
      if (!body.nome || !body.nome.trim()) {
        return send(res, 400, lojaFormPage({ user, flash: { type: 'error', message: 'Nome da loja é obrigatório.' }, loja: body, csrfToken: session.csrfToken }));
      }
      const info = db
        .prepare('INSERT INTO lojas (nome, endereco, telefone) VALUES (?, ?, ?)')
        .run(body.nome.trim(), body.endereco || '', body.telefone || '');
      setFlash(session.sessionId, 'success', 'Loja cadastrada.');
      return redirect(res, '/lojas');
    }

    if ((m = matchRoute('/lojas/:id/editar', pathname)) && method === 'GET') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const loja = db.prepare('SELECT * FROM lojas WHERE id = ?').get(m.id);
      if (!loja) return notFound(res);
      return send(res, 200, lojaFormPage({ user, flash: takeFlash(session.sessionId), loja, csrfToken: session.csrfToken }));
    }

    if ((m = matchRoute('/lojas/:id', pathname)) && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const loja = db.prepare('SELECT * FROM lojas WHERE id = ?').get(m.id);
      if (!loja) return notFound(res);
      if (!body.nome || !body.nome.trim()) {
        return send(res, 400, lojaFormPage({ user, flash: { type: 'error', message: 'Nome da loja é obrigatório.' }, loja: { ...loja, ...body }, csrfToken: session.csrfToken }));
      }
      const ativo = body.ativo === '0' ? 0 : 1;
      if (ativo === 0 && loja.ativo === 1) {
        const lojasAtivas = db.prepare('SELECT COUNT(*) c FROM lojas WHERE ativo = 1').get().c;
        if (lojasAtivas <= 1) {
          return send(res, 400, lojaFormPage({ user, flash: { type: 'error', message: 'Não é possível desativar a última loja ativa do sistema — sem nenhuma loja ativa, ninguém consegue cadastrar produtos, vendas ou lançamentos financeiros. Cadastre outra loja antes de desativar esta.' }, loja: { ...loja, ...body }, csrfToken: session.csrfToken }));
        }
      }
      db.prepare('UPDATE lojas SET nome=?, endereco=?, telefone=?, ativo=? WHERE id=?').run(
        body.nome.trim(), body.endereco || '', body.telefone || '', ativo, m.id
      );
      setFlash(session.sessionId, 'success', 'Loja atualizada.');
      return redirect(res, '/lojas');
    }

    // ---------------- TRANSFERÊNCIAS ENTRE LOJAS ----------------
    if (pathname === '/transferencias' && method === 'GET') {
      const transferencias = db
        .prepare(
          `SELECT t.*, lo.nome as loja_origem_nome, ld.nome as loja_destino_nome, u.name as solicitante_nome
           FROM transferencias t
           JOIN lojas lo ON lo.id = t.loja_origem_id
           JOIN lojas ld ON ld.id = t.loja_destino_id
           LEFT JOIN users u ON u.id = t.solicitado_por
           ORDER BY t.created_at DESC`
        )
        .all();
      return send(res, 200, transferenciasListPage({ user, flash: takeFlash(session.sessionId), transferencias, csrfToken: session.csrfToken }));
    }

    if (pathname === '/transferencias/novo' && method === 'GET') {
      const pecaId = url.searchParams.get('peca_id');
      const peca = db.prepare('SELECT * FROM pecas WHERE id = ?').get(pecaId);
      if (!peca) {
        setFlash(session.sessionId, 'error', 'Produto não encontrado.');
        return redirect(res, '/estoque');
      }
      if (!canSeeLoja(user, peca.loja_id)) return forbidden(res);
      const lojasDestino = db.prepare('SELECT * FROM lojas WHERE ativo = 1 AND id != ? ORDER BY nome ASC').all(peca.loja_id);
      return send(res, 200, transferenciaFormPage({ user, flash: takeFlash(session.sessionId), peca, lojasDestino, csrfToken: session.csrfToken }));
    }

    if (pathname === '/transferencias' && method === 'POST') {
      const peca = db.prepare('SELECT * FROM pecas WHERE id = ?').get(body.peca_id);
      if (!peca) {
        setFlash(session.sessionId, 'error', 'Produto não encontrado.');
        return redirect(res, '/estoque');
      }
      if (!canSeeLoja(user, peca.loja_id)) return forbidden(res);
      const quantidade = toIntOrNull(body.quantidade) || 0;
      const lojaDestinoId = toIntOrNull(body.loja_destino_id);
      const lojaDestino = lojaDestinoId ? db.prepare('SELECT * FROM lojas WHERE id = ? AND ativo = 1').get(lojaDestinoId) : null;
      if (quantidade < 1 || quantidade > peca.quantidade) {
        setFlash(session.sessionId, 'error', 'Quantidade inválida para transferência.');
        return redirect(res, `/transferencias/novo?peca_id=${peca.id}`);
      }
      if (!lojaDestino || String(lojaDestino.id) === String(peca.loja_id)) {
        setFlash(session.sessionId, 'error', 'Selecione uma loja destino válida.');
        return redirect(res, `/transferencias/novo?peca_id=${peca.id}`);
      }
      db.prepare(
        `INSERT INTO transferencias (peca_origem_id, nome_peca, categoria, custo_unitario, preco_venda, quantidade, loja_origem_id, loja_destino_id, observacoes, solicitado_por)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        peca.id, peca.nome, peca.categoria, peca.custo_unitario, peca.preco_venda, quantidade,
        peca.loja_id, lojaDestino.id, body.observacoes || '', user.id
      );
      setFlash(session.sessionId, 'success', `Transferência de "${peca.nome}" solicitada. Aguardando aprovação da Direção/Gerência.`);
      return redirect(res, '/transferencias');
    }

    if ((m = matchRoute('/transferencias/:id/aprovar', pathname)) && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const t = db.prepare('SELECT * FROM transferencias WHERE id = ?').get(m.id);
      if (!t) return notFound(res);
      if (t.status !== 'pendente_aprovacao') {
        setFlash(session.sessionId, 'error', 'Esta transferência já foi processada.');
        return redirect(res, '/transferencias');
      }
      const pecaOrigem = t.peca_origem_id ? db.prepare('SELECT * FROM pecas WHERE id = ?').get(t.peca_origem_id) : null;
      if (!pecaOrigem || pecaOrigem.quantidade < t.quantidade) {
        setFlash(session.sessionId, 'error', 'Estoque insuficiente na loja de origem para aprovar esta transferência.');
        return redirect(res, '/transferencias');
      }
      db.prepare("UPDATE pecas SET quantidade = quantidade - ?, updated_at = datetime('now') WHERE id = ?").run(t.quantidade, pecaOrigem.id);
      db.prepare("UPDATE transferencias SET status = 'em_transito', aprovado_por = ?, aprovado_at = datetime('now') WHERE id = ?").run(user.id, t.id);
      setFlash(session.sessionId, 'success', 'Transferência aprovada. Estoque de origem já foi debitado — aguardando confirmação de recebimento na loja destino.');
      return redirect(res, '/transferencias');
    }

    if ((m = matchRoute('/transferencias/:id/recusar', pathname)) && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const t = db.prepare('SELECT * FROM transferencias WHERE id = ?').get(m.id);
      if (!t) return notFound(res);
      if (t.status !== 'pendente_aprovacao') {
        setFlash(session.sessionId, 'error', 'Esta transferência já foi processada.');
        return redirect(res, '/transferencias');
      }
      db.prepare("UPDATE transferencias SET status = 'recusada' WHERE id = ?").run(t.id);
      setFlash(session.sessionId, 'success', 'Transferência recusada.');
      return redirect(res, '/transferencias');
    }

    if ((m = matchRoute('/transferencias/:id/confirmar-recebimento', pathname)) && method === 'POST') {
      const t = db.prepare('SELECT * FROM transferencias WHERE id = ?').get(m.id);
      if (!t) return notFound(res);
      const podeConfirmar = hasManagementAccess(user) || String(user.loja_id) === String(t.loja_destino_id);
      if (!podeConfirmar) return forbidden(res);
      if (t.status !== 'em_transito') {
        setFlash(session.sessionId, 'error', 'Esta transferência não está aguardando recebimento.');
        return redirect(res, '/transferencias');
      }
      let pecaDestino = db.prepare('SELECT * FROM pecas WHERE loja_id = ? AND nome = ?').get(t.loja_destino_id, t.nome_peca);
      if (pecaDestino) {
        db.prepare("UPDATE pecas SET quantidade = quantidade + ?, updated_at = datetime('now') WHERE id = ?").run(t.quantidade, pecaDestino.id);
      } else {
        db.prepare(
          `INSERT INTO pecas (nome, categoria, quantidade, estoque_minimo, custo_unitario, preco_venda, loja_id)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(t.nome_peca, t.categoria || '', t.quantidade, 1, t.custo_unitario, t.preco_venda || 0, t.loja_destino_id);
      }
      db.prepare("UPDATE transferencias SET status = 'recebida', recebido_por = ?, recebido_at = datetime('now') WHERE id = ?").run(user.id, t.id);
      setFlash(session.sessionId, 'success', `Recebimento confirmado. "${t.nome_peca}" já está no estoque desta loja.`);
      return redirect(res, '/transferencias');
    }

    // ---------------- FORNECEDORES ----------------
    if (pathname === '/fornecedores' && method === 'GET') {
      const fornecedores = db.prepare('SELECT * FROM fornecedores ORDER BY nome ASC').all();
      return send(res, 200, fornecedoresListPage({ user, flash: takeFlash(session.sessionId), fornecedores }));
    }

    if (pathname === '/fornecedores/exportar' && method === 'GET') {
      const fornecedores = db.prepare('SELECT * FROM fornecedores ORDER BY nome ASC').all();
      const rows = fornecedores.map((f) => [f.nome, f.cnpj_cpf || '', f.telefone || '', f.email || '', f.endereco || '', f.ativo ? 'Ativo' : 'Inativo']);
      return enviarCsv(res, `fornecedores-${dataArquivo()}.csv`, ['Nome', 'CNPJ/CPF', 'Telefone', 'E-mail', 'Endereço', 'Situação'], rows);
    }

    if (pathname === '/fornecedores/novo' && method === 'GET') {
      return send(res, 200, fornecedorFormPage({ user, flash: takeFlash(session.sessionId), fornecedor: null, csrfToken: session.csrfToken }));
    }

    if (pathname === '/fornecedores' && method === 'POST') {
      if (!body.nome || !body.nome.trim()) {
        return send(res, 400, fornecedorFormPage({ user, flash: { type: 'error', message: 'Nome do fornecedor é obrigatório.' }, fornecedor: body, csrfToken: session.csrfToken }));
      }
      const info = db
        .prepare('INSERT INTO fornecedores (nome, cnpj_cpf, telefone, email, endereco, observacoes) VALUES (?, ?, ?, ?, ?, ?)')
        .run(body.nome.trim(), body.cnpj_cpf || '', body.telefone || '', body.email || '', body.endereco || '', body.observacoes || '');
      setFlash(session.sessionId, 'success', 'Fornecedor cadastrado.');
      return redirect(res, '/fornecedores');
    }

    if ((m = matchRoute('/fornecedores/:id/editar', pathname)) && method === 'GET') {
      const fornecedor = db.prepare('SELECT * FROM fornecedores WHERE id = ?').get(m.id);
      if (!fornecedor) return notFound(res);
      return send(res, 200, fornecedorFormPage({ user, flash: takeFlash(session.sessionId), fornecedor, csrfToken: session.csrfToken }));
    }

    if ((m = matchRoute('/fornecedores/:id', pathname)) && method === 'POST') {
      const fornecedor = db.prepare('SELECT * FROM fornecedores WHERE id = ?').get(m.id);
      if (!fornecedor) return notFound(res);
      if (!body.nome || !body.nome.trim()) {
        return send(res, 400, fornecedorFormPage({ user, flash: { type: 'error', message: 'Nome do fornecedor é obrigatório.' }, fornecedor: { ...fornecedor, ...body }, csrfToken: session.csrfToken }));
      }
      const ativo = body.ativo === '0' ? 0 : 1;
      db.prepare('UPDATE fornecedores SET nome=?, cnpj_cpf=?, telefone=?, email=?, endereco=?, observacoes=?, ativo=? WHERE id=?').run(
        body.nome.trim(), body.cnpj_cpf || '', body.telefone || '', body.email || '', body.endereco || '', body.observacoes || '', ativo, m.id
      );
      setFlash(session.sessionId, 'success', 'Fornecedor atualizado.');
      return redirect(res, '/fornecedores');
    }

    // ---------------- TRANSPORTADORAS ----------------
    if (pathname === '/transportadoras' && method === 'GET') {
      const transportadoras = db.prepare('SELECT * FROM transportadoras ORDER BY ativo DESC, nome ASC').all();
      return send(res, 200, transportadorasListPage({ user, flash: takeFlash(session.sessionId), transportadoras }));
    }

    if (pathname === '/transportadoras/exportar' && method === 'GET') {
      const transportadoras = db.prepare('SELECT * FROM transportadoras ORDER BY nome ASC').all();
      const rows = transportadoras.map((t) => [t.nome, t.cnpj_cpf || '', t.telefone || '', t.email || '', t.endereco || '', t.ativo ? 'Ativo' : 'Inativo']);
      return enviarCsv(res, `transportadoras-${dataArquivo()}.csv`, ['Nome', 'CNPJ/CPF', 'Telefone', 'E-mail', 'Endereço', 'Situação'], rows);
    }

    if (pathname === '/transportadoras/novo' && method === 'GET') {
      return send(res, 200, transportadoraFormPage({ user, flash: takeFlash(session.sessionId), transportadora: null, csrfToken: session.csrfToken }));
    }

    if (pathname === '/transportadoras' && method === 'POST') {
      if (!body.nome || !body.nome.trim()) {
        return send(res, 400, transportadoraFormPage({ user, flash: { type: 'error', message: 'Nome da transportadora é obrigatório.' }, transportadora: body, csrfToken: session.csrfToken }));
      }
      db.prepare('INSERT INTO transportadoras (nome, cnpj_cpf, telefone, email, endereco, observacoes) VALUES (?, ?, ?, ?, ?, ?)')
        .run(body.nome.trim(), body.cnpj_cpf || '', body.telefone || '', body.email || '', body.endereco || '', body.observacoes || '');
      setFlash(session.sessionId, 'success', 'Transportadora cadastrada.');
      return redirect(res, '/transportadoras');
    }

    if ((m = matchRoute('/transportadoras/:id/editar', pathname)) && method === 'GET') {
      const transportadora = db.prepare('SELECT * FROM transportadoras WHERE id = ?').get(m.id);
      if (!transportadora) return notFound(res);
      return send(res, 200, transportadoraFormPage({ user, flash: takeFlash(session.sessionId), transportadora, csrfToken: session.csrfToken }));
    }

    if ((m = matchRoute('/transportadoras/:id', pathname)) && method === 'POST') {
      const transportadora = db.prepare('SELECT * FROM transportadoras WHERE id = ?').get(m.id);
      if (!transportadora) return notFound(res);
      if (!body.nome || !body.nome.trim()) {
        return send(res, 400, transportadoraFormPage({ user, flash: { type: 'error', message: 'Nome da transportadora é obrigatório.' }, transportadora: { ...transportadora, ...body }, csrfToken: session.csrfToken }));
      }
      const ativo = body.ativo === '0' ? 0 : 1;
      db.prepare('UPDATE transportadoras SET nome=?, cnpj_cpf=?, telefone=?, email=?, endereco=?, observacoes=?, ativo=? WHERE id=?').run(
        body.nome.trim(), body.cnpj_cpf || '', body.telefone || '', body.email || '', body.endereco || '', body.observacoes || '', ativo, m.id
      );
      setFlash(session.sessionId, 'success', 'Transportadora atualizada.');
      return redirect(res, '/transportadoras');
    }

    // ---------------- CAMPOS EXTRAS (campos personalizados do cliente) ----------------
    if (pathname === '/campos-extras' && method === 'GET') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const campos = db.prepare('SELECT * FROM campos_extras WHERE entidade = ? ORDER BY ordem ASC, id ASC').all('cliente');
      return send(res, 200, camposExtrasListPage({ user, flash: takeFlash(session.sessionId), campos }));
    }

    if (pathname === '/campos-extras/novo' && method === 'GET') {
      if (!hasManagementAccess(user)) return forbidden(res);
      return send(res, 200, campoExtraFormPage({ user, flash: takeFlash(session.sessionId), campo: null, csrfToken: session.csrfToken }));
    }

    if (pathname === '/campos-extras' && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res);
      if (!body.nome || !body.nome.trim()) {
        return send(res, 400, campoExtraFormPage({ user, flash: { type: 'error', message: 'Nome do campo é obrigatório.' }, campo: body, csrfToken: session.csrfToken }));
      }
      const tipo = ['texto', 'numero', 'data'].includes(body.tipo) ? body.tipo : 'texto';
      db.prepare('INSERT INTO campos_extras (entidade, nome, tipo, obrigatorio, ordem) VALUES (?, ?, ?, ?, ?)').run(
        'cliente', body.nome.trim(), tipo, body.obrigatorio === '1' ? 1 : 0, toIntOrNull(body.ordem) || 0
      );
      setFlash(session.sessionId, 'success', 'Campo extra criado.');
      return redirect(res, '/campos-extras');
    }

    if ((m = matchRoute('/campos-extras/:id/editar', pathname)) && method === 'GET') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const campo = db.prepare('SELECT * FROM campos_extras WHERE id = ?').get(m.id);
      if (!campo) return notFound(res);
      return send(res, 200, campoExtraFormPage({ user, flash: takeFlash(session.sessionId), campo, csrfToken: session.csrfToken }));
    }

    if ((m = matchRoute('/campos-extras/:id', pathname)) && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const campo = db.prepare('SELECT * FROM campos_extras WHERE id = ?').get(m.id);
      if (!campo) return notFound(res);
      if (!body.nome || !body.nome.trim()) {
        return send(res, 400, campoExtraFormPage({ user, flash: { type: 'error', message: 'Nome do campo é obrigatório.' }, campo: { ...campo, ...body }, csrfToken: session.csrfToken }));
      }
      const tipo = ['texto', 'numero', 'data'].includes(body.tipo) ? body.tipo : 'texto';
      db.prepare('UPDATE campos_extras SET nome=?, tipo=?, obrigatorio=?, ordem=?, ativo=? WHERE id=?').run(
        body.nome.trim(), tipo, body.obrigatorio === '1' ? 1 : 0, toIntOrNull(body.ordem) || 0, body.ativo === '0' ? 0 : 1, m.id
      );
      setFlash(session.sessionId, 'success', 'Campo extra atualizado.');
      return redirect(res, '/campos-extras');
    }

    // ---------------- GARANTIAS (controle por número de série) ----------------
    if (pathname === '/garantias' && method === 'GET') {
      const termo = url.searchParams.get('q');
      const resultados = termo && termo.trim() ? buscarGarantias(termo) : [];
      const recentes = db
        .prepare(
          `SELECT g.*, c.nome AS cliente_nome FROM garantias g
           LEFT JOIN clientes c ON c.id = g.cliente_id
           ORDER BY g.created_at DESC LIMIT 10`
        )
        .all();
      return send(res, 200, garantiaConsultaPage({ user, flash: takeFlash(session.sessionId), termo, resultados, recentes, config: getConfigGeral() }));
    }

    if (pathname === '/garantias/prazos' && method === 'GET') {
      if (!hasManagementAccess(user)) return forbidden(res);
      return send(res, 200, garantiaPrazosPage({ user, flash: takeFlash(session.sessionId), config: getConfigGeral(), csrfToken: session.csrfToken }));
    }

    if (pathname === '/garantias/prazos' && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const m = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) && n >= 0 ? n : d; };
      db.prepare(
        "UPDATE config_geral SET garantia_meses_geral=?, garantia_meses_motor=?, garantia_meses_controladora=?, garantia_meses_bateria=?, atualizado_em=datetime('now') WHERE id=1"
      ).run(m(body.garantia_meses_geral, 3), m(body.garantia_meses_motor, 12), m(body.garantia_meses_controladora, 12), m(body.garantia_meses_bateria, 6));
      setFlash(session.sessionId, 'success', 'Prazos de garantia salvos.');
      return redirect(res, '/garantias');
    }

    if (pathname === '/garantias/nova' && method === 'GET') {
      const produtos = db
        .prepare(
          `SELECT id, nome, chassi_numero, motor_serial, controladora_serial, bateria_serial FROM pecas
           WHERE chassi_numero IS NOT NULL OR motor_serial IS NOT NULL OR controladora_serial IS NOT NULL OR bateria_serial IS NOT NULL
           ORDER BY nome ASC`
        )
        .all();
      const clientes = db.prepare('SELECT id, nome FROM clientes ORDER BY nome ASC').all();
      return send(res, 200, garantiaFormPage({ user, flash: takeFlash(session.sessionId), garantia: null, csrfToken: session.csrfToken, config: getConfigGeral(), produtos, clientes }));
    }

    if (pathname === '/garantias' && method === 'POST') {
      const g = garantiaDoBody(body);
      if (!g.descricao_produto || !g.data_venda) {
        const produtos = db
          .prepare(
            `SELECT id, nome, chassi_numero, motor_serial, controladora_serial, bateria_serial FROM pecas
             WHERE chassi_numero IS NOT NULL OR motor_serial IS NOT NULL OR controladora_serial IS NOT NULL OR bateria_serial IS NOT NULL
             ORDER BY nome ASC`
          )
          .all();
        const clientes = db.prepare('SELECT id, nome FROM clientes ORDER BY nome ASC').all();
        return send(res, 400, garantiaFormPage({ user, flash: { type: 'error', message: 'Informe ao menos a descrição do produto e a data da venda.' }, garantia: body, csrfToken: session.csrfToken, config: getConfigGeral(), produtos, clientes }));
      }
      db.prepare(
        `INSERT INTO garantias (cliente_id, produto_id, descricao_produto, chassi_numero, motor_serial, controladora_serial, bateria_serial, data_venda, meses_motor, meses_bateria, meses_controladora, meses_geral, observacoes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(g.cliente_id, g.produto_id, g.descricao_produto, g.chassi_numero, g.motor_serial, g.controladora_serial, g.bateria_serial, g.data_venda, g.meses_motor, g.meses_bateria, g.meses_controladora, g.meses_geral, g.observacoes);
      setFlash(session.sessionId, 'success', 'Garantia registrada.');
      return redirect(res, '/garantias');
    }

    if ((m = matchRoute('/garantias/:id/editar', pathname)) && method === 'GET') {
      const garantia = db.prepare('SELECT * FROM garantias WHERE id = ?').get(m.id);
      if (!garantia) return notFound(res);
      const produtos = db
        .prepare(
          `SELECT id, nome, chassi_numero, motor_serial, controladora_serial, bateria_serial FROM pecas
           WHERE chassi_numero IS NOT NULL OR motor_serial IS NOT NULL OR controladora_serial IS NOT NULL OR bateria_serial IS NOT NULL
           ORDER BY nome ASC`
        )
        .all();
      const clientes = db.prepare('SELECT id, nome FROM clientes ORDER BY nome ASC').all();
      return send(res, 200, garantiaFormPage({ user, flash: takeFlash(session.sessionId), garantia, csrfToken: session.csrfToken, config: getConfigGeral(), produtos, clientes }));
    }

    if ((m = matchRoute('/garantias/:id', pathname)) && method === 'POST') {
      const existente = db.prepare('SELECT id FROM garantias WHERE id = ?').get(m.id);
      if (!existente) return notFound(res);
      const g = garantiaDoBody(body);
      if (!g.descricao_produto || !g.data_venda) {
        setFlash(session.sessionId, 'error', 'Informe ao menos a descrição do produto e a data da venda.');
        return redirect(res, '/garantias/' + m.id + '/editar');
      }
      db.prepare(
        `UPDATE garantias SET cliente_id=?, produto_id=?, descricao_produto=?, chassi_numero=?, motor_serial=?, controladora_serial=?, bateria_serial=?, data_venda=?, meses_motor=?, meses_bateria=?, meses_controladora=?, meses_geral=?, observacoes=? WHERE id=?`
      ).run(g.cliente_id, g.produto_id, g.descricao_produto, g.chassi_numero, g.motor_serial, g.controladora_serial, g.bateria_serial, g.data_venda, g.meses_motor, g.meses_bateria, g.meses_controladora, g.meses_geral, g.observacoes, m.id);
      setFlash(session.sessionId, 'success', 'Garantia atualizada.');
      return redirect(res, '/garantias');
    }

    if ((m = matchRoute('/garantias/:id/excluir', pathname)) && method === 'POST') {
      db.prepare('DELETE FROM garantias WHERE id = ?').run(m.id);
      setFlash(session.sessionId, 'success', 'Garantia excluída.');
      return redirect(res, '/garantias');
    }

    // ---------------- FUNCIONÁRIOS ----------------
    if (pathname === '/funcionarios' && method === 'GET') {
      const funcionarios = db.prepare('SELECT * FROM funcionarios ORDER BY ativo DESC, nome ASC').all();
      return send(res, 200, funcionariosListPage({ user, flash: takeFlash(session.sessionId), funcionarios }));
    }

    if (pathname === '/funcionarios/novo' && method === 'GET') {
      return send(res, 200, funcionarioFormPage({ user, flash: takeFlash(session.sessionId), funcionario: null, csrfToken: session.csrfToken }));
    }

    if (pathname === '/funcionarios' && method === 'POST') {
      if (!body.nome || !body.nome.trim()) {
        return send(res, 400, funcionarioFormPage({ user, flash: { type: 'error', message: 'Nome do funcionário é obrigatório.' }, funcionario: body, csrfToken: session.csrfToken }));
      }
      const infoFunc = db.prepare('INSERT INTO funcionarios (nome, funcao, telefone, observacoes, email) VALUES (?, ?, ?, ?, ?)').run(
        body.nome.trim(), body.funcao || '', body.telefone || '', body.observacoes || '', (body.email || '').trim() || null
      );
      setFlash(session.sessionId, 'success', 'Funcionário cadastrado.' + ((body.email || '').trim() ? ' Abra o cadastro dele para enviar o convite de acesso.' : ''));
      return redirect(res, `/funcionarios/${infoFunc.lastInsertRowid}/editar`);
    }

    if ((m = matchRoute('/funcionarios/:id/editar', pathname)) && method === 'GET') {
      const funcionario = db.prepare('SELECT * FROM funcionarios WHERE id = ?').get(m.id);
      if (!funcionario) return notFound(res);
      const convitePendente = db.prepare("SELECT 1 FROM convites_acesso WHERE funcionario_id = ? AND usado_em IS NULL AND expira_em > datetime('now') LIMIT 1").get(m.id);
      return send(res, 200, funcionarioFormPage({
        user, flash: takeFlash(session.sessionId), funcionario, csrfToken: session.csrfToken,
        niveis: listNiveis(),
        lojas: canSeeAllLojas(user) ? db.prepare('SELECT * FROM lojas WHERE ativo = 1 ORDER BY nome ASC').all() : [],
        jaTemAcesso: !!funcionario.user_id,
        convitePendente: !!convitePendente,
        podeDarAcesso: hasManagementAccess(user),
      }));
    }

    if ((m = matchRoute('/funcionarios/:id', pathname)) && method === 'POST') {
      const funcionario = db.prepare('SELECT * FROM funcionarios WHERE id = ?').get(m.id);
      if (!funcionario) return notFound(res);
      if (!body.nome || !body.nome.trim()) {
        return send(res, 400, funcionarioFormPage({ user, flash: { type: 'error', message: 'Nome do funcionário é obrigatório.' }, funcionario: { ...funcionario, ...body }, csrfToken: session.csrfToken }));
      }
      const ativo = body.ativo === '0' ? 0 : 1;
      db.prepare('UPDATE funcionarios SET nome=?, funcao=?, telefone=?, observacoes=?, ativo=?, email=? WHERE id=?').run(
        body.nome.trim(), body.funcao || '', body.telefone || '', body.observacoes || '', ativo, (body.email || '').trim() || null, m.id
      );
      setFlash(session.sessionId, 'success', 'Funcionário atualizado.');
      return redirect(res, `/funcionarios/${m.id}/editar`);
    }

    // ---- Enviar convite de acesso a um funcionário ----
    if ((m = matchRoute('/funcionarios/:id/convite', pathname)) && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const funcionario = db.prepare('SELECT * FROM funcionarios WHERE id = ?').get(m.id);
      if (!funcionario) return notFound(res);
      const email = (funcionario.email || '').trim().toLowerCase();
      if (!email) {
        setFlash(session.sessionId, 'error', 'Cadastre um e-mail para o funcionário antes de enviar o convite.');
        return redirect(res, `/funcionarios/${m.id}/editar`);
      }
      if (funcionario.user_id) {
        setFlash(session.sessionId, 'error', 'Este funcionário já tem acesso ao sistema.');
        return redirect(res, `/funcionarios/${m.id}/editar`);
      }
      const jaUser = db.prepare('SELECT id FROM users WHERE lower(email) = ?').get(email);
      if (jaUser) {
        setFlash(session.sessionId, 'error', `Já existe um usuário com o e-mail ${email}. Use outro e-mail ou gerencie em Configurações → Usuários.`);
        return redirect(res, `/funcionarios/${m.id}/editar`);
      }
      const nivelId = toIntOrNull(body.nivel_id);
      if (!nivelId || !getNivel(nivelId)) {
        setFlash(session.sessionId, 'error', 'Selecione o nível de acesso do login.');
        return redirect(res, `/funcionarios/${m.id}/editar`);
      }
      const lojaId = canSeeAllLojas(user) ? toIntOrNull(body.loja_id) : user.loja_id;
      // invalida convites antigos e cria um novo
      db.prepare('DELETE FROM convites_acesso WHERE funcionario_id = ? AND usado_em IS NULL').run(m.id);
      const token = crypto.randomBytes(24).toString('hex');
      db.prepare(
        "INSERT INTO convites_acesso (funcionario_id, token, email, nivel_id, loja_id, expira_em) VALUES (?, ?, ?, ?, ?, datetime('now','+7 days'))"
      ).run(m.id, token, email, nivelId, lojaId || null);
      const link = `${baseUrlFromReq(req)}/convite/${token}`;
      let emailEnviado = false;
      if (mailConfigured()) {
        try {
          await sendMail({
            to: email,
            toName: funcionario.nome,
            subject: 'Seu acesso ao Golden SaaS',
            html: `<div style="font-family:Arial,sans-serif;color:#222;max-width:560px;"><h2 style="color:#8a6d1f;">Golden SaaS</h2><p>Olá, ${escapeHtml(funcionario.nome)}!</p><p>Você foi convidado a acessar o sistema. Clique no botão abaixo para validar seu e-mail e criar sua senha:</p><p><a href="${link}" style="display:inline-block;background:#c9a227;color:#111;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold;">Criar meu acesso</a></p><p style="color:#666;font-size:13px;">Ou copie e cole este link no navegador:<br>${link}</p><p style="color:#999;font-size:12px;">O link vale por 7 dias. Se não foi você, ignore este e-mail.</p></div>`,
            text: `Olá ${funcionario.nome}, crie seu acesso ao Golden SaaS: ${link}`,
          });
          emailEnviado = true;
        } catch (err) {
          console.error('[convite] Falha ao enviar e-mail:', err);
        }
      }
      setFlash(
        session.sessionId,
        'success',
        emailEnviado
          ? `Convite enviado para ${email}. O funcionário vai receber o link para criar a senha.`
          : `Convite gerado, mas o envio por e-mail não está disponível. Envie este link para o funcionário: ${link}`
      );
      return redirect(res, `/funcionarios/${m.id}/editar`);
    }

    // ---------------- ORÇAMENTOS ----------------
    if (pathname === '/orcamentos' && method === 'GET') {
      const statusFilter = url.searchParams.get('status') || '';
      let q = `SELECT o.*, c.nome as cliente_nome, b.marca, b.modelo
               FROM orcamentos o JOIN clientes c ON c.id = o.cliente_id
               LEFT JOIN bicicletas b ON b.id = o.bicicleta_id`;
      const params = [];
      if (statusFilter) { q += ' WHERE o.status = ?'; params.push(statusFilter); }
      q += ' ORDER BY o.created_at DESC';
      const orcamentos = db.prepare(q).all(...params);
      return send(res, 200, orcamentosListPage({ user, flash: takeFlash(session.sessionId), orcamentos, statusFilter }));
    }

    if (pathname === '/orcamentos/novo' && method === 'GET') {
      const clientes = db.prepare('SELECT * FROM clientes ORDER BY nome ASC').all();
      if (!clientes.length) {
        setFlash(session.sessionId, 'error', 'Cadastre um cliente antes de criar um orçamento.');
        return redirect(res, '/clientes');
      }
      const bicicletas = db.prepare('SELECT b.*, c.nome as cliente_nome FROM bicicletas b JOIN clientes c ON c.id=b.cliente_id ORDER BY b.created_at DESC').all();
      const pecasDisponiveis = canSeeAllLojas(user)
        ? db.prepare('SELECT id, nome, preco_venda, codigo_barras, foto_caminho FROM pecas ORDER BY nome ASC').all()
        : db.prepare('SELECT id, nome, preco_venda, codigo_barras, foto_caminho FROM pecas WHERE loja_id = ? ORDER BY nome ASC').all(user.loja_id);
      const servicosDisponiveis = db.prepare('SELECT id, nome, valor FROM tipos_servico WHERE ativo = 1 ORDER BY nome ASC').all();
      return send(res, 200, orcamentoFormPage({ user, flash: takeFlash(session.sessionId), clientes, bicicletas, csrfToken: session.csrfToken, defaultClienteId: url.searchParams.get('cliente_id'), pecasDisponiveis, servicosDisponiveis }));
    }

    if (pathname === '/orcamentos' && method === 'POST') {
      if (!body.cliente_id) {
        const clientes = db.prepare('SELECT * FROM clientes ORDER BY nome ASC').all();
        const bicicletas = db.prepare('SELECT b.*, c.nome as cliente_nome FROM bicicletas b JOIN clientes c ON c.id=b.cliente_id ORDER BY b.created_at DESC').all();
        const pecasDisponiveis = canSeeAllLojas(user)
          ? db.prepare('SELECT id, nome, preco_venda, codigo_barras, foto_caminho FROM pecas ORDER BY nome ASC').all()
          : db.prepare('SELECT id, nome, preco_venda, codigo_barras, foto_caminho FROM pecas WHERE loja_id = ? ORDER BY nome ASC').all(user.loja_id);
        const servicosDisponiveis = db.prepare('SELECT id, nome, valor FROM tipos_servico WHERE ativo = 1 ORDER BY nome ASC').all();
        return send(res, 400, orcamentoFormPage({ user, flash: { type: 'error', message: 'Selecione o cliente.' }, clientes, bicicletas, csrfToken: session.csrfToken, pecasDisponiveis, servicosDisponiveis }));
      }
      const numero = nextOrcamentoNumber();
      const bicicletaId = body.bicicleta_id ? toIntOrNull(body.bicicleta_id) : null;
      const info = db
        .prepare('INSERT INTO orcamentos (numero, cliente_id, bicicleta_id, validade, observacoes) VALUES (?, ?, ?, ?, ?)')
        .run(numero, body.cliente_id, bicicletaId, body.validade || null, body.observacoes || '');
      const orcId = info.lastInsertRowid;
      // Itens adicionados já na tela de criação (uma tela só).
      let itensNovos = [];
      try {
        const parsed = JSON.parse(body.itens_json || '[]');
        if (Array.isArray(parsed)) itensNovos = parsed;
      } catch (e) {
        itensNovos = [];
      }
      let qtdItens = 0;
      if (itensNovos.length) {
        const insItem = db.prepare('INSERT INTO orcamento_itens (orcamento_id, tipo, nome, quantidade, preco_unitario) VALUES (?, ?, ?, ?, ?)');
        for (const it of itensNovos) {
          const nome = String(it.nome || '').trim();
          const preco = Number(it.preco);
          const qtd = Math.max(1, parseInt(it.qtd, 10) || 1);
          const tipo = it.tipo === 'produto' ? 'produto' : 'servico';
          if (!nome || !isFinite(preco) || preco < 0) continue;
          insItem.run(orcId, tipo, nome, qtd, preco);
          qtdItens++;
        }
        if (qtdItens) recomputeOrcamentoTotal(orcId);
      }
      setFlash(
        session.sessionId,
        'success',
        qtdItens
          ? `Orçamento ${numero} criado com ${qtdItens} ${qtdItens === 1 ? 'item' : 'itens'}.`
          : `Orçamento ${numero} criado. Adicione os itens abaixo.`
      );
      return redirect(res, `/orcamentos/${orcId}`);
    }

    if ((m = matchRoute('/orcamentos/:id/itens/:itemId/excluir', pathname)) && method === 'POST') {
      const o = db.prepare('SELECT status FROM orcamentos WHERE id = ?').get(m.id);
      if (o && o.status === 'aberto') {
        db.prepare('DELETE FROM orcamento_itens WHERE id = ? AND orcamento_id = ?').run(m.itemId, m.id);
        recomputeOrcamentoTotal(m.id);
        setFlash(session.sessionId, 'success', 'Item removido.');
      }
      return redirect(res, `/orcamentos/${m.id}`);
    }

    if ((m = matchRoute('/orcamentos/:id/itens', pathname)) && method === 'POST') {
      const o = db.prepare('SELECT * FROM orcamentos WHERE id = ?').get(m.id);
      if (!o) return notFound(res);
      if (o.status !== 'aberto') {
        setFlash(session.sessionId, 'error', 'Só é possível editar itens de um orçamento aberto.');
        return redirect(res, `/orcamentos/${m.id}`);
      }
      const nome = (body.nome || '').trim();
      const preco = toFloatOrNull(body.preco_unitario);
      const qtd = toIntOrNull(body.quantidade) || 1;
      const tipo = body.tipo === 'produto' ? 'produto' : 'servico';
      if (!nome) {
        setFlash(session.sessionId, 'error', 'Informe a descrição do item.');
        return redirect(res, `/orcamentos/${m.id}`);
      }
      if (preco === null || preco < 0 || qtd < 1) {
        setFlash(session.sessionId, 'error', 'Quantidade ou valor inválido.');
        return redirect(res, `/orcamentos/${m.id}`);
      }
      db.prepare('INSERT INTO orcamento_itens (orcamento_id, tipo, nome, quantidade, preco_unitario) VALUES (?, ?, ?, ?, ?)').run(m.id, tipo, nome, qtd, preco);
      recomputeOrcamentoTotal(m.id);
      setFlash(session.sessionId, 'success', 'Item adicionado ao orçamento.');
      return redirect(res, `/orcamentos/${m.id}`);
    }

    if ((m = matchRoute('/orcamentos/:id/aprovar', pathname)) && method === 'POST') {
      const o = db.prepare('SELECT status FROM orcamentos WHERE id = ?').get(m.id);
      if (!o) return notFound(res);
      if (o.status === 'aberto') {
        db.prepare("UPDATE orcamentos SET status='aprovado', updated_at=datetime('now') WHERE id=?").run(m.id);
        setFlash(session.sessionId, 'success', 'Orçamento aprovado. Agora você pode convertê-lo em O.S.');
      }
      return redirect(res, `/orcamentos/${m.id}`);
    }

    if ((m = matchRoute('/orcamentos/:id/recusar', pathname)) && method === 'POST') {
      const o = db.prepare('SELECT status FROM orcamentos WHERE id = ?').get(m.id);
      if (!o) return notFound(res);
      if (o.status === 'aberto') {
        db.prepare("UPDATE orcamentos SET status='recusado', updated_at=datetime('now') WHERE id=?").run(m.id);
        setFlash(session.sessionId, 'success', 'Orçamento marcado como recusado.');
      }
      return redirect(res, `/orcamentos/${m.id}`);
    }

    if ((m = matchRoute('/orcamentos/:id/reabrir', pathname)) && method === 'POST') {
      const o = db.prepare('SELECT status FROM orcamentos WHERE id = ?').get(m.id);
      if (!o) return notFound(res);
      if (o.status === 'recusado') {
        db.prepare("UPDATE orcamentos SET status='aberto', updated_at=datetime('now') WHERE id=?").run(m.id);
        setFlash(session.sessionId, 'success', 'Orçamento reaberto.');
      }
      return redirect(res, `/orcamentos/${m.id}`);
    }

    if ((m = matchRoute('/orcamentos/:id/converter', pathname)) && method === 'POST') {
      const o = db.prepare('SELECT * FROM orcamentos WHERE id = ?').get(m.id);
      if (!o) return notFound(res);
      if (o.status !== 'aprovado') {
        setFlash(session.sessionId, 'error', 'Só é possível converter um orçamento aprovado.');
        return redirect(res, `/orcamentos/${m.id}`);
      }
      if (o.convertido_os_id) {
        setFlash(session.sessionId, 'error', 'Este orçamento já foi convertido em O.S.');
        return redirect(res, `/orcamentos/${m.id}`);
      }
      if (!o.bicicleta_id) {
        setFlash(session.sessionId, 'error', 'Defina um veículo no orçamento antes de converter em O.S. (a O.S. exige um veículo).');
        return redirect(res, `/orcamentos/${m.id}`);
      }
      const itens = db.prepare('SELECT * FROM orcamento_itens WHERE orcamento_id = ?').all(m.id);
      const servicos = itens.filter((i) => i.tipo === 'servico');
      const produtos = itens.filter((i) => i.tipo === 'produto');
      const valorPecas = produtos.reduce((s, i) => s + i.quantidade * i.preco_unitario, 0);
      // resumo dos produtos pro diagnóstico, já que a conversão NÃO mexe no estoque
      const resumoProd = produtos.length
        ? `Produtos previstos (orçamento ${o.numero}) — retire do estoque ao usar:\n` +
          produtos.map((p) => `- ${p.nome} x${p.quantidade} = ${(p.quantidade * p.preco_unitario).toFixed(2)}`).join('\n')
        : '';
      const diagnostico = [o.observacoes || '', resumoProd].filter(Boolean).join('\n\n');
      const numero = nextOSNumber();
      const info = db
        .prepare(
          `INSERT INTO ordens_servico (numero, cliente_id, bicicleta_id, status, checklist_json, problema_relatado, diagnostico, servicos_realizados, valor_pecas, valor_mao_obra, valor_estimado)
           VALUES (?, ?, ?, 'orcamento', ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(numero, o.cliente_id, o.bicicleta_id, JSON.stringify([]), '', diagnostico, '', valorPecas, 0, valorPecas);
      const osId = info.lastInsertRowid;
      const insS = db.prepare('INSERT INTO os_servicos (ordem_servico_id, tipo_servico_id, nome_servico, valor) VALUES (?, ?, ?, ?)');
      for (const s of servicos) insS.run(osId, s.tipo_servico_id || null, s.nome, s.quantidade * s.preco_unitario);
      recomputeValorMaoObra(osId);
      db.prepare("UPDATE orcamentos SET status='convertido', convertido_os_id=?, updated_at=datetime('now') WHERE id=?").run(osId, m.id);
      setFlash(session.sessionId, 'success', `Orçamento ${o.numero} convertido na Ordem de Serviço ${numero}.`);
      return redirect(res, `/os/${osId}`);
    }

    if ((m = matchRoute('/orcamentos/:id', pathname)) && method === 'GET') {
      const orcamento = db
        .prepare(
          `SELECT o.*, c.nome as cliente_nome, b.marca, b.modelo FROM orcamentos o
           JOIN clientes c ON c.id = o.cliente_id LEFT JOIN bicicletas b ON b.id = o.bicicleta_id WHERE o.id = ?`
        )
        .get(m.id);
      if (!orcamento) return notFound(res);
      const itens = db.prepare('SELECT * FROM orcamento_itens WHERE orcamento_id = ? ORDER BY created_at ASC').all(m.id);
      const pecasDisponiveis = canSeeAllLojas(user)
        ? db.prepare('SELECT * FROM pecas ORDER BY nome ASC').all()
        : db.prepare('SELECT * FROM pecas WHERE loja_id = ? ORDER BY nome ASC').all(user.loja_id);
      const servicosDisponiveis = db.prepare('SELECT * FROM tipos_servico WHERE ativo = 1 ORDER BY nome ASC').all();
      return send(res, 200, orcamentoShowPage({ user, flash: takeFlash(session.sessionId), orcamento, itens, pecasDisponiveis, servicosDisponiveis, csrfToken: session.csrfToken }));
    }

    // ---------------- RELATÓRIOS ----------------
    // ---------------- COMISSÕES: pagar / confirmar ----------------
    if (pathname === '/comissoes/pagar' && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const vendId = toIntOrNull(body.vendedor_id);
      const de = /^\d{4}-\d{2}-\d{2}$/.test(body.de || '') ? body.de : null;
      const ate = /^\d{4}-\d{2}-\d{2}$/.test(body.ate || '') ? body.ate : null;
      const { loja } = lojaDaComissao(user, toIntOrNull(body.loja_id));
      const volta = `/comissoes?de=${encodeURIComponent(body.de || '')}&ate=${encodeURIComponent(body.ate || '')}&loja=${body.volta_loja === 'todas' ? 'todas' : (loja ? loja.id : 'todas')}`;
      if (!loja || String(loja.id) !== String(toIntOrNull(body.loja_id))) { setFlash(session.sessionId, 'error', 'Loja inválida para este pagamento.'); return redirect(res, volta); }
      if (!vendId || !de || !ate || de > ate) { setFlash(session.sessionId, 'error', 'Período ou vendedor inválido.'); return redirect(res, volta); }
      const forma = FORMAS_COMISSAO[body.forma_pagamento] ? body.forma_pagamento : null;
      if (!forma) { setFlash(session.sessionId, 'error', 'Escolha a forma de pagamento da comissão.'); return redirect(res, volta); }
      const dup = db.prepare("SELECT id FROM comissao_pagamentos WHERE vendedor_id = ? AND COALESCE(loja_id, 0) = ? AND status <> 'cancelado' AND periodo_de <= ? AND periodo_ate >= ?").get(vendId, loja.id, ate, de);
      if (dup) { setFlash(session.sessionId, 'error', 'Já existe pagamento de comissão desse vendedor nesta loja que cobre parte desse período. Cancele o anterior se precisar refazer.'); return redirect(res, volta); }
      const vendUser = db.prepare('SELECT id, name FROM users WHERE id = ?').get(vendId);
      if (!vendUser) { setFlash(session.sessionId, 'error', 'Funcionário não encontrado.'); return redirect(res, volta); }
      const calc = comissaoDoVendedor(vendId, de, ate, loja.id);
      const totalCalculado = calc ? calc.total : 0;
      // Valor do pagamento: o calculado, ou um valor digitado (ex.: % não configurado,
      // comissão dividida). Valor diferente do calculado exige justificativa.
      const valorDigitado = String(body.valor || '').trim();
      const valorNum = valorDigitado ? Number(valorDigitado.replace(/R\$/gi, '').replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')) : totalCalculado;
      const valorPago = Math.round((Number.isFinite(valorNum) ? valorNum : 0) * 100) / 100;
      if (valorPago <= 0) { setFlash(session.sessionId, 'error', `Informe o valor a pagar para ${vendUser.name} (o calculado no período é ${formatMoney(totalCalculado)}).`); return redirect(res, volta); }
      const manual = Math.abs(valorPago - totalCalculado) >= 0.01;
      if (manual && !(body.observacoes || '').trim()) { setFlash(session.sessionId, 'error', `O valor ${formatMoney(valorPago)} é diferente do calculado (${formatMoney(totalCalculado)}). Escreva o motivo no campo "Motivo" para registrar.`); return redirect(res, volta); }
      const c = calc ? { ...calc, total: valorPago } : { id: vendId, nome: vendUser.name, total: valorPago, baseMoto: 0, modoMoto: 'pct', pctMoto: 0, cMoto: 0, baseLoc: 0, pctLoc: 0, cLoc: 0, baseSeg: 0, pctSeg: 0, cSeg: 0, itens: [] };
      // Dinheiro sai do caixa: precisa ser o caixa aberto de quem está pagando, nesta loja.
      const sx = forma === 'dinheiro' ? sessaoCaixaAberta(user.id, loja.id) : null;
      if (forma === 'dinheiro' && !sx) { setFlash(session.sessionId, 'error', 'Para pagar em dinheiro, abra o seu caixa nesta loja (Financeiro → Abrir/fechar caixa). Ou escolha Pix/Transferência.'); return redirect(res, volta); }
      const detalhe = JSON.stringify({ baseMoto: c.baseMoto, modoMoto: c.modoMoto, pctMoto: c.pctMoto, cMoto: c.cMoto, baseLoc: c.baseLoc, pctLoc: c.pctLoc, cLoc: c.cLoc, baseSeg: c.baseSeg, pctSeg: c.pctSeg, cSeg: c.cSeg, itens: c.itens, valorCalculado: totalCalculado, valorManual: manual });
      const fmtD = (d) => d.split('-').reverse().join('/');
      const descricao = `COMISSÃO ${String(c.nome || '').toUpperCase()} (${fmtD(de)} a ${fmtD(ate)})`;
      db.exec('BEGIN');
      try {
        // Lança em Contas a Pagar (já como pago), na loja e com a forma de pagamento.
        const contaCom = db.prepare(
          "INSERT INTO contas_pagar (descricao, valor, vencimento, status, forma_pagamento, loja_id, fornecedor_id, observacoes, pago_em) VALUES (?, ?, date('now', '-3 hours'), 'pago', ?, ?, NULL, ?, datetime('now'))"
        ).run(descricao, c.total, FORMAS_COMISSAO[forma], loja.id, 'Lançado automaticamente por Financeiro → Comissões a pagar.');
        let movId = null;
        if (sx) {
          movId = db.prepare('INSERT INTO caixa_movimentos (tipo, valor, descricao, usuario_id, sessao_id, loja_id, forma) VALUES (?, ?, ?, ?, ?, ?, ?)')
            .run('sangria', c.total, descricao, user.id, sx.id, loja.id, 'dinheiro').lastInsertRowid;
        }
        db.prepare('INSERT INTO comissao_pagamentos (vendedor_id, periodo_de, periodo_ate, valor, detalhe, observacoes, pago_por, conta_pagar_id, loja_id, forma_pagamento, caixa_movimento_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(vendId, de, ate, c.total, detalhe, (body.observacoes || '').trim() || null, user.id, contaCom.lastInsertRowid, loja.id, forma, movId);
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
      setFlash(session.sessionId, 'success', `Pagamento de ${formatMoney(c.total)} (${FORMAS_COMISSAO[forma]}) registrado para ${c.nome} e lançado em Contas a Pagar como pago${sx ? ', com sangria no seu caixa' : ''}. Aguardando ele confirmar com a senha.`);
      return redirect(res, volta);
    }

    if ((m = matchRoute('/comissoes/:id/cancelar', pathname)) && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const pg = db.prepare('SELECT * FROM comissao_pagamentos WHERE id = ?').get(m.id);
      if (!pg) return notFound(res);
      const { loja: lojaPerm } = lojaDaComissao(user, pg.loja_id);
      if (pg.loja_id && (!lojaPerm || String(lojaPerm.id) !== String(pg.loja_id))) return forbidden(res);
      const volta = `/comissoes?de=${encodeURIComponent(pg.periodo_de)}&ate=${encodeURIComponent(pg.periodo_ate)}&loja=${body.volta_loja === 'todas' || !pg.loja_id ? 'todas' : pg.loja_id}`;
      if (pg.status !== 'aguardando') { setFlash(session.sessionId, 'error', 'Só dá para cancelar pagamento que ainda não foi confirmado pelo vendedor.'); return redirect(res, volta); }
      db.prepare("UPDATE comissao_pagamentos SET status = 'cancelado', cancelado_em = datetime('now') WHERE id = ?").run(m.id);
      if (pg.conta_pagar_id) db.prepare('DELETE FROM contas_pagar WHERE id = ?').run(pg.conta_pagar_id);
      // Se saiu do caixa em dinheiro e o caixa ainda está aberto, desfaz a sangria; se já fechou, avisa.
      let avisoCaixa = '';
      if (pg.caixa_movimento_id) {
        const mov = db.prepare('SELECT cm.id, s.status FROM caixa_movimentos cm LEFT JOIN caixa_sessoes s ON s.id = cm.sessao_id WHERE cm.id = ?').get(pg.caixa_movimento_id);
        if (mov && mov.status === 'aberto') db.prepare('DELETE FROM caixa_movimentos WHERE id = ?').run(mov.id);
        else if (mov) avisoCaixa = ' O caixa daquela sangria já foi fechado: devolva o dinheiro com um suprimento.';
      }
      setFlash(session.sessionId, 'success', 'Pagamento de comissão cancelado (e retirado de Contas a Pagar).' + avisoCaixa);
      return redirect(res, volta);
    }

    // Financeiro → Comissões a pagar (só Direção/Gerência): todas as lojas.
    if (pathname === '/comissoes' && method === 'GET') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const { de, ate } = relatorioPeriodo(url);
      const lojaParam = url.searchParams.get('loja');
      const { loja, lojas, todas } = lojaDaComissao(user, lojaParam === 'todas' ? 'todas' : toIntOrNull(lojaParam));
      let comissoes = { lista: [], locSemVendedor: 0 };
      let pagamentosCom = [];
      // Todos os funcionários ativos aparecem (com botão de pagar), mesmo sem comissão
      // calculada no período. Funcionário sem loja conta na loja principal.
      const lojaPrincipal = (db.prepare('SELECT MIN(id) AS id FROM lojas').get() || {}).id;
      const ativos = db.prepare('SELECT id, name, loja_id, comissao_moto_pct, comissao_moto_modo, comissao_locacao_pct, comissao_seguro_pct FROM users WHERE ativo = 1 ORDER BY name ASC').all();
      const completarFuncionarios = (lista, lj) => {
        for (const u of ativos) {
          if (String(u.loja_id || lojaPrincipal) !== String(lj.id)) continue;
          if (lista.some((c) => c.id === u.id && String(c.lojaId) === String(lj.id))) continue;
          const pct = (v) => (v != null && v !== '' ? Number(v) || 0 : 0);
          lista.push({ id: u.id, nome: u.name, lojaId: lj.id, lojaNome: lj.nome, modoMoto: u.comissao_moto_modo === 'tabela' ? 'tabela' : 'pct', qtdMoto: 0,
            pctMoto: pct(u.comissao_moto_pct), pctLoc: pct(u.comissao_locacao_pct), pctSeg: pct(u.comissao_seguro_pct),
            baseMoto: 0, baseSeg: 0, baseLoc: 0, cMoto: 0, cSeg: 0, cLoc: 0, total: 0, itens: [] });
        }
      };
      if (loja) {
        comissoes = calcularComissoes(user, de, ate, { lojaId: loja.id });
        comissoes.lista.forEach((c) => { c.lojaId = loja.id; c.lojaNome = loja.nome; });
        completarFuncionarios(comissoes.lista, loja);
        pagamentosCom = pagamentosComissao("cp.status <> 'cancelado' AND cp.periodo_de <= ? AND cp.periodo_ate >= ? AND COALESCE(cp.loja_id, 0) = ?", [ate, de, loja.id]);
      } else if (todas) {
        // Todas as lojas: uma linha por vendedor em cada loja (cada pagamento continua sendo de uma loja).
        for (const lj of lojas) {
          const r = calcularComissoes(user, de, ate, { lojaId: lj.id });
          r.lista.forEach((c) => { c.lojaId = lj.id; c.lojaNome = lj.nome; comissoes.lista.push(c); });
          completarFuncionarios(comissoes.lista, lj);
          comissoes.locSemVendedor = r.locSemVendedor;
        }
        comissoes.lista.sort((a, b) => b.total - a.total);
        pagamentosCom = pagamentosComissao("cp.status <> 'cancelado' AND cp.periodo_de <= ? AND cp.periodo_ate >= ?", [ate, de]);
      }
      return send(res, 200, comissoesPagarPage({ user, flash: takeFlash(session.sessionId), de, ate, comissoes, pagamentosCom, csrfToken: session.csrfToken, loja, lojas, todas: !!todas }));
    }

    // Locações sem vendedor: definir o vendedor em lote (só Direção/Gerência).
    if (pathname === '/comissoes/locacoes-sem-vendedor' && method === 'GET') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const { de, ate } = relatorioPeriodo(url);
      const locs = db.prepare(
        `SELECT l.id, l.data_saida, c.nome AS cliente_nome, f.identificacao AS modelo, pc.valor AS parcela_valor, pc.pago AS parcela_paga
         FROM locacoes l LEFT JOIN clientes c ON c.id = l.cliente_id LEFT JOIN frota f ON f.id = l.frota_id
         LEFT JOIN locacao_parcelas pc ON pc.locacao_id = l.id AND pc.numero = 1
         WHERE l.vendedor_id IS NULL AND date(l.data_saida) BETWEEN ? AND ? AND COALESCE(l.status, '') <> 'cancelada'
         ORDER BY l.data_saida ASC, l.id ASC`
      ).all(de, ate);
      const vendedores = db.prepare('SELECT id, name FROM users WHERE ativo = 1 ORDER BY name ASC').all();
      return send(res, 200, locacoesSemVendedorPage({ user, flash: takeFlash(session.sessionId), de, ate, locs, vendedores, csrfToken: session.csrfToken }));
    }
    if (pathname === '/comissoes/locacoes-sem-vendedor' && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const volta = `/comissoes/locacoes-sem-vendedor?de=${encodeURIComponent(body.de || '')}&ate=${encodeURIComponent(body.ate || '')}`;
      const vend = toIntOrNull(body.vendedor_id);
      const vendOk = vend ? db.prepare('SELECT id, name FROM users WHERE id = ? AND ativo = 1').get(vend) : null;
      const ids = (Array.isArray(body.loc_ids) ? body.loc_ids : [body.loc_ids]).map(toIntOrNull).filter(Boolean);
      if (!vendOk || !ids.length) { setFlash(session.sessionId, 'error', 'Escolha o vendedor e marque pelo menos uma locação.'); return redirect(res, volta); }
      // Só preenche quem ainda está sem vendedor (não troca vendedor já definido).
      const up = db.prepare('UPDATE locacoes SET vendedor_id = ? WHERE id = ? AND vendedor_id IS NULL');
      let n = 0;
      for (const id of ids) n += Number(up.run(vendOk.id, id).changes) || 0;
      setFlash(session.sessionId, 'success', `${n} locação(ões) agora com ${vendOk.name} como vendedor.`);
      return redirect(res, volta);
    }

    if (pathname === '/comissoes/pendentes.json' && method === 'GET') {
      const pend = db.prepare("SELECT id, valor, periodo_de, periodo_ate FROM comissao_pagamentos WHERE vendedor_id = ? AND status = 'aguardando' ORDER BY id").all(user.id);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify({ pendentes: pend }));
    }

    // Tabela de comissão por faixa de preço (só Direção/Gerência). Uma linha por faixa: "7000 200".
    if (pathname === '/comissoes/tabela' && method === 'GET') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const faixas = db.prepare('SELECT valor_minimo, comissao FROM comissao_faixas ORDER BY valor_minimo ASC').all();
      return send(res, 200, comissaoTabelaPage({ user, flash: takeFlash(session.sessionId), faixas, csrfToken: session.csrfToken }));
    }
    if (pathname === '/comissoes/tabela' && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const num = (t) => { const n = Number(String(t).replace(/R\$/gi, '').replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? n : NaN; };
      const linhas = String(body.faixas || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const novas = [];
      for (const l of linhas) {
        const partes = l.split(/[\s;=:]+/).filter(Boolean);
        const a = num(partes[0]), b = num(partes[1]);
        if (partes.length !== 2 || !(a > 0) || !(b >= 0)) {
          const faixas = db.prepare('SELECT valor_minimo, comissao FROM comissao_faixas ORDER BY valor_minimo ASC').all();
          return send(res, 400, comissaoTabelaPage({ user, flash: { type: 'error', message: `Linha inválida: "${l}". Use "preço comissão", por exemplo: 7000 200.` }, faixas, texto: body.faixas, csrfToken: session.csrfToken }));
        }
        novas.push([a, b]);
      }
      if (new Set(novas.map((x) => x[0])).size !== novas.length) {
        const faixas = db.prepare('SELECT valor_minimo, comissao FROM comissao_faixas ORDER BY valor_minimo ASC').all();
        return send(res, 400, comissaoTabelaPage({ user, flash: { type: 'error', message: 'Tem preço repetido na tabela.' }, faixas, texto: body.faixas, csrfToken: session.csrfToken }));
      }
      db.prepare('DELETE FROM comissao_faixas').run();
      const insF = db.prepare('INSERT INTO comissao_faixas (valor_minimo, comissao) VALUES (?, ?)');
      novas.forEach(([a, b]) => insF.run(a, b));
      setFlash(session.sessionId, 'success', 'Tabela de comissão salva. Vale para os relatórios de comissão que ainda não foram pagos.');
      return redirect(res, '/comissoes/tabela');
    }

    if (pathname === '/minhas-comissoes' && method === 'GET') {
      const { de, ate } = relatorioPeriodo(url);
      const minha = comissaoDoVendedor(user.id, de, ate);
      const pagamentos = pagamentosComissao('cp.vendedor_id = ? AND cp.status <> ?', [user.id, 'cancelado']);
      return send(res, 200, minhasComissoesPage({ user, flash: takeFlash(session.sessionId), de, ate, minha, pagamentos, csrfToken: session.csrfToken }));
    }

    if ((m = matchRoute('/comissoes/:id/confirmar', pathname)) && method === 'POST') {
      const pg = db.prepare('SELECT * FROM comissao_pagamentos WHERE id = ?').get(m.id);
      if (!pg || pg.vendedor_id !== user.id) return notFound(res);
      if (pg.status !== 'aguardando') { setFlash(session.sessionId, 'error', 'Esse pagamento não está aguardando confirmação.'); return redirect(res, '/minhas-comissoes'); }
      const agora = Date.now();
      const t = (tentativasConfirmacao.get(user.id) || []).filter((x) => agora - x < 15 * 60 * 1000);
      if (t.length >= 5) { setFlash(session.sessionId, 'error', 'Muitas tentativas de senha. Aguarde 15 minutos.'); return redirect(res, '/minhas-comissoes'); }
      const u = db.prepare('SELECT password_hash, password_salt FROM users WHERE id = ?').get(user.id);
      const hash = hashPassword(String(body.senha || ''), u.password_salt);
      const a = Buffer.from(hash, 'hex');
      const b = Buffer.from(u.password_hash || '', 'hex');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        t.push(agora); tentativasConfirmacao.set(user.id, t);
        setFlash(session.sessionId, 'error', 'Senha incorreta. O recebimento não foi confirmado.');
        return redirect(res, '/minhas-comissoes');
      }
      tentativasConfirmacao.delete(user.id);
      db.prepare("UPDATE comissao_pagamentos SET status = 'confirmado', confirmado_em = datetime('now') WHERE id = ? AND status = 'aguardando'").run(m.id);
      setFlash(session.sessionId, 'success', `Recebimento de ${formatMoney(pg.valor)} confirmado.`);
      return redirect(res, '/minhas-comissoes');
    }

    if (pathname === '/relatorios' && method === 'GET') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const { de, ate } = relatorioPeriodo(url);
      const { osRows, vendas, receb, pagam } = queryRelatorios(user, de, ate);
      const osTotal = osRows.reduce((s, o) => s + o.valor, 0);
      const vendasTotal = vendas.reduce((s, v) => s + (Number(v.valor_total) || 0), 0);
      const recebido = receb.reduce((s, r) => s + (Number(r.valor) || 0), 0);
      const pago = pagam.reduce((s, p) => s + (Number(p.valor) || 0), 0);
      const porVendedor = {};
      for (const v of vendas) {
        const nome = v.vendedor_nome || '— sem vendedor —';
        if (!porVendedor[nome]) porVendedor[nome] = { nome, qtd: 0, total: 0 };
        porVendedor[nome].qtd += 1;
        porVendedor[nome].total += Number(v.valor_total) || 0;
      }
      const vendasPorVendedor = Object.values(porVendedor).sort((a, b) => b.total - a.total);
      const locacoesRel = db.prepare(
        `SELECT l.*, c.nome cliente_nome, f.identificacao modelo
         FROM locacoes l LEFT JOIN clientes c ON c.id=l.cliente_id LEFT JOIN frota f ON f.id=l.frota_id
         WHERE date(l.data_saida) BETWEEN ? AND ? ORDER BY l.data_saida ASC, l.id ASC`
      ).all(de, ate);
      const locacoesRelTotal = locacoesRel.reduce((s, l) => s + (Number(l.valor_combinado) || 0), 0);
      // Quem é de uma loja só vê as comissões da própria loja.
      const lojaRel = canSeeAllLojas(user) ? null : user.loja_id;
      const comissoes = calcularComissoes(user, de, ate, lojaRel ? { lojaId: lojaRel } : {});
      const pagamentosCom = lojaRel
        ? pagamentosComissao("cp.status <> 'cancelado' AND cp.periodo_de <= ? AND cp.periodo_ate >= ? AND cp.loja_id = ?", [ate, de, lojaRel])
        : pagamentosComissao("cp.status <> 'cancelado' AND cp.periodo_de <= ? AND cp.periodo_ate >= ?", [ate, de]);
      return send(res, 200, relatoriosPage({
        user,
        flash: takeFlash(session.sessionId),
        de,
        ate,
        comissoes,
        pagamentosCom,
        csrfToken: session.csrfToken,
        osList: osRows,
        osTotal,
        vendasList: vendas,
        vendasTotal,
        vendasPorVendedor,
        locacoesList: locacoesRel,
        locacoesTotal: locacoesRelTotal,
        recebido,
        pago,
        resultado: recebido - pago,
      }));
    }

    if (pathname === '/relatorios/export' && method === 'GET') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const { de, ate } = relatorioPeriodo(url);
      const tipo = url.searchParams.get('tipo');
      const money = (v) => (Number(v) || 0).toFixed(2).replace('.', ',');
      const dataBR = (s) => (s ? String(s).slice(0, 10).split('-').reverse().join('/') : '');
      const { osRows, vendas, receb, pagam } = queryRelatorios(user, de, ate);
      if (tipo === 'os') {
        return sendCsv(
          res,
          `os_${de}_a_${ate}.csv`,
          ['Número', 'Entrada', 'Cliente', 'Veículo', 'Técnico', 'Status', 'Produtos (R$)', 'Mão de obra (R$)', 'Valor total (R$)'],
          osRows.map((o) => [
            o.numero, dataBR(o.data_entrada), o.cliente_nome, `${o.marca || ''} ${o.modelo || ''}`.trim(),
            o.tecnico_nome || '', STATUS_LABELS[o.status] || o.status, money(o.valor_pecas), money(o.valor_mao_obra), money(o.valor),
          ])
        );
      }
      if (tipo === 'vendas') {
        return sendCsv(
          res,
          `vendas_${de}_a_${ate}.csv`,
          ['Número', 'Data', 'Cliente', 'Vendedor', 'Status', 'Forma de pagamento', 'Valor total (R$)'],
          vendas.map((v) => [v.numero, dataBR(v.created_at), v.cliente_nome, v.vendedor_nome || '', v.status, v.forma_pagamento || '', money(v.valor_total)])
        );
      }
      if (tipo === 'recebimentos') {
        return sendCsv(
          res,
          `recebimentos_${de}_a_${ate}.csv`,
          ['Recebido em', 'Descrição', 'Cliente', 'Valor (R$)'],
          receb.map((r) => [dataBR(r.recebido_em), r.descricao, r.cliente_nome || '', money(r.valor)])
        );
      }
      if (tipo === 'pagamentos') {
        return sendCsv(
          res,
          `pagamentos_${de}_a_${ate}.csv`,
          ['Pago em', 'Descrição', 'Fornecedor', 'Valor (R$)'],
          pagam.map((p) => [dataBR(p.pago_em), p.descricao, p.fornecedor_nome || '', money(p.valor)])
        );
      }
      return redirect(res, '/relatorios');
    }

    // ---------------- TIPOS DE SERVIÇO ----------------
    if (pathname === '/servicos' && method === 'GET') {
      const servicos = db.prepare('SELECT * FROM tipos_servico ORDER BY nome ASC').all();
      return send(res, 200, tiposServicoListPage({ user, flash: takeFlash(session.sessionId), servicos }));
    }

    if (pathname === '/servicos/novo' && method === 'GET') {
      if (!hasManagementAccess(user)) return forbidden(res); // cadastro de serviço: só Direção/Gerência
      return send(res, 200, tipoServicoFormPage({ user, flash: takeFlash(session.sessionId), servico: null, csrfToken: session.csrfToken }));
    }

    if (pathname === '/servicos' && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res); // cadastro de serviço: só Direção/Gerência
      const valor = toFloatOrNull(body.valor);
      if (!body.nome || !body.nome.trim() || valor === null) {
        return send(res, 400, tipoServicoFormPage({ user, flash: { type: 'error', message: 'Nome e valor são obrigatórios.' }, servico: body, csrfToken: session.csrfToken }));
      }
      db.prepare('INSERT INTO tipos_servico (nome, categoria, valor) VALUES (?, ?, ?)').run(body.nome.trim(), body.categoria || '', valor);
      setFlash(session.sessionId, 'success', 'Tipo de serviço cadastrado.');
      return redirect(res, '/servicos');
    }

    if ((m = matchRoute('/servicos/:id/editar', pathname)) && method === 'GET') {
      if (!hasManagementAccess(user)) return forbidden(res); // cadastro de serviço: só Direção/Gerência
      const servico = db.prepare('SELECT * FROM tipos_servico WHERE id = ?').get(m.id);
      if (!servico) return notFound(res);
      return send(res, 200, tipoServicoFormPage({ user, flash: takeFlash(session.sessionId), servico, csrfToken: session.csrfToken }));
    }

    if ((m = matchRoute('/servicos/:id', pathname)) && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res); // cadastro de serviço: só Direção/Gerência
      const servico = db.prepare('SELECT * FROM tipos_servico WHERE id = ?').get(m.id);
      if (!servico) return notFound(res);
      const valor = toFloatOrNull(body.valor);
      if (!body.nome || !body.nome.trim() || valor === null) {
        return send(res, 400, tipoServicoFormPage({ user, flash: { type: 'error', message: 'Nome e valor são obrigatórios.' }, servico: { ...servico, ...body }, csrfToken: session.csrfToken }));
      }
      const ativo = body.ativo === '0' ? 0 : 1;
      db.prepare('UPDATE tipos_servico SET nome=?, categoria=?, valor=?, ativo=? WHERE id=?').run(
        body.nome.trim(), body.categoria || '', valor, ativo, m.id
      );
      setFlash(session.sessionId, 'success', 'Tipo de serviço atualizado.');
      return redirect(res, '/servicos');
    }

    // ---------------- CONTRATOS (assinatura online) ----------------
    // Rotas públicas (o cliente abre pelo link, sem estar logado) vêm primeiro.
    if ((m = matchRoute('/contratos/assinar/:token/arquivo', pathname)) && method === 'GET') {
      const contrato = db.prepare('SELECT * FROM contratos WHERE token = ?').get(m.token);
      if (!contrato) return notFound(res);
      const tipo = url.searchParams.get('tipo');
      const caminho = tipo === 'original' ? contrato.arquivo_original : contrato.arquivo_assinado || contrato.arquivo_original;
      const fullPath = resolveUploadPath(caminho);
      if (!fullPath || !fs.existsSync(fullPath)) return notFound(res);
      res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline; filename="contrato.pdf"' });
      fs.createReadStream(fullPath).pipe(res);
      return;
    }

    if ((m = matchRoute('/contratos/assinar/:token', pathname)) && method === 'GET') {
      const contrato = db.prepare('SELECT * FROM contratos WHERE token = ?').get(m.token);
      if (!contrato) return notFound(res);
      if (contrato.status !== 'pendente') return send(res, 200, contratoJaProcessadoPage({ status: contrato.status }));
      const cliente = db.prepare('SELECT * FROM clientes WHERE id = ?').get(contrato.cliente_id);
      return send(res, 200, contratoAssinarPage({ contrato, cliente }));
    }

    if ((m = matchRoute('/contratos/assinar/:token', pathname)) && method === 'POST') {
      const contrato = db.prepare('SELECT * FROM contratos WHERE token = ?').get(m.token);
      if (!contrato) return notFound(res);
      if (contrato.status !== 'pendente') return send(res, 200, contratoJaProcessadoPage({ status: contrato.status }));
      const cliente = db.prepare('SELECT * FROM clientes WHERE id = ?').get(contrato.cliente_id);

      const nome = (body.nome || '').trim();
      const documento = (body.documento || '').trim();
      const assinaturaBuffer = decodePngDataUrl(body.assinatura_png);
      if (!nome || !documento || !assinaturaBuffer) {
        return send(res, 400, contratoAssinarPage({
          contrato, cliente, error: 'Preencha nome, documento e desenhe a assinatura antes de confirmar.',
        }));
      }

      const assinadoEm = new Date().toISOString().slice(0, 19).replace('T', ' ');
      const ip = clientIp(req);
      const userAgent = req.headers['user-agent'] || '';

      db.prepare(
        `UPDATE contratos SET status='assinado', assinante_nome=?, assinante_documento=?, assinante_ip=?, assinante_user_agent=?, assinado_em=? WHERE id=?`
      ).run(nome, documento, ip, userAgent, assinadoEm, contrato.id);
      const contratoAtualizado = db.prepare('SELECT * FROM contratos WHERE id = ?').get(contrato.id);

      try {
        const originalPath = resolveUploadPath(contrato.arquivo_original);
        const originalBuffer = fs.readFileSync(originalPath);
        const pdfAssinadoBuffer = await gerarPdfAssinado({
          originalBuffer,
          contrato: contratoAtualizado,
          clienteNome: cliente.nome,
          assinaturaPngBuffer: assinaturaBuffer,
        });
        const caminhoAssinado = saveBufferAsUpload('contrato', contrato.id, pdfAssinadoBuffer, 'contrato-assinado.pdf');
        db.prepare('UPDATE contratos SET arquivo_assinado = ? WHERE id = ?').run(caminhoAssinado, contrato.id);
      } catch (err) {
        console.error('[contratos] Falha ao gerar PDF assinado (o aceite já foi registrado no banco):', err);
      }

      if (cliente.email && mailConfigured()) {
        try {
          await sendMail({
            to: cliente.email,
            toName: cliente.nome,
            subject: `Contrato assinado: ${contrato.titulo} - Golden SaaS`,
            html: `<p>Olá ${escapeHtml(cliente.nome)}, confirmamos o recebimento da sua assinatura no documento "${escapeHtml(contrato.titulo)}" em ${assinadoEm}.</p>`,
            text: `Confirmamos o recebimento da sua assinatura no documento "${contrato.titulo}" em ${assinadoEm}.`,
          });
        } catch (err) {
          console.error('[contratos] Falha ao enviar e-mail de confirmação:', err);
        }
      }

      const contratoFinal = db.prepare('SELECT * FROM contratos WHERE id = ?').get(contrato.id);
      return send(res, 200, contratoAssinadoPage({ contrato: contratoFinal }));
    }

    // Rotas administrativas (dentro do sistema, exigem login).
    if (pathname === '/contratos' && method === 'GET') {
      const contratos = db
        .prepare(
          `SELECT ct.*, c.nome as cliente_nome FROM contratos ct JOIN clientes c ON c.id = ct.cliente_id ORDER BY ct.created_at DESC`
        )
        .all();
      return send(res, 200, contratosListPage({ user, flash: takeFlash(session.sessionId), contratos, baseUrl: baseUrlFromReq(req) }));
    }

    if (pathname === '/contratos/novo' && method === 'GET') {
      const clientes = db.prepare('SELECT * FROM clientes ORDER BY nome ASC').all();
      return send(res, 200, contratoFormPage({
        user, flash: takeFlash(session.sessionId), clientes, csrfToken: session.csrfToken,
        clienteFixoId: url.searchParams.get('cliente_id'),
      }));
    }

    if (pathname === '/contratos' && method === 'POST') {
      const clientes = db.prepare('SELECT * FROM clientes ORDER BY nome ASC').all();
      const cliente = body.cliente_id ? db.prepare('SELECT * FROM clientes WHERE id = ?').get(body.cliente_id) : null;
      const arquivo = files.find((f) => f.fieldName === 'arquivo');
      if (!cliente || !body.titulo || !body.titulo.trim() || !arquivo || !arquivo.data || !arquivo.data.length) {
        return send(res, 400, contratoFormPage({
          user, flash: { type: 'error', message: 'Selecione o cliente, o título e um arquivo PDF válido.' },
          clientes, csrfToken: session.csrfToken, clienteFixoId: body.cliente_id,
        }));
      }
      const token = novoContratoToken();
      const info = db
        .prepare('INSERT INTO contratos (cliente_id, titulo, token, criado_por) VALUES (?, ?, ?, ?)')
        .run(cliente.id, body.titulo.trim(), token, user.id);
      const contratoId = info.lastInsertRowid;
      const saved = saveDocumentFile('contrato', contratoId, arquivo);
      if (!saved) {
        db.prepare('DELETE FROM contratos WHERE id = ?').run(contratoId);
        return send(res, 400, contratoFormPage({
          user, flash: { type: 'error', message: 'Não foi possível salvar o arquivo. Confira se é um PDF válido (até 20MB).' },
          clientes, csrfToken: session.csrfToken, clienteFixoId: body.cliente_id,
        }));
      }
      const hash = sha256Hex(arquivo.data);
      db.prepare('UPDATE contratos SET arquivo_original = ?, hash_original = ? WHERE id = ?').run(saved.caminho_arquivo, hash, contratoId);
      setFlash(session.sessionId, 'success', 'Contrato cadastrado. Copie o link ou envie por e-mail/WhatsApp na tela do contrato.');
      return redirect(res, `/contratos/${contratoId}`);
    }

    if ((m = matchRoute('/contratos/:id', pathname)) && method === 'GET') {
      const contrato = db.prepare('SELECT * FROM contratos WHERE id = ?').get(m.id);
      if (!contrato) return notFound(res);
      const cliente = db.prepare('SELECT * FROM clientes WHERE id = ?').get(contrato.cliente_id);
      return send(res, 200, contratoShowPage({
        user, flash: takeFlash(session.sessionId), contrato, cliente, csrfToken: session.csrfToken,
        baseUrl: baseUrlFromReq(req), emailIsConfigured: mailConfigured(),
      }));
    }

    if ((m = matchRoute('/contratos/:id/arquivo', pathname)) && method === 'GET') {
      const contrato = db.prepare('SELECT * FROM contratos WHERE id = ?').get(m.id);
      if (!contrato) return notFound(res);
      const tipo = url.searchParams.get('tipo');
      const caminho = tipo === 'original' ? contrato.arquivo_original : contrato.arquivo_assinado || contrato.arquivo_original;
      const fullPath = resolveUploadPath(caminho);
      if (!fullPath || !fs.existsSync(fullPath)) return notFound(res);
      res.writeHead(200, { 'Content-Type': 'application/pdf' });
      fs.createReadStream(fullPath).pipe(res);
      return;
    }

    if ((m = matchRoute('/contratos/:id/enviar-email', pathname)) && method === 'POST') {
      const contrato = db.prepare('SELECT * FROM contratos WHERE id = ?').get(m.id);
      if (!contrato) return notFound(res);
      const cliente = db.prepare('SELECT * FROM clientes WHERE id = ?').get(contrato.cliente_id);
      if (!cliente.email) {
        setFlash(session.sessionId, 'error', 'Cliente sem e-mail cadastrado.');
        return redirect(res, `/contratos/${m.id}`);
      }
      const link = `${baseUrlFromReq(req)}/contratos/assinar/${contrato.token}`;
      try {
        await sendMail({
          to: cliente.email,
          toName: cliente.nome,
          subject: `Contrato para assinatura: ${contrato.titulo} - Golden SaaS`,
          html: `<p>Olá ${escapeHtml(cliente.nome)}, segue o link para ler e assinar online o contrato "${escapeHtml(contrato.titulo)}":</p><p><a href="${link}">${link}</a></p>`,
          text: `Segue o link para ler e assinar online o contrato "${contrato.titulo}": ${link}`,
        });
        setFlash(session.sessionId, 'success', `E-mail enviado para ${cliente.email}.`);
      } catch (err) {
        console.error('[contratos] Falha ao enviar e-mail:', err);
        setFlash(session.sessionId, 'error', 'Falha ao enviar e-mail: ' + (err && err.message ? err.message : 'erro desconhecido.'));
      }
      return redirect(res, `/contratos/${m.id}`);
    }

    if ((m = matchRoute('/contratos/:id/cancelar', pathname)) && method === 'POST') {
      const contrato = db.prepare('SELECT * FROM contratos WHERE id = ?').get(m.id);
      if (!contrato) return notFound(res);
      db.prepare("UPDATE contratos SET status = 'cancelado' WHERE id = ?").run(m.id);
      setFlash(session.sessionId, 'success', 'Contrato cancelado.');
      return redirect(res, `/contratos/${m.id}`);
    }

    // ---------------- CONTAS A PAGAR ----------------
    // ---------------- FINANCEIRO (resumo consolidado) ----------------
    if (pathname === '/financeiro/caixa-especie' && method === 'GET') {
      const { de, ate } = relatorioPeriodo(url);
      const lojaParam = url.searchParams.get('loja');
      const { loja, lojas, todas } = lojaDaComissao(user, lojaParam === 'todas' ? 'todas' : toIntOrNull(lojaParam));
      const lojasAlvo = loja ? [loja] : (todas ? lojas : []);
      const ids = new Set(lojasAlvo.map((l) => String(l.id)));
      // Dinheiro que entrou, comissão paga em dinheiro (sai do caixa) e o que o diretor recolheu.
      const COM = 'EXISTS (SELECT 1 FROM comissao_pagamentos cp WHERE cp.caixa_movimento_id = cm.id)';
      const tipoCx = `CASE WHEN cm.tipo = 'entrada' THEN 'entrada' WHEN cm.tipo = 'fechamento' THEN 'fechamento' WHEN cm.tipo = 'sangria' AND ${COM} THEN 'comissao' WHEN cm.tipo = 'sangria' AND cm.destino = 'despesa' THEN 'despesa' END`;
      const resumo = db.prepare(
        `SELECT cm.loja_id,
                COALESCE(SUM(CASE WHEN ${tipoCx} = 'entrada' AND date(cm.created_at, '-3 hours') BETWEEN ? AND ? THEN cm.valor END), 0) AS entrou,
                COALESCE(SUM(CASE WHEN ${tipoCx} = 'comissao' AND date(cm.created_at, '-3 hours') BETWEEN ? AND ? THEN cm.valor END), 0) AS comissao,
                COALESCE(SUM(CASE WHEN ${tipoCx} = 'despesa' AND date(cm.created_at, '-3 hours') BETWEEN ? AND ? THEN cm.valor END), 0) AS despesa,
                COALESCE(SUM(CASE WHEN ${tipoCx} = 'fechamento' AND date(cm.created_at, '-3 hours') BETWEEN ? AND ? THEN cm.valor END), 0) AS recebido,
                COALESCE(SUM(CASE WHEN date(cm.created_at, '-3 hours') <= ? THEN
                  CASE ${tipoCx} WHEN 'entrada' THEN cm.valor WHEN 'comissao' THEN -cm.valor WHEN 'despesa' THEN -cm.valor WHEN 'fechamento' THEN -cm.valor ELSE 0 END END), 0) AS a_receber
         FROM caixa_movimentos cm GROUP BY cm.loja_id`
      ).all(de, ate, de, ate, de, ate, de, ate, ate);
      const porLoja = new Map(resumo.map((r) => [String(r.loja_id), r]));
      const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
      const linhas = lojasAlvo.map((l) => {
        const r = porLoja.get(String(l.id)) || {};
        return { id: l.id, nome: l.nome, entrou: r2(r.entrou), comissao: r2(r.comissao), despesa: r2(r.despesa), recebido: r2(r.recebido), aReceber: r2(r.a_receber) };
      });
      // Movimento antigo sem loja só aparece para quem enxerga todas.
      const semLoja = porLoja.get('null');
      if (todas && semLoja && (semLoja.entrou || semLoja.recebido || semLoja.a_receber)) {
        linhas.push({ id: null, nome: 'Sem loja (lançamentos antigos)', entrou: r2(semLoja.entrou), comissao: r2(semLoja.comissao), despesa: r2(semLoja.despesa), recebido: r2(semLoja.recebido), aReceber: r2(semLoja.a_receber) });
      }
      const movimentos = db.prepare(
        `SELECT cm.*, ${tipoCx} AS tipo_cx, l.nome AS loja_nome FROM caixa_movimentos cm LEFT JOIN lojas l ON l.id = cm.loja_id
         WHERE ${tipoCx} IS NOT NULL AND date(cm.created_at, '-3 hours') BETWEEN ? AND ?
         ORDER BY cm.id DESC LIMIT 500`
      ).all(de, ate).filter((m) => (m.loja_id == null ? todas : ids.has(String(m.loja_id))));
      return send(res, 200, caixaEspeciePage({
        user,
        flash: takeFlash(session.sessionId),
        de, ate, loja, lojas, todas: !!todas, linhas, movimentos,
        csrfToken: session.csrfToken,
        podeFechar: hasManagementAccess(user),
      }));
    }

    if (pathname === '/financeiro/caixa-especie/fechar' && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const { loja } = lojaDaComissao(user, toIntOrNull(body.loja_id));
      const volta = `/financeiro/caixa-especie?de=${encodeURIComponent(body.de || '')}&ate=${encodeURIComponent(body.ate || '')}&loja=${encodeURIComponent(body.volta_loja || (loja ? loja.id : 'todas'))}`;
      if (!loja || String(loja.id) !== String(toIntOrNull(body.loja_id))) {
        setFlash(session.sessionId, 'error', 'Escolha de qual loja você está recebendo o dinheiro.');
        return redirect(res, volta);
      }
      const valor = Math.round(Math.max(0, toFloatOrNull(body.valor) || 0) * 100) / 100;
      if (valor <= 0) {
        setFlash(session.sessionId, 'error', 'Informe um valor maior que zero.');
        return redirect(res, volta);
      }
      const obs = (body.obs || '').trim();
      db.prepare("INSERT INTO caixa_movimentos (tipo, valor, descricao, usuario_id, loja_id) VALUES ('fechamento', ?, ?, ?, ?)")
        .run(valor, obs ? `Recebido pelo diretor: ${obs}` : `Recebido pelo diretor (${user.name})`, user.id, loja.id);
      setFlash(session.sessionId, 'success', `Recebido ${formatMoney(valor)} em espécie da loja ${loja.nome}.`);
      return redirect(res, volta);
    }

    if (pathname === '/financeiro' && method === 'GET') {
      const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
      const mesAtual = hoje.slice(0, 7);
      // janela dos últimos 6 meses (YYYY-MM, do mais antigo pro mais recente)
      const months = [];
      const base = new Date(hoje + 'T12:00:00');
      for (let i = 5; i >= 0; i--) {
        const d = new Date(base);
        d.setMonth(d.getMonth() - i);
        months.push(d.toISOString().slice(0, 7));
      }
      const mesLabelMap = {
        '01': 'Janeiro', '02': 'Fevereiro', '03': 'Março', '04': 'Abril', '05': 'Maio', '06': 'Junho',
        '07': 'Julho', '08': 'Agosto', '09': 'Setembro', '10': 'Outubro', '11': 'Novembro', '12': 'Dezembro',
      };

      // só as contas das lojas que o usuário pode ver
      const receber = db
        .prepare('SELECT cr.*, c.nome as cliente_nome FROM contas_receber cr LEFT JOIN clientes c ON c.id = cr.cliente_id')
        .all()
        .filter((r) => canSeeLoja(user, r.loja_id));
      const pagar = db
        .prepare('SELECT cp.*, f.nome as fornecedor_nome FROM contas_pagar cp LEFT JOIN fornecedores f ON f.id = cp.fornecedor_id')
        .all()
        .filter((p) => canSeeLoja(user, p.loja_id));

      const soma = (arr) => arr.reduce((s, x) => s + (Number(x.valor) || 0), 0);

      // Locação entra no financeiro: parcelas recebidas/em aberto viram "a receber" e
      // despesas da frota que não foram pra Contas a Pagar viram "pago" na data da despesa.
      // A carteira futura (parcelas que vencem depois deste mês) fica num número à parte,
      // pra não inflar o "a receber" com 2 anos de contrato.
      const fimMes = mesAtual + '-31';
      let locInfo = null;
      if (locacaoAtiva() && canSeeAllLojas(user)) {
        const parc = db
          .prepare(
            `SELECT p.id, p.valor, p.vencimento, p.pago, p.data_pagamento, p.numero, l.id locacao_id, l.status loc_status, c.nome cliente_nome
             FROM locacao_parcelas p JOIN locacoes l ON l.id=p.locacao_id LEFT JOIN clientes c ON c.id=l.cliente_id`
          )
          .all();
        let carteiraFutura = 0;
        for (const p of parc) {
          if (p.pago) {
            receber.push({ origem: 'locacao', status: 'recebido', valor: p.valor, recebido_em: p.data_pagamento, vencimento: p.vencimento, descricao: `Locação #${p.locacao_id} · parcela ${p.numero}`, cliente_nome: p.cliente_nome });
          } else if (p.loc_status === 'ativa') {
            if (p.vencimento && p.vencimento > fimMes) { carteiraFutura += Number(p.valor) || 0; continue; }
            receber.push({ origem: 'locacao', status: 'pendente', valor: p.valor, vencimento: p.vencimento, descricao: `Locação #${p.locacao_id} · parcela ${p.numero}`, cliente_nome: p.cliente_nome, link: `/locacoes/${p.locacao_id}` });
          }
        }
        const desp = db
          .prepare(
            `SELECT d.valor, d.data, d.categoria, COALESCE(u.placa, u.chassi) moto FROM frota_despesas d
             LEFT JOIN frota_unidades u ON u.id=d.unidade_id WHERE d.conta_pagar_id IS NULL`
          )
          .all();
        for (const d of desp) {
          pagar.push({ origem: 'frota', status: 'pago', valor: d.valor, pago_em: d.data, vencimento: d.data, descricao: `Frota: ${d.categoria || 'despesa'}${d.moto ? ' — ' + d.moto : ''}` });
        }
        const sm = (arr) => arr.reduce((s, x) => s + (Number(x.valor) || 0), 0);
        locInfo = {
          recebidoMes: sm(receber.filter((r) => r.origem === 'locacao' && r.recebido_em && r.recebido_em.slice(0, 7) === mesAtual)),
          despesasMes: sm(pagar.filter((p) => p.origem === 'frota' && p.pago_em && p.pago_em.slice(0, 7) === mesAtual)),
          carteiraFutura,
        };
      }

      const receberPend = receber.filter((r) => r.status !== 'recebido');
      const pagarPend = pagar.filter((p) => p.status !== 'pago');
      const receberVenc = receberPend.filter((r) => r.vencimento && r.vencimento < hoje);
      const pagarVenc = pagarPend.filter((p) => p.vencimento && p.vencimento < hoje);

      const aReceberPendente = soma(receberPend);
      const aPagarPendente = soma(pagarPend);

      const recebidoMes = soma(receber.filter((r) => r.recebido_em && r.recebido_em.slice(0, 7) === mesAtual));
      const pagoMes = soma(pagar.filter((p) => p.pago_em && p.pago_em.slice(0, 7) === mesAtual));

      const fluxo = months.map((ym) => {
        const recebido = soma(receber.filter((r) => r.recebido_em && r.recebido_em.slice(0, 7) === ym));
        const pago = soma(pagar.filter((p) => p.pago_em && p.pago_em.slice(0, 7) === ym));
        const [ano, mes] = ym.split('-');
        return { ym, label: `${mesLabelMap[mes]}/${ano}`, recebido, pago, saldo: recebido - pago };
      });

      // vencidas + vencendo nos próximos 7 dias
      const limite = new Date(base);
      limite.setDate(limite.getDate() + 7);
      const limite7 = limite.toISOString().slice(0, 10);
      const vencimentos = [
        ...receberPend
          .filter((r) => r.vencimento && r.vencimento <= limite7)
          .map((r) => ({ tipo: 'receber', descricao: r.descricao, valor: r.valor, vencimento: r.vencimento, atrasada: r.vencimento < hoje, nome: r.cliente_nome })),
        ...pagarPend
          .filter((p) => p.vencimento && p.vencimento <= limite7)
          .map((p) => ({ tipo: 'pagar', descricao: p.descricao, valor: p.valor, vencimento: p.vencimento, atrasada: p.vencimento < hoje, nome: p.fornecedor_nome })),
      ].sort((a, b) => a.vencimento.localeCompare(b.vencimento));

      return send(res, 200, financeiroResumoPage({
        user,
        flash: takeFlash(session.sessionId),
        aReceberPendente,
        aReceberVencidasValor: soma(receberVenc),
        aReceberVencidasQtd: receberVenc.length,
        aPagarPendente,
        aPagarVencidasValor: soma(pagarVenc),
        aPagarVencidasQtd: pagarVenc.length,
        saldoPrevisto: aReceberPendente - aPagarPendente,
        recebidoMes,
        pagoMes,
        resultadoMes: recebidoMes - pagoMes,
        mesLabel: `${mesLabelMap[mesAtual.slice(5, 7)]}/${mesAtual.slice(0, 4)}`,
        fluxo,
        vencimentos,
        locInfo,
      }));
    }

    if (pathname === '/contas-pagar' && method === 'GET') {
      const statusFilter = url.searchParams.get('status') || '';
      const lojaFiltroId = url.searchParams.get('loja_id') || '';
      const todasLojas = db.prepare('SELECT * FROM lojas WHERE ativo = 1 ORDER BY nome ASC').all();
      const lojasVisiveis = todasLojas.filter((l) => canSeeLoja(user, l.id));

      let query = `SELECT c.*, l.nome as loja_nome, f.nome as fornecedor_nome
                   FROM contas_pagar c
                   LEFT JOIN lojas l ON l.id = c.loja_id
                   LEFT JOIN fornecedores f ON f.id = c.fornecedor_id`;
      const params = [];
      if (statusFilter) {
        query += ' WHERE c.status = ?';
        params.push(statusFilter);
      }
      query += ' ORDER BY c.vencimento ASC, c.created_at DESC';
      let contas = db.prepare(query).all(...params);
      contas = contas.filter((c) => canSeeLoja(user, c.loja_id));
      if (lojaFiltroId) contas = contas.filter((c) => String(c.loja_id) === String(lojaFiltroId));
      contas.forEach((c) => { c.__podeEditar = canEditLoja(user, c.loja_id); });

      return send(res, 200, contasPagarListPage({
        user,
        flash: takeFlash(session.sessionId),
        contas,
        csrfToken: session.csrfToken,
        lojas: lojasVisiveis,
        lojaFiltroId,
        mostrarColunaLoja: lojasVisiveis.length > 1,
        statusFilter,
      }));
    }

    if (pathname === '/contas-pagar/novo' && method === 'GET') {
      const lojaPropria = user.loja_id ? db.prepare('SELECT * FROM lojas WHERE id = ?').get(user.loja_id) : null;
      const lojas = canSeeAllLojas(user) ? db.prepare('SELECT * FROM lojas WHERE ativo = 1 ORDER BY nome ASC').all() : [];
      const fornecedores = db.prepare('SELECT * FROM fornecedores WHERE ativo = 1 ORDER BY nome ASC').all();
      return send(res, 200, contaPagarFormPage({
        user, flash: takeFlash(session.sessionId), conta: null, csrfToken: session.csrfToken,
        lojas, lojaFixaNome: canSeeAllLojas(user) ? null : (lojaPropria ? lojaPropria.nome : null), fornecedores,
      }));
    }

    if (pathname === '/contas-pagar' && method === 'POST') {
      const lojaPropria = user.loja_id ? db.prepare('SELECT * FROM lojas WHERE id = ?').get(user.loja_id) : null;
      const lojas = canSeeAllLojas(user) ? db.prepare('SELECT * FROM lojas WHERE ativo = 1 ORDER BY nome ASC').all() : [];
      const fornecedores = db.prepare('SELECT * FROM fornecedores WHERE ativo = 1 ORDER BY nome ASC').all();
      const lojaFixaNome = canSeeAllLojas(user) ? null : (lojaPropria ? lojaPropria.nome : null);
      const lojaIdEscolhida = canSeeAllLojas(user) ? toIntOrNull(body.loja_id) : user.loja_id;
      if (!body.descricao || !body.descricao.trim() || !body.valor) {
        return send(res, 400, contaPagarFormPage({ user, flash: { type: 'error', message: 'Descrição e valor são obrigatórios.' }, conta: body, csrfToken: session.csrfToken, lojas, lojaFixaNome, fornecedores }));
      }
      const infoContaPagar = db.prepare(
        `INSERT INTO contas_pagar (descricao, valor, vencimento, forma_pagamento, loja_id, fornecedor_id, observacoes)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        body.descricao.trim(), toFloatOrNull(body.valor) || 0, body.vencimento || null, body.forma_pagamento || '',
        lojaIdEscolhida, toIntOrNull(body.fornecedor_id), body.observacoes || ''
      );
      const contaPagarId = infoContaPagar.lastInsertRowid;
      const anexoNovo = files.find((f) => f.fieldName === 'anexo' && f.data && f.data.length > 0);
      if (anexoNovo) {
        const savedAnexo = saveReceiptFile('conta-pagar', contaPagarId, anexoNovo);
        if (savedAnexo) {
          db.prepare('UPDATE contas_pagar SET anexo_caminho = ?, anexo_nome = ? WHERE id = ?').run(savedAnexo.caminho_arquivo, savedAnexo.nome_arquivo, contaPagarId);
        } else {
          setFlash(session.sessionId, 'error', 'Conta a pagar cadastrada, mas o anexo não pôde ser salvo (use PDF, JPG, PNG, WEBP ou HEIC, até 20MB).');
          return redirect(res, `/contas-pagar/${contaPagarId}/editar`);
        }
      }
      setFlash(session.sessionId, 'success', 'Conta a pagar cadastrada.');
      return redirect(res, '/contas-pagar');
    }

    if ((m = matchRoute('/contas-pagar/:id/editar', pathname)) && method === 'GET') {
      const conta = db.prepare('SELECT * FROM contas_pagar WHERE id = ?').get(m.id);
      if (!conta) return notFound(res);
      if (!canEditLoja(user, conta.loja_id)) return forbidden(res);
      const lojaPropria = user.loja_id ? db.prepare('SELECT * FROM lojas WHERE id = ?').get(user.loja_id) : null;
      const lojas = canSeeAllLojas(user) ? db.prepare('SELECT * FROM lojas WHERE ativo = 1 ORDER BY nome ASC').all() : [];
      const fornecedores = db.prepare('SELECT * FROM fornecedores WHERE ativo = 1 ORDER BY nome ASC').all();
      return send(res, 200, contaPagarFormPage({
        user, flash: takeFlash(session.sessionId), conta, csrfToken: session.csrfToken,
        lojas, lojaFixaNome: canSeeAllLojas(user) ? null : (lojaPropria ? lojaPropria.nome : null), fornecedores,
      }));
    }

    if ((m = matchRoute('/contas-pagar/:id', pathname)) && method === 'POST') {
      const conta = db.prepare('SELECT * FROM contas_pagar WHERE id = ?').get(m.id);
      if (!conta) return notFound(res);
      if (!canEditLoja(user, conta.loja_id)) return forbidden(res);
      const lojaPropria = user.loja_id ? db.prepare('SELECT * FROM lojas WHERE id = ?').get(user.loja_id) : null;
      const lojas = canSeeAllLojas(user) ? db.prepare('SELECT * FROM lojas WHERE ativo = 1 ORDER BY nome ASC').all() : [];
      const fornecedores = db.prepare('SELECT * FROM fornecedores WHERE ativo = 1 ORDER BY nome ASC').all();
      const lojaFixaNome = canSeeAllLojas(user) ? null : (lojaPropria ? lojaPropria.nome : null);
      const lojaIdEscolhida = canSeeAllLojas(user) ? toIntOrNull(body.loja_id) : conta.loja_id;
      if (!body.descricao || !body.descricao.trim() || !body.valor) {
        return send(res, 400, contaPagarFormPage({ user, flash: { type: 'error', message: 'Descrição e valor são obrigatórios.' }, conta: { ...conta, ...body }, csrfToken: session.csrfToken, lojas, lojaFixaNome, fornecedores }));
      }
      db.prepare(
        `UPDATE contas_pagar SET descricao=?, valor=?, vencimento=?, forma_pagamento=?, loja_id=?, fornecedor_id=?, observacoes=?, updated_at=datetime('now') WHERE id=?`
      ).run(
        body.descricao.trim(), toFloatOrNull(body.valor) || 0, body.vencimento || null, body.forma_pagamento || '',
        lojaIdEscolhida, toIntOrNull(body.fornecedor_id), body.observacoes || '', m.id
      );
      const anexoSubstituto = files.find((f) => f.fieldName === 'anexo' && f.data && f.data.length > 0);
      if (anexoSubstituto) {
        const savedAnexo = saveReceiptFile('conta-pagar', m.id, anexoSubstituto);
        if (savedAnexo) {
          if (conta.anexo_caminho) deleteUploadedFile(conta.anexo_caminho);
          db.prepare('UPDATE contas_pagar SET anexo_caminho = ?, anexo_nome = ? WHERE id = ?').run(savedAnexo.caminho_arquivo, savedAnexo.nome_arquivo, m.id);
        } else {
          setFlash(session.sessionId, 'error', 'Conta atualizada, mas o novo anexo não pôde ser salvo (use PDF, JPG, PNG, WEBP ou HEIC, até 20MB).');
          return redirect(res, `/contas-pagar/${m.id}/editar`);
        }
      }
      setFlash(session.sessionId, 'success', 'Conta a pagar atualizada.');
      return redirect(res, `/contas-pagar/${m.id}/editar`);
    }

    if ((m = matchRoute('/contas-pagar/:id/remover-anexo', pathname)) && method === 'POST') {
      const conta = db.prepare('SELECT * FROM contas_pagar WHERE id = ?').get(m.id);
      if (!conta) return notFound(res);
      if (!canEditLoja(user, conta.loja_id)) return forbidden(res);
      if (conta.anexo_caminho) {
        deleteUploadedFile(conta.anexo_caminho);
        db.prepare('UPDATE contas_pagar SET anexo_caminho = NULL, anexo_nome = NULL WHERE id = ?').run(m.id);
        setFlash(session.sessionId, 'success', 'Anexo removido.');
      }
      return redirect(res, `/contas-pagar/${m.id}/editar`);
    }

    if ((m = matchRoute('/contas-pagar/:id/marcar-pago', pathname)) && method === 'POST') {
      const conta = db.prepare('SELECT * FROM contas_pagar WHERE id = ?').get(m.id);
      if (!conta) return notFound(res);
      if (!canEditLoja(user, conta.loja_id)) return forbidden(res);
      db.prepare("UPDATE contas_pagar SET status='pago', pago_em=datetime('now'), updated_at=datetime('now') WHERE id=?").run(m.id);
      setFlash(session.sessionId, 'success', 'Conta marcada como paga.');
      return redirect(res, '/contas-pagar');
    }

    if ((m = matchRoute('/contas-pagar/:id/reabrir', pathname)) && method === 'POST') {
      const conta = db.prepare('SELECT * FROM contas_pagar WHERE id = ?').get(m.id);
      if (!conta) return notFound(res);
      if (!canEditLoja(user, conta.loja_id)) return forbidden(res);
      db.prepare("UPDATE contas_pagar SET status='pendente', pago_em=NULL, updated_at=datetime('now') WHERE id=?").run(m.id);
      setFlash(session.sessionId, 'success', 'Conta reaberta como pendente.');
      return redirect(res, '/contas-pagar');
    }

    if ((m = matchRoute('/contas-pagar/:id/excluir', pathname)) && method === 'POST') {
      const conta = db.prepare('SELECT * FROM contas_pagar WHERE id = ?').get(m.id);
      if (!conta) return notFound(res);
      if (!canEditLoja(user, conta.loja_id)) return forbidden(res);
      db.prepare('DELETE FROM contas_pagar WHERE id = ?').run(m.id);
      setFlash(session.sessionId, 'success', 'Conta a pagar excluída.');
      return redirect(res, '/contas-pagar');
    }

    // ---------------- CONTAS A RECEBER ----------------
    if (pathname === '/contas-receber' && method === 'GET') {
      const statusFilter = url.searchParams.get('status') || '';
      const lojaFiltroId = url.searchParams.get('loja_id') || '';
      const todasLojas = db.prepare('SELECT * FROM lojas WHERE ativo = 1 ORDER BY nome ASC').all();
      const lojasVisiveis = todasLojas.filter((l) => canSeeLoja(user, l.id));

      let query = `SELECT c.*, l.nome as loja_nome, cl.nome as cliente_nome, os.numero as os_numero, v.numero as venda_numero
                   FROM contas_receber c
                   LEFT JOIN lojas l ON l.id = c.loja_id
                   LEFT JOIN clientes cl ON cl.id = c.cliente_id
                   LEFT JOIN ordens_servico os ON os.id = c.ordem_servico_id
                   LEFT JOIN vendas v ON v.id = c.venda_id`;
      const params = [];
      if (statusFilter) {
        query += ' WHERE c.status = ?';
        params.push(statusFilter);
      }
      query += ' ORDER BY c.vencimento ASC, c.created_at DESC';
      let contas = db.prepare(query).all(...params);
      contas = contas.filter((c) => canSeeLoja(user, c.loja_id));
      if (lojaFiltroId) contas = contas.filter((c) => String(c.loja_id) === String(lojaFiltroId));
      contas.forEach((c) => { c.__podeEditar = canEditLoja(user, c.loja_id); });

      return send(res, 200, contasReceberListPage({
        user,
        flash: takeFlash(session.sessionId),
        contas,
        csrfToken: session.csrfToken,
        lojas: lojasVisiveis,
        lojaFiltroId,
        mostrarColunaLoja: lojasVisiveis.length > 1,
        statusFilter,
      }));
    }

    if (pathname === '/contas-receber/novo' && method === 'GET') {
      const lojaPropria = user.loja_id ? db.prepare('SELECT * FROM lojas WHERE id = ?').get(user.loja_id) : null;
      const lojas = canSeeAllLojas(user) ? db.prepare('SELECT * FROM lojas WHERE ativo = 1 ORDER BY nome ASC').all() : [];
      const clientes = db.prepare('SELECT * FROM clientes ORDER BY nome ASC').all();
      return send(res, 200, contaReceberFormPage({
        user, flash: takeFlash(session.sessionId), conta: null, csrfToken: session.csrfToken,
        lojas, lojaFixaNome: canSeeAllLojas(user) ? null : (lojaPropria ? lojaPropria.nome : null), clientes,
      }));
    }

    if (pathname === '/contas-receber' && method === 'POST') {
      const lojaPropria = user.loja_id ? db.prepare('SELECT * FROM lojas WHERE id = ?').get(user.loja_id) : null;
      const lojas = canSeeAllLojas(user) ? db.prepare('SELECT * FROM lojas WHERE ativo = 1 ORDER BY nome ASC').all() : [];
      const clientes = db.prepare('SELECT * FROM clientes ORDER BY nome ASC').all();
      const lojaFixaNome = canSeeAllLojas(user) ? null : (lojaPropria ? lojaPropria.nome : null);
      const lojaIdEscolhida = canSeeAllLojas(user) ? toIntOrNull(body.loja_id) : user.loja_id;
      if (!body.descricao || !body.descricao.trim() || !body.valor) {
        return send(res, 400, contaReceberFormPage({ user, flash: { type: 'error', message: 'Descrição e valor são obrigatórios.' }, conta: body, csrfToken: session.csrfToken, lojas, lojaFixaNome, clientes }));
      }
      db.prepare(
        `INSERT INTO contas_receber (descricao, valor, vencimento, loja_id, cliente_id, observacoes)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(
        body.descricao.trim(), toFloatOrNull(body.valor) || 0, body.vencimento || null,
        lojaIdEscolhida, toIntOrNull(body.cliente_id), body.observacoes || ''
      );
      setFlash(session.sessionId, 'success', 'Conta a receber cadastrada.');
      return redirect(res, '/contas-receber');
    }

    if ((m = matchRoute('/contas-receber/:id/editar', pathname)) && method === 'GET') {
      const conta = db.prepare('SELECT c.*, os.numero as os_numero, v.numero as venda_numero FROM contas_receber c LEFT JOIN ordens_servico os ON os.id = c.ordem_servico_id LEFT JOIN vendas v ON v.id = c.venda_id WHERE c.id = ?').get(m.id);
      if (!conta) return notFound(res);
      if (!canEditLoja(user, conta.loja_id)) return forbidden(res);
      const lojaPropria = user.loja_id ? db.prepare('SELECT * FROM lojas WHERE id = ?').get(user.loja_id) : null;
      const lojas = canSeeAllLojas(user) ? db.prepare('SELECT * FROM lojas WHERE ativo = 1 ORDER BY nome ASC').all() : [];
      const clientes = db.prepare('SELECT * FROM clientes ORDER BY nome ASC').all();
      return send(res, 200, contaReceberFormPage({
        user, flash: takeFlash(session.sessionId), conta, csrfToken: session.csrfToken,
        lojas, lojaFixaNome: canSeeAllLojas(user) ? null : (lojaPropria ? lojaPropria.nome : null), clientes,
      }));
    }

    if ((m = matchRoute('/contas-receber/:id', pathname)) && method === 'POST') {
      const conta = db.prepare('SELECT * FROM contas_receber WHERE id = ?').get(m.id);
      if (!conta) return notFound(res);
      if (!canEditLoja(user, conta.loja_id)) return forbidden(res);
      const lojaPropria = user.loja_id ? db.prepare('SELECT * FROM lojas WHERE id = ?').get(user.loja_id) : null;
      const lojas = canSeeAllLojas(user) ? db.prepare('SELECT * FROM lojas WHERE ativo = 1 ORDER BY nome ASC').all() : [];
      const clientes = db.prepare('SELECT * FROM clientes ORDER BY nome ASC').all();
      const lojaFixaNome = canSeeAllLojas(user) ? null : (lojaPropria ? lojaPropria.nome : null);
      const lojaIdEscolhida = canSeeAllLojas(user) ? toIntOrNull(body.loja_id) : conta.loja_id;
      if (!body.descricao || !body.descricao.trim() || !body.valor) {
        return send(res, 400, contaReceberFormPage({ user, flash: { type: 'error', message: 'Descrição e valor são obrigatórios.' }, conta: { ...conta, ...body }, csrfToken: session.csrfToken, lojas, lojaFixaNome, clientes }));
      }
      db.prepare(
        `UPDATE contas_receber SET descricao=?, valor=?, vencimento=?, loja_id=?, cliente_id=?, observacoes=?, updated_at=datetime('now') WHERE id=?`
      ).run(
        body.descricao.trim(), toFloatOrNull(body.valor) || 0, body.vencimento || null,
        lojaIdEscolhida, toIntOrNull(body.cliente_id), body.observacoes || '', m.id
      );
      setFlash(session.sessionId, 'success', 'Conta a receber atualizada.');
      return redirect(res, `/contas-receber/${m.id}/editar`);
    }

    if ((m = matchRoute('/contas-receber/:id/marcar-recebido', pathname)) && method === 'POST') {
      const conta = db.prepare('SELECT * FROM contas_receber WHERE id = ?').get(m.id);
      if (!conta) return notFound(res);
      if (!canEditLoja(user, conta.loja_id)) return forbidden(res);
      db.prepare("UPDATE contas_receber SET status='recebido', recebido_em=datetime('now'), updated_at=datetime('now') WHERE id=?").run(m.id);
      setFlash(session.sessionId, 'success', 'Conta marcada como recebida.');
      return redirect(res, '/contas-receber');
    }

    if ((m = matchRoute('/contas-receber/:id/reabrir', pathname)) && method === 'POST') {
      const conta = db.prepare('SELECT * FROM contas_receber WHERE id = ?').get(m.id);
      if (!conta) return notFound(res);
      if (!canEditLoja(user, conta.loja_id)) return forbidden(res);
      db.prepare("UPDATE contas_receber SET status='pendente', recebido_em=NULL, updated_at=datetime('now') WHERE id=?").run(m.id);
      setFlash(session.sessionId, 'success', 'Conta reaberta como pendente.');
      return redirect(res, '/contas-receber');
    }

    if ((m = matchRoute('/contas-receber/:id/excluir', pathname)) && method === 'POST') {
      const conta = db.prepare('SELECT * FROM contas_receber WHERE id = ?').get(m.id);
      if (!conta) return notFound(res);
      if (!canEditLoja(user, conta.loja_id)) return forbidden(res);
      db.prepare('DELETE FROM contas_receber WHERE id = ?').run(m.id);
      setFlash(session.sessionId, 'success', 'Conta a receber excluída.');
      return redirect(res, '/contas-receber');
    }

    // ---------------- ORDENS DE SERVIÇO ----------------
    if (pathname === '/os' && method === 'GET') {
      const statusFilter = url.searchParams.has('status') ? url.searchParams.get('status') : 'orcamento';
      const mostrarDesativadas = url.searchParams.get('desativadas') === '1';
      let query = `SELECT os.*, c.nome as cliente_nome, b.marca, b.modelo
                    FROM ordens_servico os
                    JOIN clientes c ON c.id = os.cliente_id
                    JOIN bicicletas b ON b.id = os.bicicleta_id
                    WHERE os.ativo = ?`;
      const params = [mostrarDesativadas ? 0 : 1];
      if (statusFilter) {
        query += ' AND os.status = ?';
        params.push(statusFilter);
      }
      query += ' ORDER BY os.created_at DESC';
      const ordens = db.prepare(query).all(...params);
      return send(res, 200, ordensListPage({ user, flash: takeFlash(session.sessionId), ordens, statusFilter, mostrarDesativadas, podeAlterar: podeAlterarExcluir(user), podeCriarOS: userCanAccessModulo(user, 'os') }));
    }

    if (pathname === '/os/painel' && method === 'GET') {
      const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
      const amanha = (() => {
        const d = new Date(hoje + 'T12:00:00');
        d.setDate(d.getDate() + 1);
        return d.toLocaleDateString('en-CA');
      })();
      const abertas = db
        .prepare(
          `SELECT os.*, c.nome as cliente_nome, b.marca, b.modelo
           FROM ordens_servico os
           JOIN clientes c ON c.id = os.cliente_id
           JOIN bicicletas b ON b.id = os.bicicleta_id
           WHERE os.ativo = 1 AND os.status != 'concluida'
           ORDER BY os.created_at DESC`
        )
        .all();
      const fatur = db
        .prepare(
          `SELECT strftime('%Y-%m', data_entrada) as ym, COALESCE(SUM(valor_estimado), 0) as total, COUNT(*) as n
           FROM ordens_servico WHERE ativo = 1 GROUP BY ym ORDER BY ym DESC LIMIT 6`
        )
        .all();
      const faturTecnico = db
        .prepare(
          `SELECT COALESCE(f.nome, 'Sem técnico') as tecnico, COUNT(*) as n, COALESCE(SUM(os.valor_estimado), 0) as total
           FROM ordens_servico os LEFT JOIN funcionarios f ON f.id = os.tecnico_id
           WHERE os.ativo = 1 GROUP BY os.tecnico_id ORDER BY total DESC`
        )
        .all();
      return send(res, 200, ordemPainelPage({ user, flash: takeFlash(session.sessionId), abertas, fatur, faturTecnico, hoje, amanha, podeAlterar: podeAlterarExcluir(user), podeCriarOS: userCanAccessModulo(user, 'os') }));
    }

    if (pathname === '/os/novo' && method === 'GET') {
      if (bloqueiaCriarOS(res, user)) return;
      const clientes = db.prepare('SELECT * FROM clientes ORDER BY nome ASC').all();
      const bicicletas = db.prepare('SELECT b.*, c.nome as cliente_nome FROM bicicletas b JOIN clientes c ON c.id=b.cliente_id ORDER BY b.created_at DESC').all();
      if (!clientes.length || !bicicletas.length) {
        setFlash(session.sessionId, 'error', 'Cadastre um cliente e um veículo antes de abrir uma O.S.');
        return redirect(res, '/clientes');
      }
      const defaultBicicletaId = url.searchParams.get('bicicleta_id');
      let defaultClienteId = url.searchParams.get('cliente_id');
      if (!defaultClienteId && defaultBicicletaId) {
        const b = bicicletas.find((bb) => String(bb.id) === String(defaultBicicletaId));
        if (b) defaultClienteId = b.cliente_id;
      }
      const funcionarios = db.prepare('SELECT * FROM funcionarios WHERE ativo = 1 ORDER BY nome ASC').all();
      const pecasDisponiveis = pecasComCores(canSeeAllLojas(user)
        ? db.prepare('SELECT id, nome, preco_venda, quantidade FROM pecas ORDER BY nome ASC').all()
        : db.prepare('SELECT id, nome, preco_venda, quantidade FROM pecas WHERE loja_id = ? ORDER BY nome ASC').all(user.loja_id));
      return send(
        res,
        200,
        ordemFormPage({ user, flash: takeFlash(session.sessionId), os: null, clientes, bicicletas, defaultClienteId, defaultBicicletaId, csrfToken: session.csrfToken, funcionarios, pecasDisponiveis })
      );
    }

    if (pathname === '/os' && method === 'POST') {
      if (bloqueiaCriarOS(res, user)) return;
      const clientes = db.prepare('SELECT * FROM clientes ORDER BY nome ASC').all();
      const bicicletas = db.prepare('SELECT b.*, c.nome as cliente_nome FROM bicicletas b JOIN clientes c ON c.id=b.cliente_id ORDER BY b.created_at DESC').all();
      if (!body.cliente_id || !body.bicicleta_id) {
        const funcionarios = db.prepare('SELECT * FROM funcionarios WHERE ativo = 1 ORDER BY nome ASC').all();
        const pecasDisponiveis = pecasComCores(canSeeAllLojas(user)
          ? db.prepare('SELECT id, nome, preco_venda, quantidade FROM pecas ORDER BY nome ASC').all()
          : db.prepare('SELECT id, nome, preco_venda, quantidade FROM pecas WHERE loja_id = ? ORDER BY nome ASC').all(user.loja_id));
        return send(res, 400, ordemFormPage({ user, flash: { type: 'error', message: 'Cliente e veículo são obrigatórios.' }, os: null, clientes, bicicletas, csrfToken: session.csrfToken, funcionarios, pecasDisponiveis }));
      }
      {
        let pecasChk = [];
        try {
          pecasChk = JSON.parse(body.os_pecas_json || '[]');
        } catch (_e) {
          pecasChk = [];
        }
        const faltaOs = faltaEstoque((Array.isArray(pecasChk) ? pecasChk : []).filter((it) => it && it.peca_id));
        if (faltaOs) {
          const funcionarios = db.prepare('SELECT * FROM funcionarios WHERE ativo = 1 ORDER BY nome ASC').all();
          const pecasDisponiveis = pecasComCores(canSeeAllLojas(user)
            ? db.prepare('SELECT id, nome, preco_venda, quantidade FROM pecas ORDER BY nome ASC').all()
            : db.prepare('SELECT id, nome, preco_venda, quantidade FROM pecas WHERE loja_id = ? ORDER BY nome ASC').all(user.loja_id));
          return send(res, 400, ordemFormPage({ user, flash: { type: 'error', message: faltaOs + ' A O.S. não foi criada.' }, os: null, clientes, bicicletas, csrfToken: session.csrfToken, funcionarios, pecasDisponiveis }));
        }
      }
      const checklist = parseChecklistFromBody(body);
      const numero = nextOSNumber();
      const valorPecas = toFloatOrNull(body.valor_pecas);
      const valorMaoObra = toFloatOrNull(body.valor_mao_obra);
      const formaPagamento = body.forma_pagamento || null;
      const parcelas = formaPagamento === 'credito' ? toIntOrNull(body.parcelas) : null;
      const prioridade = PRIORIDADES_OS.includes(body.prioridade) ? body.prioridade : 'normal';
      const previsaoEntrega = body.previsao_entrega || null;
      const tecnicoId = validTecnicoId(body.tecnico_id);
      const desconto = toFloatOrNull(body.desconto) || 0;
      const totalEstimado = Math.max(0, (valorPecas || 0) + (valorMaoObra || 0) - desconto);
      const info = db
        .prepare(
          `INSERT INTO ordens_servico (numero, cliente_id, bicicleta_id, status, checklist_json, problema_relatado, diagnostico, servicos_realizados, valor_pecas, valor_mao_obra, desconto, valor_estimado, forma_pagamento, parcelas, prioridade, previsao_entrega, acessorios, termos_garantia, tecnico_id)
           VALUES (?, ?, ?, 'orcamento', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          numero, body.cliente_id, body.bicicleta_id, JSON.stringify(checklist),
          body.problema_relatado || '', body.diagnostico || '', body.servicos_realizados || '',
          valorPecas, valorMaoObra, desconto, totalEstimado, formaPagamento, parcelas,
          prioridade, previsaoEntrega, body.acessorios || '', body.termos_garantia || '', tecnicoId
        );
      const osId = info.lastInsertRowid;
      // Produtos do estoque escolhidos já na tela de criação: insere em os_pecas,
      // baixa do estoque e recalcula o "Valor de produtos" (mesma mecânica da tela da O.S.).
      let pecasEscolhidas = [];
      try {
        const parsed = JSON.parse(body.os_pecas_json || '[]');
        if (Array.isArray(parsed)) pecasEscolhidas = parsed;
      } catch (e) {
        pecasEscolhidas = [];
      }
      if (pecasEscolhidas.length) {
        const insOsPeca = db.prepare('INSERT INTO os_pecas (ordem_servico_id, peca_id, nome_peca, quantidade, preco_unitario, cor) VALUES (?, ?, ?, ?, ?, ?)');
        const updStock = db.prepare("UPDATE pecas SET quantidade = quantidade - ?, updated_at = datetime('now') WHERE id = ?");
        let algumZerou = false;
        for (const it of pecasEscolhidas) {
          const peca = db.prepare('SELECT * FROM pecas WHERE id = ?').get(it.peca_id);
          if (!peca) continue;
          const q = Math.max(1, parseInt(it.qtd, 10) || 1);
          const cor = (it.cor || '').toString().trim() || null;
          insOsPeca.run(osId, peca.id, peca.nome + (cor ? ' (' + cor + ')' : ''), q, peca.preco_venda, cor);
          updStock.run(q, peca.id);
          if (cor) ajustaEstoqueCor(peca.id, cor, q);
          if (peca.quantidade - q <= 0) algumZerou = true;
        }
        recomputeValorPecas(osId);
        setFlash(
          session.sessionId,
          algumZerou ? 'error' : 'success',
          algumZerou
            ? `Ordem de Serviço ${numero} criada. Atenção: o estoque de algum produto ficou zerado ou negativo — confira no Estoque.`
            : `Ordem de Serviço ${numero} criada e produtos baixados do estoque.`
        );
        return redirect(res, `/os/${osId}`);
      }
      setFlash(session.sessionId, 'success', `Ordem de Serviço ${numero} criada com sucesso.`);
      return redirect(res, `/os/${osId}`);
    }

    if ((m = matchRoute('/os/:id/editar', pathname)) && method === 'GET') {
      const os = db.prepare('SELECT * FROM ordens_servico WHERE id = ?').get(m.id);
      if (!os) return notFound(res);
      const clientes = db.prepare('SELECT * FROM clientes ORDER BY nome ASC').all();
      const bicicletas = db.prepare('SELECT b.*, c.nome as cliente_nome FROM bicicletas b JOIN clientes c ON c.id=b.cliente_id ORDER BY b.created_at DESC').all();
      const temPecasVinculadas = db.prepare('SELECT COUNT(*) c FROM os_pecas WHERE ordem_servico_id = ?').get(m.id).c > 0;
      const temServicosVinculados = db.prepare('SELECT COUNT(*) c FROM os_servicos WHERE ordem_servico_id = ?').get(m.id).c > 0;
      const funcionarios = db.prepare('SELECT * FROM funcionarios WHERE ativo = 1 ORDER BY nome ASC').all();
      return send(res, 200, ordemFormPage({ user, flash: takeFlash(session.sessionId), os, clientes, bicicletas, csrfToken: session.csrfToken, temPecasVinculadas, temServicosVinculados, funcionarios }));
    }

    if ((m = matchRoute('/os/:id/desativar', pathname)) && method === 'POST') {
      if (bloqueiaAlterar(res, user)) return;
      const os = db.prepare('SELECT * FROM ordens_servico WHERE id = ?').get(m.id);
      if (!os) return notFound(res);
      db.prepare("UPDATE ordens_servico SET ativo = 0, updated_at = datetime('now') WHERE id = ?").run(m.id);
      setFlash(session.sessionId, 'success', 'Ordem de Serviço desativada. O histórico continua salvo e pode ser reativado quando quiser.');
      return redirect(res, `/os/${m.id}`);
    }

    if ((m = matchRoute('/os/:id/reativar', pathname)) && method === 'POST') {
      if (bloqueiaAlterar(res, user)) return;
      const os = db.prepare('SELECT * FROM ordens_servico WHERE id = ?').get(m.id);
      if (!os) return notFound(res);
      db.prepare("UPDATE ordens_servico SET ativo = 1, updated_at = datetime('now') WHERE id = ?").run(m.id);
      setFlash(session.sessionId, 'success', 'Ordem de Serviço reativada.');
      return redirect(res, `/os/${m.id}`);
    }

    if ((m = matchRoute('/os/:id/midias', pathname)) && method === 'POST') {
      if (bloqueiaCriarOS(res, user)) return;
      const os = db.prepare('SELECT * FROM ordens_servico WHERE id = ?').get(m.id);
      if (!os) return notFound(res);
      const categoria = body.categoria === 'servico' ? 'servico' : 'checklist';
      const uploadFiles = files.filter((f) => f.fieldName === 'arquivos' && f.data && f.data.length > 0);
      let count = 0;
      for (const f of uploadFiles) {
        const saved = saveUploadedFile('os', m.id, f);
        if (saved) {
          db.prepare(
            'INSERT INTO os_midias (ordem_servico_id, categoria, tipo_arquivo, nome_arquivo, caminho_arquivo) VALUES (?, ?, ?, ?, ?)'
          ).run(m.id, categoria, saved.tipo_arquivo, saved.nome_arquivo, saved.caminho_arquivo);
          count++;
        }
      }
      setFlash(
        session.sessionId,
        count > 0 ? 'success' : 'error',
        count > 0 ? `${count} arquivo(s) enviado(s) com sucesso.` : 'Nenhum arquivo válido foi enviado (verifique o formato — fotos JPG/PNG/WEBP ou vídeos MP4/MOV/WEBM até 20MB).'
      );
      return redirect(res, `/os/${m.id}`);
    }

    if ((m = matchRoute('/os/:id/midias/:midiaId/excluir', pathname)) && method === 'POST') {
      if (bloqueiaCriarOS(res, user)) return;
      const midia = db.prepare('SELECT * FROM os_midias WHERE id = ? AND ordem_servico_id = ?').get(m.midiaId, m.id);
      if (midia) {
        deleteUploadedFile(midia.caminho_arquivo);
        db.prepare('DELETE FROM os_midias WHERE id = ?').run(m.midiaId);
        setFlash(session.sessionId, 'success', 'Arquivo removido.');
      }
      return redirect(res, `/os/${m.id}`);
    }

    // O.S. já recebida: produtos e serviços ficam travados (mudariam o total pago).
    {
      const mOsTrava = method === 'POST' ? pathname.match(/^\/os\/(\d+)\/(pecas|servicos)(\/|$)/) : null;
      if (mOsTrava) {
        const osTrava = db.prepare('SELECT pago_em FROM ordens_servico WHERE id = ?').get(mOsTrava[1]);
        if (osTrava && osTrava.pago_em) {
          setFlash(session.sessionId, 'error', 'Esta O.S. já foi recebida — produtos e serviços não podem mais mudar.');
          return redirect(res, `/os/${mOsTrava[1]}`);
        }
      }
    }

    if ((m = matchRoute('/os/:id/receber', pathname)) && method === 'POST') {
      const os = db.prepare('SELECT * FROM ordens_servico WHERE id = ?').get(m.id);
      if (!os) return notFound(res);
      if (!os.ativo) {
        setFlash(session.sessionId, 'error', 'O.S. desativada não recebe pagamento.');
        return redirect(res, `/os/${m.id}`);
      }
      const baixa = darBaixaOS({ os, user, body, files, pagamentos: parsePagamentosForm(body.pagamentos_json) });
      setFlash(session.sessionId, baixa.ok ? 'success' : 'error', baixa.ok ? `Pagamento da O.S. recebido.${baixa.troco > 0 ? ' Troco: ' + formatMoney(baixa.troco) + '.' : ''}` : baixa.erro);
      return redirect(res, `/os/${m.id}`);
    }

    if ((m = matchRoute('/os/:id/pecas', pathname)) && method === 'POST') {
      if (bloqueiaCriarOS(res, user)) return;
      const os = db.prepare('SELECT * FROM ordens_servico WHERE id = ?').get(m.id);
      if (!os) return notFound(res);
      const peca = db.prepare('SELECT * FROM pecas WHERE id = ?').get(body.peca_id);
      const quantidade = toIntOrNull(body.quantidade) || 1;
      if (!peca) {
        setFlash(session.sessionId, 'error', 'Produto não encontrado no estoque.');
        return redirect(res, `/os/${m.id}`);
      }
      if (quantidade < 1) {
        setFlash(session.sessionId, 'error', 'Quantidade inválida.');
        return redirect(res, `/os/${m.id}`);
      }
      const corOs = (body.cor || '').toString().trim() || null;
      const faltaP = faltaEstoque([{ peca_id: peca.id, qtd: quantidade, cor: corOs }]);
      if (faltaP) {
        setFlash(session.sessionId, 'error', faltaP);
        return redirect(res, `/os/${m.id}`);
      }
      db.prepare(
        'INSERT INTO os_pecas (ordem_servico_id, peca_id, nome_peca, quantidade, preco_unitario, cor) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(m.id, peca.id, peca.nome + (corOs ? ' (' + corOs + ')' : ''), quantidade, peca.preco_venda, corOs);
      const novaQuantidade = peca.quantidade - quantidade;
      db.prepare("UPDATE pecas SET quantidade = ?, updated_at = datetime('now') WHERE id = ?").run(novaQuantidade, peca.id);
      if (corOs) ajustaEstoqueCor(peca.id, corOs, quantidade);
      recomputeValorPecas(m.id);
      setFlash(
        session.sessionId,
        novaQuantidade <= 0 ? 'error' : 'success',
        novaQuantidade <= 0
          ? `Produto "${peca.nome}" adicionado à O.S. Atenção: o estoque desse produto ficou zerado ou negativo (${novaQuantidade}).`
          : `Produto "${peca.nome}" adicionado à O.S.`
      );
      return redirect(res, `/os/${m.id}`);
    }

    if ((m = matchRoute('/os/:id/pecas/:itemId/excluir', pathname)) && method === 'POST') {
      if (bloqueiaCriarOS(res, user)) return;
      const item = db.prepare('SELECT * FROM os_pecas WHERE id = ? AND ordem_servico_id = ?').get(m.itemId, m.id);
      if (item) {
        if (item.peca_id) {
          db.prepare("UPDATE pecas SET quantidade = quantidade + ?, updated_at = datetime('now') WHERE id = ?").run(item.quantidade, item.peca_id);
          if (item.cor) ajustaEstoqueCor(item.peca_id, item.cor, -item.quantidade);
        }
        db.prepare('DELETE FROM os_pecas WHERE id = ?').run(item.id);
        recomputeValorPecas(m.id);
        setFlash(session.sessionId, 'success', 'Produto removido da O.S. e devolvido ao estoque.');
      }
      return redirect(res, `/os/${m.id}`);
    }

    if ((m = matchRoute('/os/:id/servicos', pathname)) && method === 'POST') {
      if (bloqueiaCriarOS(res, user)) return;
      const os = db.prepare('SELECT * FROM ordens_servico WHERE id = ?').get(m.id);
      if (!os) return notFound(res);
      const nomeServico = (body.nome_servico || '').trim();
      const valorServico = toFloatOrNull(body.valor);
      const tipoServicoId = body.tipo_servico_id ? toIntOrNull(body.tipo_servico_id) : null;
      if (!nomeServico) {
        setFlash(session.sessionId, 'error', 'Informe o nome do serviço.');
        return redirect(res, `/os/${m.id}`);
      }
      if (valorServico === null || valorServico < 0) {
        setFlash(session.sessionId, 'error', 'Valor do serviço inválido.');
        return redirect(res, `/os/${m.id}`);
      }
      db.prepare(
        'INSERT INTO os_servicos (ordem_servico_id, tipo_servico_id, nome_servico, valor) VALUES (?, ?, ?, ?)'
      ).run(m.id, tipoServicoId, nomeServico, valorServico);
      recomputeValorMaoObra(m.id);
      setFlash(session.sessionId, 'success', `Serviço "${nomeServico}" adicionado à O.S.`);
      return redirect(res, `/os/${m.id}`);
    }

    if ((m = matchRoute('/os/:id/servicos/:itemId/excluir', pathname)) && method === 'POST') {
      if (bloqueiaCriarOS(res, user)) return;
      const item = db.prepare('SELECT * FROM os_servicos WHERE id = ? AND ordem_servico_id = ?').get(m.itemId, m.id);
      if (item) {
        db.prepare('DELETE FROM os_servicos WHERE id = ?').run(item.id);
        recomputeValorMaoObra(m.id);
        setFlash(session.sessionId, 'success', 'Serviço removido da O.S.');
      }
      return redirect(res, `/os/${m.id}`);
    }

    if ((m = matchRoute('/os/:id/enviar-email', pathname)) && method === 'POST') {
      const os = db
        .prepare(
          `SELECT os.*, c.nome as cliente_nome, c.email as cliente_email, b.marca, b.modelo
           FROM ordens_servico os JOIN clientes c ON c.id = os.cliente_id JOIN bicicletas b ON b.id = os.bicicleta_id
           WHERE os.id = ?`
        )
        .get(m.id);
      if (!os) return notFound(res);
      if (!os.cliente_email) {
        setFlash(session.sessionId, 'error', 'Este cliente não tem e-mail cadastrado. Adicione um e-mail no cadastro do cliente.');
        return redirect(res, `/os/${m.id}`);
      }
      try {
        const content = buildOsEmailContent(os, os.cliente_nome, 'resumo');
        await sendMail({ to: os.cliente_email, toName: os.cliente_nome, subject: content.subject, html: content.html, text: content.text });
        setFlash(session.sessionId, 'success', `E-mail enviado para ${os.cliente_email}.`);
      } catch (err) {
        console.error('[email] Falha ao enviar e-mail (enviar-email):', err);
        setFlash(session.sessionId, 'error', 'Não foi possível enviar o e-mail: ' + (err && err.message ? err.message : 'erro desconhecido, veja os Logs do servidor.'));
      }
      return redirect(res, `/os/${m.id}`);
    }

    if ((m = matchRoute('/os/:id/finalizar', pathname)) && method === 'POST') {
      if (bloqueiaAlterar(res, user)) return;
      const os = db
        .prepare(
          `SELECT os.*, c.nome as cliente_nome, c.email as cliente_email, b.marca, b.modelo
           FROM ordens_servico os JOIN clientes c ON c.id = os.cliente_id JOIN bicicletas b ON b.id = os.bicicleta_id
           WHERE os.id = ?`
        )
        .get(m.id);
      if (!os) return notFound(res);
      db.prepare(
        `UPDATE ordens_servico SET status='concluida', data_conclusao=COALESCE(data_conclusao, datetime('now')), updated_at=datetime('now') WHERE id=?`
      ).run(m.id);

      try {
        gerarContasReceberDaOS(os, user);
      } catch (err) {
        console.error('[contas-receber] Falha ao gerar parcelas a partir da O.S.:', err);
      }

      let msg = 'Ordem de Serviço finalizada.';
      let flashType = 'success';
      if (os.cliente_email) {
        try {
          const content = buildOsEmailContent({ ...os, status: 'concluida' }, os.cliente_nome, 'finalizado');
          await sendMail({ to: os.cliente_email, toName: os.cliente_nome, subject: content.subject, html: content.html, text: content.text });
          msg += ` Cliente avisado por e-mail (${os.cliente_email}).`;
        } catch (err) {
          console.error('[email] Falha ao enviar e-mail (finalizar):', err);
          msg += ` Porém não foi possível enviar o e-mail automático: ${err && err.message ? err.message : 'erro desconhecido, veja os Logs do servidor.'}`;
          flashType = 'error';
        }
      } else {
        msg += ' O cliente não tem e-mail cadastrado, então não foi possível avisá-lo automaticamente.';
        flashType = 'error';
      }
      setFlash(session.sessionId, flashType, msg);
      return redirect(res, `/os/${m.id}`);
    }

    if ((m = matchRoute('/os/:id', pathname)) && method === 'POST') {
      if (bloqueiaAlterar(res, user)) return;
      const os = db.prepare('SELECT * FROM ordens_servico WHERE id = ?').get(m.id);
      if (!os) return notFound(res);
      const checklist = parseChecklistFromBody(body);
      const status = ['orcamento', 'execucao', 'concluida'].includes(body.status) ? body.status : os.status;
      const dataConclusao = status === 'concluida' ? (os.data_conclusao || new Date().toISOString()) : null;
      // Depois de recebida, valores e forma de pagamento da O.S. ficam travados.
      const osPaga = !!os.pago_em;
      const valorPecas = osPaga ? os.valor_pecas : toFloatOrNull(body.valor_pecas);
      const valorMaoObra = osPaga ? os.valor_mao_obra : toFloatOrNull(body.valor_mao_obra);
      const formaPagamento = osPaga ? os.forma_pagamento : body.forma_pagamento || null;
      const parcelas = osPaga ? os.parcelas : formaPagamento === 'credito' ? toIntOrNull(body.parcelas) : null;
      const prioridade = PRIORIDADES_OS.includes(body.prioridade) ? body.prioridade : os.prioridade || 'normal';
      const previsaoEntrega = body.previsao_entrega || null;
      const tecnicoId = validTecnicoId(body.tecnico_id);
      const desconto = osPaga ? Number(os.desconto) || 0 : toFloatOrNull(body.desconto) || 0;
      const totalEstimado = Math.max(0, (valorPecas || 0) + (valorMaoObra || 0) - desconto);
      db.prepare(
        `UPDATE ordens_servico SET cliente_id=?, bicicleta_id=?, status=?, checklist_json=?, problema_relatado=?, diagnostico=?, servicos_realizados=?, valor_pecas=?, valor_mao_obra=?, desconto=?, valor_estimado=?, forma_pagamento=?, parcelas=?, data_conclusao=?, prioridade=?, previsao_entrega=?, acessorios=?, termos_garantia=?, tecnico_id=?, updated_at=datetime('now') WHERE id=?`
      ).run(
        body.cliente_id || os.cliente_id, body.bicicleta_id || os.bicicleta_id, status, JSON.stringify(checklist),
        body.problema_relatado || '', body.diagnostico || '', body.servicos_realizados || '',
        valorPecas, valorMaoObra, desconto, totalEstimado, formaPagamento, parcelas, dataConclusao,
        prioridade, previsaoEntrega, body.acessorios || '', body.termos_garantia || '', tecnicoId, m.id
      );
      setFlash(session.sessionId, 'success', 'Ordem de Serviço atualizada.');
      return redirect(res, `/os/${m.id}`);
    }

    if ((m = matchRoute('/os/:id/imprimir', pathname)) && method === 'GET') {
      const os = db
        .prepare(
          `SELECT os.*, c.nome as cliente_nome, c.telefone as cliente_telefone, c.email as cliente_email,
                  b.marca, b.modelo, b.cor, b.tipo_veiculo, b.motor_serial, b.controladora_serial, b.bateria_serial, b.chassi_numero,
                  f.nome as tecnico_nome
           FROM ordens_servico os
           JOIN clientes c ON c.id = os.cliente_id JOIN bicicletas b ON b.id = os.bicicleta_id
           LEFT JOIN funcionarios f ON f.id = os.tecnico_id WHERE os.id = ?`
        )
        .get(m.id);
      if (!os) return notFound(res);
      const osPecas = db.prepare('SELECT * FROM os_pecas WHERE ordem_servico_id = ? ORDER BY created_at ASC').all(m.id);
      const osServicos = db.prepare('SELECT * FROM os_servicos WHERE ordem_servico_id = ? ORDER BY created_at ASC').all(m.id);
      return send(res, 200, ordemImprimirPage({ os, osPecas, osServicos }));
    }

    if ((m = matchRoute('/os/:id', pathname)) && method === 'GET') {
      const os = db
        .prepare(
          `SELECT os.*, c.nome as cliente_nome, b.marca, b.modelo, f.nome as tecnico_nome FROM ordens_servico os
           JOIN clientes c ON c.id = os.cliente_id JOIN bicicletas b ON b.id = os.bicicleta_id
           LEFT JOIN funcionarios f ON f.id = os.tecnico_id WHERE os.id = ?`
        )
        .get(m.id);
      if (!os) return notFound(res);
      const midiasChecklist = db.prepare("SELECT * FROM os_midias WHERE ordem_servico_id = ? AND categoria = 'checklist' ORDER BY created_at DESC").all(m.id);
      const midiasServico = db.prepare("SELECT * FROM os_midias WHERE ordem_servico_id = ? AND categoria = 'servico' ORDER BY created_at DESC").all(m.id);
      const osPecas = db.prepare('SELECT * FROM os_pecas WHERE ordem_servico_id = ? ORDER BY created_at DESC').all(m.id);
      const pecasDisponiveis = pecasComCores(canSeeAllLojas(user)
        ? db.prepare('SELECT * FROM pecas ORDER BY nome ASC').all()
        : db.prepare('SELECT * FROM pecas WHERE loja_id = ? ORDER BY nome ASC').all(user.loja_id));
      const osServicos = db.prepare('SELECT * FROM os_servicos WHERE ordem_servico_id = ? ORDER BY created_at DESC').all(m.id);
      const servicosDisponiveis = db.prepare('SELECT * FROM tipos_servico WHERE ativo = 1 ORDER BY nome ASC').all();
      return send(res, 200, ordemShowPage({ user, flash: takeFlash(session.sessionId), os, midiasChecklist, midiasServico, osPecas, pecasDisponiveis, osServicos, servicosDisponiveis, csrfToken: session.csrfToken, podeAlterar: podeAlterarExcluir(user), osPagamentos: db.prepare('SELECT * FROM os_pagamentos WHERE os_id = ? ORDER BY id').all(os.id), caixaInfo: caixaInfoParaOS(user), senhaCaixaConfig: senhaCaixaExigida(), totalOS: totalOS(os) }));
    }

    // ---------------- VENDA DIRETO ----------------
    if (pathname === '/consulta-preco' && method === 'GET') {
      const colsCp = `p.id, p.nome, p.preco_venda, p.preco_pix, p.preco_cartao, p.foto_caminho, p.codigo_barras,
        p.ficha_motor, p.ficha_autonomia, p.ficha_velocidade, p.ficha_bateria, p.ficha_pneu, p.ficha_peso, p.ficha_recarga,
        (SELECT GROUP_CONCAT(cor, '||') FROM peca_cores WHERE peca_id = p.id) AS cores`;
      const pecas = canSeeAllLojas(user)
        ? db.prepare(`SELECT ${colsCp} FROM pecas p ORDER BY p.nome ASC`).all()
        : db.prepare(`SELECT ${colsCp} FROM pecas p WHERE p.loja_id = ? ORDER BY p.nome ASC`).all(user.loja_id);
      return send(res, 200, consultaPrecoPage({ user, flash: takeFlash(session.sessionId), pecas, cartao: cartaoConfig() }));
    }

    // ---------------- CATÁLOGO DIGITAL ----------------
    // Página PÚBLICA (cliente abre pelo link, sem login).
    if (pathname === '/catalogo' && method === 'GET') {
      const produtos = db
        .prepare(
          `SELECT id, nome, categoria, foto_caminho, catalogo_destaque,
                  ficha_motor, ficha_autonomia, ficha_velocidade, ficha_bateria, ficha_pneu, ficha_peso, ficha_recarga,
                  (SELECT GROUP_CONCAT(cor, '||') FROM peca_cores WHERE peca_id = pecas.id) AS cores
           FROM pecas WHERE catalogo_visivel = 1 ORDER BY categoria ASC, nome ASC`
        )
        .all();
      return send(res, 200, catalogoPublicoPage({ config: getConfigGeral(), produtos }));
    }

    // Tela ADMIN de configuração do catálogo (gerência).
    if (pathname === '/catalogo/config' && method === 'GET') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const origin = `${req.headers['x-forwarded-proto'] || 'https'}://${req.headers.host}`;
      return send(res, 200, catalogoConfigPage({ user, flash: takeFlash(session.sessionId), config: { ...getConfigGeral(), __origin: origin }, csrfToken: session.csrfToken }));
    }

    if (pathname === '/catalogo/config' && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const t = (v) => { const s = (v || '').toString().trim(); return s || null; };
      db.prepare(
        "UPDATE config_geral SET catalogo_titulo=?, catalogo_subtitulo=?, catalogo_whatsapp=?, catalogo_endereco1=?, catalogo_endereco2=?, atualizado_em=datetime('now') WHERE id=1"
      ).run(t(body.catalogo_titulo), t(body.catalogo_subtitulo), t(body.catalogo_whatsapp), t(body.catalogo_endereco1), t(body.catalogo_endereco2));
      setFlash(session.sessionId, 'success', 'Catálogo salvo.');
      return redirect(res, '/catalogo/config');
    }

    // Assistente de IA (widget em todas as telas).
    if (await handleIa({ res, pathname, method, body, user, session, h: { send } })) return;

    // CRM comercial (funil, leads, follow-ups, propostas).
    if (
      await handleCrm({
        req, res, url, pathname, method, body, user, session,
        h: { send, redirect, setFlash, takeFlash, hasManagementAccess, forbidden, notFound, matchRoute, enviarCsv },
      })
    ) return;

    // Locação Pro (rotas novas). Responde antes do bloco antigo de /frota.
    if (
      await handleLocacaoPro({
        req, res, url, pathname, method, body, files, user, session,
        h: { send, redirect, setFlash, takeFlash, hasManagementAccess, forbidden, notFound, matchRoute, enviarCsv, locacaoAtiva, caixa: { caixaEntradaAvulsa, caixaEstornoParcela, parcelaNoCaixa } },
      })
    ) return;
    // ---------------- LOCAÇÃO — FROTA (só quando LOCACAO_ENABLED=1) ----------------
    if (pathname === '/frota' || pathname.startsWith('/frota/')) {
      if (!locacaoAtiva()) return notFound(res);
    }
    // /locacoes/nova = mesma tela da frota, no modo "Nova locação" (igual ao WSYS:
    // escolhe o veículo num campo só, de qualquer modelo).
    if ((pathname === '/frota' || pathname === '/locacoes/nova') && method === 'GET') {
      const modelos = db.prepare('SELECT * FROM frota WHERE ativo = 1 ORDER BY identificacao ASC').all();
      const locAtivas = db.prepare(
        `SELECT l.*, c.nome AS cliente_nome FROM locacoes l
         LEFT JOIN clientes c ON c.id = l.cliente_id
         WHERE l.status = 'ativa'
         ORDER BY l.data_saida ASC, l.id ASC`
      ).all();
      const porModelo = {};
      for (const l of locAtivas) {
        (porModelo[l.frota_id] = porModelo[l.frota_id] || []).push(l);
      }
      for (const mod of modelos) mod.locacoes = porModelo[mod.id] || [];
      // Motos cadastradas (unidades) disponíveis de cada modelo, pra escolher na hora de alugar.
      const unidDisp = db.prepare(
        `SELECT u.* FROM frota_unidades u WHERE u.frota_id = ? AND u.ativo = 1 AND u.em_manutencao = 0
           AND ${SQL_LOC_ATIVA_DA_UNIDADE} IS NULL ORDER BY u.placa, u.chassi`
      );
      const qtdUnid = db.prepare('SELECT COUNT(*) c FROM frota_unidades WHERE frota_id = ?');
      for (const mod of modelos) { mod.unidades_disp = unidDisp.all(mod.id); mod.qtd_unidades = qtdUnid.get(mod.id).c; }
      const prefill = url.searchParams.get('alugar')
        ? { alugar: url.searchParams.get('alugar'), cliente: url.searchParams.get('cliente'), agendamento: url.searchParams.get('agendamento') }
        : null;
      if (prefill && prefill.agendamento) {
        const ag = db.prepare('SELECT * FROM locacao_agendamentos WHERE id = ?').get(prefill.agendamento);
        if (ag) prefill.ag = ag;
      }
      // Agrega as parcelas de cada locação ativa (total, pagas, aberto, próxima pendente).
      const parcelasDe = db.prepare('SELECT * FROM locacao_parcelas WHERE locacao_id = ? ORDER BY numero ASC');
      for (const l of locAtivas) {
        const ps = parcelasDe.all(l.id);
        l.parcelas_total = ps.length;
        l.parcelas_pagas = ps.filter((p) => p.pago).length;
        l.valor_total = ps.reduce((s, p) => s + (Number(p.valor) || 0), 0);
        l.valor_aberto = ps.filter((p) => !p.pago).reduce((s, p) => s + (Number(p.valor) || 0), 0);
        const prox = ps.find((p) => !p.pago);
        l.proxima_parcela_id = prox ? prox.id : null;
        l.proxima_venc = prox ? prox.vencimento : null;
      }
      const clientes = db.prepare('SELECT id, nome FROM clientes ORDER BY nome ASC').all();
      const ar = db.prepare('SELECT COALESCE(SUM(valor),0) t, COUNT(*) c FROM locacao_parcelas WHERE pago = 0 AND valor > 0').get();
      const vendedoresLoc = db.prepare('SELECT id, name FROM users WHERE ativo = 1 ORDER BY name ASC').all();
      return send(res, 200, frotaPainelPage({ user, vendedores: vendedoresLoc, flash: takeFlash(session.sessionId), modelos, clientes, csrfToken: session.csrfToken, podeGerenciar: gestaoLocacao(user), totalReceber: ar.t, qtdPendentes: ar.c, prefill, novaLocacao: pathname === '/locacoes/nova', modeloSel: pathname === '/locacoes/nova' ? toIntOrNull(url.searchParams.get('modelo')) : null }));
    }
    if (pathname === '/frota/cobranca' && method === 'GET') {
      if (!gestaoLocacao(user)) return forbidden(res);
      const COLS_PARCELA = `pa.id AS id, pa.numero AS numero, pa.valor AS valor, pa.vencimento AS vencimento, pa.pago AS pago,
         pa.data_pagamento AS data_pagamento, pa.forma_pagamento AS forma_pagamento,
         l.id AS locacao_id, l.status AS status, l.chassi AS chassi, c.nome AS cliente_nome, c.telefone AS cliente_telefone, f.identificacao AS modelo_nome,
         (SELECT COUNT(*) FROM locacao_parcelas pp WHERE pp.locacao_id = pa.locacao_id) AS total_parcelas`;
      const pendencias = db.prepare(
        `SELECT ${COLS_PARCELA}
         FROM locacao_parcelas pa
         JOIN locacoes l ON l.id = pa.locacao_id
         LEFT JOIN clientes c ON c.id = l.cliente_id
         LEFT JOIN frota f ON f.id = l.frota_id
         WHERE pa.pago = 0 AND pa.valor > 0
         ORDER BY (pa.vencimento IS NULL), pa.vencimento ASC, pa.locacao_id ASC, pa.numero ASC`
      ).all();
      const pagosRecentes = db.prepare(
        `SELECT ${COLS_PARCELA}
         FROM locacao_parcelas pa
         JOIN locacoes l ON l.id = pa.locacao_id
         LEFT JOIN clientes c ON c.id = l.cliente_id
         LEFT JOIN frota f ON f.id = l.frota_id
         WHERE pa.pago = 1
         ORDER BY pa.data_pagamento DESC, pa.id DESC LIMIT 20`
      ).all();
      // Busca de cliente (nome, telefone, chassi, modelo ou nº da locação).
      const q = String(url.searchParams.get('q') || '').trim();
      const casa = (p) => bateBusca(q, [p.cliente_nome, p.cliente_telefone, p.chassi, p.modelo_nome, '#' + p.locacao_id]);
      // Padrão: só o que é para cobrar agora (vencidas + próximos 7 dias). "Ver todas" mostra a
      // carteira inteira (parcelas futuras até o fim dos contratos). Buscando cliente, mostra tudo dele.
      const verTodas = url.searchParams.get('ver') === 'todas';
      const hojeSP = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
      const limite = new Date(Date.parse(hojeSP + 'T12:00:00Z') + 7 * 86400000).toISOString().slice(0, 10);
      const carteira = pendencias.reduce((s, p) => s + (Number(p.valor) || 0), 0);
      const vencidasArr = pendencias.filter((p) => p.vencimento && p.vencimento < hojeSP);
      const resumo = {
        carteira, qtdCarteira: pendencias.length,
        vencido: vencidasArr.reduce((s, p) => s + (Number(p.valor) || 0), 0), qtdVencidas: vencidasArr.length,
        proximos: pendencias.filter((p) => p.vencimento && p.vencimento >= hojeSP && p.vencimento <= limite).reduce((s, p) => s + (Number(p.valor) || 0), 0),
      };
      let pendFiltradas = q ? pendencias.filter(casa) : pendencias;
      if (!q && !verTodas) pendFiltradas = pendFiltradas.filter((p) => !p.vencimento || p.vencimento <= limite);
      const pagosFiltrados = q ? pagosRecentes.filter(casa) : pagosRecentes;
      const total = pendFiltradas.reduce((s, p) => s + (Number(p.valor) || 0), 0);
      return send(res, 200, cobrancaPage({ user, flash: takeFlash(session.sessionId), pendencias: pendFiltradas, pagosRecentes: pagosFiltrados, total, csrfToken: session.csrfToken, q, verTodas, resumo, limite }));
    }
    if (pathname === '/frota/nova' && method === 'GET') {
      if (!gestaoLocacao(user)) return forbidden(res);
      return send(res, 200, frotaFormPage({ user, flash: takeFlash(session.sessionId), moto: null, csrfToken: session.csrfToken }));
    }
    if (pathname === '/frota' && method === 'POST') {
      if (!gestaoLocacao(user)) return forbidden(res);
      if (!body.identificacao || !body.identificacao.trim()) {
        return send(res, 400, frotaFormPage({ user, flash: { type: 'error', message: 'Informe o nome do modelo.' }, moto: body, csrfToken: session.csrfToken }));
      }
      const repetidoNovo = modeloComMesmoNome(body.identificacao);
      if (repetidoNovo) {
        return send(res, 400, frotaFormPage({ user, flash: { type: 'error', message: `Já existe o modelo "${repetidoNovo.identificacao}". Não crie outro com o mesmo nome: cadastre as motos novas dentro dele (Motos > adicionar).` }, moto: body, csrfToken: session.csrfToken }));
      }
      body.identificacao = padraoNomeModelo(body.identificacao);
      const qtd = toIntOrNull(body.quantidade_total);
      db.prepare(
        `INSERT INTO frota (identificacao, modelo, cor, quantidade_total, valor_diaria, valor_semanal, valor_mensal, observacoes, marca)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        body.identificacao.trim(), (body.modelo || '').trim() || null, (body.cor || '').trim() || null,
        qtd && qtd > 0 ? qtd : 1,
        toFloatOrNull(body.valor_diaria), toFloatOrNull(body.valor_semanal), toFloatOrNull(body.valor_mensal), (body.observacoes || '').trim() || null,
        (body.marca || '').trim() || null
      );
      setFlash(session.sessionId, 'success', 'Modelo cadastrado na frota.');
      return redirect(res, '/frota');
    }
    if ((m = matchRoute('/frota/:id/editar', pathname)) && method === 'GET') {
      if (!gestaoLocacao(user)) return forbidden(res);
      const moto = db.prepare('SELECT * FROM frota WHERE id = ?').get(m.id);
      if (!moto) return notFound(res);
      return send(res, 200, frotaFormPage({ user, flash: takeFlash(session.sessionId), moto, csrfToken: session.csrfToken }));
    }
    if ((m = matchRoute('/frota/:id', pathname)) && method === 'POST') {
      if (!gestaoLocacao(user)) return forbidden(res);
      const moto = db.prepare('SELECT * FROM frota WHERE id = ?').get(m.id);
      if (!moto) return notFound(res);
      if (!body.identificacao || !body.identificacao.trim()) {
        setFlash(session.sessionId, 'error', 'Informe o nome do modelo.');
        return redirect(res, '/frota/' + m.id + '/editar');
      }
      const repetidoEd = modeloComMesmoNome(body.identificacao, moto.id);
      if (repetidoEd) {
        setFlash(session.sessionId, 'error', `Já existe o modelo "${repetidoEd.identificacao}". Use outro nome ou junte os dois modelos em Motos > Juntar.`);
        return redirect(res, '/frota/' + m.id + '/editar');
      }
      body.identificacao = padraoNomeModelo(body.identificacao);
      const qtd = toIntOrNull(body.quantidade_total);
      const pedida = qtd && qtd > 0 ? qtd : 1;
      // Não deixar a quantidade total ficar abaixo do que já está em uso (alugadas + manutenção).
      const ativas = db.prepare("SELECT COUNT(*) c FROM locacoes WHERE frota_id=? AND status='ativa'").get(m.id).c;
      const minimo = ativas + (moto.em_manutencao || 0);
      const novaQtd = pedida < minimo ? minimo : pedida;
      db.prepare(
        `UPDATE frota SET identificacao=?, modelo=?, cor=?, quantidade_total=?, valor_diaria=?, valor_semanal=?, valor_mensal=?, observacoes=?, marca=? WHERE id=?`
      ).run(
        body.identificacao.trim(), (body.modelo || '').trim() || null, (body.cor || '').trim() || null, novaQtd,
        toFloatOrNull(body.valor_diaria), toFloatOrNull(body.valor_semanal), toFloatOrNull(body.valor_mensal), (body.observacoes || '').trim() || null,
        (body.marca || '').trim() || null, m.id
      );
      syncModelo(m.id);
      setFlash(session.sessionId, 'success', 'Modelo atualizado.' + (novaQtd !== pedida ? ` (quantidade ajustada pra ${novaQtd}: já há ${minimo} moto(s) em uso/manutenção)` : ''));
      return redirect(res, '/frota');
    }
    if ((m = matchRoute('/frota/:id/alugar', pathname)) && method === 'POST') {
      const modelo = db.prepare('SELECT * FROM frota WHERE id = ?').get(m.id);
      if (!modelo) return notFound(res);
      const ativas = db.prepare("SELECT COUNT(*) c FROM locacoes WHERE frota_id=? AND status='ativa'").get(m.id).c;
      const disp = (modelo.quantidade_total || 0) - ativas - (modelo.em_manutencao || 0);
      if (disp <= 0) {
        setFlash(session.sessionId, 'error', 'Não há motos disponíveis desse modelo.');
        return redirect(res, '/frota');
      }
      if (!body.cliente_id) { setFlash(session.sessionId, 'error', 'Escolha o cliente (locatário).'); return redirect(res, '/frota'); }
      // Moto cadastrada escolhida: valida e usa os dados dela (chassi/placa/cor/km).
      let unidade = null;
      if (toIntOrNull(body.unidade_id)) {
        unidade = db.prepare(
          `SELECT u.*, ${SQL_LOC_ATIVA_DA_UNIDADE} AS locacao_id FROM frota_unidades u WHERE u.id = ? AND u.frota_id = ?`
        ).get(toIntOrNull(body.unidade_id), m.id);
        if (!unidade || !unidade.ativo || unidade.em_manutencao || unidade.locacao_id) {
          setFlash(session.sessionId, 'error', 'Essa moto não está disponível (locada, em manutenção ou desativada).');
          return redirect(res, '/frota');
        }
        body.chassi = unidade.chassi;
        body.placa = unidade.placa || body.placa;
        body.cor = unidade.cor || body.cor;
        if (!body.km_saida && unidade.km_atual != null) body.km_saida = String(unidade.km_atual);
      } else if (db.prepare('SELECT COUNT(*) c FROM frota_unidades WHERE frota_id = ? AND ativo = 1').get(m.id).c > 0) {
        setFlash(session.sessionId, 'error', 'Este modelo tem motos cadastradas: escolha qual moto está saindo.');
        return redirect(res, '/frota');
      }
      if (!body.chassi || !body.chassi.trim()) { setFlash(session.sessionId, 'error', 'Informe o chassi da moto que saiu.'); return redirect(res, '/frota'); }
      const fotoMoto = (files || []).find((f) => f.fieldName === 'foto_moto' && f.data && f.data.length > 0);
      const fotoCnh = (files || []).find((f) => f.fieldName === 'foto_cnh' && f.data && f.data.length > 0);
      if (!fotoMoto) { setFlash(session.sessionId, 'error', 'A foto da moto na entrega é obrigatória.'); return redirect(res, '/frota'); }
      if (!fotoCnh) { setFlash(session.sessionId, 'error', 'A foto da frente do RG/CNH é obrigatória.'); return redirect(res, '/frota'); }
      const achaArq = (nome) => (files || []).find((f) => f.fieldName === nome && f.data && f.data.length > 0);
      const docVerso = achaArq('foto_doc_verso');
      const selfieDoc = achaArq('foto_selfie_doc');
      const comprovante = achaArq('foto_comprovante');
      if (!docVerso) { setFlash(session.sessionId, 'error', 'A foto do verso do RG/CNH é obrigatória.'); return redirect(res, '/frota'); }
      if (!selfieDoc) { setFlash(session.sessionId, 'error', 'A foto do cliente segurando a CNH é obrigatória.'); return redirect(res, '/frota'); }
      if (!comprovante) { setFlash(session.sessionId, 'error', 'O comprovante de residência é obrigatório.'); return redirect(res, '/frota'); }
      const pagoEntrega = body.pago_entrega === '1' || body.pago_entrega === 'on' ? 1 : 0;
      // Data de saída: a informada no formulário (lançar locação que já saiu), senão hoje.
      const dataSaida = /^\d{4}-\d{2}-\d{2}$/.test((body.data_saida || '').trim()) ? body.data_saida.trim() : hojeSP();
      // Regra: a 1ª parcela vence SEMPRE no dia da locação (data de saída). Ignora vencimento enviado.
      body.vencimento = dataSaida;
      const info = db.prepare(
        `INSERT INTO locacoes (frota_id, unidade_id, cliente_id, chassi, placa, cor, data_saida, devolucao_prevista, valor_combinado, vencimento, pago, data_pagamento, forma_pagamento, observacoes, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ativa')`
      ).run(
        m.id, unidade ? unidade.id : null, toIntOrNull(body.cliente_id), body.chassi.trim(), (body.placa || '').trim() || null, (body.cor || '').trim() || null,
        dataSaida, (body.devolucao_prevista || '').trim() || null, toFloatOrNull(body.valor_combinado),
        (body.vencimento || '').trim() || null, pagoEntrega, pagoEntrega ? hojeSP() : null,
        pagoEntrega ? ((body.forma_pagamento || '').trim() || null) : null,
        (body.observacoes || '').trim() || null
      );
      const locId = info.lastInsertRowid;
      // Vendedor da locação (comissão): o escolhido no formulário, senão quem lançou.
      const vendLoc = toIntOrNull(body.vendedor_id);
      const vendLocOk = vendLoc && db.prepare('SELECT id FROM users WHERE id = ? AND ativo = 1').get(vendLoc) ? vendLoc : user.id;
      db.prepare('UPDATE locacoes SET vendedor_id = ? WHERE id = ?').run(vendLocOk, locId);
      const savedMoto = saveUploadedFile('locacao', locId, fotoMoto);
      const fotoMoto2 = (files || []).find((f) => f.fieldName === 'foto_moto2' && f.data && f.data.length > 0);
      const fotoMoto3 = (files || []).find((f) => f.fieldName === 'foto_moto3' && f.data && f.data.length > 0);
      const fotoMoto4 = (files || []).find((f) => f.fieldName === 'foto_moto4' && f.data && f.data.length > 0);
      const savedMoto2 = fotoMoto2 ? saveUploadedFile('locacao', locId, fotoMoto2) : null;
      const savedMoto3 = fotoMoto3 ? saveUploadedFile('locacao', locId, fotoMoto3) : null;
      const savedMoto4 = fotoMoto4 ? saveUploadedFile('locacao', locId, fotoMoto4) : null;
      const savedCnh = saveUploadedFile('locacao', locId, fotoCnh);
      db.prepare('UPDATE locacoes SET foto_moto_caminho=?, foto_moto2_caminho=?, foto_moto3_caminho=?, foto_moto4_caminho=?, foto_cnh_caminho=? WHERE id=?').run(
        savedMoto ? savedMoto.caminho_arquivo : null,
        savedMoto2 ? savedMoto2.caminho_arquivo : null,
        savedMoto3 ? savedMoto3.caminho_arquivo : null,
        savedMoto4 ? savedMoto4.caminho_arquivo : null,
        savedCnh ? savedCnh.caminho_arquivo : null, locId
      );
      const savedVerso = saveReceiptFile('locacao', locId, docVerso);
      const savedSelfie = saveReceiptFile('locacao', locId, selfieDoc);
      const savedComp = saveReceiptFile('locacao', locId, comprovante);
      db.prepare('UPDATE locacoes SET foto_doc_verso_caminho=?, foto_selfie_doc_caminho=?, comprovante_residencia_caminho=? WHERE id=?').run(
        savedVerso ? savedVerso.caminho_arquivo : null,
        savedSelfie ? savedSelfie.caminho_arquivo : null,
        savedComp ? savedComp.caminho_arquivo : null, locId
      );
      // Gera as parcelas (financeiro da locação). Por período × quantidade, ou 1 manual.
      const addDiasISO = (iso, dias) => { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + dias); return d.toISOString().slice(0, 10); };
      const periodo = (body.periodo || '').trim();
      const quantas = Math.max(1, toIntOrNull(body.quantas) || 1);
      const diasPorPeriodo = { diaria: 1, semanal: 7, mensal: 30 };
      const rateByPeriodo = { diaria: modelo.valor_diaria, semanal: modelo.valor_semanal, mensal: modelo.valor_mensal };
      const parcelas = [];
      if (periodo && diasPorPeriodo[periodo] && rateByPeriodo[periodo] != null) {
        const rate = Number(rateByPeriodo[periodo]) || 0;
        const dias = diasPorPeriodo[periodo];
        const baseVenc = (body.vencimento || '').trim() || dataSaida;
        for (let k = 0; k < quantas; k++) parcelas.push({ numero: k + 1, valor: rate, vencimento: addDiasISO(baseVenc, k * dias) });
      } else {
        parcelas.push({ numero: 1, valor: toFloatOrNull(body.valor_combinado) || 0, vencimento: (body.vencimento || '').trim() || null });
      }
      const hojeISO = hojeSP();
      const insParcela = db.prepare(
        'INSERT INTO locacao_parcelas (locacao_id, numero, valor, vencimento, pago, data_pagamento, forma_pagamento) VALUES (?, ?, ?, ?, ?, ?, ?)'
      );
      for (const pc of parcelas) {
        const paga = pagoEntrega && pc.numero === 1 ? 1 : 0;
        insParcela.run(locId, pc.numero, pc.valor, pc.vencimento, paga, paga ? hojeISO : null, paga ? (body.forma_pagamento || '').trim() || null : null);
      }
      // Desconto: abatido das primeiras parcelas (o contrato mostra total, desconto e total com desconto).
      let desconto = Math.max(0, toFloatOrNull(body.desconto) || 0);
      const descontoAplicado = desconto;
      if (desconto > 0) {
        const abertas = db.prepare('SELECT id, valor FROM locacao_parcelas WHERE locacao_id=? ORDER BY numero').all(locId);
        for (const pa of abertas) {
          if (desconto <= 0) break;
          const tira = Math.min(desconto, Number(pa.valor) || 0);
          db.prepare('UPDATE locacao_parcelas SET valor=? WHERE id=?').run(Math.round(((Number(pa.valor) || 0) - tira) * 100) / 100, pa.id);
          desconto -= tira;
        }
      }
      const totalParc = db.prepare('SELECT COALESCE(SUM(valor),0) t FROM locacao_parcelas WHERE locacao_id=?').get(locId).t;
      db.prepare('UPDATE locacoes SET valor_combinado=? WHERE id=?').run(totalParc, locId);
      db.prepare(
        `UPDATE locacoes SET unidade_id=?, hora_saida=?, hora_retorno=?, km_saida=?, periodo=?, qtd_periodos=?, valor_caucao=?, desconto=?,
           testemunha1_nome=?, testemunha1_rg=?, testemunha2_nome=?, testemunha2_rg=?, fiador_nome=?, fiador_dados=?, compra_garantida=? WHERE id=?`
      ).run(
        unidade ? unidade.id : null, (body.hora_saida || '').trim() || null, (body.hora_retorno || '').trim() || null, toIntOrNull(body.km_saida),
        periodo || null, periodo ? quantas : null, toFloatOrNull(body.valor_caucao), descontoAplicado - desconto,
        (body.testemunha1_nome || '').trim() || null, (body.testemunha1_rg || '').trim() || null,
        (body.testemunha2_nome || '').trim() || null, (body.testemunha2_rg || '').trim() || null,
        (body.fiador_nome || '').trim() || null, (body.fiador_dados || '').trim() || null,
        body.compra_garantida === '1' || body.compra_garantida === 'on' ? 1 : 0, locId
      );
      // Entrada é pagamento (não é caução): vira a parcela nº 0, já paga se marcado, e conta como receita.
      const entrada = toFloatOrNull(body.valor_caucao);
      if (entrada && entrada > 0) {
        const entradaPaga = body.entrada_paga === '1' || body.entrada_paga === 'on';
        const hojeEnt = hojeSP();
        db.prepare(
          "INSERT INTO locacao_parcelas (locacao_id, numero, valor, vencimento, pago, data_pagamento, forma_pagamento, origem) VALUES (?, 0, ?, ?, ?, ?, ?, 'entrada')"
        ).run(locId, entrada, hojeEnt, entradaPaga ? 1 : 0, entradaPaga ? hojeEnt : null, entradaPaga ? (body.forma_entrada || '').trim() || null : null);
        db.prepare('UPDATE locacoes SET valor_combinado = (SELECT SUM(valor) FROM locacao_parcelas WHERE locacao_id=?) WHERE id=?').run(locId, locId);
      }
      if (unidade && toIntOrNull(body.km_saida) != null) db.prepare('UPDATE frota_unidades SET km_atual=? WHERE id=?').run(toIntOrNull(body.km_saida), unidade.id);
      if (toIntOrNull(body.agendamento_id)) {
        db.prepare("UPDATE locacao_agendamentos SET status='convertido', locacao_id=? WHERE id=? AND status='agendado'").run(locId, toIntOrNull(body.agendamento_id));
      }
      // Ocorrências lançadas na aba "Ocorrências" do formulário.
      const insOc = db.prepare('INSERT INTO locacao_ocorrencias (locacao_id, tipo, data_hora, valor, descricao) VALUES (?,?,?,?,?)');
      let nOc = 0;
      for (let k = 1; k <= 5; k++) {
        const desc = (body['ocorr_desc_' + k] || '').trim();
        const val = toFloatOrNull(body['ocorr_valor_' + k]);
        if (!desc && !val) continue;
        const tipo = TIPOS_OCORRENCIA[body['ocorr_tipo_' + k]] ? body['ocorr_tipo_' + k] : 'outros';
        insOc.run(locId, tipo, dataSaida, val, desc || null);
        nOc++;
      }
      const msgParc = parcelas.length > 1 ? ` (${parcelas.length} parcelas geradas)` : '';
      const msgOc = nOc ? ` ${nOc} ocorrência(s) registrada(s).` : '';
      setFlash(session.sessionId, 'success', `Locação registrada — "${modelo.identificacao}" entregue.${msgParc}${msgOc}`);
      if (body.voltar === 'locacoes') return redirect(res, body.criar_outro === '1' ? '/locacoes/nova' : `/locacoes/${locId}`);
      if (body.criar_outro === '1') {
        const ainda = db.prepare("SELECT COUNT(*) c FROM locacoes WHERE frota_id=? AND status='ativa'").get(m.id).c;
        if ((modelo.quantidade_total || 0) - ainda - (modelo.em_manutencao || 0) > 0) return redirect(res, '/frota?alugar=' + m.id);
      }
      return redirect(res, '/frota');
    }
    if ((m = matchRoute('/frota/:id/manutencao', pathname)) && method === 'POST') {
      if (!gestaoLocacao(user)) return forbidden(res);
      const modelo = db.prepare('SELECT * FROM frota WHERE id = ?').get(m.id);
      if (!modelo) return notFound(res);
      const ativas = db.prepare("SELECT COUNT(*) c FROM locacoes WHERE frota_id=? AND status='ativa'").get(m.id).c;
      const disp = (modelo.quantidade_total || 0) - ativas - (modelo.em_manutencao || 0);
      if (disp <= 0) { setFlash(session.sessionId, 'error', 'Não há moto disponível pra mandar pra manutenção.'); return redirect(res, '/frota'); }
      db.prepare('UPDATE frota SET em_manutencao = em_manutencao + 1 WHERE id=?').run(m.id);
      setFlash(session.sessionId, 'success', 'Uma moto marcada em manutenção.');
      return redirect(res, '/frota');
    }
    if ((m = matchRoute('/frota/:id/voltou-manutencao', pathname)) && method === 'POST') {
      if (!gestaoLocacao(user)) return forbidden(res);
      const modelo = db.prepare('SELECT * FROM frota WHERE id = ?').get(m.id);
      if (!modelo) return notFound(res);
      if ((modelo.em_manutencao || 0) > 0) db.prepare('UPDATE frota SET em_manutencao = em_manutencao - 1 WHERE id=?').run(m.id);
      setFlash(session.sessionId, 'success', 'Uma moto voltou da manutenção.');
      return redirect(res, '/frota');
    }
    if ((m = matchRoute('/frota/:id/excluir', pathname)) && method === 'POST') {
      if (!gestaoLocacao(user)) return forbidden(res);
      // Excluir o modelo apaga em cascata as locações (parcelas, fotos, contratos) e as motos dele.
      // Só deixa excluir modelo vazio; com histórico, o caminho é "Juntar" em outro modelo.
      const usoLoc = db.prepare('SELECT COUNT(*) c FROM locacoes WHERE frota_id = ?').get(m.id).c;
      const usoUni = db.prepare('SELECT COUNT(*) c FROM frota_unidades WHERE frota_id = ?').get(m.id).c;
      if (usoLoc || usoUni) {
        setFlash(session.sessionId, 'error', `Este modelo não pode ser excluído: tem ${usoLoc} locação(ões) e ${usoUni} moto(s) cadastradas, e excluir apagaria tudo isso. Para tirar um modelo duplicado, use Motos → "Juntar com outro modelo".`);
        return redirect(res, '/frota/' + m.id + '/editar');
      }
      db.prepare('DELETE FROM frota WHERE id = ?').run(m.id);
      setFlash(session.sessionId, 'success', 'Modelo removido da frota.');
      return redirect(res, '/frota');
    }
    if ((m = matchRoute('/locacoes/:id/devolver', pathname)) && method === 'POST') {
      if (!locacaoAtiva()) return notFound(res);
      const loc = db.prepare('SELECT * FROM locacoes WHERE id = ?').get(m.id);
      if (!loc) return notFound(res);
      db.prepare("UPDATE locacoes SET status='devolvida', data_devolucao=date('now') WHERE id=?").run(m.id);
      setFlash(session.sessionId, 'success', 'Devolução registrada — moto disponível de novo.');
      return redirect(res, '/frota');
    }
    if ((m = matchRoute('/locacoes/:id/pagar', pathname)) && method === 'POST') {
      if (!locacaoAtiva()) return notFound(res);
      if (!gestaoLocacao(user)) return forbidden(res);
      const loc = db.prepare('SELECT id FROM locacoes WHERE id = ?').get(m.id);
      if (!loc) return notFound(res);
      db.prepare("UPDATE locacoes SET pago=1, data_pagamento=date('now'), forma_pagamento=? WHERE id=?").run((body.forma_pagamento || '').trim() || null, m.id);
      setFlash(session.sessionId, 'success', 'Pagamento registrado.');
      return redirect(res, body.voltar === 'cobranca' ? '/frota/cobranca' + (body.q ? '?q=' + encodeURIComponent(body.q) : '') : '/frota');
    }
    if ((m = matchRoute('/locacoes/:id/estornar', pathname)) && method === 'POST') {
      if (!locacaoAtiva()) return notFound(res);
      if (!gestaoLocacao(user)) return forbidden(res);
      const loc = db.prepare('SELECT id FROM locacoes WHERE id = ?').get(m.id);
      if (!loc) return notFound(res);
      db.prepare("UPDATE locacoes SET pago=0, data_pagamento=NULL, forma_pagamento=NULL WHERE id=?").run(m.id);
      setFlash(session.sessionId, 'success', 'Pagamento desfeito.');
      return redirect(res, body.voltar === 'cobranca' ? '/frota/cobranca' + (body.q ? '?q=' + encodeURIComponent(body.q) : '') : '/frota');
    }
    if ((m = matchRoute('/parcelas/:id/pagar', pathname)) && method === 'POST') {
      if (!locacaoAtiva()) return notFound(res);
      if (!gestaoLocacao(user)) return forbidden(res);
      const pc = db.prepare('SELECT id FROM locacao_parcelas WHERE id = ?').get(m.id);
      if (!pc) return notFound(res);
      db.prepare("UPDATE locacao_parcelas SET pago=1, data_pagamento=date('now'), forma_pagamento=? WHERE id=?").run((body.forma_pagamento || '').trim() || null, m.id);
      setFlash(session.sessionId, 'success', 'Parcela recebida.');
      return redirect(res, body.voltar === 'cobranca' ? '/frota/cobranca' + (body.q ? '?q=' + encodeURIComponent(body.q) : '') : '/frota');
    }
    if ((m = matchRoute('/parcelas/:id/estornar', pathname)) && method === 'POST') {
      if (!locacaoAtiva()) return notFound(res);
      if (!gestaoLocacao(user)) return forbidden(res);
      const pc = db.prepare('SELECT id FROM locacao_parcelas WHERE id = ?').get(m.id);
      if (!pc) return notFound(res);
      db.prepare("UPDATE locacao_parcelas SET pago=0, data_pagamento=NULL, forma_pagamento=NULL WHERE id=?").run(m.id);
      setFlash(session.sessionId, 'success', 'Pagamento da parcela desfeito.');
      return redirect(res, body.voltar === 'cobranca' ? '/frota/cobranca' + (body.q ? '?q=' + encodeURIComponent(body.q) : '') : '/frota');
    }
    if ((m = matchRoute('/locacoes/:id/editar', pathname)) && method === 'GET') {
      if (!locacaoAtiva()) return notFound(res);
      if (!gestaoLocacao(user)) return forbidden(res);
      const loc = db.prepare('SELECT * FROM locacoes WHERE id = ?').get(m.id);
      if (!loc) return notFound(res);
      const modelo = db.prepare('SELECT * FROM frota WHERE id = ?').get(loc.frota_id);
      const clientes = db.prepare('SELECT id, nome FROM clientes ORDER BY nome ASC').all();
      const vendedoresLoc = db.prepare('SELECT id, name FROM users WHERE ativo = 1 OR id = ? ORDER BY name ASC').all(loc.vendedor_id || 0);
      return send(res, 200, locacaoEditarPage({ user, vendedores: vendedoresLoc, flash: takeFlash(session.sessionId), loc, modelo, clientes, csrfToken: session.csrfToken }));
    }
    if ((m = matchRoute('/locacoes/:id', pathname)) && method === 'POST') {
      if (!locacaoAtiva()) return notFound(res);
      if (!gestaoLocacao(user)) return forbidden(res);
      const loc = db.prepare('SELECT id FROM locacoes WHERE id = ?').get(m.id);
      if (!loc) return notFound(res);
      if (!body.cliente_id) { setFlash(session.sessionId, 'error', 'Escolha o cliente (locatário).'); return redirect(res, '/locacoes/' + m.id + '/editar'); }
      if (!body.chassi || !body.chassi.trim()) { setFlash(session.sessionId, 'error', 'Informe o chassi.'); return redirect(res, '/locacoes/' + m.id + '/editar'); }
      // Se o chassi mudou, religa a locação à moto cadastrada com esse chassi (comparação limpa).
      const locAtual = db.prepare('SELECT chassi, unidade_id FROM locacoes WHERE id = ?').get(m.id);
      if (normChassi(locAtual.chassi) !== normChassi(body.chassi)) {
        const alvo = normChassi(body.chassi);
        const outra = db
          .prepare("SELECT l.id, l.chassi, c.nome FROM locacoes l LEFT JOIN clientes c ON c.id=l.cliente_id WHERE l.status='ativa' AND l.id <> ?")
          .all(m.id)
          .find((l) => normChassi(l.chassi) === alvo);
        if (outra) {
          setFlash(session.sessionId, 'error', `Essa moto já está na locação ativa #${outra.id} (${outra.nome || 'cliente'}). Confira o chassi.`);
          return redirect(res, '/locacoes/' + m.id + '/editar');
        }
        // Prefere a moto ativa; desativada (duplicada) só se não houver outra.
        const un = db.prepare('SELECT id, chassi, ativo FROM frota_unidades ORDER BY ativo DESC, id').all().find((u) => normChassi(u.chassi) === alvo);
        db.prepare('UPDATE locacoes SET unidade_id = ? WHERE id = ?').run(un ? un.id : null, m.id);
      }
      db.prepare(
        `UPDATE locacoes SET cliente_id=?, chassi=?, placa=?, cor=?, devolucao_prevista=?, observacoes=? WHERE id=?`
      ).run(
        toIntOrNull(body.cliente_id), body.chassi.trim(), (body.placa || '').trim() || null, (body.cor || '').trim() || null,
        (body.devolucao_prevista || '').trim() || null, (body.observacoes || '').trim() || null, m.id
      );
      if ('vendedor_id' in body) {
        const vend = toIntOrNull(body.vendedor_id);
        db.prepare('UPDATE locacoes SET vendedor_id = ? WHERE id = ?').run(vend && db.prepare('SELECT id FROM users WHERE id = ?').get(vend) ? vend : null, m.id);
      }
      setFlash(session.sessionId, 'success', 'Locação atualizada.');
      return redirect(res, '/frota');
    }

    if (pathname === '/etiquetas' && method === 'GET') {
      const pecas = canSeeAllLojas(user)
        ? db.prepare('SELECT id, nome, preco_venda, codigo_barras FROM pecas ORDER BY nome ASC').all()
        : db.prepare('SELECT id, nome, preco_venda, codigo_barras FROM pecas WHERE loja_id = ? ORDER BY nome ASC').all(user.loja_id);
      const lojaEtq = user.loja_id ? db.prepare('SELECT nome FROM lojas WHERE id = ?').get(user.loja_id) : null;
      return send(res, 200, etiquetasPage({
        user,
        flash: takeFlash(session.sessionId),
        pecas,
        selectedId: url.searchParams.get('produto') || '',
        config: getEtiquetaConfig(),
        lojaNome: lojaEtq ? lojaEtq.nome : empresa().nome,
        podeConfigurar: hasManagementAccess(user),
        csrfToken: session.csrfToken,
      }));
    }

    if (pathname === '/etiquetas/config' && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res);
      if (body.csrf !== session.csrfToken) return send(res, 403, 'CSRF inválido');
      setEtiquetaConfig(body);
      setFlash(session.sessionId, 'success', 'Configuração das etiquetas salva — vale em todos os computadores.');
      res.writeHead(302, { Location: '/etiquetas' + (body.produto ? '?produto=' + encodeURIComponent(body.produto) : '') });
      return res.end();
    }

    if (pathname === '/vendas' && method === 'GET') {
      const lojaFiltroId = url.searchParams.get('loja_id') || '';
      const todasLojas = db.prepare('SELECT * FROM lojas WHERE ativo = 1 ORDER BY nome ASC').all();
      const lojasVisiveis = todasLojas.filter((l) => canSeeLoja(user, l.id));

      let vendas = db
        .prepare(
          `SELECT v.*, l.nome as loja_nome, c.nome as cliente_nome, u.name as vendedor_nome
           FROM vendas v
           LEFT JOIN lojas l ON l.id = v.loja_id
           JOIN clientes c ON c.id = v.cliente_id
           LEFT JOIN users u ON u.id = v.vendedor_id
           ORDER BY v.created_at DESC`
        )
        .all();
      vendas = vendas.filter((v) => canSeeLoja(user, v.loja_id));
      if (lojaFiltroId) vendas = vendas.filter((v) => String(v.loja_id) === String(lojaFiltroId));

      // Filtro por vendedor (quem fez a venda) e busca por cliente/número.
      const vendedorFiltroId = url.searchParams.get('vendedor_id') || '';
      if (vendedorFiltroId) vendas = vendas.filter((v) => String(v.vendedor_id) === String(vendedorFiltroId));
      const q = (url.searchParams.get('q') || '').trim().toLowerCase();
      if (q) vendas = vendas.filter((v) => (v.cliente_nome || '').toLowerCase().includes(q) || (v.numero || '').toLowerCase().includes(q) || (v.vendedor_nome || '').toLowerCase().includes(q));

      // Filtro por período (data da venda).
      const deFiltro = url.searchParams.get('de') || '';
      const ateFiltro = url.searchParams.get('ate') || '';
      if (deFiltro) vendas = vendas.filter((v) => (v.created_at || '').slice(0, 10) >= deFiltro);
      if (ateFiltro) vendas = vendas.filter((v) => (v.created_at || '').slice(0, 10) <= ateFiltro);

      // Contagem e valor por status (já filtrado por loja/vendedor/busca/período), depois filtra por status.
      const contagem = { aberta: 0, concluida: 0, cancelada: 0 };
      const somaStatus = { aberta: 0, concluida: 0, cancelada: 0 };
      for (const v of vendas) {
        contagem[v.status] = (contagem[v.status] || 0) + 1;
        somaStatus[v.status] = (somaStatus[v.status] || 0) + (Number(v.valor_total) || 0);
      }
      const statusFiltro = url.searchParams.get('status') || '';
      if (statusFiltro) vendas = vendas.filter((v) => v.status === statusFiltro);

      const vendedores = db.prepare('SELECT DISTINCT u.id, u.name FROM users u JOIN vendas v ON v.vendedor_id = u.id ORDER BY u.name ASC').all();

      return send(res, 200, vendasListPage({
        user,
        flash: takeFlash(session.sessionId),
        vendas,
        lojas: lojasVisiveis,
        lojaFiltroId,
        mostrarColunaLoja: lojasVisiveis.length > 1,
        statusFiltro,
        contagem,
        somaStatus,
        vendedores,
        vendedorFiltroId,
        q: url.searchParams.get('q') || '',
        deFiltro,
        ateFiltro,
      }));
    }

    if (pathname === '/vendas/clientes-json' && method === 'GET') {
      const lista = db.prepare('SELECT id, nome FROM clientes ORDER BY nome ASC').all();
      return send(res, 200, JSON.stringify(lista), { 'Content-Type': 'application/json; charset=utf-8' });
    }

    if (pathname === '/vendas/novo' && method === 'GET') {
      const clientes = db.prepare('SELECT * FROM clientes ORDER BY nome ASC').all();
      if (!clientes.length) {
        setFlash(session.sessionId, 'error', 'Cadastre um cliente antes de registrar uma venda.');
        return redirect(res, '/clientes/novo');
      }
      const lojaPropria = user.loja_id ? db.prepare('SELECT * FROM lojas WHERE id = ?').get(user.loja_id) : null;
      const lojas = canSeeAllLojas(user) ? db.prepare('SELECT * FROM lojas WHERE ativo = 1 ORDER BY nome ASC').all() : [];
      const pecasNovaVenda = pecasComCores(canSeeAllLojas(user)
        ? db.prepare('SELECT * FROM pecas ORDER BY nome ASC').all()
        : db.prepare('SELECT * FROM pecas WHERE loja_id = ? ORDER BY nome ASC').all(user.loja_id));
      return send(res, 200, vendaFormPage({
        user, flash: takeFlash(session.sessionId), clientes, csrfToken: session.csrfToken,
        lojas, lojaFixaNome: canSeeAllLojas(user) ? null : (lojaPropria ? lojaPropria.nome : null),
        pecasDisponiveis: pecasNovaVenda, senhaCaixaConfig: senhaCaixaExigida(),
      }));
    }

    if (pathname === '/vendas' && method === 'POST') {
      const clientes = db.prepare('SELECT * FROM clientes ORDER BY nome ASC').all();
      const lojaPropria = user.loja_id ? db.prepare('SELECT * FROM lojas WHERE id = ?').get(user.loja_id) : null;
      const lojas = canSeeAllLojas(user) ? db.prepare('SELECT * FROM lojas WHERE ativo = 1 ORDER BY nome ASC').all() : [];
      const lojaFixaNome = canSeeAllLojas(user) ? null : (lojaPropria ? lojaPropria.nome : null);
      const lojaIdEscolhida = canSeeAllLojas(user) ? toIntOrNull(body.loja_id) : user.loja_id;
      const pecasNovaVenda = pecasComCores(canSeeAllLojas(user)
        ? db.prepare('SELECT * FROM pecas ORDER BY nome ASC').all()
        : db.prepare('SELECT * FROM pecas WHERE loja_id = ? ORDER BY nome ASC').all(user.loja_id));

      if (!body.cliente_id) {
        return send(res, 400, vendaFormPage({ user, flash: { type: 'error', message: 'Selecione um cliente.' }, clientes, csrfToken: session.csrfToken, lojas, lojaFixaNome, pecasDisponiveis: pecasNovaVenda, senhaCaixaConfig: senhaCaixaExigida() }));
      }
      // Pagamentos (misto) vindos da tela única. Deriva a forma/parcelas-resumo
      // que fica na venda (compat + exibição) e guarda cada pagamento à parte.
      const FORMAS_PGTO = ['dinheiro', 'pix', 'debito', 'credito'];
      let pagamentos = [];
      try {
        pagamentos = JSON.parse(body.pagamentos_json || '[]');
      } catch (_e) {
        pagamentos = [];
      }
      pagamentos = (Array.isArray(pagamentos) ? pagamentos : [])
        .filter((p) => p && FORMAS_PGTO.includes(p.forma) && Number(p.valor) > 0)
        .map((p) => ({
          forma: p.forma,
          valor: Number(p.valor),
          parcelas: p.forma === 'credito' ? Math.max(1, parseInt(p.parcelas, 10) || 1) : null,
        }));
      let formaPagamento = null;
      let parcelas = null;
      if (pagamentos.length === 1) {
        formaPagamento = pagamentos[0].forma;
        parcelas = pagamentos[0].parcelas;
      } else if (pagamentos.length > 1) {
        formaPagamento = 'misto';
      }
      {
        let itensChk = [];
        try {
          itensChk = JSON.parse(body.itens_json || '[]');
        } catch (_e) {
          itensChk = [];
        }
        const falta = faltaEstoque(
          (Array.isArray(itensChk) ? itensChk : [])
            .filter((it) => it && it.peca_id)
            .map((it) => {
              const pk = db.prepare('SELECT e_veiculo FROM pecas WHERE id = ?').get(it.peca_id);
              return { peca_id: it.peca_id, qtd: pk && pk.e_veiculo ? 1 : it.qtd, cor: it.cor };
            })
        );
        if (falta) {
          return send(res, 400, vendaFormPage({ user, flash: { type: 'error', message: falta + ' A venda não foi criada.' }, clientes, csrfToken: session.csrfToken, lojas, lojaFixaNome, pecasDisponiveis: pecasNovaVenda, senhaCaixaConfig: senhaCaixaExigida() }));
        }
      }
      const numero = nextVendaNumber();
      const info = db
        .prepare(
          `INSERT INTO vendas (numero, cliente_id, loja_id, status, valor_total, forma_pagamento, parcelas, observacoes, vendedor_id)
           VALUES (?, ?, ?, 'aberta', 0, ?, ?, ?, ?)`
        )
        .run(numero, body.cliente_id, lojaIdEscolhida, formaPagamento, parcelas, body.observacoes || '', user.id);
      const vendaNovaId = info.lastInsertRowid;

      if (pagamentos.length) {
        const insPg = db.prepare('INSERT INTO venda_pagamentos (venda_id, forma, valor, parcelas) VALUES (?, ?, ?, ?)');
        for (const p of pagamentos) insPg.run(vendaNovaId, p.forma, p.valor, p.parcelas);
      }

      // Itens adicionados na própria tela (venda em tela única). Preço da peça
      // vem do servidor (não do cliente); item avulso usa o preço informado.
      let itensNovos = [];
      try {
        itensNovos = JSON.parse(body.itens_json || '[]');
      } catch (_e) {
        itensNovos = [];
      }
      let estoqueNegativo = false;
      for (const it of Array.isArray(itensNovos) ? itensNovos : []) {
        const qtd = Math.max(1, parseInt(it.qtd, 10) || 1);
        if (it.peca_id) {
          const peca = db.prepare('SELECT * FROM pecas WHERE id = ?').get(it.peca_id);
          if (!peca) continue;
          const ehVeiculo = !!peca.e_veiculo;
          const chassiItem = ehVeiculo ? (it.chassi || '').toString().trim() : '';
          const bateriaItem = ehVeiculo ? (it.bateria_serial || '').toString().trim() : '';
          // Moto = 1 unidade por chassi: trava a quantidade em 1.
          const qtdItem = ehVeiculo ? 1 : qtd;
          const cor = (it.cor || '').toString().trim() || null;
          const nomeItem = peca.nome + (cor ? ' (' + cor + ')' : '');
          const itemInfo = db.prepare('INSERT INTO venda_itens (venda_id, peca_id, nome_peca, quantidade, preco_unitario, cor) VALUES (?, ?, ?, ?, ?, ?)')
            .run(vendaNovaId, peca.id, nomeItem, qtdItem, peca.preco_venda, cor);
          const nova = peca.quantidade - qtdItem;
          db.prepare("UPDATE pecas SET quantidade = ?, updated_at = datetime('now') WHERE id = ?").run(nova, peca.id);
          if (cor) ajustaEstoqueCor(peca.id, cor, qtdItem);
          if (nova < 0) estoqueNegativo = true;
          // Produto marcado como veículo + chassi informado: cadastra a moto em
          // Veículos (no nome do cliente) e liga ao item, pra garantia/O.S. acharem.
          if (ehVeiculo && chassiItem) {
            try {
              const infoBici = db.prepare(
                `INSERT INTO bicicletas (cliente_id, tipo_veiculo, marca, modelo, bateria_serial, chassi_numero, observacoes)
                 VALUES (?, 'moto', '', ?, ?, ?, ?)`
              ).run(body.cliente_id, peca.nome, bateriaItem, chassiItem, `Cadastrado automaticamente pela Venda ${numero}.`);
              db.prepare('UPDATE venda_itens SET bicicleta_id = ? WHERE id = ?').run(infoBici.lastInsertRowid, itemInfo.lastInsertRowid);
            } catch (err) {
              console.error('[venda] Falha ao cadastrar veículo a partir da venda:', err);
            }
          }
        } else if (it.nome && String(it.nome).trim()) {
          const preco = Number(it.preco) || 0;
          db.prepare('INSERT INTO venda_itens (venda_id, nome_peca, quantidade, preco_unitario) VALUES (?, ?, ?, ?)')
            .run(vendaNovaId, String(it.nome).trim(), qtd, preco);
        }
      }
      const subtotalItens = db.prepare('SELECT COALESCE(SUM(quantidade * preco_unitario), 0) as total FROM venda_itens WHERE venda_id = ?').get(vendaNovaId).total;
      const descontoVenda = Math.max(0, toFloatOrNull(body.desconto) || 0);
      const totalNovo = Math.max(0, subtotalItens - descontoVenda);
      db.prepare('UPDATE vendas SET valor_total = ?, desconto = ? WHERE id = ?').run(totalNovo, descontoVenda || null, vendaNovaId);

      // "Criar e receber": dá baixa no mesmo passo (mesma regra do /vendas/:id/finalizar).
      // Se faltar senha do caixa ou comprovante, a venda fica criada (aberta) e o
      // usuário completa a baixa na tela da venda — nada se perde.
      if (body.receber_agora) {
        const itemCountBaixa = db.prepare('SELECT COUNT(*) c FROM venda_itens WHERE venda_id = ?').get(vendaNovaId).c;
        if (itemCountBaixa === 0) {
          setFlash(session.sessionId, 'error', `Venda ${numero} criada, mas sem itens — adicione itens para dar baixa.`);
          return redirect(res, `/vendas/${vendaNovaId}`);
        }
        const vendaParaBaixa = db.prepare('SELECT * FROM vendas WHERE id = ?').get(vendaNovaId);
        const baixa = darBaixaVenda({ venda: vendaParaBaixa, user, body, files, pagamentosNovos: null });
        if (!baixa.ok) {
          setFlash(session.sessionId, 'error', `Venda ${numero} criada, mas a baixa não foi feita: ${baixa.erro}`);
          return redirect(res, `/vendas/${vendaNovaId}`);
        }
        setFlash(
          session.sessionId,
          estoqueNegativo ? 'error' : 'success',
          estoqueNegativo
            ? `Venda ${numero} criada e recebida, mas algum estoque ficou negativo — confira.`
            : `Venda ${numero} criada e recebida. Agora é só emitir a NF-e, se precisar.`
        );
        return redirect(res, `/vendas/${vendaNovaId}`);
      }

      setFlash(
        session.sessionId,
        estoqueNegativo ? 'error' : 'success',
        estoqueNegativo
          ? `Venda ${numero} criada, mas o estoque de algum produto ficou negativo — confira.`
          : `Venda ${numero} criada com os itens.`
      );
      return redirect(res, `/vendas/${vendaNovaId}`);
    }

    if ((m = matchRoute('/vendas/:id', pathname)) && method === 'GET') {
      const venda = db
        .prepare(
          `SELECT v.*, c.nome as cliente_nome, l.nome as loja_nome, u.name as vendedor_nome FROM vendas v
           JOIN clientes c ON c.id = v.cliente_id LEFT JOIN lojas l ON l.id = v.loja_id LEFT JOIN users u ON u.id = v.vendedor_id WHERE v.id = ?`
        )
        .get(m.id);
      if (!venda) return notFound(res);
      if (!canSeeLoja(user, venda.loja_id)) return forbidden(res);
      const itens = db.prepare('SELECT * FROM venda_itens WHERE venda_id = ? ORDER BY created_at DESC').all(m.id);
      const pecasDisponiveis = pecasComCores(
        venda.loja_id
          ? db.prepare('SELECT * FROM pecas WHERE loja_id = ? ORDER BY nome ASC').all(venda.loja_id)
          : canSeeAllLojas(user)
          ? db.prepare('SELECT * FROM pecas ORDER BY nome ASC').all()
          : db.prepare('SELECT * FROM pecas WHERE loja_id = ? ORDER BY nome ASC').all(user.loja_id)
      );
      const servicosDisponiveis = db.prepare('SELECT * FROM tipos_servico WHERE ativo = 1 ORDER BY nome ASC').all();
      const pagamentosVenda = db.prepare('SELECT * FROM venda_pagamentos WHERE venda_id = ? ORDER BY id ASC').all(m.id);
      const vendedoresVenda = db.prepare('SELECT id, name FROM users WHERE ativo = 1 ORDER BY name ASC').all();
      return send(res, 200, vendaShowPage({ user, flash: takeFlash(session.sessionId), venda, itens, pecasDisponiveis, servicosDisponiveis, csrfToken: session.csrfToken, configFiscal: getConfigFiscal(), pagamentos: pagamentosVenda, podeAlterar: podeAlterarExcluir(user), senhaCaixaConfig: senhaCaixaExigida(), vendedores: vendedoresVenda, caixaInfo: caixaInfoParaVenda(user, venda) }));
    }

    if ((m = matchRoute('/vendas/:id/itens', pathname)) && method === 'POST') {
      const venda = db.prepare('SELECT * FROM vendas WHERE id = ?').get(m.id);
      if (!venda) return notFound(res);
      if (!canEditLoja(user, venda.loja_id)) return forbidden(res);
      if (venda.status !== 'aberta') {
        setFlash(session.sessionId, 'error', 'Esta venda já foi finalizada e não pode mais ser alterada.');
        return redirect(res, `/vendas/${m.id}`);
      }

      if (typeof body.produto_id === 'string' && body.produto_id.startsWith('servico:')) {
        const tipoServicoId = body.produto_id.slice('servico:'.length);
        const servico = db.prepare('SELECT * FROM tipos_servico WHERE id = ? AND ativo = 1').get(tipoServicoId);
        if (!servico) {
          setFlash(session.sessionId, 'error', 'Tipo de serviço não encontrado ou inativo.');
          return redirect(res, `/vendas/${m.id}`);
        }
        const quantidadeServico = toIntOrNull(body.quantidade) || 1;
        db.prepare(
          'INSERT INTO venda_itens (venda_id, tipo_servico_id, nome_peca, quantidade, preco_unitario) VALUES (?, ?, ?, ?, ?)'
        ).run(m.id, servico.id, servico.nome, quantidadeServico, servico.valor);
        const novoTotalServico = db.prepare('SELECT COALESCE(SUM(quantidade * preco_unitario), 0) as total FROM venda_itens WHERE venda_id = ?').get(m.id).total;
        db.prepare('UPDATE vendas SET valor_total = ? WHERE id = ?').run(novoTotalServico, m.id);
        setFlash(session.sessionId, 'success', `Serviço "${servico.nome}" adicionado à venda.`);
        return redirect(res, `/vendas/${m.id}`);
      }

      if (body.produto_id === 'veiculo') {
        const marca = (body.veiculo_marca || '').trim();
        const modelo = (body.veiculo_modelo || '').trim();
        const precoVenda = toFloatOrNull(body.veiculo_preco_venda);
        const tipoVeiculo = body.tipo_veiculo === 'moto' ? 'moto' : 'bicicleta';
        if (!modelo || !precoVenda) {
          setFlash(session.sessionId, 'error', 'Informe pelo menos o modelo e o preço de venda do veículo.');
          return redirect(res, `/vendas/${m.id}`);
        }
        const infoBici = db
          .prepare(
            `INSERT INTO bicicletas (cliente_id, tipo_veiculo, marca, modelo, bateria_serial, chassi_numero, observacoes)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            venda.cliente_id, tipoVeiculo, marca, modelo,
            body.veiculo_bateria_serial || '', body.veiculo_chassi_numero || '',
            `Cadastrado automaticamente pela Venda Direto ${venda.numero}.`
          );
        const bicicletaId = infoBici.lastInsertRowid;
        const fotoChassiFile = files.find((f) => f.fieldName === 'veiculo_foto_chassi' && f.data && f.data.length > 0);
        const fotoBateriaFile = files.find((f) => f.fieldName === 'veiculo_foto_bateria' && f.data && f.data.length > 0);
        if (fotoChassiFile) replaceBicicletaMedia(bicicletaId, 'chassi', fotoChassiFile);
        if (fotoBateriaFile) replaceBicicletaMedia(bicicletaId, 'bateria_serial', fotoBateriaFile);

        db.prepare(
          'INSERT INTO venda_itens (venda_id, bicicleta_id, nome_peca, quantidade, preco_unitario) VALUES (?, ?, ?, 1, ?)'
        ).run(m.id, bicicletaId, `${marca} ${modelo}`.trim(), precoVenda);
        const novoTotalVeiculo = db.prepare('SELECT COALESCE(SUM(quantidade * preco_unitario), 0) as total FROM venda_itens WHERE venda_id = ?').get(m.id).total;
        db.prepare('UPDATE vendas SET valor_total = ? WHERE id = ?').run(novoTotalVeiculo, m.id);
        setFlash(session.sessionId, 'success', `Veículo "${`${marca} ${modelo}`.trim()}" adicionado à venda e cadastrado em Veículos.`);
        return redirect(res, `/vendas/${m.id}`);
      }

      if (!body.produto_id) {
        setFlash(session.sessionId, 'error', 'Selecione um produto pra adicionar.');
        return redirect(res, `/vendas/${m.id}`);
      }
      const peca = db.prepare('SELECT * FROM pecas WHERE id = ?').get(body.produto_id);
      const quantidade = toIntOrNull(body.quantidade) || 1;
      if (!peca) {
        setFlash(session.sessionId, 'error', 'Produto não encontrado no estoque.');
        return redirect(res, `/vendas/${m.id}`);
      }
      if (quantidade < 1) {
        setFlash(session.sessionId, 'error', 'Quantidade inválida.');
        return redirect(res, `/vendas/${m.id}`);
      }
      // Cor: obrigatória quando o produto tem cores cadastradas (pra baixar a cor certa).
      const temCores = db.prepare('SELECT COUNT(*) c FROM peca_cores WHERE peca_id = ?').get(peca.id).c > 0;
      const cor = (body.cor || '').trim() || null;
      if (temCores && !cor) {
        setFlash(session.sessionId, 'error', `O produto "${peca.nome}" tem cores — escolha qual cor está saindo.`);
        return redirect(res, `/vendas/${m.id}`);
      }
      const faltaV = faltaEstoque([{ peca_id: peca.id, qtd: quantidade, cor }]);
      if (faltaV) {
        setFlash(session.sessionId, 'error', faltaV);
        return redirect(res, `/vendas/${m.id}`);
      }
      const nomeItem = peca.nome + (cor ? ' (' + cor + ')' : '');
      // Preço: usa o informado (desconto/ajuste nesta venda) se válido; senão o do cadastro.
      const precoInformado = toFloatOrNull(body.preco_unitario);
      const precoFinal = precoInformado != null && precoInformado >= 0 ? precoInformado : peca.preco_venda;
      db.prepare(
        'INSERT INTO venda_itens (venda_id, peca_id, nome_peca, quantidade, preco_unitario, cor) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(m.id, peca.id, nomeItem, quantidade, precoFinal, cor);
      const novaQuantidade = peca.quantidade - quantidade;
      db.prepare("UPDATE pecas SET quantidade = ?, updated_at = datetime('now') WHERE id = ?").run(novaQuantidade, peca.id);
      if (cor) ajustaEstoqueCor(peca.id, cor, quantidade);
      const novoTotal = db.prepare('SELECT COALESCE(SUM(quantidade * preco_unitario), 0) as total FROM venda_itens WHERE venda_id = ?').get(m.id).total;
      db.prepare('UPDATE vendas SET valor_total = ? WHERE id = ?').run(novoTotal, m.id);
      setFlash(
        session.sessionId,
        novaQuantidade <= 0 ? 'error' : 'success',
        novaQuantidade <= 0
          ? `Produto "${peca.nome}" adicionado à venda. Atenção: o estoque desse produto ficou zerado ou negativo (${novaQuantidade}).`
          : `Produto "${peca.nome}" adicionado à venda.`
      );
      return redirect(res, `/vendas/${m.id}`);
    }

    if ((m = matchRoute('/vendas/:id/itens/:itemId/excluir', pathname)) && method === 'POST') {
      const venda = db.prepare('SELECT * FROM vendas WHERE id = ?').get(m.id);
      if (!venda) return notFound(res);
      if (!canEditLoja(user, venda.loja_id)) return forbidden(res);
      if (venda.status !== 'aberta') {
        setFlash(session.sessionId, 'error', 'Esta venda já foi finalizada e não pode mais ser alterada.');
        return redirect(res, `/vendas/${m.id}`);
      }
      const item = db.prepare('SELECT * FROM venda_itens WHERE id = ? AND venda_id = ?').get(m.itemId, m.id);
      if (item) {
        if (item.peca_id) {
          db.prepare("UPDATE pecas SET quantidade = quantidade + ?, updated_at = datetime('now') WHERE id = ?").run(item.quantidade, item.peca_id);
          if (item.cor) ajustaEstoqueCor(item.peca_id, item.cor, -item.quantidade);
        }
        db.prepare('DELETE FROM venda_itens WHERE id = ?').run(item.id);
        const novoTotal = db.prepare('SELECT COALESCE(SUM(quantidade * preco_unitario), 0) as total FROM venda_itens WHERE venda_id = ?').get(m.id).total;
        db.prepare('UPDATE vendas SET valor_total = ? WHERE id = ?').run(novoTotal, m.id);
        if (item.bicicleta_id) {
          setFlash(session.sessionId, 'success', 'Item removido da venda. O veículo cadastrado permanece no cadastro do cliente (módulo Veículos).');
          return redirect(res, `/vendas/${m.id}`);
        }
        if (item.tipo_servico_id) {
          setFlash(session.sessionId, 'success', 'Serviço removido da venda.');
          return redirect(res, `/vendas/${m.id}`);
        }
        setFlash(session.sessionId, 'success', 'Item removido da venda e devolvido ao estoque.');
      }
      return redirect(res, `/vendas/${m.id}`);
    }

    if ((m = matchRoute('/vendas/:id/vendedor', pathname)) && method === 'POST') {
      if (bloqueiaAlterar(res, user)) return;
      const venda = db.prepare('SELECT * FROM vendas WHERE id = ?').get(m.id);
      if (!venda) return notFound(res);
      if (!canEditLoja(user, venda.loja_id)) return forbidden(res);
      // Depois da baixa, trocar o vendedor mexe em comissão: só Direção/Gerência.
      if (venda.status === 'concluida' && !hasManagementAccess(user)) {
        setFlash(session.sessionId, 'error', 'Venda já recebida: só a Direção/Gerência pode trocar o vendedor.');
        return redirect(res, `/vendas/${m.id}`);
      }
      const novoVendedorId = body.vendedor_id ? toIntOrNull(body.vendedor_id) : null;
      if (novoVendedorId !== null) {
        const vOk = db.prepare('SELECT id FROM users WHERE id = ? AND ativo = 1').get(novoVendedorId);
        if (!vOk) {
          setFlash(session.sessionId, 'error', 'Vendedor inválido.');
          return redirect(res, `/vendas/${m.id}`);
        }
      }
      db.prepare('UPDATE vendas SET vendedor_id = ? WHERE id = ?').run(novoVendedorId, m.id);
      setFlash(session.sessionId, 'success', 'Vendedor da venda atualizado.');
      return redirect(res, `/vendas/${m.id}`);
    }

    if ((m = matchRoute('/vendas/:id/cancelar', pathname)) && method === 'POST') {
      const venda = db.prepare('SELECT * FROM vendas WHERE id = ?').get(m.id);
      if (!venda) return notFound(res);
      if (!canEditLoja(user, venda.loja_id)) return forbidden(res);
      if (venda.status !== 'aberta') {
        setFlash(session.sessionId, 'error', 'Só dá pra cancelar uma venda que está aguardando pagamento.');
        return redirect(res, `/vendas/${m.id}`);
      }
      if (venda.nfe_status === 'autorizado') {
        setFlash(session.sessionId, 'error', 'Esta venda tem NF-e autorizada. Cancele a NF-e antes de cancelar a venda.');
        return redirect(res, `/vendas/${m.id}`);
      }
      // Devolve o estoque de cada item de peça (produto normal e cor específica).
      const itensCancel = db.prepare('SELECT * FROM venda_itens WHERE venda_id = ?').all(m.id);
      for (const item of itensCancel) {
        if (item.peca_id) {
          db.prepare("UPDATE pecas SET quantidade = quantidade + ?, updated_at = datetime('now') WHERE id = ?").run(item.quantidade, item.peca_id);
          if (item.cor) ajustaEstoqueCor(item.peca_id, item.cor, -item.quantidade);
        }
      }
      db.prepare("UPDATE vendas SET status='cancelada' WHERE id = ?").run(m.id);
      setFlash(session.sessionId, 'success', 'Venda cancelada e estoque devolvido.');
      return redirect(res, `/vendas/${m.id}`);
    }

    if ((m = matchRoute('/vendas/:id/finalizar', pathname)) && method === 'POST') {
      const venda = db.prepare('SELECT * FROM vendas WHERE id = ?').get(m.id);
      if (!venda) return notFound(res);
      if (!canEditLoja(user, venda.loja_id)) return forbidden(res);
      if (venda.status !== 'aberta') {
        setFlash(session.sessionId, 'error', venda.status === 'cancelada' ? 'Esta venda está cancelada — não dá pra dar baixa.' : 'Esta venda já está finalizada.');
        return redirect(res, `/vendas/${m.id}`);
      }
      const itemCount = db.prepare('SELECT COUNT(*) c FROM venda_itens WHERE venda_id = ?').get(m.id).c;
      if (itemCount === 0) {
        setFlash(session.sessionId, 'error', 'Adicione pelo menos um item antes de dar baixa na venda.');
        return redirect(res, `/vendas/${m.id}`);
      }
      const baixa = darBaixaVenda({ venda, user, body, files, pagamentosNovos: parsePagamentosForm(body.pagamentos_json) });
      if (!baixa.ok) {
        setFlash(session.sessionId, 'error', baixa.erro);
        return redirect(res, `/vendas/${m.id}`);
      }
      if (baixa.troco > 0) {
        setFlash(session.sessionId, 'success', `Baixa confirmada — pagamento registrado. Troco: ${formatMoney(baixa.troco)}.`);
        return redirect(res, `/vendas/${m.id}`);
      }
      setFlash(session.sessionId, 'success', 'Baixa confirmada — pagamento registrado.');
      return redirect(res, `/vendas/${m.id}`);
    }

    // ---------------- USUÁRIOS (Direção e Gerência apenas) ----------------
    if (pathname === '/usuarios' && method === 'GET') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const usuarios = db
        .prepare(
          `SELECT u.*, l.nome as loja_nome, np.nome as nivel_nome
           FROM users u
           LEFT JOIN lojas l ON l.id = u.loja_id
           LEFT JOIN niveis_permissao np ON np.id = u.nivel_id
           ORDER BY u.name ASC`
        )
        .all();
      return send(res, 200, usuariosListPage({ user, flash: takeFlash(session.sessionId), usuarios, csrfToken: session.csrfToken }));
    }

    if (pathname === '/usuarios/novo' && method === 'GET') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const lojas = db.prepare('SELECT * FROM lojas WHERE ativo = 1 ORDER BY nome ASC').all();
      const niveis = listNiveis();
      return send(res, 200, usuarioFormPage({ user, flash: takeFlash(session.sessionId), usuario: null, csrfToken: session.csrfToken, lojas, niveis }));
    }

    if (pathname === '/usuarios' && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const lojas = db.prepare('SELECT * FROM lojas WHERE ativo = 1 ORDER BY nome ASC').all();
      const niveis = listNiveis();
      const nome = (body.name || '').trim();
      const emailNovo = (body.email || '').trim().toLowerCase();
      const senha = (body.password || '').trim();
      const nivelId = toIntOrNull(body.nivel_id);
      const nivelValido = nivelId && niveis.some((n) => n.id === nivelId);
      const lojaId = toIntOrNull(body.loja_id);
      const podeVerOutrasLojas = body.pode_ver_outras_lojas ? 1 : 0;
      if (!nome || !emailNovo || !senha || !nivelValido) {
        return send(res, 400, usuarioFormPage({ user, flash: { type: 'error', message: 'Nome, e-mail, senha e nível de acesso são obrigatórios.' }, usuario: { ...body, name: nome, email: emailNovo }, csrfToken: session.csrfToken, lojas, niveis }));
      }
      const existente = db.prepare('SELECT id FROM users WHERE email = ?').get(emailNovo);
      if (existente) {
        return send(res, 400, usuarioFormPage({ user, flash: { type: 'error', message: 'Já existe um usuário com esse e-mail.' }, usuario: { ...body, name: nome, email: emailNovo }, csrfToken: session.csrfToken, lojas, niveis }));
      }
      const salt = crypto.randomBytes(16).toString('hex');
      const hash = hashPassword(senha, salt);
      db.prepare('INSERT INTO users (name, email, password_hash, password_salt, nivel_id, loja_id, pode_ver_outras_lojas) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
        nome, emailNovo, hash, salt, nivelId, lojaId, podeVerOutrasLojas
      );
      setFlash(session.sessionId, 'success', 'Usuário cadastrado.');
      return redirect(res, '/usuarios');
    }

    if ((m = matchRoute('/usuarios/:id/editar', pathname)) && method === 'GET') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const usuario = db.prepare('SELECT * FROM users WHERE id = ?').get(m.id);
      if (!usuario) return notFound(res);
      const lojas = db.prepare('SELECT * FROM lojas WHERE ativo = 1 ORDER BY nome ASC').all();
      const niveis = listNiveis();
      return send(res, 200, usuarioFormPage({ user, flash: takeFlash(session.sessionId), usuario, csrfToken: session.csrfToken, lojas, niveis }));
    }

    if ((m = matchRoute('/usuarios/:id', pathname)) && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const usuario = db.prepare('SELECT * FROM users WHERE id = ?').get(m.id);
      if (!usuario) return notFound(res);
      const lojas = db.prepare('SELECT * FROM lojas WHERE ativo = 1 ORDER BY nome ASC').all();
      const niveis = listNiveis();
      const nome = (body.name || '').trim();
      const emailNovo = (body.email || '').trim().toLowerCase();
      const senhaNova = (body.password || '').trim();
      const nivelIdBody = toIntOrNull(body.nivel_id);
      const nivelId = nivelIdBody && niveis.some((n) => n.id === nivelIdBody) ? nivelIdBody : usuario.nivel_id;
      const lojaId = toIntOrNull(body.loja_id);
      const podeVerOutrasLojas = body.pode_ver_outras_lojas ? 1 : 0;
      if (!nome || !emailNovo) {
        return send(res, 400, usuarioFormPage({ user, flash: { type: 'error', message: 'Nome e e-mail são obrigatórios.' }, usuario: { ...usuario, ...body, name: nome, email: emailNovo }, csrfToken: session.csrfToken, lojas, niveis }));
      }
      const dupEmail = db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(emailNovo, m.id);
      if (dupEmail) {
        return send(res, 400, usuarioFormPage({ user, flash: { type: 'error', message: 'Já existe outro usuário com esse e-mail.' }, usuario: { ...usuario, ...body, name: nome, email: emailNovo }, csrfToken: session.csrfToken, lojas, niveis }));
      }
      if (senhaNova) {
        const salt = crypto.randomBytes(16).toString('hex');
        const hash = hashPassword(senhaNova, salt);
        db.prepare('UPDATE users SET name=?, email=?, nivel_id=?, loja_id=?, pode_ver_outras_lojas=?, password_hash=?, password_salt=? WHERE id=?').run(
          nome, emailNovo, nivelId, lojaId, podeVerOutrasLojas, hash, salt, m.id
        );
      } else {
        db.prepare('UPDATE users SET name=?, email=?, nivel_id=?, loja_id=?, pode_ver_outras_lojas=? WHERE id=?').run(
          nome, emailNovo, nivelId, lojaId, podeVerOutrasLojas, m.id
        );
      }
      const pctOk = (v) => { const n = toFloatOrNull(v); return n != null && n >= 0 && n <= 100 ? Math.round(n * 100) / 100 : null; };
      const modoMoto = body.comissao_moto_modo === 'tabela' ? 'tabela' : 'pct';
      db.prepare('UPDATE users SET comissao_moto_modo=?, comissao_moto_pct=?, comissao_locacao_pct=?, comissao_seguro_pct=? WHERE id=?').run(
        modoMoto, pctOk(body.comissao_moto_pct), pctOk(body.comissao_locacao_pct), pctOk(body.comissao_seguro_pct), m.id
      );
      setFlash(session.sessionId, 'success', 'Usuário atualizado.');
      return redirect(res, '/usuarios');
    }

    if ((m = matchRoute('/usuarios/:id/desativar', pathname)) && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res);
      if (String(user.id) === String(m.id)) {
        setFlash(session.sessionId, 'error', 'Você não pode desativar seu próprio usuário.');
        return redirect(res, '/usuarios');
      }
      const alvo = db.prepare('SELECT * FROM users WHERE id = ?').get(m.id);
      if (!alvo) return notFound(res);
      const configAtivos = countUsuariosAtivosComAcesso('configuracoes');
      if (userCanAccessModulo(alvo, 'configuracoes') && configAtivos <= 1) {
        setFlash(session.sessionId, 'error', 'Não é possível desativar o último usuário com acesso a Configurações.');
        return redirect(res, '/usuarios');
      }
      db.prepare('UPDATE users SET ativo = 0 WHERE id = ?').run(m.id);
      setFlash(session.sessionId, 'success', 'Usuário desativado.');
      return redirect(res, '/usuarios');
    }

    // ---------------- NÍVEIS DE PERMISSÃO (Configurações) ----------------
    if (pathname === '/niveis' && method === 'GET') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const niveis = listNiveis();
      const permissoesPorNivel = {};
      for (const n of niveis) permissoesPorNivel[n.id] = getNivelPermissoesMap(n.id);
      return send(res, 200, niveisPage({ user, flash: takeFlash(session.sessionId), niveis, permissoesPorNivel, csrfToken: session.csrfToken }));
    }

    if (pathname === '/niveis' && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res);
      try {
        createNivel(body.nome);
        setFlash(session.sessionId, 'success', 'Nível criado. Agora marque o que ele pode ver na tabela abaixo.');
      } catch (err) {
        setFlash(session.sessionId, 'error', err.message);
      }
      return redirect(res, '/niveis');
    }

    if ((m = matchRoute('/niveis/:id/renomear', pathname)) && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res);
      try {
        renameNivel(toIntOrNull(m.id), body.nome);
        setFlash(session.sessionId, 'success', 'Nível renomeado.');
      } catch (err) {
        setFlash(session.sessionId, 'error', err.message);
      }
      return redirect(res, '/niveis');
    }

    if ((m = matchRoute('/niveis/:id/excluir', pathname)) && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res);
      try {
        deleteNivel(toIntOrNull(m.id));
        setFlash(session.sessionId, 'success', 'Nível excluído.');
      } catch (err) {
        setFlash(session.sessionId, 'error', err.message);
      }
      return redirect(res, '/niveis');
    }

    if (pathname === '/niveis/permissoes' && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const niveis = listNiveis();
      const matriz = {};
      for (const n of niveis) {
        matriz[n.id] = {};
        for (const modulo of MODULOS.map((mod) => mod.key)) {
          matriz[n.id][modulo] = body[`perm_${n.id}_${modulo}`] ? 1 : 0;
        }
      }
      // trava de segurança: não deixa salvar uma configuração que tiraria o
      // acesso a "Configurações" de TODOS os usuários ativos — sem isso,
      // ninguém mais conseguiria entrar aqui de novo para corrigir o erro.
      const usuariosAtivos = db.prepare('SELECT nivel_id FROM users WHERE ativo = 1').all();
      const sobraAlguemComConfig = usuariosAtivos.some((u) => matriz[u.nivel_id] && matriz[u.nivel_id].configuracoes);
      if (!sobraAlguemComConfig) {
        setFlash(session.sessionId, 'error', 'Não salvo: isso deixaria o sistema sem nenhum usuário ativo com acesso a Configurações, e ninguém mais conseguiria corrigir depois.');
        return redirect(res, '/niveis');
      }
      setPermissoesMatrix(matriz);
      // Flag "pode editar/excluir" por nível.
      for (const n of niveis) {
        setPodeAlterar(n.id, body[`pode_alterar_${n.id}`] ? 1 : 0);
      }
      setFlash(session.sessionId, 'success', 'Permissões salvas.');
      return redirect(res, '/niveis');
    }

    if ((m = matchRoute('/usuarios/:id/ativar', pathname)) && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res);
      db.prepare('UPDATE users SET ativo = 1 WHERE id = ?').run(m.id);
      setFlash(session.sessionId, 'success', 'Usuário reativado.');
      return redirect(res, '/usuarios');
    }

    // ---------------- AUDITORIA DE LOGIN (Direção e Gerência apenas) ----------------
    if (pathname === '/auditoria' && method === 'GET') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const logs = db
        .prepare(
          `SELECT la.*, u.name as user_name FROM login_audit la
           LEFT JOIN users u ON u.id = la.user_id
           ORDER BY la.created_at DESC LIMIT 200`
        )
        .all();
      return send(res, 200, auditoriaPage({ user, flash: takeFlash(session.sessionId), logs }));
    }

    // ---------------- BACKUP (Direção e Gerência apenas) ----------------
    if (pathname === '/backup' && method === 'GET') {
      if (!hasManagementAccess(user)) return forbidden(res);
      return send(res, 200, backupPage({
        user,
        flash: takeFlash(session.sessionId),
        csrfToken: session.csrfToken,
        state: readBackupState(),
        emailIsConfigured: mailConfigured(),
        recipients: getBackupRecipients(),
      }));
    }

    if (pathname === '/backup/executar' && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res);
      try {
        const result = await runAutoBackup(db, { recipients: getBackupRecipients() });
        setFlash(
          session.sessionId,
          result.emailError ? 'error' : 'success',
          result.emailed
            ? `Backup feito com sucesso (${formatBytes(result.sizeBytes)}) e enviado por e-mail.`
            : result.emailError
            ? `Backup salvo no servidor (${formatBytes(result.sizeBytes)}), mas o envio por e-mail falhou: ${result.emailError}`
            : `Backup salvo no servidor (${formatBytes(result.sizeBytes)}). E-mail não configurado ou sem destinatários — veja os avisos acima.`
        );
      } catch (err) {
        console.error('[backup] Falha ao executar backup manual:', err);
        setFlash(session.sessionId, 'error', 'Falha ao fazer backup: ' + (err && err.message ? err.message : 'erro desconhecido, veja os Logs do servidor.'));
      }
      return redirect(res, '/backup');
    }

    if (pathname === '/backup/baixar' && method === 'GET') {
      if (!hasManagementAccess(user)) return forbidden(res);
      try {
        const zip = await buildFullBackupZip(db);
        const filename = `golden-saas-backup-completo-${new Date().toLocaleDateString('en-CA')}.zip`;
        res.writeHead(200, {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Content-Length': zip.length,
        });
        res.end(zip);
        return;
      } catch (err) {
        console.error('[backup] Falha ao gerar backup completo:', err);
        setFlash(session.sessionId, 'error', 'Falha ao gerar o backup completo: ' + (err && err.message ? err.message : 'erro desconhecido, veja os Logs do servidor.'));
        return redirect(res, '/backup');
      }
    }

    // ---------------- CONFIGURAÇÕES DO CAIXA ----------------
    // ---------------- CAIXA: abertura, sangria/suprimento, fechamento cego ----------------
    if (pathname === '/caixa' && method === 'GET') {
      const lojasCaixa = db.prepare('SELECT * FROM lojas WHERE ativo = 1 ORDER BY nome ASC').all().filter((l) => canEditLoja(user, l.id));
      const abertas = sessoesAbertasDoUsuario(user.id).map((sx) => {
        const movs = db.prepare('SELECT * FROM caixa_movimentos WHERE sessao_id = ? AND tipo IN (\'suprimento\', \'sangria\') ORDER BY id ASC').all(sx.id);
        const qtdVendas = db.prepare("SELECT COUNT(*) c FROM vendas WHERE caixa_sessao_id = ? AND status = 'concluida'").get(sx.id).c;
        return { ...sx, movimentos: movs, qtdVendas };
      });
      const recentes = db
        .prepare(
          `SELECT s.*, l.nome AS loja_nome FROM caixa_sessoes s LEFT JOIN lojas l ON l.id = s.loja_id
           WHERE s.operador_id = ? AND s.status != 'aberto' ORDER BY s.id DESC LIMIT 10`
        )
        .all(user.id);
      return send(res, 200, caixaPage({
        user,
        flash: takeFlash(session.sessionId),
        csrfToken: session.csrfToken,
        ativo: caixaSessaoAtivo(),
        lojas: lojasCaixa,
        abertas,
        recentes,
        pendente: sessaoPendenteJustificativa(user.id),
        limite: caixaLimiteDiferenca(),
        podeGerir: hasManagementAccess(user),
      }));
    }

    if (pathname === '/caixa/abrir' && method === 'POST') {
      if (!caixaSessaoAtivo()) {
        setFlash(session.sessionId, 'error', 'A abertura de caixa está desligada. Ligue em Configurações > Caixa.');
        return redirect(res, '/caixa');
      }
      const lojaId = toIntOrNull(body.loja_id);
      const loja = lojaId ? db.prepare('SELECT * FROM lojas WHERE id = ? AND ativo = 1').get(lojaId) : null;
      if (!loja || !canEditLoja(user, loja.id)) {
        setFlash(session.sessionId, 'error', 'Escolha uma loja válida para abrir o caixa.');
        return redirect(res, '/caixa');
      }
      const pend = sessaoPendenteJustificativa(user.id);
      if (pend) {
        setFlash(session.sessionId, 'error', `Justifique a diferença do caixa #${pend.id} antes de abrir outro.`);
        return redirect(res, `/caixa/${pend.id}`);
      }
      if (sessaoCaixaAberta(user.id, loja.id)) {
        setFlash(session.sessionId, 'error', `Você já tem um caixa aberto em ${loja.nome}.`);
        return redirect(res, '/caixa');
      }
      const fundo = Math.max(0, Math.round((toFloatOrNull(body.fundo_troco) || 0) * 100) / 100);
      db.prepare('INSERT INTO caixa_sessoes (loja_id, operador_id, fundo_troco) VALUES (?, ?, ?)').run(loja.id, user.id, fundo);
      setFlash(session.sessionId, 'success', `Caixa aberto em ${loja.nome} com fundo de troco de ${formatMoney(fundo)}.`);
      return redirect(res, '/caixa');
    }

    if ((m = matchRoute('/caixa/:id/movimento', pathname)) && method === 'POST') {
      const sx = db.prepare('SELECT * FROM caixa_sessoes WHERE id = ?').get(m.id);
      if (!sx) return notFound(res);
      if (sx.operador_id !== user.id || sx.status !== 'aberto') {
        setFlash(session.sessionId, 'error', 'Só o operador pode lançar no próprio caixa, e só com ele aberto.');
        return redirect(res, '/caixa');
      }
      const tipo = body.tipo === 'suprimento' ? 'suprimento' : body.tipo === 'sangria' ? 'sangria' : null;
      const valor = Math.round((toFloatOrNull(body.valor) || 0) * 100) / 100;
      const motivo = (body.motivo || '').trim();
      if (!tipo || valor <= 0 || !motivo) {
        setFlash(session.sessionId, 'error', 'Informe o tipo, um valor maior que zero e o motivo.');
        return redirect(res, '/caixa');
      }
      // Sangria precisa dizer para onde foi o dinheiro: entregue ao diretor ou despesa da loja.
      const destino = tipo === 'sangria' ? (['diretor', 'despesa'].includes(body.destino) ? body.destino : null) : null;
      if (tipo === 'sangria' && !destino) {
        setFlash(session.sessionId, 'error', 'Na sangria, diga para onde foi o dinheiro: entregue ao diretor ou despesa da loja.');
        return redirect(res, '/caixa');
      }
      db.exec('BEGIN');
      try {
        let contaId = null;
        if (destino === 'despesa') {
          // Despesa paga com dinheiro da gaveta: entra em Contas a Pagar já paga, na loja.
          contaId = db.prepare(
            "INSERT INTO contas_pagar (descricao, valor, vencimento, status, forma_pagamento, loja_id, fornecedor_id, observacoes, pago_em) VALUES (?, ?, date('now', '-3 hours'), 'pago', 'Dinheiro', ?, NULL, ?, datetime('now'))"
          ).run(`DESPESA EM DINHEIRO: ${motivo}`.slice(0, 200), valor, sx.loja_id, `Sangria do caixa de ${user.name}.`).lastInsertRowid;
        }
        db.prepare('INSERT INTO caixa_movimentos (tipo, valor, descricao, usuario_id, sessao_id, loja_id, destino, conta_pagar_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .run(tipo, valor, motivo, user.id, sx.id, sx.loja_id, destino, contaId);
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
      setFlash(session.sessionId, 'success', tipo === 'sangria'
        ? `Sangria registrada: ${formatMoney(valor)} (${destino === 'despesa' ? 'despesa da loja — lançada em Contas a Pagar como paga' : 'entregue ao diretor'}).`
        : `Suprimento registrado: ${formatMoney(valor)}.`);
      return redirect(res, '/caixa');
    }

    if ((m = matchRoute('/caixa/:id/fechar', pathname)) && method === 'POST') {
      const sx = db.prepare('SELECT * FROM caixa_sessoes WHERE id = ?').get(m.id);
      if (!sx) return notFound(res);
      if (sx.operador_id !== user.id || sx.status !== 'aberto') {
        setFlash(session.sessionId, 'error', 'Só o operador fecha o próprio caixa, e só se ele estiver aberto.');
        return redirect(res, '/caixa');
      }
      const contado = {};
      for (const f of FORMAS_CAIXA) {
        const v = toFloatOrNull(body['cont_' + f]);
        if (v == null || v < 0) {
          setFlash(session.sessionId, 'error', 'Preencha a contagem de todas as formas (use 0 quando não houver).');
          return redirect(res, '/caixa');
        }
        contado[f] = Math.round(v * 100) / 100;
      }
      const esp = esperadoSessaoCaixa(sx);
      db.prepare(
        `UPDATE caixa_sessoes SET status = 'fechado', fechado_em = datetime('now'),
           esp_dinheiro = ?, esp_pix = ?, esp_debito = ?, esp_credito = ?, esp_outros = ?,
           cont_dinheiro = ?, cont_pix = ?, cont_debito = ?, cont_credito = ?, cont_outros = ?
         WHERE id = ? AND status = 'aberto'`
      ).run(esp.dinheiro, esp.pix, esp.debito, esp.credito, esp.outros, contado.dinheiro, contado.pix, contado.debito, contado.credito, contado.outros, sx.id);
      const fechada = db.prepare('SELECT * FROM caixa_sessoes WHERE id = ?').get(sx.id);
      const comDiferenca = maiorDiferencaSessao(fechada) > centavos(caixaLimiteDiferenca());
      setFlash(
        session.sessionId,
        comDiferenca ? 'error' : 'success',
        comDiferenca ? 'Caixa fechado COM DIFERENÇA acima do limite. Justifique abaixo.' : 'Caixa fechado. Confira o resumo.'
      );
      return redirect(res, `/caixa/${sx.id}`);
    }

    if ((m = matchRoute('/caixa/:id/justificar', pathname)) && method === 'POST') {
      const sx = db.prepare('SELECT * FROM caixa_sessoes WHERE id = ?').get(m.id);
      if (!sx) return notFound(res);
      if (sx.operador_id !== user.id || sx.status !== 'fechado') return forbidden(res);
      const just = (body.justificativa || '').trim();
      if (just.length < 5) {
        setFlash(session.sessionId, 'error', 'Escreva uma justificativa (mínimo 5 caracteres).');
        return redirect(res, `/caixa/${sx.id}`);
      }
      db.prepare('UPDATE caixa_sessoes SET justificativa = ? WHERE id = ?').run(just, sx.id);
      setFlash(session.sessionId, 'success', 'Justificativa registrada. A conferência fica com a Direção.');
      return redirect(res, `/caixa/${sx.id}`);
    }

    if ((m = matchRoute('/caixa/:id/conferir', pathname)) && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const sx = db.prepare('SELECT * FROM caixa_sessoes WHERE id = ?').get(m.id);
      if (!sx) return notFound(res);
      if (sx.status !== 'fechado') {
        setFlash(session.sessionId, 'error', 'Só dá pra conferir um caixa fechado (e ainda não conferido).');
        return redirect(res, `/caixa/${sx.id}`);
      }
      if (sx.operador_id === user.id) {
        setFlash(session.sessionId, 'error', 'Quem operou o caixa não pode conferir o próprio fechamento.');
        return redirect(res, `/caixa/${sx.id}`);
      }
      db.prepare("UPDATE caixa_sessoes SET status = 'conferido', conferido_em = datetime('now'), conferido_por = ?, conferido_obs = ? WHERE id = ?")
        .run(user.id, (body.obs || '').trim() || null, sx.id);
      setFlash(session.sessionId, 'success', `Caixa #${sx.id} conferido.`);
      return redirect(res, `/caixa/${sx.id}`);
    }

    if (pathname === '/caixa/relatorio' && method === 'GET') {
      const gestor = hasManagementAccess(user);
      const de = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('de') || '') ? url.searchParams.get('de') : null;
      const ate = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('ate') || '') ? url.searchParams.get('ate') : null;
      const lojaF = toIntOrNull(url.searchParams.get('loja_id'));
      const operadorF = gestor ? toIntOrNull(url.searchParams.get('operador_id')) : user.id;
      const where = [];
      const params = [];
      // datas gravadas em UTC (datetime('now')); filtra pelo dia de São Paulo.
      if (de) { where.push("date(s.aberto_em, '-3 hours') >= ?"); params.push(de); }
      if (ate) { where.push("date(s.aberto_em, '-3 hours') <= ?"); params.push(ate); }
      if (lojaF) { where.push('s.loja_id = ?'); params.push(lojaF); }
      if (operadorF) { where.push('s.operador_id = ?'); params.push(operadorF); }
      const sessoes = db
        .prepare(
          `SELECT s.*, l.nome AS loja_nome, u.name AS operador_nome FROM caixa_sessoes s
           LEFT JOIN lojas l ON l.id = s.loja_id LEFT JOIN users u ON u.id = s.operador_id
           ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY s.id DESC LIMIT 500`
        )
        .all(...params);
      return send(res, 200, caixaRelatorioPage({
        user,
        flash: takeFlash(session.sessionId),
        sessoes,
        filtros: { de, ate, loja_id: lojaF, operador_id: operadorF },
        lojas: db.prepare('SELECT * FROM lojas ORDER BY nome ASC').all(),
        operadores: gestor ? db.prepare('SELECT id, name FROM users ORDER BY name ASC').all() : [],
        gestor,
        limite: caixaLimiteDiferenca(),
      }));
    }

    if ((m = matchRoute('/caixa/:id', pathname)) && method === 'GET') {
      const sx = db
        .prepare(
          `SELECT s.*, l.nome AS loja_nome, u.name AS operador_nome, c.name AS conferido_nome FROM caixa_sessoes s
           LEFT JOIN lojas l ON l.id = s.loja_id LEFT JOIN users u ON u.id = s.operador_id LEFT JOIN users c ON c.id = s.conferido_por
           WHERE s.id = ?`
        )
        .get(m.id);
      if (!sx) return notFound(res);
      const gestor = hasManagementAccess(user);
      if (!gestor && sx.operador_id !== user.id) return forbidden(res);
      // Contagem cega: com o caixa aberto, o operador não vê o valor esperado.
      if (sx.status === 'aberto' && !gestor) return redirect(res, '/caixa');
      const vendasSessao = db
        .prepare(
          `SELECT v.id, v.numero, v.valor_total, v.troco, v.finalizada_at, c.nome AS cliente_nome FROM vendas v
           LEFT JOIN clientes c ON c.id = v.cliente_id WHERE v.caixa_sessao_id = ? AND v.status = 'concluida' ORDER BY v.id ASC`
        )
        .all(sx.id);
      const pgs = db.prepare('SELECT p.* FROM venda_pagamentos p JOIN vendas v ON v.id = p.venda_id WHERE v.caixa_sessao_id = ?').all(sx.id);
      for (const v of vendasSessao) v.pagamentos = pgs.filter((p) => p.venda_id === v.id);
      const movs = db.prepare("SELECT * FROM caixa_movimentos WHERE sessao_id = ? AND tipo IN ('suprimento', 'sangria') ORDER BY id ASC").all(sx.id);
      const osSessao = db
        .prepare(
          `SELECT o.id, o.numero, o.pago_em, o.troco, o.valor_pecas, o.valor_mao_obra, o.desconto, c.nome AS cliente_nome FROM ordens_servico o
           LEFT JOIN clientes c ON c.id = o.cliente_id WHERE o.caixa_sessao_id = ? AND o.pago_em IS NOT NULL ORDER BY o.id ASC`
        )
        .all(sx.id);
      const osPgs = db.prepare('SELECT p.* FROM os_pagamentos p JOIN ordens_servico o ON o.id = p.os_id WHERE o.caixa_sessao_id = ?').all(sx.id);
      for (const o of osSessao) {
        o.pagamentos = osPgs.filter((p) => p.os_id === o.id);
        o.total = totalOS(o);
      }
      const parcelasDinheiro = db.prepare("SELECT * FROM caixa_movimentos WHERE sessao_id = ? AND tipo IN ('entrada', 'recebimento') AND parcela_id IS NOT NULL ORDER BY id ASC").all(sx.id);
      return send(res, 200, caixaSessaoPage({
        osSessao,
        parcelasDinheiro,
        user,
        flash: takeFlash(session.sessionId),
        csrfToken: session.csrfToken,
        sessao: sx,
        esperadoAgora: sx.status === 'aberto' ? esperadoSessaoCaixa(sx) : null,
        vendas: vendasSessao,
        movimentos: movs,
        gestor,
        limite: caixaLimiteDiferenca(),
        ehOperador: sx.operador_id === user.id,
      }));
    }

    if (pathname === '/configuracoes/caixa' && method === 'GET') {
      if (!hasManagementAccess(user)) return forbidden(res);
      return send(res, 200, configCaixaPage({
        user,
        flash: takeFlash(session.sessionId),
        senhaConfigurada: senhaCaixaConfigurada(),
        csrfToken: session.csrfToken,
        sessaoAtivo: caixaSessaoAtivo(),
        limiteDiferenca: caixaLimiteDiferenca(),
        cartao: cartaoConfig(),
      }));
    }

    if (pathname === '/configuracoes/caixa/cartao' && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const parc = Math.round(Number(body.cartao_parcelas));
      const parcOk = parc >= 1 && parc <= 24 ? parc : 10;
      const maxTxt = String(body.cartao_parcelas_max || '').trim();
      const max = Math.round(Number(maxTxt));
      const maxOk = maxTxt && max > parcOk && max <= 24 ? max : null;
      const taxa = toFloatOrNull(body.cartao_taxa_max);
      const taxaOk = taxa != null && taxa >= 0 && taxa <= 100 ? Math.round(taxa * 100) / 100 : null;
      db.prepare("UPDATE config_geral SET cartao_parcelas = ?, cartao_parcelas_max = ?, cartao_taxa_max = ?, atualizado_em = datetime('now') WHERE id = 1").run(parcOk, maxOk, taxaOk);
      let msg = `Cartão salvo: até ${parcOk}x sem acréscimo.`;
      if (maxOk && taxaOk != null) msg = `Cartão salvo: até ${parcOk}x sem acréscimo e ${maxOk}x com ${String(taxaOk).replace('.', ',')}% sobre o preço à vista.`;
      else if (maxTxt && !maxOk) msg += ` O parcelamento com acréscimo precisa ser maior que ${parcOk}x (máx. 24) — não foi ativado.`;
      else if (maxOk && taxaOk == null) msg += ' Informe a taxa da maquininha para ativar o parcelamento com acréscimo.';
      setFlash(session.sessionId, 'success', msg);
      return redirect(res, '/configuracoes/caixa');
    }

    if (pathname === '/configuracoes/caixa/sessao' && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const ativo = body.caixa_sessao_ativo === '1' ? 1 : 0;
      const limite = toFloatOrNull(body.caixa_limite_diferenca);
      const limiteOk = limite != null && limite >= 0 ? Math.round(limite * 100) / 100 : 10;
      db.prepare("UPDATE config_geral SET caixa_sessao_ativo = ?, caixa_limite_diferenca = ?, atualizado_em = datetime('now') WHERE id = 1").run(ativo, limiteOk);
      setFlash(session.sessionId, 'success', ativo ? `Abertura/fechamento de caixa LIGADO. Limite de diferença: ${formatMoney(limiteOk)}.` : 'Abertura/fechamento de caixa desligado — a baixa volta a usar a senha do caixa.');
      return redirect(res, '/configuracoes/caixa');
    }

    if (pathname === '/configuracoes/caixa' && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const senha = (body.senha || '').trim();
      const senha2 = (body.senha2 || '').trim();
      if (senha.length < 4) {
        setFlash(session.sessionId, 'error', 'A senha do caixa precisa ter pelo menos 4 caracteres.');
        return redirect(res, '/configuracoes/caixa');
      }
      if (senha !== senha2) {
        setFlash(session.sessionId, 'error', 'As senhas não conferem.');
        return redirect(res, '/configuracoes/caixa');
      }
      setSenhaCaixa(senha);
      setFlash(session.sessionId, 'success', 'Senha do caixa salva.');
      return redirect(res, '/configuracoes/caixa');
    }

    // ---------------- CONFIGURAÇÕES FISCAIS (NF-e) ----------------
    if (pathname === '/configuracoes/assistente' && method === 'GET') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const cfg = db.prepare('SELECT ia_instrucoes FROM config_geral WHERE id = 1').get() || {};
      let perguntas = [];
      try {
        perguntas = db.prepare('SELECT l.created_at, l.pergunta, l.erro, u.name AS usuario FROM ia_log l LEFT JOIN users u ON u.id = l.user_id ORDER BY l.id DESC LIMIT 100').all();
      } catch (e) { perguntas = []; }
      return send(res, 200, configAssistentePage({ user, flash: takeFlash(session.sessionId), instrucoes: cfg.ia_instrucoes || '', perguntas, ligado: !!process.env.GEMINI_API_KEY, csrfToken: session.csrfToken }));
    }
    if (pathname === '/configuracoes/assistente' && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const txt = String(body.ia_instrucoes || '').trim().slice(0, 20000) || null;
      db.prepare("UPDATE config_geral SET ia_instrucoes = ?, atualizado_em = datetime('now') WHERE id = 1").run(txt);
      setFlash(session.sessionId, 'success', 'Regras do assistente salvas. Já valem na próxima pergunta.');
      return redirect(res, '/configuracoes/assistente');
    }

    if (pathname === '/configuracoes/empresa' && method === 'GET') {
      if (!hasManagementAccess(user)) return forbidden(res);
      return send(res, 200, configEmpresaPage({ user, flash: takeFlash(session.sessionId), emp: empresa(), csrfToken: session.csrfToken }));
    }
    if (pathname === '/configuracoes/empresa' && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const nome = String(body.empresa_nome || '').trim().slice(0, 80);
      if (!nome) { setFlash(session.sessionId, 'error', 'Informe o nome da empresa.'); return redirect(res, '/configuracoes/empresa'); }
      const endereco = String(body.empresa_endereco || '').trim().slice(0, 120) || null;
      const arq = files.find((f) => f.fieldName === 'empresa_logo' && f.data && f.data.length > 0);
      let logo;
      if (arq) {
        const tipo = String(arq.contentType || '').toLowerCase();
        if (!LOGO_TIPOS.includes(tipo)) { setFlash(session.sessionId, 'error', 'Logo inválida: use PNG, JPG, WEBP ou SVG.'); return redirect(res, '/configuracoes/empresa'); }
        if (arq.data.length > LOGO_MAX_BYTES) { setFlash(session.sessionId, 'error', 'Logo grande demais (máximo 600 KB). Diminua a imagem e envie de novo.'); return redirect(res, '/configuracoes/empresa'); }
        if (tipo === 'image/svg+xml' && /<script|on[a-z]+\s*=|javascript:/i.test(arq.data.toString('utf8'))) { setFlash(session.sessionId, 'error', 'Esse SVG tem código embutido e não pode ser usado. Envie PNG ou JPG.'); return redirect(res, '/configuracoes/empresa'); }
        logo = `data:${tipo};base64,${arq.data.toString('base64')}`;
      }
      if (arq) db.prepare("UPDATE config_geral SET empresa_nome = ?, empresa_endereco = ?, empresa_logo = ?, atualizado_em = datetime('now') WHERE id = 1").run(nome, endereco, logo);
      else if (body.remover_logo === '1') db.prepare("UPDATE config_geral SET empresa_nome = ?, empresa_endereco = ?, empresa_logo = NULL, atualizado_em = datetime('now') WHERE id = 1").run(nome, endereco);
      else db.prepare("UPDATE config_geral SET empresa_nome = ?, empresa_endereco = ?, atualizado_em = datetime('now') WHERE id = 1").run(nome, endereco);
      setFlash(session.sessionId, 'success', 'Dados da empresa salvos. Já valem para O.S., contratos, consulta de preço, etiquetas e WhatsApp.');
      return redirect(res, '/configuracoes/empresa');
    }

    if (pathname === '/configuracoes/fiscal' && method === 'GET') {
      if (!hasManagementAccess(user)) return forbidden(res);
      return send(res, 200, configFiscalPage({
        user,
        flash: takeFlash(session.sessionId),
        config: getConfigFiscal(),
        csrfToken: session.csrfToken,
      }));
    }

    if (pathname === '/configuracoes/fiscal' && method === 'POST') {
      if (!hasManagementAccess(user)) return forbidden(res);
      const atual = getConfigFiscal();
      const ambiente = body.ambiente === 'producao' ? 'producao' : 'homologacao';
      // Tokens: só sobrescreve se o campo veio preenchido (senão mantém o atual).
      const tokenHomo = (body.token_homologacao || '').trim() || atual.focus_token_homologacao || null;
      const tokenProd = (body.token_producao || '').trim() || atual.focus_token_producao || null;
      const regime = [1, 2, 3].includes(Number(body.regime_tributario)) ? Number(body.regime_tributario) : 1;
      const origem = [0, 1, 2, 3, 8].includes(Number(body.origem_padrao)) ? Number(body.origem_padrao) : 0;
      db.prepare(
        `UPDATE config_fiscal SET
           focus_token_homologacao = ?,
           focus_token_producao = ?,
           ambiente = ?,
           regime_tributario = ?,
           natureza_operacao = ?,
           serie_nfe = ?,
           cnpj_emitente = ?,
           ncm_padrao = ?,
           cfop_padrao = ?,
           cfop_interestadual_padrao = ?,
           csosn_padrao = ?,
           pis_cofins_cst_padrao = ?,
           origem_padrao = ?,
           unidade_padrao = ?,
           atualizado_em = datetime('now')
         WHERE id = 1`
      ).run(
        tokenHomo,
        tokenProd,
        ambiente,
        regime,
        (body.natureza_operacao || 'Venda de mercadoria').trim(),
        (body.serie_nfe || '').trim() || null,
        String(body.cnpj_emitente || '').replace(/\D/g, '') || null,
        (body.ncm_padrao || '').trim() || null,
        (body.cfop_padrao || '').trim() || null,
        (body.cfop_interestadual_padrao || '').trim() || null,
        (body.csosn_padrao || '').trim() || null,
        (String(body.pis_cofins_cst_padrao || '').replace(/\D/g, '') || '49').padStart(2, '0').slice(-2),
        origem,
        (body.unidade_padrao || 'UN').trim() || 'UN'
      );
      setFlash(
        session.sessionId,
        ambiente === 'producao' ? 'error' : 'success',
        ambiente === 'producao'
          ? 'Configurações salvas. ATENÇÃO: ambiente de PRODUÇÃO ativo — as próximas notas terão valor jurídico.'
          : 'Configurações fiscais salvas (ambiente de homologação/teste).'
      );
      return redirect(res, '/configuracoes/fiscal');
    }

    // ---------------- NF-e a partir da VENDA ----------------
    if ((m = matchRoute('/vendas/:id/nfe/emitir', pathname)) && method === 'POST') {
      const venda = db.prepare('SELECT * FROM vendas WHERE id = ?').get(m.id);
      if (!venda) return notFound(res);
      if (!canEditLoja(user, venda.loja_id)) return forbidden(res);
      if (venda.nfe_status === 'autorizado') {
        setFlash(session.sessionId, 'error', 'Esta venda já tem NF-e autorizada. Para refazer, cancele a nota antes.');
        return redirect(res, `/vendas/${m.id}`);
      }
      const cliente = db.prepare('SELECT * FROM clientes WHERE id = ?').get(venda.cliente_id);
      const itens = db.prepare('SELECT * FROM venda_itens WHERE venda_id = ?').all(m.id);
      const config = getConfigFiscal();
      const { nfe, erros, creds } = buildNfePayload(venda, itens, cliente, config);
      if (erros.length) {
        setFlash(session.sessionId, 'error', 'Não dá pra emitir ainda: ' + erros.join(' '));
        return redirect(res, `/vendas/${m.id}`);
      }
      const ref = `gm-venda-${venda.id}-${Date.now()}`;
      try {
        const resp = await focus.emitirNfe(creds, ref, nfe);
        db.prepare("UPDATE vendas SET nfe_ref = ?, nfe_ambiente = ?, nfe_emitida_em = datetime('now') WHERE id = ?").run(ref, creds.ambiente, m.id);
        if (resp.status === 201 || resp.status === 202) {
          applyNfeResponse(m.id, creds.ambiente, resp.data || { status: resp.status === 201 ? 'autorizado' : 'processando_autorizacao' });
          const envio = resp.status === 201 ? await enviarNfeEmail(m.id, { auto: true }) : null;
          setFlash(session.sessionId, 'success', resp.status === 201
            ? 'NF-e autorizada!' + (envio && envio.msg ? ' ' + envio.msg : '')
            : 'NF-e enviada e em processamento na SEFAZ. Use "Consultar status" em alguns segundos.');
        } else {
          applyNfeResponse(m.id, creds.ambiente, resp.data || {});
          const detalhe = resp.data && (resp.data.mensagem || (Array.isArray(resp.data.erros) ? resp.data.erros.map((e) => e.mensagem || JSON.stringify(e)).join(' | ') : '')) || `HTTP ${resp.status}`;
          db.prepare('UPDATE vendas SET nfe_status = ? WHERE id = ? AND (nfe_status IS NULL OR nfe_status = ?)').run('erro', m.id, null);
          setFlash(session.sessionId, 'error', 'A Focus recusou a emissão: ' + detalhe);
        }
      } catch (err) {
        console.error('[nfe] Falha ao emitir NF-e:', err);
        db.prepare("UPDATE vendas SET nfe_status = 'erro', nfe_mensagem = ? WHERE id = ?").run(err && err.message ? err.message : 'erro desconhecido', m.id);
        setFlash(session.sessionId, 'error', 'Falha ao falar com a Focus: ' + (err && err.message ? err.message : 'erro desconhecido.'));
      }
      return redirect(res, `/vendas/${m.id}`);
    }

    if ((m = matchRoute('/vendas/:id/nfe/consultar', pathname)) && method === 'POST') {
      const venda = db.prepare('SELECT * FROM vendas WHERE id = ?').get(m.id);
      if (!venda) return notFound(res);
      if (!canSeeLoja(user, venda.loja_id)) return forbidden(res);
      if (!venda.nfe_ref) {
        setFlash(session.sessionId, 'error', 'Esta venda ainda não teve NF-e enviada.');
        return redirect(res, `/vendas/${m.id}`);
      }
      const config = getConfigFiscal();
      const creds = { ambiente: venda.nfe_ambiente || focusCreds(config).ambiente, token: null };
      creds.token = creds.ambiente === 'producao' ? config.focus_token_producao : config.focus_token_homologacao;
      try {
        const resp = await focus.consultarNfe(creds, venda.nfe_ref, true);
        if (resp.data) {
          applyNfeResponse(m.id, creds.ambiente, resp.data);
          const envio = resp.data.status === 'autorizado' ? await enviarNfeEmail(m.id, { auto: true }) : null;
          setFlash(session.sessionId, 'success', `Status atualizado: ${resp.data.status || 'desconhecido'}.` + (envio && envio.msg ? ' ' + envio.msg : ''));
        } else {
          setFlash(session.sessionId, 'error', `Não foi possível consultar (HTTP ${resp.status}).`);
        }
      } catch (err) {
        console.error('[nfe] Falha ao consultar NF-e:', err);
        setFlash(session.sessionId, 'error', 'Falha ao consultar: ' + (err && err.message ? err.message : 'erro desconhecido.'));
      }
      return redirect(res, `/vendas/${m.id}`);
    }

    if ((m = matchRoute('/vendas/:id/nfe/email', pathname)) && method === 'POST') {
      const venda = db.prepare('SELECT * FROM vendas WHERE id = ?').get(m.id);
      if (!venda) return notFound(res);
      if (!canSeeLoja(user, venda.loja_id)) return forbidden(res);
      const envio = await enviarNfeEmail(m.id);
      setFlash(session.sessionId, envio.ok ? 'success' : 'error', envio.msg || 'Não foi possível enviar.');
      return redirect(res, `/vendas/${m.id}`);
    }

    if ((m = matchRoute('/vendas/:id/nfe/cancelar', pathname)) && method === 'POST') {
      if (bloqueiaAlterar(res, user)) return;
      const venda = db.prepare('SELECT * FROM vendas WHERE id = ?').get(m.id);
      if (!venda) return notFound(res);
      if (!canEditLoja(user, venda.loja_id)) return forbidden(res);
      if (venda.nfe_status !== 'autorizado') {
        setFlash(session.sessionId, 'error', 'Só é possível cancelar uma NF-e que esteja autorizada.');
        return redirect(res, `/vendas/${m.id}`);
      }
      const justificativa = (body.justificativa || '').trim();
      if (justificativa.length < 15) {
        setFlash(session.sessionId, 'error', 'A justificativa do cancelamento precisa ter pelo menos 15 caracteres.');
        return redirect(res, `/vendas/${m.id}`);
      }
      const config = getConfigFiscal();
      const creds = { ambiente: venda.nfe_ambiente || focusCreds(config).ambiente, token: null };
      creds.token = creds.ambiente === 'producao' ? config.focus_token_producao : config.focus_token_homologacao;
      try {
        const resp = await focus.cancelarNfe(creds, venda.nfe_ref, justificativa);
        if (resp.status === 200 && resp.data) {
          applyNfeResponse(m.id, creds.ambiente, resp.data);
          setFlash(session.sessionId, 'success', 'NF-e cancelada.');
        } else {
          const detalhe = resp.data && (resp.data.mensagem || resp.data.mensagem_sefaz) || `HTTP ${resp.status}`;
          setFlash(session.sessionId, 'error', 'Não foi possível cancelar: ' + detalhe);
        }
      } catch (err) {
        console.error('[nfe] Falha ao cancelar NF-e:', err);
        setFlash(session.sessionId, 'error', 'Falha ao cancelar: ' + (err && err.message ? err.message : 'erro desconhecido.'));
      }
      return redirect(res, `/vendas/${m.id}`);
    }

    if ((m = matchRoute('/vendas/:id/nfe/danfe', pathname)) && method === 'GET') {
      return await servirArquivoNfe(res, m.id, 'danfe', user);
    }
    if ((m = matchRoute('/vendas/:id/nfe/xml', pathname)) && method === 'GET') {
      return await servirArquivoNfe(res, m.id, 'xml', user);
    }

    return notFound(res);
  } catch (err) {
    console.error(err);
    send(res, 500, `<h1>Erro interno</h1><pre>${escapeHtml(err.message)}</pre>`);
  }
}

const server = http.createServer(handler);
server.listen(PORT, () => {
  console.log(`Golden SaaS rodando em http://localhost:${PORT}`);
  console.log(mailConfigured() ? '[email] Envio de e-mail configurado.' : '[email] Envio de e-mail NÃO configurado (defina BREVO_API_KEY e EMAIL_FROM nas variáveis de ambiente).');
});

// ---------------- BACKUP AUTOMÁTICO DIÁRIO ----------------
// Roda dentro do próprio processo: a cada hora, confere se já rodou hoje;
// se não rodou, dispara o backup. Como o servidor fica sempre ligado (plano
// Starter+ do Render, sem "soneca"), isso garante 1 backup por dia sem
// precisar de nenhum serviço externo de agendamento (ex: cron job).
async function maybeRunDailyBackup() {
  try {
    const state = readBackupState();
    const today = new Date().toLocaleDateString('en-CA');
    if (state.lastAutoBackupDate === today) return;
    const result = await runAutoBackup(db, { recipients: getBackupRecipients() });
    console.log(`[backup] Backup automático diário concluído (${result.sizeBytes} bytes, e-mail: ${result.emailed ? 'enviado' : result.emailError || 'não configurado'}).`);
  } catch (err) {
    console.error('[backup] Falha no backup automático diário:', err);
  }
}
setTimeout(maybeRunDailyBackup, 30 * 1000);
setInterval(maybeRunDailyBackup, 60 * 60 * 1000);
