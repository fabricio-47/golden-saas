'use strict';

// Manual de uso do Golden SaaS para o Assistente de IA responder dúvidas da
// equipe ("como faço X?"). Mantenha em passos curtos e com o caminho do menu.
// Ao criar/mudar uma tela, atualize aqui também.

const MANUAL = `MANUAL DE USO (passo a passo). Use estes caminhos e nomes de botão exatamente como estão aqui.

== LOCAÇÃO ==
Nova locação:
1. Locação > Frota / alugar. No bloco "Disponíveis para locação agora", clique no quadro do modelo (só modelos com moto livre).
   (Outro caminho: botão "+ Nova locação" no topo da Frota ou da lista Locação > Locações.)
2. Escolha a moto (chassi) na lista. Só aparecem motos livres: cadastradas, sem locação ativa e fora de manutenção.
3. Preencha: Vendedor (comissão), Cliente (se não existir, "cadastrar cliente" na própria tela), período (diária/semanal/mensal) e quantidade, datas e horas, km de saída, entrada, valores, financeiro (parcelas), testemunhas e fiador.
4. Fotos da moto e documentos do cliente: RG/CNH frente e verso, selfie segurando a CNH, comprovante de residência.
5. Clique em Criar. As parcelas são geradas sozinhas.
A moto não aparece na lista? Ela está alugada, em manutenção, ou não foi cadastrada na frota (ver "Cadastrar moto na frota").

Cadastrar moto na frota (para poder alugar):
Locação > Frota / alugar > no quadro do modelo clique em "Motos" > preencha chassi (obrigatório), placa, cor etc. > Cadastrar.
Atenção: Cadastros > Veículos é moto de CLIENTE (para O.S. e garantia). Moto cadastrada lá NÃO aparece para alugar.

Modelo duplicado (ex.: dois "GOLDEN CITY"): Frota > Motos do modelo errado > "Juntar com outro modelo". Não use "Excluir modelo" (o sistema bloqueia se houver locação ou moto).

Receber parcela de locação:
- Locação > Cobrança: escolha a forma de pagamento na linha da parcela e clique em Receber.
- Ou na Frota / alugar, no cartão da locação: escolha a "Forma..." e clique em "Receber parcela".
- Ou abra a locação (Detalhes) e receba na lista de parcelas. Lá também dá para anexar comprovante, editar o valor recebido e desfazer (estornar).
Achar um cliente: em Cobrança e em Agenda de cobrança tem o campo "Buscar cliente" (nome sem precisar de acento, telefone, chassi ou nº da locação).
Todo recebimento precisa de caixa aberto do operador (Financeiro > Abrir/fechar caixa); dinheiro vai para o caixa em espécie.
A 1ª parcela vence no dia da locação.

Devolução: Frota / alugar > cartão da locação > "Registrar devolução". A moto volta a ficar livre.
Locações sem vendedor (não geram comissão): Financeiro > Comissões a pagar > link "Definir vendedor em lote", ou Locação > Locações > Editar.
Revisão (garantia, a cada 90 dias): Locação > Revisões. Conta a partir do 1º dia de locação ou da última revisão registrada.
Agenda de cobrança (mensagem de WhatsApp para quem está vencendo/vencido): Locação > Agenda de cobrança.
Contratos e documentos assinados: Locação > Contratos/Documentos, ou dentro da locação em Documentos.

== VENDAS E O.S. ==
Venda no balcão: Vendas > Balcão > adicione itens > escolha cliente e vendedor. A venda nasce "aberta" (aguardando pagamento).
Dar baixa (confirmar pagamento): na venda, "Dar baixa", com o caixa aberto. Só depois da baixa a venda conta em faturamento e comissão.
Ordem de serviço: Ordens de serviço > Gerenciar O.S. > Nova. Tem produtos do estoque, serviços (mão de obra), checklist, fotos e diagnóstico. Imprimir: botão Imprimir dentro da O.S. Receber: dentro da O.S., com caixa aberto.
Orçamento: Orçamentos > Novo. Orçamento aprovado pode virar O.S.
Consulta de preço para o cliente: Vendas > Consulta de preço.

== CAIXA E FINANCEIRO ==
Abrir caixa: Financeiro > Abrir/fechar caixa > escolha a loja e informe o fundo de troco. Um caixa por loja e por operador.
Sangria (tirar dinheiro da gaveta): no caixa aberto, Tipo "Sangria", valor, motivo e "Para onde foi o dinheiro?":
- "Entregue ao diretor / cofre": não vira despesa; o diretor registra o recebimento em Caixa em espécie.
- "Despesa da loja": vira conta paga em Contas a Pagar e desconta do caixa em espécie da loja.
Suprimento (colocar troco): mesmo lugar, Tipo "Suprimento".
Fechar caixa: contagem cega. Conte a gaveta e os comprovantes (Pix, débito, crédito) e informe o que CONTOU. O sistema compara com o esperado depois.
Caixa em espécie (diretor): Financeiro > Caixa em espécie. Filtro de período e loja; mostra por loja o que entrou em dinheiro, comissão e despesa pagas em dinheiro, o que o diretor recebeu e o que falta receber. "Receber dinheiro da loja": escolha a loja e o valor.
Contas a pagar / a receber: Financeiro > Contas a Pagar / Contas a Receber.

== COMISSÕES ==
Ver e pagar: Financeiro > Comissões a pagar (Direção/Gerência). Filtro de período e loja ("Todas as lojas" ou uma).
Motos e seguro: vendas com baixa no período. Locação: 1ª parcela, só depois de paga.
Pagar: na linha do vendedor escolha a forma (Pix, Dinheiro, Transferência) e clique em "Paguei". Entra em Contas a Pagar como pago; dinheiro sai do caixa do pagador como sangria (precisa caixa aberto). O vendedor confirma com a senha em "Minhas comissões".
Percentual ou tabela de cada vendedor: Configurações > Usuários (cadastro do usuário). Tabela de faixas: link "Editar tabela de faixas".

== CADASTROS E CONFIGURAÇÕES ==
Cliente: Cadastros > Clientes. CPF não pode repetir. RG pode ser igual ao CPF (Carteira de Identidade Nacional).
Produto/estoque: Itens > Produtos; entrada de mercadoria em Estoque > Registrar Entrada; entre lojas em Estoque > Transferências.
Nome, logo e endereço que saem na O.S., contrato e WhatsApp: Configurações > Dados da empresa.
Usuários e permissões: Configurações > Usuários / Níveis de permissão (só a Direção mexe em configuração).
Nota fiscal: Configurações > Fiscal / Nota Fiscal.`;

module.exports = { MANUAL };
