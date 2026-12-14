const dados = require('../dados_plataforma.json');

module.exports = (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const url = req.url || '';

  if (url.includes('/candidatos')) {
    const parts = url.split('/');
    const pIdx = parts.indexOf('processos');
    const procId = (pIdx !== -1 && parts[pIdx + 1]) ? parts[pIdx + 1] : 'proc-1';
    const cands = dados.candidatos[procId] || dados.candidatos['proc-1'] || [];
    return res.status(200).json(cands);
  }

  if (url.includes('/processos')) {
    const procs = dados.processos.map(p => ({
      ...p,
      totalCandidatos: (dados.candidatos[p.id] || []).length
    }));
    return res.status(200).json(procs);
  }

  return res.status(200).json({ status: 'ok', processos: dados.processos });
};
