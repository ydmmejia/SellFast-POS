const express = require('express');
const db = require('../config/database');
const { authenticateToken, requireRoles } = require('../middleware/auth');
const { logAudit } = require('../middleware/security');

const router = express.Router();

/**
 * GET /api/audit
 * Obtener historial de la bitácora de auditoría con filtros avanzados (Solo Admin)
 */
router.get('/', authenticateToken, requireRoles('Administrador'), (req, res) => {
  const { limite = 100, modulo, usuario, accion, busqueda } = req.query;

  let sql = 'SELECT * FROM audit_logs WHERE 1=1';
  const params = [];

  if (modulo && modulo !== 'Todos') {
    sql += ' AND modulo = ?';
    params.push(modulo);
  }

  if (usuario && usuario !== 'Todos') {
    sql += ' AND usuario = ?';
    params.push(usuario);
  }

  if (accion) {
    sql += ' AND accion LIKE ?';
    params.push(`%${accion}%`);
  }

  if (busqueda) {
    sql += ' AND (detalles LIKE ? OR usuario LIKE ? OR accion LIKE ? OR ip LIKE ?)';
    const q = `%${busqueda}%`;
    params.push(q, q, q, q);
  }

  sql += ' ORDER BY id DESC LIMIT ?';
  params.push(parseInt(limite));

  const logs = db.prepare(sql).all(...params);

  // Obtener listas de módulos y usuarios únicos para los filtros de la UI
  const modulos = db.prepare('SELECT DISTINCT modulo FROM audit_logs ORDER BY modulo ASC').all().map(m => m.modulo);
  const usuarios = db.prepare('SELECT DISTINCT usuario FROM audit_logs ORDER BY usuario ASC').all().map(u => u.usuario);

  res.json({
    success: true,
    logs,
    filtrosDisponibles: {
      modulos,
      usuarios
    }
  });
});

/**
 * GET /api/audit/stats
 * Resumen de métricas de seguridad para el panel de auditoría
 */
router.get('/stats', authenticateToken, requireRoles('Administrador'), (req, res) => {
  const totalEventos = db.prepare('SELECT COUNT(*) as count FROM audit_logs').get().count;
  const loginsFallidos = db.prepare("SELECT COUNT(*) as count FROM audit_logs WHERE accion LIKE '%Fallido%' OR accion LIKE '%Bloquead%'").get().count;
  const bloqueosHoy = db.prepare("SELECT COUNT(*) as count FROM audit_logs WHERE accion LIKE '%Bloquead%' AND fecha >= datetime('now', '-24 hours', 'localtime')").get().count;
  const eventosHoy = db.prepare("SELECT COUNT(*) as count FROM audit_logs WHERE fecha >= datetime('now', 'start of day', 'localtime')").get().count;

  res.json({
    success: true,
    stats: {
      totalEventos,
      loginsFallidos,
      bloqueosHoy,
      eventosHoy
    }
  });
});

/**
 * DELETE /api/audit/limpiar
 * Purgar registros antiguos de auditoría anteriores a N días (Solo Administrador)
 */
router.delete('/limpiar', authenticateToken, requireRoles('Administrador'), (req, res) => {
  const { dias = 30 } = req.body;

  const result = db.prepare(`
    DELETE FROM audit_logs 
    WHERE fecha < datetime('now', '-' || ? || ' days', 'localtime')
  `).run(parseInt(dias));

  logAudit(
    req.user.nombre_usuario,
    'Depuración de Auditoría',
    'Seguridad',
    `Se purgaron ${result.changes} registros de auditoría anteriores a ${dias} días`,
    req.ip
  );

  res.json({
    success: true,
    message: `Se eliminaron ${result.changes} registros anteriores a ${dias} días`,
    eliminados: result.changes
  });
});

module.exports = router;
