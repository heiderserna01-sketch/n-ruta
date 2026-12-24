// Servidor local de archivos para probar N-ruta. Uso: node servidor.js
// Los datos y las cuentas viven en Supabase (ver datos.js).
const http = require('http');
const fs = require('fs');
const path = require('path');

const PUBLICOS = ['index.html', 'privacidad.html', 'styles.css', 'config.js', 'logic.js', 'datos.js', 'nativo.js', 'historial.js', 'tablero.js', 'progreso.js', 'plataforma.js', 'animo.js', 'navegar.js', 'salida.js', 'turno.js', 'sonido.js', 'pendientes.js', 'rutaviva.js', 'rutasvivas.js', 'mihistorial.js', 'app.js', 'cuenta.js', 'equipo.js', 'contratos.js', 'img/favicon.png', 'img/icono-180.png', 'img/logo.png', 'img/marca.png'];
const TIPOS = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png' };
const puerto = Number(process.env.PORT) || 5173;

http
  .createServer((req, res) => {
    const url = req.url.split('?')[0];
    const nombre = url === '/' ? 'index.html' : url.slice(1);
    if (!PUBLICOS.includes(nombre)) return res.writeHead(404).end('No encontrado');
    const tipo = TIPOS[path.extname(nombre)];
    res.writeHead(200, { 'Content-Type': tipo.startsWith('text') ? `${tipo}; charset=utf-8` : tipo });
    fs.createReadStream(path.join(__dirname, nombre)).pipe(res);
  })
  .listen(puerto, process.env.HOST || '127.0.0.1', () => console.log(`N-ruta abierto en http://localhost:${puerto}`));
