# KraveAI SMM

Backend en Cloudflare Worker: https://kraveai-smm.karmeang99.workers.dev
Coins: $1 MXN = 10 coins. Cliente solo ve precios/saldo/cargos en coins; MXN interno y costo proveedor solo Admin. Saldos v1 migran x10 una vez (coinScaleVersion 2).
Sin precio de venta: “Precio a consultar”, no se puede ordenar.
Pedidos, saldo, estado, sincronización forzada y precios requieren Admin.

Cloudflare: KV `KRAVE_SMM`, secretos `SMM_PROVIDER_API_KEY` y `KRAVE_ADMIN_TOKEN`, vars en `cloudflare-worker/wrangler.toml`.
