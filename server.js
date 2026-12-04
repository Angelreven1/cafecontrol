const express = require("express");
const cors = require("cors");
const db = require("./db");
require("dotenv").config();

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(__dirname));

// Asegurar que la tabla de Preferencias exista en Aiven
async function asegurarTablaPreferencias() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS preferencias (
      id INT PRIMARY KEY DEFAULT 1,
      categoria_inicial VARCHAR(30) NOT NULL DEFAULT 'todos',
      limite_cantidad INT NOT NULL DEFAULT 20,
      bloquear_sin_stock TINYINT(1) NOT NULL DEFAULT 1,
      confirmar_venta TINYINT(1) NOT NULL DEFAULT 0,
      mostrar_disponibles TINYINT(1) NOT NULL DEFAULT 1
    )
  `);
  await db.query(`
    INSERT IGNORE INTO preferencias (id, categoria_inicial, limite_cantidad, bloquear_sin_stock, confirmar_venta, mostrar_disponibles)
    VALUES (1, 'todos', 20, 1, 0, 1)
  `);
}

// 1. INICIO DE SESIÓN
app.post("/api/login", async (req, res) => {
  const { usuario, password } = req.body;
  try {
    const [rows] = await db.query(
      "SELECT id, nombre, usuario, rol FROM usuarios WHERE usuario = ? AND password = ?",
      [usuario, password]
    );
    if (rows.length === 0) {
      return res.status(401).json({ error: "Usuario o contraseña incorrectos" });
    }
    res.json({ usuario: rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. OBTENER PRODUCTOS DEL MENÚ (disponibilidad calculada con insumos)
app.get("/api/productos", async (req, res) => {
  try {
    const [rows] = await db.query(`
      SELECT 
        p.id,
        p.nombre,
        p.categoria,
        p.emoji,
        p.precio,
        p.stock_minimo,
        COALESCE(FLOOR(MIN(i.stock_actual / r.cantidad_requerida)), 999) AS stock_actual
      FROM productos p
      LEFT JOIN recetas r ON p.id = r.producto_id
      LEFT JOIN insumos i ON r.insumo_id = i.id
      GROUP BY p.id, p.nombre, p.categoria, p.emoji, p.precio, p.stock_minimo
      ORDER BY p.id ASC
    `);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. ACTUALIZAR PRECIO DE UN PRODUCTO (Configuración)
app.put("/api/productos/:id", async (req, res) => {
  const { id } = req.params;
  const { precio, stock_minimo } = req.body;
  try {
    await db.query(
      "UPDATE productos SET precio = ?, stock_minimo = ? WHERE id = ?",
      [Number(precio), Number(stock_minimo) || 10, id]
    );
    res.json({ message: "Producto actualizado correctamente" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. OBTENER Y CREAR MATERIAS PRIMAS (INSUMOS)
app.get("/api/insumos", async (req, res) => {
  try {
    const [rows] = await db.query("SELECT * FROM insumos ORDER BY id ASC");
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/insumos", async (req, res) => {
  const { nombre, categoria, emoji, unidad, stock_actual, stock_minimo } = req.body;
  const stockInicial = Number(stock_actual) || 0;
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [result] = await conn.query(
      "INSERT INTO insumos (nombre, categoria, emoji, unidad, stock_actual, stock_minimo) VALUES (?, ?, ?, ?, ?, ?)",
      [
        nombre,
        categoria || "General",
        emoji || "📦",
        unidad || "pzas",
        stockInicial,
        Number(stock_minimo) || 10
      ]
    );
    if (stockInicial > 0) {
      await conn.query(
        "INSERT INTO movimientos_inventario (insumo_id, tipo, cantidad, motivo) VALUES (?, 'Entrada', ?, 'Alta de materia prima')",
        [result.insertId, stockInicial]
      );
    }
    await conn.commit();
    res.json({ message: "Materia prima guardada", id: result.insertId });
  } catch (err) {
    await conn.rollback();
    res.status(500).json({ error: err.message });
  } finally {
    conn.release();
  }
});

// 5. REGISTRAR VENTA Y DESCONTAR MATERIAS PRIMAS SEGÚN RECETA
app.post("/api/ventas", async (req, res) => {
  const { usuario_id, items } = req.body;
  if (!items || items.length === 0) {
    return res.status(400).json({ error: "El carrito está vacío" });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const total = items.reduce((acc, item) => acc + Number(item.precio) * Number(item.qty), 0);
    const [ventaRes] = await conn.query(
      "INSERT INTO ventas (usuario_id, total) VALUES (?, ?)",
      [usuario_id || 1, total]
    );
    const ventaId = ventaRes.insertId;

    for (const item of items) {
      const subtotal = Number(item.precio) * Number(item.qty);

      await conn.query(
        "INSERT INTO detalle_ventas (venta_id, producto_id, cantidad, precio_unitario, subtotal) VALUES (?, ?, ?, ?, ?)",
        [ventaId, item.id, item.qty, item.precio, subtotal]
      );

      const [ingredientes] = await conn.query(
        "SELECT insumo_id, cantidad_requerida FROM recetas WHERE producto_id = ?",
        [item.id]
      );

      for (const ing of ingredientes) {
        const consumoTotal = Number(ing.cantidad_requerida) * Number(item.qty);

        await conn.query(
          "UPDATE insumos SET stock_actual = GREATEST(0, stock_actual - ?) WHERE id = ?",
          [consumoTotal, ing.insumo_id]
        );

        await conn.query(
          "INSERT INTO movimientos_inventario (insumo_id, tipo, cantidad, motivo) VALUES (?, 'Salida', ?, ?)",
          [ing.insumo_id, consumoTotal, `Venta #${ventaId} (${item.qty}x ${item.nombre})`]
        );
      }
    }

    await conn.commit();
    res.json({ message: "Venta registrada e insumos descontados", ventaId, total });
  } catch (err) {
    await conn.rollback();
    res.status(500).json({ error: err.message });
  } finally {
    conn.release();
  }
});

// 6. MOVIMIENTOS DE MATERIAS PRIMAS (ENTRADAS / SALIDAS)
app.get("/api/inventario/movimientos", async (req, res) => {
  try {
    const [rows] = await db.query(`
      SELECT m.id, i.nombre AS insumo, i.unidad, m.tipo, m.cantidad, m.motivo, m.fecha
      FROM movimientos_inventario m
      INNER JOIN insumos i ON m.insumo_id = i.id
      ORDER BY m.fecha DESC
      LIMIT 25
    `);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/inventario/movimiento", async (req, res) => {
  const { insumo_id, tipo, cantidad, motivo } = req.body;
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    await conn.query(
      "INSERT INTO movimientos_inventario (insumo_id, tipo, cantidad, motivo) VALUES (?, ?, ?, ?)",
      [insumo_id, tipo, Number(cantidad), motivo]
    );

    const operador = tipo === "Entrada" ? "+" : "-";
    await conn.query(
      `UPDATE insumos SET stock_actual = GREATEST(0, stock_actual ${operador} ?) WHERE id = ?`,
      [Number(cantidad), insumo_id]
    );

    await conn.commit();
    res.json({ message: "Materia prima actualizada" });
  } catch (err) {
    await conn.rollback();
    res.status(500).json({ error: err.message });
  } finally {
    conn.release();
  }
});

// 7. REPORTES Y ESTADÍSTICAS (Hora México UTC-6)
app.get("/api/reportes", async (req, res) => {
  const { periodo } = req.query;
  const fechaLocalSQL = "DATE(CONVERT_TZ(v.fecha, '+00:00', '-06:00'))";
  const hoyLocalSQL = "DATE(CONVERT_TZ(NOW(), '+00:00', '-06:00'))";

  let filtroFecha = `${fechaLocalSQL} >= DATE_SUB(${hoyLocalSQL}, INTERVAL 6 DAY)`;
  if (periodo === "hoy") filtroFecha = `${fechaLocalSQL} = ${hoyLocalSQL}`;
  if (periodo === "mes") filtroFecha = `${fechaLocalSQL} >= DATE_SUB(${hoyLocalSQL}, INTERVAL 29 DAY)`;

  try {
    const [resumenRows] = await db.query(
      `SELECT 
         COALESCE(SUM(v.total), 0) AS total_ventas,
         COALESCE(AVG(v.total), 0) AS venta_promedio
       FROM ventas v
       WHERE ${filtroFecha}`
    );

    const [prodRows] = await db.query(
      `SELECT COALESCE(SUM(dv.cantidad), 0) AS productos_vendidos
       FROM detalle_ventas dv
       INNER JOIN ventas v ON dv.venta_id = v.id
       WHERE ${filtroFecha}`
    );

    const [graficaRows] = await db.query(
      `SELECT ${fechaLocalSQL} AS dia, SUM(v.total) AS monto
       FROM ventas v
       WHERE ${filtroFecha}
       GROUP BY ${fechaLocalSQL}
       ORDER BY dia ASC`
    );

    res.json({
      total_ventas: Number(resumenRows[0].total_ventas),
      venta_promedio: Number(resumenRows[0].venta_promedio),
      productos_vendidos: Number(prodRows[0].productos_vendidos),
      grafica: graficaRows
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 8. USUARIOS
app.get("/api/usuarios", async (req, res) => {
  try {
    const [rows] = await db.query("SELECT id, nombre, usuario, rol FROM usuarios ORDER BY id ASC");
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/usuarios", async (req, res) => {
  const { nombre, usuario, password, rol } = req.body;
  try {
    await db.query(
      "INSERT INTO usuarios (nombre, usuario, password, rol) VALUES (?, ?, ?, ?)",
      [nombre, usuario, password, rol || "Cajero"]
    );
    res.json({ message: "Usuario creado" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete("/api/usuarios/:id", async (req, res) => {
  const { id } = req.params;
  try {
    await db.query("DELETE FROM usuarios WHERE id = ? AND usuario <> 'admin'", [id]);
    res.json({ message: "Usuario eliminado" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 9. PREFERENCIAS DEL PUNTO DE VENTA
app.get("/api/preferencias", async (req, res) => {
  try {
    await asegurarTablaPreferencias();
    const [rows] = await db.query("SELECT * FROM preferencias WHERE id = 1");
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put("/api/preferencias", async (req, res) => {
  const {
    categoria_inicial,
    limite_cantidad,
    bloquear_sin_stock,
    confirmar_venta,
    mostrar_disponibles
  } = req.body;

  try {
    await asegurarTablaPreferencias();
    await db.query(
      `INSERT INTO preferencias (id, categoria_inicial, limite_cantidad, bloquear_sin_stock, confirmar_venta, mostrar_disponibles)
       VALUES (1, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         categoria_inicial = VALUES(categoria_inicial),
         limite_cantidad = VALUES(limite_cantidad),
         bloquear_sin_stock = VALUES(bloquear_sin_stock),
         confirmar_venta = VALUES(confirmar_venta),
         mostrar_disponibles = VALUES(mostrar_disponibles)`,
      [
        categoria_inicial || "todos",
        Math.max(1, Number(limite_cantidad) || 20),
        bloquear_sin_stock ? 1 : 0,
        confirmar_venta ? 1 : 0,
        mostrar_disponibles ? 1 : 0
      ]
    );
    res.json({ message: "Preferencias guardadas correctamente" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Servidor CaféControl corriendo en http://localhost:${PORT}`);
});