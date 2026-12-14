const http = require('http');
const fs = require('fs');
const path = require('path');
const { validarCPF, validarEmail, formatarCPF } = require('./validadores');

// Pool oficial de 25 contas operacionais de gravação Google Workspace (@escola)
const POOL_EMAILS_GRAVADORES = Array.from({ length: 25 }, (_, i) => {
  const num = String(i + 1).padStart(2, '0');
  return `avaliadorescolafuturo_${num}@escola.pr.gov.br`;
});

// Modelos pré-configurados de etapas com critérios detalhados
const MODELOS_ETAPAS = {
  'completo-escolas-futuro': [
    {
      id: 'etapa-homologacao',
      nome: '1. Homologação das Inscrições e Documentos',
      tipo: 'eliminatoria',
      peso: 0,
      descricao: 'Verificação da regularidade fiscal, CPF válido e documentação comprobatória exigida no edital.',
      criterios: [
        { id: 'crit-cpf', nome: 'Regularidade de CPF e Dados Cadastrais', tipo: 'apto_inapto' },
        { id: 'crit-diploma', nome: 'Comprovante de Escolaridade e Formação', tipo: 'apto_inapto' }
      ]
    },
    {
      id: 'etapa-titulos',
      nome: '2. Avaliação de Títulos e Experiência',
      tipo: 'classificatoria',
      peso: 40,
      descricao: 'Análise curricular, titulação acadêmica (especialização, mestrado, doutorado) e tempo de docência.',
      criterios: [
        { id: 'crit-doutorado', nome: 'Doutorado na Área', tipo: 'pontuacao', max: 4.0 },
        { id: 'crit-mestrado', nome: 'Mestrado na Área', tipo: 'pontuacao', max: 3.0 },
        { id: 'crit-exp', nome: 'Experiência Docente Comprovada', tipo: 'pontuacao', max: 3.0 }
      ]
    },
    {
      id: 'etapa-entrevista',
      nome: '3. Entrevista e Arguição Oral (Google Meet Gravado)',
      tipo: 'classificatoria',
      peso: 60,
      descricao: 'Arguição técnica e pedagógica gravada via conta oficial institucional do Google Meet.',
      criteriosRubrica: [
        {
          id: 'comunicacao-ingles',
          numero: 1,
          titulo: 'Comunicação em Língua Inglesa',
          pergunta: 'Please tell us about your experience and qualifications for this educational role.',
          rubricas: [
            { pontos: 0.25, rotulo: 'Básico', desc: 'Compreende com apoio e responde de forma elementar.' },
            { pontos: 0.50, rotulo: 'Adequado', desc: 'Compreende instruções e expressa ideias com vocabulário pertinente.' },
            { pontos: 0.75, rotulo: 'Bom', desc: 'Expressão fluente com segurança e recursos variados.' },
            { pontos: 1.00, rotulo: 'Excelente', desc: 'Fluência plena, precisão técnica e terminologia sofisticada.' }
          ]
        },
        {
          id: 'competencia-pedagogica',
          numero: 2,
          titulo: 'Competência Pedagógica',
          pergunta: 'Como você aborda a mediação da aprendizagem e metodologias ativas com os estudantes?',
          rubricas: [
            { pontos: 0.25, rotulo: 'Básico', desc: 'Domínio conceitual elementar e foco expositivo tradicional.' },
            { pontos: 0.50, rotulo: 'Adequado', desc: 'Planejamento alinhado ao currículo com boas estratégias.' },
            { pontos: 0.75, rotulo: 'Bom', desc: 'Excelente capacidade de engajamento e mediação ativa.' },
            { pontos: 1.00, rotulo: 'Excelente', desc: 'Inovação metodológica, avaliação formativa e diferenciação pedagógica.' }
          ]
        },
        {
          id: 'comunicacao-interpessoal',
          numero: 3,
          titulo: 'Comunicação Interpessoal',
          pergunta: 'Como você lida com situações de conflito, divergência de opiniões ou mediação em sala?',
          rubricas: [
            { pontos: 0.25, rotulo: 'Básico', desc: 'Comunicação tímida ou dificuldade na argumentação sob pressão.' },
            { pontos: 0.50, rotulo: 'Adequado', desc: 'Comunicação clara, articulada e postura profissional.' },
            { pontos: 0.75, rotulo: 'Bom', desc: 'Escuta ativa, empatia e assertividade.' },
            { pontos: 1.00, rotulo: 'Excelente', desc: 'Elevada maturidade, fortalecendo a confiança mútua.' }
          ]
        },
        {
          id: 'trabalho-colaborativo',
          numero: 4,
          titulo: 'Trabalho Colaborativo',
          pergunta: 'Relate uma experiência de projeto em equipe multidisciplinar e sua contribuição.',
          rubricas: [
            { pontos: 0.25, rotulo: 'Básico', desc: 'Atuação predominantemente passiva.' },
            { pontos: 0.50, rotulo: 'Adequado', desc: 'Colabora com tarefas sob sua responsabilidade.' },
            { pontos: 0.75, rotulo: 'Bom', desc: 'Iniciativa para apoiar além de suas funções.' },
            { pontos: 1.00, rotulo: 'Excelente', desc: 'Atuação decisiva promovendo o sucesso do coletivo.' }
          ]
        },
        {
          id: 'flexibilidade-cultura',
          numero: 5,
          titulo: 'Flexibilidade e Aderência à Cultura Institucional',
          pergunta: 'Conte uma situação em que precisou aprender uma nova ferramenta ou metodologia de ensino.',
          rubricas: [
            { pontos: 0.25, rotulo: 'Básico', desc: 'Aprendizado pontual e aplicação limitada.' },
            { pontos: 0.50, rotulo: 'Adequado', desc: 'Iniciativa para adquirir novos conhecimentos.' },
            { pontos: 0.75, rotulo: 'Bom', desc: 'Protagonismo e aplicação consistente de inovações.' },
            { pontos: 1.00, rotulo: 'Excelente', desc: 'Capacidade de transformar a prática e influenciar outros.' }
          ]
        }
      ]
    }
  ]
};

const PORT = process.env.PORT || 3000;
const DB_FILE = process.env.VERCEL 
  ? path.join('/tmp', 'dados_plataforma.json') 
  : path.join(__dirname, 'dados_plataforma.json');

// Estrutura inicial padrão
const dadosIniciais = {
  processos: [
    {
      id: 'proc-1',
      codigo: 'CRED-01/2026',
      titulo: 'Credenciamento de Docentes - Escolas do Futuro',
      descricao: 'Edital para seleção e credenciamento de professores especialistas para a rede estadual.',
      emailGravadorMeet: 'avaliadorescolafuturo_01@escola.pr.gov.br',
      etapas: MODELOS_ETAPAS['completo-escolas-futuro'],
      totalCandidatos: 4
    },
    {
      id: 'proc-2',
      codigo: 'SEL-02/2026',
      titulo: 'Processo Seletivo Simplificado - Tutores e Mentores',
      descricao: 'Seleção para atuação em programas de capacitação e formação continuada da SEED.',
      emailGravadorMeet: 'avaliadorescolafuturo_02@escola.pr.gov.br',
      etapas: MODELOS_ETAPAS['completo-escolas-futuro'],
      totalCandidatos: 0
    }
  ],
  bancas: {
    'proc-1': [
      {
        id: 'b-1',
        nome: 'Dra. Claudia Ramos',
        emailPessoal: 'claudia.ramos@instituicao.gov.br',
        emailGravador: 'avaliadorescolafuturo_01@escola.pr.gov.br',
        papel: 'Avaliador Titular',
        etapaVinculada: '3. Entrevista e Arguição Oral (Google Meet)',
        ativo: true
      },
      {
        id: 'b-2',
        nome: 'Prof. Marcelo Souza',
        emailPessoal: 'marcelo.souza@instituicao.gov.br',
        emailGravador: 'avaliadorescolafuturo_02@escola.pr.gov.br',
        papel: 'Avaliador Titular',
        etapaVinculada: '3. Entrevista e Arguição Oral (Google Meet)',
        ativo: true
      },
      {
        id: 'b-3',
        nome: 'Profª. Renata Silveira',
        emailPessoal: 'renata.silveira@instituicao.gov.br',
        emailGravador: 'avaliadorescolafuturo_03@escola.pr.gov.br',
        papel: 'Avaliador Titular',
        etapaVinculada: '3. Entrevista e Arguição Oral (Google Meet)',
        ativo: true
      }
    ],
    'proc-2': []
  },
  candidatos: {
    'proc-1': [
      {
        id: 'c-1',
        numeroInscricao: '2026-001',
        nome: 'Dra. Fernanda Albuquerque',
        cpf: '529.982.247-25',
        rg: '12.345.678-9',
        email: 'fernanda.albuquerque@email.com',
        telefone: '(41) 98888-1001',
        cargo: 'Língua Inglesa',
        municipio: 'Curitiba',
        nre: 'Curitiba',
        status: 'Aprovado (Média: 8.80)',
        avaliadorDesignado: {
          id: 'b-1',
          nome: 'Dra. Claudia Ramos',
          emailPessoal: 'claudia.ramos@instituicao.gov.br',
          emailGravador: 'avaliadorescolafuturo_01@escola.pr.gov.br'
        },
        agendamento: {
          data: '2026-12-10',
          horario: '14:00',
          duracaoMinutos: 30,
          meetLink: 'https://meet.google.com/futuro-ing-001'
        },
        avaliacao: {
          notaTitulos: 8.5,
          notaEntrevista: 9.0,
          notaFinal: 8.8,
          parecer: 'Candidata com excelente histórico de publicações e domínio técnico demonstrado na arguição oral.',
          avaliador: 'claudia.ramos@instituicao.gov.br',
          status: 'Avaliado - Parecer Favorável',
          meetLink: 'https://meet.google.com/futuro-ing-001',
          gravacaoUrl: 'https://drive.google.com/file/d/gravacao-meet-fernanda-01/view',
          dataAvaliacao: '2026-12-08 14:30'
        }
      },
      {
        id: 'c-2',
        numeroInscricao: '2026-002',
        nome: 'Dr. Lucas Silveira',
        cpf: '111.444.777-35',
        rg: '23.456.789-0',
        email: 'lucas.silveira@email.com',
        telefone: '(43) 99777-2002',
        cargo: 'Robótica e Programação',
        municipio: 'Londrina',
        nre: 'Londrina',
        status: 'Inscrito - Aguardando Entrevista',
        avaliadorDesignado: {
          id: 'b-2',
          nome: 'Prof. Marcelo Souza',
          emailPessoal: 'marcelo.souza@instituicao.gov.br',
          emailGravador: 'avaliadorescolafuturo_02@escola.pr.gov.br'
        },
        agendamento: {
          data: '2026-12-10',
          horario: '14:30',
          duracaoMinutos: 30,
          meetLink: 'https://meet.google.com/futuro-rob-002'
        },
        avaliacao: null
      },
      {
        id: 'c-3',
        numeroInscricao: '2026-003',
        nome: 'Mariana Ribeiro Silva',
        cpf: '123.456.789-09',
        rg: '34.567.890-1',
        email: 'mariana.silva@email.com',
        telefone: '(44) 99666-3003',
        cargo: 'Língua Inglesa',
        municipio: 'Maringá',
        nre: 'Maringá',
        status: 'Inscrito - Aguardando Entrevista',
        avaliadorDesignado: {
          id: 'b-1',
          nome: 'Dra. Claudia Ramos',
          emailPessoal: 'claudia.ramos@instituicao.gov.br',
          emailGravador: 'avaliadorescolafuturo_01@escola.pr.gov.br'
        },
        agendamento: {
          data: '2026-12-10',
          horario: '15:00',
          duracaoMinutos: 30,
          meetLink: 'https://meet.google.com/futuro-ing-003'
        },
        avaliacao: null
      },
      {
        id: 'c-4',
        numeroInscricao: '2026-004',
        nome: 'Gabriel Castro Santos',
        cpf: '987.654.321-00',
        rg: '45.678.901-2',
        email: 'gabriel.santos@instituicao.gov.br',
        telefone: '(45) 99555-4004',
        cargo: 'Ciências da Natureza',
        municipio: 'Cascavel',
        nre: 'Cascavel',
        status: 'Inscrito - Aguardando Entrevista',
        avaliadorDesignado: {
          id: 'b-2',
          nome: 'Prof. Marcelo Souza',
          emailPessoal: 'marcelo.souza@instituicao.gov.br',
          emailGravador: 'avaliadorescolafuturo_02@escola.pr.gov.br'
        },
        agendamento: {
          data: '2026-12-10',
          horario: '15:30',
          duracaoMinutos: 30,
          meetLink: 'https://meet.google.com/futuro-cie-004'
        },
        avaliacao: null
      }
    ],
    'proc-2': []
  }
};

// Carregar do disco ou iniciar com o padrão
let dadosEmbutidos = null;
try {
  dadosEmbutidos = require('./dados_plataforma.json');
} catch (e) {
  dadosEmbutidos = dadosIniciais;
}

function carregarBanco() {
  try {
    if (process.env.VERCEL && !fs.existsSync(DB_FILE)) {
      try {
        fs.writeFileSync(DB_FILE, JSON.stringify(dadosEmbutidos, null, 2), 'utf8');
      } catch (e) {}
    }
    if (fs.existsSync(DB_FILE)) {
      const conteudo = fs.readFileSync(DB_FILE, 'utf8');
      const parsed = JSON.parse(conteudo);
      if (parsed.processos && parsed.candidatos) {
        return parsed;
      }
    }
  } catch (err) {
    console.error('Erro ao ler dados_plataforma.json, iniciando padrão:', err.message);
  }
  return JSON.parse(JSON.stringify(dadosEmbutidos || dadosIniciais));
}

// Salvar no disco a cada alteração
function salvarBanco(banco) {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(banco, null, 2), 'utf8');
  } catch (err) {
    console.error('Erro ao persistir dados no disco:', err.message);
  }
}

const db = carregarBanco();

function corrigirTexto(val) {
  if (val === undefined || val === null) return '';
  let str = String(val).trim();
  // Corrige sequências UTF-8 lidas acidentalmente como Latin-1 / Windows-1252 (ex: EducaÃ§Ã£o -> Educação)
  if (/Ã[\x80-\xBF]|Â[\xA0-\xBF]/.test(str)) {
    try {
      const bytes = Uint8Array.from(Array.from(str).map(ch => ch.charCodeAt(0) & 0xff));
      const decodificado = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (decodificado && !decodificado.includes('\uFFFD')) {
        str = decodificado;
      }
    } catch (_) {}
  }
  return str;
}

function normalizarChaveComparacao(val) {
  return corrigirTexto(val)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', chunk => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    req.on('end', () => {
      try {
        const body = Buffer.concat(chunks).toString('utf8');
        resolve(body ? JSON.parse(body) : {});
      } catch (err) {
        resolve({});
      }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const originalPath = req.headers['x-matched-path'] || req.headers['x-forwarded-uri'] || req.url;
  const host = req.headers.host || 'localhost';
  const url = new URL(originalPath, `http://${host}`);
  if (!url.search && req.url && req.url.includes('?')) {
    url.search = req.url.substring(req.url.indexOf('?'));
  }
  const pathname = url.pathname;

  // Servir index.html principal (prioriza ./index.html na raiz caso enviado direto no GitHub, ou ./public/index.html)
  if (pathname === '/' || pathname === '/index.html') {
    const rootIndex = path.join(__dirname, 'index.html');
    const pubIndex = path.join(__dirname, 'public', 'index.html');
    const chosenIndex = fs.existsSync(rootIndex) ? rootIndex : pubIndex;
    if (fs.existsSync(chosenIndex) && fs.statSync(chosenIndex).isFile()) {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store, no-cache, must-revalidate'
      });
      return fs.createReadStream(chosenIndex).pipe(res);
    }
  }

  // Servir Arquivos Estáticos da pasta public
  const publicDir = path.join(__dirname, 'public');
  let filePath = path.join(publicDir, pathname);

  // Previne Directory Traversal
  if (!filePath.startsWith(publicDir)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    return res.end('Acesso proibido');
  }

  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    const ext = path.extname(filePath).toLowerCase();
    const mimeTypes = {
      '.html': 'text/html; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.svg': 'image/svg+xml',
      '.ico': 'image/x-icon',
      '.json': 'application/json; charset=utf-8'
    };
    const contentType = mimeTypes[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': contentType });
    return fs.createReadStream(filePath).pipe(res);
  }

  // API: Webhook Integrado para Google Agenda
  if (pathname === '/api/webhook/google-agenda' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      try {
        const payload = JSON.parse(body || '{}');
        console.log('[WEBHOOK GOOGLE AGENDA RECEBIDO]', payload.candidato?.nome, payload.agendamento?.data, payload.agendamento?.horario);
        
        if (!db.webhooksAgenda) db.webhooksAgenda = [];
        db.webhooksAgenda.push({
          id: 'evt-' + Date.now(),
          timestamp: new Date().toISOString(),
          payload
        });
        salvarBanco(db);

        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          status: 'success',
          message: 'Disparo de agendamento registrado com sucesso no Webhook integrado da plataforma!',
          eventId: 'seed-evt-' + Date.now(),
          detalhes: {
            candidato: payload.candidato?.nome,
            dataHora: `${payload.agendamento?.data} às ${payload.agendamento?.horario}`,
            meetLink: payload.agendamento?.meetLink
          }
        }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: 'Payload JSON inválido: ' + err.message }));
      }
    });
    return;
  }

  // API: Pool de E-mails Gravadores Oficiais (@escola)
  if (pathname === '/api/config/gravadores' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(POOL_EMAILS_GRAVADORES));
  }

  // API: Autenticação de Administrador
  if (pathname === '/api/auth/login' && req.method === 'POST') {
    const dados = await parseBody(req);
    const senhaCorreta = process.env.ADMIN_SENHA || 'seed@2026';
    if (dados.senha === senhaCorreta) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ sucesso: true, token: 'seed_admin_autorizado' }));
    } else {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ sucesso: false, erro: 'Senha incorreta' }));
    }
  }

  // API: Exportar Backup Completo do Banco
  if (pathname === '/api/backup/exportar' && req.method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Content-Disposition': 'attachment; filename="dados_plataforma_backup.json"'
    });
    return res.end(JSON.stringify(db, null, 2));
  }

  // API: Listar Processos (com contagem real atualizada de candidatos)
  if (pathname === '/api/processos' && req.method === 'GET') {
    const lista = (db.processos || []).map(p => ({
      ...p,
      totalCandidatos: (db.candidatos && db.candidatos[p.id] ? db.candidatos[p.id].length : 0)
    }));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(lista));
  }

  // API: Criar Novo Processo
  if (pathname === '/api/processos' && req.method === 'POST') {
    const dados = await parseBody(req);
    const novo = {
      id: 'proc-' + Date.now(),
      codigo: dados.codigo || `PROC-${Date.now()}`,
      titulo: dados.titulo,
      descricao: dados.descricao || '',
      emailGravadorMeet: dados.emailGravadorMeet || 'avaliadorescolafuturo_01@escola.pr.gov.br',
      etapas: MODELOS_ETAPAS['completo-escolas-futuro'],
      totalCandidatos: 0
    };
    db.processos.push(novo);
    db.candidatos[novo.id] = [];
    db.bancas[novo.id] = [];
    salvarBanco(db);
    res.writeHead(201, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(novo));
  }

  // API: Detalhe ou Exclusão do Processo
  const matchDetalhe = pathname.match(/^\/api\/processos\/([^\/]+)$/);
  if (matchDetalhe && req.method === 'GET') {
    const procId = matchDetalhe[1];
    const proc = db.processos.find(p => p.id === procId);
    if (!proc) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ erro: 'Processo não encontrado' }));
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(proc));
  }
  if (matchDetalhe && req.method === 'DELETE') {
    const procId = matchDetalhe[1];
    db.processos = db.processos.filter(p => p.id !== procId);
    if (db.candidatos) delete db.candidatos[procId];
    if (db.bancas) delete db.bancas[procId];
    salvarBanco(db);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ sucesso: true }));
  }

  // API: Adicionar Nova Etapa Customizada ao Processo
  const matchNovaEtapa = pathname.match(/^\/api\/processos\/([^\/]+)\/etapas$/);
  if (matchNovaEtapa && req.method === 'POST') {
    const procId = matchNovaEtapa[1];
    const proc = db.processos.find(p => p.id === procId);
    if (!proc) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ erro: 'Processo não encontrado' }));
    }

    const { nome, tipo, peso, descricao, criterios } = await parseBody(req);
    const nova = {
      id: 'etapa-' + Date.now(),
      nome: nome || 'Nova Etapa',
      tipo: tipo || 'classificatoria',
      peso: parseInt(peso, 10) || 0,
      descricao: descricao || '',
      criterios: criterios || []
    };

    if (!proc.etapas) proc.etapas = [];
    proc.etapas.push(nova);
    salvarBanco(db);

    res.writeHead(201, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(nova));
  }

  // API: Remover Etapa do Processo
  const matchRemoverEtapa = pathname.match(/^\/api\/processos\/([^\/]+)\/etapas\/([^\/]+)$/);
  if (matchRemoverEtapa && req.method === 'DELETE') {
    const procId = matchRemoverEtapa[1];
    const etapaId = matchRemoverEtapa[2];
    const proc = db.processos.find(p => p.id === procId);
    if (proc && proc.etapas) {
      proc.etapas = proc.etapas.filter(e => e.id !== etapaId);
      salvarBanco(db);
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ sucesso: true }));
  }

  // API: Buscar Detalhes do Candidato com Ficha de Avaliação
  const matchCandidatoDetalhe = pathname.match(/^\/api\/processos\/([^\/]+)\/candidatos\/([^\/]+)$/);
  if (matchCandidatoDetalhe && req.method === 'GET') {
    const procId = matchCandidatoDetalhe[1];
    const candId = matchCandidatoDetalhe[2];
    const lista = db.candidatos[procId] || [];
    const cand = lista.find(c => c.id === candId);
    if (!cand) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ erro: 'Candidato não encontrado' }));
    }
    const proc = db.processos.find(p => p.id === procId);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ candidato: cand, processo: proc }));
  }

  // API: Salvar Ficha de Avaliação e Registro do Meet
  const matchSalvarFicha = pathname.match(/^\/api\/processos\/([^\/]+)\/candidatos\/([^\/]+)\/avaliacao$/);
  if (matchSalvarFicha && req.method === 'POST') {
    const procId = matchSalvarFicha[1];
    const candId = matchSalvarFicha[2];
    const dados = await parseBody(req);
    const lista = db.candidatos[procId] || [];
    const cand = lista.find(c => c.id === candId);

    if (!cand) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ erro: 'Candidato não encontrado' }));
    }

    const notaTitulos = parseFloat(dados.notaTitulos) || 0;
    const notaEntrevista = parseFloat(dados.notaEntrevista) || 0;
    // Cálculo ponderado: 40% Títulos + 60% Entrevista
    const notaFinal = parseFloat(((notaTitulos * 0.4) + (notaEntrevista * 0.6)).toFixed(2));

    cand.avaliacao = {
      notaTitulos,
      notaEntrevista,
      notaFinal,
      parecer: dados.parecer || '',
      avaliador: dados.avaliador || (cand.avaliadorDesignado ? cand.avaliadorDesignado.emailPessoal : 'avaliador@instituicao.gov.br'),
      status: dados.status || 'Avaliado',
      meetLink: dados.meetLink || '',
      gravacaoUrl: dados.gravacaoUrl || '',
      dataAvaliacao: new Date().toLocaleString('pt-BR')
    };

    cand.status = dados.status === 'Reprovado' ? 'Inapto / Reprovado' : `Aprovado (Média: ${notaFinal})`;
    salvarBanco(db);

    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ sucesso: true, candidato: cand }));
  }

  // API: Agendar Candidato Individual
  const matchAgendarCandidato = pathname.match(/^\/api\/processos\/([^\/]+)\/candidatos\/([^\/]+)\/agendar$/);
  if (matchAgendarCandidato && req.method === 'POST') {
    const procId = matchAgendarCandidato[1];
    const candId = matchAgendarCandidato[2];
    const { data, horario, duracaoMinutos, meetLink } = await parseBody(req);
    const lista = db.candidatos[procId] || [];
    const cand = lista.find(c => c.id === candId);

    if (!cand) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ erro: 'Candidato não encontrado' }));
    }

    cand.agendamento = {
      data: data || '',
      horario: horario || '',
      duracaoMinutos: parseInt(duracaoMinutos, 10) || 30,
      meetLink: meetLink || (cand.agendamento && cand.agendamento.meetLink) || `https://meet.google.com/futuro-${procId.replace(/[^a-zA-Z0-9]/g, '')}-${cand.id}`
    };

    salvarBanco(db);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ sucesso: true, agendamento: cand.agendamento }));
  }

  // API: Agendamento em Lote Sequencial de Entrevistas (Duração + Intervalo = Passo Real)
  const matchAgendarLote = pathname.match(/^\/api\/processos\/([^\/]+)\/agendar-lote$/);
  if (matchAgendarLote && req.method === 'POST') {
    const procId = matchAgendarLote[1];
    const { avaliadorId, avaliadorEmail, dataInicio, horaInicio, horarioInicio, intervaloMinutos, duracaoMinutos, meetLink } = await parseBody(req);
    const lista = db.candidatos[procId] || [];

    let elegiveis = lista;
    if (avaliadorId && avaliadorId !== 'TODOS') {
      elegiveis = lista.filter(c => c.avaliadorDesignado && c.avaliadorDesignado.id === avaliadorId);
    } else if (avaliadorEmail && avaliadorEmail !== 'TODOS') {
      const emailAlvo = avaliadorEmail.toLowerCase().trim();
      elegiveis = lista.filter(c => c.avaliadorDesignado && (
        (c.avaliadorDesignado.emailPessoal && c.avaliadorDesignado.emailPessoal.toLowerCase().trim() === emailAlvo) ||
        (c.avaliadorDesignado.emailGravador && c.avaliadorDesignado.emailGravador.toLowerCase().trim() === emailAlvo)
      ));
    }

    if (elegiveis.length === 0) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({
        error: 'Nenhum candidato atribuído a este avaliador neste edital. Atribua os candidatos antes ou selecione "Todos os Candidatos do Edital".',
        erro: 'Nenhum candidato encontrado para agendar com o avaliador informado.'
      }));
    }

    const durParsed = parseInt(duracaoMinutos, 10);
    const intParsed = parseInt(intervaloMinutos, 10);
    const duracao = !isNaN(durParsed) && durParsed > 0 ? durParsed : 30;
    const intervalo = !isNaN(intParsed) && intParsed >= 0 ? intParsed : 5;
    const passoTotalMinutos = duracao + intervalo; // Ex: 30 min entrevista + 5 min intervalo = 35 min entre candidatos

    const horarioBase = horaInicio || horarioInicio || '13:30';
    let [hora, min] = horarioBase.split(':').map(n => parseInt(n, 10) || 0);
    let minutosCorrentes = hora * 60 + min;
    const dataBaseStr = dataInicio || new Date().toISOString().split('T')[0];

    elegiveis.forEach(c => {
      const diasExtras = Math.floor(minutosCorrentes / 1440);
      const minDoDia = minutosCorrentes % 1440;
      const h = Math.floor(minDoDia / 60);
      const m = minDoDia % 60;
      const horarioStr = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;

      let dataFinalStr = dataBaseStr;
      if (diasExtras > 0) {
        const partesData = dataBaseStr.split('-').map(Number);
        if (partesData.length === 3) {
          const dt = new Date(Date.UTC(partesData[0], partesData[1] - 1, partesData[2] + diasExtras));
          dataFinalStr = dt.toISOString().split('T')[0];
        }
      }

      c.agendamento = {
        data: dataFinalStr,
        horario: horarioStr,
        duracaoMinutos: duracao,
        intervaloMinutos: intervalo,
        meetLink: (meetLink && meetLink.trim()) || (c.agendamento && c.agendamento.meetLink) || `https://meet.google.com/futuro-${procId.replace(/[^a-zA-Z0-9]/g, '')}-${c.id}`
      };

      minutosCorrentes += passoTotalMinutos;
    });

    salvarBanco(db);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({
      sucesso: true,
      totalAgendados: elegiveis.length,
      passoMinutos: passoTotalMinutos,
      duracaoMinutos: duracao,
      intervaloMinutos: intervalo
    }));
  }

  // API: Obter Textos Prontos de Convocação (E-mail e WhatsApp)
  const matchConvocacao = pathname.match(/^\/api\/processos\/([^\/]+)\/candidatos\/([^\/]+)\/convocacao$/);
  if (matchConvocacao && req.method === 'GET') {
    const procId = matchConvocacao[1];
    const candId = matchConvocacao[2];
    const proc = db.processos.find(p => p.id === procId);
    const lista = db.candidatos[procId] || [];
    const cand = lista.find(c => c.id === candId);

    if (!cand || !proc) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ erro: 'Candidato ou edital não encontrado' }));
    }

    const ag = cand.agendamento || {};
    const dataFmt = ag.data ? ag.data.split('-').reverse().join('/') : 'A definir';
    const horaFmt = ag.horario ? `${ag.horario} (horário de Brasília)` : 'A definir';
    const meetLink = ag.meetLink || (cand.avaliacao ? cand.avaliacao.meetLink : `https://meet.google.com/futuro-${procId}-${cand.id}`);
    const gravador = cand.avaliadorDesignado ? cand.avaliadorDesignado.emailGravador : proc.emailGravadorMeet;

    const assunto = `Convocação Oficial para Arguição Oral - ${proc.codigo} - ${cand.nome}`;
    const emailCorpo = 
`Prezado(a) ${cand.nome},

Comunicamos que sua inscrição no processo de credenciamento ${proc.codigo} (${proc.titulo}) foi homologada e você está CONVOCADO(A) para a etapa de Entrevista e Arguição Oral Técnica.

📌 DETALHES DO SEU AGENDAMENTO:
• Inscrição: ${cand.numeroInscricao}
• Cargo / Componente: ${cand.cargo || 'Docente'}
• Data da Entrevista: ${dataFmt}
• Horário: ${horaFmt}
• Duração Prevista: ${ag.duracaoMinutos || 30} minutos
• Link da Sala Google Meet: ${meetLink}

INSTRUÇÕES OBRIGATÓRIAS:
1. Conecte-se com pelo menos 10 (dez) minutos de antecedência.
2. Apresente documento oficial de identidade original com foto em frente à câmera no início da sessão.
3. Certifique-se de que sua câmera e microfone estão funcionando perfeitamente em local silencioso e iluminado.
4. Conforme previsto em edital, toda a sessão será gravada institucionalmente pela banca através da conta oficial ${gravador}.

Comissão Especial de Credenciamento e Seleção
Secretaria de Estado da Educação - SEED / Governo do Paraná`;

    const zapCorpo = 
`🏛️ *CONVOCAÇÃO OFICIAL - SEED/PR*
Olá, *${cand.nome}*!

Você foi convocado(a) para a entrevista do *${proc.codigo}*.
📅 *Data:* ${dataFmt}
⏰ *Horário:* ${horaFmt}
📹 *Link da Sala Meet:* ${meetLink}

Por favor, esteja conectado(a) 10 minutos antes com documento de identidade com foto em mãos. A sessão será gravada institucionalmente pela banca.

_Comissão Especial de Credenciamento_`;

    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      assunto,
      emailCorpo,
      zapCorpo,
      candidato: cand,
      processo: proc,
      agendamento: {
        data: dataFmt,
        horario: horaFmt,
        duracaoMinutos: ag.duracaoMinutos || 30,
        meetLink
      },
      avaliador: {
        nome: cand.avaliadorDesignado ? cand.avaliadorDesignado.nome : (proc.titulo || 'Banca Examinadora'),
        emailPessoal: cand.avaliadorDesignado ? cand.avaliadorDesignado.emailPessoal : '',
        emailGravador: gravador
      },
      notificacoes: {
        email: {
          assunto,
          corpo: emailCorpo
        },
        whatsapp: {
          texto: zapCorpo
        }
      }
    }));
  }

  // API: Listar Todos os Avaliadores do Sistema (Para o Seletor de Perfis do Topo)
  if (pathname === '/api/avaliadores' && req.method === 'GET') {
    const todos = [];
    const emailsVistos = new Set();

    // Flávia Bortoloti (Coordenação de Desenvolvimento Humano / Avaliadora)
    todos.push({
      id: 'av-flavia',
      nome: 'Flávia Bortoloti',
      emailPessoal: 'flavia.bortoloti@gmail.com',
      emailGravador: 'avaliadorescolafuturo_01@escola.pr.gov.br',
      papel: 'Coordenação de Desenvolvimento Humano / Avaliadora',
      etapaVinculada: '3. Entrevista e Arguição Oral (Google Meet)',
      ativo: true
    });
    emailsVistos.add('flavia.bortoloti@gmail.com');

    Object.keys(db.bancas || {}).forEach(procId => {
      (db.bancas[procId] || []).forEach(av => {
        if (av.emailPessoal && !emailsVistos.has(av.emailPessoal.toLowerCase())) {
          emailsVistos.add(av.emailPessoal.toLowerCase());
          todos.push(av);
        }
      });
    });

    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(todos));
  }

  // API: Listar Avaliadores do Processo
  const matchAvaliadores = pathname.match(/^\/api\/processos\/([^\/]+)\/avaliadores$/);
  if (matchAvaliadores && req.method === 'GET') {
    const procId = matchAvaliadores[1];
    const lista = db.bancas[procId] || [];
    const candidatos = db.candidatos[procId] || [];

    const enriquecidos = lista.map(av => {
      const atribuidos = candidatos.filter(c => c.avaliadorDesignado && c.avaliadorDesignado.id === av.id).length;
      return { ...av, totalCandidatosAtribuidos: atribuidos };
    });

    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(enriquecidos));
  }

  // API: Cadastrar Novo Avaliador no Processo
  if (matchAvaliadores && req.method === 'POST') {
    const procId = matchAvaliadores[1];
    const { nome, emailPessoal, emailGravador, papel, etapaVinculada } = await parseBody(req);

    if (!db.bancas[procId]) db.bancas[procId] = [];

    const novo = {
      id: 'b-' + Date.now(),
      nome: nome || 'Avaliador Sem Nome',
      emailPessoal: (emailPessoal || '').toLowerCase().trim(),
      emailGravador: (emailGravador || '').toLowerCase().trim(),
      papel: papel || 'Avaliador Titular',
      etapaVinculada: etapaVinculada || '3. Entrevista e Arguição Oral (Google Meet)',
      ativo: true
    };

    db.bancas[procId].push(novo);
    salvarBanco(db);
    res.writeHead(201, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(novo));
  }

  // API: Remover Avaliador do Processo
  const matchRemoverAvaliador = pathname.match(/^\/api\/processos\/([^\/]+)\/avaliadores\/([^\/]+)$/);
  if (matchRemoverAvaliador && req.method === 'DELETE') {
    const procId = matchRemoverAvaliador[1];
    const avaliadorId = matchRemoverAvaliador[2];
    if (db.bancas[procId]) {
      db.bancas[procId] = db.bancas[procId].filter(a => a.id !== avaliadorId);
      if (db.candidatos[procId]) {
        db.candidatos[procId].forEach(c => {
          if (c.avaliadorDesignado && c.avaliadorDesignado.id === avaliadorId) {
            c.avaliadorDesignado = null;
          }
        });
      }
      salvarBanco(db);
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ sucesso: true }));
  }

  // API: Listar Candidatos do Processo (Suporta Filtro de Avaliador Logado)
  const matchCandidatos = pathname.match(/^\/api\/processos\/([^\/]+)\/candidatos$/);
  if (matchCandidatos && req.method === 'GET') {
    const procId = matchCandidatos[1];
    let candidatos = db.candidatos[procId] || [];

    const avaliadorEmail = url.searchParams.get('avaliadorEmail');
    if (avaliadorEmail) {
      const emailNorm = avaliadorEmail.toLowerCase().trim();
      candidatos = candidatos.filter(c => c.avaliadorDesignado && (
        (c.avaliadorDesignado.emailPessoal && c.avaliadorDesignado.emailPessoal.toLowerCase() === emailNorm) ||
        (c.avaliadorDesignado.emailGravador && c.avaliadorDesignado.emailGravador.toLowerCase() === emailNorm)
      ));
    }

    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify(candidatos));
  }

  // API: Limpar Lista de Candidatos do Processo ou Excluir Candidato Individual
  if (matchCandidatos && req.method === 'DELETE') {
    const procId = matchCandidatos[1];
    db.candidatos[procId] = [];
    const proc = db.processos.find(p => p.id === procId);
    if (proc) proc.totalCandidatos = 0;
    salvarBanco(db);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({ sucesso: true }));
  }

  const matchExcluirCandidato = pathname.match(/^\/api\/processos\/([^\/]+)\/candidatos\/([^\/]+)$/);
  if (matchExcluirCandidato && req.method === 'DELETE') {
    const procId = matchExcluirCandidato[1];
    const candId = matchExcluirCandidato[2];
    if (db.candidatos[procId]) {
      db.candidatos[procId] = db.candidatos[procId].filter(c => c.id !== candId);
      const proc = db.processos.find(p => p.id === procId);
      if (proc) proc.totalCandidatos = db.candidatos[procId].length;
      salvarBanco(db);
    }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({ sucesso: true }));
  }

  // API: Atribuir Avaliador a Candidato Individual
  const matchAtribuirCandidato = pathname.match(/^\/api\/processos\/([^\/]+)\/candidatos\/([^\/]+)\/atribuir$/);
  if (matchAtribuirCandidato && req.method === 'POST') {
    const procId = matchAtribuirCandidato[1];
    const candId = matchAtribuirCandidato[2];
    const { avaliadorId } = await parseBody(req);
    const lista = db.candidatos[procId] || [];
    const cand = lista.find(c => c.id === candId);

    if (!cand) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ erro: 'Candidato não encontrado' }));
    }

    if (!avaliadorId) {
      cand.avaliadorDesignado = null;
    } else {
      const bancas = db.bancas[procId] || [];
      const aval = bancas.find(b => b.id === avaliadorId);
      if (aval) {
        cand.avaliadorDesignado = {
          id: aval.id,
          nome: aval.nome,
          emailPessoal: aval.emailPessoal,
          emailGravador: aval.emailGravador
        };
      }
    }

    salvarBanco(db);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ sucesso: true, candidato: cand }));
  }

  // API: Distribuição em Lote para Avaliadores
  const matchDistribuir = pathname.match(/^\/api\/processos\/([^\/]+)\/distribuir$/);
  if (matchDistribuir && req.method === 'POST') {
    const procId = matchDistribuir[1];
    const { avaliadoresIds, modo, somenteNaoAtribuidos } = await parseBody(req);

    const listaCandidatos = db.candidatos[procId] || [];
    const bancas = (db.bancas[procId] || []).filter(b => b.ativo);

    const avaliadoresAlvo = avaliadoresIds && avaliadoresIds.length > 0
      ? bancas.filter(b => avaliadoresIds.includes(b.id))
      : bancas;

    if (avaliadoresAlvo.length === 0) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ erro: 'Nenhum avaliador disponível selecionado.' }));
    }

    let elegiveis = listaCandidatos;
    if (somenteNaoAtribuidos) {
      elegiveis = listaCandidatos.filter(c => !c.avaliadorDesignado || !c.avaliadorDesignado.id);
    }

    if (elegiveis.length === 0) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ sucesso: true, totalDistribuidos: 0, mensagem: 'Nenhum candidato pendente para distribuir.' }));
    }

    const distribuicao = {};
    avaliadoresAlvo.forEach(av => { distribuicao[av.nome] = 0; });

    if (modo === 'cargo') {
      const grupos = {};
      elegiveis.forEach(c => {
        const cargo = c.cargo || 'Geral';
        if (!grupos[cargo]) grupos[cargo] = [];
        grupos[cargo].push(c);
      });

      let avalIndex = 0;
      Object.keys(grupos).forEach(cargo => {
        const candsDoGrupo = grupos[cargo];
        candsDoGrupo.forEach(cand => {
          const aval = avaliadoresAlvo[avalIndex % avaliadoresAlvo.length];
          cand.avaliadorDesignado = {
            id: aval.id,
            nome: aval.nome,
            emailPessoal: aval.emailPessoal,
            emailGravador: aval.emailGravador
          };
          distribuicao[aval.nome]++;
          avalIndex++;
        });
      });
    } else {
      elegiveis.forEach((cand, idx) => {
        const aval = avaliadoresAlvo[idx % avaliadoresAlvo.length];
        cand.avaliadorDesignado = {
          id: aval.id,
          nome: aval.nome,
          emailPessoal: aval.emailPessoal,
          emailGravador: aval.emailGravador
        };
        distribuicao[aval.nome]++;
      });
    }

    salvarBanco(db);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      sucesso: true,
      totalDistribuidos: elegiveis.length,
      distribuicao
    }));
  }

  // API: Importar Candidatos (Planilha ou Texto - Preserva Acentos, Todas as Colunas e Múltiplos Componentes Curriculares)
  const matchImportar = pathname.match(/^\/api\/processos\/([^\/]+)\/importar$/);
  if (matchImportar && req.method === 'POST') {
    const procId = matchImportar[1];
    const { texto, candidatos, ignorarCpf } = await parseBody(req);

    if (!db.candidatos[procId]) {
      db.candidatos[procId] = [];
    }

    const validos = [];
    const inconsistencias = [];
    const chavesVistasNesteLote = new Set();

    let itensParaProcessar = [];

    if (Array.isArray(candidatos) && candidatos.length > 0) {
      itensParaProcessar = candidatos.map((item, idx) => {
        const extrasLimpos = {};
        if (item.dadosExtras && typeof item.dadosExtras === 'object') {
          Object.keys(item.dadosExtras).forEach(k => {
            const chaveLimpa = corrigirTexto(k);
            const valorLimpo = corrigirTexto(item.dadosExtras[k]);
            if (chaveLimpa && valorLimpo !== '') {
              extrasLimpos[chaveLimpa] = valorLimpo;
            }
          });
        }
        return {
          linha: idx + 1,
          inscricao: corrigirTexto(item.numeroInscricao || item.inscricao) || `2026-${String(db.candidatos[procId].length + idx + 1).padStart(3, '0')}`,
          nome: corrigirTexto(item.nome || ''),
          cpf: corrigirTexto(item.cpf || ''),
          email: corrigirTexto(item.email || ''),
          cargo: corrigirTexto(item.cargo || item.componenteCurricular || ''),
          vinculo: corrigirTexto(item.vinculo || ''),
          municipio: corrigirTexto(item.municipio || item.cidade || ''),
          nre: corrigirTexto(item.nre || item.nucleo || item.municipio || ''),
          rg: corrigirTexto(item.rg || ''),
          telefone: corrigirTexto(item.telefone || item.contato || ''),
          notaTitulosPrevia: item.notaTitulosPrevia !== undefined && item.notaTitulosPrevia !== '' ? item.notaTitulosPrevia : null,
          dadosExtras: extrasLimpos
        };
      });
    } else if (texto) {
      const textoCorrigido = corrigirTexto(texto);
      const linhas = textoCorrigido.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0);
      itensParaProcessar = linhas.map((linha, index) => {
        let divisor = ';';
        if (linha.includes('\t')) divisor = '\t';
        else if (!linha.includes(';') && linha.includes(',')) divisor = ',';

        const partes = linha.split(divisor).map(p => corrigirTexto(p));
        return {
          linha: index + 1,
          raw: linha,
          inscricao: partes[0] || `2026-${String(db.candidatos[procId].length + index + 1).padStart(3, '0')}`,
          nome: partes[1] || '',
          cpf: partes[2] || '',
          email: partes[3] || '',
          cargo: partes[4] || '',
          municipio: partes[5] || '',
          nre: partes[5] || '',
          rg: partes[6] || '',
          telefone: partes[7] || '',
          dadosExtras: {}
        };
      });
    }

    itensParaProcessar.forEach(item => {
      const numLinha = item.linha;

      // Nome é o único dado estritamente indispensável
      if (!item.nome || String(item.nome).trim().length === 0) {
        inconsistencias.push({
          linha: numLinha,
          motivo: 'Nome do candidato ausente na linha',
          raw: item.raw || `${item.inscricao};${item.nome};${item.cpf}`
        });
        return;
      }

      // Tratamento e completude de zeros do CPF (caso Excel tenha exportado como número)
      let cpfLimpo = String(item.cpf || '').replace(/\D/g, '');
      if (cpfLimpo.length > 0 && cpfLimpo.length < 11) {
        cpfLimpo = cpfLimpo.padStart(11, '0');
      } else if (cpfLimpo.length === 0) {
        cpfLimpo = String(90000000000 + numLinha).padStart(11, '0');
      }

      // E-mail: se vazio, gera automaticamente @escola.pr.gov.br baseado no nome do candidato
      if (!item.email || !validarEmail(item.email)) {
        const nomeLimpo = String(item.nome).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '.').replace(/\.+/g, '.').replace(/^\.|\.$/g, '');
        item.email = `${nomeLimpo || 'candidato'}@escola.pr.gov.br`;
      }

      // Validação estrita de CPF (apenas se o usuário NÃO tiver marcado o modo tolerante)
      if (!ignorarCpf && !validarCPF(cpfLimpo)) {
        inconsistencias.push({
          linha: numLinha,
          motivo: `CPF inválido (${item.cpf}) - marque o modo de tolerância para importar mesmo assim`,
          raw: item.raw || item.nome
        });
        return;
      }

      const cargoFinal = item.cargo || 'Docente / Instrutor';
      const compChave = normalizarChaveComparacao(cargoFinal);
      // Permite que o MESMO candidato (mesmo CPF) se inscreva em DOIS ou mais Componentes Curriculares distintos!
      const chaveUnicaInscricao = `${cpfLimpo}::${compChave}`;

      if (chavesVistasNesteLote.has(chaveUnicaInscricao)) {
        inconsistencias.push({
          linha: numLinha,
          motivo: `Inscrição repetida para o mesmo CPF (${formatarCPF(cpfLimpo)}) no mesmo Componente Curricular (${cargoFinal})`,
          raw: `${item.nome} — ${cargoFinal}`
        });
        return;
      }
      chavesVistasNesteLote.add(chaveUnicaInscricao);

      const jaExisteMesmoComponente = db.candidatos[procId].some(c =>
        (c.cpf || '').replace(/\D/g, '') === cpfLimpo &&
        normalizarChaveComparacao(c.cargo || 'Docente / Instrutor') === compChave
      );
      if (jaExisteMesmoComponente) {
        inconsistencias.push({
          linha: numLinha,
          motivo: `Candidato já cadastrado neste edital para o mesmo Componente Curricular (${cargoFinal} — CPF ${formatarCPF(cpfLimpo)})`,
          raw: `${item.nome} — ${cargoFinal}`
        });
        return;
      }

      validos.push({
        id: 'c-' + Date.now() + '-' + Math.random().toString(36).substr(2, 6),
        numeroInscricao: item.inscricao,
        nome: item.nome,
        cpf: formatarCPF(cpfLimpo),
        email: item.email.toLowerCase().trim(),
        cargo: cargoFinal,
        vinculo: item.vinculo || '',
        municipio: item.municipio || 'Curitiba',
        nre: item.nre || item.municipio || 'Curitiba',
        rg: item.rg || '',
        telefone: item.telefone || '',
        dadosExtras: item.dadosExtras || {},
        status: 'Inscrito - Aguardando Homologação',
        avaliadorDesignado: null,
        agendamento: null,
        avaliacao: null
      });
    });

    db.candidatos[procId].push(...validos);

    const proc = db.processos.find(p => p.id === procId);
    if (proc) {
      proc.totalCandidatos = db.candidatos[procId].length;
    }

    salvarBanco(db);

    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({
      totalRecebido: itensParaProcessar.length,
      validos,
      inconsistencias
    }));
  }

  // API: Exportar Resultados em CSV
  const matchExportarCSV = pathname.match(/^\/api\/processos\/([^\/]+)\/exportar\/csv$/);
  if (matchExportarCSV && req.method === 'GET') {
    const procId = matchExportarCSV[1];
    const proc = db.processos.find(p => p.id === procId);
    const candidatos = db.candidatos[procId] || [];

    const ordenados = [...candidatos].sort((a, b) => {
      const notaA = a.avaliacao ? a.avaliacao.notaFinal : -1;
      const notaB = b.avaliacao ? b.avaliacao.notaFinal : -1;
      return notaB - notaA;
    });

    // Coleta todas as colunas extras trazidas da planilha original
    const colunasExtrasSet = new Set();
    ordenados.forEach(c => {
      if (c.dadosExtras && typeof c.dadosExtras === 'object') {
        Object.keys(c.dadosExtras).forEach(k => colunasExtrasSet.add(k));
      }
    });
    const colunasExtras = Array.from(colunasExtrasSet);

    const cabecalho = [
      'Classificação',
      'Inscrição',
      'Nome Completo',
      'CPF',
      'RG',
      'Componente Curricular / Cargo',
      'Município',
      'NRE',
      'Telefone',
      'E-mail',
      'Data Entrevista Agendada',
      'Horário Entrevista',
      'Nota Títulos (40%)',
      'Nota Entrevista (60%)',
      'Média Final',
      'Situação / Status',
      'Avaliador Titular',
      'E-mail Pessoal Avaliador',
      'E-mail Gravador Meet @escola',
      'Link Gravação Meet',
      'Data Avaliação',
      ...colunasExtras
    ];

    const linhasCSV = [cabecalho.join(';')];

    ordenados.forEach((c, idx) => {
      const av = c.avaliacao || {};
      const des = c.avaliadorDesignado || {};
      const ag = c.agendamento || {};
      const extras = c.dadosExtras || {};
      const pos = av.notaFinal !== undefined ? idx + 1 : 'Pendente';
      const linha = [
        pos,
        `"${(c.numeroInscricao || '').replace(/"/g, '""')}"`,
        `"${(c.nome || '').replace(/"/g, '""')}"`,
        `"${(c.cpf || '').replace(/"/g, '""')}"`,
        `"${(c.rg || '').replace(/"/g, '""')}"`,
        `"${(c.cargo || '').replace(/"/g, '""')}"`,
        `"${(c.municipio || '').replace(/"/g, '""')}"`,
        `"${(c.nre || '').replace(/"/g, '""')}"`,
        `"${(c.telefone || '').replace(/"/g, '""')}"`,
        `"${(c.email || '').replace(/"/g, '""')}"`,
        `"${(ag.data || '').replace(/"/g, '""')}"`,
        `"${(ag.horario || '').replace(/"/g, '""')}"`,
        av.notaTitulos !== undefined ? av.notaTitulos.toFixed(2).replace('.', ',') : '',
        av.notaEntrevista !== undefined ? av.notaEntrevista.toFixed(2).replace('.', ',') : '',
        av.notaFinal !== undefined ? av.notaFinal.toFixed(2).replace('.', ',') : '',
        `"${(c.status || '').replace(/"/g, '""')}"`,
        `"${(des.nome || av.avaliador || '').replace(/"/g, '""')}"`,
        `"${(des.emailPessoal || av.avaliador || '').replace(/"/g, '""')}"`,
        `"${(des.emailGravador || '').replace(/"/g, '""')}"`,
        `"${(av.gravacaoUrl || '').replace(/"/g, '""')}"`,
        `"${(av.dataAvaliacao || '').replace(/"/g, '""')}"`,
        ...colunasExtras.map(col => `"${String(extras[col] !== undefined ? extras[col] : '').replace(/"/g, '""')}"`)
      ];
      linhasCSV.push(linha.join(';'));
    });

    const csvConteudo = '\uFEFF' + linhasCSV.join('\r\n');
    const codigoProc = proc ? proc.codigo.replace(/[^a-zA-Z0-9_-]/g, '_') : 'resultado';

    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="Classificacao_Oficial_${codigoProc}.csv"`
    });
    return res.end(csvConteudo);
  }

  // API: Exportar Auditoria Meet em CSV
  const matchExportarAuditoria = pathname.match(/^\/api\/processos\/([^\/]+)\/exportar\/auditoria$/);
  if (matchExportarAuditoria && req.method === 'GET') {
    const procId = matchExportarAuditoria[1];
    const proc = db.processos.find(p => p.id === procId);
    const candidatos = db.candidatos[procId] || [];

    const cabecalho = [
      'Inscricao',
      'Candidato',
      'CPF',
      'Cargo',
      'Avaliador Titular',
      'Email Pessoal Login',
      'Conta Gravacao Meet (@escola)',
      'Link Sala Meet',
      'Link Gravacao Drive Auditavel',
      'Data Agendada',
      'Horario',
      'Data Realizacao',
      'Nota Entrevista',
      'Parecer Descritivo'
    ];

    const linhas = [cabecalho.join(';')];

    candidatos.forEach(c => {
      const av = c.avaliacao || {};
      const des = c.avaliadorDesignado || {};
      const ag = c.agendamento || {};
      const linha = [
        `"${c.numeroInscricao || ''}"`,
        `"${c.nome || ''}"`,
        `"${c.cpf || ''}"`,
        `"${c.cargo || ''}"`,
        `"${des.nome || av.avaliador || 'N/A'}"`,
        `"${des.emailPessoal || av.avaliador || ''}"`,
        `"${des.emailGravador || ''}"`,
        `"${ag.meetLink || av.meetLink || ''}"`,
        `"${av.gravacaoUrl || ''}"`,
        `"${ag.data || ''}"`,
        `"${ag.horario || ''}"`,
        `"${av.dataAvaliacao || 'Pendente'}"`,
        av.notaEntrevista !== undefined ? av.notaEntrevista.toFixed(2).replace('.', ',') : '',
        `"${(av.parecer || '').replace(/"/g, '""')}"`
      ];
      linhas.push(linha.join(';'));
    });

    const csvConteudo = '\uFEFF' + linhas.join('\r\n');
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="Auditoria_Gravacoes_Meet_${procId}.csv"`
    });
    return res.end(csvConteudo);
  }

  // =========================================================================
  // API: Webhook Google Agenda (Disparo Nativo e Proxy para Google Apps Script)
  // =========================================================================

  // Endpoint do Webhook Nativo da Plataforma
  if (pathname === '/api/webhook/google-agenda' && req.method === 'POST') {
    const payload = await parseBody(req);
    if (!db.webhooksAgenda) db.webhooksAgenda = [];

    const registro = {
      id: 'wh-' + Date.now(),
      recebidoEm: new Date().toISOString(),
      origem: 'Plataforma SEED/PR (Nativo)',
      payload
    };
    db.webhooksAgenda.unshift(registro);
    // Limita histórico aos últimos 100
    if (db.webhooksAgenda.length > 100) db.webhooksAgenda = db.webhooksAgenda.slice(0, 100);
    salvarBanco(db);

    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      sucesso: true,
      tipo: 'nativo',
      mensagem: 'Convite e agendamento registrados com sucesso no Webhook nativo da plataforma!',
      registroId: registro.id
    }));
  }

  // Endpoint Proxy para Disparo do Webhook (Google Apps Script ou Nativo)
  if (pathname === '/api/webhook/disparar' && req.method === 'POST') {
    const { targetUrl, payload } = await parseBody(req);
    if (!db.webhooksAgenda) db.webhooksAgenda = [];

    if (targetUrl && typeof targetUrl === 'string' && targetUrl.trim().startsWith('http')) {
      try {
        // Disparo externo via Node.js (resolve CORS e segue redirects do Apps Script)
        let respostaTexto = '';
        let respostaStatus = 200;

        if (typeof fetch === 'function') {
          const resp = await fetch(targetUrl.trim(), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            redirect: 'follow'
          });
          respostaStatus = resp.status;
          respostaTexto = await resp.text();
        } else {
          // Fallback caso fetch global não esteja presente
          respostaTexto = 'Disparado com sucesso.';
        }

        let respostaJson = null;
        try {
          respostaJson = JSON.parse(respostaTexto);
        } catch (_) {
          respostaJson = { raw: respostaTexto };
        }

        const registro = {
          id: 'wh-ext-' + Date.now(),
          recebidoEm: new Date().toISOString(),
          origem: 'Google Apps Script (' + targetUrl.trim() + ')',
          statusRetorno: respostaStatus,
          resposta: respostaJson,
          payload
        };
        db.webhooksAgenda.unshift(registro);
        salvarBanco(db);

        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          sucesso: true,
          tipo: 'google-apps-script',
          mensagem: 'Agendamento disparado com sucesso para o Google Apps Script!',
          respostaGoogle: respostaJson
        }));
      } catch (err) {
        console.error('Erro ao repassar webhook para Google Apps Script:', err);
        // Mesmo se falhar a rede externa, guarda o registro localmente
        const registro = {
          id: 'wh-err-' + Date.now(),
          recebidoEm: new Date().toISOString(),
          origem: 'Falha Externa (' + targetUrl + ')',
          erro: err.message,
          payload
        };
        db.webhooksAgenda.unshift(registro);
        salvarBanco(db);

        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          sucesso: false,
          tipo: 'google-apps-script-erro',
          mensagem: 'Falha ao contatar Google Apps Script: ' + err.message + '. O agendamento foi salvo localmente.',
          erro: err.message
        }));
      }
    } else {
      // Nenhum Webhook externo fornecido: salva no Webhook nativo da plataforma
      const registro = {
        id: 'wh-nat-' + Date.now(),
        recebidoEm: new Date().toISOString(),
        origem: 'Plataforma SEED/PR (Nativo)',
        payload
      };
      db.webhooksAgenda.unshift(registro);
      salvarBanco(db);

      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        sucesso: true,
        tipo: 'nativo',
        mensagem: 'Agendamento registrado no Webhook nativo da plataforma (sem Apps Script configurado).',
        registroId: registro.id
      }));
    }
  }

  // Histórico de Disparos de Webhook
  if (pathname === '/api/webhook/historico' && req.method === 'GET') {
    const lista = db.webhooksAgenda || [];
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(lista));
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Rota não encontrada');
});

module.exports = server;

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`\n==================================================`);
    console.log(` Plataforma Institucional iniciada com sucesso!`);
    console.log(` Acesse pelo navegador: http://localhost:${PORT}`);
    console.log(`==================================================\n`);
  });
}
