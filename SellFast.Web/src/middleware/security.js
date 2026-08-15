const rateLimit = require('express-rate-limit');
const db = require('../config/database');

/**
 * Rate Limiter estricto para rutas de Login / Autenticación (Prevención de Fuerza Bruta)
 */
const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutos
  max: 10, // Máximo 10 intentos por IP en 15 mins
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Demasiados intentos de inicio de sesión desdé esta IP. Por favor intente de nuevo en 15 minutos.'
  }
});

/**
 * Rate Limiter general para la API
 */
const apiRateLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minuto
  max: 120, // Máximo 120 peticiones por minuto por IP
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Límite de peticiones alcanzado. Por favor reduzca la frecuencia.'
  }
});

/**
 * Registrar evento en la bitácora de auditoría (AuditLog)
 */
function logAudit(usuario, accion, modulo, detalles = '', ip = '127.0.0.1') {
  try {
    const stmt = db.prepare(`
      INSERT INTO audit_logs (usuario, accion, modulo, detalles, ip)
      VALUES (?, ?, ?, ?, ?)
    `);
    stmt.run(usuario || 'Anónimo', accion, modulo, detalles, ip);
  } catch (err) {
    console.error('Error guardando registro de auditoría:', err);
  }
}

/**
 * Helper para desinfectar entradas de texto contra XSS simple
 */
function sanitizeInput(text) {
  if (typeof text !== 'string') return text;
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

module.exports = {
  loginRateLimiter,
  apiRateLimiter,
  logAudit,
  sanitizeInput
};
