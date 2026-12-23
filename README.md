# N-ruta

App web para mensajeros: pegas varias direcciones y arma la ruta.

**Abrir:** https://heiderserna01-sketch.github.io/n-ruta/

**App Android:** [descargar el instalador](https://heiderserna01-sketch.github.io/n-ruta/descargas/n-ruta.apk). La app de iPhone aún no está en App Store (ver [despliegue](docs/DESPLIEGUE.md)).

## Cuentas

- **Independiente:** crea rutas y se postula a contratos.
- **Empresa o tienda (administrador):** crea mensajeros, les asigna zona (Norte, Sur, Oriente, Occidente), los ve en el mapa en tiempo real, tiene un dashboard con el histórico de entregas por mensajero y publica solicitudes de mensajeros.
- **Mensajero de empresa:** lo crea el administrador; marca ingreso y salida cuando quiera (el administrador ve las horas), y su ubicación va encendida mientras dura.

Con la ruta creada, **Iniciar ruta** deja elegir: Waze o Google Maps (con tráfico en vivo) o el guiado de N-ruta, entrega por entrega, con un botón de audio para ir guiado por voz o en silencio. La guía propia no tiene tráfico y calcula recorridos de carro; la pantalla debe quedar encendida y con la app abierta.

## Cómo está hecha

- Página estática (HTML, CSS y JavaScript), publicada con GitHub Pages desde la rama `gh-pages`.
- Supabase para cuentas, datos y tiempo real. El esquema y las reglas de acceso están en `supabase/migrations`; el registro y la gestión de mensajeros, en `supabase/functions/cuentas`.

Para publicar cambios: `git push origin main main:gh-pages`

Documentación: [arquitectura](docs/ARQUITECTURA.md), [despliegue y configuración](docs/DESPLIEGUE.md), [plan y avance](docs/PLAN.md).

## Probar en tu computador

```
node servidor.js
```

Abre http://localhost:5173 (en Windows también sirve `iniciar.bat`). Usa la misma base de datos que la página publicada.

## Pruebas

```
node prueba.js            # rutas, direcciones y cola del histórico
node prueba-base.js       # migraciones y permisos en un Postgres local (ver docs/DESPLIEGUE.md)
node prueba-supabase.js   # permisos; necesita un proyecto de pruebas (ver docs/DESPLIEGUE.md)
```

## Antes de usarlo con clientes

- La ubicación se comparte durante el turno (en el navegador, solo con la página en pantalla). El mensajero debe estar informado y autorizarlo. De la ubicación se guarda únicamente la última posición. De cada entrega marcada se guardan la dirección, la nota, el punto y la hora.
- Se tratan datos personales y ubicación: hace falta una política de tratamiento de datos (Ley 1581 de 2012) y autorización de los mensajeros.
- El registro es abierto: no se verifica el correo ni que la empresa sea real. No hay recuperación de contraseña.
- Los mapas, el buscador y las rutas usan servicios gratuitos (OpenStreetMap, ArcGIS, OSRM). Revisa sus condiciones antes de un uso comercial.
- El plan gratuito de Supabase pausa el proyecto si pasa un tiempo sin uso; se reactiva desde su panel.
- Los contratos registran un acuerdo de contacto; no reemplazan un contrato legal.
