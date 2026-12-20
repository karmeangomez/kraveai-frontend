# KraveAI SMM

Backend en Cloudflare Worker: https://kraveai-smm.karmeang99.workers.dev
Clientes ven solo el precio premium MXN de Karmean; costo proveedor solo con Admin.
Sin precio de venta: “Precio a consultar”, no se puede ordenar.
Pedidos, saldo, estado, sincronización forzada y precios requieren Admin.

Cloudflare: KV `KRAVE_SMM`, secretos `SMM_PROVIDER_API_KEY` y `KRAVE_ADMIN_TOKEN`, vars en `cloudflare-worker/wrangler.toml`.
