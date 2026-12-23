# Plan y registro de avance

## Diagnóstico

N-ruta es hoy un producto pequeño que funciona: rutas optimizadas, guiado, ubicación en vivo, histórico, dashboard y contratos básicos, con datos aislados por empresa. No es todavía un SaaS vendible: le faltan el modelo de **pedidos** (base de casi todo lo demás), planes y pagos, recuperación de contraseña, cumplimiento de datos personales, copias de seguridad y proveedores con licencia comercial.

| # | Módulo pedido | Estado | Existe | Falta |
| --- | --- | --- | --- | --- |
| 1 | Auditoría | Hecho | Estos documentos | |
| 2 | Diseño | Parcial | Claro/oscuro, móvil, mapas, KPIs | Panel lateral, tablas, filtros, notificaciones, marca completa |
| 3 | Roles y multiempresa | Parcial | 3 roles, aislamiento por RLS | Superadmin, coordinador, destinatario, invitaciones, recuperación, auditoría |
| 4 | Empresas | Parcial | Mensajeros, 4 zonas fijas, histórico | Sucursales, vehículos, pedidos, clientes, asignaciones, incidencias, reportes, Excel/CSV |
| 5 | Optimización | Parcial | Ubicar, ordenar, distancia y tiempo, reordenar pendientes | Destino distinto, ventanas, prioridades, capacidad, varias rutas, adaptador de proveedor |
| 6 | GPS | Parcial | Interruptor de consentimiento, última posición en vivo | Registro del consentimiento, recorrido, pausa, conservación configurable |
| 7 | App del mensajero | Parcial | Móvil, guiado, cola de entregas sin señal | Rutas asignadas, inicio y fin, estados, incidencias, disponibilidad, app sin conexión |
| 8 | Evidencias | Falta | | Foto, firma, receptor, motivos |
| 9 | Asignación | Falta | | Sugerencias y aprobación |
| 10 | Seguimiento del cliente | Falta | | Enlace temporal, estados, ETA |
| 11 | WhatsApp y notificaciones | Falta | | API oficial, correo, avisos internos |
| 12 | Conecta | Parcial | Ofertas, postulaciones, contacto tras acuerdo | Perfiles, filtros, valoraciones, modelo legal |
| 13 | Intelligence | Falta | | Requiere datos acumulados |
| 14 | Gastos | Falta | | Costos, pagos, rentabilidad |
| 15 | Estadísticas | Parcial | Entregas por día, hora, mensajero y zona | Fallidas, tiempos, distancias, costos, sucursales |
| 16 | Suscripciones y pagos | Falta | | Planes, límites, pasarela, webhooks |
| 17 | Superadministrador | Falta | | Panel completo |
| 18 | Seguridad | Parcial | RLS, secretos fuera del navegador, CSP e integridad | Límite de intentos, auditoría, copias, Ley 1581 |
| 19 | Calidad | Parcial | Pruebas de lógica y permisos, migraciones | Entorno de pruebas, pruebas de interfaz, registros de errores |
| 20 | Comercialización | Falta | | Landing, planes, preguntas, demostración |

## Orden propuesto

Se respeta tu orden, con tres adelantos: la protección de datos personales, el límite de intentos y las pruebas de aislamiento entran en la fase 2 (no en la 8), porque cada fase posterior guarda datos nuevos.

| Fase | Contenido | Depende de |
| --- | --- | --- |
| 1. Auditoría y estabilización | Terminada | |
| 2. Identidad, acceso y multiempresa | Entorno de pruebas; marca y panel lateral; superadmin y coordinador; invitaciones y recuperación; auditoría; política de datos y consentimiento; límite de intentos | Entorno de pruebas, correo |
| 3. Pedidos y rutas | Sucursales, clientes, vehículos, pedidos, importación y exportación, rutas múltiples, ventanas y capacidad, adaptador de mapas | Proveedor de mapas |
| 4. Operación en la calle | Estados e incidencias, evidencias, asignación sugerida, seguimiento público, modo sin conexión | Fase 3 |
| 5. Conecta | Perfiles, filtros, acuerdos, valoraciones | Fase 2 y revisión legal |
| 6. Estadísticas, gastos e inteligencia | Indicadores, costos, recomendaciones explicadas | Datos de fases 3 y 4 |
| 7. Pagos y administración global | Planes, límites, pasarela, panel superadministrador | Pasarela y hosting comercial |
| 8. Cierre | Pruebas completas, revisión de seguridad, despliegue y landing | Todo lo anterior |

Cada fase termina con pruebas, documentación al día y tu revisión.

## Decisiones pendientes

| Decisión | Opciones | Se necesita para |
| --- | --- | --- |
| Entorno de pruebas | Base local con Docker (gratis, hay que instalarlo) o Supabase Pro (desde US$25/mes por organización, más el cómputo de cada proyecto adicional; incluye copias diarias) | Empezar la fase 2 |
| Correo y dominio | Proveedor SMTP propio; dominio de N-ruta | Recuperación e invitaciones (fase 2) |
| Responsable de los datos | Nombre o razón social y correo de contacto para la política | Fase 2 |
| Proveedor de mapas y direcciones | Uno con licencia comercial y costo por uso | Fase 3 |
| Hosting | Uno que permita un SaaS comercial | Antes de cobrar |

## Registro de avance

### Terminado
- Rutas desde varias direcciones, orden optimizado, enlaces a Google Maps y Waze.
- Cuentas independiente, empresa y mensajero; zonas; ubicación en tiempo real.
- Contratos, dashboard, histórico por mensajero, guiado con voz.
- **Fase 1:**
  - Una entrega rechazada ya no bloquea el envío de las siguientes.
  - "Reordenar" parte de la última entrega y respeta "regresar al punto de partida".
  - "Mi ubicación" se consulta al crear la ruta, no se reutiliza la de otro día.
  - La navegación ya no repite peticiones sin pausa cuando falla el servidor de rutas.
  - Política de seguridad de contenido, integridad de librerías y atribución de OSRM.
  - Configuración central en `config.js`; migraciones separadas; la prueba de permisos ya no apunta a producción.

- **Tráfico al iniciar ruta:** panel "Antes de salir" con Waze y Google Maps (tráfico en vivo).

- Logo, tema azul noche y centro de operaciones para la empresa.

### Publicado, falta probar en la calle
- **Turno laboral**: ingreso y salida sin horario (el administrador ve las horas), ubicación obligatoria en turno, control del administrador. Falta el recorrido completo con un mensajero y un celular.
- **App Android** (`descargas/n-ruta.apk`): el envío en segundo plano se probó en un emulador contra un servidor de prueba (pantalla apagada, ahorro de batería, otra app al frente y app cerrada). Falta un teléfono real. En el emulador, el componente web de Android falló una vez al liberar memoria con la app ya cerrada y el turno terminado; no afecta el envío.
- **App de iPhone**: compiló y pasó la prueba en un iPhone simulado (GitHub) el 2026-12-22. Falta un iPhone real y la cuenta de Apple.

### Pendiente
- Aplicar la migración `rastreo` para que las apps envíen en segundo plano con datos reales.
- Publicar en Google Play y App Store (cuentas, política de privacidad, fichas).
- Conectar TomTom (falta la clave) para ver el tráfico dentro del mapa de N-ruta.
Fases 2 a 8, según la tabla de arriba.
