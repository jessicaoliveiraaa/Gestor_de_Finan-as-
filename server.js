const express = require("express");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const DB_DIR = process.env.DATA_DIR
    ? path.resolve(process.env.DATA_DIR)
    : path.join(__dirname, "data");
const DB_FILE = path.join(DB_DIR, "db.json");

const initialDb = {
    produtos: [],
    encomendasClientes: [],
    caixa: [],
    gastos: [],
    materiais: [],
    materiaisEncomendados: [],
};

function ensureDb() {
    if (!fs.existsSync(DB_DIR)) {
        fs.mkdirSync(DB_DIR, { recursive: true });
    }

    if (!fs.existsSync(DB_FILE)) {
        fs.writeFileSync(DB_FILE, JSON.stringify(initialDb, null, 2));
    }
}

function readDb() {
    ensureDb();
    const raw = fs.readFileSync(DB_FILE, "utf8");
    const parsed = JSON.parse(raw);
    const db = {
        ...initialDb,
        ...parsed,
    };

    const { changed, materialsEncomendados } = recalculateMaterialOrderStatuses(
        db.materiaisEncomendados
    );
    if (changed) {
        db.materiaisEncomendados = materialsEncomendados;
        writeDb(db);
    }

    return db;
}

function writeDb(db) {
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

function uid(prefix) {
    return `${prefix}_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
}

function toNumber(value) {
    if (typeof value === "number") {
        return Number.isFinite(value) ? value : 0;
    }

    if (typeof value !== "string") {
        const n = Number(value);
        return Number.isFinite(n) ? n : 0;
    }

    const raw = value.trim();
    if (!raw) return 0;

    const normalized = raw
        .replace(/R\$/gi, "")
        .replace(/\s+/g, "")
        .replace(/\.(?=\d{3}(\D|$))/g, "")
        .replace(/,(?=\d{1,2}$)/g, ".")
        .replace(/[^0-9.-]/g, "");

    const n = Number(normalized);
    return Number.isFinite(n) ? n : 0;
}

function compareAlphabetic(left, right) {
    return String(left || "").localeCompare(String(right || ""), "pt-BR", {
        sensitivity: "base",
    });
}

function todayISO() {
    return new Date().toISOString().slice(0, 10);
}

function normalizeDate(dateValue) {
    if (!dateValue) return todayISO();
    const d = new Date(dateValue);
    if (Number.isNaN(d.getTime())) return todayISO();
    return d.toISOString().slice(0, 10);
}

function addCashMovement(db, {
    tipo,
    descricao,
    categoria,
    valor,
    dataMovimentacao,
    formaPagamento,
    origem,
    referenciaId,
    observacao,
}) {
    const movimentacao = {
        id: uid("caixa"),
        tipo,
        descricao: descricao || "Sem descricao",
        categoria: categoria || (tipo === "entrada" ? "entrada manual" : "outro gasto"),
        valor: Math.abs(toNumber(valor)),
        dataMovimentacao: normalizeDate(dataMovimentacao),
        formaPagamento: formaPagamento || "nao informado",
        origem: origem || "manual",
        referenciaId: referenciaId || null,
        observacao: observacao || "",
    };

    db.caixa.push(movimentacao);
    return movimentacao;
}

function findCashByRef(db, origem, referenciaId, tipo) {
    return db.caixa.find(
        (m) =>
            m.origem === origem &&
            m.referenciaId === referenciaId &&
            (!tipo || m.tipo === tipo)
    );
}

function removeCashByRef(db, origem, referenciaId, tipo) {
    const before = db.caixa.length;
    db.caixa = db.caixa.filter(
        (m) =>
            !(
                m.origem === origem &&
                m.referenciaId === referenciaId &&
                (!tipo || m.tipo === tipo)
            )
    );
    return before - db.caixa.length;
}

function recalculateClientOrder(order) {
    const pagamentos = Array.isArray(order.pagamentos) ? order.pagamentos : [];
    const valorPago = pagamentos.reduce((acc, pagamento) => acc + Math.abs(toNumber(pagamento.valor)), 0);
    const valorTotal = Math.abs(toNumber(order.valorTotal));
    const valorRestante = Math.max(0, valorTotal - valorPago);

    let status = order.status || "aberta";
    if (status !== "entregue") {
        if (valorPago <= 0) {
            status = "aberta";
        } else if (valorPago < valorTotal) {
            status = "pagamento parcial";
        } else {
            status = "paga";
        }
    }

    return {
        ...order,
        pagamentos,
        valorTotal,
        valorPago,
        valorRestante,
        status,
    };
}

function recalculateMaterialOrderStatuses(orders) {
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    let changed = false;

    const updated = orders.map((item) => {
        if (item.status === "entregue") {
            if (item.alertaAtivo !== false) {
                changed = true;
                return { ...item, alertaAtivo: false };
            }
            return item;
        }

        const prazo = new Date(item.prazoEntrega);
        prazo.setHours(0, 0, 0, 0);
        if (Number.isNaN(prazo.getTime())) {
            return item;
        }

        const diffDays = Math.ceil((prazo - now) / 86400000);
        let nextStatus = item.status;

        if (diffDays < 0) {
            nextStatus = "atrasado";
        } else if (diffDays <= 5 && ["aguardando envio", "em transporte", "próximo de chegar", "proximo de chegar", "atrasado"].includes(item.status)) {
            nextStatus = "próximo de chegar";
        } else if (item.status === "atrasado" && diffDays >= 0) {
            nextStatus = "em transporte";
        }

        const alertaAtivo = nextStatus !== "entregue" && diffDays <= 5;
        if (nextStatus !== item.status || alertaAtivo !== item.alertaAtivo) {
            changed = true;
            return {
                ...item,
                status: nextStatus,
                alertaAtivo,
            };
        }

        return item;
    });

    return { changed, materialsEncomendados: updated };
}

function getDashboardData(db) {
    const currentMonth = new Date().toISOString().slice(0, 7);
    const entradas = db.caixa.filter((m) => m.tipo === "entrada");
    const saidas = db.caixa.filter((m) => m.tipo === "saida");

    const totalEntradas = entradas.reduce((acc, cur) => acc + cur.valor, 0);
    const totalSaidas = saidas.reduce((acc, cur) => acc + cur.valor, 0);
    const saldoAtual = totalEntradas - totalSaidas;

    const entradasMes = entradas
        .filter((m) => (m.dataMovimentacao || "").startsWith(currentMonth))
        .reduce((acc, cur) => acc + cur.valor, 0);
    const saidasMes = saidas
        .filter((m) => (m.dataMovimentacao || "").startsWith(currentMonth))
        .reduce((acc, cur) => acc + cur.valor, 0);

    const vendas = db.produtos.filter((p) => p.status === "vendido");
    const alertas = buildAlerts(db.materiaisEncomendados);

    return {
        saldoAtual,
        totalEntradas,
        totalSaidas,
        lucroPeriodo: totalEntradas - totalSaidas,
        entradasMes,
        saidasMes,
        lucroMes: entradasMes - saidasMes,
        quantidadeProdutos: db.produtos.length,
        quantidadeProdutosVendidos: vendas.length,
        quantidadeMateriais: db.materiais.length,
        quantidadeMateriaisEncomendados: db.materiaisEncomendados.length,
        materiaisProximos: db.materiaisEncomendados.filter((m) => m.status === "próximo de chegar").length,
        alertasAtivos: alertas.length,
        ultimasVendas: [...vendas].sort((a, b) => (b.dataVenda || "").localeCompare(a.dataVenda || "")).slice(0, 8),
        ultimosGastos: [...db.gastos].sort((a, b) => (b.dataGasto || "").localeCompare(a.dataGasto || "")).slice(0, 8),
        ultimasMovimentacoes: [...db.caixa]
            .sort((a, b) => (b.dataMovimentacao || "").localeCompare(a.dataMovimentacao || ""))
            .slice(0, 10),
        materiaisEncomendados: [...db.materiaisEncomendados]
            .sort((a, b) => (a.prazoEntrega || "").localeCompare(b.prazoEntrega || ""))
            .slice(0, 10),
        materiaisAtrasados: db.materiaisEncomendados.filter((m) => m.status === "atrasado"),
        alertas,
    };
}

function buildAlerts(materialsEncomendados) {
    const now = new Date();
    now.setHours(0, 0, 0, 0);

    const alerts = [];
    for (const material of materialsEncomendados) {
        if (material.status === "entregue") continue;
        const prazo = new Date(material.prazoEntrega);
        prazo.setHours(0, 0, 0, 0);
        if (Number.isNaN(prazo.getTime())) continue;

        const diffDays = Math.ceil((prazo - now) / 86400000);
        if (diffDays < 0) {
            alerts.push({
                id: uid("alerta"),
                tipo: "atrasado",
                mensagem: `O material ${material.nome} esta atrasado`,
                materialId: material.id,
            });
            continue;
        }
        if (diffDays <= 5) {
            const msgByDiff = {
                5: `Faltam 5 dias para chegar: ${material.nome}`,
                4: `Faltam 4 dias para chegar: ${material.nome}`,
                3: `Faltam 3 dias para chegar: ${material.nome}`,
                2: `Faltam 2 dias para chegar: ${material.nome}`,
                1: `Falta 1 dia para chegar: ${material.nome}`,
                0: `Chega hoje: ${material.nome}`,
            };

            alerts.push({
                id: uid("alerta"),
                tipo: "prazo",
                mensagem: msgByDiff[diffDays] || `Entrega proxima: ${material.nome}`,
                materialId: material.id,
            });
        }
    }

    return alerts;
}

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/dashboard", (req, res) => {
    const db = readDb();
    const data = getDashboardData(db);

    const { dataInicio, dataFim } = req.query;
    if (!dataInicio && !dataFim) {
        return res.json(data);
    }

    const movimentosFiltrados = db.caixa.filter((m) => {
        if (dataInicio && m.dataMovimentacao < dataInicio) return false;
        if (dataFim && m.dataMovimentacao > dataFim) return false;
        return true;
    });

    const entradasPeriodo = movimentosFiltrados
        .filter((m) => m.tipo === "entrada")
        .reduce((acc, cur) => acc + cur.valor, 0);
    const saidasPeriodo = movimentosFiltrados
        .filter((m) => m.tipo === "saida")
        .reduce((acc, cur) => acc + cur.valor, 0);

    res.json({
        ...data,
        entradasPeriodo,
        saidasPeriodo,
        lucroPeriodoFiltrado: entradasPeriodo - saidasPeriodo,
    });
});

app.get("/api/caixa", (req, res) => {
    const db = readDb();
    let data = [...db.caixa];

    const { dataInicio, dataFim, tipo, categoria } = req.query;
    if (dataInicio) data = data.filter((m) => m.dataMovimentacao >= dataInicio);
    if (dataFim) data = data.filter((m) => m.dataMovimentacao <= dataFim);
    if (tipo) data = data.filter((m) => m.tipo === tipo);
    if (categoria) data = data.filter((m) => m.categoria === categoria);

    const totalEntradas = data.filter((m) => m.tipo === "entrada").reduce((acc, cur) => acc + cur.valor, 0);
    const totalSaidas = data.filter((m) => m.tipo === "saida").reduce((acc, cur) => acc + cur.valor, 0);

    res.json({
        saldoAtual: db.caixa
            .reduce((acc, item) => acc + (item.tipo === "entrada" ? item.valor : -item.valor), 0),
        totalEntradas,
        totalSaidas,
        itens: data.sort((a, b) => (b.dataMovimentacao || "").localeCompare(a.dataMovimentacao || "")),
    });
});

app.post("/api/caixa", (req, res) => {
    const db = readDb();
    const { tipo, descricao, categoria, valor, dataMovimentacao, formaPagamento, origem, observacao } = req.body;

    if (!["entrada", "saida"].includes(tipo)) {
        return res.status(400).json({ error: "Tipo deve ser entrada ou saida" });
    }
    if (!toNumber(valor)) {
        return res.status(400).json({ error: "Valor invalido" });
    }

    const created = addCashMovement(db, {
        tipo,
        descricao,
        categoria,
        valor,
        dataMovimentacao,
        formaPagamento,
        origem: origem || "manual",
        observacao,
    });
    writeDb(db);
    res.status(201).json(created);
});

app.put("/api/caixa/:id", (req, res) => {
    const db = readDb();
    const idx = db.caixa.findIndex((c) => c.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: "Movimentacao nao encontrada" });

    const current = db.caixa[idx];
    const nextTipo = req.body.tipo || current.tipo;

    if (!["entrada", "saida"].includes(nextTipo)) {
        return res.status(400).json({ error: "Tipo deve ser entrada ou saida" });
    }

    db.caixa[idx] = {
        ...current,
        ...req.body,
        tipo: nextTipo,
        valor: req.body.valor !== undefined ? Math.abs(toNumber(req.body.valor)) : current.valor,
        dataMovimentacao:
            req.body.dataMovimentacao !== undefined
                ? normalizeDate(req.body.dataMovimentacao)
                : current.dataMovimentacao,
    };

    writeDb(db);
    res.json(db.caixa[idx]);
});

app.delete("/api/caixa/:id", (req, res) => {
    const db = readDb();
    const idx = db.caixa.findIndex((c) => c.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: "Movimentacao nao encontrada" });
    db.caixa.splice(idx, 1);
    writeDb(db);
    res.status(204).end();
});

app.get("/api/produtos", (req, res) => {
    const db = readDb();
    const { status, categoria, busca } = req.query;
    let data = [...db.produtos];

    if (status) data = data.filter((p) => p.status === status);
    if (categoria) data = data.filter((p) => p.categoria === categoria);
    if (busca) {
        const q = String(busca).toLowerCase();
        data = data.filter((p) => [p.nome, p.descricao, p.observacao].join(" ").toLowerCase().includes(q));
    }

    res.json(data.sort((a, b) => compareAlphabetic(a.nome, b.nome)));
});

app.post("/api/produtos", (req, res) => {
    const db = readDb();
    const novo = {
        id: uid("prod"),
        nome: req.body.nome || "",
        categoria: req.body.categoria || "",
        descricao: req.body.descricao || "",
        valorVenda: toNumber(req.body.valorVenda),
        custoProducao: toNumber(req.body.custoProducao),
        quantidadeEstoque: toNumber(req.body.quantidadeEstoque),
        status: req.body.status || "disponível",
        fotoUrl: req.body.fotoUrl || "",
        observacao: req.body.observacao || "",
        dataCadastro: normalizeDate(req.body.dataCadastro),
        dataVenda: null,
        totalVendido: 0,
    };

    if (!novo.nome || !novo.valorVenda) {
        return res.status(400).json({ error: "Nome e valor de venda sao obrigatorios" });
    }

    db.produtos.push(novo);
    writeDb(db);
    res.status(201).json(novo);
});

app.put("/api/produtos/:id", (req, res) => {
    const db = readDb();
    const idx = db.produtos.findIndex((p) => p.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: "Produto nao encontrado" });

    db.produtos[idx] = {
        ...db.produtos[idx],
        ...req.body,
        valorVenda: req.body.valorVenda !== undefined ? toNumber(req.body.valorVenda) : db.produtos[idx].valorVenda,
        custoProducao: req.body.custoProducao !== undefined ? toNumber(req.body.custoProducao) : db.produtos[idx].custoProducao,
        quantidadeEstoque: req.body.quantidadeEstoque !== undefined ? toNumber(req.body.quantidadeEstoque) : db.produtos[idx].quantidadeEstoque,
    };

    writeDb(db);
    res.json(db.produtos[idx]);
});

app.delete("/api/produtos/:id", (req, res) => {
    const db = readDb();
    const idx = db.produtos.findIndex((p) => p.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: "Produto nao encontrado" });
    db.produtos.splice(idx, 1);
    writeDb(db);
    res.status(204).end();
});

app.get("/api/encomendas", (req, res) => {
    const db = readDb();
    const { status, busca } = req.query;
    let data = db.encomendasClientes.map(recalculateClientOrder);

    if (status) data = data.filter((item) => item.status === status);
    if (busca) {
        const q = String(busca).toLowerCase();
        data = data.filter((item) => [item.cliente, item.descricao, item.observacao].join(" ").toLowerCase().includes(q));
    }

    res.json(data.sort((a, b) => compareAlphabetic(a.cliente || a.descricao, b.cliente || b.descricao)));
});

app.post("/api/encomendas", (req, res) => {
    const db = readDb();
    const encomenda = recalculateClientOrder({
        id: uid("encomenda_cliente"),
        cliente: req.body.cliente || "Cliente sem nome",
        descricao: req.body.descricao || "",
        valorTotal: req.body.valorTotal,
        pagamentos: [],
        status: "aberta",
        dataEncomenda: normalizeDate(req.body.dataEncomenda),
        dataEntrega: null,
        observacao: req.body.observacao || "",
    });

    if (!encomenda.descricao || !encomenda.valorTotal) {
        return res.status(400).json({ error: "Descricao e valor total sao obrigatorios" });
    }

    const valorPagoInicial = Math.abs(toNumber(req.body.valorPagoInicial));
    if (valorPagoInicial > 0) {
        const pagamento = {
            id: uid("pagamento_encomenda"),
            valor: valorPagoInicial,
            dataPagamento: normalizeDate(req.body.dataPagamento || req.body.dataEncomenda),
            formaPagamento: req.body.formaPagamento || "nao informado",
            observacao: req.body.observacaoPagamento || "Pagamento inicial da encomenda",
        };
        encomenda.pagamentos.push(pagamento);
        addCashMovement(db, {
            tipo: "entrada",
            descricao: `Pagamento de encomenda: ${encomenda.descricao}`,
            categoria: "outro recebimento",
            valor: pagamento.valor,
            dataMovimentacao: pagamento.dataPagamento,
            formaPagamento: pagamento.formaPagamento,
            origem: "encomenda cliente",
            referenciaId: encomenda.id,
            observacao: pagamento.observacao,
        });
    }

    db.encomendasClientes.push(recalculateClientOrder(encomenda));
    writeDb(db);
    res.status(201).json(db.encomendasClientes[db.encomendasClientes.length - 1]);
});

app.put("/api/encomendas/:id", (req, res) => {
    const db = readDb();
    const idx = db.encomendasClientes.findIndex((item) => item.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: "Encomenda nao encontrada" });

    const current = db.encomendasClientes[idx];
    db.encomendasClientes[idx] = recalculateClientOrder({
        ...current,
        ...req.body,
        valorTotal: req.body.valorTotal !== undefined ? Math.abs(toNumber(req.body.valorTotal)) : current.valorTotal,
        dataEncomenda: req.body.dataEncomenda !== undefined ? normalizeDate(req.body.dataEncomenda) : current.dataEncomenda,
    });

    writeDb(db);
    res.json(db.encomendasClientes[idx]);
});

app.post("/api/encomendas/:id/pagamento", (req, res) => {
    const db = readDb();
    const encomenda = db.encomendasClientes.find((item) => item.id === req.params.id);
    if (!encomenda) return res.status(404).json({ error: "Encomenda nao encontrada" });

    const valor = Math.abs(toNumber(req.body.valor));
    if (!valor) {
        return res.status(400).json({ error: "Valor pago invalido" });
    }

    const pagamento = {
        id: uid("pagamento_encomenda"),
        valor,
        dataPagamento: normalizeDate(req.body.dataPagamento),
        formaPagamento: req.body.formaPagamento || "nao informado",
        observacao: req.body.observacao || "Pagamento da encomenda",
    };

    encomenda.pagamentos = Array.isArray(encomenda.pagamentos) ? encomenda.pagamentos : [];
    encomenda.pagamentos.push(pagamento);

    const updated = recalculateClientOrder(encomenda);
    Object.assign(encomenda, updated);

    addCashMovement(db, {
        tipo: "entrada",
        descricao: `Pagamento de encomenda: ${encomenda.descricao}`,
        categoria: "outro recebimento",
        valor: pagamento.valor,
        dataMovimentacao: pagamento.dataPagamento,
        formaPagamento: pagamento.formaPagamento,
        origem: "encomenda cliente",
        referenciaId: encomenda.id,
        observacao: pagamento.observacao,
    });

    writeDb(db);
    res.json(encomenda);
});

app.post("/api/encomendas/:id/entregue", (req, res) => {
    const db = readDb();
    const encomenda = db.encomendasClientes.find((item) => item.id === req.params.id);
    if (!encomenda) return res.status(404).json({ error: "Encomenda nao encontrada" });

    encomenda.status = "entregue";
    encomenda.dataEntrega = normalizeDate(req.body.dataEntrega);
    writeDb(db);
    res.json(encomenda);
});

app.delete("/api/encomendas/:id", (req, res) => {
    const db = readDb();
    const idx = db.encomendasClientes.findIndex((item) => item.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: "Encomenda nao encontrada" });

    const encomenda = db.encomendasClientes[idx];
    db.encomendasClientes.splice(idx, 1);
    removeCashByRef(db, "encomenda cliente", encomenda.id, "entrada");
    writeDb(db);
    res.status(204).end();
});

app.post("/api/produtos/:id/vender", (req, res) => {
    const db = readDb();
    const produto = db.produtos.find((p) => p.id === req.params.id);
    if (!produto) return res.status(404).json({ error: "Produto nao encontrado" });

    const quantidade = Math.max(1, Math.floor(toNumber(req.body.quantidade || 1)));
    const reduzirEstoque = req.body.reduzirEstoque !== false;
    const estoqueAtual = Math.max(0, toNumber(produto.quantidadeEstoque));

    if (reduzirEstoque && quantidade > estoqueAtual) {
        return res.status(400).json({ error: "Quantidade vendida maior que o estoque disponivel" });
    }

    produto.dataVenda = normalizeDate(req.body.dataVenda || todayISO());
    produto.totalVendido = (produto.totalVendido || 0) + quantidade;

    if (reduzirEstoque) {
        produto.quantidadeEstoque = Math.max(0, estoqueAtual - quantidade);
    }

    if (reduzirEstoque && produto.quantidadeEstoque === 0) {
        produto.status = "vendido";
    } else if (produto.status !== "encomendado") {
        produto.status = "disponível";
    }

    const valorTotalVenda = toNumber(produto.valorVenda) * quantidade;

    const movimentacao = addCashMovement(db, {
        tipo: "entrada",
        descricao: `Venda do produto: ${produto.nome} (${quantidade} un.)`,
        categoria: "venda de produto",
        valor: valorTotalVenda,
        dataMovimentacao: produto.dataVenda,
        formaPagamento: req.body.formaPagamento || "nao informado",
        origem: "produto vendido",
        referenciaId: produto.id,
        observacao: req.body.observacao || "",
    });

    writeDb(db);
    res.json({ produto, movimentacao });
});

app.get("/api/gastos", (req, res) => {
    const db = readDb();
    const { categoria, dataInicio, dataFim } = req.query;
    let data = [...db.gastos];

    if (categoria) data = data.filter((g) => g.categoria === categoria);
    if (dataInicio) data = data.filter((g) => g.dataGasto >= dataInicio);
    if (dataFim) data = data.filter((g) => g.dataGasto <= dataFim);

    const total = data.reduce((acc, cur) => acc + cur.valor, 0);
    res.json({ total, itens: data.sort((a, b) => (b.dataGasto || "").localeCompare(a.dataGasto || "")) });
});

app.post("/api/gastos", (req, res) => {
    const db = readDb();
    const gasto = {
        id: uid("gasto"),
        descricao: req.body.descricao || "",
        categoria: req.body.categoria || "outros",
        valor: Math.abs(toNumber(req.body.valor)),
        fornecedor: req.body.fornecedor || "",
        formaPagamento: req.body.formaPagamento || "nao informado",
        dataGasto: normalizeDate(req.body.dataGasto),
        observacao: req.body.observacao || "",
    };

    if (!gasto.descricao || !gasto.valor) {
        return res.status(400).json({ error: "Descricao e valor sao obrigatorios" });
    }

    db.gastos.push(gasto);
    const mov = addCashMovement(db, {
        tipo: "saida",
        descricao: gasto.descricao,
        categoria: gasto.categoria,
        valor: gasto.valor,
        dataMovimentacao: gasto.dataGasto,
        formaPagamento: gasto.formaPagamento,
        origem: "gasto manual",
        referenciaId: gasto.id,
        observacao: gasto.observacao,
    });

    writeDb(db);
    res.status(201).json({ gasto, movimentacao: mov });
});

app.put("/api/gastos/:id", (req, res) => {
    const db = readDb();
    const idx = db.gastos.findIndex((g) => g.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: "Gasto nao encontrado" });

    const original = db.gastos[idx];
    db.gastos[idx] = {
        ...db.gastos[idx],
        ...req.body,
        valor: req.body.valor !== undefined ? Math.abs(toNumber(req.body.valor)) : db.gastos[idx].valor,
        dataGasto: req.body.dataGasto !== undefined ? normalizeDate(req.body.dataGasto) : db.gastos[idx].dataGasto,
    };

    const cash = findCashByRef(db, "gasto manual", original.id, "saida");
    if (cash) {
        cash.descricao = db.gastos[idx].descricao;
        cash.categoria = db.gastos[idx].categoria;
        cash.valor = db.gastos[idx].valor;
        cash.dataMovimentacao = db.gastos[idx].dataGasto;
        cash.formaPagamento = db.gastos[idx].formaPagamento;
        cash.observacao = db.gastos[idx].observacao;
    }

    writeDb(db);
    res.json(db.gastos[idx]);
});

app.delete("/api/gastos/:id", (req, res) => {
    const db = readDb();
    const idx = db.gastos.findIndex((g) => g.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: "Gasto nao encontrado" });
    const gasto = db.gastos[idx];
    db.gastos.splice(idx, 1);
    removeCashByRef(db, "gasto manual", gasto.id, "saida");
    writeDb(db);
    res.status(204).end();
});

app.get("/api/materiais", (req, res) => {
    const db = readDb();
    const { categoria, busca } = req.query;
    let data = [...db.materiais];

    if (categoria) data = data.filter((m) => m.categoria === categoria);
    if (busca) {
        const q = String(busca).toLowerCase();
        data = data.filter((m) => [m.nome, m.categoria, m.fornecedor, m.observacao].join(" ").toLowerCase().includes(q));
    }

    res.json(data.sort((a, b) => compareAlphabetic(a.nome, b.nome)));
});

app.post("/api/materiais", (req, res) => {
    const db = readDb();
    const material = {
        id: uid("mat"),
        nome: req.body.nome || "",
        categoria: req.body.categoria || "outro",
        custoUnitario: toNumber(req.body.custoUnitario),
        quantidade: toNumber(req.body.quantidade),
        unidadeMedida: req.body.unidadeMedida || "un",
        fornecedor: req.body.fornecedor || "",
        observacao: req.body.observacao || "",
        dataCadastro: normalizeDate(req.body.dataCadastro),
    };

    if (!material.nome) {
        return res.status(400).json({ error: "Nome do material e obrigatorio" });
    }

    db.materiais.push(material);

    if (toNumber(req.body.valorCompraInicial) > 0) {
        addCashMovement(db, {
            tipo: "saida",
            descricao: `Compra de material: ${material.nome}`,
            categoria: "compra de material",
            valor: toNumber(req.body.valorCompraInicial),
            dataMovimentacao: material.dataCadastro,
            formaPagamento: req.body.formaPagamento || "nao informado",
            origem: "compra de material",
            referenciaId: material.id,
            observacao: req.body.observacao || "",
        });
    }

    writeDb(db);
    res.status(201).json(material);
});

app.put("/api/materiais/:id", (req, res) => {
    const db = readDb();
    const idx = db.materiais.findIndex((m) => m.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: "Material nao encontrado" });

    db.materiais[idx] = {
        ...db.materiais[idx],
        ...req.body,
        custoUnitario: req.body.custoUnitario !== undefined ? toNumber(req.body.custoUnitario) : db.materiais[idx].custoUnitario,
        quantidade: req.body.quantidade !== undefined ? toNumber(req.body.quantidade) : db.materiais[idx].quantidade,
    };

    writeDb(db);
    res.json(db.materiais[idx]);
});

app.delete("/api/materiais/:id", (req, res) => {
    const db = readDb();
    const idx = db.materiais.findIndex((m) => m.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: "Material nao encontrado" });
    db.materiais.splice(idx, 1);
    writeDb(db);
    res.status(204).end();
});

app.post("/api/materiais/:id/compra", (req, res) => {
    const db = readDb();
    const material = db.materiais.find((m) => m.id === req.params.id);
    if (!material) return res.status(404).json({ error: "Material nao encontrado" });

    const valor = Math.abs(toNumber(req.body.valor));
    const quantidade = Math.abs(toNumber(req.body.quantidade));
    if (!valor || !quantidade) {
        return res.status(400).json({ error: "Valor e quantidade sao obrigatorios" });
    }

    material.quantidade = toNumber(material.quantidade) + quantidade;
    if (req.body.custoUnitario) material.custoUnitario = toNumber(req.body.custoUnitario);

    const mov = addCashMovement(db, {
        tipo: "saida",
        descricao: `Compra de material: ${material.nome}`,
        categoria: "compra de material",
        valor,
        dataMovimentacao: normalizeDate(req.body.dataCompra),
        formaPagamento: req.body.formaPagamento || "nao informado",
        origem: "compra de material",
        referenciaId: material.id,
        observacao: req.body.observacao || "",
    });

    writeDb(db);
    res.json({ material, movimentacao: mov });
});

app.get("/api/materiais-encomendados", (req, res) => {
    const db = readDb();
    const { status, dataInicio, dataFim, busca } = req.query;
    let data = [...db.materiaisEncomendados];

    if (status) data = data.filter((m) => m.status === status);
    if (dataInicio) data = data.filter((m) => m.prazoEntrega >= dataInicio);
    if (dataFim) data = data.filter((m) => m.prazoEntrega <= dataFim);
    if (busca) {
        const q = String(busca).toLowerCase();
        data = data.filter((m) => [m.nome, m.descricao, m.fornecedor, m.observacao].join(" ").toLowerCase().includes(q));
    }

    res.json(data.sort((a, b) => compareAlphabetic(a.nome, b.nome)));
});

app.post("/api/materiais-encomendados", (req, res) => {
    const db = readDb();
    const item = {
        id: uid("encomenda"),
        nome: req.body.nome || "",
        descricao: req.body.descricao || "",
        valor: Math.abs(toNumber(req.body.valor)),
        fornecedor: req.body.fornecedor || "",
        linkLoja: req.body.linkLoja || "",
        dataCompra: normalizeDate(req.body.dataCompra),
        prazoEntrega: normalizeDate(req.body.prazoEntrega),
        status: req.body.status || "aguardando envio",
        alertaAtivo: false,
        observacao: req.body.observacao || "",
    };

    if (!item.nome || !item.valor || !req.body.prazoEntrega) {
        return res.status(400).json({ error: "Nome, valor e prazo de entrega sao obrigatorios" });
    }

    db.materiaisEncomendados.push(item);

    const { materialsEncomendados } = recalculateMaterialOrderStatuses(db.materiaisEncomendados);
    db.materiaisEncomendados = materialsEncomendados;

    const mov = addCashMovement(db, {
        tipo: "saida",
        descricao: `Material encomendado: ${item.nome}`,
        categoria: "compra de material",
        valor: item.valor,
        dataMovimentacao: item.dataCompra,
        formaPagamento: req.body.formaPagamento || "nao informado",
        origem: "material encomendado",
        referenciaId: item.id,
        observacao: item.observacao,
    });

    writeDb(db);
    res.status(201).json({ item, movimentacao: mov });
});

app.put("/api/materiais-encomendados/:id", (req, res) => {
    const db = readDb();
    const idx = db.materiaisEncomendados.findIndex((m) => m.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: "Material encomendado nao encontrado" });

    const original = db.materiaisEncomendados[idx];
    db.materiaisEncomendados[idx] = {
        ...db.materiaisEncomendados[idx],
        ...req.body,
        valor: req.body.valor !== undefined ? Math.abs(toNumber(req.body.valor)) : db.materiaisEncomendados[idx].valor,
        prazoEntrega:
            req.body.prazoEntrega !== undefined
                ? normalizeDate(req.body.prazoEntrega)
                : db.materiaisEncomendados[idx].prazoEntrega,
    };

    const { materialsEncomendados } = recalculateMaterialOrderStatuses(db.materiaisEncomendados);
    db.materiaisEncomendados = materialsEncomendados;

    const cash = findCashByRef(db, "material encomendado", original.id, "saida");
    if (cash) {
        const next = db.materiaisEncomendados[idx];
        cash.descricao = `Material encomendado: ${next.nome}`;
        cash.valor = next.valor;
        cash.dataMovimentacao = next.dataCompra;
        cash.observacao = next.observacao;
    }

    writeDb(db);
    res.json(db.materiaisEncomendados[idx]);
});

app.post("/api/materiais-encomendados/:id/entregue", (req, res) => {
    const db = readDb();
    const item = db.materiaisEncomendados.find((m) => m.id === req.params.id);
    if (!item) return res.status(404).json({ error: "Material encomendado nao encontrado" });

    item.status = "entregue";
    item.alertaAtivo = false;
    item.dataEntregaReal = normalizeDate(req.body.dataEntregaReal);

    if (req.body.adicionarAoEstoque) {
        const quantidade = Math.max(1, toNumber(req.body.quantidade || 1));
        const materialExistente = db.materiais.find(
            (m) => m.nome.toLowerCase() === String(item.nome || "").toLowerCase()
        );

        if (materialExistente) {
            materialExistente.quantidade = toNumber(materialExistente.quantidade) + quantidade;
            if (req.body.custoUnitario) {
                materialExistente.custoUnitario = toNumber(req.body.custoUnitario);
            }
            if (req.body.fornecedor) {
                materialExistente.fornecedor = req.body.fornecedor;
            }
        } else {
            db.materiais.push({
                id: uid("mat"),
                nome: item.nome,
                categoria: req.body.categoria || "outro",
                custoUnitario: toNumber(req.body.custoUnitario || 0),
                quantidade,
                unidadeMedida: req.body.unidadeMedida || "un",
                fornecedor: req.body.fornecedor || item.fornecedor || "",
                observacao: req.body.observacaoEstoque || "Criado a partir de material encomendado entregue",
                dataCadastro: normalizeDate(req.body.dataEntregaReal || todayISO()),
            });
        }
    }

    writeDb(db);
    res.json(item);
});

app.delete("/api/materiais-encomendados/:id", (req, res) => {
    const db = readDb();
    const idx = db.materiaisEncomendados.findIndex((m) => m.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: "Material encomendado nao encontrado" });
    const item = db.materiaisEncomendados[idx];
    db.materiaisEncomendados.splice(idx, 1);
    removeCashByRef(db, "material encomendado", item.id, "saida");
    writeDb(db);
    res.status(204).end();
});

app.get("/api/alertas", (req, res) => {
    const db = readDb();
    res.json(buildAlerts(db.materiaisEncomendados));
});

app.get("/api/export", (req, res) => {
    const db = readDb();
    res.json({
        exportedAt: new Date().toISOString(),
        data: db,
    });
});

app.post("/api/import", (req, res) => {
    const payload = req.body?.data;
    if (!payload || typeof payload !== "object") {
        return res.status(400).json({ error: "Payload invalido para importacao" });
    }

    const db = {
        ...initialDb,
        ...payload,
    };

    if (!Array.isArray(db.produtos) || !Array.isArray(db.encomendasClientes) || !Array.isArray(db.caixa) || !Array.isArray(db.gastos) || !Array.isArray(db.materiais) || !Array.isArray(db.materiaisEncomendados)) {
        return res.status(400).json({ error: "Estrutura de dados invalida" });
    }

    const { materialsEncomendados } = recalculateMaterialOrderStatuses(db.materiaisEncomendados);
    db.materiaisEncomendados = materialsEncomendados;

    writeDb(db);
    res.json({ ok: true });
});

app.get("/", (req, res) => {
    res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, () => {
    console.log(`Servidor Gestor Tati Encantos rodando em http://localhost:${PORT}`);
});

