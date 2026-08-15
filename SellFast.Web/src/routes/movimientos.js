const express = require('express');
const db = require('../config/database');
const { authenticateToken, requireRoles } = require('../middleware/auth');
const { logAudit } = require('../middleware/security');

const router = express.Router();

/**
 * GET /api/movimientos
 * Obtener lista de ingresos y egresos de caja
 */
router.get('/', authenticateToken, (req, res) => {
  const { caja_id, limite = 50, tipo } = req.query;

  let sql = `
    SELECT m.*, c.fecha_apertura
    FROM movimientos_caja m
    LEFT JOIN caja_diaria c ON m.caja_diaria_id = c.id
    WHERE 1=1
  `;
  const params = [];

  if (caja_id) {
    sql += ' AND m.caja_diaria_id = ?';
    params.push(parseInt(caja_id));
  }

  if (tipo && (tipo === 'Ingreso' || tipo === 'Egreso')) {
    sql += ' AND m.tipo = ?';
    params.push(tipo);
  }

  sql += ' ORDER BY m.id DESC LIMIT ?';
  params.push(parseInt(limite));

  const movimientos = db.prepare(sql).all(...params);

  // Calcular totales acumulados
  const resumen = db.prepare(`
    SELECT 
      COALESCE(SUM(CASE WHEN tipo = 'Ingreso' THEN monto ELSE 0 END), 0) as total_ingresos,
      COALESCE(SUM(CASE WHEN tipo = 'Egreso' THEN monto ELSE 0 END), 0) as total_egresos
    FROM movimientos_caja
    ${caja_id ? 'WHERE caja_diaria_id = ?' : ''}
  `).get(...(caja_id ? [parseInt(caja_id)] : []));

  res.json({
    success: true,
    movimientos,
    resumen: {
      total_ingresos: resumen.total_ingresos,
      total_egresos: resumen.total_egresos,
      balance_neto: resumen.total_ingresos - resumen.total_egresos
    }
  });
});

/**
 * POST /api/movimientos
 * Registrar un nuevo Ingreso o Egreso de caja
 */
router.post('/', authenticateToken, requireRoles('Administrador', 'Cajero', 'Supervisor'), (req, res) => {
  const { tipo, categoria, monto, concepto, comprobante } = req.body;

  if (!tipo || !['Ingreso', 'Egreso'].includes(tipo)) {
    return res.status(400).json({ success: false, message: 'El tipo debe ser "Ingreso" o "Egreso"' });
  }

  if (!monto || parseFloat(monto) <= 0) {
    return res.status(400).json({ success: false, message: 'El monto debe ser mayor a cero' });
  }

  if (!concepto || concepto.trim() === '') {
    return res.status(400).json({ success: false, message: 'Debe ingresar un concepto o descripción' });
  }

  // Obtener caja abierta actual
  const cajaActual = db.prepare("SELECT id FROM caja_diaria WHERE estado = 'Abierta' ORDER BY id DESC LIMIT 1").get();

  const cajaId = cajaActual ? cajaActual.id : null;
  const fecha = new Date().toISOString().replace('T', ' ').slice(0, 19);

  const result = db.prepare(`
    INSERT INTO movimientos_caja (caja_diaria_id, tipo, categoria, monto, concepto, comprobante, fecha, usuario_id, usuario_nombre)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    cajaId,
    tipo,
    categoria || (tipo === 'Ingreso' ? 'Otro Ingreso' : 'Gasto General'),
    parseFloat(monto),
    concepto.trim(),
    comprobante || '',
    fecha,
    req.user.id,
    req.user.nombre_completo
  );

  logAudit(
    req.user.nombre_usuario,
    `Registro de ${tipo}`,
    'Caja',
    `${tipo}: $${parseFloat(monto).toFixed(2)} - Concepto: ${concepto.trim()}`,
    req.ip
  );

  res.status(201).json({
    success: true,
    message: `${tipo} registrado con éxito`,
    id: result.lastInsertRowid
  });
});

/**
 * DELETE /api/movimientos/:id
 * Anular/Eliminar un movimiento de caja (Solo Administrador)
 */
router.delete('/:id', authenticateToken, requireRoles('Administrador'), (req, res) => {
  const { id } = req.params;

  const mov = db.prepare('SELECT * FROM movimientos_caja WHERE id = ?').get(parseInt(id));

  if (!mov) {
    return res.status(404).json({ success: false, message: 'Movimiento no encontrado' });
  }

  db.prepare('DELETE FROM movimientos_caja WHERE id = ?').run(parseInt(id));

  logAudit(
    req.user.nombre_usuario,
    'Eliminación de Movimiento',
    'Caja',
    `Eliminado ${mov.tipo} ID ${mov.id} por $${mov.monto.toFixed(2)} (${mov.concepto})`,
    req.ip
  );

  res.json({ success: true, message: 'Movimiento eliminado correctamente' });
});

module.exports = router;
