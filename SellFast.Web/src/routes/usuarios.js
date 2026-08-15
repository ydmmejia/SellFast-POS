const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../config/database');
const { authenticateToken, requireRoles } = require('../middleware/auth');
const { logAudit } = require('../middleware/security');

const router = express.Router();

// Colores disponibles para avatares
const AVATAR_COLORS = ['#6C63FF', '#00D9A6', '#FF9F43', '#EE5253', '#3498db', '#9b59b6', '#1abc9c', '#e67e22'];

/**
 * GET /api/usuarios
 * Listar todos los usuarios del sistema (Solo Administrador)
 */
router.get('/', authenticateToken, requireRoles('Administrador'), (req, res) => {
  const usuarios = db.prepare(`
    SELECT id, nombre_usuario, nombre_completo, email, rol, estado, intentos_fallidos, fecha_bloqueo, avatar_color, fecha_creacion
    FROM usuarios
    ORDER BY id ASC
  `).all();

  res.json({ success: true, usuarios });
});

/**
 * POST /api/usuarios
 * Crear un nuevo usuario (Solo Administrador)
 */
router.post('/', authenticateToken, requireRoles('Administrador'), (req, res) => {
  const { nombre_usuario, nombre_completo, email, password, rol, avatar_color } = req.body;

  if (!nombre_usuario || !nombre_completo || !password || !rol) {
    return res.status(400).json({ success: false, message: 'Todos los campos obligatorios deben ser completados' });
  }

  const rolesValidos = ['Administrador', 'Cajero', 'Mesero', 'Cocina', 'Supervisor'];
  if (!rolesValidos.includes(rol)) {
    return res.status(400).json({ success: false, message: 'Rol no válido' });
  }

  if (password.length < 6) {
    return res.status(400).json({ success: false, message: 'La contraseña debe tener al menos 6 caracteres' });
  }

  // Verificar si ya existe el nombre de usuario
  const existe = db.prepare('SELECT id FROM usuarios WHERE nombre_usuario = ?').get(nombre_usuario.trim().toLowerCase());
  if (existe) {
    return res.status(400).json({ success: false, message: 'El nombre de usuario ya está en uso' });
  }

  const passwordHash = bcrypt.hashSync(password, 10);
  const color = avatar_color || AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];

  const result = db.prepare(`
    INSERT INTO usuarios (nombre_usuario, nombre_completo, email, password_hash, rol, estado, avatar_color)
    VALUES (?, ?, ?, ?, ?, 'Activo', ?)
  `).run(
    nombre_usuario.trim().toLowerCase(),
    nombre_completo.trim(),
    email ? email.trim() : `${nombre_usuario.trim().toLowerCase()}@sellfast.app`,
    passwordHash,
    rol,
    color
  );

  logAudit(
    req.user.nombre_usuario,
    'Creación de Usuario',
    'Usuarios',
    `Nuevo usuario: ${nombre_usuario} | Rol: ${rol} | Nombre: ${nombre_completo}`,
    req.ip
  );

  res.status(201).json({
    success: true,
    message: 'Usuario creado exitosamente',
    id: result.lastInsertRowid
  });
});

/**
 * PUT /api/usuarios/:id
 * Modificar información básica de usuario (Solo Administrador)
 */
router.put('/:id', authenticateToken, requireRoles('Administrador'), (req, res) => {
  const { id } = req.params;
  const { nombre_completo, email, rol, avatar_color } = req.body;

  const user = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(parseInt(id));
  if (!user) {
    return res.status(404).json({ success: false, message: 'Usuario no encontrado' });
  }

  const rolesValidos = ['Administrador', 'Cajero', 'Mesero', 'Cocina', 'Supervisor'];
  if (rol && !rolesValidos.includes(rol)) {
    return res.status(400).json({ success: false, message: 'Rol no válido' });
  }

  // Evitar que el admin se quite a sí mismo el rol de administrador si es el único
  if (user.id === req.user.id && rol && rol !== 'Administrador') {
    const adminCount = db.prepare("SELECT COUNT(*) as count FROM usuarios WHERE rol = 'Administrador' AND estado = 'Activo'").get().count;
    if (adminCount <= 1) {
      return res.status(400).json({ success: false, message: 'No puedes cambiar tu propio rol si eres el único Administrador activo' });
    }
  }

  db.prepare(`
    UPDATE usuarios
    SET nombre_completo = COALESCE(?, nombre_completo),
        email = COALESCE(?, email),
        rol = COALESCE(?, rol),
        avatar_color = COALESCE(?, avatar_color)
    WHERE id = ?
  `).run(
    nombre_completo ? nombre_completo.trim() : null,
    email ? email.trim() : null,
    rol || null,
    avatar_color || null,
    parseInt(id)
  );

  logAudit(
    req.user.nombre_usuario,
    'Modificación de Usuario',
    'Usuarios',
    `Usuario ID ${id} (${user.nombre_usuario}) actualizado | Rol: ${rol || user.rol}`,
    req.ip
  );

  res.json({ success: true, message: 'Usuario actualizado correctamente' });
});

/**
 * PUT /api/usuarios/:id/estado
 * Cambiar estado de cuenta (Activar, Desactivar o Desbloquear) (Solo Administrador)
 */
router.put('/:id/estado', authenticateToken, requireRoles('Administrador'), (req, res) => {
  const { id } = req.params;
  const { estado } = req.body;

  if (!['Activo', 'Inactivo', 'Bloqueado'].includes(estado)) {
    return res.status(400).json({ success: false, message: 'Estado no válido' });
  }

  const user = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(parseInt(id));
  if (!user) {
    return res.status(404).json({ success: false, message: 'Usuario no encontrado' });
  }

  if (user.id === req.user.id && estado !== 'Activo') {
    return res.status(400).json({ success: false, message: 'No puedes desactivar o bloquear tu propia cuenta' });
  }

  if (estado === 'Activo') {
    // Al activar o desbloquear, reiniciamos los intentos fallidos
    db.prepare(`
      UPDATE usuarios 
      SET estado = 'Activo', intentos_fallidos = 0, fecha_bloqueo = NULL 
      WHERE id = ?
    `).run(parseInt(id));

    logAudit(
      req.user.nombre_usuario,
      'Desbloqueo / Activación de Cuenta',
      'Seguridad',
      `Usuario ${user.nombre_usuario} (ID ${id}) restablecido a Activo`,
      req.ip
    );
  } else {
    db.prepare('UPDATE usuarios SET estado = ? WHERE id = ?').run(estado, parseInt(id));

    logAudit(
      req.user.nombre_usuario,
      'Cambio de Estado de Usuario',
      'Seguridad',
      `Usuario ${user.nombre_usuario} (ID ${id}) cambiado a ${estado}`,
      req.ip
    );
  }

  res.json({ success: true, message: `Usuario marcado como ${estado} exitosamente` });
});

/**
 * PUT /api/usuarios/:id/password
 * Restablecer contraseña de un usuario (Solo Administrador)
 */
router.put('/:id/password', authenticateToken, requireRoles('Administrador'), (req, res) => {
  const { id } = req.params;
  const { nueva_password } = req.body;

  if (!nueva_password || nueva_password.length < 6) {
    return res.status(400).json({ success: false, message: 'La nueva contraseña debe tener al menos 6 caracteres' });
  }

  const user = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(parseInt(id));
  if (!user) {
    return res.status(404).json({ success: false, message: 'Usuario no encontrado' });
  }

  const newHash = bcrypt.hashSync(nueva_password, 10);
  db.prepare(`
    UPDATE usuarios 
    SET password_hash = ?, intentos_fallidos = 0, fecha_bloqueo = NULL, estado = 'Activo' 
    WHERE id = ?
  `).run(newHash, parseInt(id));

  logAudit(
    req.user.nombre_usuario,
    'Restablecimiento de Contraseña',
    'Seguridad',
    `Contraseña restablecida para el usuario ${user.nombre_usuario} (ID ${id})`,
    req.ip
  );

  res.json({ success: true, message: 'Contraseña restablecida correctamente' });
});

/**
 * DELETE /api/usuarios/:id
 * Eliminar un usuario (Solo Administrador)
 */
router.delete('/:id', authenticateToken, requireRoles('Administrador'), (req, res) => {
  const { id } = req.params;

  const user = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(parseInt(id));
  if (!user) {
    return res.status(404).json({ success: false, message: 'Usuario no encontrado' });
  }

  if (user.id === req.user.id) {
    return res.status(400).json({ success: false, message: 'No puedes eliminar tu propia cuenta' });
  }

  // Verificar si tiene transacciones asociadas
  const transCount = db.prepare('SELECT COUNT(*) as count FROM transacciones WHERE usuario_id = ?').get(parseInt(id)).count;
  if (transCount > 0) {
    // Si tiene ventas, es más seguro desactivarlo que borrarlo para mantener la integridad histórica
    db.prepare("UPDATE usuarios SET estado = 'Inactivo' WHERE id = ?").run(parseInt(id));
    logAudit(
      req.user.nombre_usuario,
      'Desactivación de Usuario con Historial',
      'Usuarios',
      `Usuario ${user.nombre_usuario} desactivado (tiene ${transCount} transacciones vinculadas)`,
      req.ip
    );
    return res.json({ 
      success: true, 
      message: 'El usuario tiene ventas registradas. Por integridad de datos, fue marcado como Inactivo en lugar de eliminarse.' 
    });
  }

  db.prepare('DELETE FROM usuarios WHERE id = ?').run(parseInt(id));

  logAudit(
    req.user.nombre_usuario,
    'Eliminación de Usuario',
    'Usuarios',
    `Usuario eliminado: ${user.nombre_usuario} (ID ${id})`,
    req.ip
  );

  res.json({ success: true, message: 'Usuario eliminado exitosamente' });
});

module.exports = router;
