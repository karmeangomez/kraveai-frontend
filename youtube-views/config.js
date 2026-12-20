window.KRAVEAI_YOUTUBE_CONFIG = {
  brand: "KraveAI",
  currency: "MXN",
  // Cambia estos precios cuando quieras. No pongas claves aquí.
  pricePerThousand: 49,
  packages: [
    { id: "yt-1k", views: 1000, price: 49, label: "Impulso", eta: "Inicio 0-6 h" },
    { id: "yt-5k", views: 5000, price: 199, label: "Crecimiento", eta: "Inicio 0-6 h", popular: true },
    { id: "yt-10k", views: 10000, price: 349, label: "Alcance", eta: "Inicio 0-12 h" },
    { id: "yt-25k", views: 25000, price: 749, label: "Viral", eta: "Inicio 0-12 h" },
    { id: "yt-50k", views: 50000, price: 1299, label: "Dominio", eta: "Inicio 0-24 h" },
    { id: "yt-100k", views: 100000, price: 2299, label: "Élite", eta: "Inicio 0-24 h" }
  ],
  speeds: [
    { id: "natural", label: "Natural", detail: "Entrega gradual", multiplier: 1 },
    { id: "rapida", label: "Rápida", detail: "Prioridad de entrega", multiplier: 1.25 }
  ],
  provider: {
    // El navegador solo habla con tu Worker seguro de Cloudflare.
    // La URL y la clave del proveedor van en variables de entorno, nunca aquí.
    endpoint: "https://kraveai-smm.karmeang99.workers.dev",
    serviceId: null, // ID del servicio de vistas YouTube en tu proveedor
    demoMode: true   // true = pedidos locales de prueba; false = proveedor real
  }
};
