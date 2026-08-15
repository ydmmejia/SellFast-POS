const express = require('express');
const db = require('../config/database');
const { authenticateToken } = require('../middleware/auth');
const { logAudit } = require('../middleware/security');

const router = express.Router();

/**
 * GET /api/mesas
 * Obtener lista de mesas
 */
router.get('/', authenticateToken, (req, res) => {
  const mesas = db.prepare('SELECT * FROM mesas ORDER BY numero ASC').all();
  res.json({ success: true, mesas });
});

/**
 * PUT /api/mesas/:id/estado
 * Actualizar estado de una mesa (Libre, Ocupada, Atendiendo, Reservada)
 */
router.put('/:id/estado', authenticateToken, (req, res) => {
  const { id } = req.params;
  const { estado } = req.body;

  const estadosValidos = ['Libre', 'Ocupada', 'Atendiendo', 'Reservada'];
  if (!estadosValidos.includes(estado)) {
    return res.status(400).json({ success: false, message: 'Estado inválido' });
  }

  const result = db.prepare('UPDATE mesas SET estado = ? WHERE id = ?').run(estado, id);

  if (result.changes === 0) {
    return res.status(404).json({ success: false, message: 'Mesa no encontrada' });
  }

  logAudit(req.user.nombre_usuario, 'Cambio Estado Mesa', 'Mesas', `Mesa ID: ${id} nuevo estado: ${estado}`, req.ip);

  res.json({ success: true, message: `Mesa actualizada a ${estado}` });
});

module.exports = router;
