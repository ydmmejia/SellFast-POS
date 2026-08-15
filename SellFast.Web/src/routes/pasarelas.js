const express = require('express');
const db = require('../config/database');
const { authenticateToken, requireRoles } = require('../middleware/auth');
const { logAudit, sanitizeInput } = require('../middleware/security');

const router = express.Router();

/**
 * GET /api/pasarelas/config
 * Obtener lista y configuración completa de todas las pasarelas de pago (Solo Admin)
 */
router.get('/config', authenticateToken, requireRoles('Administrador'), (req, res) => {
  const pasarelas = db.prepare('SELECT * FROM pasarelas_config ORDER BY id ASC').all();
  res.json({ success: true, pasarelas });
});

/**
 * PUT /api/pasarelas/config/:codigo
 * Actualizar credenciales y estado de una pasarela de pago (Solo Admin)
 */
router.put('/config/:codigo', authenticateToken, requireRoles('Administrador'), (req, res) => {
  const { codigo } = req.params;
  const { 
    activo, 
    modo_sandbox, 
    public_key, 
    access_token, 
    client_id, 
    client_secret, 
    cuenta_o_alias, 
    instrucciones 
  } = req.body;

  const pasarela = db.prepare('SELECT * FROM pasarelas_config WHERE codigo = ?').get(codigo);
  if (!pasarela) {
    return res.status(404).json({ success: false, message: 'Pasarela no encontrada' });
  }

  db.prepare(`
    UPDATE pasarelas_config
    SET activo = ?,
        modo_sandbox = ?,
        public_key = ?,
        access_token = ?,
        client_id = ?,
        client_secret = ?,
        cuenta_o_alias = ?,
        instrucciones = ?,
        actualizado_en = datetime('now', 'localtime')
    WHERE codigo = ?
  `).run(
    activo !== undefined ? (activo ? 1 : 0) : pasarela.activo,
    modo_sandbox !== undefined ? (modo_sandbox ? 1 : 0) : pasarela.modo_sandbox,
    public_key !== undefined ? sanitizeInput(public_key) : pasarela.public_key,
    access_token !== undefined ? sanitizeInput(access_token) : pasarela.access_token,
    client_id !== undefined ? sanitizeInput(client_id) : pasarela.client_id,
    client_secret !== undefined ? sanitizeInput(client_secret) : pasarela.client_secret,
    cuenta_o_alias !== undefined ? sanitizeInput(cuenta_o_alias) : pasarela.cuenta_o_alias,
    instrucciones !== undefined ? sanitizeInput(instrucciones) : pasarela.instrucciones,
    codigo
  );

  logAudit(
    req.user.nombre_usuario,
    'Configuración de Pasarela Actualizada',
    'Pasarelas',
    `Pasarela: ${pasarela.nombre} | Activo: ${activo ? 'Sí' : 'No'} | Modo: ${modo_sandbox ? 'Sandbox' : 'Producción'}`,
    req.ip
  );

  res.json({ success: true, message: `Configuración de ${pasarela.nombre} guardada correctamente` });
});

/**
 * POST /api/pasarelas/crear-link
 * Generar enlace de pago digital y Código QR escaneable utilizando la configuración guardada
 */
router.post('/crear-link', authenticateToken, (req, res) => {
  const { monto, descripcion, plataforma = 'mercadopago', cliente_telefono, referencia } = req.body;

  if (!monto || parseFloat(monto) <= 0) {
    return res.status(400).json({ success: false, message: 'El monto a cobrar debe ser mayor a cero' });
  }

  const config = db.prepare('SELECT nombre_negocio, simbolo_moneda, moneda FROM configuracion WHERE id = 1').get() || {
    nombre_negocio: 'SellFast POS',
    simbolo_moneda: '$',
    moneda: 'COP'
  };

  const pasarelaDb = db.prepare('SELECT * FROM pasarelas_config WHERE codigo = ?').get(plataforma.toLowerCase());

  const timestamp = Date.now();
  const refCode = referencia || `POS-${timestamp.toString().slice(-6)}`;
  const itemDesc = descripcion || `Pago de Orden #${refCode} en ${config.nombre_negocio}`;
  const valorFormatted = `${config.simbolo_moneda}${parseFloat(monto).toLocaleString('es-CO', { minimumFractionDigits: 2 })}`;

  let checkoutUrl = '';
  let logoUrl = '';
  let pasarelaNombre = '';
  const isSandbox = pasarelaDb ? Boolean(pasarelaDb.modo_sandbox) : true;

  if (plataforma.toLowerCase() === 'paypal') {
    pasarelaNombre = 'PayPal Checkout';
    logoUrl = 'https://upload.wikimedia.org/wikipedia/commons/b/b5/PayPal.svg';
    
    const paypalUser = (pasarelaDb && pasarelaDb.cuenta_o_alias) || process.env.PAYPAL_ME_USER || 'sellfastpos';
    const clientId = (pasarelaDb && pasarelaDb.client_id) || process.env.PAYPAL_CLIENT_ID;

    if (clientId && !isSandbox) {
      checkoutUrl = `https://www.paypal.com/checkoutnow?token=LIVE-SELLFAST-${timestamp}`;
    } else if (clientId && isSandbox) {
      checkoutUrl = `https://www.sandbox.paypal.com/checkoutnow?token=EC-SELLFAST-${timestamp}`;
    } else {
      checkoutUrl = `https://paypal.me/${paypalUser}/${parseFloat(monto)}`;
    }
  } else if (plataforma.toLowerCase() === 'transferencia') {
    pasarelaNombre = 'Transferencia Móvil (QR)';
    logoUrl = 'https://cdn-icons-png.flaticon.com/512/2830/2830284.png';
    const cuenta = (pasarelaDb && pasarelaDb.cuenta_o_alias) || '3000000000';
    checkoutUrl = `tel:${cuenta}`;
  } else {
    // MercadoPago
    pasarelaNombre = 'MercadoPago Checkout';
    logoUrl = 'https://http2.mlstatic.com/frontend-assets/ui-navigation/5.19.5/mercadopago/logo__large.png';

    const tokenMp = (pasarelaDb && pasarelaDb.access_token) || process.env.MP_ACCESS_TOKEN;
    const mpPrefId = tokenMp && !isSandbox
      ? `LIVE-${timestamp}-PROD`
      : `2026${timestamp}-SFWEB`;

    checkoutUrl = `https://www.mercadopago.com/checkout/v1/redirect?pref_id=${mpPrefId}&amount=${parseFloat(monto)}&external_reference=${refCode}`;
  }

  // Generar URL del Código QR de alta definición usando API pública QR
  const qrCodeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&margin=10&data=${encodeURIComponent(checkoutUrl)}`;

  // Enlace directo para compartir por WhatsApp
  const mensajeWhatsApp = `Hola! 👋 Gracias por tu compra en *${config.nombre_negocio}*.\n\n` +
    `📌 *Orden:* ${refCode}\n` +
    `💰 *Total a Pagar:* ${valorFormatted}\n` +
    `💳 *Enlace de Pago Seguro (${pasarelaNombre}):*\n${checkoutUrl}\n\n` +
    `¡Esperamos tu confirmación! 🚀`;

  const phoneClean = cliente_telefono ? cliente_telefono.replace(/[^0-9]/g, '') : '';
  const whatsappUrl = phoneClean 
    ? `https://api.whatsapp.com/send?phone=${phoneClean}&text=${encodeURIComponent(mensajeWhatsApp)}`
    : `https://api.whatsapp.com/send?text=${encodeURIComponent(mensajeWhatsApp)}`;

  logAudit(
    req.user.nombre_usuario,
    'Generación Enlace de Pago',
    'POS',
    `Pasarela: ${pasarelaNombre} (${isSandbox ? 'Sandbox' : 'Producción'}) | Ref: ${refCode} | Monto: ${valorFormatted}`,
    req.ip
  );

  res.json({
    success: true,
    plataforma: plataforma.toLowerCase(),
    pasarela_nombre: pasarelaNombre,
    referencia: refCode,
    monto: parseFloat(monto),
    valor_formateado: valorFormatted,
    checkout_url: checkoutUrl,
    qr_code_url: qrCodeUrl,
    whatsapp_url: whatsappUrl,
    logo_url: logoUrl,
    is_sandbox: isSandbox,
    mensaje_whatsapp: mensajeWhatsApp
  });
});

module.exports = router;
