const { buscarEstatisticas } = require('../utils/clienteCache');

const EMAIL_DESTINO = 'eduardo@clinicalituania.com.br';

// Formata o tempo desde o último contato: minutos, horas ou dias.
// Antes só havia min/horas, então um lead de 100 dias aparecia como "2515h".
function formatarTempo(minutos) {
  if (minutos < 60) return `${minutos} min`;
  const horas = Math.round(minutos / 60);
  if (horas < 48) return `${horas}h`;
  return `${Math.round(horas / 24)} dias`;
}

// Mascara o telefone no e-mail (ex: 5511****0209) — o número completo
// continua disponível no dashboard.
function mascararTelefone(tel) {
  const t = String(tel || '').replace(/\D/g, '');
  if (t.length < 8) return t || '-';
  return `${t.slice(0, 4)}****${t.slice(-4)}`;
}

const ROTULOS_ORIGEM = {
  google_ads: 'Google Ads',
  meta_ads: 'Meta (Instagram/Facebook)',
  site_botao: 'Site, sem anúncio identificado',
  nao_identificada: 'Não identificada (orgânico / outros)',
};

function pct(parte, todo) {
  return todo > 0 ? Math.round((parte / todo) * 100) : 0;
}

async function enviarResumoDiario(tentativa = 1) {
  try {
    const stats = await buscarEstatisticas();
    if (!stats) return;

    const hoje = new Date().toLocaleDateString('pt-BR');
    // Conversão = leads novos que agendaram ÷ leads novos (e não ÷ conversas,
    // que incluem dúvidas soltas, parceiros, currículos etc.).
    const taxa = pct(stats.leadsNovosAgendaram, stats.leadsNovos);

    const origemHTML = (stats.porOrigem || []).map(o => `<tr>
        <td>${ROTULOS_ORIGEM[o.origem] || o.origem}</td>
        <td>${o.leads}</td>
        <td>${o.agendaram}</td>
        <td><b>${pct(o.agendaram, o.leads)}%</b></td>
      </tr>`).join('');

    const humanosSemConfirmacao = Math.max(0, stats.humanos - stats.humanosAgendaram);

    const espTop = stats.porEspecialidade.slice(0, 3)
      .map((e, i) => `<tr><td>${i+1}. ${e.especialidade || 'Outros'}</td><td><b>${e.total} leads</b></td></tr>`)
      .join('');

    const leadsHTML = stats.leadsNaoConvertidos.slice(0, 10).map(l => {
      const tempo = Math.round((Date.now() - new Date(l.ultima_mensagem_em)) / 1000 / 60);
      const tempoStr = formatarTempo(tempo);
      return `<tr>
        <td>${l.nome || 'Desconhecido'}</td>
        <td>${mascararTelefone(l.telefone)}</td>
        <td>${l.especialidade || '-'}</td>
        <td>${tempoStr} atrás</td>
        <td>${l.tentativas_reativacao}x</td>
      </tr>`;
    }).join('');

    const html = `
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <style>
    body { font-family: 'Segoe UI', sans-serif; background: #f0f2f5; margin: 0; padding: 20px; }
    .container { max-width: 600px; margin: 0 auto; background: white; border-radius: 12px; overflow: hidden; box-shadow: 0 2px 12px rgba(0,0,0,0.1); }
    .header { background: #075e54; color: white; padding: 24px 30px; }
    .header h1 { font-size: 20px; margin: 0; }
    .header p { margin: 4px 0 0; opacity: 0.8; font-size: 13px; }
    .body { padding: 24px 30px; }
    .cards { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 12px; margin-bottom: 24px; }
    .card { border-radius: 10px; padding: 16px; text-align: center; }
    .card .num { font-size: 32px; font-weight: 700; }
    .card .lbl { font-size: 12px; margin-top: 4px; }
    .card.verde { background: #e8f8f1; } .card.verde .num { color: #25d366; }
    .card.azul { background: #e8f4f8; } .card.azul .num { color: #075e54; }
    .card.laranja { background: #fef9e7; } .card.laranja .num { color: #f39c12; }
    .card.vermelho { background: #fdedec; } .card.vermelho .num { color: #e74c3c; }
    .card.roxo { background: #f5eef8; } .card.roxo .num { color: #9b59b6; }
    .card.cinza { background: #f2f3f4; } .card.cinza .num { color: #7f8c8d; }
    h3 { color: #555; font-size: 14px; margin: 20px 0 10px; border-bottom: 1px solid #eee; padding-bottom: 8px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th { background: #f8f9fa; padding: 8px 12px; text-align: left; color: #555; }
    td { padding: 8px 12px; border-bottom: 1px solid #f0f0f0; }
    .footer { background: #f8f9fa; padding: 16px 30px; text-align: center; font-size: 12px; color: #999; }
    .btn { display: inline-block; margin-top: 12px; padding: 10px 24px; background: #075e54; color: white; border-radius: 8px; text-decoration: none; font-size: 13px; }
  </style>
</head>
<body>
<div class="container">
  <div class="header">
    <h1>🏥 Clínica Lituânia — Relatório FisioBot</h1>
    <p>${hoje} — Resumo diário automático</p>
  </div>
  <div class="body">
    <div class="cards">
      <div class="card azul">
        <div class="num">${stats.total}</div>
        <div class="lbl">Conversas (30 dias)</div>
      </div>
      <div class="card azul">
        <div class="num">${stats.leadsNovos}</div>
        <div class="lbl">Leads novos</div>
      </div>
      <div class="card verde">
        <div class="num">${stats.leadsNovosAgendaram}</div>
        <div class="lbl">Leads que agendaram</div>
      </div>
      <div class="card laranja">
        <div class="num">${taxa}%</div>
        <div class="lbl">Conversão de leads</div>
      </div>
      <div class="card roxo">
        <div class="num">${stats.humanos}</div>
        <div class="lbl">Transferidos p/ recepção</div>
      </div>
      <div class="card vermelho">
        <div class="num">${stats.naoRespondidos}</div>
        <div class="lbl">Leads sem agendamento</div>
      </div>
    </div>

    <h3>📣 Origem dos leads (30 dias)</h3>
    <table>
      <thead><tr><th>Origem</th><th>Leads</th><th>Agendaram</th><th>Conversão</th></tr></thead>
      <tbody>${origemHTML || '<tr><td colspan="4" style="text-align:center;color:#999">Sem dados</td></tr>'}</tbody>
    </table>

    <h3>👥 Casos transferidos para a recepção (30 dias)</h3>
    <table>
      <tbody>
        <tr><td>Transferidos pelo bot</td><td><b>${stats.humanos}</b></td></tr>
        <tr><td>Com agendamento (provável)</td><td><b>${stats.humanosAgendaram}</b></td></tr>
        <tr><td>Sem confirmação de agendamento</td><td><b>${humanosSemConfirmacao}</b></td></tr>
      </tbody>
    </table>
    <p style="font-size:11px;color:#999;margin:6px 0 0">"Provável" = a recepção escreveu algo como "agendado" ou "marcado" na conversa. É uma estimativa, não vem da agenda.</p>

    <h3>🏥 Top especialidades</h3>
    <table>
      <thead><tr><th>Especialidade</th><th>Leads</th></tr></thead>
      <tbody>${espTop || '<tr><td colspan="2">Sem dados</td></tr>'}</tbody>
    </table>

    <h3>⚠️ Leads sem agendamento (últimos 14 dias)</h3>
    <table>
      <thead>
        <tr><th>Nome</th><th>Telefone</th><th>Especialidade</th><th>Último contato</th><th>Tentativas</th></tr>
      </thead>
      <tbody>${leadsHTML || '<tr><td colspan="5" style="text-align:center;color:#999">Nenhum lead pendente 🎉</td></tr>'}</tbody>
    </table>

    <div style="text-align:center;margin-top:20px">
      <a href="https://fisiobot-production.up.railway.app/dashboard" class="btn">🖥️ Ver dashboard completo</a>
    </div>
  </div>
  <div class="footer">
    Relatório gerado automaticamente pelo FisioBot • Clínica Lituânia<br>
    <span style="font-size:11px">Lead = pessoa que chegou à escolha de especialidade pela primeira vez. A origem só é identificada em leads que chegam depois da ativação do rastreamento e cuja mensagem inicial é a de um anúncio ou do botão do site.</span>
  </div>
</div>
</body>
</html>`;

    // Migrado de nodemailer/Gmail (SMTP) para a API HTTP da Resend em 26/11/2026.
    // Causa raiz do "Connection timeout" diário: plataformas de hospedagem como o
    // Railway costumam bloquear conexões SMTP de saída (portas 465/587) por
    // padrão, como proteção antispam — então a conexão nunca se estabelecia,
    // independente da senha configurada. A API da Resend usa HTTPS normal
    // (mesmo princípio das chamadas à Groq/Cerebras), sem depender de porta SMTP.
    // Sem domínio verificado na Resend, o remetente precisa ser
    // onboarding@resend.dev, e só é possível enviar para o e-mail da própria
    // conta Resend — suficiente aqui, já que o destino é o e-mail do Kadu.
    const resposta = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${process.env.RESEND_API_KEY}`,
      },
      body: JSON.stringify({
        from: 'FisioBot — Clínica Lituânia <onboarding@resend.dev>',
        to: [EMAIL_DESTINO],
        subject: `📊 Relatório FisioBot — ${hoje}`,
        html,
      }),
    });

    const data = await resposta.json();
    if (!resposta.ok) {
      throw new Error(data?.message || `Resend respondeu ${resposta.status}`);
    }

    console.log('Resumo diário enviado por email! (Resend id:', data.id, ')');
  } catch (err) {
    console.error(`Erro resumo diário (tentativa ${tentativa}):`, err.message);
    // Falha costuma ser passageira — tenta mais uma vez antes de
    // desistir de vez e perder o relatório do dia inteiro.
    if (tentativa < 2) {
      console.log('[RESUMO-DIARIO] Tentando novamente em 30s...');
      await new Promise(r => setTimeout(r, 30000));
      return enviarResumoDiario(tentativa + 1);
    }
  }
}

module.exports = { enviarResumoDiario };
