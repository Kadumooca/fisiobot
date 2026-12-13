const pool = require('./db');
async function inicializarBanco() {
  await pool.query(`CREATE TABLE IF NOT EXISTS clientes_cache (telefone TEXT PRIMARY KEY, dados JSONB, criado_em TIMESTAMP DEFAULT NOW(), atualizado_em TIMESTAMP DEFAULT NOW())`);
  await pool.query(`CREATE TABLE IF NOT EXISTS leads (id SERIAL PRIMARY KEY, telefone TEXT, nome TEXT, especialidade TEXT, status TEXT DEFAULT 'lead', etapa_encerramento TEXT, tentativas_reativacao INTEGER DEFAULT 0, criado_em TIMESTAMP DEFAULT NOW(), atualizado_em TIMESTAMP DEFAULT NOW(), agendou_em TIMESTAMP, ultima_mensagem_em TIMESTAMP DEFAULT NOW())`);
  await pool.query(`CREATE TABLE IF NOT EXISTS conversas (id SERIAL PRIMARY KEY, telefone TEXT, etapa TEXT, status TEXT DEFAULT 'ativa', transferido_humano BOOLEAN DEFAULT FALSE, agendou BOOLEAN DEFAULT FALSE, criado_em TIMESTAMP DEFAULT NOW(), atualizado_em TIMESTAMP DEFAULT NOW(), encerrado_em TIMESTAMP)`);
  await pool.query(`ALTER TABLE leads ADD COLUMN IF NOT EXISTS tentativas_reativacao INTEGER DEFAULT 0`);
  await pool.query(`ALTER TABLE leads ADD COLUMN IF NOT EXISTS ultima_mensagem_em TIMESTAMP DEFAULT NOW()`);
  await pool.query(`ALTER TABLE leads ADD COLUMN IF NOT EXISTS agendou_em TIMESTAMP`);
  await pool.query(`ALTER TABLE leads ADD COLUMN IF NOT EXISTS etapa_encerramento TEXT`);
  await pool.query(`ALTER TABLE leads ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'lead'`);
  await pool.query(`ALTER TABLE leads ADD COLUMN IF NOT EXISTS criado_em TIMESTAMP DEFAULT NOW()`);
  await pool.query(`ALTER TABLE leads ADD COLUMN IF NOT EXISTS atualizado_em TIMESTAMP DEFAULT NOW()`);
  await pool.query(`ALTER TABLE conversas ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'ativa'`);
  await pool.query(`ALTER TABLE conversas ADD COLUMN IF NOT EXISTS transferido_humano BOOLEAN DEFAULT FALSE`);
  await pool.query(`ALTER TABLE conversas ADD COLUMN IF NOT EXISTS agendou BOOLEAN DEFAULT FALSE`);
  await pool.query(`ALTER TABLE conversas ADD COLUMN IF NOT EXISTS encerrado_em TIMESTAMP`);
  await pool.query(`ALTER TABLE conversas ADD COLUMN IF NOT EXISTS etapa TEXT`);
  await pool.query(`ALTER TABLE conversas ADD COLUMN IF NOT EXISTS criado_em TIMESTAMP DEFAULT NOW()`);
  await pool.query(`ALTER TABLE conversas ADD COLUMN IF NOT EXISTS atualizado_em TIMESTAMP DEFAULT NOW()`);
  // Origem do lead (Google Ads, Meta Ads, site...) e resultado dos casos que
  // foram pra recepção (ver detectarOrigem e marcarResultadoRecepcao).
  await pool.query(`ALTER TABLE conversas ADD COLUMN IF NOT EXISTS origem TEXT`);
  await pool.query(`ALTER TABLE conversas ADD COLUMN IF NOT EXISTS resultado_humano TEXT`);
  await pool.query(`ALTER TABLE leads ADD COLUMN IF NOT EXISTS origem TEXT`);
}

inicializarBanco().catch(console.error);

async function buscarClientePorTelefone(telefone) {
  try {
    const res = await pool.query('SELECT dados FROM clientes_cache WHERE telefone = $1', [telefone]);
    return res.rows[0]?.dados || null;
  } catch (err) {
    console.error('Erro buscarClientePorTelefone:', err.message);
    return null;
  }
}

async function salvarClientePorTelefone(telefone, dados) {
  try {
    await pool.query(
      `INSERT INTO clientes_cache (telefone, dados, atualizado_em) VALUES ($1, $2, NOW())
       ON CONFLICT (telefone) DO UPDATE SET dados = $2, atualizado_em = NOW()`,
      [telefone, JSON.stringify(dados)]
    );
  } catch (err) {
    console.error('Erro salvarClientePorTelefone:', err.message);
  }
}

// Origem do lead, reconhecida pela mensagem inicial. Cada anúncio/botão abre o
// WhatsApp com um texto pré-preenchido diferente — é isso que liga o relatório
// às campanhas. Os padrões são comparados em minúsculas e SEM acento. Pra
// cadastrar uma origem nova, é só incluir uma linha aqui (e usar o mesmo texto
// na mensagem pré-preenchida do anúncio).
const ORIGENS_LEAD = [
  // Google Ads: mensagem pré-preenchida do anúncio OU rastro de clique do Google
  // na URL que o botão do site manda junto (variável {HREF} do Join.chat):
  // gclid/gbraid/wbraid são os IDs de clique do Google Ads.
  { origem: 'google_ads', padroes: [
    'vim pelo google', 'vim do google', 'anuncio do google',
    'gclid=', 'gbraid=', 'wbraid=', 'utm_source=google',
    '[ref: google]', // marca curta fixa usada nos botões das páginas de destino dos anúncios
  ]},
  // Meta: mensagem pré-preenchida do anúncio de conversa OU rastro de clique
  // do Facebook/Instagram na URL do site (fbclid / utm_source).
  { origem: 'meta_ads', padroes: [
    'vim pelo instagram', 'vim pelo facebook', 'vim do instagram', 'vim do facebook',
    'anuncio do instagram', 'anuncio do facebook',
    'fbclid=', 'utm_source=facebook', 'utm_source=instagram', 'utm_source=meta',
    '[ref: meta]',
  ]},
  // Texto padrão do botão de WhatsApp do site (o mesmo de FRASES_ATIVACAO no
  // index.js), sem nenhum rastro de anúncio: visita direta/orgânica no site.
  { origem: 'site_botao', padroes: ['ola clinica lituania, gostaria de mais informacoes', 'gostaria de mais informacoes sobre a terapia'] },
];

function semAcento(texto) {
  return String(texto || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function detectarOrigem(texto) {
  const t = semAcento(texto);
  if (!t) return null;
  const achada = ORIGENS_LEAD.find(o => o.padroes.some(p => t.includes(p)));
  return achada ? achada.origem : null;
}

async function registrarLead(telefone, nome, especialidade) {
  try {
    const existe = await pool.query('SELECT id FROM leads WHERE telefone = $1', [telefone]);
    if (existe.rows.length === 0) {
      await pool.query(
        `INSERT INTO leads (telefone, nome, especialidade, status, ultima_mensagem_em, origem)
         VALUES ($1, $2, $3, 'lead', NOW(),
           (SELECT origem FROM conversas
            WHERE telefone = $1 AND origem IS NOT NULL AND criado_em > NOW() - INTERVAL '7 days'
            ORDER BY criado_em DESC LIMIT 1))`,
        [telefone, nome || 'Desconhecido', especialidade]
      );
    } else {
      await pool.query(
        `UPDATE leads SET especialidade = $2, atualizado_em = NOW(), ultima_mensagem_em = NOW() WHERE telefone = $1`,
        [telefone, especialidade]
      );
    }
    await registrarConversa(telefone);
  } catch (err) {
    console.error('Erro registrarLead:', err.message);
  }
}

async function registrarConversa(telefone, texto = null) {
  try {
    // A origem só é reconhecida em mensagens que batem com algum padrão de
    // ORIGENS_LEAD; as demais ficam sem origem (aparecem como "não identificada").
    const origem = detectarOrigem(texto);
    const existe = await pool.query(
      `SELECT id FROM conversas WHERE telefone = $1 AND DATE(criado_em) = CURRENT_DATE`, [telefone]
    );
    if (existe.rows.length === 0) {
      await pool.query(`INSERT INTO conversas (telefone, status, origem) VALUES ($1, 'ativa', $2)`, [telefone, origem]);
    } else {
      await pool.query(
        `UPDATE conversas SET atualizado_em = NOW(), origem = COALESCE(origem, $2)
         WHERE telefone = $1 AND DATE(criado_em) = CURRENT_DATE`,
        [telefone, origem]
      );
    }
  } catch (err) {
    console.error('Erro registrarConversa:', err.message);
  }
}

async function marcarAgendou(telefone) {
  try {
    await pool.query(
      `UPDATE leads SET status = 'agendou', agendou_em = NOW(), atualizado_em = NOW() WHERE telefone = $1`,
      [telefone]
    );
    await pool.query(
      `UPDATE conversas SET agendou = TRUE, status = 'encerrada', encerrado_em = NOW(), atualizado_em = NOW()
       WHERE telefone = $1 AND status = 'ativa'`,
      [telefone]
    );
  } catch (err) {
    console.error('Erro marcarAgendou:', err.message);
  }
}

async function marcarTransferidoHumano(telefone) {
  try {
    await pool.query(
      `UPDATE conversas SET transferido_humano = TRUE, status = 'humano', atualizado_em = NOW()
       WHERE telefone = $1 AND status = 'ativa'`,
      [telefone]
    );
    await pool.query(
      `UPDATE leads SET status = 'humano', atualizado_em = NOW() WHERE telefone = $1`,
      [telefone]
    );
  } catch (err) {
    console.error('Erro marcarTransferidoHumano:', err.message);
  }
}

// Quando a recepção escreve algo como "agendado"/"marcado" pra um paciente que o
// bot transferiu, registra que esse caso PROVAVELMENTE terminou em agendamento.
// É uma estimativa por palavra-chave (o bot não vê o Fisiosoft da recepção) —
// serve pra ter ordem de grandeza no relatório, não contagem exata. Não mexe em
// atualizado_em de propósito, pra não distorcer o "conversas ativas".
async function marcarResultadoRecepcao(telefone) {
  try {
    await pool.query(
      `UPDATE conversas SET resultado_humano = 'agendou'
       WHERE resultado_humano IS NULL
       AND id = (
         SELECT id FROM conversas
         WHERE telefone = $1 AND transferido_humano = TRUE AND criado_em > NOW() - INTERVAL '7 days'
         ORDER BY criado_em DESC LIMIT 1
       )`,
      [telefone]
    );
  } catch (err) {
    console.error('Erro marcarResultadoRecepcao:', err.message);
  }
}

async function marcarEncerrado(telefone) {
  try {
    await pool.query(
      `UPDATE conversas SET status = 'encerrada', encerrado_em = NOW(), atualizado_em = NOW()
       WHERE telefone = $1 AND status = 'ativa'`,
      [telefone]
    );
  } catch (err) {
    console.error('Erro marcarEncerrado:', err.message);
  }
}

async function marcarNaoReativar(telefone) {
  try {
    await pool.query(
      `UPDATE leads SET status = 'nao_reativar', atualizado_em = NOW() WHERE telefone = $1`,
      [telefone]
    );
  } catch (err) {
    console.error('Erro marcarNaoReativar:', err.message);
  }
}

// Ativa o mecanismo que já existia em marcarRespondeuRemarketing mas nunca era
// disparado: sem isso, o remarketing seguia tentativa 1 → 2 → 3 no cronograma
// fixo mesmo quando o lead não respondia nada à tentativa anterior. Ao marcar
// status='remarketing' logo após o envio, buscarLeadsParaReativar (que só
// busca status IN ('lead','respondeu')) para de considerar esse lead — só
// volta a receber remarketing se responder algo (o que já reativa o status
// via marcarRespondeuRemarketing, existente).
async function marcarRemarketingEnviado(telefone) {
  try {
    await pool.query(
      `UPDATE leads SET status = 'remarketing', atualizado_em = NOW() WHERE telefone = $1`,
      [telefone]
    );
  } catch (err) {
    console.error('Erro marcarRemarketingEnviado:', err.message);
  }
}

async function marcarRespondeuRemarketing(telefone) {
  try {
    await pool.query(
      `UPDATE leads SET status = 'respondeu', tentativas_reativacao = 0, ultima_mensagem_em = NOW(), atualizado_em = NOW()
       WHERE telefone = $1 AND status = 'remarketing'`,
      [telefone]
    );
    await pool.query(`UPDATE leads SET ultima_mensagem_em = NOW() WHERE telefone = $1`, [telefone]);
  } catch (err) {
    console.error('Erro marcarRespondeuRemarketing:', err.message);
  }
}

async function buscarLeadsParaReativar() {
  try {
    const resultado = [];
    // Dia 3: primeira tentativa de reativação
    const r1 = await pool.query(`
      SELECT telefone, nome, especialidade, tentativas_reativacao FROM leads
      WHERE status IN ('lead', 'respondeu')
      AND status NOT IN ('nao_reativar', 'humano', 'agendou')
      AND tentativas_reativacao = 0
      AND ultima_mensagem_em < NOW() - INTERVAL '3 days'
      AND ultima_mensagem_em > NOW() - INTERVAL '4 days'
    `);
    r1.rows.forEach(r => resultado.push({ ...r, tentativa: 1 }));

    // Dia 6: segunda tentativa de reativação
    const r2 = await pool.query(`
      SELECT telefone, nome, especialidade, tentativas_reativacao FROM leads
      WHERE status IN ('lead', 'respondeu')
      AND status NOT IN ('nao_reativar', 'humano', 'agendou')
      AND tentativas_reativacao = 1
      AND ultima_mensagem_em < NOW() - INTERVAL '6 days'
      AND ultima_mensagem_em > NOW() - INTERVAL '7 days'
    `);
    r2.rows.forEach(r => resultado.push({ ...r, tentativa: 2 }));

    // Dia 9: terceira e última tentativa — depois disso, para definitivamente
    const r3 = await pool.query(`
      SELECT telefone, nome, especialidade, tentativas_reativacao FROM leads
      WHERE status IN ('lead', 'respondeu')
      AND status NOT IN ('nao_reativar', 'humano', 'agendou')
      AND tentativas_reativacao = 2
      AND ultima_mensagem_em < NOW() - INTERVAL '9 days'
      AND ultima_mensagem_em > NOW() - INTERVAL '10 days'
    `);
    r3.rows.forEach(r => resultado.push({ ...r, tentativa: 3 }));

    return resultado;
  } catch (err) {
    console.error('Erro buscarLeadsParaReativar:', err.message);
    return [];
  }
}

async function incrementarTentativaReativacao(telefone) {
  try {
    await pool.query(
      `UPDATE leads SET tentativas_reativacao = tentativas_reativacao + 1, atualizado_em = NOW() WHERE telefone = $1`,
      [telefone]
    );
  } catch (err) {
    console.error('Erro incrementarTentativaReativacao:', err.message);
  }
}

async function buscarEstatisticas(dias = 30) {
  try {
    const total = await pool.query(`SELECT COUNT(*) FROM conversas WHERE criado_em > NOW() - ($1 || ' days')::interval`, [dias]);
    // Antes contava TODAS as conversas que nunca foram encerradas, acumulado desde
    // o início (a maioria dos leads some sem agendar, então nunca era encerrada).
    // Agora só conta conversas abertas com atividade nas últimas 24 horas.
    const ativas = await pool.query(`
      SELECT COUNT(*) FROM conversas
      WHERE status = 'ativa' AND atualizado_em > NOW() - INTERVAL '24 hours'
    `);
    const agendamentos = await pool.query(`SELECT COUNT(*) FROM conversas WHERE agendou = TRUE AND criado_em > NOW() - ($1 || ' days')::interval`, [dias]);
    const humanos = await pool.query(`SELECT COUNT(*) FROM conversas WHERE transferido_humano = TRUE AND criado_em > NOW() - ($1 || ' days')::interval`, [dias]);
    const leads = await pool.query(`SELECT COUNT(*) FROM leads WHERE status = 'lead' AND criado_em > NOW() - ($1 || ' days')::interval`, [dias]);
    // "Não respondidos" = leads ainda em aberto (sem agendamento, sem recepção humana e
    // sem remarketing enviado) que ficaram em silêncio há mais de 2 horas. Antes não
    // havia limite de data: somava leads de qualquer época. Agora respeita o período.
    const naoRespondidos = await pool.query(`
      SELECT COUNT(DISTINCT telefone) FROM leads
      WHERE status IN ('lead', 'respondeu')
      AND ultima_mensagem_em < NOW() - INTERVAL '2 hours'
      AND ultima_mensagem_em > NOW() - ($1 || ' days')::interval
    `, [dias]);
    // Antes travado em 7 dias fixos — agora acompanha o mesmo período
    // selecionado no dashboard (7/30/90 dias), pra dar visão de tendência
    // real em vez de só uma semana isolada.
    const porDia = await pool.query(`
      SELECT DATE(criado_em) as dia, COUNT(*) as total
      FROM conversas WHERE criado_em > NOW() - ($1 || ' days')::interval
      GROUP BY DATE(criado_em) ORDER BY dia ASC
    `, [dias]);
    const porEspecialidade = await pool.query(`
      SELECT especialidade, COUNT(*) as total FROM leads
      WHERE criado_em > NOW() - ($1 || ' days')::interval
      GROUP BY especialidade ORDER BY total DESC
    `, [dias]);
    // O DISTINCT ON (telefone) exige ORDER BY telefone primeiro, então antes a lista
    // saía em ordem de número de telefone (e sem limite de data, trazendo leads de
    // 100+ dias). Agora a consulta de dentro só elimina duplicados e a de fora ordena
    // do mais recente para o mais antigo, limitada aos últimos 14 dias.
    const leadsNaoConvertidos = await pool.query(`
      SELECT * FROM (
        SELECT DISTINCT ON (telefone) telefone, nome, especialidade, ultima_mensagem_em, tentativas_reativacao
        FROM leads
        WHERE status IN ('lead', 'respondeu')
        AND ultima_mensagem_em < NOW() - INTERVAL '1 hour'
        AND ultima_mensagem_em > NOW() - INTERVAL '14 days'
        ORDER BY telefone, ultima_mensagem_em DESC
      ) t
      ORDER BY ultima_mensagem_em DESC
      LIMIT 20
    `);

    // Conversão "de verdade": entre os leads NOVOS do período (quem chegou até a
    // escolha de especialidade pela primeira vez), quantos agendaram. Antes a
    // taxa dividia agendamentos pelo total de CONVERSAS, que inclui dúvidas
    // soltas, propostas de parceiros, currículos etc. — por isso parecia ~5%.
    const leadsNovos = await pool.query(`SELECT COUNT(*) FROM leads WHERE criado_em > NOW() - ($1 || ' days')::interval`, [dias]);
    const leadsNovosAgendaram = await pool.query(`SELECT COUNT(*) FROM leads WHERE agendou_em IS NOT NULL AND criado_em > NOW() - ($1 || ' days')::interval`, [dias]);
    // Dos casos que o bot transferiu pra recepção, quantos provavelmente
    // viraram agendamento (ver marcarResultadoRecepcao).
    const humanosAgendaram = await pool.query(`SELECT COUNT(*) FROM conversas WHERE transferido_humano = TRUE AND resultado_humano = 'agendou' AND criado_em > NOW() - ($1 || ' days')::interval`, [dias]);
    const porOrigem = await pool.query(`
      SELECT COALESCE(origem, 'nao_identificada') AS origem,
             COUNT(*) AS leads,
             SUM(CASE WHEN agendou_em IS NOT NULL THEN 1 ELSE 0 END) AS agendaram
      FROM leads WHERE criado_em > NOW() - ($1 || ' days')::interval
      GROUP BY COALESCE(origem, 'nao_identificada') ORDER BY leads DESC
    `, [dias]);

    return {
      dias,
      leadsNovos: parseInt(leadsNovos.rows[0].count),
      leadsNovosAgendaram: parseInt(leadsNovosAgendaram.rows[0].count),
      humanosAgendaram: parseInt(humanosAgendaram.rows[0].count),
      porOrigem: porOrigem.rows.map(r => ({ origem: r.origem, leads: parseInt(r.leads), agendaram: parseInt(r.agendaram) })),
      total: parseInt(total.rows[0].count),
      ativas: parseInt(ativas.rows[0].count),
      agendamentos: parseInt(agendamentos.rows[0].count),
      humanos: parseInt(humanos.rows[0].count),
      leads: parseInt(leads.rows[0].count),
      naoRespondidos: parseInt(naoRespondidos.rows[0].count),
      porDia: porDia.rows,
      porEspecialidade: porEspecialidade.rows,
      leadsNaoConvertidos: leadsNaoConvertidos.rows,
    };
  } catch (err) {
    console.error('Erro buscarEstatisticas:', err.message);
    return null;
  }
}

module.exports = {
  buscarClientePorTelefone,
  salvarClientePorTelefone,
  registrarLead,
  registrarConversa,
  marcarAgendou,
  marcarTransferidoHumano,
  marcarResultadoRecepcao,
  marcarEncerrado,
  marcarNaoReativar,
  marcarRespondeuRemarketing,
  marcarRemarketingEnviado,
  buscarLeadsParaReativar,
  incrementarTentativaReativacao,
  buscarEstatisticas,
  detectarOrigem,
};
