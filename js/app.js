// =========================================================
// CONTROL DE ACCESO SÍNCRONO POR ROL (ANTES DE RENDERIZAR DOM)
// =========================================================
(function verificarRolInicial() {
  const ruta = window.location.pathname;
  const esLogin = ruta.endsWith("index.html") || ruta === "/" || ruta === "";
  const rawUser = localStorage.getItem("usuarioActivo");

  if (!rawUser && !esLogin) {
    window.location.href = "../index.html";
    return;
  }

  if (rawUser) {
    try {
      const user = JSON.parse(rawUser);
      const esAdmin = user.rol === "Administrador";
      if (!esAdmin) {
        document.documentElement.classList.add("rol-cajero");
        if (ruta.includes("inventario.html") || ruta.includes("configuracion.html")) {
          window.location.href = "dashboard.html";
        }
      }
    } catch (e) {
      localStorage.removeItem("usuarioActivo");
    }
  }
})();

document.addEventListener("DOMContentLoaded", () => {
  // Inyectar estilos de rol, notificaciones Toast, Modal oscuro y Ticket térmico
  if (!document.getElementById("cafecontrol-dynamic-styles")) {
    const style = document.createElement("style");
    style.id = "cafecontrol-dynamic-styles";
    style.textContent = `
      html.rol-cajero .admin-only { display: none !important; }
      #toast-container {
        position: fixed; bottom: 20px; right: 20px; z-index: 9999;
        display: flex; flex-direction: column; gap: 10px;
      }
      .cc-toast {
        min-width: 280px; max-width: 380px; padding: 14px 16px;
        border-radius: 10px; background: #1e222d; color: #f3f4f6;
        border-left: 5px solid #3b82f6; box-shadow: 0 10px 25px rgba(0,0,0,0.45);
        display: flex; align-items: center; justify-content: space-between; gap: 12px;
        font-size: 0.92rem; animation: slideInToast 0.25s ease-out;
      }
      .cc-toast.success { border-left-color: #22c55e; }
      .cc-toast.error   { border-left-color: #ef4444; }
      .cc-toast.warning { border-left-color: #f59e0b; }
      @keyframes slideInToast {
        from { transform: translateX(30px); opacity: 0; }
        to   { transform: translateX(0); opacity: 1; }
      }
      .cc-modal-backdrop {
        position: fixed; inset: 0; background: rgba(0,0,0,0.72);
        display: flex; align-items: center; justify-content: center; z-index: 10000;
      }
      .cc-modal-box {
        background: #1a1d26; border: 1px solid #2e3342; border-radius: 14px;
        padding: 24px; width: 92%; max-width: 400px; color: #f9fafb;
        box-shadow: 0 20px 40px rgba(0,0,0,0.6);
      }
      .cc-modal-actions {
        display: flex; justify-content: flex-end; gap: 10px; margin-top: 20px;
      }
      .cc-btn-sec {
        background: #2b3040; color: #e5e7eb; border: none; padding: 9px 16px;
        border-radius: 8px; cursor: pointer; font-weight: 600;
      }
      .cc-btn-pri {
        background: #d92626; color: #fff; border: none; padding: 9px 16px;
        border-radius: 8px; cursor: pointer; font-weight: 600;
      }
      .ticket-paper {
        background: #fff; color: #111; font-family: 'Courier New', monospace;
        padding: 18px; border-radius: 6px; width: 300px; margin: 0 auto;
        font-size: 0.85rem; line-height: 1.4;
      }
      @media print {
        body * { visibility: hidden; }
        #ticket-print-area, #ticket-print-area * { visibility: visible; }
        #ticket-print-area { position: fixed; left: 0; top: 0; width: 80mm; }
      }
    `;
    document.head.appendChild(style);
  }

  // ==========================================
  // UTILIDADES GLOBALES (TOAST, MODAL, TICKET)
  // ==========================================
  function mostrarToast(mensaje, tipo = "info") {
    let container = document.getElementById("toast-container");
    if (!container) {
      container = document.createElement("div");
      container.id = "toast-container";
      document.body.appendChild(container);
    }
    const iconos = { success: "✅", error: "❌", warning: "⚠️", info: "ℹ️" };
    const toast = document.createElement("div");
    toast.className = `cc-toast ${tipo}`;
    toast.innerHTML = `
      <span>${iconos[tipo] || "ℹ️"} ${mensaje}</span>
      <button style="background:none;border:none;color:#9ca3af;cursor:pointer;font-size:1rem;">✕</button>
    `;
    toast.querySelector("button").onclick = () => toast.remove();
    container.appendChild(toast);
    setTimeout(() => toast.remove(), 4500);
  }

  function mostrarConfirmacion(titulo, mensaje) {
    return new Promise((resolve) => {
      const backdrop = document.createElement("div");
      backdrop.className = "cc-modal-backdrop";
      backdrop.innerHTML = `
        <div class="cc-modal-box">
          <h3 style="margin-bottom:8px;font-size:1.15rem;">${titulo}</h3>
          <p style="color:#d1d5db;font-size:0.95rem;">${mensaje}</p>
          <div class="cc-modal-actions">
            <button class="cc-btn-sec" id="modalCancelBtn">Cancelar</button>
            <button class="cc-btn-pri" id="modalOkBtn">Confirmar</button>
          </div>
        </div>
      `;
      document.body.appendChild(backdrop);
      backdrop.querySelector("#modalCancelBtn").onclick = () => {
        backdrop.remove();
        resolve(false);
      };
      backdrop.querySelector("#modalOkBtn").onclick = () => {
        backdrop.remove();
        resolve(true);
      };
    });
  }

  function mostrarTicketVenta(ticket) {
    if (!ticket) {
      mostrarToast("Aún no hay ningún ticket registrado para reimprimir.", "warning");
      return;
    }
    const backdrop = document.createElement("div");
    backdrop.className = "cc-modal-backdrop";
    const filas = ticket.items
      .map(
        (it) =>
          `<div style="display:flex;justify-content:space-between;">
            <span>${it.qty}x ${it.nombre}</span>
            <span>$${(Number(it.precio) * Number(it.qty)).toFixed(2)}</span>
          </div>`
      )
      .join("");

    backdrop.innerHTML = `
      <div class="cc-modal-box" style="max-width:360px;">
        <div id="ticket-print-area" class="ticket-paper">
          <div style="text-align:center;border-bottom:1px dashed #333;padding-bottom:8px;margin-bottom:8px;">
            <strong>CAFÉCONTROL POS</strong><br/>
            <span>Hot Dogs • Papas • Refrescos</span><br/>
            <small>Ticket #${ticket.venta_id} — ${new Date(ticket.fecha).toLocaleString("es-MX")}</small>
          </div>
          ${filas}
          <div style="border-top:1px dashed #333;margin-top:8px;padding-top:8px;display:flex;justify-content:space-between;font-weight:bold;">
            <span>TOTAL:</span>
            <span>$${Number(ticket.total).toFixed(2)}</span>
          </div>
          <div style="text-align:center;margin-top:10px;font-size:0.78rem;">
            ¡Gracias por su preferencia!
          </div>
        </div>
        <div class="cc-modal-actions" style="justify-content:center;">
          <button class="cc-btn-sec" id="closeTicketBtn">Cerrar</button>
          <button class="cc-btn-pri" id="printTicketBtn">🖨️ Imprimir / PDF</button>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);
    backdrop.querySelector("#closeTicketBtn").onclick = () => backdrop.remove();
    backdrop.querySelector("#printTicketBtn").onclick = () => window.print();
  }

  // Cerrar sesión global
  const logoutBtn = document.getElementById("logoutBtn");
  if (logoutBtn) {
    logoutBtn.addEventListener("click", () => {
      localStorage.removeItem("usuarioActivo");
      window.location.href = "../index.html";
    });
  }

  // ==========================================
  // 1. INICIO DE SESIÓN (index.html)
  // ==========================================
  const loginForm = document.getElementById("loginForm");
  if (loginForm) {
    loginForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const usuario = document.getElementById("username")?.value.trim();
      const password = document.getElementById("password")?.value.trim();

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
        localStorage.setItem("usuarioActivo", JSON.stringify(data.usuario));
        window.location.href = "pages/dashboard.html";
      } catch (err) {
        mostrarToast("Error de conexión con el servidor", "error");
      }
    });
  }

  // ==========================================
  // 2. PANEL PRINCIPAL (pages/dashboard.html)
  // ==========================================
  const welcomeTitle = document.getElementById("welcomeTitle");
  if (welcomeTitle) {
    const user = JSON.parse(localStorage.getItem("usuarioActivo") || "{}");
    if (user.nombre) {
      welcomeTitle.textContent = `¡Bienvenido, ${user.nombre}!`;
    }
  }

  // ==========================================
  // 3. PUNTO DE VENTA (pages/ventas.html)
  // ==========================================
  const cartItemsContainer = document.getElementById("cartItems");
  if (cartItemsContainer) {
    let productosDB = [];
    let insumosDB = [];
    let recetasDB = [];
    let carrito = [];
    let cantidadStepper = 1;
    let prefsSistema = {
      categoria_inicial: "Todos",
      limite_cantidad: 20,
      bloquear_sin_stock: 1,
      pedir_confirmacion: 1
    };

    const totalHeaderEl = document.getElementById("headerTotal");
    const subtotalEl = document.getElementById("cartSubtotal");
    const qtyValueEl = document.getElementById("qtyValue");
    const confirmSaleBtn = document.getElementById("confirmSaleBtn");

    // Botón de reimpresión debajo de Confirmar Venta
    if (confirmSaleBtn && !document.getElementById("reprintTicketBtn")) {
      const reprintBtn = document.createElement("button");
      reprintBtn.id = "reprintTicketBtn";
      reprintBtn.type = "button";
      reprintBtn.className = "cc-btn-sec";
      reprintBtn.style.cssText = "width:100%;margin-top:10px;padding:11px;";
      reprintBtn.textContent = "🧾 Reimprimir último ticket";
      reprintBtn.onclick = () => {
        const ultimo = JSON.parse(localStorage.getItem("ultimoTicket") || "null");
        mostrarTicketVenta(ultimo);
      };
      confirmSaleBtn.parentNode.appendChild(reprintBtn);
    }

    document.getElementById("qtyMinus")?.addEventListener("click", () => {
      if (cantidadStepper > 1) {
        cantidadStepper--;
        if (qtyValueEl) qtyValueEl.textContent = cantidadStepper;
      }
    });

    document.getElementById("qtyPlus")?.addEventListener("click", () => {
      const maxLim = Number(prefsSistema.limite_cantidad || 20);
      if (cantidadStepper < maxLim) {
        cantidadStepper++;
        if (qtyValueEl) qtyValueEl.textContent = cantidadStepper;
      } else {
        mostrarToast(`El límite máximo por producto en una orden es ${maxLim}.`, "warning");
      }
    });

    const validarStockDisponible = (producto, cantidadNuevaTotal) => {
      if (Number(prefsSistema.bloquear_sin_stock) !== 1) return true;
      const recetaProd = recetasDB.filter((r) => Number(r.producto_id) === Number(producto.id));
      for (const r of recetaProd) {
        const ins = insumosDB.find((i) => Number(i.id) === Number(r.insumo_id));
        if (ins) {
          const requerido = Number(r.cantidad_requerida) * cantidadNuevaTotal;
          if (Number(ins.stock_actual) < requerido) {
            mostrarToast(
              `Stock insuficiente de ${ins.nombre} (${ins.stock_actual} ${ins.unidad} disponibles).`,
              "error"
            );
            return false;
          }
        }
      }
      return true;
    };

    const actualizarTotalesYCarrito = () => {
      cartItemsContainer.innerHTML = "";
      let total = 0;

      carrito.forEach((item, idx) => {
        const sub = Number(item.precio) * Number(item.qty);
        total += sub;
        const row = document.createElement("div");
        row.className = "cart-item";
        row.innerHTML = `
          <span><strong>${item.qty}x</strong> ${item.nombre}</span>
          <div style="display:flex;align-items:center;gap:8px;">
            <span>$${sub.toFixed(2)}</span>
            <button type="button" class="btn-remove-item" data-idx="${idx}">✕</button>
          </div>
        `;
        row.querySelector("button").onclick = () => {
          carrito.splice(idx, 1);
          actualizarTotalesYCarrito();
        };
        cartItemsContainer.appendChild(row);
      });

      if (totalHeaderEl) totalHeaderEl.textContent = `Total: $${total.toFixed(2)}`;
      if (subtotalEl) subtotalEl.textContent = `$${total.toFixed(2)}`;
    };

    const agregarAlCarrito = (producto) => {
      const maxLimite = Number(prefsSistema.limite_cantidad || 20);
      const existente = carrito.find((c) => Number(c.id) === Number(producto.id));
      const nuevaCantidad = (existente ? existente.qty : 0) + cantidadStepper;

      if (nuevaCantidad > maxLimite) {
        mostrarToast(`Límite máximo alcanzado (${maxLimite} unidades por producto).`, "warning");
        return;
      }

      if (!validarStockDisponible(producto, nuevaCantidad)) return;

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
      if (qtyValueEl) qtyValueEl.textContent = "1";
      actualizarTotalesYCarrito();
    };

    const inicializarVentas = async () => {
      const [prodRes, insRes, recRes, prefRes] = await Promise.all([
        fetch("/api/productos"),
        fetch("/api/insumos"),
        fetch("/api/recetas"),
        fetch("/api/preferencias")
      ]);
      productosDB = await prodRes.json();
      insumosDB = await insRes.json();
      recetasDB = await recRes.json();
      prefsSistema = await prefRes.json();

      // Ordenar por longitud descendente para evitar colisión entre "Hot Dog" y "Hot Dog Especial"
      const ordenados = [...productosDB].sort((a, b) => b.nombre.length - a.nombre.length);
      document.querySelectorAll(".product-card").forEach((card) => {
        const textoCard = card.textContent.toLowerCase();
        const prodMatch = ordenados.find((p) => textoCard.includes(p.nombre.toLowerCase()));
        if (prodMatch) {
          card.onclick = () => agregarAlCarrito(prodMatch);
        }
      });
    };

    confirmSaleBtn?.addEventListener("click", async () => {
      if (carrito.length === 0) {
        mostrarToast("Selecciona al menos un producto antes de confirmar.", "warning");
        return;
      }

      const total = carrito.reduce((acc, it) => acc + it.precio * it.qty, 0);

      if (Number(prefsSistema.pedir_confirmacion) === 1) {
        const ok = await mostrarConfirmacion(
          "Confirmar Venta",
          `¿Deseas registrar esta venta por un total de $${total.toFixed(2)}?`
        );
        if (!ok) return;
      }

      const user = JSON.parse(localStorage.getItem("usuarioActivo") || "{}");
      const res = await fetch("/api/ventas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: carrito, usuario_id: user.id || 1 })
      });

      const data = await res.json();
      if (!res.ok) {
        mostrarToast(data.error || "No se pudo registrar la venta.", "error");
        return;
      }

      const ticketGenerado = {
        venta_id: data.venta_id,
        fecha: data.fecha,
        total,
        items: [...carrito]
      };
      localStorage.setItem("ultimoTicket", JSON.stringify(ticketGenerado));

      carrito = [];
      actualizarTotalesYCarrito();
      mostrarToast(`Venta #${data.venta_id} registrada correctamente.`, "success");
      mostrarTicketVenta(ticketGenerado);

      // Refrescar existencias tras el descuento por receta
      const insRes = await fetch("/api/insumos");
      insumosDB = await insRes.json();
    });

    inicializarVentas();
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

    // Ocultar selector de tipo de movimiento si existiera en versiones anteriores
    const tipoSelectLegacy = document.getElementById("movementType");
    if (tipoSelectLegacy) {
      const grupo = tipoSelectLegacy.closest(".form-group") || tipoSelectLegacy.parentElement;
      if (grupo) grupo.style.display = "none";
    }

    const obtenerSelectInsumo = () => {
      if (!movementForm) return null;
      return (
        document.getElementById("movementProduct") ||
        Array.from(movementForm.querySelectorAll("select")).find(
          (sel) => sel.id !== "movementType"
        )
      );
    };

    const formatearNum = (n) => Number(Number(n).toFixed(2));

    const cargarInventario = async () => {
      const insRes = await fetch("/api/insumos");
      listaInsumos = await insRes.json();

      inventoryTableBody.innerHTML = "";
      const insumoSelect = obtenerSelectInsumo();
      if (insumoSelect) insumoSelect.innerHTML = "";

      listaInsumos.forEach((ins) => {
        const actual = formatearNum(ins.stock_actual);
        const minimo = formatearNum(ins.stock_minimo);
        const maximo = formatearNum(ins.stock_maximo || 30);
        const esBajo = actual <= minimo;
        const esLleno = actual >= maximo;

        const estado = esBajo ? "Stock Bajo" : esLleno ? "Límite Máximo" : "Óptimo";
        const colorEstado = esBajo ? "#ef4444" : esLleno ? "#f59e0b" : "#22c55e";

        inventoryTableBody.innerHTML += `
          <tr>
            <td>${ins.emoji} ${ins.nombre}</td>
            <td>${actual} ${ins.unidad}</td>
            <td>${minimo} ${ins.unidad}</td>
            <td>${maximo} ${ins.unidad}</td>
            <td style="color: ${colorEstado}; font-weight: 600;">${estado}</td>
          </tr>
        `;

        if (insumoSelect) {
          insumoSelect.innerHTML += `<option value="${ins.id}">${ins.nombre} (${actual} / ${maximo} ${ins.unidad})</option>`;
        }
      });
    };

    movementForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const insumoSelect = obtenerSelectInsumo();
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

      const actual = formatearNum(insumo.stock_actual);
      const maximo = formatearNum(insumo.stock_maximo || 30);
      const disponible = formatearNum(Math.max(0, maximo - actual));

      if (actual >= maximo) {
        mostrarToast(
          `Límite alcanzado: ${insumo.nombre} ya tiene el máximo de ${maximo} ${insumo.unidad}. No se pueden agregar más.`,
          "error"
        );
        return;
      }

      if (formatearNum(actual + cantidad) > maximo) {
        mostrarToast(
          `No puedes superar el límite de ${maximo} ${insumo.unidad} en ${insumo.nombre}. Solo puedes agregar ${disponible} ${insumo.unidad} más.`,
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
  // 5. REPORTES DE VENTAS (pages/reportes.html)
  // ==========================================
  const generateReportBtn = document.getElementById("generateReportBtn");
  if (generateReportBtn) {
    const cargarReportes = async () => {
      const periodo = document.getElementById("reportPeriod")?.value || "hoy";
      const res = await fetch(`/api/reportes?periodo=${periodo}`);
      const data = await res.json();

      const totalEl = document.getElementById("reportTotalSales");
      const countEl = document.getElementById("reportProductsSold");
      const avgEl = document.getElementById("reportAvgSale");

      if (totalEl) totalEl.textContent = `$${Number(data.total_ventas || 0).toFixed(2)}`;
      if (countEl) countEl.textContent = data.productos_vendidos || 0;
      if (avgEl) avgEl.textContent = `$${Number(data.venta_promedio || 0).toFixed(2)}`;

      // Acumular montos de Lunes (0) a Domingo (6)
      const montosPorDia = [0, 0, 0, 0, 0, 0, 0];
      (data.grafica || []).forEach((row) => {
        const fechaLocal = new Date(`${row.dia}T12:00:00`);
        const jsDay = fechaLocal.getDay(); // 0 = Dom, 1 = Lun ... 6 = Sáb
        const idx = jsDay === 0 ? 6 : jsDay - 1;
        montosPorDia[idx] += Number(row.monto || 0);
      });

      const maxReal = Math.max(...montosPorDia, 1);
      const hayVentas = montosPorDia.some((m) => m > 0);
      const topeEje = hayVentas ? Math.ceil(maxReal / 10) * 10 : 300;

      document.querySelectorAll(".chart-bar").forEach((bar, i) => {
        const monto = montosPorDia[i] || 0;
        const altura = monto > 0 ? Math.max(8, Math.round((monto / topeEje) * 100)) : 3;
        bar.style.height = `${altura}%`;
        const label = bar.parentElement?.querySelector(".bar-value");
        if (label) label.textContent = `$${monto}`;
      });
    };

    generateReportBtn.addEventListener("click", cargarReportes);
    document.getElementById("exportPdfBtn")?.addEventListener("click", () => window.print());
    cargarReportes();
  }

  // ==========================================
  // 6. CONFIGURACIÓN Y PREFERENCIAS (pages/configuracion.html)
  // ==========================================
  const savePrefsBtn = document.getElementById("savePrefsBtn");
  if (savePrefsBtn) {
    const cargarPreferencias = async () => {
      const res = await fetch("/api/preferencias");
      const prefs = await res.json();
      const catEl = document.getElementById("prefDefaultCategory");
      const limEl = document.getElementById("prefMaxQty");
      const blkEl = document.getElementById("prefBlockNoStock");
      const cnfEl = document.getElementById("prefConfirmSale");

      if (catEl) catEl.value = prefs.categoria_inicial || "Todos";
      if (limEl) limEl.value = prefs.limite_cantidad || 20;
      if (blkEl) blkEl.checked = Number(prefs.bloquear_sin_stock) === 1;
      if (cnfEl) cnfEl.checked = Number(prefs.pedir_confirmacion) === 1;
    };

    savePrefsBtn.addEventListener("click", async () => {
      const payload = {
        categoria_inicial: document.getElementById("prefDefaultCategory")?.value || "Todos",
        limite_cantidad: Number(document.getElementById("prefMaxQty")?.value || 20),
        bloquear_sin_stock: document.getElementById("prefBlockNoStock")?.checked,
        pedir_confirmacion: document.getElementById("prefConfirmSale")?.checked
      };

      const res = await fetch("/api/preferencias", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        mostrarToast("Preferencias guardadas correctamente.", "success");
      } else {
        mostrarToast("Error al guardar preferencias.", "error");
      }
    });

    cargarPreferencias();
  }
});