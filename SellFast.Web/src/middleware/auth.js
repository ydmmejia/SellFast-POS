const jwt = require('jsonwebtoken');
const db = require('../config/database');

const JWT_SECRET = process.env.JWT_SECRET || 'sellfast_jwt_default_secret_key_change_me!';

/**
 * Middleware para autenticar requests mediante JWT Token
 */
function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.startsWith('Bearer ') 
    ? authHeader.split(' ')[1] 
    : req.cookies?.token;

  if (!token) {
    return res.status(401).json({ success: false, message: 'Acceso denegado: Token de autenticación no proporcionado' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    
    // Verificar que el usuario exista y siga activo
    const user = db.prepare('SELECT id, nombre_usuario, nombre_completo, email, rol, estado FROM usuarios WHERE id = ?').get(decoded.id);

    if (!user || user.estado !== 'Activo') {
      return res.status(403).json({ success: false, message: 'Usuario no válido o bloqueado' });
    }

    req.user = user;
    next();
  } catch (error) {
    return res.status(403).json({ success: false, message: 'Token inválido o expirado' });
  }
}

/**
 * Middleware para autorizar roles específicos (RBAC)
 */
function requireRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ success: false, message: 'No autenticado' });
    }

    if (!allowedRoles.includes(req.user.rol)) {
      return res.status(403).json({ 
        success: false, 
        message: `Acceso restringido: Se requiere rol ${allowedRoles.join(' o ')}` 
      });
    }

    next();
  };
}

module.exports = {
  authenticateToken,
  requireRoles,
  JWT_SECRET
};
