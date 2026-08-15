const express = require('express');
const db = require('../config/database');
const { authenticateToken, requireRoles } = require('../middleware/auth');
const { logAudit, sanitizeInput } = require('../middleware/security');

const router = express.Router();

/**
 * GET /api/configuracion
 * Obtener configuración global del negocio
 */
router.get('/', authenticateToken, (req, res) => {
  const config = db.prepare('SELECT * FROM configuracion WHERE id = 1').get();
  res.json({ success: true, configuracion: config });
});

/**
 * PUT /api/configuracion
 * Actualizar configuración del negocio (Solo Admin)
 */
router.put('/', authenticateToken, requireRoles('Administrador'), (req, res) => {
  const { 
    nombre_negocio, eslogan, direccion, telefono, email, nit, 
    moneda, simbolo_moneda, iva, iva_incluido, 
    mesas_habilitadas, comandas_habilitadas, fichos_habilitados, tema_oscuro,
    logo_url, color_primario, color_secundario, color_fondo, pie_ticket, mostrar_logo_ticket
  } = req.body;

  db.prepare(`
    UPDATE configuracion
    SET nombre_negocio = ?, eslogan = ?, direccion = ?, telefono = ?, email = ?, nit = ?,
        moneda = ?, simbolo_moneda = ?, iva = ?, iva_incluido = ?,
        mesas_habilitadas = ?, comandas_habilitadas = ?, fichos_habilitados = ?, tema_oscuro = ?,
        logo_url = ?, color_primario = ?, color_secundario = ?, color_fondo = ?, pie_ticket = ?, mostrar_logo_ticket = ?
    WHERE id = 1
  `).run(
    sanitizeInput(nombre_negocio || 'SellFast POS'),
    sanitizeInput(eslogan || ''),
    sanitizeInput(direccion || ''),
    sanitizeInput(telefono || ''),
    sanitizeInput(email || ''),
    sanitizeInput(nit || ''),
    moneda || 'COP',
    simbolo_moneda || '$',
    parseFloat(iva || 0),
    iva_incluido ? 1 : 0,
    mesas_habilitadas ? 1 : 0,
    comandas_habilitadas ? 1 : 0,
    fichos_habilitados ? 1 : 0,
    tema_oscuro ? 1 : 0,
    logo_url || '',
    color_primario || '#6C63FF',
    color_secundario || '#00D9A6',
    color_fondo || '#0F172A',
    sanitizeInput(pie_ticket || '¡Gracias por su compra! Vuelva pronto.'),
    mostrar_logo_ticket !== undefined ? (mostrar_logo_ticket ? 1 : 0) : 1
  );

  logAudit(
    req.user.nombre_usuario,
    'Personalización de Plataforma y Marca Actualizada',
    'Configuración',
    `Negocio: ${nombre_negocio} | Color Primario: ${color_primario} | Logo: ${logo_url ? 'Sí' : 'No'}`,
    req.ip
  );

  res.json({ success: true, message: 'Personalización y configuración guardadas correctamente' });
});

module.exports = router;
