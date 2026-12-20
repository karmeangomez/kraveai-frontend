// Proxy seguro para un proveedor SMM compatible con API v2 (Perfect Panel y similares).
// Configura en Netlify, nunca en el navegador:
//   SMM_PROVIDER_URL=https://tu-proveedor.example/api/v2
//   SMM_PROVIDER_API_KEY=tu-clave-privada

const ALLOWED_ACTIONS = new Set(["add", "status", "services", "balance"]);

exports.handler = async (event) => {
  const json = (statusCode, body) => ({
    statusCode,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    body: JSON.stringify(body)
  });

  if (event.httpMethod !== "POST") return json(405, { error: "Método no permitido" });

  const providerUrl = process.env.SMM_PROVIDER_URL;
  const apiKey = process.env.SMM_PROVIDER_API_KEY;
  if (!providerUrl || !apiKey) {
    return json(503, { error: "Proveedor no configurado en Netlify" });
  }

  let input;
  try { input = JSON.parse(event.body || "{}"); }
  catch { return json(400, { error: "JSON inválido" }); }

  const action = String(input.action || "");
  if (!ALLOWED_ACTIONS.has(action)) return json(400, { error: "Acción no permitida" });

  const form = new URLSearchParams({ key: apiKey, action });
  if (action === "add") {
    const service = Number(input.service);
    const quantity = Number(input.quantity);
    const link = String(input.link || "");
    let parsed;
    try { parsed = new URL(link); } catch { return json(400, { error: "Enlace inválido" }); }
    const host = parsed.hostname.replace(/^www\./, "").replace(/^m\./, "");
    if (!["youtube.com", "youtu.be", "music.youtube.com"].includes(host)) {
      return json(400, { error: "Solo se aceptan enlaces de YouTube" });
    }
    if (!Number.isInteger(service) || service <= 0) return json(400, { error: "Servicio inválido" });
    if (!Number.isInteger(quantity) || quantity < 1000 || quantity > 1000000) {
      return json(400, { error: "Cantidad inválida" });
    }
    form.set("service", String(service));
    form.set("link", link);
    form.set("quantity", String(quantity));
  }
  if (action === "status") {
    const order = String(input.order || "").trim();
    if (!order) return json(400, { error: "Falta el ID del pedido" });
    form.set("order", order);
  }

  try {
    const response = await fetch(providerUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString()
    });
    const text = await response.text();
    let data;
    try { data = JSON.parse(text); }
    catch { return json(502, { error: "Respuesta inválida del proveedor" }); }
    return json(response.ok ? 200 : 502, data);
  } catch {
    return json(502, { error: "No se pudo conectar con el proveedor" });
  }
};
