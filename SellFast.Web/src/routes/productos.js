const express = require('express');
const db = require('../config/database');
const { authenticateToken, requireRoles } = require('../middleware/auth');
const { logAudit, sanitizeInput } = require('../middleware/security');

const router = express.Router();

/**
 * GET /api/productos
 * Obtener todos los productos activos
 */
router.get('/', authenticateToken, (req, res) => {
  const { busqueda, categoria } = req.query;

  let sql = 'SELECT * FROM productos WHERE activo = 1';
  const params = [];

  if (categoria) {
    sql += ' AND categoria = ?';
    params.push(categoria);
  }

  if (busqueda) {
    sql += ' AND (nombre LIKE ? OR codigo LIKE ?)';
    params.push(`%${busqueda}%`, `%${busqueda}%`);
  }

  sql += ' ORDER BY es_destacado DESC, nombre ASC';

  const productos = db.prepare(sql).all(...params);
  res.json({ success: true, productos });
});

/**
 * POST /api/productos
 * Crear un nuevo producto (Solo Administrador)
 */
router.post('/', authenticateToken, requireRoles('Administrador'), (req, res) => {
  const { codigo, nombre, descripcion, categoria, precio, stock_disponible, stock_minimo, es_destacado } = req.body;

  if (!codigo || !nombre || precio === undefined) {
    return res.status(400).json({ success: false, message: 'Código, nombre y precio son obligatorios' });
  }

  try {
    const stmt = db.prepare(`
      INSERT INTO productos (codigo, nombre, descripcion, categoria, precio, stock_disponible, stock_minimo, es_destacado)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const result = stmt.run(
      sanitizeInput(codigo.toUpperCase().trim()),
      sanitizeInput(nombre.trim()),
      sanitizeInput(descripcion || ''),
      categoria || 'Comida',
      parseFloat(precio),
      parseInt(stock_disponible || 0),
      parseInt(stock_minimo || 5),
      es_destacado ? 1 : 0
    );

    logAudit(req.user.nombre_usuario, 'Creación de Producto', 'Catálogo', `Producto ID: ${result.lastInsertRowid} (${nombre})`, req.ip);

    res.status(201).json({ success: true, message: 'Producto creado exitosamente', id: result.lastInsertRowid });
  } catch (error) {
    if (error.message.includes('UNIQUE constraint failed')) {
      return res.status(400).json({ success: false, message: 'El código de producto ya existe' });
    }
    res.status(500).json({ success: false, message: 'Error interno del servidor' });
  }
});

/**
 * PUT /api/productos/:id
 * Actualizar producto (Solo Administrador)
 */
router.put('/:id', authenticateToken, requireRoles('Administrador'), (req, res) => {
  const { id } = req.params;
  const { codigo, nombre, descripcion, categoria, precio, stock_disponible, stock_minimo, es_destacado } = req.body;

  try {
    const stmt = db.prepare(`
      UPDATE productos 
      SET codigo = ?, nombre = ?, descripcion = ?, categoria = ?, precio = ?, stock_disponible = ?, stock_minimo = ?, es_destacado = ?
      WHERE id = ?
    `);

    const result = stmt.run(
      sanitizeInput(codigo.toUpperCase().trim()),
      sanitizeInput(nombre.trim()),
      sanitizeInput(descripcion || ''),
      categoria,
      parseFloat(precio),
      parseInt(stock_disponible || 0),
      parseInt(stock_minimo || 5),
      es_destacado ? 1 : 0,
      id
    );

    if (result.changes === 0) {
      return res.status(404).json({ success: false, message: 'Producto no encontrado' });
    }

    logAudit(req.user.nombre_usuario, 'Actualización de Producto', 'Catálogo', `Producto ID: ${id}`, req.ip);

    res.json({ success: true, message: 'Producto actualizado exitosamente' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error al actualizar producto' });
  }
});

/**
 * DELETE /api/productos/:id
 * Desactivar producto (Solo Administrador)
 */
router.delete('/:id', authenticateToken, requireRoles('Administrador'), (req, res) => {
  const { id } = req.params;

  const result = db.prepare('UPDATE productos SET activo = 0 WHERE id = ?').run(id);

  if (result.changes === 0) {
    return res.status(404).json({ success: false, message: 'Producto no encontrado' });
  }

  logAudit(req.user.nombre_usuario, 'Eliminación de Producto', 'Catálogo', `Producto ID deshabilitado: ${id}`, req.ip);

  res.json({ success: true, message: 'Producto deshabilitado exitosamente' });
});

module.exports = router;
