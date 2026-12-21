/* Genera el snapshot público precomputado del catálogo KraveAI.
   Usa EXACTAMENTE la lógica del Worker (precios premium, recomendado por
   mayor ganancia, badges) importando sus funciones, para que el Worker
   sirva páginas sin recalcular 4,259 servicios por petición (503/1102
   por el límite de ~10 ms CPU del plan gratuito de Cloudflare).

   Uso:
     python3 scripts/dump-smm-services.py /tmp/krave-services-raw.json
     node scripts/update-catalog-snapshot.mjs /tmp/krave-services-raw.json
   Luego publicar krave-catalog/ en GitHub (Netlify republica solo).

   El snapshot NO contiene costo del proveedor. Precios manuales de Admin
   se aplican encima en el Worker al servir. Si Admin cambia la config
   premium (ancla/FX/margen), regenerar con KRAVE_PRICING_CFG='{"anchorMXN":300,"catalogBaseMXN":300,"pricingVersion":4,"fxMXN":19,"minMargin":3.738038277511962}' */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)));
const rawPath = process.argv[2];
if (!rawPath) { console.error('Uso: node scripts/update-catalog-snapshot.mjs <services-raw.json>'); process.exit(1); }

const workerSrc = await readFile(path.join(root, 'cloudflare-worker/src/index.js'), 'utf8');
const modPath = '/tmp/krave-worker-for-snapshot.mjs';
await writeFile(modPath, workerSrc.replace('export default {', 'const handler={') +
  '\nexport {classify,enrichStats,applyPricing,refreshPriceBadges,publicService,PRICING_DEFAULT,mergePricing};\n');
const W = await import(modPath + '?t=' + Date.now());

const raw = JSON.parse(await readFile(rawPath, 'utf8'));
if (!Array.isArray(raw) || !raw.length) { console.error('Catálogo crudo inválido'); process.exit(1); }
const cfg = W.mergePricing(process.env.KRAVE_PRICING_CFG ? JSON.parse(process.env.KRAVE_PRICING_CFG) : W.PRICING_DEFAULT);

const services = raw.map(s => ({ id:Number(s.service), name:String(s.name||''), category:String(s.category||''),
  min:Number(s.min||1), max:Number(s.max||0), refill:!!s.refill, cancel:!!s.cancel, dripfeed:!!s.dripfeed, providerType:String(s.type||''),
  _rate:Number(s.rate||0), ...W.classify(s) })).filter(s => s.id > 0);
W.enrichStats(services);
W.applyPricing(services, cfg);
W.refreshPriceBadges(services, {}, cfg);

const sorted = [...services].sort((a,b)=>(b._stats?.score||0)-(a._stats?.score||0)||(b._stats?.speedMax||0)-(a._stats?.speedMax||0));
const brandText = v => String(v ?? '').normalize('NFKC').replace(/smm\s*provider/gi,'KraveAI').replace(/\bsmm\w*\b/gi,'KraveAI').replace(/\bprovider\b/gi,'KraveAI').replace(/\bproveedor\b/gi,'KraveAI');
const categories = [...new Set(services.map(s => brandText(s.category)))].sort();
const syncedAt = new Date().toISOString();
const pricing = { coinsPerMXN: 10, anchorCoins: cfg.anchorMXN*10, anchor: 'Instagram Seguidores 100,000 = ' + (cfg.anchorMXN*1000).toLocaleString('es-MX') + ' coins' };
const anchor = services.find(s => s.network==='instagram' && s.type==='followers' && s._stats?.badges?.includes('recommended'))
  || services.find(s => s.network==='instagram' && s.type==='followers' && s._stats?.badges?.includes('best'));

const outDir = path.join(root, 'krave-catalog');
await mkdir(outDir, { recursive: true });
const PAGE = 500;
let pages = 0;
for (let offset = 0; offset < sorted.length; offset += PAGE) {
  const body = { total: sorted.length, totalCatalog: services.length, pricing, categories, syncedAt,
    services: sorted.slice(offset, offset + PAGE).map(s => W.publicService(s, {}, false)) };
  const text = JSON.stringify(body);
  if (/providerCost|_rate|minSafePrice|\bsmm(provider)?\b|\bprovider\b|proveedor/i.test(text)) { console.error('ERROR: costo filtrado en página', offset); process.exit(1); }
  await writeFile(path.join(outDir, `page-${offset / PAGE}.json`), text);
  pages++;
}
const meta = { version: syncedAt, generatedAt: syncedAt, total: sorted.length, totalCatalog: services.length,
  pageSize: PAGE, pages, cfg, pricing, categories, syncedAt,
  anchorId: anchor?.id || null, anchorScore: anchor?._stats?.score || null };
await writeFile(path.join(outDir, 'meta.json'), JSON.stringify(meta));
const rec = anchor;
console.log(`Snapshot: ${services.length} servicios · ${pages} páginas · IG Seguidores recomendado ${rec?.id} ${rec?._autoPrice*10} coins/1,000 · ${syncedAt}`);
