const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../config/database');
const { loginRateLimiter, logAudit } = require('../middleware/security');
const { authenticateToken, JWT_SECRET } = require('../middleware/auth');

const router = express.Router();

/**
 * POST /api/auth/login
 * Inicio de sesión seguro con control de intentos e IP auditada
 */
router.post('/login', loginRateLimiter, (req, res) => {
  const { nombre_usuario, password } = req.body;
  const clientIp = req.ip || req.connection.remoteAddress;

  if (!nombre_usuario || !password) {
    return res.status(400).json({ success: false, message: 'Usuario y contraseña son requeridos' });
  }

  const user = db.prepare('SELECT * FROM usuarios WHERE nombre_usuario = ?').get(nombre_usuario.trim());

  if (!user) {
    logAudit('Anónimo', 'Intento de Login Fallido', 'Autenticación', `Usuario no existe: ${nombre_usuario}`, clientIp);
    return res.status(401).json({ success: false, message: 'Credenciales inválidas' });
  }

  if (user.estado === 'Bloqueado') {
    logAudit(user.nombre_usuario, 'Login Rechazado (Usuario Bloqueado)', 'Autenticación', `Intento de acceso en cuenta bloqueada`, clientIp);
    return res.status(403).json({ success: false, message: 'La cuenta se encuentra bloqueada por razones de seguridad. Contacte al Administrador.' });
  }

  // Verificar hash de contraseña
  const isMatch = bcrypt.compareSync(password, user.password_hash);

  if (!isMatch) {
    const nuevosIntentos = (user.intentos_fallidos || 0) + 1;
    let nuevoEstado = user.estado;

    if (nuevosIntentos >= 5) {
      nuevoEstado = 'Bloqueado';
      db.prepare(`
        UPDATE usuarios 
        SET intentos_fallidos = ?, estado = 'Bloqueado', fecha_bloqueo = datetime('now', 'localtime') 
        WHERE id = ?
      `).run(nuevosIntentos, user.id);

      logAudit(user.nombre_usuario, 'Cuenta Bloqueada por Fuerza Bruta', 'Autenticación', `5 intentos fallidos consecutivos`, clientIp);
      return res.status(403).json({ success: false, message: 'Cuenta bloqueada tras 5 intentos fallidos' });
    } else {
      db.prepare('UPDATE usuarios SET intentos_fallidos = ? WHERE id = ?').run(nuevosIntentos, user.id);
      logAudit(user.nombre_usuario, 'Intento de Login Fallido', 'Autenticación', `Contraseña incorrecta (${nuevosIntentos}/5)`, clientIp);
      return res.status(401).json({ success: false, message: `Credenciales inválidas (${5 - nuevosIntentos} intentos restantes)` });
    }
  }

  // Resetear intentos fallidos al tener éxito
  db.prepare('UPDATE usuarios SET intentos_fallidos = 0 WHERE id = ?').run(user.id);

  // Generar JWT Token
  const token = jwt.sign(
    { 
      id: user.id, 
      nombre_usuario: user.nombre_usuario, 
      rol: user.rol 
    }, 
    JWT_SECRET, 
    { expiresIn: '12h' }
  );

  logAudit(user.nombre_usuario, 'Inicio de Sesión Exitoso', 'Autenticación', `Rol: ${user.rol}`, clientIp);

  return res.json({
    success: true,
    message: 'Inicio de sesión exitoso',
    token,
    user: {
      id: user.id,
      nombre_usuario: user.nombre_usuario,
      nombre_completo: user.nombre_completo,
      email: user.email,
      rol: user.rol,
      avatar_color: user.avatar_color
    }
  });
});

/**
 * GET /api/auth/me
 * Obtener perfil del usuario autenticado
 */
router.get('/me', authenticateToken, (req, res) => {
  res.json({
    success: true,
    user: req.user
  });
});

module.exports = router;
