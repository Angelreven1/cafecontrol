const express = require("express");
const path = require("path");
const pool = require("./db");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname)));


async function obtenerRecetasNormalizadas(db) {
  const [tables] = await db.query("SHOW TABLES");
  const tableNames = tables.map((row) => Object.values(row)[0]);

  const candidatos = [
    "recetas",
    "producto_insumos",
    "productos_insumos",
    "receta_insumos",
    "detalle_receta",
    "detalle_recetas"
  ];

  const tablaRecetas =
    candidatos.find((c) => tableNames.includes(c)) ||
    tableNames.find(
      (t) =>
        !["insumos", "productos", "movimientos_inventario", "ventas", "detalle_ventas", "usuarios", "preferencias"].includes(t) &&
        (t.includes("receta") || (t.includes("producto") && t.includes("insumo")))
    );

  if (!tablaRecetas) {
    console.warn("No se encontró tabla de recetas en Aiven. Tablas existentes:", tableNames);
    return [];
  }

  const [cols] = await db.query(`SHOW COLUMNS FROM \`${tablaRecetas}\``);
  const colNames = cols.map((c) => c.Field);

  const colProd =
    colNames.find((c) => ["producto_id", "id_producto"].includes(c)) ||
    colNames.find((c) => c.includes("producto"));
  const colInsumo =
    colNames.find((c) => ["insumo_id", "id_insumo"].includes(c)) ||
    colNames.find((c) => c.includes("insumo"));
  const colCant =
    colNames.find((c) =>
      ["cantidad_requerida", "cantidad_necesaria", "cantidad", "porcion", "consumo", "gramos"].includes(c)
    ) || colNames.find((c) => c.includes("cant") || c.includes("porcion"));

  if (!colProd || !colInsumo || !colCant) {
    console.warn(`Columnas no reconocidas en ${tablaRecetas}:`, colNames);
    return [];
  }

  const [rows] = await db.query(
    `SELECT \`${colProd}\` AS producto_id, \`${colInsumo}\` AS insumo_id, \`${colCant}\` AS cantidad_requerida FROM \`${tablaRecetas}\``
  );
  return rows;
}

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
    const [productos] = await pool.query("SELECT * FROM productos ORDER BY id ASC");
    const recetas = await obtenerRecetasNormalizadas(pool);
    const [insumos] = await pool.query("SELECT id, stock_actual FROM insumos");

    const conStockCalculado = productos.map((prod) => {
      const reqs = recetas.filter((r) => Number(r.producto_id) === Number(prod.id));
      if (reqs.length === 0) return prod;

      let maxPorciones = Infinity;
      for (const r of reqs) {
        const ins = insumos.find((i) => Number(i.id) === Number(r.insumo_id));
        const cantReq = Number(r.cantidad_requerida || 0);
        if (ins && cantReq > 0) {
          const porciones = Math.floor(Number(ins.stock_actual) / cantReq);
          if (porciones < maxPorciones) maxPorciones = porciones;
        }
      }
      return {
        ...prod,
        stock_actual: maxPorciones === Infinity ? prod.stock_actual : maxPorciones
      };
    });

    res.json(conStockCalculado);
  } catch (err) {
    console.error("Error en GET /api/productos:", err);
    res.status(500).json({ error: "Error al obtener productos" });
  }
});

app.put("/api/productos/:id", async (req, res) => {
  const { precio, stock_minimo, nombre, categoria, emoji } = req.body;
  try {
    const [cols] = await pool.query("SHOW COLUMNS FROM productos");
    const colNames = cols.map((c) => c.Field);
    const updates = [];
    const values = [];

    if (precio !== undefined && colNames.includes("precio")) {
      updates.push("precio = ?");
      values.push(Number(precio));
    }
    if (stock_minimo !== undefined && colNames.includes("stock_minimo")) {
      updates.push("stock_minimo = ?");
      values.push(Number(stock_minimo));
    }
    if (nombre !== undefined && colNames.includes("nombre")) {
      updates.push("nombre = ?");
      values.push(nombre);
    }
    if (categoria !== undefined && colNames.includes("categoria")) {
      updates.push("categoria = ?");
      values.push(categoria);
    }
    if (emoji !== undefined && colNames.includes("emoji")) {
      updates.push("emoji = ?");
      values.push(emoji);
    }

    if (updates.length > 0) {
      values.push(req.params.id);
      await pool.query(`UPDATE productos SET ${updates.join(", ")} WHERE id = ?`, values);
    }
    res.json({ ok: true });
  } catch (err) {
    console.error("Error en PUT /api/productos:", err);
    res.status(500).json({ error: err.sqlMessage || "Error al actualizar producto" });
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

    try {
      await pool.query(
        "INSERT INTO movimientos_inventario (insumo_id, tipo, cantidad, motivo) VALUES (?, 'Entrada', ?, ?)",
        [insumo_id, cantNum, motivo || "Compra a proveedor"]
      );
    } catch (_) {}

    res.json({ ok: true, mensaje: "Entrada registrada correctamente." });
  } catch (err) {
    console.error("Error en POST /api/inventario/movimiento:", err);
    res.status(500).json({ error: err.sqlMessage || "Error al actualizar el inventario." });
  }
});

// ==========================================
// 4. PUNTO DE VENTA (Con descuento automático de recetas)
// ==========================================
app.post("/api/ventas", async (req, res) => {
  const { items, usuario_id } = req.body;
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: "El carrito está vacío." });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    let bloquearSinStock = true;
    try {
      const [prefRows] = await conn.query("SELECT * FROM preferencias LIMIT 1");
      if (prefRows.length > 0) {
        bloquearSinStock = Number(prefRows[0].bloquear_sin_stock) === 1;
      }
    } catch (_) {}

    const todasLasRecetas = await obtenerRecetasNormalizadas(conn);
    const consumoPorInsumo = new Map();
    let totalVenta = 0;

    for (const item of items) {
      const qty = Number(item.qty || item.cantidad || 1);
      const precio = Number(item.precio);
      totalVenta += precio * qty;

      const recetaProducto = todasLasRecetas.filter(
        (r) => Number(r.producto_id) === Number(item.id)
      );

      for (const r of recetaProducto) {
        const cantReq = Number(r.cantidad_requerida || 0);
        const reqTotal = cantReq * qty;
        const insId = Number(r.insumo_id);
        const prev = consumoPorInsumo.get(insId) || 0;
        consumoPorInsumo.set(insId, Number((prev + reqTotal).toFixed(2)));
      }
    }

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

    const [ventaCols] = await conn.query("SHOW COLUMNS FROM ventas");
    const vColNames = ventaCols.map((c) => c.Field);
    const vFields = ["total"];
    const vValues = [Number(totalVenta.toFixed(2))];

    if (vColNames.includes("usuario_id")) {
      vFields.push("usuario_id");
      vValues.push(Number(usuario_id) || 1);
    }

    const [ventaResult] = await conn.query(
      `INSERT INTO ventas (${vFields.join(", ")}) VALUES (${vFields.map(() => "?").join(", ")})`,
      vValues
    );
    const ventaId = ventaResult.insertId;

    const [detCols] = await conn.query("SHOW COLUMNS FROM detalle_ventas");
    const dColNames = detCols.map((c) => c.Field);

    for (const item of items) {
      const qty = Number(item.qty || item.cantidad || 1);
      const precio = Number(item.precio);
      const sub = Number((precio * qty).toFixed(2));

      const dFields = ["venta_id", "producto_id", "cantidad"];
      const dValues = [ventaId, item.id, qty];

      if (dColNames.includes("precio_unitario")) {
        dFields.push("precio_unitario");
        dValues.push(precio);
      } else if (dColNames.includes("precio")) {
        dFields.push("precio");
        dValues.push(precio);
      }

      if (dColNames.includes("subtotal")) {
        dFields.push("subtotal");
        dValues.push(sub);
      }

      await conn.query(
        `INSERT INTO detalle_ventas (${dFields.join(", ")}) VALUES (${dFields.map(() => "?").join(", ")})`,
        dValues
      );
    }

    // Descontar insumos de Aiven y registrar movimiento automático de salida
    for (const [insumoId, requerido] of consumoPorInsumo.entries()) {
      await conn.query(
        "UPDATE insumos SET stock_actual = ROUND(GREATEST(0, stock_actual - ?), 2) WHERE id = ?",
        [requerido, insumoId]
      );
      try {
        await conn.query(
          "INSERT INTO movimientos_inventario (insumo_id, tipo, cantidad, motivo) VALUES (?, 'Salida', ?, ?)",
          [insumoId, requerido, `Venta #${ventaId}`]
        );
      } catch (_) {}
    }

    await conn.commit();
    res.json({
      ok: true,
      ventaId,
      venta_id: ventaId,
      total: Number(totalVenta.toFixed(2)),
      insumos_descontados: consumoPorInsumo.size
    });
  } catch (err) {
    await conn.rollback();
    console.error("Error en POST /api/ventas:", err);
    res.status(500).json({
      error: `Error al registrar la venta: ${err.sqlMessage || err.message}`
    });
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
    res.status(500).json({ error: err.sqlMessage || "Error al crear usuario" });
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
        categoria_inicial: "todos",
        limite_cantidad: 20,
        bloquear_sin_stock: 1,
        confirmar_venta: 0
      }
    );
  } catch (err) {
    res.status(500).json({ error: "Error al cargar preferencias" });
  }
});

app.put("/api/preferencias", async (req, res) => {
  const { categoria_inicial, limite_cantidad, bloquear_sin_stock, confirmar_venta } = req.body;
  try {
    const [cols] = await pool.query("SHOW COLUMNS FROM preferencias");
    const colNames = cols.map((c) => c.Field);
    const colConfirm = colNames.includes("confirmar_venta")
      ? "confirmar_venta"
      : "pedir_confirmacion";

    const [rows] = await pool.query("SELECT id FROM preferencias LIMIT 1");
    if (rows.length === 0) {
      await pool.query(
        `INSERT INTO preferencias (categoria_inicial, limite_cantidad, bloquear_sin_stock, ${colConfirm}) VALUES (?, ?, ?, ?)`,
        [categoria_inicial || "todos", Number(limite_cantidad || 20), bloquear_sin_stock ? 1 : 0, confirmar_venta ? 1 : 0]
      );
    } else {
      await pool.query(
        `UPDATE preferencias SET categoria_inicial = ?, limite_cantidad = ?, bloquear_sin_stock = ?, ${colConfirm} = ? WHERE id = ?`,
        [categoria_inicial || "todos", Number(limite_cantidad || 20), bloquear_sin_stock ? 1 : 0, confirmar_venta ? 1 : 0, rows[0].id]
      );
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.sqlMessage || "Error al guardar preferencias" });
  }
});

app.listen(PORT, () => {
  console.log(`Servidor CaféControl corriendo en http://localhost:${PORT}`);
});