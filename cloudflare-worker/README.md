# KraveAI SMM — Cloudflare Worker

Backend moved off Netlify. Frontend calls https://kraveai-smm.karmeang99.workers.dev

Deploy: Workers & Pages > Create > Worker named `kraveai-smm`, paste `src/index.js`
(or `wrangler deploy` after filling the KV id in wrangler.toml).

Required in Cloudflare:
- KV namespace binding: `KRAVE_SMM` (stores Karmean's sale prices)
- Secret: `SMM_PROVIDER_API_KEY`
- Secret: `KRAVE_ADMIN_TOKEN` (long key chosen by Karmean)
- Vars: `SMM_PROVIDER_URL=https://smmprovider.co/api/v2`, `ALLOWED_ORIGINS=https://kraveai.netlify.app`

Clients see only Karmean's premium MXN price. Provider cost returns only with
valid `x-krave-admin`. Orders, balance, status, forced sync and price edits
require Admin. No sale price = "Precio a consultar", cannot order.
