const dados = require('../dados_plataforma.json');

module.exports = (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const procs = dados.processos.map(p => ({
    ...p,
    totalCandidatos: (dados.candidatos[p.id] || []).length
  }));
  return res.status(200).json(procs);
};
