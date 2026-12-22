// Servidor local de archivos para probar N-ruta. Uso: node servidor.js
// Los datos y las cuentas viven en Supabase (ver datos.js).
const http = require('http');
const fs = require('fs');
const path = require('path');

const PUBLICOS = ['index.html', 'styles.css', 'config.js', 'logic.js', 'datos.js', 'historial.js', 'tablero.js', 'navegar.js', 'salida.js', 'turno.js', 'app.js', 'cuenta.js', 'equipo.js', 'contratos.js'];
const TIPOS = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };
const puerto = Number(process.env.PORT) || 5173;

http
  .createServer((req, res) => {
    const url = req.url.split('?')[0];
    const nombre = url === '/' ? 'index.html' : url.slice(1);
    if (!PUBLICOS.includes(nombre)) return res.writeHead(404).end('No encontrado');
    res.writeHead(200, { 'Content-Type': `${TIPOS[path.extname(nombre)]}; charset=utf-8` });
    fs.createReadStream(path.join(__dirname, nombre)).pipe(res);
  })
  .listen(puerto, process.env.HOST || '127.0.0.1', () => console.log(`N-ruta abierto en http://localhost:${puerto}`));
