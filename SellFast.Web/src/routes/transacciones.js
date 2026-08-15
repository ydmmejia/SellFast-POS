const express = require('express');
const db = require('../config/database');
const { authenticateToken, requireRoles } = require('../middleware/auth');
const { logAudit } = require('../middleware/security');

const router = express.Router();

/**
 * GET /api/transacciones
 * Listar transacciones recientes
 */
router.get('/', authenticateToken, (req, res) => {
  const { limite = 50, estado } = req.query;

  let sql = `
    SELECT t.*, c.nombre as cliente_nombre, c.apellido as cliente_apellido, u.nombre_completo as usuario_nombre
    FROM transacciones t
    LEFT JOIN clientes c ON t.cliente_id = c.id
    LEFT JOIN usuarios u ON t.usuario_id = u.id
  `;

  if (estado) {
    sql += ' WHERE t.estado = ?';
  }

  sql += ' ORDER BY t.id DESC LIMIT ?';

  const transacciones = db.prepare(sql).all(...(estado ? [estado, parseInt(limite)] : [parseInt(limite)]));
  res.json({ success: true, transacciones });
});

/**
 * GET /api/transacciones/cocina
 * Obtener comandas activas para el monitor de Cocina KDS
 */
router.get('/cocina', authenticateToken, (req, res) => {
  const comandas = db.prepare(`
    SELECT t.id, t.numero_transaccion, t.fecha, t.mesa_id, m.numero as mesa_numero, 
           t.atendido_por, t.estado_cocina, t.estado
    FROM transacciones t
    LEFT JOIN mesas m ON t.mesa_id = m.id
    WHERE t.estado != 'Anulada' AND (t.estado_cocina IS NULL OR t.estado_cocina IN ('Pendiente', 'En Preparación', 'Listo para Servir'))
    ORDER BY t.id ASC
    LIMIT 30
  `).all();

  const getItemsStmt = db.prepare(`
    SELECT d.cantidad, p.nombre as producto_nombre, p.categoria, p.descripcion
    FROM detalle_transaccion d
    JOIN productos p ON d.producto_id = p.id
    WHERE d.transaccion_id = ?
  `);

  const comandasConItems = comandas.map(c => ({
    ...c,
    items: getItemsStmt.all(c.id)
  }));

  res.json({ success: true, comandas: comandasConItems });
});

/**
 * GET /api/transacciones/:id
 * Obtener detalles completos de una transacción
 */
router.get('/:id', authenticateToken, (req, res) => {
  const { id } = req.params;

  const transaccion = db.prepare(`
    SELECT t.*, c.nombre as cliente_nombre, c.apellido as cliente_apellido, c.telefono as cliente_telefono, c.documento as cliente_documento,
           m.numero as mesa_numero
    FROM transacciones t
    LEFT JOIN clientes c ON t.cliente_id = c.id
    LEFT JOIN mesas m ON t.mesa_id = m.id
    WHERE t.id = ?
  `).get(parseInt(id));

  if (!transaccion) {
    return res.status(404).json({ success: false, message: 'Transacción no encontrada' });
  }

  const detalles = db.prepare(`
    SELECT d.*, p.nombre as producto_nombre, p.codigo as producto_codigo
    FROM detalle_transaccion d
    JOIN productos p ON d.producto_id = p.id
    WHERE d.transaccion_id = ?
  `).all(parseInt(id));

  res.json({ success: true, transaccion, detalles });
});

/**
 * POST /api/transacciones
 * Registrar una nueva venta (Punto de Venta POS)
 */
router.post('/', authenticateToken, (req, res) => {
  const { cliente_id = 1, tipo_pago = 'Efectivo', mesa_id, descuento = 0, items, link_pago = '', pasarela_pago = '' } = req.body;

  if (!items || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ success: false, message: 'La transacción debe incluir al menos un producto' });
  }

  const config = db.prepare('SELECT iva, iva_incluido, simbolo_moneda FROM configuracion WHERE id = 1').get();

  try {
    db.exec('BEGIN TRANSACTION;');

    let subtotal = 0;
    const detallesAInsertar = [];

    for (const item of items) {
      const producto = db.prepare('SELECT * FROM productos WHERE id = ? AND activo = 1').get(parseInt(item.producto_id));

      if (!producto) {
        throw new Error(`Producto ID ${item.producto_id} no encontrado o inactivo`);
      }

      if (producto.stock_disponible < item.cantidad) {
        throw new Error(`Stock insuficiente para ${producto.nombre}. Disponible: ${producto.stock_disponible}`);
      }

      const itemSubtotal = producto.precio * item.cantidad;
      subtotal += itemSubtotal;

      // Descontar Stock
      db.prepare('UPDATE productos SET stock_disponible = stock_disponible - ? WHERE id = ?').run(parseInt(item.cantidad), producto.id);

      detallesAInsertar.push({
        producto_id: producto.id,
        cantidad: item.cantidad,
        precio_unitario: producto.precio,
        subtotal: itemSubtotal
      });
    }

    const montoDescuento = (subtotal * (parseFloat(descuento) / 100));
    const subtotalConDescuento = subtotal - montoDescuento;

    let impuesto = 0;
    let total = subtotalConDescuento;

    if (config.iva > 0) {
      if (config.iva_incluido) {
        impuesto = subtotalConDescuento - (subtotalConDescuento / (1 + (config.iva / 100)));
      } else {
        impuesto = subtotalConDescuento * (config.iva / 100);
        total = subtotalConDescuento + impuesto;
      }
    }

    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const countToday = db.prepare("SELECT COUNT(*) as count FROM transacciones WHERE fecha LIKE ?").get(`${new Date().toISOString().slice(0, 10)}%`).count;
    const numeroTransaccion = `POS-${dateStr}-${(Number(countToday) + 1).toString().padStart(4, '0')}`;

    const cajaAbierta = db.prepare("SELECT id FROM caja_diaria WHERE estado = 'Abierta' ORDER BY id DESC LIMIT 1").get();

    const resTrans = db.prepare(`
      INSERT INTO transacciones (numero_transaccion, cliente_id, tipo_pago, subtotal, impuesto, descuento, total, estado, mesa_id, caja_diaria_id, usuario_id, atendido_por, link_pago, pasarela_pago)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'Completada', ?, ?, ?, ?, ?, ?)
    `).run(
      numeroTransaccion,
      parseInt(cliente_id),
      tipo_pago,
      subtotal,
      impuesto,
      montoDescuento,
      total,
      mesa_id ? parseInt(mesa_id) : null,
      cajaAbierta ? cajaAbierta.id : null,
      req.user.id,
      req.user.nombre_completo,
      link_pago || null,
      pasarela_pago || null
    );

    const transaccionId = Number(resTrans.lastInsertRowid);

    const insertDetalle = db.prepare(`
      INSERT INTO detalle_transaccion (transaccion_id, producto_id, cantidad, precio_unitario, subtotal)
      VALUES (?, ?, ?, ?, ?)
    `);

    for (const d of detallesAInsertar) {
      insertDetalle.run(transaccionId, d.producto_id, d.cantidad, d.precio_unitario, d.subtotal);
    }

    if (mesa_id) {
      db.prepare("UPDATE mesas SET estado = 'Libre' WHERE id = ?").run(parseInt(mesa_id));
    }

    db.exec('COMMIT;');

    logAudit(req.user.nombre_usuario, 'Venta Procesada', 'POS', `Transacción: ${numeroTransaccion} Total: ${config.simbolo_moneda}${total.toFixed(2)}`, req.ip);

    res.status(201).json({
      success: true,
      message: 'Venta registrada con éxito',
      transaccion_id: transaccionId,
      numero_transaccion: numeroTransaccion,
      subtotal: subtotal,
      impuesto: impuesto,
      descuento: montoDescuento,
      total: total
    });
  } catch (err) {
    try { db.exec('ROLLBACK;'); } catch (e) {}
    res.status(400).json({ success: false, message: err.message });
  }
});

/**
 * PUT /api/transacciones/:id/estado-cocina
 * Actualizar estado de una comanda en la Cocina (Pendiente, En Preparación, Listo para Servir, Entregado)
 */
router.put('/:id/estado-cocina', authenticateToken, (req, res) => {
  const { id } = req.params;
  const { estado_cocina } = req.body;

  const validos = ['Pendiente', 'En Preparación', 'Listo para Servir', 'Entregado'];
  if (!validos.includes(estado_cocina)) {
    return res.status(400).json({ success: false, message: 'Estado de cocina no válido' });
  }

  const result = db.prepare('UPDATE transacciones SET estado_cocina = ? WHERE id = ?').run(estado_cocina, parseInt(id));

  if (result.changes === 0) {
    return res.status(404).json({ success: false, message: 'Transacción no encontrada' });
  }

  logAudit(
    req.user.nombre_usuario,
    'Estado Cocina Actualizado',
    'Cocina',
    `Comanda ID: ${id} nuevo estado: ${estado_cocina}`,
    req.ip
  );

  res.json({ success: true, message: `Comanda marcada como: ${estado_cocina}` });
});

/**
 * POST /api/transacciones/:id/anular
 * Anular transacción y devolver stock (Solo Admin o Supervisor)
 */
router.post('/:id/anular', authenticateToken, requireRoles('Administrador', 'Supervisor'), (req, res) => {
  const { id } = req.params;

  const transaccion = db.prepare('SELECT * FROM transacciones WHERE id = ?').get(parseInt(id));

  if (!transaccion) {
    return res.status(404).json({ success: false, message: 'Transacción no encontrada' });
  }

  if (transaccion.estado === 'Anulada') {
    return res.status(400).json({ success: false, message: 'La transacción ya se encuentra anulada' });
  }

  try {
    db.exec('BEGIN TRANSACTION;');

    db.prepare("UPDATE transacciones SET estado = 'Anulada' WHERE id = ?").run(parseInt(id));

    const detalles = db.prepare('SELECT producto_id, cantidad FROM detalle_transaccion WHERE transaccion_id = ?').all(parseInt(id));
    for (const d of detalles) {
      db.prepare('UPDATE productos SET stock_disponible = stock_disponible + ? WHERE id = ?').run(d.cantidad, d.producto_id);
    }

    db.exec('COMMIT;');

    logAudit(req.user.nombre_usuario, 'Anulación de Venta', 'POS', `Transacción Anulada ID: ${id} (${transaccion.numero_transaccion})`, req.ip);
    res.json({ success: true, message: 'Transacción anulada y stock devuelto con éxito' });
  } catch (err) {
    try { db.exec('ROLLBACK;'); } catch (e) {}
    res.status(500).json({ success: false, message: 'Error al anular transacción' });
  }
});

module.exports = router;
