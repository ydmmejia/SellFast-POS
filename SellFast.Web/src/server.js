require('dotenv').config();
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const { apiRateLimiter } = require('./middleware/security');

// Rutas API
const authRoutes = require('./routes/auth');
const productosRoutes = require('./routes/productos');
const transaccionesRoutes = require('./routes/transacciones');
const mesasRoutes = require('./routes/mesas');
const cajaRoutes = require('./routes/caja');
const configuracionRoutes = require('./routes/configuracion');
const auditRoutes = require('./routes/audit');
const dashboardRoutes = require('./routes/dashboard');
const movimientosRoutes = require('./routes/movimientos');
const pasarelasRoutes = require('./routes/pasarelas');
const usuariosRoutes = require('./routes/usuarios');

const app = express();
const PORT = process.env.PORT || 3000;

// Configuración de Seguridad con Helmet
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'", "https://cdn.jsdelivr.net"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com", "https://cdnjs.cloudflare.com"],
        fontSrc: ["'self'", "https://fonts.gstatic.com", "https://cdnjs.cloudflare.com"],
        imgSrc: ["'self'", "data:", "blob:", "https:"],
        connectSrc: ["'self'"]
      }
    },
    crossOriginEmbedderPolicy: false
  })
);

// CORS Configurado
app.use(cors({
  origin: process.env.CORS_ORIGIN || '*',
  credentials: true
}));

// Parseo de Body con límite estricto para evitar ataques de carga masiva
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// Aplicar Rate Limiter Global a la API
app.use('/api', apiRateLimiter);

// Registro de Rutas API
app.use('/api/auth', authRoutes);
app.use('/api/productos', productosRoutes);
app.use('/api/transacciones', transaccionesRoutes);
app.use('/api/mesas', mesasRoutes);
app.use('/api/caja', cajaRoutes);
app.use('/api/configuracion', configuracionRoutes);
app.use('/api/audit', auditRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/movimientos', movimientosRoutes);
app.use('/api/pasarelas', pasarelasRoutes);
app.use('/api/usuarios', usuariosRoutes);

// Servir archivos estáticos del Frontend con optimización de caché
app.use(express.static(path.join(__dirname, 'public'), {
  maxAge: process.env.NODE_ENV === 'production' ? '1d' : 0,
  etag: true
}));

// Manejo SPA - Redireccionar cualquier ruta no-API al index.html
app.get('*', (req, res) => {
  if (!req.path.startsWith('/api')) {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
  } else {
    res.status(404).json({ success: false, message: 'Endpoint no encontrado' });
  }
});

// Manejo Global de Errores
app.use((err, req, res, next) => {
  console.error('Error no controlado:', err.stack);
  res.status(500).json({
    success: false,
    message: 'Error interno del servidor. Por favor intente más tarde.'
  });
});

// Iniciar Servidor Node.js
app.listen(PORT, () => {
  console.log(`=======================================================`);
  console.log(`🚀 SELLFAST POS WEB (v2.0) INICIADO EXITOSAMENTE`);
  console.log(`🌐 Servidor activo en: http://localhost:${PORT}`);
  console.log(`📱 Compatible con Celulares, Tablets y Computadoras`);
  console.log(`🔒 Protección de Seguridad: Helmet, Rate Limiter & JWT`);
  console.log(`=======================================================`);
});
