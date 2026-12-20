(() => {
  "use strict";
  const cfg = window.KRAVEAI_YOUTUBE_CONFIG;
  const $ = (id) => document.getElementById(id);
  const money = new Intl.NumberFormat("es-MX", { style: "currency", currency: cfg.currency, maximumFractionDigits: 0 });
  const number = new Intl.NumberFormat("es-MX");
  const storageKey = "kraveai-youtube-orders-v1";
  let selectedPackage = cfg.packages.find((p) => p.popular) || cfg.packages[0];
  let orders = loadOrders();

  const els = {
    packages: $("packages"), speed: $("speed"), quantity: $("quantity"), url: $("videoUrl"),
    urlHelp: $("urlHelp"), preview: $("videoPreview"), thumb: $("videoThumb"), videoId: $("videoIdText"),
    summaryViews: $("summaryViews"), summarySpeed: $("summarySpeed"), summaryPrice: $("summaryPrice"),
    form: $("orderForm"), submit: $("submitBtn"), orders: $("orders"), empty: $("emptyOrders"),
    search: $("orderSearch"), toast: $("toast"), mode: $("modePill"), note: $("providerNote")
  };

  function loadOrders() {
    try { return JSON.parse(localStorage.getItem(storageKey)) || []; } catch { return []; }
  }
  function saveOrders() { localStorage.setItem(storageKey, JSON.stringify(orders)); }
  function toast(message) {
    els.toast.textContent = message;
    els.toast.classList.add("show");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => els.toast.classList.remove("show"), 3600);
  }
  function youtubeId(raw) {
    try {
      const u = new URL(raw.trim());
      const host = u.hostname.replace(/^www\./, "").replace(/^m\./, "");
      let id = "";
      if (host === "youtu.be") id = u.pathname.split("/").filter(Boolean)[0] || "";
      else if (host === "youtube.com" || host === "music.youtube.com") {
        id = u.searchParams.get("v") || "";
        const parts = u.pathname.split("/").filter(Boolean);
        if (!id && ["shorts", "live", "embed"].includes(parts[0])) id = parts[1] || "";
      }
      return /^[A-Za-z0-9_-]{6,20}$/.test(id) ? id : "";
    } catch { return ""; }
  }
  function currentSpeed() { return cfg.speeds.find((s) => s.id === els.speed.value) || cfg.speeds[0]; }
  function calculatePrice(views) {
    const exact = cfg.packages.find((p) => p.views === views);
    const base = exact ? exact.price : Math.ceil(views / 1000) * cfg.pricePerThousand;
    return Math.round(base * currentSpeed().multiplier);
  }
  function renderPackages() {
    els.packages.innerHTML = cfg.packages.map((p) => `
      <button type="button" class="package ${p.id === selectedPackage.id ? "selected" : ""}" data-id="${p.id}" aria-pressed="${p.id === selectedPackage.id}">
        ${p.popular ? '<span class="tag">Popular</span>' : ""}
        <small>${p.label}</small>
        <strong>${number.format(p.views)}</strong>
        <span>vistas</span>
        <div class="price">${money.format(p.price)}</div>
        <span class="eta">${p.eta}</span>
      </button>`).join("");
    els.packages.querySelectorAll(".package").forEach((button) => {
      button.addEventListener("click", () => {
        selectedPackage = cfg.packages.find((p) => p.id === button.dataset.id);
        els.quantity.value = selectedPackage.views;
        renderPackages(); updateSummary();
      });
    });
  }
  function updateSummary() {
    const views = Math.max(0, Number(els.quantity.value) || 0);
    els.summaryViews.textContent = `${number.format(views)} vistas`;
    els.summarySpeed.textContent = currentSpeed().label;
    els.summaryPrice.textContent = `${money.format(calculatePrice(views))} ${cfg.currency}`;
  }
  function validateUrl(showError = false) {
    const id = youtubeId(els.url.value);
    els.preview.hidden = !id;
    if (id) {
      els.thumb.src = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
      els.videoId.textContent = `ID: ${id}`;
      els.urlHelp.textContent = "Enlace válido. Revisa que sea el video correcto.";
      els.urlHelp.classList.remove("error");
    } else if (showError && els.url.value.trim()) {
      els.urlHelp.textContent = "Pega un enlace válido de YouTube, youtu.be o Shorts.";
      els.urlHelp.classList.add("error");
    }
    return id;
  }
  function statusLabel(status) {
    return ({ pending: "Pendiente", processing: "En proceso", in_progress: "En proceso", completed: "Completado", partial: "Parcial", canceled: "Cancelado", error: "Error" })[status] || status;
  }
  function progressFor(order) {
    if (order.status === "completed") return 100;
    if (["canceled", "error"].includes(order.status)) return 0;
    if (Number.isFinite(order.progress)) return Math.max(0, Math.min(100, order.progress));
    if (order.remains != null && order.quantity) return Math.round((1 - Number(order.remains) / order.quantity) * 100);
    return order.status === "pending" ? 8 : 45;
  }
  function renderOrders() {
    const q = els.search.value.trim().toLowerCase();
    const visible = orders.filter((o) => !q || `${o.id} ${o.url} ${o.providerOrderId || ""}`.toLowerCase().includes(q));
    els.empty.hidden = visible.length > 0;
    els.orders.innerHTML = visible.map((o) => {
      const progress = progressFor(o);
      return `<article class="order">
        <div class="order-top">
          <div><div class="order-id">#${escapeHtml(o.id)}</div><div class="order-date">${new Date(o.createdAt).toLocaleString("es-MX")}</div></div>
          <span class="status ${escapeHtml(o.status)}">${statusLabel(o.status)}</span>
        </div>
        <a class="order-link" href="${escapeHtml(o.url)}" target="_blank" rel="noopener">${escapeHtml(o.url)}</a>
        <div class="order-meta"><span><strong>${number.format(o.quantity)}</strong> vistas · ${escapeHtml(o.speedLabel)}</span><strong>${money.format(o.price)} ${cfg.currency}</strong></div>
        <div class="progress" aria-label="Progreso ${progress}%"><i style="width:${progress}%"></i></div>
        <div class="order-meta"><span>${progress}% entregado</span><span>${o.providerOrderId ? `Proveedor #${escapeHtml(o.providerOrderId)}` : "KraveAI"}</span></div>
        <div class="order-actions">
          <button type="button" class="ghost" data-copy="${escapeHtml(o.id)}">Copiar ID</button>
          ${["pending", "processing", "in_progress"].includes(o.status) ? `<button type="button" class="ghost" data-cancel="${escapeHtml(o.id)}">Cancelar</button>` : ""}
        </div>
      </article>`;
    }).join("");
    els.orders.querySelectorAll("[data-copy]").forEach((b) => b.addEventListener("click", async () => {
      await navigator.clipboard.writeText(b.dataset.copy); toast("ID copiado");
    }));
    els.orders.querySelectorAll("[data-cancel]").forEach((b) => b.addEventListener("click", () => cancelOrder(b.dataset.cancel)));
  }
  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  async function providerRequest(payload) {
    const response = await fetch(cfg.provider.endpoint, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.error) throw new Error(data.error || "El proveedor no respondió");
    return data;
  }
  async function createOrder(event) {
    event.preventDefault();
    const videoId = validateUrl(true);
    const quantity = Number(els.quantity.value);
    if (!videoId) { els.url.focus(); toast("Revisa el enlace de YouTube"); return; }
    if (!Number.isInteger(quantity) || quantity < 1000 || quantity > 1000000) { toast("La cantidad debe ser de 1,000 a 1,000,000"); return; }
    const order = {
      id: `KRAV-${Date.now().toString(36).toUpperCase()}`,
      url: els.url.value.trim(), videoId, quantity,
      speed: currentSpeed().id, speedLabel: currentSpeed().label,
      price: calculatePrice(quantity), email: $("email").value.trim(),
      status: "pending", progress: 8, providerOrderId: null, createdAt: new Date().toISOString()
    };
    els.submit.disabled = true;
    els.submit.textContent = cfg.provider.demoMode ? "Guardando pedido…" : "Enviando al proveedor…";
    try {
      if (!cfg.provider.demoMode) {
        if (!cfg.provider.serviceId) throw new Error("Falta el ID del servicio en config.js");
        const result = await providerRequest({ action: "add", service: cfg.provider.serviceId, link: order.url, quantity });
        order.providerOrderId = result.order || result.id || null;
        order.status = "processing"; order.progress = 15;
      }
      orders.unshift(order); saveOrders(); renderOrders();
      toast(cfg.provider.demoMode ? "Pedido de prueba creado" : "Pedido enviado correctamente");
      els.form.reset(); els.quantity.value = selectedPackage.views; els.speed.value = cfg.speeds[0].id;
      validateUrl(); updateSummary();
    } catch (error) {
      toast(error.message || "No se pudo crear el pedido");
    } finally {
      els.submit.disabled = false; els.submit.textContent = "Crear pedido";
    }
  }
  async function cancelOrder(id) {
    const order = orders.find((o) => o.id === id);
    if (!order) return;
    if (!cfg.provider.demoMode && order.providerOrderId) {
      toast("La cancelación real depende del proveedor; revisa su panel/API");
      return;
    }
    order.status = "canceled"; order.progress = 0; saveOrders(); renderOrders(); toast("Pedido cancelado");
  }
  async function refreshOrders() {
    if (cfg.provider.demoMode) {
      let changed = false;
      orders.forEach((o) => {
        if (["pending", "processing", "in_progress"].includes(o.status)) {
          o.progress = Math.min(100, progressFor(o) + 18);
          o.status = o.progress >= 100 ? "completed" : "processing";
          changed = true;
        }
      });
      if (changed) saveOrders();
      renderOrders(); toast("Estados actualizados");
      return;
    }
    const active = orders.filter((o) => o.providerOrderId && !["completed", "canceled"].includes(o.status));
    if (!active.length) { toast("No hay pedidos activos para actualizar"); return; }
    try {
      for (const order of active) {
        const result = await providerRequest({ action: "status", order: order.providerOrderId });
        order.status = String(result.status || order.status).toLowerCase().replace(/\s+/g, "_");
        order.remains = result.remains ?? order.remains;
        order.startCount = result.start_count ?? order.startCount;
        order.progress = progressFor(order);
      }
      saveOrders(); renderOrders(); toast("Estados actualizados");
    } catch (error) { toast(error.message || "No se pudo actualizar"); }
  }

  els.speed.innerHTML = cfg.speeds.map((s) => `<option value="${s.id}">${s.label} · ${s.detail}</option>`).join("");
  els.mode.textContent = cfg.provider.demoMode ? "Modo prueba" : "Proveedor conectado";
  if (!cfg.provider.demoMode) els.note.textContent = "El pedido se enviará a tu proveedor mediante la función segura de Netlify.";
  renderPackages(); updateSummary(); renderOrders();
  els.quantity.addEventListener("input", updateSummary);
  els.speed.addEventListener("change", updateSummary);
  els.url.addEventListener("input", () => validateUrl(false));
  els.url.addEventListener("blur", () => validateUrl(true));
  els.form.addEventListener("submit", createOrder);
  els.search.addEventListener("input", renderOrders);
  $("refreshBtn").addEventListener("click", refreshOrders);
})();
