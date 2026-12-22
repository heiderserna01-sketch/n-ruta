// Servidor de N-ruta. Uso: node servidor.js
const http = require('http');
const fs = require('fs');
const path = require('path');
const abrir = require('./db.js');
const crearApi = require('./api.js');

const PUBLICOS = ['index.html', 'styles.css', 'logic.js', 'app.js', 'cuenta.js', 'equipo.js', 'contratos.js'];
const TIPOS = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };

function crearServidor(baseDatos = path.join(__dirname, 'datos', 'n-ruta.db')) {
  const api = crearApi(abrir(baseDatos));
  return http.createServer((req, res) => {
    const url = req.url.split('?')[0];
    if (url.startsWith('/api/')) return api(req, res, url);
    const nombre = url === '/' ? 'index.html' : url.slice(1);
    if (!PUBLICOS.includes(nombre)) return res.writeHead(404).end('No encontrado');
    res.writeHead(200, { 'Content-Type': `${TIPOS[path.extname(nombre)]}; charset=utf-8` });
    fs.createReadStream(path.join(__dirname, nombre)).pipe(res);
  });
}

module.exports = crearServidor;

if (require.main === module) {
  const puerto = Number(process.env.PORT) || 5173;
  crearServidor().listen(puerto, process.env.HOST || '127.0.0.1', () =>
    console.log(`N-ruta abierto en http://localhost:${puerto}`));
}
