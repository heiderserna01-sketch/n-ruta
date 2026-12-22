// Hace de Supabase en la prueba de iPhone: anota cada envío y responde false cuando existe "fin".
const http = require('http');
const fs = require('fs');

http.createServer((req, res) => {
  let cuerpo = '';
  req.on('data', (d) => (cuerpo += d));
  req.on('end', () => {
    fs.appendFileSync('envios.log', JSON.stringify({ t: Date.now(), ruta: req.url, cuerpo }) + '\n');
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(fs.existsSync('fin') ? 'false' : 'true');
  });
}).listen(8787, '127.0.0.1');
