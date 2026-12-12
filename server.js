const express = require("express");
const path = require("path");
const pool = require("./db");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname)));

// ==========================================
// 1. AUTENTICACIÓN
// ==========================================
app.post("/api/login", async (req, res) => {
  const { usuario, password } = req.body;
  try {
    const [rows] = await pool.query(
      "SELECT id, nombre, usuario, rol FROM usuarios WHERE usuario = ? AND password = ? LIMIT 1",
      [usuario, password]
    );
    if (rows.length === 0) {
      return res.status(401).json({ error: "Usuario o contraseña incorrectos" });
    }
    res.json({ ok: true, usuario: rows[0] });
  } catch (err) {
    console.error("Error en /api/login:", err);
    res.status(500).json({ error: "Error interno del servidor" });
  }
});

// ==========================================
// 2. PRODUCTOS
// ==========================================
app.get("/api/productos", async (req, res) => {
  try {
    const [rows] = await pool.query("SELECT * FROM productos ORDER BY id ASC");
    res.json(rows);
  } catch (err) {
    console.error("Error en GET /api/productos:", err);
    res.status(500).json({ error: "Error al obtener productos" });
  }
});

app.post("/api/productos", async (req, res) => {
  const { nombre, categoria, precio, emoji } = req.body;
  if (!nombre || isNaN(Number(precio))) {
    return res.status(400).json({ error: "Datos de producto inválidos" });
  }
  try {
    const [result] = await pool.query(
      "INSERT INTO productos (nombre, categoria, precio, emoji) VALUES (?, ?, ?, ?)",
      [nombre, categoria || "Hot Dogs", Number(precio), emoji || "🌭"]
    );
    res.json({ ok: true, id: result.insertId });
  } catch (err) {
    console.error("Error en POST /api/productos:", err);
    res.status(500).json({ error: "Error al crear producto" });
  }
});

app.put("/api/productos/:id", async (req, res) => {
  const { nombre, categoria, precio, emoji } = req.body;
  try {
    await pool.query(
      "UPDATE productos SET nombre = ?, categoria = ?, precio = ?, emoji = ? WHERE id = ?",
      [nombre, categoria, Number(precio), emoji || "🌭", req.params.id]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error("Error en PUT /api/productos:", err);
    res.status(500).json({ error: "Error al actualizar producto" });
  }
});

app.delete("/api/productos/:id", async (req, res) => {
  try {
    await pool.query("DELETE FROM productos WHERE id = ?", [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    console.error("Error en DELETE /api/productos:", err);
    res.status(500).json({ error: "Error al eliminar producto" });
  }
});

// ==========================================
// 3. INVENTARIO (Solo entradas + límite máximo)
// ==========================================
app.get("/api/insumos", async (req, res) => {
  try {
    const [rows] = await pool.query("SELECT * FROM insumos ORDER BY id ASC");
    res.json(rows);
  } catch (err) {
    console.error("Error en GET /api/insumos:", err);
    res.status(500).json({ error: "Error al obtener insumos" });
  }
});

app.post("/api/inventario/movimiento", async (req, res) => {
  const { insumo_id, tipo, cantidad, motivo } = req.body;
  const cantNum = Number(cantidad);

  if (tipo && tipo !== "Entrada") {
    return res.status(400).json({
      error: "Las salidas manuales están deshabilitadas; el inventario solo disminuye mediante ventas."
    });
  }

  if (!insumo_id || isNaN(cantNum) || cantNum <= 0) {
    return res.status(400).json({ error: "Ingresa una cantidad válida mayor a 0." });
  }

  try {
    const [rows] = await pool.query("SELECT * FROM insumos WHERE id = ?", [insumo_id]);
    if (rows.length === 0) {
      return res.status(404).json({ error: "Insumo no encontrado." });
    }

    const insumo = rows[0];
    const actual = Number(insumo.stock_actual);
    const maximo = Number(insumo.stock_maximo || 30);
    const disponible = Math.max(0, Number((maximo - actual).toFixed(2)));

    if (actual >= maximo) {
      return res.status(400).json({
        error: `Límite alcanzado: ${insumo.nombre} ya tiene el máximo de ${maximo} ${insumo.unidad}.`
      });
    }

    if (Number((actual + cantNum).toFixed(2)) > maximo) {
      return res.status(400).json({
        error: `Límite de ${maximo} ${insumo.unidad} excedido para ${insumo.nombre}. Solo puedes agregar hasta ${disponible} ${insumo.unidad}.`
      });
    }

    await pool.query(
      "UPDATE insumos SET stock_actual = ROUND(stock_actual + ?, 2) WHERE id = ?",
      [cantNum, insumo_id]
    );

    await pool.query(
      "INSERT INTO movimientos_inventario (insumo_id, tipo, cantidad, motivo) VALUES (?, 'Entrada', ?, ?)",
      [insumo_id, cantNum, motivo || "Compra a proveedor"]
    );

    res.json({ ok: true, mensaje: "Entrada registrada correctamente." });
  } catch (err) {
    console.error("Error en POST /api/inventario/movimiento:", err);
    res.status(500).json({ error: "Error al actualizar el inventario." });
  }
});

// ==========================================
// 4. PUNTO DE VENTA (Descuento automático por receta)
// ==========================================
app.get("/api/recetas", async (req, res) => {
  try {
    const [rows] = await pool.query("SELECT * FROM producto_insumos");
    res.json(rows);
  } catch (err) {
    res.json([]);
  }
});

app.post("/api/ventas", async (req, res) => {
  const { items, usuario_id } = req.body;
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: "El carrito está vacío." });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // Verificar preferencias del sistema
    const [prefRows] = await conn.query("SELECT * FROM preferencias LIMIT 1");
    const bloquearSinStock = prefRows.length ? Number(prefRows[0].bloquear_sin_stock) === 1 : true;

    // Calcular requerimientos totales de materia prima según receta
    const consumoPorInsumo = new Map();
    let totalVenta = 0;

    for (const item of items) {
      const qty = Number(item.qty || item.cantidad || 1);
      const precio = Number(item.precio);
      totalVenta += precio * qty;

      const [recetaRows] = await conn.query(
        "SELECT insumo_id, cantidad_requerida FROM producto_insumos WHERE producto_id = ?",
        [item.id]
      );

      for (const r of recetaRows) {
        const reqTotal = Number(r.cantidad_requerida) * qty;
        const prev = consumoPorInsumo.get(r.insumo_id) || 0;
        consumoPorInsumo.set(r.insumo_id, Number((prev + reqTotal).toFixed(2)));
      }
    }

    // Validar disponibilidad de insumos antes de descontar
    if (bloquearSinStock) {
      for (const [insumoId, requerido] of consumoPorInsumo.entries()) {
        const [insRows] = await conn.query(
          "SELECT nombre, stock_actual, unidad FROM insumos WHERE id = ? FOR UPDATE",
          [insumoId]
        );
        if (insRows.length > 0) {
          const ins = insRows[0];
          if (Number(ins.stock_actual) < requerido) {
            await conn.rollback();
            return res.status(400).json({
              error: `Materia prima insuficiente: ${ins.nombre} (disponible: ${ins.stock_actual} ${ins.unidad}, requerido: ${requerido} ${ins.unidad}).`
            });
          }
        }
      }
    }

    // Registrar encabezado de venta
    const [ventaResult] = await conn.query(
      "INSERT INTO ventas (total, usuario_id) VALUES (?, ?)",
      [Number(totalVenta.toFixed(2)), usuario_id || 1]
    );
    const ventaId = ventaResult.insertId;

    // Registrar detalle de venta
    for (const item of items) {
      const qty = Number(item.qty || item.cantidad || 1);
      const precio = Number(item.precio);
      await conn.query(
        "INSERT INTO detalle_ventas (venta_id, producto_id, cantidad, precio_unitario, subtotal) VALUES (?, ?, ?, ?, ?)",
        [ventaId, item.id, qty, precio, Number((precio * qty).toFixed(2))]
      );
    }

    // Descontar insumos del inventario (incluyendo gramos de aderezos)
    for (const [insumoId, requerido] of consumoPorInsumo.entries()) {
      await conn.query(
        "UPDATE insumos SET stock_actual = ROUND(GREATEST(0, stock_actual - ?), 2) WHERE id = ?",
        [requerido, insumoId]
      );
    }

    await conn.commit();
    res.json({
      ok: true,
      venta_id: ventaId,
      total: Number(totalVenta.toFixed(2)),
      fecha: new Date().toISOString()
    });
  } catch (err) {
    await conn.rollback();
    console.error("Error en POST /api/ventas:", err);
    res.status(500).json({ error: "Error al registrar la venta." });
  } finally {
    conn.release();
  }
});

// ==========================================
// 5. REPORTES DE VENTAS
// ==========================================
app.get("/api/reportes", async (req, res) => {
  const periodo = req.query.periodo || "hoy";
  let filtroFecha = "DATE(fecha) = CURDATE()";
  if (periodo === "semana") {
    filtroFecha = "YEARWEEK(fecha, 1) = YEARWEEK(CURDATE(), 1)";
  } else if (periodo === "mes") {
    filtroFecha = "YEAR(fecha) = YEAR(CURDATE()) AND MONTH(fecha) = MONTH(CURDATE())";
  }

  try {
    const [resumenRows] = await pool.query(
      `SELECT COUNT(*) AS num_ventas, COALESCE(SUM(total), 0) AS total_ventas
       FROM ventas WHERE ${filtroFecha}`
    );

    const [prodRows] = await pool.query(
      `SELECT COALESCE(SUM(dv.cantidad), 0) AS productos_vendidos
       FROM detalle_ventas dv
       JOIN ventas v ON v.id = dv.venta_id
       WHERE ${filtroFecha.replace(/fecha/g, "v.fecha")}`
    );

    const [graficaRows] = await pool.query(
      `SELECT DATE_FORMAT(fecha, '%Y-%m-%d') AS dia, COALESCE(SUM(total), 0) AS monto
       FROM ventas
       WHERE ${filtroFecha}
       GROUP BY DATE_FORMAT(fecha, '%Y-%m-%d')
       ORDER BY dia ASC`
    );

    const numVentas = Number(resumenRows[0].num_ventas || 0);
    const totalVentas = Number(resumenRows[0].total_ventas || 0);
    const productosVendidos = Number(prodRows[0].productos_vendidos || 0);
    const ventaPromedio = numVentas > 0 ? Number((totalVentas / numVentas).toFixed(2)) : 0;

    res.json({
      total_ventas: totalVentas,
      productos_vendidos: productosVendidos,
      venta_promedio: ventaPromedio,
      grafica: graficaRows
    });
  } catch (err) {
    console.error("Error en GET /api/reportes:", err);
    res.status(500).json({ error: "Error al generar reportes" });
  }
});

// ==========================================
// 6. USUARIOS Y PREFERENCIAS
// ==========================================
app.get("/api/usuarios", async (req, res) => {
  try {
    const [rows] = await pool.query("SELECT id, nombre, usuario, rol FROM usuarios ORDER BY id ASC");
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: "Error al obtener usuarios" });
  }
});

app.post("/api/usuarios", async (req, res) => {
  const { nombre, usuario, password, rol } = req.body;
  if (!nombre || !usuario || !password) {
    return res.status(400).json({ error: "Todos los campos son obligatorios" });
  }
  try {
    const [result] = await pool.query(
      "INSERT INTO usuarios (nombre, usuario, password, rol) VALUES (?, ?, ?, ?)",
      [nombre, usuario, password, rol || "Cajero"]
    );
    res.json({ ok: true, id: result.insertId });
  } catch (err) {
    res.status(500).json({ error: "Error al crear usuario" });
  }
});

app.delete("/api/usuarios/:id", async (req, res) => {
  try {
    await pool.query("DELETE FROM usuarios WHERE id = ?", [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: "Error al eliminar usuario" });
  }
});

app.get("/api/preferencias", async (req, res) => {
  try {
    const [rows] = await pool.query("SELECT * FROM preferencias LIMIT 1");
    res.json(
      rows[0] || {
        categoria_inicial: "Todos",
        limite_cantidad: 20,
        bloquear_sin_stock: 1,
        pedir_confirmacion: 1
      }
    );
  } catch (err) {
    res.status(500).json({ error: "Error al cargar preferencias" });
  }
});

app.put("/api/preferencias", async (req, res) => {
  const { categoria_inicial, limite_cantidad, bloquear_sin_stock, pedir_confirmacion } = req.body;
  try {
    const [rows] = await pool.query("SELECT id FROM preferencias LIMIT 1");
    if (rows.length === 0) {
      await pool.query(
        "INSERT INTO preferencias (categoria_inicial, limite_cantidad, bloquear_sin_stock, pedir_confirmacion) VALUES (?, ?, ?, ?)",
        [categoria_inicial, Number(limite_cantidad || 20), bloquear_sin_stock ? 1 : 0, pedir_confirmacion ? 1 : 0]
      );
    } else {
      await pool.query(
        "UPDATE preferencias SET categoria_inicial = ?, limite_cantidad = ?, bloquear_sin_stock = ?, pedir_confirmacion = ? WHERE id = ?",
        [categoria_inicial, Number(limite_cantidad || 20), bloquear_sin_stock ? 1 : 0, pedir_confirmacion ? 1 : 0, rows[0].id]
      );
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: "Error al guardar preferencias" });
  }
});

app.listen(PORT, () => {
  console.log(`Servidor CaféControl corriendo en http://localhost:${PORT}`);
});