/* =========================================================
   db.js  –  Supabase data layer for Gestor Tati Encantos
   ========================================================= */

const SUPABASE_URL = 'https://achnoqhkeprdyzroyptb.supabase.co';
const SUPABASE_KEY = 'sb_publishable_e1KIOgnoG0ynM1NwTfXrDw_wBlxtU54';

const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

/* ---------- helpers ---------- */

function uid(prefix) {
  return `${prefix}_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
}

function toNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value !== 'string') { const n = Number(value); return Number.isFinite(n) ? n : 0; }
  const raw = value.trim();
  if (!raw) return 0;
  const normalized = raw
    .replace(/R\$/gi, '')
    .replace(/\s+/g, '')
    .replace(/\.(?=\d{3}(\D|$))/g, '')
    .replace(/,(?=\d{1,2}$)/g, '.')
    .replace(/[^0-9.-]/g, '');
  const n = Number(normalized);
  return Number.isFinite(n) ? n : 0;
}

function todayISO() { return new Date().toISOString().slice(0, 10); }

function normalizeDate(dateValue) {
  if (!dateValue) return todayISO();
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return todayISO();
  return d.toISOString().slice(0, 10);
}

function compareAlphabetic(left, right) {
  return String(left || '').localeCompare(String(right || ''), 'pt-BR', { sensitivity: 'base' });
}

async function sbQuery(promise) {
  const { data, error } = await promise;
  if (error) throw new Error(error.message);
  return data;
}

/* ---------- alerts (client-side) ---------- */

function buildAlerts(materiaisEncomendados) {
  const now = new Date(); now.setHours(0, 0, 0, 0);
  const alerts = [];
  for (const material of materiaisEncomendados) {
    if (material.status === 'entregue') continue;
    const prazo = new Date(material.prazoEntrega);
    prazo.setHours(0, 0, 0, 0);
    if (Number.isNaN(prazo.getTime())) continue;
    const diffDays = Math.ceil((prazo - now) / 86400000);
    if (diffDays < 0) {
      alerts.push({ id: uid('alerta'), tipo: 'atrasado', mensagem: `O material ${material.nome} esta atrasado`, materialId: material.id });
      continue;
    }
    if (diffDays <= 5) {
      const msgs = {
        5: `Faltam 5 dias para chegar: ${material.nome}`,
        4: `Faltam 4 dias para chegar: ${material.nome}`,
        3: `Faltam 3 dias para chegar: ${material.nome}`,
        2: `Faltam 2 dias para chegar: ${material.nome}`,
        1: `Falta 1 dia para chegar: ${material.nome}`,
        0: `Chega hoje: ${material.nome}`,
      };
      alerts.push({ id: uid('alerta'), tipo: 'prazo', mensagem: msgs[diffDays] || `Entrega proxima: ${material.nome}`, materialId: material.id });
    }
  }
  return alerts;
}

function recalculateMaterialStatuses(items) {
  const now = new Date(); now.setHours(0, 0, 0, 0);
  const updates = [];
  const result = items.map(item => {
    if (item.status === 'entregue') {
      if (item.alertaAtivo !== false) { updates.push({ id: item.id, alertaAtivo: false }); return { ...item, alertaAtivo: false }; }
      return item;
    }
    const prazo = new Date(item.prazoEntrega);
    prazo.setHours(0, 0, 0, 0);
    if (Number.isNaN(prazo.getTime())) return item;
    const diffDays = Math.ceil((prazo - now) / 86400000);
    let nextStatus = item.status;
    if (diffDays < 0) { nextStatus = 'atrasado'; }
    else if (diffDays <= 5 && ['aguardando envio', 'em transporte', 'próximo de chegar', 'proximo de chegar', 'atrasado'].includes(item.status)) { nextStatus = 'próximo de chegar'; }
    else if (item.status === 'atrasado' && diffDays >= 0) { nextStatus = 'em transporte'; }
    const alertaAtivo = nextStatus !== 'entregue' && diffDays <= 5;
    if (nextStatus !== item.status || alertaAtivo !== item.alertaAtivo) {
      updates.push({ id: item.id, status: nextStatus, alertaAtivo });
      return { ...item, status: nextStatus, alertaAtivo };
    }
    return item;
  });
  return { items: result, updates };
}

/* ---------- DB operations ---------- */

const db = {

  /* ---- Dashboard ---- */
  async getDashboard(filtros) {
    const [caixaData, produtosData, materiaisData, matEncData, gastosData] = await Promise.all([
      sbQuery(sb.from('caixa').select('*')),
      sbQuery(sb.from('produtos').select('*')),
      sbQuery(sb.from('materiais').select('*')),
      sbQuery(sb.from('materiais_encomendados').select('*')),
      sbQuery(sb.from('gastos').select('*')),
    ]);
    const { items: matEnc, updates } = recalculateMaterialStatuses(matEncData);
    for (const u of updates) {
      sb.from('materiais_encomendados').update({ status: u.status, "alertaAtivo": u.alertaAtivo }).eq('id', u.id).then(() => {});
    }
    const currentMonth = new Date().toISOString().slice(0, 7);
    const entradas = caixaData.filter(m => m.tipo === 'entrada');
    const saidas = caixaData.filter(m => m.tipo === 'saida');
    const totalEntradas = entradas.reduce((acc, cur) => acc + Number(cur.valor), 0);
    const totalSaidas = saidas.reduce((acc, cur) => acc + Number(cur.valor), 0);
    const saldoAtual = totalEntradas - totalSaidas;
    const entradasMes = entradas.filter(m => (m.dataMovimentacao || '').startsWith(currentMonth)).reduce((acc, cur) => acc + Number(cur.valor), 0);
    const saidasMes = saidas.filter(m => (m.dataMovimentacao || '').startsWith(currentMonth)).reduce((acc, cur) => acc + Number(cur.valor), 0);
    const vendas = produtosData.filter(p => p.status === 'vendido');
    const alertas = buildAlerts(matEnc);
    const result = {
      saldoAtual, totalEntradas, totalSaidas,
      lucroPeriodo: totalEntradas - totalSaidas,
      entradasMes, saidasMes, lucroMes: entradasMes - saidasMes,
      quantidadeProdutos: produtosData.length,
      quantidadeProdutosVendidos: vendas.length,
      quantidadeMateriais: materiaisData.length,
      quantidadeMateriaisEncomendados: matEnc.length,
      materiaisProximos: matEnc.filter(m => m.status === 'próximo de chegar').length,
      alertasAtivos: alertas.length,
      ultimasVendas: [...vendas].sort((a, b) => (b.dataVenda || '').localeCompare(a.dataVenda || '')).slice(0, 8),
      ultimosGastos: [...gastosData].sort((a, b) => (b.dataGasto || '').localeCompare(a.dataGasto || '')).slice(0, 8),
      ultimasMovimentacoes: [...caixaData].sort((a, b) => (b.dataMovimentacao || '').localeCompare(a.dataMovimentacao || '')).slice(0, 10),
      materiaisEncomendados: [...matEnc].sort((a, b) => (a.prazoEntrega || '').localeCompare(b.prazoEntrega || '')).slice(0, 10),
      materiaisAtrasados: matEnc.filter(m => m.status === 'atrasado'),
      alertas,
    };
    if (filtros && (filtros.dataInicio || filtros.dataFim)) {
      const movFiltrados = caixaData.filter(m => {
        if (filtros.dataInicio && m.dataMovimentacao < filtros.dataInicio) return false;
        if (filtros.dataFim && m.dataMovimentacao > filtros.dataFim) return false;
        return true;
      });
      result.entradasPeriodo = movFiltrados.filter(m => m.tipo === 'entrada').reduce((acc, cur) => acc + Number(cur.valor), 0);
      result.saidasPeriodo = movFiltrados.filter(m => m.tipo === 'saida').reduce((acc, cur) => acc + Number(cur.valor), 0);
      result.lucroPeriodoFiltrado = result.entradasPeriodo - result.saidasPeriodo;
    }
    return result;
  },

  /* ---- Caixa ---- */
  async getCaixa(filtros) {
    const allData = await sbQuery(sb.from('caixa').select('*'));
    const saldoAtual = allData.reduce((acc, item) => acc + (item.tipo === 'entrada' ? Number(item.valor) : -Number(item.valor)), 0);
    let data = allData;
    if (filtros.dataInicio) data = data.filter(m => m.dataMovimentacao >= filtros.dataInicio);
    if (filtros.dataFim) data = data.filter(m => m.dataMovimentacao <= filtros.dataFim);
    if (filtros.tipo) data = data.filter(m => m.tipo === filtros.tipo);
    if (filtros.categoria) data = data.filter(m => m.categoria === filtros.categoria);
    const totalEntradas = data.filter(m => m.tipo === 'entrada').reduce((acc, cur) => acc + Number(cur.valor), 0);
    const totalSaidas = data.filter(m => m.tipo === 'saida').reduce((acc, cur) => acc + Number(cur.valor), 0);
    return {
      saldoAtual, totalEntradas, totalSaidas,
      itens: data.sort((a, b) => (b.dataMovimentacao || '').localeCompare(a.dataMovimentacao || '')),
    };
  },

  async createCaixaManual(data) {
    const row = {
      id: uid('caixa'), tipo: data.tipo,
      descricao: data.descricao || 'Sem descricao',
      categoria: data.categoria || (data.tipo === 'entrada' ? 'entrada manual' : 'outro gasto'),
      valor: Math.abs(toNumber(data.valor)),
      "dataMovimentacao": normalizeDate(data.dataMovimentacao),
      "formaPagamento": data.formaPagamento || 'nao informado',
      origem: 'manual', "referenciaId": null, observacao: data.observacao || '',
    };
    return await sbQuery(sb.from('caixa').insert(row).select().single());
  },

  async updateCaixa(id, data) {
    const updates = {};
    if (data.descricao !== undefined) updates.descricao = data.descricao;
    if (data.valor !== undefined) updates.valor = Math.abs(toNumber(data.valor));
    if (data.tipo !== undefined) updates.tipo = data.tipo;
    if (data.dataMovimentacao !== undefined) updates["dataMovimentacao"] = normalizeDate(data.dataMovimentacao);
    return await sbQuery(sb.from('caixa').update(updates).eq('id', id).select().single());
  },

  async deleteCaixa(id) {
    await sbQuery(sb.from('caixa').delete().eq('id', id));
  },

  /* ---- Produtos ---- */
  async getProdutos(filtros) {
    let query = sb.from('produtos').select('*');
    if (filtros.status) query = query.eq('status', filtros.status);
    if (filtros.categoria) query = query.eq('categoria', filtros.categoria);
    const data = await sbQuery(query);
    let result = data;
    if (filtros.busca) {
      const q = String(filtros.busca).toLowerCase();
      result = data.filter(p => [p.nome, p.descricao, p.observacao].join(' ').toLowerCase().includes(q));
    }
    return result.sort((a, b) => compareAlphabetic(a.nome, b.nome));
  },

  async createProduto(data) {
    const row = {
      id: uid('prod'), nome: data.nome || '', categoria: data.categoria || '',
      descricao: data.descricao || '',
      "valorVenda": toNumber(data.valorVenda),
      "custoProducao": toNumber(data.custoProducao),
      "quantidadeEstoque": toNumber(data.quantidadeEstoque),
      status: data.status || 'disponível',
      "fotoUrl": data.fotoUrl || '', observacao: data.observacao || '',
      "dataCadastro": normalizeDate(data.dataCadastro),
      "dataVenda": null, "totalVendido": 0,
    };
    if (!row.nome || !row.valorVenda) throw new Error('Nome e valor de venda sao obrigatorios');
    return await sbQuery(sb.from('produtos').insert(row).select().single());
  },

  async updateProduto(id, data) {
    const updates = {};
    if (data.nome !== undefined) updates.nome = data.nome;
    if (data.categoria !== undefined) updates.categoria = data.categoria;
    if (data.descricao !== undefined) updates.descricao = data.descricao;
    if (data.valorVenda !== undefined) updates["valorVenda"] = toNumber(data.valorVenda);
    if (data.custoProducao !== undefined) updates["custoProducao"] = toNumber(data.custoProducao);
    if (data.quantidadeEstoque !== undefined) updates["quantidadeEstoque"] = toNumber(data.quantidadeEstoque);
    if (data.status !== undefined) updates.status = data.status;
    if (data.fotoUrl !== undefined) updates["fotoUrl"] = data.fotoUrl;
    if (data.observacao !== undefined) updates.observacao = data.observacao;
    return await sbQuery(sb.from('produtos').update(updates).eq('id', id).select().single());
  },

  async deleteProduto(id) {
    await sbQuery(sb.from('produtos').delete().eq('id', id));
  },

  async venderProduto(id, data) {
    const rows = await sbQuery(sb.from('produtos').select('*').eq('id', id));
    const produto = rows[0];
    if (!produto) throw new Error('Produto nao encontrado');
    const quantidade = Math.max(1, Math.floor(toNumber(data.quantidade || 1)));
    const reduzirEstoque = data.reduzirEstoque !== false;
    const estoqueAtual = Math.max(0, toNumber(produto.quantidadeEstoque));
    if (reduzirEstoque && quantidade > estoqueAtual) throw new Error('Quantidade vendida maior que o estoque disponivel');
    const prodUpdate = {
      "dataVenda": normalizeDate(data.dataVenda || todayISO()),
      "totalVendido": (produto.totalVendido || 0) + quantidade,
    };
    if (reduzirEstoque) prodUpdate["quantidadeEstoque"] = Math.max(0, estoqueAtual - quantidade);
    if (reduzirEstoque && prodUpdate.quantidadeEstoque === 0) prodUpdate.status = 'vendido';
    else if (produto.status !== 'encomendado') prodUpdate.status = 'disponível';
    const valorTotalVenda = toNumber(produto.valorVenda) * quantidade;
    await sbQuery(sb.from('produtos').update(prodUpdate).eq('id', id));
    const movimentacao = {
      id: uid('caixa'), tipo: 'entrada',
      descricao: `Venda do produto: ${produto.nome} (${quantidade} un.)`,
      categoria: 'venda de produto', valor: valorTotalVenda,
      "dataMovimentacao": prodUpdate.dataVenda,
      "formaPagamento": data.formaPagamento || 'nao informado',
      origem: 'produto vendido', "referenciaId": id,
      observacao: data.observacao || '',
    };
    const movResult = await sbQuery(sb.from('caixa').insert(movimentacao).select().single());
    return { produto: { ...produto, ...prodUpdate }, movimentacao: movResult };
  },

  /* ---- Encomendas ---- */
  async getEncomendas(filtros) {
    let query = sb.from('encomendas_clientes').select('*');
    if (filtros.status) query = query.eq('status', filtros.status);
    const data = await sbQuery(query);
    let result = data;
    if (filtros.busca) {
      const q = String(filtros.busca).toLowerCase();
      result = data.filter(item => [item.cliente, item.descricao, item.observacao].join(' ').toLowerCase().includes(q));
    }
    return result.sort((a, b) => compareAlphabetic(a.cliente || a.descricao, b.cliente || b.descricao));
  },

  async createEncomenda(data) {
    const valorTotal = Math.abs(toNumber(data.valorTotal));
    if (!data.descricao || !valorTotal) throw new Error('Descricao e valor total sao obrigatorios');
    const encomendaId = uid('encomenda_cliente');
    let valorPago = 0;
    let status = 'aberta';
    const valorPagoInicial = Math.abs(toNumber(data.valorPagoInicial));
    if (valorPagoInicial > 0) {
      valorPago = valorPagoInicial;
      status = valorPago < valorTotal ? 'pagamento parcial' : 'paga';
      await sbQuery(sb.from('pagamentos_encomenda').insert({
        id: uid('pagamento_encomenda'), "encomendaId": encomendaId,
        valor: valorPagoInicial,
        "dataPagamento": normalizeDate(data.dataPagamento || data.dataEncomenda),
        "formaPagamento": data.formaPagamento || 'nao informado',
        observacao: data.observacaoPagamento || 'Pagamento inicial da encomenda',
      }));
      await sbQuery(sb.from('caixa').insert({
        id: uid('caixa'), tipo: 'entrada',
        descricao: `Pagamento de encomenda: ${data.descricao}`,
        categoria: 'outro recebimento', valor: valorPagoInicial,
        "dataMovimentacao": normalizeDate(data.dataPagamento || data.dataEncomenda),
        "formaPagamento": data.formaPagamento || 'nao informado',
        origem: 'encomenda cliente', "referenciaId": encomendaId,
        observacao: data.observacaoPagamento || 'Pagamento inicial da encomenda',
      }));
    }
    const valorRestante = Math.max(0, valorTotal - valorPago);
    const encomenda = {
      id: encomendaId, cliente: data.cliente || 'Cliente sem nome',
      descricao: data.descricao || '', "valorTotal": valorTotal,
      "valorPago": valorPago, "valorRestante": valorRestante,
      status, "dataEncomenda": normalizeDate(data.dataEncomenda),
      "dataEntrega": null, observacao: data.observacao || '',
    };
    return await sbQuery(sb.from('encomendas_clientes').insert(encomenda).select().single());
  },

  async updateEncomenda(id, data) {
    const updates = {};
    if (data.cliente !== undefined) updates.cliente = data.cliente;
    if (data.descricao !== undefined) updates.descricao = data.descricao;
    if (data.observacao !== undefined) updates.observacao = data.observacao;
    if (data.dataEncomenda !== undefined) updates["dataEncomenda"] = normalizeDate(data.dataEncomenda);
    if (data.valorTotal !== undefined) {
      updates["valorTotal"] = Math.abs(toNumber(data.valorTotal));
      const rows = await sbQuery(sb.from('encomendas_clientes').select('"valorPago"').eq('id', id));
      if (rows[0]) updates["valorRestante"] = Math.max(0, updates.valorTotal - Number(rows[0].valorPago));
    }
    return await sbQuery(sb.from('encomendas_clientes').update(updates).eq('id', id).select().single());
  },

  async addPagamento(encomendaId, data) {
    const valor = Math.abs(toNumber(data.valor));
    if (!valor) throw new Error('Valor pago invalido');
    const rows = await sbQuery(sb.from('encomendas_clientes').select('*').eq('id', encomendaId));
    const encomenda = rows[0];
    if (!encomenda) throw new Error('Encomenda nao encontrada');
    await sbQuery(sb.from('pagamentos_encomenda').insert({
      id: uid('pagamento_encomenda'), "encomendaId": encomendaId, valor,
      "dataPagamento": normalizeDate(data.dataPagamento),
      "formaPagamento": data.formaPagamento || 'nao informado',
      observacao: data.observacao || 'Pagamento da encomenda',
    }));
    const pagamentos = await sbQuery(sb.from('pagamentos_encomenda').select('*').eq('"encomendaId"', encomendaId));
    const valorPago = pagamentos.reduce((acc, p) => acc + Math.abs(Number(p.valor)), 0);
    const valorTotal = Math.abs(Number(encomenda.valorTotal));
    const valorRestante = Math.max(0, valorTotal - valorPago);
    let status = encomenda.status;
    if (status !== 'entregue') {
      if (valorPago <= 0) status = 'aberta';
      else if (valorPago < valorTotal) status = 'pagamento parcial';
      else status = 'paga';
    }
    await sbQuery(sb.from('encomendas_clientes').update({ "valorPago": valorPago, "valorRestante": valorRestante, status }).eq('id', encomendaId));
    await sbQuery(sb.from('caixa').insert({
      id: uid('caixa'), tipo: 'entrada',
      descricao: `Pagamento de encomenda: ${encomenda.descricao}`,
      categoria: 'outro recebimento', valor,
      "dataMovimentacao": normalizeDate(data.dataPagamento),
      "formaPagamento": data.formaPagamento || 'nao informado',
      origem: 'encomenda cliente', "referenciaId": encomendaId,
      observacao: data.observacao || 'Pagamento da encomenda',
    }));
    return { ...encomenda, valorPago, valorRestante, status };
  },

  async entregarEncomenda(id, data) {
    return await sbQuery(sb.from('encomendas_clientes').update({
      status: 'entregue', "dataEntrega": normalizeDate(data.dataEntrega),
    }).eq('id', id).select().single());
  },

  async deleteEncomenda(id) {
    await sbQuery(sb.from('caixa').delete().eq('"referenciaId"', id).eq('origem', 'encomenda cliente'));
    await sbQuery(sb.from('encomendas_clientes').delete().eq('id', id));
  },

  /* ---- Gastos ---- */
  async getGastos(filtros) {
    let query = sb.from('gastos').select('*');
    if (filtros.categoria) query = query.eq('categoria', filtros.categoria);
    if (filtros.dataInicio) query = query.gte('"dataGasto"', filtros.dataInicio);
    if (filtros.dataFim) query = query.lte('"dataGasto"', filtros.dataFim);
    const data = await sbQuery(query);
    const total = data.reduce((acc, cur) => acc + Number(cur.valor), 0);
    return { total, itens: data.sort((a, b) => (b.dataGasto || '').localeCompare(a.dataGasto || '')) };
  },

  async createGasto(data) {
    const gasto = {
      id: uid('gasto'), descricao: data.descricao || '',
      categoria: data.categoria || 'outros',
      valor: Math.abs(toNumber(data.valor)),
      fornecedor: data.fornecedor || '',
      "formaPagamento": data.formaPagamento || 'nao informado',
      "dataGasto": normalizeDate(data.dataGasto),
      observacao: data.observacao || '',
    };
    if (!gasto.descricao || !gasto.valor) throw new Error('Descricao e valor sao obrigatorios');
    const gastoResult = await sbQuery(sb.from('gastos').insert(gasto).select().single());
    await sbQuery(sb.from('caixa').insert({
      id: uid('caixa'), tipo: 'saida', descricao: gasto.descricao,
      categoria: gasto.categoria, valor: gasto.valor,
      "dataMovimentacao": gasto.dataGasto,
      "formaPagamento": gasto.formaPagamento,
      origem: 'gasto manual', "referenciaId": gasto.id,
      observacao: gasto.observacao,
    }));
    return gastoResult;
  },

  async updateGasto(id, data) {
    const updates = {};
    if (data.descricao !== undefined) updates.descricao = data.descricao;
    if (data.categoria !== undefined) updates.categoria = data.categoria;
    if (data.valor !== undefined) updates.valor = Math.abs(toNumber(data.valor));
    if (data.fornecedor !== undefined) updates.fornecedor = data.fornecedor;
    if (data.formaPagamento !== undefined) updates["formaPagamento"] = data.formaPagamento;
    if (data.dataGasto !== undefined) updates["dataGasto"] = normalizeDate(data.dataGasto);
    if (data.observacao !== undefined) updates.observacao = data.observacao;
    const gastoResult = await sbQuery(sb.from('gastos').update(updates).eq('id', id).select().single());
    const cashRows = await sbQuery(sb.from('caixa').select('*').eq('"referenciaId"', id).eq('origem', 'gasto manual').eq('tipo', 'saida'));
    if (cashRows[0]) {
      await sbQuery(sb.from('caixa').update({
        descricao: gastoResult.descricao, categoria: gastoResult.categoria,
        valor: gastoResult.valor, "dataMovimentacao": gastoResult.dataGasto,
        "formaPagamento": gastoResult.formaPagamento, observacao: gastoResult.observacao,
      }).eq('id', cashRows[0].id));
    }
    return gastoResult;
  },

  async deleteGasto(id) {
    await sbQuery(sb.from('caixa').delete().eq('"referenciaId"', id).eq('origem', 'gasto manual').eq('tipo', 'saida'));
    await sbQuery(sb.from('gastos').delete().eq('id', id));
  },

  /* ---- Materiais ---- */
  async getMateriais(filtros) {
    let query = sb.from('materiais').select('*');
    if (filtros.categoria) query = query.eq('categoria', filtros.categoria);
    const data = await sbQuery(query);
    let result = data;
    if (filtros.busca) {
      const q = String(filtros.busca).toLowerCase();
      result = data.filter(m => [m.nome, m.categoria, m.fornecedor, m.observacao].join(' ').toLowerCase().includes(q));
    }
    return result.sort((a, b) => compareAlphabetic(a.nome, b.nome));
  },

  async createMaterial(data) {
    const material = {
      id: uid('mat'), nome: data.nome || '',
      categoria: data.categoria || 'outro',
      "custoUnitario": toNumber(data.custoUnitario),
      quantidade: toNumber(data.quantidade),
      "unidadeMedida": data.unidadeMedida || 'un',
      fornecedor: data.fornecedor || '', observacao: data.observacao || '',
      "dataCadastro": normalizeDate(data.dataCadastro),
    };
    if (!material.nome) throw new Error('Nome do material e obrigatorio');
    const materialResult = await sbQuery(sb.from('materiais').insert(material).select().single());
    if (toNumber(data.valorCompraInicial) > 0) {
      await sbQuery(sb.from('caixa').insert({
        id: uid('caixa'), tipo: 'saida',
        descricao: `Compra de material: ${material.nome}`,
        categoria: 'compra de material', valor: toNumber(data.valorCompraInicial),
        "dataMovimentacao": material.dataCadastro,
        "formaPagamento": data.formaPagamento || 'nao informado',
        origem: 'compra de material', "referenciaId": material.id,
        observacao: data.observacao || '',
      }));
    }
    return materialResult;
  },

  async updateMaterial(id, data) {
    const updates = {};
    if (data.nome !== undefined) updates.nome = data.nome;
    if (data.categoria !== undefined) updates.categoria = data.categoria;
    if (data.custoUnitario !== undefined) updates["custoUnitario"] = toNumber(data.custoUnitario);
    if (data.quantidade !== undefined) updates.quantidade = toNumber(data.quantidade);
    if (data.unidadeMedida !== undefined) updates["unidadeMedida"] = data.unidadeMedida;
    if (data.fornecedor !== undefined) updates.fornecedor = data.fornecedor;
    if (data.observacao !== undefined) updates.observacao = data.observacao;
    return await sbQuery(sb.from('materiais').update(updates).eq('id', id).select().single());
  },

  async deleteMaterial(id) {
    await sbQuery(sb.from('materiais').delete().eq('id', id));
  },

  async comprarMaterial(id, data) {
    const valor = Math.abs(toNumber(data.valor));
    const quantidade = Math.abs(toNumber(data.quantidade));
    if (!valor || !quantidade) throw new Error('Valor e quantidade sao obrigatorios');
    const rows = await sbQuery(sb.from('materiais').select('*').eq('id', id));
    const material = rows[0];
    if (!material) throw new Error('Material nao encontrado');
    const updatedQtd = toNumber(material.quantidade) + quantidade;
    const matUpdates = { quantidade: updatedQtd };
    if (data.custoUnitario) matUpdates["custoUnitario"] = toNumber(data.custoUnitario);
    await sbQuery(sb.from('materiais').update(matUpdates).eq('id', id));
    const mov = await sbQuery(sb.from('caixa').insert({
      id: uid('caixa'), tipo: 'saida',
      descricao: `Compra de material: ${material.nome}`,
      categoria: 'compra de material', valor,
      "dataMovimentacao": normalizeDate(data.dataCompra),
      "formaPagamento": data.formaPagamento || 'nao informado',
      origem: 'compra de material', "referenciaId": id,
      observacao: data.observacao || '',
    }).select().single());
    return { material: { ...material, ...matUpdates }, movimentacao: mov };
  },

  /* ---- Materiais Encomendados ---- */
  async getMateriaisEncomendados(filtros) {
    let query = sb.from('materiais_encomendados').select('*');
    if (filtros.status) query = query.eq('status', filtros.status);
    if (filtros.dataInicio) query = query.gte('"prazoEntrega"', filtros.dataInicio);
    if (filtros.dataFim) query = query.lte('"prazoEntrega"', filtros.dataFim);
    const data = await sbQuery(query);
    const { items, updates } = recalculateMaterialStatuses(data);
    for (const u of updates) {
      sb.from('materiais_encomendados').update({ status: u.status, "alertaAtivo": u.alertaAtivo }).eq('id', u.id).then(() => {});
    }
    let result = items;
    if (filtros.busca) {
      const q = String(filtros.busca).toLowerCase();
      result = items.filter(m => [m.nome, m.descricao, m.fornecedor, m.observacao].join(' ').toLowerCase().includes(q));
    }
    return result.sort((a, b) => compareAlphabetic(a.nome, b.nome));
  },

  async createMaterialEncomendado(data) {
    const item = {
      id: uid('encomenda'), nome: data.nome || '', descricao: data.descricao || '',
      valor: Math.abs(toNumber(data.valor)), fornecedor: data.fornecedor || '',
      "linkLoja": data.linkLoja || '',
      "dataCompra": normalizeDate(data.dataCompra),
      "prazoEntrega": normalizeDate(data.prazoEntrega),
      status: data.status || 'aguardando envio',
      "alertaAtivo": false, observacao: data.observacao || '',
    };
    if (!item.nome || !item.valor || !data.prazoEntrega) throw new Error('Nome, valor e prazo de entrega sao obrigatorios');
    const result = await sbQuery(sb.from('materiais_encomendados').insert(item).select().single());
    await sbQuery(sb.from('caixa').insert({
      id: uid('caixa'), tipo: 'saida',
      descricao: `Material encomendado: ${item.nome}`,
      categoria: 'compra de material', valor: item.valor,
      "dataMovimentacao": item.dataCompra,
      "formaPagamento": data.formaPagamento || 'nao informado',
      origem: 'material encomendado', "referenciaId": item.id,
      observacao: item.observacao,
    }));
    return result;
  },

  async updateMaterialEncomendado(id, data) {
    const updates = {};
    if (data.nome !== undefined) updates.nome = data.nome;
    if (data.descricao !== undefined) updates.descricao = data.descricao;
    if (data.valor !== undefined) updates.valor = Math.abs(toNumber(data.valor));
    if (data.fornecedor !== undefined) updates.fornecedor = data.fornecedor;
    if (data.linkLoja !== undefined) updates["linkLoja"] = data.linkLoja;
    if (data.prazoEntrega !== undefined) updates["prazoEntrega"] = normalizeDate(data.prazoEntrega);
    if (data.status !== undefined) updates.status = data.status;
    if (data.observacao !== undefined) updates.observacao = data.observacao;
    const result = await sbQuery(sb.from('materiais_encomendados').update(updates).eq('id', id).select().single());
    const cashRows = await sbQuery(sb.from('caixa').select('*').eq('"referenciaId"', id).eq('origem', 'material encomendado').eq('tipo', 'saida'));
    if (cashRows[0]) {
      await sbQuery(sb.from('caixa').update({
        descricao: `Material encomendado: ${result.nome}`, valor: result.valor,
        "dataMovimentacao": result.dataCompra, observacao: result.observacao,
      }).eq('id', cashRows[0].id));
    }
    return result;
  },

  async entregarMaterialEncomendado(id, data) {
    const rows = await sbQuery(sb.from('materiais_encomendados').select('*').eq('id', id));
    const item = rows[0];
    if (!item) throw new Error('Material encomendado nao encontrado');
    await sbQuery(sb.from('materiais_encomendados').update({
      status: 'entregue', "alertaAtivo": false,
      "dataEntregaReal": normalizeDate(data.dataEntregaReal),
    }).eq('id', id));
    if (data.adicionarAoEstoque) {
      const quantidade = Math.max(1, toNumber(data.quantidade || 1));
      const existing = await sbQuery(sb.from('materiais').select('*').ilike('nome', item.nome));
      if (existing.length > 0) {
        const mat = existing[0];
        const matUpdates = { quantidade: toNumber(mat.quantidade) + quantidade };
        if (data.custoUnitario) matUpdates["custoUnitario"] = toNumber(data.custoUnitario);
        if (data.fornecedor) matUpdates.fornecedor = data.fornecedor;
        await sbQuery(sb.from('materiais').update(matUpdates).eq('id', mat.id));
      } else {
        await sbQuery(sb.from('materiais').insert({
          id: uid('mat'), nome: item.nome, categoria: data.categoria || 'outro',
          "custoUnitario": toNumber(data.custoUnitario || 0), quantidade,
          "unidadeMedida": data.unidadeMedida || 'un',
          fornecedor: data.fornecedor || item.fornecedor || '',
          observacao: data.observacaoEstoque || 'Criado a partir de material encomendado entregue',
          "dataCadastro": normalizeDate(data.dataEntregaReal || todayISO()),
        }));
      }
    }
    return { ...item, status: 'entregue', alertaAtivo: false };
  },

  async deleteMaterialEncomendado(id) {
    await sbQuery(sb.from('caixa').delete().eq('"referenciaId"', id).eq('origem', 'material encomendado').eq('tipo', 'saida'));
    await sbQuery(sb.from('materiais_encomendados').delete().eq('id', id));
  },

  /* ---- Alertas ---- */
  async getAlertas() {
    const data = await sbQuery(sb.from('materiais_encomendados').select('*'));
    const { items } = recalculateMaterialStatuses(data);
    return buildAlerts(items);
  },

  /* ---- Export / Import ---- */
  async exportar() {
    const [produtos, encomendas, caixa, gastos, materiais, materiaisEncomendados, pagamentos] = await Promise.all([
      sbQuery(sb.from('produtos').select('*')),
      sbQuery(sb.from('encomendas_clientes').select('*')),
      sbQuery(sb.from('caixa').select('*')),
      sbQuery(sb.from('gastos').select('*')),
      sbQuery(sb.from('materiais').select('*')),
      sbQuery(sb.from('materiais_encomendados').select('*')),
      sbQuery(sb.from('pagamentos_encomenda').select('*')),
    ]);
    const encomendasClientes = encomendas.map(enc => ({
      ...enc, pagamentos: pagamentos.filter(p => p.encomendaId === enc.id),
    }));
    return {
      exportedAt: new Date().toISOString(),
      data: { produtos, encomendasClientes, caixa, gastos, materiais, materiaisEncomendados },
    };
  },

  async importar(payload) {
    const data = payload.data || payload;
    if (!data || typeof data !== 'object') throw new Error('Payload invalido para importacao');
    await sbQuery(sb.from('pagamentos_encomenda').delete().neq('id', ''));
    await sbQuery(sb.from('caixa').delete().neq('id', ''));
    await sbQuery(sb.from('gastos').delete().neq('id', ''));
    await sbQuery(sb.from('materiais').delete().neq('id', ''));
    await sbQuery(sb.from('materiais_encomendados').delete().neq('id', ''));
    await sbQuery(sb.from('encomendas_clientes').delete().neq('id', ''));
    await sbQuery(sb.from('produtos').delete().neq('id', ''));
    if (data.produtos?.length) await sbQuery(sb.from('produtos').insert(data.produtos));
    if (data.encomendasClientes?.length) {
      const encomendas = data.encomendasClientes.map(({ pagamentos, ...enc }) => enc);
      await sbQuery(sb.from('encomendas_clientes').insert(encomendas));
      const allPag = [];
      for (const enc of data.encomendasClientes) {
        if (Array.isArray(enc.pagamentos)) {
          for (const pag of enc.pagamentos) allPag.push({ ...pag, "encomendaId": enc.id });
        }
      }
      if (allPag.length) await sbQuery(sb.from('pagamentos_encomenda').insert(allPag));
    }
    if (data.caixa?.length) await sbQuery(sb.from('caixa').insert(data.caixa));
    if (data.gastos?.length) await sbQuery(sb.from('gastos').insert(data.gastos));
    if (data.materiais?.length) await sbQuery(sb.from('materiais').insert(data.materiais));
    if (data.materiaisEncomendados?.length) await sbQuery(sb.from('materiais_encomendados').insert(data.materiaisEncomendados));
    return { ok: true };
  },
};
