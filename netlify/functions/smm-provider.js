// Ruta legacy deshabilitada en v252.
// El frontend KraveAI usa exclusivamente el Worker de Cloudflare, donde
// precios, margen mínimo 73.248%, guardia de reserva, coins y pedidos se
// validan en servidor. Esta función antigua tenía otra lógica de precios
// y no debe poder cotizar ni crear pedidos.
exports.handler = async () => ({
  statusCode: 410,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  body: JSON.stringify({ error: 'Ruta actualizada. Recarga KraveAI e inténtalo otra vez.' })
});
