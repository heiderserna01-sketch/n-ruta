# Arquitectura de N-ruta

Estado al cierre de la fase 1 (auditoría y estabilización), 22 de diciembre de 2026.

## Tecnologías

| Capa | Tecnología | Notas |
| --- | --- | --- |
| Interfaz | HTML, CSS y JavaScript sin framework ni compilación | Sin `package.json` ni dependencias instaladas |
| Mapas | Leaflet 1.9.4 (unpkg) con teselas de OpenStreetMap | Con verificación de integridad (SRI) |
| Cliente de datos | supabase-js 2.121.0 (jsDelivr) | Con SRI |
| Cuentas y datos | Supabase: Auth, Postgres 17 con RLS, Realtime, 2 Edge Functions (Deno) | Proyecto `sberxcciqramfewgtayg`, us-east-1, plan gratuito |
| Publicación | GitHub Pages desde la rama `gh-pages` | Ver limitación en [DESPLIEGUE.md](DESPLIEGUE.md) |

**Decisión:** se conserva el stack. Para las fases 2 a 4 alcanza: la lógica sensible puede vivir en Postgres (RLS, funciones) y en Edge Functions. Se revisará si la interfaz necesita un paso de compilación cuando haya muchas pantallas (tablas, filtros, superadministrador).

```mermaid
flowchart LR
  N[Navegador: N-ruta] -->|Auth, REST, RPC, Realtime| S[(Supabase Postgres + RLS)]
  N -->|registro y gestión de mensajeros| F[Edge Function cuentas]
  F -->|clave de servicio| S
  N --> G[ArcGIS: ubicar direcciones]
  N --> O[OSRM: matriz y recorridos]
  N --> T[OpenStreetMap: mapa]
  N -->|vista previa con tráfico| R[Edge Function trafico]
  R -.->|pendiente de clave| TT[TomTom]
```

## Módulos

Los scripts son clásicos y comparten variables globales; el orden en `index.html` importa.

| Archivo | Responsabilidad |
| --- | --- |
| `config.js` | Direcciones de Supabase y de los proveedores de mapas |
| `logic.js` | Lógica pura: direcciones colombianas, optimización del orden, giros, avance sobre la ruta |
| `datos.js` | Cliente de Supabase y traducción de operaciones (`pedir`) |
| `app.js` | Ruta del día: ubicar, ordenar, trazar, lista y mapa |
| `historial.js` | Cola de entregas marcadas; reintenta sin señal |
| `navegar.js` | Modo "Iniciar ruta": guiado con voz |
| `salida.js` | Panel "Antes de salir": tráfico en el mapa y con qué navegar |
| `turno.js` | Turno laboral del mensajero; enciende y apaga la ubicación |
| `tablero.js` | Dashboard e histórico por mensajero |
| `equipo.js` | Mensajeros, zonas y mapa en tiempo real |
| `contratos.js` | Solicitudes de mensajeros y postulaciones |
| `cuenta.js` | Acceso, registro, menú por rol, ubicación compartida, tema |
| `nativo.js` | Puente con las apps: envío de ubicación, voz, pantalla encendida |
| `movil/` | Apps de Android e iPhone (Capacitor sobre la misma web) |
| `servidor.js` | Servidor local de archivos (lista blanca) |

## Roles y pantallas

| Rol (`perfiles.rol`) | Pantallas | Cómo se crea |
| --- | --- | --- |
| `admin` (empresa o tienda) | Dashboard, Mensajeros, Contratos, Cuenta | Registro público |
| `mensajero` | Mi ruta, Cuenta | Lo crea su empresa |
| `independiente` | Mi ruta, Contratos, Cuenta | Registro público |

## Puntos de acceso

### Edge Function `POST /functions/v1/cuentas`

`verify_jwt` está apagado; la función valida el token por su cuenta en las acciones de empresa.

| `accion` | Quién | Datos |
| --- | --- | --- |
| `registro` | Público | `tipo` (`independiente`/`empresa`), `nombre`, `correo`, `clave`, `telefono`, `ciudad`; empresa: `empresa`, `tipoEmpresa`; independiente: `vehiculo` |
| `crear-mensajero` | `admin` | `nombre`, `correo`, `clave`, `telefono`, `zona`, `vehiculo` |
| `editar-mensajero` | `admin` de la misma empresa | `id` y alguno de `zona`, `activo`, `clave` |

### Edge Function `POST /functions/v1/trafico`

Solo usuarios con sesión y cuenta activa. Recibe `vehiculo` (`two-wheeler` o `driving`) y `puntos` (`lat`, `lng`; de 2 a 82). Devuelve `metros`, `segundos`, `demora`, `linea` y `tramos` congestionados, o `{"pendiente": true}` si no hay clave. No guarda nada.

### Datos (API REST de Supabase, protegida por RLS)

| Recurso | Operaciones que usa la app |
| --- | --- |
| `perfiles`, `empresas` | Lectura |
| `posiciones` | Guardar/borrar la propia (mensajero); lectura (admin) |
| `entregas` | Alta y "deshacer" (mensajero); lectura (mensajero la suya, admin la de su empresa) |
| `ofertas` | Publicar y cerrar (admin) |
| `postulaciones` | Postularse y retirar (independiente); aceptar/rechazar (admin) |
| `rpc/contratos` | Listado con contactos visibles solo si hay acuerdo |

Tiempo real (`postgres_changes`): canales `posiciones` y `entregas`, con sondeo de respaldo (15 s y 10 s).

## Base de datos

Migraciones en `supabase/migrations/`, con las mismas versiones que las aplicadas en el proyecto (no se comparó el texto SQL guardado en el servidor; las columnas y restricciones en vivo sí coinciden).

| Tabla | Contenido | Claves |
| --- | --- | --- |
| `empresas` | nombre, tipo, ciudad | |
| `perfiles` | datos y rol de cada usuario | `id` = `auth.users.id`; `empresa_id` nulo solo si es independiente |
| `posiciones` | **solo la última** posición de cada mensajero | `usuario_id` |
| `entregas` | histórico: dirección, nota, punto, hora | única por `(usuario_id, clave)` |
| `ofertas` | solicitudes de mensajeros | |
| `postulaciones` | respuestas a ofertas | única por `(oferta_id, usuario_id)` |

El aislamiento entre empresas se hace con RLS sobre `privado.mi_rol()` y `privado.mi_empresa()`; un usuario desactivado no tiene rol. El disparador `validar_respuesta` impide responder dos veces o superar los cupos.

### Turno laboral

Migración `turnos` (tabla `turnos`, columnas `turno_entrada` y `turno_salida` en `perfiles`). Se escribe solo con dos funciones:

| Función (`rpc`) | Quién | Regla |
| --- | --- | --- |
| `asignar_turno(mensajero, entrada, salida)` | `admin` | De 8 a 10 horas; admite turnos nocturnos |
| `marcar_turno(accion, mensajero)` | `mensajero` | Un ingreso por día; la salida solo al cumplir el turno |
| `marcar_turno(accion, mensajero)` | `admin` | Ingreso o salida en cualquier momento |

La base solo acepta la ubicación con un turno abierto y no deja borrarla mientras dure. Si nadie marca la salida, el turno vence 2 horas después de cumplido. El mensajero no tiene interruptor y no puede cerrar sesión con un turno abierto. En el navegador, con la página fuera de pantalla no se envía ubicación: el administrador ve "Sin señal".

**En las apps** (pendiente de la migración `rastreo`), un servicio propio (`RastreoService.java`, `Rastreo.swift`) envía cada 10 s con la pantalla apagada o con Waze al frente. No usa la sesión: al iniciar el turno la app pide una llave con `crear_llave_rastreo` y el servicio llama `reportar_posicion(llave, …)`, que solo acepta posiciones con el turno abierto y responde `false` cuando termina, con lo que el servicio se apaga. De la llave se guarda solo su huella.

## Datos guardados en el navegador

| Clave de `localStorage` | Contenido |
| --- | --- |
| `sb-…-auth-token` | Sesión de Supabase |
| `n-ruta:<usuario>` | Ruta del día y campos del formulario |
| `n-ruta:cola:<usuario>` | Entregas por enviar |
| `n-ruta:rechazadas:<usuario>` | Entregas que la base rechazó (no se borran) |
| `n-ruta:tema` | Claro u oscuro |

## Integraciones externas

| Servicio | Para qué | Condición relevante |
| --- | --- | --- |
| [ArcGIS World Geocoding](https://developers.arcgis.com/documentation/mapping-apis-and-services/geocoding/services/geocoding-service/) | Ubicar direcciones | Guardar resultados exige `forStorage=true` con cuenta. Hoy se usa sin cuenta y **sí se guardan**: hay que resolverlo |
| [OSRM, servidor de demostración](https://github.com/Project-OSRM/osrm-backend/wiki/Api-usage-policy) | Orden, recorrido y giros | Sin garantías; no puede quedar detrás de un cobro; exige citar la fuente; solo calcula en modo carro |
| [Teselas de OpenStreetMap](https://operations.osmfoundation.org/policies/tiles/) | Mapa | Sin garantías; prohíbe descargar para uso sin conexión |
| Google Maps y Waze | Navegación con tráfico en vivo | Solo enlaces, sin API |
| [TomTom Routing](https://developer.tomtom.com/terms-and-conditions) | Tráfico en la vista previa (**pendiente de clave**) | Sus términos (cláusulas 2.1 y 11.4) excluyen el guiado giro a giro sin acuerdo escrito y limitan el almacenamiento: no se usa en la guía de N-ruta ni se guarda |
| Geolocalización, Wake Lock y voz del navegador | GPS, pantalla encendida, instrucciones | Una web no sigue el GPS con la app cerrada o la pantalla apagada |

**Tráfico.** Al conectar TomTom se le envían las coordenadas del mensajero y de sus paradas (sin direcciones ni nombres): debe figurar en la política de datos. Google no sirve para esto porque [prohíbe usar sus rutas sobre mapas que no son de Google](https://cloud.google.com/maps-platform/terms). Antes de cobrar conviene que TomTom confirme por escrito que la vista previa es un uso permitido en una app que además tiene guiado propio.

## Pruebas

| Comando | Qué cubre |
| --- | --- |
| `node prueba.js` | Direcciones, optimizador contra fuerza bruta, giros, cola del histórico |
| `node prueba-base.js` | Migraciones, reglas de turnos, permisos y reversa en un Postgres local |
| `node prueba-supabase.js` | Permisos, aislamiento entre empresas y contratos. Requiere un proyecto de pruebas |

No hay todavía pruebas de interfaz dentro del repositorio.
