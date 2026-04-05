-- ============================================================
-- Gestor Tati Encantos — Schema Supabase
-- Cole este SQL no SQL Editor do Supabase e clique em "Run"
-- ============================================================

CREATE TABLE IF NOT EXISTS produtos (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL,
  categoria TEXT DEFAULT '',
  descricao TEXT DEFAULT '',
  "valorVenda" NUMERIC DEFAULT 0,
  "custoProducao" NUMERIC DEFAULT 0,
  "quantidadeEstoque" INTEGER DEFAULT 0,
  status TEXT DEFAULT 'disponível',
  "fotoUrl" TEXT DEFAULT '',
  observacao TEXT DEFAULT '',
  "dataCadastro" DATE DEFAULT CURRENT_DATE,
  "dataVenda" DATE,
  "totalVendido" INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS caixa (
  id TEXT PRIMARY KEY,
  tipo TEXT NOT NULL CHECK (tipo IN ('entrada', 'saida')),
  descricao TEXT DEFAULT '',
  categoria TEXT DEFAULT '',
  valor NUMERIC DEFAULT 0,
  "dataMovimentacao" DATE DEFAULT CURRENT_DATE,
  "formaPagamento" TEXT DEFAULT 'nao informado',
  origem TEXT DEFAULT 'manual',
  "referenciaId" TEXT,
  observacao TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS encomendas_clientes (
  id TEXT PRIMARY KEY,
  cliente TEXT DEFAULT 'Cliente sem nome',
  descricao TEXT DEFAULT '',
  "valorTotal" NUMERIC DEFAULT 0,
  "valorPago" NUMERIC DEFAULT 0,
  "valorRestante" NUMERIC DEFAULT 0,
  status TEXT DEFAULT 'aberta',
  "dataEncomenda" DATE DEFAULT CURRENT_DATE,
  "dataEntrega" DATE,
  observacao TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS pagamentos_encomenda (
  id TEXT PRIMARY KEY,
  "encomendaId" TEXT NOT NULL REFERENCES encomendas_clientes(id) ON DELETE CASCADE,
  valor NUMERIC NOT NULL,
  "dataPagamento" DATE DEFAULT CURRENT_DATE,
  "formaPagamento" TEXT DEFAULT 'nao informado',
  observacao TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS gastos (
  id TEXT PRIMARY KEY,
  descricao TEXT DEFAULT '',
  categoria TEXT DEFAULT 'outros',
  valor NUMERIC DEFAULT 0,
  fornecedor TEXT DEFAULT '',
  "formaPagamento" TEXT DEFAULT 'nao informado',
  "dataGasto" DATE DEFAULT CURRENT_DATE,
  observacao TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS materiais (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL,
  categoria TEXT DEFAULT 'outro',
  "custoUnitario" NUMERIC DEFAULT 0,
  quantidade NUMERIC DEFAULT 0,
  "unidadeMedida" TEXT DEFAULT 'un',
  fornecedor TEXT DEFAULT '',
  observacao TEXT DEFAULT '',
  "dataCadastro" DATE DEFAULT CURRENT_DATE
);

CREATE TABLE IF NOT EXISTS materiais_encomendados (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL,
  descricao TEXT DEFAULT '',
  valor NUMERIC DEFAULT 0,
  fornecedor TEXT DEFAULT '',
  "linkLoja" TEXT DEFAULT '',
  "dataCompra" DATE DEFAULT CURRENT_DATE,
  "prazoEntrega" DATE,
  status TEXT DEFAULT 'aguardando envio',
  "alertaAtivo" BOOLEAN DEFAULT FALSE,
  observacao TEXT DEFAULT '',
  "dataEntregaReal" DATE
);
