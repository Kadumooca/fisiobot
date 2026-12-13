const { getSessao, setSessao } = require('../utils/sessao');
const { enviarMensagem } = require('../services/whatsapp');
const fisiosoft = require('../services/fisiosoft');
const { consultarIA } = require('../services/ia');
const { validarCPF, limparCPF, validarCelular, limparCelular } = require('../utils/formatters');
const {
  buscarClientePorTelefone, salvarClientePorTelefone,
  registrarLead, registrarConversa, marcarAgendou,
  marcarRespondeuRemarketing, marcarNaoReativar, marcarTransferidoHumano
} = require('../utils/clienteCache');

const CONTATO_HUMANO = `📞 (11) 2268-3195\n💬 WhatsApp: (11) 98728-1427\n\nHorário: Segunda a Sexta, 7h às 20h`;
const ENDERECO = `📍 *Clínica Lituânia*\nRua Lituânia, 209 - Mooca\nCEP 03184-020 - São Paulo/SP\n📞 (11) 2268-3195`;

const MENU = `1️⃣ 📅 Ver horários disponíveis
2️⃣ 👤 Falar com a recepção
0️⃣ 🔚 Encerrar`;

const PALAVRAS_AGRADECIMENTO = [
  'obrigado', 'obrigada', 'brigado', 'brigada', 'valeu', 'thanks',
  'agradeço', 'agradeco', 'grato', 'grata', 'muito obrigado', 'muito obrigada'
];

const PALAVRAS_CONFIRMACAO = [
  'sim', 'ok', 'confirmado', 'marcado', 'pode', 'claro', 'certo',
  'ótimo', 'otimo', 'perfeito', 'combinado', 'tá bom', 'ta bom',
  'tudo bem', 'beleza', 'show', 'top', 'fechado'
];

const FRASES_NAO_REATIVAR = [
  'vou cancelar', 'preciso cancelar', 'quero cancelar', 'vou desmarcar',
  'preciso desmarcar', 'não posso ir', 'nao posso ir', 'não vou poder',
  'nao vou poder', 'vou remarcar', 'preciso remarcar', 'vou ligar depois',
  'ligo depois', 'entro em contato', 'quando puder eu ligo', 'depois eu volto',
  'depois eu chamo', 'vou pensar', 'deixa eu pensar', 'não preciso mais',
  'nao preciso mais', 'desisti', 'por enquanto não', 'por enquanto nao',
  'não quero mais', 'nao quero mais', 'outro momento', 'outra hora',
  'não tenho interesse', 'nao tenho interesse'
];

const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

// IMPORTANTE: IdAgenda/IdProfissional precisam bater com o Cadastro de Agenda
// e o Cadastro de Profissionais do Fisiosoft. Se um profissional for
// desativado/substituído lá, atualize aqui também — senão o agendamento
// passa pela busca de horários normalmente, mas quebra só na hora de gravar
// (erro "profissional desativado"), deixando o paciente sem agendamento real
// mesmo depois de confirmar (bug identificado em 19/10/2026).
const AGENDAS = {
  '1': { nome: 'Fisioterapia', periodos: [
    { label: '🌅 Manhã (7h às 11h)', agendaId: 1, procedimentoId: 5, idProfissional: 1, agendaNome: 'Fisioterapia - Manhã' },
    { label: '🌆 Tarde (15h às 18h)', agendaId: 29, procedimentoId: 5, idProfissional: 28, agendaNome: 'Fisioterapia - Tarde' },
  ]},
  '2': { nome: 'Hidroterapia', periodos: [
    { label: '🌅 Manhã (7h às 13h)', agendaId: 20, procedimentoId: 6, idProfissional: 19, agendaNome: 'Hidroterapia - Manhã' },
    { label: '🌆 Tarde (13h às 20h)', agendaId: 4, procedimentoId: 6, idProfissional: 2, agendaNome: 'Hidroterapia - Tarde' },
  ]},
  '3': { nome: 'Pilates', periodos: [
    { label: '🌅 Manhã - seg/qua/sex (7h às 12h)', agendaId: 33, procedimentoId: 57, idProfissional: 32, agendaNome: 'Pilates - Manhã (Gabryely)' },
    { label: '🌆 Tarde - seg/qua/qui (15h às 19h)', agendaId: 7, procedimentoId: 57, idProfissional: 6, agendaNome: 'Pilates - Tarde (Aldine)' },
    { label: '🌆 Tarde - ter/sex (15h às 19h)', agendaId: 30, procedimentoId: 57, idProfissional: 29, agendaNome: 'Pilates - Tarde (Deivid)' },
  ]},
  '4': { nome: 'RPG', periodos: [
    { label: '🌅 Quinta manhã (8h às 11h)', agendaId: 6, procedimentoId: 9, idProfissional: 7, agendaNome: 'RPG - Manhã quinta' },
    { label: '🌆 Tarde seg-quinta (15h às 19h)', agendaId: 6, procedimentoId: 9, idProfissional: 7, agendaNome: 'RPG - Tarde' },
  ]},
  '5': { nome: 'Acupuntura', periodos: [
    { label: '📋 Ver horários disponíveis', agendaId: 8, procedimentoId: 1, idProfissional: 8, agendaNome: 'Acupuntura' },
  ]},
  '6': { nome: 'Consulta Vascular', diasBusca: 30, periodos: [
    { label: '📋 Ver horários disponíveis', agendaId: 11, procedimentoId: 22, idProfissional: 9, agendaNome: 'Consulta Vascular' },
  ]},
};

function formatarData(date) {
  return `${String(date.getDate()).padStart(2,'0')}/${String(date.getMonth()+1).padStart(2,'0')}/${date.getFullYear()}`;
}

// Feriados nacionais fixos e móveis restantes de 2026
const FERIADOS = new Set([
  '07/09/2026', // Independência do Brasil
  '12/10/2026', // Nossa Senhora Aparecida
  '02/11/2026', // Finados
  '15/11/2026', // Proclamação da República
  '20/11/2026', // Consciência Negra
  '25/12/2026', // Natal
  '01/01/2027', // Ano Novo
]);

function ehFeriado(data) {
  return FERIADOS.has(formatarData(data));
}

// Agenda 7 = Pilates Tarde (Aldine): bloqueia horários 17h+ para masculino em seg/qua/qui
const AGENDA_ALDINE_TARDE = 7;
const DIAS_BLOQUEIO_MASCULINO = new Set([1, 3, 4]); // 1=segunda, 3=quarta, 4=quinta (Date.getDay())

function ehHorarioBloqueadoMasculino(agendaId, diaSemana, hora) {
  if (agendaId !== AGENDA_ALDINE_TARDE) return false;
  if (!DIAS_BLOQUEIO_MASCULINO.has(diaSemana)) return false;
  const horas = parseInt(hora.split(':')[0]);
  return horas >= 17;
}

// Como o sexo do paciente só é conhecido após o cadastro, revalida aqui se o horário
// escolhido (antes de sabermos o sexo) na verdade era restrito — ex: agenda Aldine
// bloqueada para masculino em determinados dias/horários.
function horarioBloqueadoParaCliente(agenda, horario, cliente) {
  const sexo = cliente?.Sexo;
  const masculino = typeof sexo === 'string' && sexo.toLowerCase().includes('masculino');
  if (!masculino) return false;
  const diaSemanaNum = DIAS_SEMANA.indexOf(horario.diaSemana);
  return ehHorarioBloqueadoMasculino(agenda.agendaId, diaSemanaNum, horario.hora);
}

async function buscarHorarios(agendaId, procedimentoId, diasBusca = 7) {
  const horarios = [];
  const hoje = new Date();
  for (let i = 1; i <= diasBusca && horarios.length < 10; i++) {
    const data = new Date(hoje);
    data.setDate(hoje.getDate() + i);
    if (data.getDay() === 0 || data.getDay() === 6) continue; // fim de semana
    if (ehFeriado(data)) continue; // feriado
    const dataStr = formatarData(data);
    const slots = await fisiosoft.buscarHorariosDisponiveis(agendaId, procedimentoId, dataStr);
    if (slots?.length) slots.forEach(hora => {
      horarios.push({ data: dataStr, diaSemana: DIAS_SEMANA[data.getDay()], hora, agendaId, procedimentoId });
    });
  }
  return horarios;
}

// O modelo às vezes gera as tags de controle com colchetes largos/CJK
// (【 】, U+3010/U+3011) em vez de colchetes ASCII normais ([ ]). Como toda
// a detecção de tags abaixo (.includes, regex) espera só ASCII, isso causava
// dois problemas: a tag vazava visível pro paciente (ex: "【REGIAO:geral】")
// E a ação correspondente (abrir menu, encerrar, oferecer agendamento)
// silenciosamente não disparava. Normaliza logo após receber a resposta,
// antes de qualquer checagem de tag.
function normalizarColchetes(texto) {
  return texto.replace(/【/g, '[').replace(/】/g, ']');
}

function limparIA(texto) {
  return texto
    .replace(/\[REGIAO\s*:\s*[^\]]*\]/gi, '')
    .replace(/\[OFERECER_AGENDAMENTO\]/gi, '')
    .replace(/\[ENCERRAR\]/gi, '')
    .replace(/\[ABRIR_MENU\]/gi, '')
    .trim();
}

function extrairRegiao(texto) {
  const m = texto.match(/\[REGIAO\s*:\s*([^\]]+)\]/i);
  return m ? m[1].toLowerCase().trim() : null;
}

function orientacaoRoupa(regiao) {
  if (!regiao) return '👕 Vista roupa leve e adequada para o tratamento.';
  const r = regiao.toLowerCase();
  if (r.includes('joelho') || r.includes('quadril')) return '👕 Venha de *bermuda ou shorts confortável*.';
  if (r.includes('ombro')) return '👕 Venha com *regata ou blusa de alça*.';
  if (r.includes('coluna')) return '👕 Venha com *roupa confortável* que permita movimentação.';
  if (r.includes('cotovelo') || r.includes('punho') || r.includes('mão')) return '👕 Venha com *manga curta ou camiseta*.';
  if (r.includes('tornozelo') || r.includes('pé')) return '👕 Venha de *bermuda ou calça que possa ser levantada*.';
  return '👕 Vista roupa leve e adequada para o tratamento.';
}

async function transferirParaRecepcao(telefone) {
  // Registra a transferência no banco (antes só a sessão mudava, então o
  // relatório mostrava sempre "Recepção humana 0" e o lead continuava
  // aparecendo como pendente).
  await marcarTransferidoHumano(telefone);
  await setSessao(telefone, { etapa: 'atendimento_humano' });
  await enviarMensagem(telefone, `Estamos transferindo seu contato para a recepção. Em breve um atendente dará continuidade ao seu atendimento! 😊`);
}

async function processarMensagem(telefone, mensagem) {
  try {
    return await processarMensagemInterna(telefone, mensagem);
  } catch (err) {
    // Rede de segurança: qualquer exceção não tratada em qualquer handler cai
    // aqui. Sem isso, uma falha silenciosa deixava o paciente sem resposta
    // nenhuma (nem erro, nem fallback) — o bot simplesmente "sumia".
    console.error(`[ERRO-FATAL] Falha ao processar mensagem de ${telefone}: ${err.message}`);
    console.error(err.stack);
    try {
      await enviarMensagem(telefone, `Desculpe, tive um problema técnico agora. 😕 Vou te transferir para a recepção pra continuar seu atendimento.`);
      return transferirParaRecepcao(telefone);
    } catch (err2) {
      console.error(`[ERRO-FATAL] Falha até no fallback de erro para ${telefone}: ${err2.message}`);
    }
  }
}

// O botão de WhatsApp dos sites (Join.chat) manda no fim da mensagem um trecho
// "[ref: URL-da-página]" com os parâmetros de campanha (gclid, utm...). Ele
// serve só pra identificar a origem do lead (registrarConversa lê a mensagem
// original) e é removido antes de a Lissa/fluxo verem o texto.
function removerReferenciaOrigem(mensagem) {
  return mensagem.replace(/\s*\[ref:[^\]]*\]/gi, '');
}

async function processarMensagemInterna(telefone, mensagem) {
  const texto = removerReferenciaOrigem(mensagem).trim();
  const textoLower = texto.toLowerCase();
  const sessao = await getSessao(telefone);

  await marcarRespondeuRemarketing(telefone);
  await registrarConversa(telefone, mensagem);

  if (FRASES_NAO_REATIVAR.some(f => textoLower.includes(f))) {
    await marcarNaoReativar(telefone);
  }

  if (textoLower === 'sair' || texto === '0') {
    await marcarNaoReativar(telefone);
    if (global.registrarEncerramentoBot) global.registrarEncerramentoBot(telefone);
    await setSessao(telefone, { etapa: 'encerrado' });
    return enviarMensagem(telefone, `Até logo! 😊 Quando precisar é só nos chamar.`);
  }

  switch (sessao.etapa) {
    case 'conversando_lissa':             return handleLissa(telefone, texto, sessao);
    case 'aguardando_resposta_lissa':     return handleRespostaLissa(telefone, texto, sessao);
    case 'aguardando_menu':               return handleMenu(telefone, texto, sessao);
    case 'aguardando_tipo_cliente':       return handleTipoCliente(telefone, texto, sessao);
    case 'aguardando_para_quem':          return handleParaQuem(telefone, texto, sessao);
    case 'aguardando_para_quem_final':    return handleParaQuemFinal(telefone, texto, sessao);
    case 'aguardando_cpf':                return handleCPF(telefone, texto, sessao);
    case 'aguardando_cpf_novo':           return handleCPFNovo(telefone, texto, sessao);
    case 'aguardando_sexo_novo':          return handleSexoNovo(telefone, texto, sessao);
    case 'aguardando_nome_novo':          return handleNomeNovo(telefone, texto, sessao);
    case 'aguardando_celular_novo':       return handleCelularNovo(telefone, texto, sessao);
    case 'aguardando_cpf_terceiro':       return handleCPFTerceiro(telefone, texto, sessao);
    case 'aguardando_nome_terceiro':      return handleNomeTerceiro(telefone, texto, sessao);
    case 'aguardando_celular_terceiro':   return handleCelularTerceiro(telefone, texto, sessao);
    case 'aguardando_especialidade':      return handleEspecialidade(telefone, texto, sessao);
    case 'aguardando_periodo':            return handlePeriodo(telefone, texto, sessao);
    case 'aguardando_sexo_agendamento':   return handleSexoAgendamento(telefone, texto, sessao);
    case 'aguardando_horario':            return handleHorario(telefone, texto, sessao);
    case 'aguardando_confirmacao':        return handleConfirmacao(telefone, texto, sessao);
    case 'aguardando_cancelamento':       return handleCancelamento(telefone, texto, sessao);
    case 'aguardando_confirmacao_cancel': return handleConfirmacaoCancel(telefone, texto, sessao);
  }

  if (PALAVRAS_AGRADECIMENTO.some(p => textoLower === p || textoLower.includes(p))) {
    await marcarNaoReativar(telefone);
    await setSessao(telefone, { etapa: 'encerrado' });
    return enviarMensagem(telefone, `De nada! 😊 Foi um prazer te atender.\n\nEsperamos te ver em breve na *Clínica Lituânia*!\n\nQuando precisar, é só nos chamar. 👋`);
  }

  return handleLissa(telefone, texto, sessao);
}

// Janela dentro da qual uma segunda falha da IA é considerada "a mesma questão
// técnica" e escalona direto pra recepção, em vez de repetir o mesmo pedido de
// "pode repetir?" que só vai falhar de novo (ex: limite diário de tokens da Groq,
// que pode levar dezenas de minutos pra liberar).
const JANELA_FALHA_IA = 5 * 60 * 1000; // 5 minutos

async function handleFalhaIA(telefone, sessao, campoEtapaBase) {
  const agora = Date.now();
  const falhouRecentemente = sessao.iaFalhouEm && (agora - sessao.iaFalhouEm) < JANELA_FALHA_IA;

  if (falhouRecentemente) {
    console.log(`[IA-ESCALONADO] ${telefone} - segunda falha da IA em menos de 5min, transferindo para recepção`);
    await enviarMensagem(telefone, `Desculpe pelo transtorno! 😕 Estou com instabilidade técnica no momento. Vou te transferir para a recepção.`);
    return transferirParaRecepcao(telefone);
  }

  await setSessao(telefone, { ...sessao, etapa: campoEtapaBase, iaFalhouEm: agora });
  return enviarMensagem(telefone, `Desculpe, tive um probleminha técnico. 😅 Pode repetir sua pergunta?`);
}

async function handleLissa(telefone, texto, sessao) {
  const historico = sessao.historicoLissa || [];
  // Sem histórico = primeira mensagem da conversa. A regra 0 do prompt pede
  // que a Lissa se apresente antes de responder, mas depender só da IA
  // seguir isso é inconsistente — em mensagens longas/detalhadas ela às
  // vezes pula direto pra resposta. Por isso a saudação é garantida aqui
  // por código, e só complementada pela IA (nunca duplicada).
  const ehPrimeiraMensagem = historico.length === 0;
  historico.push({ role: 'user', content: texto });

  let resposta = await consultarIA(historico);
  if (!resposta) {
    return handleFalhaIA(telefone, sessao, 'conversando_lissa');
  }
  resposta = normalizarColchetes(resposta);

  const regiao = extrairRegiao(resposta);
  const ofereceAgendamento = resposta.includes('[OFERECER_AGENDAMENTO]');
  const encerrar = resposta.includes('[ENCERRAR]');
  const abrirMenu = resposta.includes('[ABRIR_MENU]');
  let respostaLimpa = limparIA(resposta);

  if (ehPrimeiraMensagem && !/^ol[áa]!?\s*(,)?\s*sou\s+a\s+lissa/i.test(respostaLimpa.trim())) {
    respostaLimpa = `Olá! Sou a Lissa, atendente virtual. 😊\n\n${respostaLimpa}`;
  }

  historico.push({ role: 'assistant', content: resposta });

  const novaEtapa = ofereceAgendamento ? 'aguardando_resposta_lissa' : 'conversando_lissa';

  await setSessao(telefone, {
    etapa: novaEtapa,
    historicoLissa: historico,
    regiaoCorpo: regiao || sessao.regiaoCorpo || null,
    iaFalhouEm: null,
  });

  await enviarMensagem(telefone, respostaLimpa);

  if (encerrar) {
    await marcarNaoReativar(telefone);
    if (global.registrarEncerramentoBot) global.registrarEncerramentoBot(telefone);
    await setSessao(telefone, { etapa: 'encerrado' });
    return;
  }

  if (abrirMenu) {
    await setSessao(telefone, {
      etapa: 'aguardando_menu',
      historicoLissa: historico,
      regiaoCorpo: regiao || sessao.regiaoCorpo || null,
    });
    return enviarMensagem(telefone, MENU);
  }
}

async function handleRespostaLissa(telefone, texto, sessao) {
  const textoLower = texto.toLowerCase().trim();

  // Palavras curtas/comuns que só podem ser tratadas como "sim" quando são a
  // RESPOSTA INTEIRA (igualdade exata), nunca como substring de uma frase
  // maior — senão combinam com qualquer mensagem que contenha essas letras
  // por acaso. Casos reais:
  // - "si" dentro de "assim", "positivo" (faltou o "m" de "Sim")
  // - "gostaria" dentro de "Gostaria de saber se atende por convênio" — o
  //   paciente estava fazendo uma PERGUNTA (sobre convênio) e o bot abriu o
  //   menu de horários sem nunca responder, porque "gostaria" batia como
  //   substring na lista de confirmação (bug identificado em 26/10/2026).
  const PALAVRAS_SIM_EXATAS = ['si', 'gostaria'];
  const ehSimExato = PALAVRAS_SIM_EXATAS.some(p => textoLower === p);

  const ehSim = ehSimExato || [
    'sim', 'claro', 'pode', 'quero', 'yes', 'ok', 'vamos', 'pode ser',
    'quero sim', 'aceito', 'topo', 'vamos lá', 'por favor',
    'quero marcar', 'quero agendar', 'quero avaliação', 'quero uma avaliação',
    'tem horário', 'quais horários', 'quero ver horários', 'pode verificar',
    'pode consultar', 'mostrar horários', 'ver horários', 'ver horário',
    'horários disponíveis', 'horarios disponiveis', 'ver disponibilidade',
    'disponibilidade', 'ver os horários', 'mostra os horários',
    'mostre os horários', 'manda os horários', 'me manda os horários',
    'passa os horários', 'passar os horários', 'quero ver', 'ver opções'
  ].some(p => textoLower === p || textoLower.includes(p));

  // Tokens curtos (1-2 letras) só podem ser comparados por igualdade exata,
  // nunca por .includes() — senão "n" combina com qualquer palavra que contenha
  // a letra "n" (ex: "convênios"), causando falso positivo de recusa.
  const PALAVRAS_NAO_EXATAS = ['não', 'nao', 'n'];
  const FRASES_NAO = [
    'agora não', 'agora nao', 'depois', 'talvez',
    'por enquanto não', 'por enquanto nao', 'não quero', 'nao quero',
    'dispenso', 'não preciso', 'nao preciso', 'vou pensar', 'deixa eu pensar', 'mais tarde'
  ];

  const ehNao = PALAVRAS_NAO_EXATAS.some(p => textoLower === p) ||
    FRASES_NAO.some(p => textoLower.includes(p));

  if (ehSim && !ehNao) {
    await setSessao(telefone, {
      etapa: 'aguardando_menu',
      historicoLissa: sessao.historicoLissa,
      regiaoCorpo: sessao.regiaoCorpo
    });
    return enviarMensagem(telefone, MENU);
  }

  if (ehNao && !ehSim) {
    await marcarNaoReativar(telefone);
    if (global.registrarEncerramentoBot) global.registrarEncerramentoBot(telefone);
    await setSessao(telefone, { etapa: 'encerrado' });
    return enviarMensagem(telefone, `Tudo bem! 😊 Foi um prazer conversar com você.\n\nEstamos aqui quando precisar. Até logo! 👋`);
  }

  // Resposta fora do contexto — Lissa responde e mantém aguardando
  const historico = sessao.historicoLissa || [];
  historico.push({ role: 'user', content: texto });
  let resposta = await consultarIA(historico);

  if (!resposta) {
    return handleFalhaIA(telefone, sessao, 'aguardando_resposta_lissa');
  }
  resposta = normalizarColchetes(resposta);

  const regiao = extrairRegiao(resposta);
  // Rede de segurança: mesmo em resposta "fora do contexto", se a IA disser
  // [ABRIR_MENU] o menu precisa abrir de verdade — antes, essa tag era só
  // removida do texto (limparIA) e nunca disparava a ação real, deixando o
  // paciente com uma promessa de horários que nunca chegava.
  const abrirMenu = resposta.includes('[ABRIR_MENU]');
  // Mesma lógica pra [ENCERRAR]: frases de recusa completas (ex: "No momento
  // não, muito obrigada pela atenção!") não batem com a lista curta de
  // FRASES_NAO acima e caem aqui. Sem essa checagem, a IA se despedia
  // corretamente no texto mas a sessão continuava "aguardando resposta" e o
  // lead nunca era marcado como não-reativar — o remarketing seguia
  // mandando as próximas tentativas pra quem já tinha recusado.
  const encerrar = resposta.includes('[ENCERRAR]');
  const respostaLimpa = limparIA(resposta);
  historico.push({ role: 'assistant', content: resposta });

  if (abrirMenu) {
    await setSessao(telefone, {
      etapa: 'aguardando_menu',
      historicoLissa: historico,
      regiaoCorpo: regiao || sessao.regiaoCorpo || null,
    });
    await enviarMensagem(telefone, respostaLimpa);
    return enviarMensagem(telefone, MENU);
  }

  if (encerrar) {
    await marcarNaoReativar(telefone);
    if (global.registrarEncerramentoBot) global.registrarEncerramentoBot(telefone);
    await setSessao(telefone, { etapa: 'encerrado' });
    return enviarMensagem(telefone, respostaLimpa);
  }

  await setSessao(telefone, {
    etapa: 'aguardando_resposta_lissa',
    historicoLissa: historico,
    regiaoCorpo: regiao || sessao.regiaoCorpo || null,
  });

  return enviarMensagem(telefone, respostaLimpa);
}

async function handleMenu(telefone, texto, sessao) {
  switch (texto) {
    case '1':
      return iniciarAgendamento(telefone, null, sessao.regiaoCorpo);
    case '2':
      return transferirParaRecepcao(telefone);
    default:
      // Se não for um número de menu (ex: o paciente fez uma pergunta), manda pra Lissa responder
      if (!/^\d+$/.test(texto.trim())) {
        return handleMenuPergunta(telefone, texto, sessao);
      }
      return enviarMensagem(telefone, `Digite *1* para ver horários ou *2* para falar com a recepção.\n\n${MENU}`);
  }
}

async function handleMenuPergunta(telefone, texto, sessao) {
  const historico = sessao.historicoLissa || [];
  historico.push({ role: 'user', content: texto });

  let resposta = await consultarIA(historico);
  if (!resposta) {
    return handleFalhaIA(telefone, sessao, 'aguardando_menu');
  }
  resposta = normalizarColchetes(resposta);

  const encerrar = resposta.includes('[ENCERRAR]');
  const respostaLimpa = limparIA(resposta);
  historico.push({ role: 'assistant', content: resposta });

  if (encerrar) {
    await marcarNaoReativar(telefone);
    if (global.registrarEncerramentoBot) global.registrarEncerramentoBot(telefone);
    await setSessao(telefone, { etapa: 'encerrado' });
    return enviarMensagem(telefone, respostaLimpa);
  }

  await setSessao(telefone, {
    etapa: 'aguardando_menu',
    historicoLissa: historico,
    regiaoCorpo: sessao.regiaoCorpo,
  });

  await enviarMensagem(telefone, respostaLimpa);
  return enviarMensagem(telefone, MENU);
}

async function handleTipoCliente(telefone, texto, sessao) {
  const clienteSalvo = await buscarClientePorTelefone(telefone);
  if (clienteSalvo) {
    return finalizarComCliente(telefone, clienteSalvo, sessao);
  }
  if (texto === '1') {
    await setSessao(telefone, {
      etapa: 'aguardando_cpf', acao: sessao.acao, regiaoCorpo: sessao.regiaoCorpo,
      horarioPendente: sessao.horarioPendente, agenda: sessao.agenda, especialidade: sessao.especialidade,
    });
    return enviarMensagem(telefone, `Informe seu *CPF* (somente números):\n\nExemplo: 12345678901\n\n_ou *0* para encerrar_`);
  }
  if (texto === '2') {
    if (sessao.acao !== 'agendar') return enviarMensagem(telefone, `Para cancelar precisamos encontrar seu cadastro. Informe seu *CPF*:`);
    await setSessao(telefone, {
      etapa: 'aguardando_nome_novo', regiaoCorpo: sessao.regiaoCorpo,
      horarioPendente: sessao.horarioPendente, agenda: sessao.agenda, especialidade: sessao.especialidade,
    });
    return enviarMensagem(telefone, `Vamos criar seu cadastro! 😊\n\nQual é o seu *nome completo*?`);
  }
  return enviarMensagem(telefone, `Digite *1* para sim ou *2* para não.`);
}

// Chamado depois que o cliente é identificado/cadastrado — se já havia um horário
// escolhido antes do cadastro, pula direto pra pergunta "para quem" e depois confirmação,
// sem reabrir a escolha de especialidade/período/horário.
async function finalizarComCliente(telefone, cliente, sessao) {
  await salvarClientePorTelefone(telefone, cliente);
  if (sessao.horarioPendente) {
    await setSessao(telefone, {
      etapa: 'aguardando_para_quem_final', clienteResponsavel: cliente,
      horarioPendente: sessao.horarioPendente, agenda: sessao.agenda,
      especialidade: sessao.especialidade, regiaoCorpo: sessao.regiaoCorpo,
    });
    return enviarMensagem(telefone, `Olá, *${cliente.Nome}*! 😊\n\nEsse agendamento é para você ou para outra pessoa?\n\n*1.* 👤 Para mim\n*2.* 👥 Para outra pessoa`);
  }
  // Fluxo legado (sem horário pré-selecionado)
  await setSessao(telefone, { etapa: 'aguardando_para_quem', clienteResponsavel: cliente, regiaoCorpo: sessao.regiaoCorpo });
  return enviarMensagem(telefone, `Olá, *${cliente.Nome}*! 😊\n\nEste agendamento é para você ou para outra pessoa?\n\n*1.* 👤 Para mim\n*2.* 👥 Para outra pessoa\n\n_ou *0* para encerrar_`);
}

async function handleParaQuemFinal(telefone, texto, sessao) {
  if (texto === '1') {
    return confirmarOuRejeitarPorSexo(telefone, sessao.clienteResponsavel, sessao.agenda, sessao.horarioPendente, sessao.especialidade);
  }
  if (texto === '2') {
    await setSessao(telefone, {
      etapa: 'aguardando_cpf_terceiro', regiaoCorpo: sessao.regiaoCorpo,
      horarioPendente: sessao.horarioPendente, agenda: sessao.agenda, especialidade: sessao.especialidade,
    });
    return enviarMensagem(telefone, `Informe o *CPF* da pessoa:\n\nExemplo: 12345678901`);
  }
  return enviarMensagem(telefone, `Digite *1* para você ou *2* para outra pessoa.`);
}

// Como o sexo só é conhecido após o cadastro, revalida antes de confirmar; se o
// horário escolhido era restrito para o sexo do cliente, avisa e volta pro menu.
async function confirmarOuRejeitarPorSexo(telefone, cliente, agenda, horario, especialidade) {
  if (horarioBloqueadoParaCliente(agenda, horario, cliente)) {
    await setSessao(telefone, { etapa: 'aguardando_menu', regiaoCorpo: null });
    await enviarMensagem(telefone, `😕 Esse horário específico não está disponível para o seu perfil. Vamos escolher outro?`);
    return enviarMensagem(telefone, MENU);
  }
  await setSessao(telefone, { etapa: 'aguardando_confirmacao', horario, agenda, cliente, especialidade });
  return mostrarConfirmacao(telefone, cliente, agenda, horario);
}

async function handleParaQuem(telefone, texto, sessao) {
  if (texto === '1') return iniciarAgendamento(telefone, sessao.clienteResponsavel, sessao.regiaoCorpo);
  if (texto === '2') {
    await setSessao(telefone, { etapa: 'aguardando_cpf_terceiro', regiaoCorpo: sessao.regiaoCorpo });
    return enviarMensagem(telefone, `Informe o *CPF* da pessoa:\n\nExemplo: 12345678901`);
  }
  return enviarMensagem(telefone, `Digite *1* para você ou *2* para outra pessoa.`);
}

async function handleCPF(telefone, texto, sessao) {
  const cpf = limparCPF(texto); // limpa primeiro, valida depois
  if (!validarCPF(cpf)) return enviarMensagem(telefone, `CPF inválido. Informe apenas os *11 números*.\n\nExemplo: 12345678901`);
  await enviarMensagem(telefone, '🔍 Buscando seus dados...');
  const cliente = await fisiosoft.buscarClientePorCPF(cpf);
  if (!cliente) {
    // CPF não encontrado — oferece criar cadastro novo em vez de parar
    await setSessao(telefone, {
      etapa: 'aguardando_nome_novo', cpfPreenchido: cpf, regiaoCorpo: sessao.regiaoCorpo, acao: sessao.acao,
      horarioPendente: sessao.horarioPendente, agenda: sessao.agenda, especialidade: sessao.especialidade,
    });
    return enviarMensagem(telefone, `Não encontrei seu cadastro com esse CPF. 😊\n\nVamos criar agora! Qual é o seu *nome completo*?`);
  }
  if (sessao.acao === 'agendar') {
    return finalizarComCliente(telefone, cliente, sessao);
  }
  await salvarClientePorTelefone(telefone, cliente);
  return mostrarAgendamentos(telefone, cliente, sessao.acao);
}

async function handleNomeNovo(telefone, texto, sessao) {
  const textoLower = texto.toLowerCase().trim();
  // Paciente recusou fazer cadastro — volta pro menu, sem perder o que já foi visto
  const recusou = ['não', 'nao', 'não quero', 'nao quero', 'sem cadastro', 'não quero cadastro',
    'nao quero cadastro', 'apenas ver', 'só ver', 'so ver', 'apenas horarios', 'apenas horários',
    'só horários', 'so horarios', 'não agora', 'nao agora'].some(p => textoLower.includes(p));
  if (recusou) {
    await setSessao(telefone, { etapa: 'aguardando_menu', regiaoCorpo: sessao.regiaoCorpo });
    await enviarMensagem(telefone, `Sem problemas! 😊 Pra confirmar esse horário vamos precisar do seu cadastro. Se preferir, volte quando quiser e escolha um horário novamente.`);
    return enviarMensagem(telefone, MENU);
  }
  if (texto.length < 3) return enviarMensagem(telefone, `Informe seu *nome completo*:`);
  const contexto = { regiaoCorpo: sessao.regiaoCorpo, horarioPendente: sessao.horarioPendente, agenda: sessao.agenda, especialidade: sessao.especialidade };
  // Se CPF já foi preenchido no passo anterior, pula direto pro sexo
  if (sessao.cpfPreenchido) {
    await setSessao(telefone, { etapa: 'aguardando_sexo_novo', cpfPreenchido: sessao.cpfPreenchido, nomeNovo: texto, ...contexto });
    return enviarMensagem(telefone, `Qual o seu sexo?\n\n*1.* Feminino\n*2.* Masculino`);
  }
  await setSessao(telefone, { etapa: 'aguardando_cpf_novo', nomeNovo: texto, ...contexto });
  return enviarMensagem(telefone, `Qual é o seu *CPF*? (somente números)\n\nExemplo: 12345678901`);
}

async function handleCPFNovo(telefone, texto, sessao) {
  const cpf = limparCPF(texto);
  if (!validarCPF(cpf)) return enviarMensagem(telefone, `CPF inválido. Informe apenas os *11 números*.\n\nExemplo: 12345678901`);
  await setSessao(telefone, {
    etapa: 'aguardando_sexo_novo', cpfNovo: cpf, nomeNovo: sessao.nomeNovo, regiaoCorpo: sessao.regiaoCorpo,
    horarioPendente: sessao.horarioPendente, agenda: sessao.agenda, especialidade: sessao.especialidade,
  });
  return enviarMensagem(telefone, `Qual o seu sexo?\n\n*1.* Feminino\n*2.* Masculino`);
}

async function handleSexoNovo(telefone, texto, sessao) {
  const t = texto.trim().toLowerCase();
  let sexo = '';
  let sexoEnum = null;
  if (t === '1' || t.startsWith('fem')) { sexo = 'Feminino'; sexoEnum = 1; }
  else if (t === '2' || t.startsWith('masc')) { sexo = 'Masculino'; sexoEnum = 2; }
  else return enviarMensagem(telefone, `Digite *1* ou *Feminino*, ou *2* ou *Masculino*.`);
  const cpfNovo = sessao.cpfNovo || sessao.cpfPreenchido;
  await setSessao(telefone, {
    etapa: 'aguardando_celular_novo', cpfNovo, nomeNovo: sessao.nomeNovo, sexoNovo: sexo, sexoEnum, regiaoCorpo: sessao.regiaoCorpo,
    horarioPendente: sessao.horarioPendente, agenda: sessao.agenda, especialidade: sessao.especialidade,
  });
  return enviarMensagem(telefone, `Qual é o seu *celular* com DDD?\n\nExemplo: 11999999999`);
}

async function handleCelularNovo(telefone, texto, sessao) {
  const celular = limparCelular(texto);

  // Detecta se o paciente digitou o CPF por engano (mesmo valor já informado antes)
  const cpfReferencia = sessao.cpfNovo || sessao.cpfPreenchido;
  if (cpfReferencia && celular === cpfReferencia) {
    return enviarMensagem(telefone, `Esse número é o *CPF* que você já informou. 😊\n\nAgora preciso do seu *celular* com DDD.\n\nExemplo: 11999999999`);
  }

  if (!validarCelular(celular)) {
    if (celular.length === 11 && celular[2] !== '9') {
      return enviarMensagem(telefone, `Esse número não parece um celular válido (poderia ser um CPF?). 🤔\n\nInforme seu *celular* com DDD.\n\nExemplo: 11999999999`);
    }
    return enviarMensagem(telefone, `Celular inválido. Informe com DDD (10 ou 11 dígitos).\n\nExemplo: 11999999999`);
  }

  const sexo = sessao.sexoNovo || '';
  const sexoEnum = sessao.sexoEnum ?? null;
  await enviarMensagem(telefone, '⏳ Criando seu cadastro...');
  const id = await fisiosoft.incluirCliente({ Nome: sessao.nomeNovo, Cpf: sessao.cpfNovo, Celular: celular, Email: '', Sexo: sexoEnum });
  if (!id) {
    const clienteExistente = await fisiosoft.buscarClientePorCPF(sessao.cpfNovo);
    if (clienteExistente) {
      await enviarMensagem(telefone, `✅ Encontrei seu cadastro, *${clienteExistente.Nome}*! 😊`);
      return finalizarComCliente(telefone, clienteExistente, sessao);
    }
    // Erro real ao criar cadastro — não deixa a sessão travada em aguardando_celular_novo
    await enviarMensagem(telefone, `❌ Não consegui finalizar seu cadastro agora. 😕\n\nVou te transferir para a recepção para resolver isso rapidinho.`);
    return transferirParaRecepcao(telefone);
  }
  const cliente = { Id: id, Nome: sessao.nomeNovo, Sexo: sexo };
  await enviarMensagem(telefone, `✅ Cadastro criado, *${sessao.nomeNovo}*! 🎉`);
  return finalizarComCliente(telefone, cliente, sessao);
}

async function handleCPFTerceiro(telefone, texto, sessao) {
  const cpf = limparCPF(texto);
  if (!validarCPF(cpf)) return enviarMensagem(telefone, `CPF inválido. Informe apenas os *11 números*.\n\nExemplo: 12345678901`);
  await enviarMensagem(telefone, '🔍 Buscando cadastro...');
  const cliente = await fisiosoft.buscarClientePorCPF(cpf);
  if (cliente) {
    await enviarMensagem(telefone, `✅ Cadastro de *${cliente.Nome}* encontrado! 😊`);
    return finalizarTerceiro(telefone, cliente, sessao);
  }
  await setSessao(telefone, {
    etapa: 'aguardando_nome_terceiro', cpfTerceiro: cpf, regiaoCorpo: sessao.regiaoCorpo,
    horarioPendente: sessao.horarioPendente, agenda: sessao.agenda, especialidade: sessao.especialidade,
  });
  return enviarMensagem(telefone, `Cadastro não encontrado. Qual o *nome completo* da pessoa?`);
}

async function handleNomeTerceiro(telefone, texto, sessao) {
  if (texto.length < 3) return enviarMensagem(telefone, `Informe o *nome completo*:`);
  await setSessao(telefone, {
    etapa: 'aguardando_celular_terceiro', nomeTerceiro: texto, cpfTerceiro: sessao.cpfTerceiro, regiaoCorpo: sessao.regiaoCorpo,
    horarioPendente: sessao.horarioPendente, agenda: sessao.agenda, especialidade: sessao.especialidade,
  });
  return enviarMensagem(telefone, `Qual é o *celular* da pessoa com DDD?\n\nExemplo: 11999999999`);
}

async function handleCelularTerceiro(telefone, texto, sessao) {
  const celular = limparCelular(texto);
  if (!validarCelular(celular)) {
    return enviarMensagem(telefone, `Celular inválido. Informe com DDD (10 ou 11 dígitos).\n\nExemplo: 11999999999`);
  }
  await enviarMensagem(telefone, '⏳ Criando cadastro...');
  const id = await fisiosoft.incluirCliente({ Nome: sessao.nomeTerceiro, Cpf: sessao.cpfTerceiro, Celular: celular, Email: '', Sexo: '' });
  if (!id) {
    // Erro real ao criar cadastro — não deixa a sessão travada em aguardando_celular_terceiro
    await enviarMensagem(telefone, `❌ Não consegui finalizar esse cadastro agora. 😕\n\nVou te transferir para a recepção para resolver isso rapidinho.`);
    return transferirParaRecepcao(telefone);
  }
  const cliente = { Id: id, Nome: sessao.nomeTerceiro };
  await enviarMensagem(telefone, `✅ Cadastro criado para *${sessao.nomeTerceiro}*! 🎉`);
  return finalizarTerceiro(telefone, cliente, sessao);
}

// Depois de resolver o cadastro de "outra pessoa", finaliza direto no horário já
// escolhido (se houver) em vez de reabrir a escolha de especialidade/período.
async function finalizarTerceiro(telefone, cliente, sessao) {
  if (sessao.horarioPendente) {
    return confirmarOuRejeitarPorSexo(telefone, cliente, sessao.agenda, sessao.horarioPendente, sessao.especialidade);
  }
  return iniciarAgendamento(telefone, cliente, sessao.regiaoCorpo);
}

async function iniciarAgendamento(telefone, cliente, regiaoCorpo) {
  await setSessao(telefone, { etapa: 'aguardando_especialidade', cliente, regiaoCorpo });
  return enviarMensagem(telefone,
    `Para qual especialidade? 😊\n\n` +
    `*1.* 🦴 Fisioterapia\n*2.* 🏊 Hidroterapia\n*3.* 🧘 Pilates\n*4.* 📐 RPG\n` +
    `*5.* 🪡 Acupuntura\n*6.* 🩺 Consulta Vascular\n\n_ou *0* para encerrar_`
  );
}

async function handleEspecialidade(telefone, texto, sessao) {
  const esp = AGENDAS[texto];
  if (!esp) return enviarMensagem(telefone, `Opção inválida. Digite um número entre 1 e 6.`);
  await registrarLead(telefone, sessao.cliente?.Nome, esp.nome);
  if (esp.periodos.length === 1) return buscarMostrarHorarios(telefone, sessao.cliente, esp.periodos[0], esp.diasBusca || 7, esp, sessao.regiaoCorpo);
  const lista = esp.periodos.map((p, i) => `*${i+1}.* ${p.label}`).join('\n');
  await setSessao(telefone, { etapa: 'aguardando_periodo', especialidade: esp, cliente: sessao.cliente, regiaoCorpo: sessao.regiaoCorpo });
  return enviarMensagem(telefone, `*${esp.nome}* — Qual período prefere?\n\n${lista}\n\n_ou *0* para encerrar_`);
}

async function handlePeriodo(telefone, texto, sessao) {
  const i = parseInt(texto) - 1;
  const periodos = sessao.especialidade.periodos;
  if (isNaN(i) || i < 0 || i >= periodos.length) return enviarMensagem(telefone, `Opção inválida. Digite entre 1 e ${periodos.length}.`);
  return buscarMostrarHorarios(telefone, sessao.cliente, periodos[i], sessao.especialidade.diasBusca || 7, sessao.especialidade, sessao.regiaoCorpo);
}

async function buscarMostrarHorarios(telefone, cliente, agenda, dias, especialidade, regiaoCorpo, sexoInformado = null) {
  await enviarMensagem(telefone, `🔍 Buscando horários disponíveis...`);
  const horariosBrutos = await buscarHorarios(agenda.agendaId, agenda.procedimentoId, dias);
  if (!horariosBrutos?.length) return enviarMensagem(telefone, `😔 Sem horários nos próximos ${dias} dias para *${agenda.agendaNome}*.\n\n${CONTATO_HUMANO}`);

  // Antes de decidir se precisa perguntar o sexo, tenta reconhecer o cliente
  // pelo telefone (já cadastrado no Fisiosoft) — evita perguntar de novo pra
  // quem já é cliente conhecido da clínica e já tem o sexo no cadastro.
  let clienteConhecido = cliente;
  if (!clienteConhecido?.Sexo && !sexoInformado) {
    clienteConhecido = (await buscarClientePorTelefone(telefone)) || cliente;
  }

  const sexoConhecido = clienteConhecido?.Sexo || sexoInformado || null;

  // Só pergunta o sexo quando a lista realmente inclui um horário restrito
  // (ex: Aldine seg/qua/qui 17h+) e ainda não sabemos o sexo do paciente —
  // evita perguntar à toa quando a restrição nem se aplica aos resultados.
  const temHorarioRestrito = horariosBrutos.some(h =>
    ehHorarioBloqueadoMasculino(h.agendaId, DIAS_SEMANA.indexOf(h.diaSemana), h.hora)
  );
  if (temHorarioRestrito && !sexoConhecido) {
    await setSessao(telefone, {
      etapa: 'aguardando_sexo_agendamento',
      agendaPendente: agenda, diasPendente: dias, especialidadePendente: especialidade,
      regiaoCorpoPendente: regiaoCorpo, clientePendente: clienteConhecido,
    });
    return enviarMensagem(telefone, `Antes de mostrar os horários: alguns têm restrição de gênero. Você é *homem* ou *mulher*?\n\n*1.* Homem\n*2.* Mulher`);
  }

  const masculino = sexoConhecido && sexoConhecido.toLowerCase().includes('masculino');
  const horarios = masculino
    ? horariosBrutos.filter(h => !ehHorarioBloqueadoMasculino(h.agendaId, DIAS_SEMANA.indexOf(h.diaSemana), h.hora))
    : horariosBrutos;

  if (!horarios.length) return enviarMensagem(telefone, `😔 Sem horários nos próximos ${dias} dias para *${agenda.agendaNome}*.\n\n${CONTATO_HUMANO}`);
  const lista = horarios.map((h, i) => `*${i+1}.* ${h.diaSemana} ${h.data} às ${h.hora}`).join('\n');
  await setSessao(telefone, { etapa: 'aguardando_horario', agenda, horarios, cliente: clienteConhecido, especialidade, regiaoCorpo });
  return enviarMensagem(telefone, `📅 *Horários — ${agenda.agendaNome}:*\n\n${lista}\n\nDigite o número ou *0* para encerrar.`);
}

async function handleSexoAgendamento(telefone, texto, sessao) {
  const t = texto.trim().toLowerCase();
  let sexoInformado = null;
  if (t === '1' || t.includes('homem') || t.includes('masculino')) sexoInformado = 'Masculino';
  else if (t === '2' || t.includes('mulher') || t.includes('feminino')) sexoInformado = 'Feminino';
  else return enviarMensagem(telefone, `Não entendi. Digite *1* para Homem ou *2* para Mulher.`);

  return buscarMostrarHorarios(
    telefone, sessao.clientePendente, sessao.agendaPendente, sessao.diasPendente,
    sessao.especialidadePendente, sessao.regiaoCorpoPendente, sexoInformado
  );
}

async function handleHorario(telefone, texto, sessao) {
  const textoLower = texto.toLowerCase().trim();

  // Pedido de atendimento humano ou texto livre não numérico
  const pedidoHumano = ['falar com atendente', 'falar com recepção', 'falar com recepcao',
    'atendente', 'recepção', 'recepcao', 'humano', 'pessoa', 'já tenho', 'ja tenho',
    'já agendei', 'ja agendei', 'já tenho agendamento', 'ja tenho agendamento'].some(p => textoLower.includes(p));

  if (pedidoHumano) return transferirParaRecepcao(telefone);

  const i = parseInt(texto) - 1;
  if (isNaN(i) || i < 0 || i >= sessao.horarios.length) {
    // Texto livre não reconhecido — transfere para recepção
    return transferirParaRecepcao(telefone);
  }

  const h = sessao.horarios[i];

  // Se já sabemos quem é o cliente (fluxo legado), confirma direto
  if (sessao.cliente) {
    await setSessao(telefone, { etapa: 'aguardando_confirmacao', horario: h, agenda: sessao.agenda, cliente: sessao.cliente, especialidade: sessao.especialidade });
    return mostrarConfirmacao(telefone, sessao.cliente, sessao.agenda, h);
  }

  // Paciente reconhecido automaticamente pelo telefone — não precisa perguntar de novo
  const clienteSalvo = await buscarClientePorTelefone(telefone);
  if (clienteSalvo) {
    await setSessao(telefone, { etapa: 'aguardando_confirmacao', horario: h, agenda: sessao.agenda, cliente: clienteSalvo, especialidade: sessao.especialidade });
    return mostrarConfirmacao(telefone, clienteSalvo, sessao.agenda, h);
  }

  // Ainda não sabemos quem é — só agora, ao confirmar um horário específico, pedimos o cadastro
  await setSessao(telefone, {
    etapa: 'aguardando_tipo_cliente', acao: 'agendar', regiaoCorpo: sessao.regiaoCorpo,
    horarioPendente: h, agenda: sessao.agenda, especialidade: sessao.especialidade,
  });
  return enviarMensagem(telefone, `Ótima escolha! 😊 Pra confirmar esse horário, você já é nosso paciente?\n\n*1.* ✅ Sim\n*2.* 🆕 Não, sou novo paciente\n\n_ou *0* para encerrar_`);
}

async function mostrarConfirmacao(telefone, cliente, agenda, horario) {
  return enviarMensagem(telefone,
    `📋 *Confirme o agendamento:*\n\n` +
    `👤 ${cliente.Nome}\n💆 ${agenda.agendaNome}\n` +
    `📅 ${horario.diaSemana} ${horario.data} às ${horario.hora}\n\n*1* confirmar | *0* cancelar`
  );
}

async function handleConfirmacao(telefone, texto, sessao) {
  const textoLower = texto.toLowerCase().trim();

  // Recusa ou cancelamento
  if (texto === '0' || ['não', 'nao', 'cancelar'].some(p => textoLower.includes(p))) {
    if (global.registrarEncerramentoBot) global.registrarEncerramentoBot(telefone);
    await setSessao(telefone, { etapa: 'encerrado' });
    return enviarMensagem(telefone, `Tudo bem! Quando quiser agendar é só nos chamar. 😊`);
  }

  // Confirmação: aceita "1", "sim", "ok", "confirmado", "marcado", etc.
  const ehConfirmacao = texto === '1' ||
    PALAVRAS_CONFIRMACAO.some(p => textoLower === p || textoLower.includes(p));

  if (!ehConfirmacao) {
    return enviarMensagem(telefone, `Digite *1* para confirmar ou *0* para cancelar.`);
  }

  await enviarMensagem(telefone, '⏳ Realizando agendamento...');
  const resultado = await fisiosoft.incluirAgendamento({
    IdCliente: sessao.cliente.Id,
    IdAgenda: sessao.agenda.agendaId,
    IdProcedimento: sessao.agenda.procedimentoId,
    IdProfissional: sessao.agenda.idProfissional,
    Data: sessao.horario.data,
    Hora: sessao.horario.hora,
  });

  if (!resultado || resultado.erro) {
    // Falha ao gravar DEPOIS do paciente já ter confirmado — ele passou por
    // todo o cadastro/escolha e fica sem agendamento real nenhum. Alerta o
    // número de admin (Kadu) com os dados do paciente pra follow-up manual,
    // em vez de deixar essa perda só visível garimpando o log depois.
    const motivo = resultado?.erro || 'erro desconhecido';
    console.error(`[AGENDAMENTO-FALHOU] ${telefone} (${sessao.cliente.Nome}) - ${sessao.agenda.agendaNome} ${sessao.horario.diaSemana} ${sessao.horario.data} ${sessao.horario.hora} - Motivo: ${motivo}`);
    if (global.enviarAlertaAdmin) {
      global.enviarAlertaAdmin(
        `⚠️ *Agendamento falhou após confirmação do paciente*\n\n` +
        `👤 ${sessao.cliente.Nome}\n📱 ${telefone}\n💆 ${sessao.agenda.agendaNome}\n` +
        `📅 ${sessao.horario.diaSemana} ${sessao.horario.data} às ${sessao.horario.hora}\n` +
        `❌ Motivo: ${motivo}\n\n_Paciente ainda não tem agendamento real — contato manual necessário._`
      ).catch(e => console.error('[AGENDAMENTO-FALHOU] Erro ao enviar alerta admin:', e.message));
    }
    if (resultado?.erro) return enviarMensagem(telefone, `⚠️ *${resultado.erro}*\n\n${CONTATO_HUMANO}`);
    return enviarMensagem(telefone, `❌ Erro ao agendar.\n\n${CONTATO_HUMANO}`);
  }

  await marcarAgendou(telefone);

  await enviarMensagem(telefone,
    `✅ *Agendamento confirmado!*\n\n` +
    `👤 ${sessao.cliente.Nome}\n` +
    `💆 ${sessao.agenda.agendaNome}\n` +
    `📅 ${sessao.horario.diaSemana}, ${sessao.horario.data} às ${sessao.horario.hora}\n\n` +
    `${ENDERECO}\n\nAté lá! 😊`
  );

  const nome = sessao.agenda.agendaNome.toUpperCase();
  const regiao = sessao.regiaoCorpo || null;

  if (nome.includes('FISIOTERAPIA')) {
    await enviarMensagem(telefone,
      `📋 *Orientações:*\n\n📁 Traga *exames* e *encaminhamento médico* (se houver)\n` +
      orientacaoRoupa(regiao)
    );
  } else if (nome.includes('HIDROTERAPIA')) {
    await enviarMensagem(telefone,
      `📋 *Orientações:*\n\n📁 Traga *exames* e *encaminhamento médico* (se houver)\n` +
      `🏊 *Traje obrigatório:* Sunga ou maiô, touca, chinelo, roupão e toalha\n` +
      `❌ Sem adornos | ❌ Sem cremes ou perfumes\n` +
      `⚠️ Ferimentos ou sondas impedem o uso da piscina`
    );
  } else if (nome.includes('PILATES')) {
    await enviarMensagem(telefone,
      `📋 *Orientações:*\n\n👟 Vista *roupa leve* e traga *sapatilha de meia*\n` +
      `👥 Turmas com no máximo *3 alunos*\n` +
      `⏱️ Aulas de *1 hora* com fisioterapeutas especializados`
    );
  } else if (nome.includes('RPG')) {
    await enviarMensagem(telefone,
      `📋 *Orientações:*\n\n📁 Traga *exames* e *encaminhamento médico* (se houver)\n` +
      `👕 Vista *roupa leve para ginástica*\n` +
      `⏱️ Sessão individual de *1 hora*, *1x por semana*`
    );
  } else {
    await enviarMensagem(telefone,
      `📋 *Orientações:*\n\n📁 Traga *exames* e *encaminhamento médico* (se houver)\n` +
      `👕 Vista roupa leve e adequada`
    );
  }

  await enviarMensagem(telefone,
    `📌 *Importante:* Para os próximos agendamentos, agende diretamente na recepção! 😊\n\n` +
    `📞 (11) 2268-3195 | 💬 (11) 98728-1427`
  );

  // Encerra conversa após agendamento confirmado
  await setSessao(telefone, { etapa: 'encerrado' });
}

async function mostrarAgendamentos(telefone, cliente, acao) {
  await enviarMensagem(telefone, '🔍 Buscando agendamentos...');
  const agendamentos = await fisiosoft.listarAgendamentosCliente(cliente.Id);
  if (!agendamentos?.length) {
    await setSessao(telefone, { etapa: 'encerrado' });
    return enviarMensagem(telefone, `📭 Sem agendamentos futuros, *${cliente.Nome}*.\n\nQuando precisar é só nos chamar! 😊`);
  }
  // Cancelamento → transfere para recepção
  return transferirParaRecepcao(telefone);
}

async function handleCancelamento(telefone, texto, sessao) {
  // Mantido por compatibilidade, mas cancelamento agora vai direto para recepção via mostrarAgendamentos
  return transferirParaRecepcao(telefone);
}

async function handleConfirmacaoCancel(telefone, texto, sessao) {
  // Mantido por compatibilidade
  return transferirParaRecepcao(telefone);
}

module.exports = { processarMensagem, transferirParaRecepcao };
