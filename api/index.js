const server = require('../server');

module.exports = (req, res) => {
  if (req.headers['x-matched-path']) {
    const query = req.url && req.url.includes('?') ? req.url.substring(req.url.indexOf('?')) : '';
    req.url = req.headers['x-matched-path'] + query;
  }
  server.emit('request', req, res);
};
