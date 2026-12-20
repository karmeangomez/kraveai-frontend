# KraveAI · Módulo de vistas de YouTube

Módulo independiente, listo para abrir como página o pegar dentro de KraveAI.

## Incluye

- Paquetes de 1,000 a 100,000 vistas con precios editables.
- Cantidad personalizada y velocidad natural o rápida.
- Validación de enlaces `youtube.com`, `youtu.be`, Shorts y Live.
- Miniatura automática del video.
- Creación de pedidos, búsqueda por ID/enlace, progreso y estados.
- Modo prueba local sin enviar nada a un proveedor.
- Proxy seguro de Netlify para proveedores SMM compatibles con API v2.

## Probar

Abre `index.html` o sirve la carpeta con cualquier servidor estático. Por defecto está en **modo prueba**: los pedidos se guardan en `localStorage` del navegador y el botón **Actualizar** simula el avance.

## Conectar un proveedor real

1. Sube esta carpeta a Netlify para que exista `netlify/functions/smm-provider.js`.
2. En Netlify crea estas variables privadas:
   - `SMM_PROVIDER_URL`: URL API v2 del proveedor.
   - `SMM_PROVIDER_API_KEY`: clave privada del proveedor.
3. En `config.js` coloca el ID del servicio de vistas de YouTube en `provider.serviceId`.
4. Cambia `provider.demoMode` a `false`.
5. Ajusta paquetes y precios en `config.js`.

Nunca coloques la clave del proveedor en `config.js`, `app.js` ni en el HTML: quedaría visible para cualquier visitante.

## Notas

- El pago, saldo de clientes, login y base de datos de pedidos no están incluidos; deben conectarse al sistema actual de KraveAI antes de vender al público.
- La cancelación/reembolso real depende de las reglas y API del proveedor.
- Revisa las políticas de YouTube y del proveedor antes de ofrecer el servicio.
