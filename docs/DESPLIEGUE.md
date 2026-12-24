# Despliegue y configuración

## Configuración y variables de entorno

| Dónde | Nombre | Para qué | ¿Secreto? |
| --- | --- | --- | --- |
| `config.js` | `supabaseUrl`, `supabaseKey` | Proyecto de Supabase (clave *publishable*) | No |
| `config.js` | `geocodificador`, `enrutador`, `teselas` | Proveedores de mapas | No |
| Edge Function | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Las entrega Supabase automáticamente | **Sí** |
| Edge Function `trafico` | `TOMTOM_API_KEY` | Tráfico en el mapa | **Sí** |
| Edge Function `cuentas` | `RESEND_API_KEY`, `CORREO_REMITENTE` | Correos de bienvenida y recuperación de contraseña | **Sí** |
| Edge Function `cuentas` | `SITIO_URL` (opcional) | Página pública a la que lleva el enlace del correo; por defecto la de GitHub Pages | No |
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

## Conectar el correo (bienvenida y recuperar contraseña)

1. Crea una cuenta en <https://resend.com> y verifica un dominio propio. Sin dominio verificado, Resend solo entrega al correo de la cuenta de Resend, y los usuarios no recibirían nada.
2. En Supabase, **Edge Functions → Secrets**, agrega `RESEND_API_KEY` y `CORREO_REMITENTE` (por ejemplo `N-ruta <hola@tudominio.com>`).
3. En Supabase, **Authentication → URL Configuration → Redirect URLs**, agrega la página pública (`https://heiderserna01-sketch.github.io/n-ruta/`). Sin eso, el enlace del correo no devuelve a N-ruta.
4. Vuelve a publicar la función `cuentas`.

Al registrarse se comprueba que el dominio del correo exista y reciba mensajes (registros MX); no se puede saber si el buzón concreto existe, por eso se envía la bienvenida. Un fallo del correo no cancela el registro. «¿Olvidaste tu contraseña?» responde igual exista o no la cuenta, manda un correo por minuto como máximo por cuenta y el enlace es de un solo uso (1 hora).

## Probar la base sin tocar Supabase

```
npm install --no-save @electric-sql/pglite@0.3
node prueba-base.js
```

## Publicar

Si una versión necesita una migración nueva, aplícala antes de publicar. La de turnos (`20261222171129_turnos.sql`) se aplicó sin copia completa previa porque solo agrega; se deshace con `supabase/reversas/turnos.sql`, que borra los registros de turnos.

El dashboard del independiente (`20261222190000_progreso_independiente.sql`) guarda sus entregas sin empresa y sus rutas, y solo él las ve. También solo agrega; se deshace con `supabase/reversas/progreso.sql`, que **borra** las rutas guardadas y las entregas de independientes.

**Super admin** (`20261222210000_superadmin.sql`): una cuenta con permiso en `public.superadmins` ve la pestaña *Plataforma*: todas las cuentas (editar, restablecer contraseña, desactivar y eliminar cuentas o empresas), estadísticas, mensajeros en turno en el mapa (nunca direcciones de entrega) y el registro de esas acciones. Requiere además `20261224150000_superadmin_gestion.sql` y la función `cuentas` publicada. El permiso solo se da desde la base, nunca desde la app; la cuenta conserva su rol:

```sql
insert into public.superadmins (usuario_id) select id from public.perfiles where correo = 'correo@del.superadmin';
-- quitarlo: delete from public.superadmins where usuario_id = (select id from public.perfiles where correo = 'correo@del.superadmin');
```

Se deshace con `supabase/reversas/superadmin_gestion.sql` (gestión y estadísticas) y `supabase/reversas/superadmin.sql` (borra solo los permisos).

```
node prueba.js
git push origin main main:gh-pages
```

GitHub Pages sirve **todos** los archivos del repositorio, incluida esta carpeta.

## Apps de Android y iPhone

Las dos usan la misma web (`movil/copiar.js` la copia a `movil/www`) y agregan el envío de ubicación durante el turno. Después de cambiar la web hay que volver a generarlas.

**Para que envíen la ubicación con la pantalla apagada** la base necesita la migración `rastreo` (`supabase/migrations/rastreo.sql`, se deshace con `supabase/reversas/rastreo.sql`). Sin ella la app usa la ubicación del navegador, que solo funciona en pantalla.

### Android

```
cd movil && npm ci && npm run preparar
cd android && ./gradlew assembleRelease     # necesita Android Studio
```

El instalador queda en `movil/android/app/build/outputs/apk/release/`. Para publicarlo se copia a `descargas/n-ruta.apk`, subiendo antes `versionCode` en `app/build.gradle`.

**Firma:** la llave está fuera del repositorio, en `<carpeta del usuario>/n-ruta-firma/` (`n-ruta.keystore` y `firma.properties`). **Haz copia de esa carpeta:** sin ella no se pueden publicar actualizaciones de la app instalada. Nunca la subas a GitHub.

**Google Play:** cuenta de desarrollador (US$25, un pago). Las cuentas personales nuevas deben hacer una [prueba cerrada con 12 personas durante 14 días](https://support.google.com/googleplay/android-developer/answer/14151465) antes de publicar. Play pide el paquete `.aab` (`./gradlew bundleRelease`), una política de privacidad publicada y declarar el uso de ubicación en primer plano con su video.

### iPhone

`.github/workflows/ios.yml` compila la app y la prueba en un iPhone simulado en cada cambio de `movil/`: envío al frente y en segundo plano, y apagado al terminar el turno. No la firma ni la publica. Usa la Mac `macos-26-intel` (Xcode 26) porque GitHub no asignó las ARM; si la prueba no llega a ejecutarse, revisa que la máquina esté disponible.

Para App Store o TestFlight hace falta la [cuenta de Apple Developer](https://developer.apple.com/support/enrollment/) (US$99 al año) y una Mac para firmar. Capacitor 9 pide Xcode 27, aunque la prueba compiló con Xcode 26 (`npm run preparar-ios` y abrir `movil/ios/App/App.xcodeproj` en una Mac, o agregar la firma al flujo de GitHub con los certificados como secretos).

A diferencia de Android, si la persona cierra la app deslizándola, iPhone deja de enviar la ubicación.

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
