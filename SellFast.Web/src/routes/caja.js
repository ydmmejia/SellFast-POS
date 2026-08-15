const express = require('express');
const db = require('../config/database');
const { authenticateToken, requireRoles } = require('../middleware/auth');
const { logAudit } = require('../middleware/security');

const router = express.Router();

/**
 * GET /api/caja/estado
 * Obtener estado de la caja diaria actual y resumen de ventas del turno
 */
router.get('/estado', authenticateToken, (req, res) => {
  const cajaActual = db.prepare("SELECT * FROM caja_diaria WHERE estado = 'Abierta' ORDER BY id DESC LIMIT 1").get();

  if (!cajaActual) {
    return res.json({ success: true, cajaAbierta: false });
  }

  // Calcular ventas acumuladas en la caja actual
  const resumen = db.prepare(`
    SELECT 
      COALESCE(SUM(CASE WHEN tipo_pago = 'Efectivo' THEN total ELSE 0 END), 0) as total_efectivo,
      COALESCE(SUM(CASE WHEN tipo_pago = 'Tarjeta' THEN total ELSE 0 END), 0) as total_tarjeta,
      COALESCE(SUM(CASE WHEN tipo_pago = 'Transferencia' THEN total ELSE 0 END), 0) as total_transferencia,
      COALESCE(SUM(CASE WHEN tipo_pago = 'MercadoPago' THEN total ELSE 0 END), 0) as total_mercadopago,
      COALESCE(SUM(CASE WHEN tipo_pago = 'PayPal' THEN total ELSE 0 END), 0) as total_paypal,
      COALESCE(SUM(total), 0) as total_ventas,
      COUNT(id) as cantidad_ventas
    FROM transacciones
    WHERE caja_diaria_id = ? AND estado = 'Completada'
  `).get(cajaActual.id);

  // Calcular ingresos extras y egresos registrados en la caja actual
  const resumenMov = db.prepare(`
    SELECT 
      COALESCE(SUM(CASE WHEN tipo = 'Ingreso' THEN monto ELSE 0 END), 0) as total_ingresos_extra,
      COALESCE(SUM(CASE WHEN tipo = 'Egreso' THEN monto ELSE 0 END), 0) as total_egresos
    FROM movimientos_caja
    WHERE caja_diaria_id = ?
  `).get(cajaActual.id);

  const efectivoEnCaja = cajaActual.monto_inicial + resumen.total_efectivo + resumenMov.total_ingresos_extra - resumenMov.total_egresos;

  res.json({
    success: true,
    cajaAbierta: true,
    caja: cajaActual,
    resumen: {
      ...resumen,
      total_ingresos_extra: resumenMov.total_ingresos_extra,
      total_egresos: resumenMov.total_egresos,
      efectivo_en_caja: efectivoEnCaja
    }
  });
});

/**
 * POST /api/caja/aperturar
 * Apertura de caja con monto inicial (Cajero o Admin)
 */
router.post('/aperturar', authenticateToken, requireRoles('Administrador', 'Cajero'), (req, res) => {
  const { monto_inicial, observaciones } = req.body;

  if (monto_inicial === undefined || parseFloat(monto_inicial) < 0) {
    return res.status(400).json({ success: false, message: 'El monto inicial debe ser igual o mayor a cero' });
  }

  const cajaExistente = db.prepare("SELECT id FROM caja_diaria WHERE estado = 'Abierta'").get();

  if (cajaExistente) {
    return res.status(400).json({ success: false, message: 'Ya existe una caja abierta en el sistema' });
  }

  const fechaApertura = new Date().toISOString().replace('T', ' ').slice(0, 19);

  const result = db.prepare(`
    INSERT INTO caja_diaria (fecha_apertura, monto_inicial, estado, observaciones, usuario_apertura)
    VALUES (?, ?, 'Abierta', ?, ?)
  `).run(fechaApertura, parseFloat(monto_inicial), observaciones || '', req.user.nombre_completo);

  logAudit(req.user.nombre_usuario, 'Apertura de Caja', 'Caja', `Monto inicial: $${parseFloat(monto_inicial).toFixed(2)}`, req.ip);

  res.status(201).json({ success: true, message: 'Caja aperturada con éxito', id: result.lastInsertRowid });
});

/**
 * POST /api/caja/cerrar
 * Cierre y Arqueo de caja
 */
router.post('/cerrar', authenticateToken, requireRoles('Administrador', 'Cajero'), (req, res) => {
  const { monto_final, observaciones } = req.body;

  const cajaActual = db.prepare("SELECT * FROM caja_diaria WHERE estado = 'Abierta' ORDER BY id DESC LIMIT 1").get();

  if (!cajaActual) {
    return res.status(400).json({ success: false, message: 'No hay ninguna caja abierta para cerrar' });
  }

  const fechaCierre = new Date().toISOString().replace('T', ' ').slice(0, 19);

  db.prepare(`
    UPDATE caja_diaria 
    SET fecha_cierre = ?, monto_final = ?, estado = 'Cerrada', observaciones = ?
    WHERE id = ?
  `).run(fechaCierre, parseFloat(monto_final || 0), observaciones || '', cajaActual.id);

  logAudit(req.user.nombre_usuario, 'Cierre de Caja', 'Caja', `Caja ID: ${cajaActual.id} Monto Final: $${parseFloat(monto_final || 0).toFixed(2)}`, req.ip);

  res.json({ success: true, message: 'Caja cerrada y arqueo completado correctamente' });
});

module.exports = router;
