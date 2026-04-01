const money = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

const statusProdutoOpcoes = ["disponível", "vendido", "encomendado", "indisponível"];
const statusEntregaOpcoes = ["aguardando envio", "em transporte", "próximo de chegar", "entregue", "atrasado"];

const categoriasGastoPadrao = [
  "compra de material",
  "embalagem",
  "frete",
  "ferramenta",
  "custo operacional",
  "despesa geral",
  "outro gasto",
];

const categoriasMaterialPadrao = [
  "embalagem",
  "cola",
  "tinta",
  "fita",
  "papel",
  "tecido",
  "adereco",
  "plastico bolha",
  "papelao ondulado",
  "outro",
];

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function monthStartIso() {
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  return monthStart.toISOString().slice(0, 10);
}

const defaultDashboardFilter = {
  dataInicio: monthStartIso(),
  dataFim: todayIso(),
};

const state = {
  dashboard: null,
  caixa: { itens: [], saldoAtual: 0, totalEntradas: 0, totalSaidas: 0 },
  produtos: [],
  encomendasClientes: [],
  gastos: { itens: [], total: 0 },
  materiais: [],
  encomendados: [],
  alertas: [],
  filtros: {
    dashboard: { ...defaultDashboardFilter },
    caixa: { dataInicio: "", dataFim: "", tipo: "", categoria: "" },
    produtos: { busca: "", status: "", categoria: "" },
    encomendasClientes: { busca: "", status: "" },
    gastos: { dataInicio: "", dataFim: "", categoria: "" },
    materiais: { busca: "", categoria: "" },
    encomendados: { busca: "", status: "", dataInicio: "", dataFim: "" },
  },
};

function fmtMoney(value) {
  return money.format(Number(value || 0));
}

function escapeHtml(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function queryFromObject(obj) {
  const params = new URLSearchParams();
  Object.entries(obj || {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && String(v).trim() !== "") params.set(k, String(v));
  });
  const query = params.toString();
  return query ? `?${query}` : "";
}

function showToast(message, type = "success") {
  let container = document.getElementById("toast-container");
  if (!container) {
    container = document.createElement("div");
    container.id = "toast-container";
    document.body.appendChild(container);
  }

  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  container.appendChild(toast);

  requestAnimationFrame(() => {
    toast.classList.add("show");
  });

  setTimeout(() => {
    toast.classList.remove("show");
    setTimeout(() => toast.remove(), 220);
  }, 2600);
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });

  if (!response.ok) {
    const errBody = await response.json().catch(() => ({}));
    throw new Error(errBody.error || "Falha na requisicao");
  }

  if (response.status === 204) return null;
  return response.json();
}

async function refreshDashboard() {
  state.dashboard = await api(`/api/dashboard${queryFromObject(state.filtros.dashboard)}`);
  renderDashboard();
}

async function refreshCaixa() {
  state.caixa = await api(`/api/caixa${queryFromObject(state.filtros.caixa)}`);
  renderCaixa();
}

async function refreshProdutos() {
  state.produtos = await api(`/api/produtos${queryFromObject(state.filtros.produtos)}`);
  renderProdutos();
}

async function refreshEncomendasClientes() {
  state.encomendasClientes = await api(`/api/encomendas${queryFromObject(state.filtros.encomendasClientes)}`);
  renderEncomendasClientes();
}

async function refreshGastos() {
  state.gastos = await api(`/api/gastos${queryFromObject(state.filtros.gastos)}`);
  renderGastos();
}

async function refreshMateriais() {
  state.materiais = await api(`/api/materiais${queryFromObject(state.filtros.materiais)}`);
  renderMateriais();
}

async function refreshEncomendados() {
  state.encomendados = await api(`/api/materiais-encomendados${queryFromObject(state.filtros.encomendados)}`);
  renderEncomendados();
}

async function refreshAlertas() {
  state.alertas = await api("/api/alertas");
  renderAlertas();
}

async function refreshAll() {
  await Promise.all([
    refreshDashboard(),
    refreshCaixa(),
    refreshProdutos(),
    refreshEncomendasClientes(),
    refreshGastos(),
    refreshMateriais(),
    refreshEncomendados(),
    refreshAlertas(),
  ]);
}

function sectionHeader(title, description) {
  return `
    <div class="section-header">
      <div>
        <h2>${title}</h2>
        <p>${description}</p>
      </div>
    </div>
  `;
}

function unique(arr) {
  return [...new Set(arr.filter(Boolean))];
}

function sortAlphabetic(items, selector) {
  return [...items].sort((a, b) =>
    String(selector(a) || "").localeCompare(String(selector(b) || ""), "pt-BR", {
      sensitivity: "base",
    })
  );
}

function getMaterialDeliveryAlert(item) {
  if (!item || item.status === "entregue" || !item.prazoEntrega) return null;

  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);

  const prazo = new Date(item.prazoEntrega);
  prazo.setHours(0, 0, 0, 0);
  if (Number.isNaN(prazo.getTime())) return null;

  const diffDays = Math.ceil((prazo - hoje) / 86400000);
  if (diffDays < 0) {
    return {
      tipo: "atrasado",
      mensagem: `O material ${item.nome} esta atrasado`,
    };
  }

  if (diffDays > 5) return null;

  const mensagens = {
    5: `Faltam 5 dias para chegar: ${item.nome}`,
    4: `Faltam 4 dias para chegar: ${item.nome}`,
    3: `Faltam 3 dias para chegar: ${item.nome}`,
    2: `Faltam 2 dias para chegar: ${item.nome}`,
    1: `Falta 1 dia para chegar: ${item.nome}`,
    0: `Chega hoje: ${item.nome}`,
  };

  return {
    tipo: "prazo",
    mensagem: mensagens[diffDays] || `Entrega proxima: ${item.nome}`,
  };
}

function tableAction(label, action, id, className = "") {
  return `<button class="btn tiny ${className}" data-action="${action}" data-id="${id}">${label}</button>`;
}

function bindFilters(formId, sectionName, refreshFn, clearDefaults) {
  const form = document.getElementById(formId);
  if (!form) return;

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    state.filtros[sectionName] = Object.fromEntries(new FormData(form));
    await refreshFn();
  });

  const clearBtn = document.querySelector(`[data-clear='${sectionName}']`);
  if (clearBtn) {
    clearBtn.addEventListener("click", async () => {
      const nextFilters = { ...clearDefaults };

      Array.from(form.elements).forEach((field) => {
        if (!field.name) return;
        const nextValue = nextFilters[field.name] ?? "";
        field.value = nextValue;
      });

      state.filtros[sectionName] = nextFilters;
      await refreshFn();
    });
  }
}

function bindCreate(formId, endpoint, refreshFn) {
  const form = document.getElementById(formId);
  if (!form) return;

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await api(endpoint, { method: "POST", body: JSON.stringify(Object.fromEntries(new FormData(form))) });
      form.reset();
      await refreshFn();
      await refreshDashboard();
      await refreshAlertas();
    } catch (err) {
      alert(err.message);
    }
  });
}

function renderDashboard() {
  const d = state.dashboard;
  const el = document.getElementById("view-dashboard");
  if (!d) return;

  const cards = [
    ["Produtos Vendidos", d.quantidadeProdutosVendidos],
    ["Saidas do Mes", fmtMoney(d.saidasMes)],
    ["Entradas do Mes", fmtMoney(d.entradasMes)],
    ["Saldo Atual em Caixa", fmtMoney(d.saldoAtual)],
  ];

  el.innerHTML = `
    ${sectionHeader("Dashboard", "Visao geral da loja com resumo financeiro e operacional.")}

    <div class="panel dashboard-emphasis-panel">
      <h3>Filtro de período</h3>
      <form id="formFiltroDashboard" class="grid-form dashboard-form">
        <input type="date" name="dataInicio" value="${escapeHtml(state.filtros.dashboard.dataInicio)}" />
        <input type="date" name="dataFim" value="${escapeHtml(state.filtros.dashboard.dataFim)}" />
        <button class="btn" type="submit">Aplicar</button>
        <button class="btn ghost" type="button" data-clear="dashboard">Limpar</button>
      </form>
    </div>

    <div class="panel-grid dashboard-highlight-grid">
      <article class="panel dashboard-collapsible dashboard-highlight-card">
        <button class="panel-toggle" type="button" data-target="dash-vendas" aria-expanded="false">
          <span>Últimas vendas</span>
          <span class="panel-toggle-icon">▾</span>
        </button>
        <div id="dash-vendas" class="panel-content">
          <ul>${d.ultimasVendas.length ? d.ultimasVendas.map((v) => `<li>${escapeHtml(v.nome)} - ${fmtMoney(v.valorVenda)} ${v.dataVenda ? `(${v.dataVenda})` : ""}</li>`).join("") : "<li>Nenhuma venda registrada.</li>"}</ul>
        </div>
      </article>
      <article class="panel dashboard-collapsible dashboard-highlight-card">
        <button class="panel-toggle" type="button" data-target="dash-gastos" aria-expanded="false">
          <span>Últimos gastos</span>
          <span class="panel-toggle-icon">▾</span>
        </button>
        <div id="dash-gastos" class="panel-content">
          <ul>${d.ultimosGastos.length ? d.ultimosGastos.map((g) => `<li>${escapeHtml(g.descricao)} - ${fmtMoney(g.valor)} (${g.dataGasto || "-"})</li>`).join("") : "<li>Nenhum gasto registrado.</li>"}</ul>
        </div>
      </article>
      <article class="panel dashboard-collapsible dashboard-highlight-card">
        <button class="panel-toggle" type="button" data-target="dash-encomendados" aria-expanded="false">
          <span>Materiais encomendados</span>
          <span class="panel-toggle-icon">▾</span>
        </button>
        <div id="dash-encomendados" class="panel-content">
          <ul>${d.materiaisEncomendados.length ? d.materiaisEncomendados.map((m) => `<li>${escapeHtml(m.nome)} - ${m.prazoEntrega} <span class="badge status-${(m.status || "").replaceAll(" ", "-")}">${escapeHtml(m.status)}</span></li>`).join("") : "<li>Sem materiais encomendados.</li>"}</ul>
        </div>
      </article>
    </div>

    <div class="metrics-grid compact dashboard-metrics-grid">
      ${cards.map(([l, v]) => `<article class="metric-card dashboard-metric-card"><h3>${l}</h3><p>${v}</p></article>`).join("")}
    </div>
  `;

  bindFilters("formFiltroDashboard", "dashboard", refreshDashboard, { dataInicio: "", dataFim: "" });

  el.querySelectorAll(".panel-toggle").forEach((button) => {
    button.addEventListener("click", () => {
      const targetId = button.dataset.target;
      const content = el.querySelector(`#${targetId}`);
      if (!content) return;

      const isOpen = content.classList.contains("open");
      content.classList.toggle("open", !isOpen);
      button.setAttribute("aria-expanded", String(!isOpen));
    });
  });
}

function renderCaixa() {
  const c = state.caixa;
  const el = document.getElementById("view-caixa");
  if (!c) return;

  el.innerHTML = `
    ${sectionHeader("Caixa", "Controle completo do fluxo financeiro com filtros, edicao e exclusao.")}

    <div class="metrics-grid compact">
      <article class="metric-card"><h3>Saldo Atual</h3><p>${fmtMoney(c.saldoAtual)}</p></article>
      <article class="metric-card"><h3>Total Entradas</h3><p>${fmtMoney(c.totalEntradas)}</p></article>
      <article class="metric-card"><h3>Total Saidas</h3><p>${fmtMoney(c.totalSaidas)}</p></article>
    </div>

    <div class="panel">
      <h3>Filtros do caixa</h3>
      <form id="formFiltroCaixa" class="grid-form caixa-filter-form">
        <input type="date" name="dataInicio" value="${escapeHtml(state.filtros.caixa.dataInicio)}" />
        <input type="date" name="dataFim" value="${escapeHtml(state.filtros.caixa.dataFim)}" />
        <div class="row-actions">
          <button class="btn" type="submit">Aplicar</button>
          <button class="btn ghost" type="button" data-clear="caixa">Limpar</button>
        </div>
      </form>
    </div>

    <div class="panel">
      <h3>Movimentacao</h3>
      <form id="formCaixa" class="grid-form stack-form caixa-form">
        <select name="tipo" required>
          <option value="entrada">Entrada</option>
          <option value="saida">Saida</option>
        </select>
        <input name="valor" type="number" min="0" step="0.01" placeholder="Valor" required />
        <input name="descricao" placeholder="Descrição" required />
        <input name="dataMovimentacao" type="date" />
        <button class="btn" type="submit">Salvar</button>
      </form>
    </div>

    <div class="panel">
      <h3>Historico financeiro</h3>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Data</th><th>Tipo</th><th>Descrição</th><th>Categoria</th><th>Valor</th><th>Origem</th><th>Ações</th></tr></thead>
          <tbody>
            ${c.itens.map((m) => `<tr><td>${m.dataMovimentacao || "-"}</td><td><span class="badge ${m.tipo === "entrada" ? "ok" : "warn"}">${m.tipo}</span></td><td>${escapeHtml(m.descricao)}</td><td>${escapeHtml(m.categoria)}</td><td>${fmtMoney(m.valor)}</td><td>${escapeHtml(m.origem || "-")}</td><td>${tableAction("Editar", "edit-caixa", m.id)} ${tableAction("Excluir", "delete-caixa", m.id, "danger")}</td></tr>`).join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;

  bindFilters("formFiltroCaixa", "caixa", refreshCaixa, { dataInicio: "", dataFim: "" });

  const formCaixa = document.getElementById("formCaixa");
  formCaixa.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const formData = Object.fromEntries(new FormData(formCaixa));
      const payload = {
        tipo: formData.tipo,
        valor: formData.valor,
        descricao: formData.descricao,
        dataMovimentacao: formData.dataMovimentacao,
        origem: "manual",
      };

      await api("/api/caixa", { method: "POST", body: JSON.stringify(payload) });
      formCaixa.reset();
      formCaixa.querySelector("select[name='tipo']").value = "entrada";
      await refreshAll();
    } catch (err) {
      alert(err.message);
    }
  });

  el.querySelectorAll("[data-action='edit-caixa']").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const item = c.itens.find((x) => x.id === btn.dataset.id);
      if (!item) return;
      const descricao = prompt("Descrição", item.descricao || "");
      if (descricao === null) return;
      const valor = prompt("Valor", String(item.valor || "0"));
      if (valor === null) return;
      try {
        await api(`/api/caixa/${item.id}`, { method: "PUT", body: JSON.stringify({ descricao, valor }) });
        await refreshAll();
      } catch (err) {
        alert(err.message);
      }
    });
  });

  el.querySelectorAll("[data-action='delete-caixa']").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("Excluir movimentacao financeira?")) return;
      try {
        await api(`/api/caixa/${btn.dataset.id}`, { method: "DELETE" });
        await refreshAll();
      } catch (err) {
        alert(err.message);
      }
    });
  });
}

function renderProdutos() {
  const el = document.getElementById("view-produtos");
  const produtosOrdenados = sortAlphabetic(state.produtos, (p) => p.nome);
  const categorias = unique([...produtosOrdenados.map((p) => p.categoria)]);

  el.innerHTML = `
    ${sectionHeader("Produtos", "Cadastro e venda com entrada automatica no caixa.")}

    <div class="panel products-emphasis-panel">
      <h3>Filtros de produtos</h3>
      <form id="formFiltroProdutos" class="grid-form products-form">
        <input name="busca" placeholder="Buscar" value="${escapeHtml(state.filtros.produtos.busca)}" />
        <select name="status"><option value="">Todos os status</option>${statusProdutoOpcoes.map((s) => `<option value="${s}" ${state.filtros.produtos.status === s ? "selected" : ""}>${s}</option>`).join("")}</select>
        <select name="categoria"><option value="">Todas categorias</option>${categorias.map((c) => `<option value="${escapeHtml(c)}" ${state.filtros.produtos.categoria === c ? "selected" : ""}>${escapeHtml(c)}</option>`).join("")}</select>
        <button class="btn" type="submit">Aplicar</button>
        <button class="btn ghost" type="button" data-clear="produtos">Limpar</button>
      </form>
    </div>

    <div class="panel products-emphasis-panel">
      <h3>Novo produto</h3>
      <form id="formProduto" class="grid-form products-form">
        <input name="nome" placeholder="Produto" required />
        <input name="categoria" placeholder="Categoria" />
        <input name="valorVenda" type="number" min="0" step="0.01" placeholder="Valor da venda" required />
        <input name="quantidadeEstoque" type="number" min="0" step="1" placeholder="Estoque" />
        <select name="status" aria-label="Status" title="Status">
          ${statusProdutoOpcoes.map((s) => `<option value="${s}" ${s === "disponível" ? "selected" : ""}>${s}</option>`).join("")}
        </select>
        <button class="btn" type="submit">Salvar</button>
      </form>
    </div>

    <div class="panel">
      <h3>Lista de produtos</h3>
      <div class="table-wrap"><table class="products-table">
        <thead><tr><th>Nome</th><th>Categoria</th><th>Status</th><th>Estoque</th><th>Venda</th><th>Custo</th><th>Margem</th><th>Ações</th></tr></thead>
        <tbody>
          ${produtosOrdenados.map((p) => {
            const margem = Number(p.valorVenda || 0) - Number(p.custoProducao || 0);
            return `<tr><td>${escapeHtml(p.nome)}</td><td>${escapeHtml(p.categoria || "-")}</td><td><span class="badge status-${(p.status || "").replaceAll(" ", "-")}">${escapeHtml(p.status)}</span></td><td>${p.quantidadeEstoque ?? 0}</td><td>${fmtMoney(p.valorVenda)}</td><td>${fmtMoney(p.custoProducao)}</td><td>${fmtMoney(margem)}</td><td class="products-actions">${tableAction("Vender", "sell-produto", p.id)} ${tableAction("Editar", "edit-produto", p.id)} ${tableAction("Excluir", "delete-produto", p.id, "danger")}</td></tr>`;
          }).join("")}
        </tbody>
      </table></div>
    </div>
  `;

  bindFilters("formFiltroProdutos", "produtos", refreshProdutos, { busca: "", status: "", categoria: "" });
  const formProduto = document.getElementById("formProduto");
  formProduto.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const formData = Object.fromEntries(new FormData(formProduto));
      const payload = {
        nome: formData.nome,
        categoria: formData.categoria,
        valorVenda: formData.valorVenda,
        quantidadeEstoque: formData.quantidadeEstoque,
        status: formData.status || "disponível",
      };

      await api("/api/produtos", { method: "POST", body: JSON.stringify(payload) });
      formProduto.reset();
      formProduto.querySelector("select[name='status']").value = "disponível";
      await refreshAll();
    } catch (err) {
      alert(err.message);
    }
  });

  el.querySelectorAll("[data-action='sell-produto']").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const produto = state.produtos.find((p) => p.id === btn.dataset.id);
      if (!produto) return;

      const quantidade = prompt("Quantidade que sera vendida", "1");
      if (quantidade === null) return;

      const quantidadeVendida = Math.max(1, Math.floor(Number(quantidade) || 0));
      if (!quantidadeVendida) {
        alert("Informe uma quantidade valida.");
        return;
      }

      const reduzirEstoque = confirm(`Deseja reduzir ${quantidadeVendida} unidade(s) do estoque? Estoque atual: ${produto.quantidadeEstoque ?? 0}`);
      const formaPagamento = prompt("Forma de pagamento", "nao informado");
      if (formaPagamento === null) return;
      try {
        const result = await api(`/api/produtos/${btn.dataset.id}/vender`, {
          method: "POST",
          body: JSON.stringify({ quantidade: quantidadeVendida, reduzirEstoque, formaPagamento }),
        });
        await refreshAll();
        showToast(`Venda registrada no caixa: ${fmtMoney(result.movimentacao?.valor || 0)}`);
      } catch (err) {
        alert(err.message);
      }
    });
  });

  el.querySelectorAll("[data-action='edit-produto']").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const produto = state.produtos.find((p) => p.id === btn.dataset.id);
      if (!produto) return;
      const nome = prompt("Nome", produto.nome || "");
      if (nome === null) return;
      const valorVenda = prompt("Valor venda", String(produto.valorVenda || "0"));
      if (valorVenda === null) return;
      const quantidadeEstoque = prompt("Quantidade estoque", String(produto.quantidadeEstoque || "0"));
      if (quantidadeEstoque === null) return;
      try {
        await api(`/api/produtos/${produto.id}`, { method: "PUT", body: JSON.stringify({ nome, valorVenda, quantidadeEstoque }) });
        await refreshAll();
      } catch (err) {
        alert(err.message);
      }
    });
  });

  el.querySelectorAll("[data-action='delete-produto']").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("Excluir produto?")) return;
      try {
        await api(`/api/produtos/${btn.dataset.id}`, { method: "DELETE" });
        await refreshAll();
      } catch (err) {
        alert(err.message);
      }
    });
  });
}

function renderEncomendasClientes() {
  const el = document.getElementById("view-encomendas-clientes");
  const encomendasOrdenadas = sortAlphabetic(state.encomendasClientes, (item) => item.cliente || item.descricao);
  const statusList = unique(encomendasOrdenadas.map((item) => item.status));

  el.innerHTML = `
    ${sectionHeader("Encomendas", "Cadastro de encomendas de clientes com valor total, pagamento parcial e entrega.")}

    <div class="panel orders-emphasis-panel">
      <h3>Filtros de encomendas</h3>
      <form id="formFiltroEncomendasClientes" class="grid-form orders-form">
        <input name="busca" placeholder="Buscar por cliente ou descrição" value="${escapeHtml(state.filtros.encomendasClientes.busca)}" />
        <select name="status">
          <option value="">Todos os status</option>
          ${statusList.map((status) => `<option value="${escapeHtml(status)}" ${state.filtros.encomendasClientes.status === status ? "selected" : ""}>${escapeHtml(status)}</option>`).join("")}
        </select>
        <button class="btn" type="submit">Aplicar</button>
        <button class="btn ghost" type="button" data-clear="encomendasClientes">Limpar</button>
      </form>
    </div>

    <div class="panel orders-emphasis-panel">
      <h3>Nova encomenda</h3>
      <form id="formEncomendaCliente" class="grid-form orders-form">
        <input name="cliente" placeholder="Nome do cliente" required />
        <input name="descricao" placeholder="Descrição da encomenda" required />
        <input name="valorTotal" type="number" min="0" step="0.01" placeholder="Valor total" required />
        <input name="valorPagoInicial" type="number" min="0" step="0.01" placeholder="Valor pago inicial (ex.: 30%)" />
        <input name="dataEncomenda" type="date" />
        <input name="formaPagamento" placeholder="Forma de pagamento inicial" />
        <input name="observacao" placeholder="Observação" />
        <button class="btn" type="submit">Salvar encomenda</button>
      </form>
    </div>

    <div class="panel orders-emphasis-panel">
      <h3>Lista de encomendas</h3>
      <div class="table-wrap"><table class="orders-table">
        <thead><tr><th>Cliente</th><th>Descrição</th><th>Valor total</th><th>Valor pago</th><th>Restante</th><th>Status</th><th>Entrega</th><th>Ações</th></tr></thead>
        <tbody>
          ${encomendasOrdenadas.map((item) => `<tr>
            <td>${escapeHtml(item.cliente || "-")}</td>
            <td>${escapeHtml(item.descricao)}</td>
            <td>${fmtMoney(item.valorTotal)}</td>
            <td>${fmtMoney(item.valorPago)}</td>
            <td>${fmtMoney(item.valorRestante)}</td>
            <td><span class="badge status-${(item.status || "").replaceAll(" ", "-")}">${escapeHtml(item.status)}</span></td>
            <td>${item.dataEntrega || "-"}</td>
            <td class="orders-actions">${tableAction("Adicionar valor pago", "pay-order", item.id)} ${tableAction("Entregue", "deliver-client-order", item.id)} ${tableAction("Editar", "edit-client-order", item.id)} ${tableAction("Excluir", "delete-client-order", item.id, "danger")}</td>
          </tr>`).join("")}
        </tbody>
      </table></div>
    </div>
  `;

  bindFilters("formFiltroEncomendasClientes", "encomendasClientes", refreshEncomendasClientes, { busca: "", status: "" });
  bindCreate("formEncomendaCliente", "/api/encomendas", refreshEncomendasClientes);

  el.querySelectorAll("[data-action='pay-order']").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const order = state.encomendasClientes.find((item) => item.id === btn.dataset.id);
      if (!order) return;
      const sugerido = order.valorRestante > 0 ? Number((order.valorTotal * 0.3).toFixed(2)) : 0;
      const valor = prompt("Adicionar valor pago", String(sugerido || order.valorRestante || 0));
      if (valor === null) return;
      const formaPagamento = prompt("Forma de pagamento", "nao informado");
      if (formaPagamento === null) return;
      try {
        await api(`/api/encomendas/${order.id}/pagamento`, {
          method: "POST",
          body: JSON.stringify({ valor, formaPagamento }),
        });
        await refreshAll();
      } catch (err) {
        alert(err.message);
      }
    });
  });

  el.querySelectorAll("[data-action='deliver-client-order']").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        await api(`/api/encomendas/${btn.dataset.id}/entregue`, {
          method: "POST",
          body: JSON.stringify({ dataEntrega: todayIso() }),
        });
        await refreshEncomendasClientes();
      } catch (err) {
        alert(err.message);
      }
    });
  });

  el.querySelectorAll("[data-action='edit-client-order']").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const order = state.encomendasClientes.find((item) => item.id === btn.dataset.id);
      if (!order) return;
      const cliente = prompt("Cliente", order.cliente || "");
      if (cliente === null) return;
      const descricao = prompt("Descrição", order.descricao || "");
      if (descricao === null) return;
      const valorTotal = prompt("Valor total", String(order.valorTotal || 0));
      if (valorTotal === null) return;
      try {
        await api(`/api/encomendas/${order.id}`, {
          method: "PUT",
          body: JSON.stringify({ cliente, descricao, valorTotal }),
        });
        await refreshEncomendasClientes();
      } catch (err) {
        alert(err.message);
      }
    });
  });

  el.querySelectorAll("[data-action='delete-client-order']").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("Excluir encomenda e os valores recebidos vinculados no caixa?")) return;
      try {
        await api(`/api/encomendas/${btn.dataset.id}`, { method: "DELETE" });
        await refreshAll();
      } catch (err) {
        alert(err.message);
      }
    });
  });
}

function renderGastos() {
  const el = document.getElementById("view-gastos");
  const categorias = unique([...categoriasGastoPadrao, ...state.gastos.itens.map((g) => g.categoria)]);

  el.innerHTML = `
    ${sectionHeader("Saidas / Gastos", "Gastos com vinculo automatico ao caixa.")}

    <div class="metrics-grid compact expenses-metrics-grid"><article class="metric-card expenses-metric-card"><h3>Total gasto (filtro)</h3><p>${fmtMoney(state.gastos.total)}</p></article></div>

    <div class="panel expenses-emphasis-panel">
      <h3>Filtros</h3>
      <form id="formFiltroGastos" class="grid-form expenses-form">
        <input type="date" name="dataInicio" value="${escapeHtml(state.filtros.gastos.dataInicio)}" />
        <input type="date" name="dataFim" value="${escapeHtml(state.filtros.gastos.dataFim)}" />
        <select name="categoria"><option value="">Todas categorias</option>${categorias.map((c) => `<option value="${escapeHtml(c)}" ${state.filtros.gastos.categoria === c ? "selected" : ""}>${escapeHtml(c)}</option>`).join("")}</select>
        <button class="btn" type="submit">Aplicar</button>
        <button class="btn ghost" type="button" data-clear="gastos">Limpar</button>
      </form>
    </div>

    <div class="panel expenses-emphasis-panel">
      <h3>Novo gasto</h3>
      <form id="formGasto" class="grid-form expenses-form">
        <input name="descricao" placeholder="Descrição" required />
        <select name="categoria">${categorias.map((c) => `<option value="${c}">${c}</option>`).join("")}</select>
        <input name="valor" type="number" min="0" step="0.01" placeholder="Valor" required />
        <input name="fornecedor" placeholder="Fornecedor" />
        <input name="formaPagamento" placeholder="Forma de pagamento" />
        <input name="dataGasto" type="date" />
        <input name="observacao" placeholder="Observação" />
        <button class="btn" type="submit">Salvar</button>
      </form>
    </div>

    <div class="panel expenses-emphasis-panel">
      <h3>Historico de gastos</h3>
      <div class="table-wrap"><table class="expenses-table">
        <thead><tr><th>Data</th><th>Descrição</th><th>Categoria</th><th>Fornecedor</th><th>Forma pagamento</th><th>Valor</th><th>Ações</th></tr></thead>
        <tbody>${state.gastos.itens.map((g) => `<tr><td>${g.dataGasto || "-"}</td><td>${escapeHtml(g.descricao)}</td><td>${escapeHtml(g.categoria || "-")}</td><td>${escapeHtml(g.fornecedor || "-")}</td><td>${escapeHtml(g.formaPagamento || "-")}</td><td>${fmtMoney(g.valor)}</td><td class="expenses-actions">${tableAction("Editar", "edit-gasto", g.id)} ${tableAction("Excluir", "delete-gasto", g.id, "danger")}</td></tr>`).join("")}</tbody>
      </table></div>
    </div>
  `;

  bindFilters("formFiltroGastos", "gastos", refreshGastos, { dataInicio: "", dataFim: "", categoria: "" });
  bindCreate("formGasto", "/api/gastos", refreshGastos);

  el.querySelectorAll("[data-action='edit-gasto']").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const gasto = state.gastos.itens.find((g) => g.id === btn.dataset.id);
      if (!gasto) return;
      const descricao = prompt("Descrição", gasto.descricao || "");
      if (descricao === null) return;
      const categoria = prompt("Categoria", gasto.categoria || "");
      if (categoria === null) return;
      const valor = prompt("Valor", String(gasto.valor || "0"));
      if (valor === null) return;
      try {
        await api(`/api/gastos/${gasto.id}`, { method: "PUT", body: JSON.stringify({ descricao, categoria, valor }) });
        await refreshAll();
      } catch (err) {
        alert(err.message);
      }
    });
  });

  el.querySelectorAll("[data-action='delete-gasto']").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("Excluir gasto e o lancamento vinculado no caixa?")) return;
      try {
        await api(`/api/gastos/${btn.dataset.id}`, { method: "DELETE" });
        await refreshAll();
      } catch (err) {
        alert(err.message);
      }
    });
  });
}

function renderMateriais() {
  const el = document.getElementById("view-materiais");
  const materiaisOrdenados = sortAlphabetic(state.materiais, (m) => m.nome);
  const categorias = unique([...categoriasMaterialPadrao, ...materiaisOrdenados.map((m) => m.categoria)]);

  el.innerHTML = `
    ${sectionHeader("Materiais", "Controle de estoque de materiais e compras de reposicao.")}

    <div class="panel">
      <h3>Filtros</h3>
      <form id="formFiltroMateriais" class="grid-form">
        <input name="busca" placeholder="Buscar" value="${escapeHtml(state.filtros.materiais.busca)}" />
        <select name="categoria"><option value="">Todas categorias</option>${categorias.map((c) => `<option value="${escapeHtml(c)}" ${state.filtros.materiais.categoria === c ? "selected" : ""}>${escapeHtml(c)}</option>`).join("")}</select>
        <button class="btn" type="submit">Aplicar</button>
        <button class="btn ghost" type="button" data-clear="materiais">Limpar</button>
      </form>
    </div>

    <div class="panel">
      <h3>Novo material</h3>
      <form id="formMaterial" class="grid-form">
        <input name="nome" placeholder="Nome" required />
        <select name="categoria">${categorias.map((c) => `<option value="${c}">${c}</option>`).join("")}</select>
        <input name="custoUnitario" type="number" min="0" step="0.01" placeholder="Custo unitario" />
        <input name="quantidade" type="number" min="0" step="1" placeholder="Quantidade" />
        <input name="unidadeMedida" placeholder="Unidade" value="un" />
        <input name="fornecedor" placeholder="Fornecedor" />
        <input name="observacao" placeholder="Observação" />
        <button class="btn" type="submit">Salvar</button>
      </form>
    </div>

    <div class="panel">
      <h3>Lista de materiais</h3>
      <div class="table-wrap"><table>
        <thead><tr><th>Nome</th><th>Categoria</th><th>Estoque</th><th>Custo Unitario</th><th>Fornecedor</th><th>Ações</th></tr></thead>
        <tbody>${materiaisOrdenados.map((m) => `<tr><td>${escapeHtml(m.nome)}</td><td>${escapeHtml(m.categoria || "-")}</td><td>${m.quantidade} ${escapeHtml(m.unidadeMedida || "")}</td><td>${fmtMoney(m.custoUnitario)}</td><td>${escapeHtml(m.fornecedor || "-")}</td><td>${tableAction("Compra", "buy-material", m.id)} ${tableAction("Editar", "edit-material", m.id)} ${tableAction("Excluir", "delete-material", m.id, "danger")}</td></tr>`).join("")}</tbody>
      </table></div>
    </div>
  `;

  bindFilters("formFiltroMateriais", "materiais", refreshMateriais, { busca: "", categoria: "" });
  bindCreate("formMaterial", "/api/materiais", refreshMateriais);

  el.querySelectorAll("[data-action='buy-material']").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const valor = prompt("Valor da compra");
      if (valor === null) return;
      const quantidade = prompt("Quantidade comprada");
      if (quantidade === null) return;
      const custoUnitario = prompt("Custo unitario (opcional)", "");
      try {
        await api(`/api/materiais/${btn.dataset.id}/compra`, { method: "POST", body: JSON.stringify({ valor, quantidade, custoUnitario }) });
        await refreshAll();
      } catch (err) {
        alert(err.message);
      }
    });
  });

  el.querySelectorAll("[data-action='edit-material']").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const item = state.materiais.find((m) => m.id === btn.dataset.id);
      if (!item) return;
      const nome = prompt("Nome", item.nome || "");
      if (nome === null) return;
      const categoria = prompt("Categoria", item.categoria || "");
      if (categoria === null) return;
      const quantidade = prompt("Quantidade", String(item.quantidade || "0"));
      if (quantidade === null) return;
      const custoUnitario = prompt("Custo unitario", String(item.custoUnitario || "0"));
      if (custoUnitario === null) return;
      try {
        await api(`/api/materiais/${item.id}`, { method: "PUT", body: JSON.stringify({ nome, categoria, quantidade, custoUnitario }) });
        await refreshAll();
      } catch (err) {
        alert(err.message);
      }
    });
  });

  el.querySelectorAll("[data-action='delete-material']").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("Excluir material?")) return;
      try {
        await api(`/api/materiais/${btn.dataset.id}`, { method: "DELETE" });
        await refreshAll();
      } catch (err) {
        alert(err.message);
      }
    });
  });
}

function renderEncomendados() {
  const el = document.getElementById("view-encomendados");
  const encomendadosOrdenados = sortAlphabetic(state.encomendados, (m) => m.nome);
  const alertasEncomendados = encomendadosOrdenados
    .map((item) => ({ item, alerta: getMaterialDeliveryAlert(item) }))
    .filter((entry) => entry.alerta);

  el.innerHTML = `
    ${sectionHeader("Materiais Encomendados", "Monitoramento de compras em entrega com alertas e recebimento em estoque.")}

    <div class="panel ordered-materials-emphasis-panel">
      <h3>Filtros</h3>
      <form id="formFiltroEncomendados" class="grid-form ordered-materials-form">
        <input name="busca" placeholder="Buscar" value="${escapeHtml(state.filtros.encomendados.busca)}" />
        <select name="status"><option value="">Todos os status</option>${statusEntregaOpcoes.map((s) => `<option value="${s}" ${state.filtros.encomendados.status === s ? "selected" : ""}>${s}</option>`).join("")}</select>
        <input type="date" name="dataInicio" value="${escapeHtml(state.filtros.encomendados.dataInicio)}" />
        <input type="date" name="dataFim" value="${escapeHtml(state.filtros.encomendados.dataFim)}" />
        <button class="btn" type="submit">Aplicar</button>
        <button class="btn ghost" type="button" data-clear="encomendados">Limpar</button>
      </form>
    </div>

    <div class="panel ordered-materials-emphasis-panel">
      <h3>Nova encomenda</h3>
      <form id="formEncomendado" class="grid-form ordered-materials-form">
        <input name="nome" placeholder="Nome" required />
        <input name="descricao" placeholder="Descrição" />
        <input name="valor" type="number" min="0" step="0.01" placeholder="Valor" required />
        <input name="fornecedor" placeholder="Fornecedor" />
        <input name="linkLoja" placeholder="Link da loja" />
        <input name="dataCompra" type="date" />
        <input name="prazoEntrega" type="date" required />
        <select name="status"><option value="aguardando envio">aguardando envio</option><option value="em transporte">em transporte</option><option value="próximo de chegar">próximo de chegar</option></select>
        <input name="observacao" placeholder="Observação" />
        <button class="btn" type="submit">Salvar</button>
      </form>
    </div>

    <div class="panel ordered-materials-emphasis-panel">
      <h3>Alertas de entrega</h3>
      <ul class="alert-list ordered-materials-alert-list">
        ${alertasEncomendados.length
          ? alertasEncomendados
              .map(({ alerta }) => `<li class="${alerta.tipo === "atrasado" ? "late" : "soon"}">${escapeHtml(alerta.mensagem)}</li>`)
              .join("")
          : "<li>Sem alertas ativos para materiais encomendados.</li>"}
      </ul>
    </div>

    <div class="panel ordered-materials-emphasis-panel">
      <h3>Lista</h3>
      <div class="table-wrap"><table class="ordered-materials-table">
        <thead><tr><th>Material</th><th>Valor</th><th>Data compra</th><th>Prazo</th><th>Status</th><th>Alerta hoje</th><th>Link</th><th>Ações</th></tr></thead>
        <tbody>${encomendadosOrdenados.map((m) => {
          const alerta = getMaterialDeliveryAlert(m);
          return `<tr class="${m.status === "atrasado" ? "late" : m.status === "próximo de chegar" ? "soon" : ""}"><td>${escapeHtml(m.nome)}</td><td>${fmtMoney(m.valor)}</td><td>${m.dataCompra || "-"}</td><td>${m.prazoEntrega}</td><td><span class="badge status-${(m.status || "").replaceAll(" ", "-")}">${escapeHtml(m.status)}</span></td><td>${alerta ? `<span class="inline-alert ${alerta.tipo === "atrasado" ? "late" : "soon"}">${escapeHtml(alerta.mensagem)}</span>` : "-"}</td><td>${m.linkLoja ? `<a href="${escapeHtml(m.linkLoja)}" target="_blank" rel="noopener noreferrer">abrir</a>` : "-"}</td><td class="ordered-materials-actions">${tableAction("Entregue", "deliver-order", m.id)} ${tableAction("Editar", "edit-order", m.id)} ${tableAction("Excluir", "delete-order", m.id, "danger")}</td></tr>`;
        }).join("")}</tbody>
      </table></div>
    </div>
  `;

  bindFilters("formFiltroEncomendados", "encomendados", refreshEncomendados, { busca: "", status: "", dataInicio: "", dataFim: "" });
  bindCreate("formEncomendado", "/api/materiais-encomendados", refreshEncomendados);

  el.querySelectorAll("[data-action='deliver-order']").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const adicionarAoEstoque = confirm("Adicionar no estoque de materiais?");
      const payload = { dataEntregaReal: new Date().toISOString().slice(0, 10), adicionarAoEstoque };
      if (adicionarAoEstoque) {
        payload.quantidade = prompt("Quantidade", "1") || "1";
        payload.categoria = prompt("Categoria", "outro") || "outro";
        payload.unidadeMedida = prompt("Unidade", "un") || "un";
        payload.custoUnitario = prompt("Custo unitario", "0") || "0";
      }
      try {
        await api(`/api/materiais-encomendados/${btn.dataset.id}/entregue`, { method: "POST", body: JSON.stringify(payload) });
        await refreshAll();
      } catch (err) {
        alert(err.message);
      }
    });
  });

  el.querySelectorAll("[data-action='edit-order']").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const item = state.encomendados.find((x) => x.id === btn.dataset.id);
      if (!item) return;
      const nome = prompt("Nome", item.nome || "");
      if (nome === null) return;
      const valor = prompt("Valor", String(item.valor || "0"));
      if (valor === null) return;
      const prazoEntrega = prompt("Prazo entrega (AAAA-MM-DD)", item.prazoEntrega || "");
      if (prazoEntrega === null) return;
      const status = prompt("Status", item.status || "aguardando envio");
      if (status === null) return;
      try {
        await api(`/api/materiais-encomendados/${item.id}`, { method: "PUT", body: JSON.stringify({ nome, valor, prazoEntrega, status }) });
        await refreshAll();
      } catch (err) {
        alert(err.message);
      }
    });
  });

  el.querySelectorAll("[data-action='delete-order']").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("Excluir material encomendado e saida financeira vinculada?")) return;
      try {
        await api(`/api/materiais-encomendados/${btn.dataset.id}`, { method: "DELETE" });
        await refreshAll();
      } catch (err) {
        alert(err.message);
      }
    });
  });
}

function renderAlertas() {
  const el = document.getElementById("view-alertas");
  const prazo = state.alertas.filter((a) => a.tipo === "prazo");
  const atraso = state.alertas.filter((a) => a.tipo === "atrasado");

  el.innerHTML = `
    ${sectionHeader("Alertas", "Painel de alertas com backup e restauracao de dados.")}

    <div class="metrics-grid compact">
      <article class="metric-card"><h3>Total Alertas</h3><p>${state.alertas.length}</p></article>
      <article class="metric-card"><h3>Proximos de chegar</h3><p>${prazo.length}</p></article>
      <article class="metric-card"><h3>Atrasados</h3><p>${atraso.length}</p></article>
    </div>

    <div class="panel-grid">
      <article class="panel"><h3>Alertas de prazo</h3><ul class="alert-list">${prazo.length ? prazo.map((a) => `<li class="soon">${escapeHtml(a.mensagem)}</li>`).join("") : "<li>Sem alertas de prazo.</li>"}</ul></article>
      <article class="panel"><h3>Alertas de atraso</h3><ul class="alert-list">${atraso.length ? atraso.map((a) => `<li class="late">${escapeHtml(a.mensagem)}</li>`).join("") : "<li>Sem materiais atrasados.</li>"}</ul></article>
      <article class="panel">
        <h3>Backup</h3>
        <p>Exporte os dados atuais ou importe um backup JSON.</p>
        <div class="row-actions">
          <button id="btnExportar" class="btn">Exportar JSON</button>
          <button id="btnImportar" class="btn ghost">Importar JSON</button>
          <input id="inputImportar" class="hidden-input" type="file" accept="application/json" />
        </div>
      </article>
    </div>
  `;

  document.getElementById("btnExportar").addEventListener("click", async () => {
    try {
      const payload = await api("/api/export");
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `backup-gestor-tati-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      alert(err.message);
    }
  });

  const input = document.getElementById("inputImportar");
  document.getElementById("btnImportar").addEventListener("click", () => input.click());

  input.addEventListener("change", async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const payload = JSON.parse(await file.text());
      await api("/api/import", { method: "POST", body: JSON.stringify(payload) });
      await refreshAll();
      alert("Backup importado com sucesso.");
    } catch (err) {
      alert(`Falha na importacao: ${err.message}`);
    } finally {
      input.value = "";
    }
  });
}

function setupTabs() {
  const nav = document.getElementById("tabsNav");
  nav.querySelectorAll(".tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      nav.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
      btn.classList.add("active");

      document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
      document.getElementById(`view-${btn.dataset.tab}`).classList.add("active");
    });
  });
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) {
    return;
  }

  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // Ignore registration failure silently; the app still works without install support.
    });
  });
}

setupTabs();
registerServiceWorker();
refreshAll().catch((err) => {
  alert(`Erro ao carregar dados: ${err.message}`);
});
