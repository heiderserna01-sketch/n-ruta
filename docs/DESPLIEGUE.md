# Despliegue y configuración

## Configuración y variables de entorno

| Dónde | Nombre | Para qué | ¿Secreto? |
| --- | --- | --- | --- |
| `config.js` | `supabaseUrl`, `supabaseKey` | Proyecto de Supabase (clave *publishable*) | No |
| `config.js` | `geocodificador`, `enrutador`, `teselas` | Proveedores de mapas | No |
| Edge Function | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Las entrega Supabase automáticamente | **Sí** |
| Edge Function `trafico` | `TOMTOM_API_KEY` | Tráfico en el mapa | **Sí** |
| `prueba-supabase.js` | `NR_SUPABASE_URL`, `NR_SUPABASE_KEY` | Proyecto **de pruebas** | No |
| `servidor.js` | `PORT` (5173), `HOST` (127.0.0.1) | Servidor local | No |

`config.js` se descarga en el navegador de cualquiera: nunca debe llevar secretos. Los secretos de integraciones futuras (WhatsApp, pagos, correo, IA) van como secretos de las Edge Functions.

Si cambias un proveedor en `config.js`, agrégalo a la `Content-Security-Policy` de `index.html`; si no, el navegador lo bloquea. Si cambias la versión de Leaflet o supabase-js, actualiza su `integrity`:

```
curl -sL URL | openssl dgst -sha384 -binary | openssl base64 -A
```

## Conectar el tráfico

1. Crea una cuenta en <https://developer.tomtom.com> (el plan gratuito [no pide tarjeta](https://developer.tomtom.com/pricing) e incluye 20.000 rutas al mes) y copia la clave.
2. En Supabase, proyecto `n-ruta`, **Edge Functions → Secrets**, agrega `TOMTOM_API_KEY` con esa clave.
3. En N-ruta toca **Iniciar ruta**: debe aparecer el tiempo con tráfico y los trancones en el mapa.

La clave no va en el código ni en `config.js`.

## Probar la base sin tocar Supabase

```
npm install --no-save @electric-sql/pglite@0.3
node prueba-base.js
```

## Publicar

Si una versión necesita una migración nueva, aplícala antes de publicar. La de turnos (`20261222171129_turnos.sql`) se aplicó sin copia completa previa porque solo agrega; se deshace con `supabase/reversas/turnos.sql`, que borra los registros de turnos.

```
node prueba.js
git push origin main main:gh-pages
```

GitHub Pages sirve **todos** los archivos del repositorio, incluida esta carpeta.

## Base de datos desde cero

1. Crea un proyecto en Supabase.
2. Aplica en orden los archivos de `supabase/migrations/`.
3. Publica `supabase/functions/cuentas` y `supabase/functions/trafico` con la verificación JWT apagada (cada una valida la sesión).
4. Cambia `supabaseUrl` y `supabaseKey` en `config.js`, y el dominio en la CSP de `index.html`.

## Respaldo y reversión

- Código antes de la fase 1: etiqueta `respaldo-antes-fase-1` en GitHub. Para deshacer un cambio publicado: `git revert <commit>` y volver a publicar.
- Base de datos: **el plan gratuito no hace copias automáticas**. Antes de cualquier migración de la fase 2 hace falta una copia (`pg_dump` con la contraseña de la base, o plan de pago).
- Las migraciones actuales son la línea base y no traen reversa. Desde la fase 2, cada migración llevará su reversa, probada en el entorno de pruebas.

## Limitaciones para uso comercial

- [GitHub Pages no permite](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) usarse como alojamiento gratuito de un software comercial como servicio. Antes de cobrar hay que cambiar de hosting.
- Los proveedores de mapas gratuitos tienen condiciones que no sirven para un producto de pago (ver [ARQUITECTURA.md](ARQUITECTURA.md)).
- Supabase gratuito [pausa el proyecto](https://supabase.com/pricing) tras una semana sin uso y admite 2 proyectos activos.
- El correo incluido en Supabase [solo entrega a miembros del equipo](https://supabase.com/docs/guides/auth/auth-smtp): para recuperar contraseñas o invitar usuarios hace falta un SMTP propio.

## Estado de las integraciones

| Integración | Estado | Qué falta |
| --- | --- | --- |
| Supabase (cuentas, datos, tiempo real) | Conectada y probada | Entorno de pruebas y copias |
| ArcGIS, OSRM, OpenStreetMap | Conectadas y probadas | Proveedor con licencia comercial |
| Tráfico (TomTom) | Pendiente de conexión | `TOMTOM_API_KEY`; probada solo con una respuesta simulada |
| Correo (SMTP) | Pendiente de conexión | Cuenta del proveedor y dominio |
| WhatsApp Business Platform | Pendiente de conexión | Cuenta verificada de Meta, número y plantillas aprobadas |
| Pasarela de pagos | Pendiente de conexión | Elegir pasarela y cuenta de comercio |
| Proveedor de IA | Pendiente de conexión | Elegir proveedor y clave |

Las interfaces de cada integración pendiente se construyen en su fase (ver [PLAN.md](PLAN.md)).
