// Base de datos SQLite (incluida en Node 22.13+).
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const ESQUEMA = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS empresas (
  id INTEGER PRIMARY KEY,
  nombre TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('mensajeria', 'tienda')),
  ciudad TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY,
  nombre TEXT NOT NULL,
  correo TEXT NOT NULL UNIQUE,
  telefono TEXT NOT NULL DEFAULT '',
  ciudad TEXT NOT NULL,
  vehiculo TEXT NOT NULL DEFAULT '',
  clave TEXT NOT NULL,
  rol TEXT NOT NULL CHECK (rol IN ('admin', 'mensajero', 'independiente')),
  empresa_id INTEGER REFERENCES empresas(id),
  zona TEXT NOT NULL DEFAULT '',
  activo INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS sesiones (
  token TEXT PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  expira INTEGER NOT NULL
);

-- Solo la última posición de cada mensajero: no se guarda historial de recorridos.
CREATE TABLE IF NOT EXISTS posiciones (
  usuario_id INTEGER PRIMARY KEY REFERENCES usuarios(id),
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  total INTEGER NOT NULL DEFAULT 0,
  entregadas INTEGER NOT NULL DEFAULT 0,
  actualizado INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ofertas (
  id INTEGER PRIMARY KEY,
  empresa_id INTEGER NOT NULL REFERENCES empresas(id),
  titulo TEXT NOT NULL,
  descripcion TEXT NOT NULL,
  zona TEXT NOT NULL DEFAULT '',
  fecha TEXT NOT NULL,
  pago TEXT NOT NULL,
  cupos INTEGER NOT NULL,
  estado TEXT NOT NULL DEFAULT 'abierta' CHECK (estado IN ('abierta', 'completa', 'cerrada'))
);

CREATE TABLE IF NOT EXISTS postulaciones (
  id INTEGER PRIMARY KEY,
  oferta_id INTEGER NOT NULL REFERENCES ofertas(id),
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  mensaje TEXT NOT NULL DEFAULT '',
  estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'aceptada', 'rechazada', 'retirada')),
  UNIQUE (oferta_id, usuario_id)
);
`;

module.exports = function abrir(archivo) {
  if (archivo !== ':memory:') fs.mkdirSync(path.dirname(archivo), { recursive: true });
  const db = new DatabaseSync(archivo);
  db.exec(ESQUEMA);
  return db;
};
