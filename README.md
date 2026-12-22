# N-ruta

App web para mensajeros: pegas varias direcciones y arma la ruta.

## Cuentas

- **Independiente:** crea rutas y se postula a contratos.
- **Empresa o tienda (administrador):** crea mensajeros, les asigna zona (Norte, Sur, Oriente, Occidente), los ve en el mapa en tiempo real y publica solicitudes de mensajeros.
- **Mensajero de empresa:** lo crea el administrador; hace rutas y comparte su ubicación.

## Ejecutar

Requiere Node.js 22.13 o superior. No hay dependencias que instalar.

```
node servidor.js
```

Abre http://localhost:5173 (en Windows también sirve `iniciar.bat`).

Variables opcionales: `PORT` y `HOST`. Los datos quedan en `datos/n-ruta.db`.

## Abrir desde GitHub (Codespaces)

[Abrir N-ruta en Codespaces](https://codespaces.new/heiderserna01-sketch/n-ruta)

Arranca el servidor y abre la app en el navegador. Es para pruebas: se detiene tras un rato sin uso, y los datos se pierden si borras el codespace.

## Pruebas

```
node prueba.js
node prueba-api.js
```

## Antes de usarlo en producción

- Publicarlo con `https`: sin eso el GPS no funciona en el celular. El proxy debe enviar `X-Forwarded-Proto: https`.
- La ubicación se comparte solo mientras el mensajero la activa y tiene la app abierta. Se guarda únicamente la última posición.
- Se tratan datos personales y ubicación: hace falta una política de tratamiento de datos (Ley 1581 de 2012) y autorización de los mensajeros.
- Los mapas, el buscador y las rutas usan servicios gratuitos (OpenStreetMap, ArcGIS, OSRM). Revisa sus condiciones antes de un uso comercial.
- Los contratos registran un acuerdo de contacto; no reemplazan un contrato legal.
- No hay recuperación de contraseña por correo ni verificación de las empresas que se registran.
