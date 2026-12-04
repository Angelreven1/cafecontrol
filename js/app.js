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
      alert("Acceso denegado: solo el Administrador puede ingresar a este apartado.");
      window.location.replace("dashboard.html");
    }
  }
})();

document.addEventListener("DOMContentLoaded", async () => {
  const usuarioActivo = JSON.parse(localStorage.getItem("cafecontrol_user") || "null");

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
          alert(data.error || "Usuario o contraseña incorrectos");
          return;
        }

        localStorage.setItem("cafecontrol_user", JSON.stringify(data.usuario));
        window.location.href = "pages/dashboard.html";
      } catch (err) {
        alert("Error de conexión con el servidor");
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
          alert(`El límite configurado por producto es de ${maxLimite} unidades.`);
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
        alert(`No hay insumos suficientes para preparar ${producto.nombre}`);
        return;
      }

      const existente = carrito.find((i) => i.id === producto.id);
      const nuevaCantidad = (existente ? existente.qty : 0) + cantidadStepper;

      if (nuevaCantidad > maxLimite) {
        alert(`Límite máximo configurado: ${maxLimite} unidades de ${producto.nombre} por orden.`);
        return;
      }

      if (bloquear && nuevaCantidad > Number(producto.stock_actual)) {
        alert(
          `Solo alcanza la materia prima para ${producto.stock_actual} unidades de ${producto.nombre}`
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

          // Eliminar cualquier etiqueta de disponibilidad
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

    btnConfirmarVenta?.addEventListener("click", async () => {
      if (carrito.length === 0) {
        alert("Selecciona al menos un producto antes de confirmar la venta.");
        return;
      }

      const totalActual = carrito.reduce((acc, i) => acc + i.precio * i.qty, 0);
      if (
        Boolean(Number(prefsSistema.confirmar_venta)) &&
        !confirm(`¿Confirmar cobro por $${totalActual.toFixed(2)}?`)
      ) {
        return;
      }

      try {
        const res = await fetch("/api/ventas", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            usuario_id: usuarioActivo?.id || 1,
            items: carrito
          })
        });
        const data = await res.json();

        if (res.ok) {
          alert(`Venta #${data.ventaId} registrada por $${Number(data.total).toFixed(2)}`);
          carrito = [];
          actualizarTotalesYCarrito();
          await vincularTarjetasConAiven();
        } else {
          alert(data.error || "No se pudo registrar la venta");
        }
      } catch (err) {
        alert("Error de conexión con el servidor");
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
          (labelTxt.includes("producto") || labelTxt.includes("insumo") || sel !== tipoSelect)
        ) {
          insumoSelect = sel;
        }
      });

      return { tipoSelect, insumoSelect };
    };

    const cargarInventario = async () => {
      const insRes = await fetch("/api/insumos");
      const insumos = await insRes.json();

      const tabla = inventoryTableBody.closest("table");
      const numColumnas = tabla ? tabla.querySelectorAll("thead th").length : 4;

      inventoryTableBody.innerHTML = "";
      const { insumoSelect } = identificarSelectsInventario();
      if (insumoSelect) insumoSelect.innerHTML = "";

      insumos.forEach((ins) => {
        const actual = Number(ins.stock_actual);
        const minimo = Number(ins.stock_minimo);
        const esBajo = actual <= minimo;
        const estado = esBajo ? "Stock Bajo" : "Óptimo";
        const colorEstado = esBajo ? "#ef4444" : "#22c55e";

        if (numColumnas === 4) {
          inventoryTableBody.innerHTML += `
            <tr>
              <td>${ins.emoji} ${ins.nombre}</td>
              <td>${actual} ${ins.unidad}</td>
              <td>${minimo} ${ins.unidad}</td>
              <td style="color: ${colorEstado}; font-weight: 600;">${estado}</td>
            </tr>
          `;
        } else {
          inventoryTableBody.innerHTML += `
            <tr>
              <td>${ins.emoji} ${ins.nombre}</td>
              <td>${ins.categoria}</td>
              <td>${actual} ${ins.unidad}</td>
              <td>${minimo} ${ins.unidad}</td>
              <td style="color: ${colorEstado}; font-weight: 600;">${estado}</td>
            </tr>
          `;
        }

        if (insumoSelect) {
          insumoSelect.innerHTML += `<option value="${ins.id}">${ins.nombre} (${actual} ${ins.unidad})</option>`;
        }
      });
    };

    movementForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const { tipoSelect, insumoSelect } = identificarSelectsInventario();
      const qtyEl =
        document.getElementById("movementQty") ||
        movementForm.querySelector('input[type="number"]');
      const reasonEl =
        document.getElementById("movementReason") ||
        movementForm.querySelector('input[type="text"]');

      const rawTipo = (
        tipoSelect?.value ||
        tipoSelect?.options[tipoSelect.selectedIndex]?.text ||
        "Entrada"
      ).toLowerCase();
      const tipoNormalizado = rawTipo.includes("salida") ? "Salida" : "Entrada";

      const payload = {
        insumo_id: Number(insumoSelect?.value),
        tipo: tipoNormalizado,
        cantidad: Number(qtyEl?.value),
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
        alert("Inventario de materia prima actualizado en Aiven.");
      } else {
        alert("Error al registrar el movimiento: " + (data.error || ""));
      }
    });

    cargarInventario();
  }

  // ==========================================
  // 5. REPORTES Y GRÁFICAS REALES (pages/reportes.html)
  // ==========================================
  const salesChart = document.getElementById("salesChart");
  if (salesChart) {
    const periodSelect = document.getElementById("reportPeriod");
    const btnGenerar = document.getElementById("btnGenerarReporte");
    const btnExportar = document.getElementById("btnExportarPDF");

    const cargarReportes = async () => {
      try {
        const periodo = periodSelect?.value || "semana";
        const res = await fetch(`/api/reportes?periodo=${periodo}`);
        const data = await res.json();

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
      } catch (err) {
        console.error("Error al cargar reportes:", err);
      }
    };

    periodSelect?.addEventListener("change", cargarReportes);
    btnGenerar?.addEventListener("click", cargarReportes);
    btnExportar?.addEventListener("click", () => window.print());

    cargarReportes();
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
            if (!confirm("¿Eliminar este usuario?")) return;
            const res = await fetch(`/api/usuarios/${btn.dataset.delUser}`, {
              method: "DELETE"
            });
            if (res.ok) await cargarConfiguracion();
          });
        });
      }

      // Cargar preferencias guardadas desde Aiven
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
        alert("Precio y configuración guardados en Aiven.");
      } else {
        alert("Error al actualizar el producto.");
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
        alert("Usuario creado correctamente en Aiven.");
      } else {
        alert("Error al crear el usuario (verifica que el nombre de usuario no exista ya).");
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
          alert("Preferencias guardadas correctamente en Aiven.");
        } else {
          alert("Error al guardar: " + (data.error || "No se pudo actualizar"));
        }
      } catch (err) {
        alert("Error de conexión con el servidor al guardar preferencias.");
      }
    });

    cargarConfiguracion();
  }
});