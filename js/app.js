// ==========================================
// 0. PROTECCIÓN DE RUTAS Y ROL INMEDIATA (Admin vs Cajero)
// ==========================================
(() => {
  const usuarioActivo = JSON.parse(localStorage.getItem("cafecontrol_user") || "null");
  const ruta = window.location.pathname.toLowerCase();

  if (usuarioActivo && usuarioActivo.rol !== "Administrador") {
    document.documentElement.classList.add("rol-cajero");
  }

  if (ruta.includes("/pages/")) {
    if (!usuarioActivo) {
      window.location.replace("../index.html");
      return;
    }

    const esAdmin = usuarioActivo.rol === "Administrador";
    if (!esAdmin && (ruta.includes("inventario.html") || ruta.includes("configuration.html"))) {
      sessionStorage.setItem(
        "cafecontrol_toast",
        JSON.stringify({
          mensaje: "Acceso denegado: solo el Administrador puede ingresar a este apartado.",
          tipo: "error"
        })
      );
      window.location.replace("dashboard.html");
    }
  }
})();

// ==========================================
// SISTEMA DE NOTIFICACIONES VISUALES (TOASTS), MODAL Y TICKETS
// ==========================================
(() => {
  if (document.getElementById("cafecontrol-toast-styles")) return;
  const style = document.createElement("style");
  style.id = "cafecontrol-toast-styles";
  style.textContent = `
    #cc-toast-container {
      position: fixed;
      bottom: 24px;
      right: 24px;
      z-index: 9999;
      display: flex;
      flex-direction: column;
      gap: 10px;
      max-width: 360px;
      width: calc(100% - 48px);
      pointer-events: none;
    }
    .cc-toast {
      pointer-events: auto;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      background-color: #181a20;
      color: #f3f4f6;
      border: 1px solid #2a2e3b;
      border-left: 4px solid #3b82f6;
      border-radius: 10px;
      padding: 13px 16px;
      font-family: 'Segoe UI', system-ui, sans-serif;
      font-size: 0.92rem;
      line-height: 1.35;
      box-shadow: 0 12px 28px rgba(0, 0, 0, 0.55);
      transform: translateX(120%);
      opacity: 0;
      transition: transform 0.28s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.25s ease;
    }
    .cc-toast.show {
      transform: translateX(0);
      opacity: 1;
    }
    .cc-toast.success { border-left-color: #22c55e; }
    .cc-toast.error { border-left-color: #ef4444; }
    .cc-toast.warning { border-left-color: #f59e0b; }
    .cc-toast-body {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .cc-toast-icon {
      font-size: 1.15rem;
      flex-shrink: 0;
    }
    .cc-toast-close {
      background: transparent;
      border: none;
      color: #9ca3af;
      font-size: 1rem;
      cursor: pointer;
      padding: 2px 4px;
      line-height: 1;
    }
    .cc-toast-close:hover { color: #ffffff; }

    /* Modal de confirmación oscuro */
    .cc-modal-backdrop {
      position: fixed;
      inset: 0;
      z-index: 10000;
      background: rgba(0, 0, 0, 0.68);
      backdrop-filter: blur(3px);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      animation: ccFadeIn 0.18s ease;
    }
    .cc-modal-box {
      background: #14151a;
      border: 1px solid #2a2e3b;
      border-radius: 14px;
      max-width: 400px;
      width: 100%;
      padding: 24px;
      color: #f3f4f6;
      font-family: 'Segoe UI', system-ui, sans-serif;
      box-shadow: 0 18px 40px rgba(0, 0, 0, 0.65);
    }
    .cc-modal-box h3 {
      font-size: 1.12rem;
      font-weight: 700;
      margin-bottom: 8px;
      color: #ffffff;
    }
    .cc-modal-box p {
      font-size: 0.95rem;
      color: #d1d5db;
      margin-bottom: 20px;
      line-height: 1.45;
    }
    .cc-modal-actions {
      display: flex;
      justify-content: flex-end;
      gap: 10px;
    }
    .cc-modal-actions button {
      border: none;
      border-radius: 8px;
      padding: 9px 16px;
      font-size: 0.9rem;
      font-weight: 600;
      cursor: pointer;
      transition: opacity 0.15s;
    }
    .cc-modal-actions button:hover { opacity: 0.9; }
    .cc-btn-cancel {
      background: #262934;
      color: #e5e7eb;
    }
    .cc-btn-confirm {
      background: #c9302c;
      color: #ffffff;
    }
    @keyframes ccFadeIn {
      from { opacity: 0; }
      to { opacity: 1; }
    }

    /* Vista previa e impresión de Ticket */
    .cc-ticket-backdrop {
      position: fixed;
      inset: 0;
      z-index: 10001;
      background: rgba(0, 0, 0, 0.76);
      backdrop-filter: blur(3px);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      animation: ccFadeIn 0.18s ease;
    }
    .cc-ticket-wrapper {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 14px;
      max-height: 92vh;
    }
    .cc-ticket-paper {
      background: #ffffff;
      color: #111827;
      width: 310px;
      padding: 20px 18px;
      border-radius: 6px;
      font-family: 'Courier New', Courier, monospace;
      font-size: 13px;
      line-height: 1.4;
      box-shadow: 0 20px 45px rgba(0, 0, 0, 0.65);
      overflow-y: auto;
    }
    .cc-ticket-center { text-align: center; }
    .cc-ticket-title {
      font-size: 18px;
      font-weight: 700;
      letter-spacing: 0.5px;
      margin: 0;
    }
    .cc-ticket-divider {
      border: none;
      border-top: 1px dashed #6b7280;
      margin: 10px 0;
    }
    .cc-ticket-row {
      display: flex;
      justify-content: space-between;
      gap: 8px;
      margin: 4px 0;
    }
    .cc-ticket-total {
      font-size: 16px;
      font-weight: 700;
      margin-top: 6px;
    }
    .cc-ticket-actions {
      display: flex;
      gap: 10px;
      width: 100%;
    }
    .cc-ticket-actions button {
      flex: 1;
      border: none;
      border-radius: 8px;
      padding: 11px 14px;
      font-family: 'Segoe UI', system-ui, sans-serif;
      font-size: 0.92rem;
      font-weight: 600;
      cursor: pointer;
    }
    .cc-btn-print {
      background: #dc2626;
      color: #ffffff;
    }
    .cc-btn-close-ticket {
      background: #262934;
      color: #f3f4f6;
    }

    @media print {
      /* 1. Impresión exclusiva para Ticket de Venta */
      body.printing-ticket * {
        visibility: hidden !important;
      }
      body.printing-ticket #cc-ticket-printable,
      body.printing-ticket #cc-ticket-printable * {
        visibility: visible !important;
      }
      body.printing-ticket #cc-ticket-printable {
        position: fixed;
        left: 0;
        top: 0;
        width: 80mm;
        box-shadow: none !important;
        border-radius: 0 !important;
        padding: 4mm;
        margin: 0;
      }

      /* 2. Exportación a PDF en Reportes de Ventas */
      body:not(.printing-ticket) {
        background: #ffffff !important;
        color: #111827 !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      body:not(.printing-ticket) .sidebar,
      body:not(.printing-ticket) #btnExportarPDF,
      body:not(.printing-ticket) #btnGenerarReporte,
      body:not(.printing-ticket) #cc-toast-container {
        display: none !important;
      }
      body:not(.printing-ticket) .app-layout,
      body:not(.printing-ticket) .main-content {
        display: block !important;
        width: 100% !important;
        max-width: 100% !important;
        margin: 0 !important;
        padding: 12px !important;
        background: #ffffff !important;
      }
      body:not(.printing-ticket) .card,
      body:not(.printing-ticket) section {
        background: #ffffff !important;
        color: #111827 !important;
        border: 1px solid #d1d5db !important;
        box-shadow: none !important;
        break-inside: avoid;
        margin-bottom: 16px !important;
      }
      body:not(.printing-ticket) h1,
      body:not(.printing-ticket) h2,
      body:not(.printing-ticket) h3,
      body:not(.printing-ticket) p,
      body:not(.printing-ticket) span,
      body:not(.printing-ticket) div,
      body:not(.printing-ticket) strong {
        color: #111827 !important;
      }
      body:not(.printing-ticket) select {
        background: #f3f4f6 !important;
        color: #111827 !important;
        border: 1px solid #9ca3af !important;
      }
    }
  `;
  document.head.appendChild(style);
})();

function mostrarToast(mensaje, tipo = "info", duracion = 3800) {
  let contenedor = document.getElementById("cc-toast-container");
  if (!contenedor) {
    contenedor = document.createElement("div");
    contenedor.id = "cc-toast-container";
    document.body.appendChild(contenedor);
  }

  const iconos = {
    success: "✅",
    error: "❌",
    warning: "⚠️",
    info: "ℹ️"
  };

  const toast = document.createElement("div");
  toast.className = `cc-toast ${tipo}`;
  toast.innerHTML = `
    <div class="cc-toast-body">
      <span class="cc-toast-icon">${iconos[tipo] || iconos.info}</span>
      <span>${mensaje}</span>
    </div>
    <button type="button" class="cc-toast-close" aria-label="Cerrar">✕</button>
  `;

  contenedor.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add("show"));

  const cerrarToast = () => {
    toast.classList.remove("show");
    setTimeout(() => toast.remove(), 260);
  };

  toast.querySelector(".cc-toast-close").addEventListener("click", cerrarToast);
  setTimeout(cerrarToast, duracion);
}

// Convertir cualquier alert() nativo residual en notificación Toast
window.alert = (mensaje) => {
  const texto = String(mensaje || "");
  const esError = /error|denegado|incorrectos|no hay|no se pudo|alcanzado/i.test(texto);
  const esAdvertencia = /límite|solo alcanza|solo puedes|selecciona|aún no/i.test(texto);
  const tipo = esError ? "error" : esAdvertencia ? "warning" : "success";
  mostrarToast(texto, tipo);
};

function confirmarAccion(mensaje, textoConfirmar = "Confirmar") {
  return new Promise((resolve) => {
    const backdrop = document.createElement("div");
    backdrop.className = "cc-modal-backdrop";
    backdrop.innerHTML = `
      <div class="cc-modal-box" role="dialog" aria-modal="true">
        <h3>Confirmar acción</h3>
        <p>${mensaje}</p>
        <div class="cc-modal-actions">
          <button type="button" class="cc-btn-cancel">Cancelar</button>
          <button type="button" class="cc-btn-confirm">${textoConfirmar}</button>
        </div>
      </div>
    `;

    const cerrar = (resultado) => {
      document.removeEventListener("keydown", onKeyDown);
      backdrop.remove();
      resolve(resultado);
    };

    const onKeyDown = (e) => {
      if (e.key === "Escape") cerrar(false);
    };

    backdrop.querySelector(".cc-btn-cancel").addEventListener("click", () => cerrar(false));
    backdrop.querySelector(".cc-btn-confirm").addEventListener("click", () => cerrar(true));
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) cerrar(false);
    });
    document.addEventListener("keydown", onKeyDown);

    document.body.appendChild(backdrop);
    backdrop.querySelector(".cc-btn-confirm").focus();
  });
}

function mostrarTicketVenta({ folio, total, items, cajero, fecha }) {
  const fechaObj = fecha ? new Date(fecha) : new Date();
  localStorage.setItem(
    "cafecontrol_ultimo_ticket",
    JSON.stringify({ folio, total, items, cajero, fecha: fechaObj.toISOString() })
  );

  const fechaTexto = fechaObj.toLocaleDateString("es-MX", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  });
  const horaTexto = fechaObj.toLocaleTimeString("es-MX", {
    hour: "2-digit",
    minute: "2-digit"
  });

  const filasProductos = items
    .map(
      (it) => `
      <div class="cc-ticket-row">
        <span>${it.qty}x ${it.nombre}</span>
        <span>$${(Number(it.precio) * Number(it.qty)).toFixed(2)}</span>
      </div>
    `
    )
    .join("");

  const backdrop = document.createElement("div");
  backdrop.className = "cc-ticket-backdrop";
  document.body.classList.add("printing-ticket");

  backdrop.innerHTML = `
    <div class="cc-ticket-wrapper">
      <div class="cc-ticket-paper" id="cc-ticket-printable">
        <div class="cc-ticket-center">
          <p class="cc-ticket-title">CAFÉCONTROL</p>
          <div>Hot Dogs • Papas • Refrescos</div>
          <div>Ticket de Venta</div>
        </div>

        <hr class="cc-ticket-divider" />

        <div class="cc-ticket-row"><span>Folio:</span><strong>#${folio}</strong></div>
        <div class="cc-ticket-row"><span>Fecha:</span><span>${fechaTexto} ${horaTexto}</span></div>
        <div class="cc-ticket-row"><span>Atendió:</span><span>${cajero}</span></div>

        <hr class="cc-ticket-divider" />

        ${filasProductos}

        <hr class="cc-ticket-divider" />

        <div class="cc-ticket-row cc-ticket-total">
          <span>TOTAL MXN:</span>
          <span>$${Number(total).toFixed(2)}</span>
        </div>

        <hr class="cc-ticket-divider" />

        <div class="cc-ticket-center">
          <div>¡Gracias por su preferencia!</div>
          <small>Conserve este comprobante</small>
        </div>
      </div>

      <div class="cc-ticket-actions">
        <button type="button" class="cc-btn-close-ticket">Cerrar</button>
        <button type="button" class="cc-btn-print">🖨️ Imprimir Ticket</button>
      </div>
    </div>
  `;

  const cerrarTicket = () => {
    document.body.classList.remove("printing-ticket");
    document.removeEventListener("keydown", onKeyDown);
    backdrop.remove();
  };

  const onKeyDown = (e) => {
    if (e.key === "Escape") cerrarTicket();
  };

  backdrop.querySelector(".cc-btn-close-ticket").addEventListener("click", cerrarTicket);
  backdrop.querySelector(".cc-btn-print").addEventListener("click", () => window.print());
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) cerrarTicket();
  });
  document.addEventListener("keydown", onKeyDown);

  document.body.appendChild(backdrop);
}

document.addEventListener("DOMContentLoaded", async () => {
  const usuarioActivo = JSON.parse(localStorage.getItem("cafecontrol_user") || "null");

  // Mostrar notificación pendiente tras redirección (ej. acceso denegado)
  const toastPendiente = sessionStorage.getItem("cafecontrol_toast");
  if (toastPendiente) {
    sessionStorage.removeItem("cafecontrol_toast");
    try {
      const { mensaje, tipo } = JSON.parse(toastPendiente);
      mostrarToast(mensaje, tipo || "info");
    } catch (_) {}
  }

  // Ocultar Inventario y Configuración de inmediato sin esperar consultas a Aiven
  if (usuarioActivo && usuarioActivo.rol !== "Administrador") {
    document.documentElement.classList.add("rol-cajero");
    document
      .querySelectorAll('a[href*="inventario.html"], a[href*="configuration.html"]')
      .forEach((enlace) => {
        enlace.style.display = "none";
      });
  }

  const userDisplay = document.getElementById("userDisplay");
  if (userDisplay && usuarioActivo) {
    userDisplay.textContent = `${usuarioActivo.nombre} (${usuarioActivo.rol})`;
  }

  // Cerrar sesión en cualquier pantalla
  document.querySelectorAll("a, button").forEach((el) => {
    if (el.id === "logoutBtn" || el.textContent.trim().includes("Cerrar Sesión")) {
      el.addEventListener("click", (e) => {
        e.preventDefault();
        localStorage.removeItem("cafecontrol_user");
        window.location.href = "../index.html";
      });
    }
  });

  // Cargar preferencias operativas desde Aiven
  let prefsSistema = {
    categoria_inicial: "todos",
    limite_cantidad: 20,
    bloquear_sin_stock: 1,
    confirmar_venta: 0
  };

  try {
    const prefRes = await fetch("/api/preferencias");
    if (prefRes.ok) {
      prefsSistema = await prefRes.json();
    }
  } catch (err) {
    console.warn("Usando preferencias por defecto:", err);
  }

  // ==========================================
  // 1. INICIO DE SESIÓN (index.html)
  // ==========================================
  const loginForm =
    document.getElementById("loginForm") ||
    (!document.getElementById("newUserForm")
      ? document.querySelector('input[type="password"]')?.closest("form")
      : null);

  if (loginForm) {
    loginForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const usuarioInput =
        document.getElementById("username") || loginForm.querySelector('input[type="text"]');
      const passwordInput =
        document.getElementById("password") || loginForm.querySelector('input[type="password"]');

      const usuario = usuarioInput?.value.trim();
      const password = passwordInput?.value.trim();

      try {
        const res = await fetch("/api/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ usuario, password })
        });
        const data = await res.json();

        if (!res.ok) {
          mostrarToast(data.error || "Usuario o contraseña incorrectos", "error");
          return;
        }

        localStorage.setItem("cafecontrol_user", JSON.stringify(data.usuario));
        window.location.href = "pages/dashboard.html";
      } catch (err) {
        mostrarToast("Error de conexión con el servidor", "error");
      }
    });
  }

  // ==========================================
  // 2. DASHBOARD / INICIO (pages/dashboard.html)
  // ==========================================
  const dashVentasHoy = document.getElementById("dashVentasHoy");
  if (dashVentasHoy) {
    try {
      const [repRes, insRes] = await Promise.all([
        fetch("/api/reportes?periodo=hoy"),
        fetch("/api/insumos")
      ]);
      const reportes = await repRes.json();
      const insumos = await insRes.json();

      dashVentasHoy.textContent = `$${Number(reportes.total_ventas || 0).toFixed(2)}`;
      const dashProd = document.getElementById("dashProductosVendidos");
      if (dashProd) dashProd.textContent = reportes.productos_vendidos || 0;

      const dashBajo = document.getElementById("dashStockBajo");
      if (dashBajo) {
        const bajos = insumos.filter(
          (i) => Number(i.stock_actual) <= Number(i.stock_minimo)
        ).length;
        dashBajo.textContent = bajos;
      }
    } catch (err) {
      console.error("Error cargando dashboard:", err);
    }
  }

  // ==========================================
  // 3. PUNTO DE VENTA (pages/ventas.html)
  // ==========================================
  const btnConfirmarVenta = Array.from(document.querySelectorAll("button")).find((b) =>
    b.textContent.includes("Confirmar Venta")
  );

  if (btnConfirmarVenta || document.getElementById("posProductsGrid")) {
    let productosDB = [];
    let carrito = [];
    let cantidadStepper = 1;

    const botonesFiltro = Array.from(document.querySelectorAll("button")).filter((b) =>
      ["todos", "hot dogs", "papas fritas", "papas", "refrescos"].includes(
        b.textContent.trim().toLowerCase()
      )
    );

    const nodosPrecio = Array.from(document.querySelectorAll("*")).filter((el) => {
      if (el.children.length > 0) return false;
      const txt = el.textContent.trim();
      if (!/^\$\s*\d+(\.\d{1,2})?$/.test(txt)) return false;
      const padreTexto = el.parentElement?.textContent || "";
      return !padreTexto.includes("Subtotal") && !padreTexto.includes("Total:");
    });

    const tarjetasSet = new Set();
    nodosPrecio.forEach((nodo) => {
      let contenedor = nodo.parentElement;
      while (
        contenedor &&
        contenedor.parentElement &&
        contenedor.textContent.trim() === nodo.textContent.trim()
      ) {
        contenedor = contenedor.parentElement;
      }
      if (contenedor) tarjetasSet.add(contenedor);
    });

    const tarjetasOriginales = Array.from(tarjetasSet);

    const btnMenos = Array.from(document.querySelectorAll("button")).find(
      (b) => b.textContent.trim() === "-" || b.textContent.trim() === "−"
    );
    const btnMas = Array.from(document.querySelectorAll("button")).find(
      (b) => b.textContent.trim() === "+"
    );
    let displayCantidad = null;
    if (btnMenos && btnMenos.parentElement) {
      displayCantidad = Array.from(btnMenos.parentElement.children).find(
        (el) => el !== btnMenos && el !== btnMas
      );
    }

    const actualizarDisplayStepper = () => {
      if (!displayCantidad) return;
      if ("value" in displayCantidad && displayCantidad.tagName === "INPUT") {
        displayCantidad.value = cantidadStepper;
      } else {
        displayCantidad.textContent = cantidadStepper;
      }
    };

    if (btnMenos) {
      btnMenos.onclick = (e) => {
        e.stopPropagation();
        if (cantidadStepper > 1) {
          cantidadStepper--;
          actualizarDisplayStepper();
        }
      };
    }

    if (btnMas) {
      btnMas.onclick = (e) => {
        e.stopPropagation();
        const maxLimite = Math.max(1, Number(prefsSistema.limite_cantidad || 20));
        if (cantidadStepper >= maxLimite) {
          mostrarToast(
            `El límite configurado por producto es de ${maxLimite} unidades.`,
            "warning"
          );
          return;
        }
        cantidadStepper++;
        actualizarDisplayStepper();
      };
    }

    const panelCarrito = btnConfirmarVenta?.closest("div");
    let cajaListaCarrito = document.getElementById("cartItems");
    if (!cajaListaCarrito && panelCarrito) {
      cajaListaCarrito = Array.from(panelCarrito.querySelectorAll("div")).find(
        (d) =>
          !d.textContent.includes("Subtotal") &&
          !d.contains(btnConfirmarVenta) &&
          d.offsetHeight >= 80
      );
    }

    const actualizarTotalesYCarrito = () => {
      let total = 0;

      if (cajaListaCarrito) {
        cajaListaCarrito.innerHTML = "";
        cajaListaCarrito.style.padding = "10px";
        cajaListaCarrito.style.overflowY = "auto";

        carrito.forEach((item, idx) => {
          const sub = item.precio * item.qty;
          total += sub;

          const fila = document.createElement("div");
          fila.style.cssText =
            "display:flex; justify-content:space-between; align-items:center; padding:8px 10px; margin-bottom:6px; background:#1c1e26; border-radius:6px; color:#f3f4f6; font-size:0.9rem;";
          fila.innerHTML = `
            <span><strong>${item.qty}x</strong> ${item.nombre}</span>
            <span>$${sub.toFixed(2)} <button type="button" style="margin-left:8px; background:#991b1b; color:#fff; border:none; border-radius:4px; padding:2px 6px; cursor:pointer;">✕</button></span>
          `;
          fila.querySelector("button").addEventListener("click", () => {
            carrito.splice(idx, 1);
            actualizarTotalesYCarrito();
          });
          cajaListaCarrito.appendChild(fila);
        });
      }

      document.querySelectorAll("*").forEach((el) => {
        if (el.children.length === 0) {
          const t = el.textContent.trim();
          if (t.startsWith("Total:")) {
            el.textContent = `Total: $${total.toFixed(2)}`;
          } else if (t.startsWith("$") && el.parentElement?.textContent.includes("Subtotal")) {
            el.textContent = `$${total.toFixed(2)}`;
          }
        }
      });
    };

    const aplicarFiltroCategoria = (cat) => {
      botonesFiltro.forEach((b) => {
        const label = b.textContent.trim().toLowerCase();
        const coincide =
          (cat === "todos" && label === "todos") ||
          (cat === "hotdogs" && label.includes("hot")) ||
          (cat === "papas" && label.includes("papa")) ||
          (cat === "refrescos" && label.includes("refresco"));
        b.classList.toggle("active", coincide);
      });

      tarjetasOriginales.forEach((card) => {
        card.style.display = cat === "todos" || card.dataset.categoria === cat ? "" : "none";
      });
    };

    const agregarAlCarrito = (producto) => {
      const bloquear = Boolean(Number(prefsSistema.bloquear_sin_stock));
      const maxLimite = Math.max(1, Number(prefsSistema.limite_cantidad || 20));

      if (bloquear && Number(producto.stock_actual) <= 0) {
        mostrarToast(`No hay insumos suficientes para preparar ${producto.nombre}.`, "error");
        return;
      }

      const existente = carrito.find((i) => i.id === producto.id);
      const nuevaCantidad = (existente ? existente.qty : 0) + cantidadStepper;

      if (nuevaCantidad > maxLimite) {
        mostrarToast(
          `Límite máximo configurado: ${maxLimite} unidades de ${producto.nombre} por orden.`,
          "warning"
        );
        return;
      }

      if (bloquear && nuevaCantidad > Number(producto.stock_actual)) {
        mostrarToast(
          `Solo alcanza la materia prima para ${producto.stock_actual} unidades de ${producto.nombre}.`,
          "warning"
        );
        return;
      }

      if (existente) {
        existente.qty = nuevaCantidad;
      } else {
        carrito.push({
          id: producto.id,
          nombre: producto.nombre,
          precio: Number(producto.precio),
          qty: cantidadStepper
        });
      }

      cantidadStepper = 1;
      actualizarDisplayStepper();
      actualizarTotalesYCarrito();
    };

    const vincularTarjetasConAiven = async () => {
      try {
        const res = await fetch("/api/productos");
        productosDB = await res.json();

        const productosOrdenados = [...productosDB].sort(
          (a, b) => b.nombre.length - a.nombre.length
        );

        tarjetasOriginales.forEach((card) => {
          card.style.cursor = "pointer";

          card.querySelectorAll(".stock-badge-pos").forEach((el) => el.remove());
          Array.from(card.querySelectorAll("*")).forEach((el) => {
            if (el.children.length === 0 && el.textContent.trim().startsWith("Disponibles:")) {
              el.remove();
            }
          });

          const nodosTexto = Array.from(card.querySelectorAll("*")).filter(
            (el) => el.children.length === 0 && el.textContent.trim() !== ""
          );
          const nodoPrecioCard = nodosTexto.find((el) =>
            /^\$\s*\d+(\.\d{1,2})?$/.test(el.textContent.trim())
          );
          const nodoNombreCard = nodosTexto.find(
            (el) =>
              el !== nodoPrecioCard &&
              /[a-zA-ZáéíóúÁÉÍÓÚñÑ]/.test(el.textContent.trim())
          );

          const nombreEnTarjeta = (nodoNombreCard?.textContent || card.textContent)
            .trim()
            .toLowerCase();

          const prodMatch =
            productosDB.find((p) => p.nombre.toLowerCase() === nombreEnTarjeta) ||
            productosOrdenados.find((p) => nombreEnTarjeta.includes(p.nombre.toLowerCase()));

          if (prodMatch) {
            card.dataset.categoria = prodMatch.categoria;
            if (nodoPrecioCard) {
              nodoPrecioCard.textContent = `$${Number(prodMatch.precio).toFixed(2)}`;
            }

            card.onclick = (e) => {
              e.stopPropagation();
              const actualizado = productosDB.find((p) => p.id === prodMatch.id) || prodMatch;
              agregarAlCarrito(actualizado);
            };
          }
        });

        aplicarFiltroCategoria(prefsSistema.categoria_inicial || "todos");
      } catch (err) {
        console.error("Error cargando productos de Aiven:", err);
      }
    };

    botonesFiltro.forEach((btn) => {
      btn.addEventListener("click", () => {
        const label = btn.textContent.trim().toLowerCase();
        let cat = "todos";
        if (label.includes("hot")) cat = "hotdogs";
        else if (label.includes("papa")) cat = "papas";
        else if (label.includes("refresco")) cat = "refrescos";
        aplicarFiltroCategoria(cat);
      });
    });

    // Botón para reimprimir el último ticket cobrado
    if (btnConfirmarVenta && !document.getElementById("btnReimprimirTicket")) {
      const btnReimprimir = document.createElement("button");
      btnReimprimir.id = "btnReimprimirTicket";
      btnReimprimir.type = "button";
      btnReimprimir.textContent = "🧾 Reimprimir último ticket";
      btnReimprimir.style.cssText =
        "width:100%; margin-top:10px; padding:10px; background:#232631; color:#e5e7eb; border:1px solid #323644; border-radius:8px; font-weight:600; cursor:pointer;";
      btnReimprimir.addEventListener("click", () => {
        const guardado = JSON.parse(localStorage.getItem("cafecontrol_ultimo_ticket") || "null");
        if (!guardado) {
          mostrarToast("Aún no hay ningún ticket registrado en esta sesión.", "warning");
          return;
        }
        mostrarTicketVenta(guardado);
      });
      btnConfirmarVenta.insertAdjacentElement("afterend", btnReimprimir);
    }

    btnConfirmarVenta?.addEventListener("click", async () => {
      if (carrito.length === 0) {
        mostrarToast("Selecciona al menos un producto antes de confirmar la venta.", "warning");
        return;
      }

      const totalActual = carrito.reduce((acc, i) => acc + i.precio * i.qty, 0);
      if (Boolean(Number(prefsSistema.confirmar_venta))) {
        const aceptado = await confirmarAccion(
          `¿Confirmar cobro por $${totalActual.toFixed(2)}?`,
          "Cobrar"
        );
        if (!aceptado) return;
      }

      const itemsVendidos = carrito.map((item) => ({ ...item }));

      try {
        const res = await fetch("/api/ventas", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            usuario_id: usuarioActivo?.id || 1,
            items: itemsVendidos
          })
        });
        const data = await res.json();

        if (res.ok) {
          const folioVenta = data.ventaId || data.venta_id;
          mostrarToast(
            `Venta #${folioVenta} registrada por $${Number(data.total).toFixed(2)}`,
            "success"
          );
          carrito = [];
          actualizarTotalesYCarrito();
          await vincularTarjetasConAiven();

          mostrarTicketVenta({
            folio: folioVenta,
            total: data.total,
            items: itemsVendidos,
            cajero: usuarioActivo?.nombre || "Cajero"
          });
        } else {
          mostrarToast(data.error || "No se pudo registrar la venta", "error");
        }
      } catch (err) {
        mostrarToast("Error de conexión con el servidor", "error");
      }
    });

    vincularTarjetasConAiven();
  }

  // ==========================================
  // 4. INVENTARIO DE MATERIAS PRIMAS (pages/inventario.html)
  // ==========================================
  const inventoryTableBody =
    document.getElementById("inventoryTableBody") ||
    (window.location.pathname.includes("inventario")
      ? document.querySelector("table tbody")
      : null);

  if (inventoryTableBody) {
    let listaInsumos = [];

    const movementForm =
      document.getElementById("movementForm") ||
      Array.from(document.querySelectorAll("form")).find((f) =>
        f.textContent.includes("Registrar")
      );

    const identificarSelectsInventario = () => {
      if (!movementForm) return { tipoSelect: null, insumoSelect: null };
      const selects = Array.from(movementForm.querySelectorAll("select"));

      let tipoSelect = document.getElementById("movementType") || null;
      let insumoSelect = document.getElementById("movementProduct") || null;

      selects.forEach((sel) => {
        const labelTxt = (sel.previousElementSibling?.textContent || "").trim().toLowerCase();
        const optsTxt = Array.from(sel.options)
          .map((o) => o.textContent.toLowerCase())
          .join(" ");

        if (
          !tipoSelect &&
          (labelTxt.includes("tipo") || optsTxt.includes("entrada") || optsTxt.includes("salida"))
        ) {
          tipoSelect = sel;
        } else if (
          !insumoSelect &&
          (labelTxt.includes("producto") ||
            labelTxt.includes("insumo") ||
            labelTxt.includes("materia") ||
            sel !== tipoSelect)
        ) {
          insumoSelect = sel;
        }
      });

      return { tipoSelect, insumoSelect };
    };

    // Ocultar selector de salida manual si existiera
    const { tipoSelect: tipoSelectInicial } = identificarSelectsInventario();
    if (tipoSelectInicial) {
      const labelPrev = tipoSelectInicial.previousElementSibling;
      if (labelPrev && labelPrev.tagName === "LABEL") {
        labelPrev.style.display = "none";
      }
      tipoSelectInicial.style.display = "none";
      const contenedorGrupo = tipoSelectInicial.closest(".form-group");
      if (contenedorGrupo) contenedorGrupo.style.display = "none";
    }

    const limpiarNumero = (n) => Number(Number(n).toFixed(2));

    const cargarInventario = async () => {
      const insRes = await fetch("/api/insumos");
      listaInsumos = await insRes.json();

      inventoryTableBody.innerHTML = "";
      const { insumoSelect } = identificarSelectsInventario();
      if (insumoSelect) insumoSelect.innerHTML = "";

      listaInsumos.forEach((ins) => {
        const actual = limpiarNumero(ins.stock_actual);
        const minimo = limpiarNumero(ins.stock_minimo);
        const esBajo = actual <= minimo;

        const estado = esBajo ? "Stock Bajo" : "Óptimo";
        const colorEstado = esBajo ? "#ef4444" : "#22c55e";

        inventoryTableBody.innerHTML += `
          <tr>
            <td>${ins.emoji} ${ins.nombre}</td>
            <td>${actual} ${ins.unidad}</td>
            <td style="color: ${colorEstado}; font-weight: 600;">${estado}</td>
          </tr>
        `;

        if (insumoSelect) {
          insumoSelect.innerHTML += `<option value="${ins.id}">${ins.nombre} (${actual} ${ins.unidad})</option>`;
        }
      });
    };

    movementForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const { insumoSelect } = identificarSelectsInventario();
      const qtyEl =
        document.getElementById("movementQty") ||
        movementForm.querySelector('input[type="number"]');
      const reasonEl =
        document.getElementById("movementReason") ||
        movementForm.querySelector('input[type="text"]');

      const insumoId = Number(insumoSelect?.value);
      const cantidad = Number(qtyEl?.value);
      const insumo = listaInsumos.find((i) => Number(i.id) === insumoId);

      if (!insumo || isNaN(cantidad) || cantidad <= 0) {
        mostrarToast("Ingresa una cantidad válida mayor a 0.", "warning");
        return;
      }

      const actual = limpiarNumero(insumo.stock_actual);
      const maximo = limpiarNumero(insumo.stock_maximo || 30);
      const disponible = limpiarNumero(Math.max(0, maximo - actual));

      if (actual >= maximo) {
        mostrarToast(
          `Límite alcanzado: ${insumo.nombre} ya tiene el máximo de ${maximo} ${insumo.unidad}. No se pueden agregar más.`,
          "error"
        );
        return;
      }

      if (limpiarNumero(actual + cantidad) > maximo) {
        mostrarToast(
          `Límite máximo de ${maximo} ${insumo.unidad} en ${insumo.nombre}. Solo puedes agregar ${disponible} ${insumo.unidad} más.`,
          "warning"
        );
        return;
      }

      const payload = {
        insumo_id: insumoId,
        tipo: "Entrada",
        cantidad,
        motivo: reasonEl?.value.trim() || "Compra a proveedor"
      };

      const res = await fetch("/api/inventario/movimiento", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (res.ok) {
        e.target.reset();
        await cargarInventario();
        mostrarToast("Inventario de materia prima actualizado en Aiven.", "success");
      } else {
        mostrarToast(data.error || "No se pudo registrar la entrada.", "error");
      }
    });

    cargarInventario();
  }

  // ==========================================
  // 5. REPORTES Y GRÁFICAS REALES (pages/reportes.html)
  // ==========================================
  const salesChart = document.getElementById("salesChart");
  if (salesChart) {
    const periodSelect =
      document.getElementById("reportPeriod") || document.querySelector("select");
    const btnGenerar =
      document.getElementById("btnGenerarReporte") ||
      Array.from(document.querySelectorAll("button")).find((b) =>
        b.textContent.trim().toLowerCase().includes("generar reporte")
      );
    const btnExportar =
      document.getElementById("btnExportarPDF") ||
      Array.from(document.querySelectorAll("button")).find((b) =>
        b.textContent.trim().toLowerCase().includes("exportar")
      );

    const obtenerPeriodoNormalizado = () => {
      if (!periodSelect) return { clave: "semana", etiqueta: "Última semana" };
      const val = (periodSelect.value || "").toLowerCase();
      const texto = (
        periodSelect.options[periodSelect.selectedIndex]?.text || ""
      ).trim();
      const combinado = `${val} ${texto.toLowerCase()}`;

      if (
        combinado.includes("hoy") ||
        combinado.includes("today") ||
        combinado.includes("día") ||
        combinado.includes("dia")
      ) {
        return { clave: "hoy", etiqueta: texto || "Hoy" };
      }
      if (combinado.includes("mes") || combinado.includes("month")) {
        return { clave: "mes", etiqueta: texto || "Último mes" };
      }
      return { clave: "semana", etiqueta: texto || "Última semana" };
    };

    const cargarReportes = async (notificar = false) => {
      try {
        const { clave, etiqueta } = obtenerPeriodoNormalizado();
        const res = await fetch(`/api/reportes?periodo=${clave}`);
        const data = await res.json();

        if (!res.ok) {
          mostrarToast(data.error || "No se pudo generar el reporte.", "error");
          return;
        }

        document.getElementById("statTotalVentas").textContent = `$${Number(
          data.total_ventas || 0
        ).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

        document.getElementById("statProductosVendidos").textContent = String(
          data.productos_vendidos || 0
        );

        document.getElementById("statVentaPromedio").textContent = `$${Number(
          data.venta_promedio || 0
        ).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

        const montosPorDia = [0, 0, 0, 0, 0, 0, 0];
        (data.grafica || []).forEach((item) => {
          const fechaStr = String(item.dia).slice(0, 10);
          const fechaLocal = new Date(`${fechaStr}T12:00:00`);
          if (!isNaN(fechaLocal.getTime())) {
            montosPorDia[fechaLocal.getDay()] += Number(item.monto || 0);
          }
        });

        const maxReal = Math.max(...montosPorDia, 1);
        const topeEje =
          Math.max(...montosPorDia) > 0 ? Math.ceil(Math.max(...montosPorDia) / 10) * 10 : 300;

        document.getElementById("yMax").textContent = `$${topeEje.toLocaleString("es-MX")}`;
        document.getElementById("yMid").textContent = `$${Math.round(
          (topeEje * 2) / 3
        ).toLocaleString("es-MX")}`;
        document.getElementById("yLow").textContent = `$${Math.round(topeEje / 3).toLocaleString(
          "es-MX"
        )}`;

        for (let dia = 0; dia <= 6; dia++) {
          const monto = montosPorDia[dia];
          const barra = document.getElementById(`bar-${dia}`);
          const etiquetaMonto = document.getElementById(`val-${dia}`);
          if (barra) {
            const altura = monto > 0 ? Math.max(8, Math.round((monto / maxReal) * 100)) : 3;
            barra.style.height = `${altura}%`;
            barra.style.opacity = monto > 0 ? "1" : "0.25";
          }
          if (etiquetaMonto) {
            etiquetaMonto.textContent = `$${monto.toFixed(0)}`;
          }
        }

        if (notificar) {
          mostrarToast(`Reporte generado: ${etiqueta}.`, "success");
        }
      } catch (err) {
        console.error("Error al cargar reportes:", err);
        mostrarToast("Error de conexión al generar el reporte.", "error");
      }
    };

    periodSelect?.addEventListener("change", () => cargarReportes(false));
    btnGenerar?.addEventListener("click", (e) => {
      e.preventDefault();
      cargarReportes(true);
    });
    btnExportar?.addEventListener("click", () => window.print());

    cargarReportes(false);
  }

  // ==========================================
  // 6. CONFIGURACIÓN (pages/configuration.html)
  // ==========================================
  const configProductSelect = document.getElementById("configProduct");
  if (configProductSelect) {
    let listaProductosConfig = [];

    const cargarConfiguracion = async () => {
      const [prodRes, userRes, prefRes] = await Promise.all([
        fetch("/api/productos"),
        fetch("/api/usuarios"),
        fetch("/api/preferencias")
      ]);
      listaProductosConfig = await prodRes.json();
      const usuarios = await userRes.json();
      if (prefRes.ok) prefsSistema = await prefRes.json();

      configProductSelect.innerHTML = "";
      listaProductosConfig.forEach((p) => {
        configProductSelect.innerHTML += `<option value="${p.id}">${p.nombre}</option>`;
      });

      if (listaProductosConfig.length > 0) {
        document.getElementById("configPrice").value = Number(
          listaProductosConfig[0].precio
        ).toFixed(2);
        const minInput = document.getElementById("configMinStock");
        if (minInput) minInput.value = listaProductosConfig[0].stock_minimo;
      }

      const usersBody = document.getElementById("usersTableBody");
      if (usersBody) {
        usersBody.innerHTML = "";
        usuarios.forEach((u) => {
          const esAdmin = u.rol === "Administrador";
          const btnEliminar =
            u.usuario === "admin"
              ? "<small style='color:#6b7280;'>Principal</small>"
              : `<button type="button" data-del-user="${u.id}" style="background:#991b1b; color:#fff; border:none; border-radius:6px; padding:4px 10px; cursor:pointer;">Eliminar</button>`;

          usersBody.innerHTML += `
            <tr>
              <td>${u.nombre}</td>
              <td>${u.usuario}</td>
              <td><span class="badge-role ${esAdmin ? "admin" : ""}">${u.rol}</span></td>
              <td>${btnEliminar}</td>
            </tr>
          `;
        });

        usersBody.querySelectorAll("[data-del-user]").forEach((btn) => {
          btn.addEventListener("click", async () => {
            const aceptado = await confirmarAccion("¿Eliminar este usuario?", "Eliminar");
            if (!aceptado) return;
            const res = await fetch(`/api/usuarios/${btn.dataset.delUser}`, {
              method: "DELETE"
            });
            if (res.ok) {
              mostrarToast("Usuario eliminado correctamente.", "success");
              await cargarConfiguracion();
            }
          });
        });
      }

      document.getElementById("prefDefaultCategory").value =
        prefsSistema.categoria_inicial || "todos";
      document.getElementById("prefMaxQty").value = Number(prefsSistema.limite_cantidad || 20);
      document.getElementById("prefBlockNoStock").checked = Boolean(
        Number(prefsSistema.bloquear_sin_stock)
      );
      document.getElementById("prefConfirmSale").checked = Boolean(
        Number(prefsSistema.confirmar_venta)
      );
    };

    configProductSelect.addEventListener("change", (e) => {
      const prod = listaProductosConfig.find((p) => String(p.id) === e.target.value);
      if (prod) {
        document.getElementById("configPrice").value = Number(prod.precio).toFixed(2);
        const minInput = document.getElementById("configMinStock");
        if (minInput) minInput.value = prod.stock_minimo;
      }
    });

    document.getElementById("configForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const id = configProductSelect.value;
      const precio = document.getElementById("configPrice").value;
      const stock_minimo = document.getElementById("configMinStock")?.value || 10;

      const res = await fetch(`/api/productos/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ precio, stock_minimo })
      });

      if (res.ok) {
        await cargarConfiguracion();
        mostrarToast("Precio y configuración guardados en Aiven.", "success");
      } else {
        mostrarToast("Error al actualizar el producto.", "error");
      }
    });

    document.getElementById("newUserForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const payload = {
        nombre: document.getElementById("newUserName").value.trim(),
        usuario: document.getElementById("newUserUsername").value.trim(),
        password: document.getElementById("newUserPassword").value.trim(),
        rol: document.getElementById("newUserRole").value
      };

      const res = await fetch("/api/usuarios", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        e.target.reset();
        await cargarConfiguracion();
        mostrarToast("Usuario creado correctamente en Aiven.", "success");
      } else {
        mostrarToast(
          "Error al crear el usuario (verifica que el nombre de usuario no exista ya).",
          "error"
        );
      }
    });

    document.getElementById("prefsForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const payload = {
        categoria_inicial: document.getElementById("prefDefaultCategory").value,
        limite_cantidad: Number(document.getElementById("prefMaxQty").value),
        bloquear_sin_stock: document.getElementById("prefBlockNoStock").checked,
        confirmar_venta: document.getElementById("prefConfirmSale").checked
      };

      try {
        const res = await fetch("/api/preferencias", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        const data = await res.json();

        if (res.ok) {
          await cargarConfiguracion();
          mostrarToast("Preferencias guardadas correctamente en Aiven.", "success");
        } else {
          mostrarToast("Error al guardar: " + (data.error || "No se pudo actualizar"), "error");
        }
      } catch (err) {
        mostrarToast("Error de conexión con el servidor al guardar preferencias.", "error");
      }
    });

    cargarConfiguracion();
  }
});