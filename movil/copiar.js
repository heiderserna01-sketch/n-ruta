// Copia a www/ la misma web que se publica: index.html y los archivos locales que carga.
const fs = require('fs');
const path = require('path');

const raiz = path.join(__dirname, '..');
const www = path.join(__dirname, 'www');
const pagina = fs.readFileSync(path.join(raiz, 'index.html'), 'utf8');
const locales = [...pagina.matchAll(/(?:src|href)="((?:img\/)?[\w-]+\.(?:js|css|png))"/g)].map((m) => m[1]);

fs.rmSync(www, { recursive: true, force: true });
fs.mkdirSync(www);
fs.mkdirSync(path.join(www, 'img'));
for (const archivo of ['index.html', ...locales]) fs.copyFileSync(path.join(raiz, archivo), path.join(www, archivo));
console.log(`Copiados ${locales.length + 1} archivos a movil/www`);
