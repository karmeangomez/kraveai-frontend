# KraveAI SMM

Catálogo completo SMMProvider sincronizado por `/.netlify/functions/smm-provider`.
Clientes ven solo el precio premium MXN que Karmean guarda en Admin; el costo del proveedor solo se devuelve con `x-krave-admin` válido.
Sin precio de venta, el servicio se muestra como “Precio a consultar” y no puede ordenarse.
Pedidos, saldo, estado, sincronización forzada y edición de precios requieren Admin.

Variables privadas en Netlify:
- `SMM_PROVIDER_URL=https://smmprovider.co/api/v2`
- `SMM_PROVIDER_API_KEY` (solo en Netlify)
- `KRAVE_ADMIN_TOKEN` (clave larga elegida por Karmean)

Precios persistentes: Netlify Blobs, store `krave-smm`, key `sale-prices`.
