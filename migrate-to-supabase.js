/* migrate-to-supabase.js
   Migra os dados do db.json local para o Supabase.
   Rode uma vez: node migrate-to-supabase.js
*/

const { createClient } = require('@supabase/supabase-js');
const fs = require('fs');
const path = require('path');

const SUPABASE_URL = 'https://achnoqhkeprdyzroyptb.supabase.co';
const SUPABASE_KEY = 'sb_publishable_e1KIOgnoG0ynM1NwTfXrDw_wBlxtU54';

const sb = createClient(SUPABASE_URL, SUPABASE_KEY);

const dbPath = path.join(__dirname, 'data', 'db.json');

async function migrate() {
  if (!fs.existsSync(dbPath)) {
    console.log('Arquivo data/db.json nao encontrado.');
    return;
  }

  const raw = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
  console.log('Migrando dados para Supabase...\n');

  // Produtos
  if (raw.produtos && raw.produtos.length) {
    const { error } = await sb.from('produtos').insert(raw.produtos);
    if (error) console.error('Erro produtos:', error.message);
    else console.log(`  ✓ ${raw.produtos.length} produtos migrados`);
  } else {
    console.log('  - Nenhum produto para migrar');
  }

  // Encomendas de clientes
  if (raw.encomendasClientes && raw.encomendasClientes.length) {
    const encomendas = raw.encomendasClientes.map(({ pagamentos, ...enc }) => enc);
    const { error } = await sb.from('encomendas_clientes').insert(encomendas);
    if (error) console.error('Erro encomendas:', error.message);
    else console.log(`  ✓ ${encomendas.length} encomendas migradas`);

    // Pagamentos embutidos
    const allPag = [];
    for (const enc of raw.encomendasClientes) {
      if (Array.isArray(enc.pagamentos)) {
        for (const pag of enc.pagamentos) {
          allPag.push({ ...pag, encomendaId: enc.id });
        }
      }
    }
    if (allPag.length) {
      const { error: pagErr } = await sb.from('pagamentos_encomenda').insert(allPag);
      if (pagErr) console.error('Erro pagamentos:', pagErr.message);
      else console.log(`  ✓ ${allPag.length} pagamentos migrados`);
    }
  } else {
    console.log('  - Nenhuma encomenda para migrar');
  }

  // Caixa
  if (raw.caixa && raw.caixa.length) {
    const { error } = await sb.from('caixa').insert(raw.caixa);
    if (error) console.error('Erro caixa:', error.message);
    else console.log(`  ✓ ${raw.caixa.length} movimentacoes do caixa migradas`);
  } else {
    console.log('  - Nenhuma movimentacao de caixa para migrar');
  }

  // Gastos
  if (raw.gastos && raw.gastos.length) {
    const { error } = await sb.from('gastos').insert(raw.gastos);
    if (error) console.error('Erro gastos:', error.message);
    else console.log(`  ✓ ${raw.gastos.length} gastos migrados`);
  } else {
    console.log('  - Nenhum gasto para migrar');
  }

  // Materiais
  if (raw.materiais && raw.materiais.length) {
    const { error } = await sb.from('materiais').insert(raw.materiais);
    if (error) console.error('Erro materiais:', error.message);
    else console.log(`  ✓ ${raw.materiais.length} materiais migrados`);
  } else {
    console.log('  - Nenhum material para migrar');
  }

  // Materiais Encomendados
  if (raw.materiaisEncomendados && raw.materiaisEncomendados.length) {
    const { error } = await sb.from('materiais_encomendados').insert(raw.materiaisEncomendados);
    if (error) console.error('Erro materiais encomendados:', error.message);
    else console.log(`  ✓ ${raw.materiaisEncomendados.length} materiais encomendados migrados`);
  } else {
    console.log('  - Nenhum material encomendado para migrar');
  }

  console.log('\nMigracao concluida!');
}

migrate().catch(err => {
  console.error('Erro fatal:', err.message);
  process.exit(1);
});
