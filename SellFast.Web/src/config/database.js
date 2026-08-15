const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');

const dbDir = path.join(__dirname, '../../data');
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

const dbPath = process.env.DB_PATH 
  ? path.resolve(__dirname, '../../', process.env.DB_PATH)
  : path.join(dbDir, 'sellfast_web.db');

const db = new DatabaseSync(dbPath);

// Habilitar claves foráneas y modo WAL en SQLite
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS usuarios (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre_usuario TEXT UNIQUE NOT NULL,
      nombre_completo TEXT NOT NULL,
      email TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      rol TEXT NOT NULL CHECK(rol IN ('Administrador', 'Cajero', 'Mesero', 'Cocina', 'Supervisor')),
      estado TEXT NOT NULL DEFAULT 'Activo' CHECK(estado IN ('Activo', 'Inactivo', 'Bloqueado')),
      intentos_fallidos INTEGER DEFAULT 0,
      fecha_bloqueo TEXT,
      avatar_color TEXT DEFAULT '#6C63FF',
      fecha_creacion TEXT DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS configuracion (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      nombre_negocio TEXT NOT NULL DEFAULT 'SellFast POS',
      eslogan TEXT DEFAULT 'Vende rápido, crece más',
      direccion TEXT DEFAULT 'Calle Principal #123',
      telefono TEXT DEFAULT '+57 300 000 0000',
      email TEXT DEFAULT 'contacto@sellfast.app',
      nit TEXT DEFAULT '900.123.456-7',
      pais TEXT DEFAULT 'Colombia',
      moneda TEXT DEFAULT 'COP',
      simbolo_moneda TEXT DEFAULT '$',
      iva REAL DEFAULT 19.0,
      iva_incluido INTEGER DEFAULT 1,
      mesas_habilitadas INTEGER DEFAULT 1,
      comandas_habilitadas INTEGER DEFAULT 1,
      fichos_habilitados INTEGER DEFAULT 1,
      propinas_habilitadas INTEGER DEFAULT 1,
      tema_oscuro INTEGER DEFAULT 1,
      logo_url TEXT DEFAULT '',
      color_primario TEXT DEFAULT '#6C63FF',
      color_secundario TEXT DEFAULT '#00D9A6',
      color_fondo TEXT DEFAULT '#0F172A',
      pie_ticket TEXT DEFAULT '¡Gracias por su compra! Vuelva pronto.',
      mostrar_logo_ticket INTEGER DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS productos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      codigo TEXT UNIQUE NOT NULL,
      nombre TEXT NOT NULL,
      descripcion TEXT,
      categoria TEXT NOT NULL DEFAULT 'Comida',
      precio REAL NOT NULL,
      stock_disponible INTEGER DEFAULT 0,
      stock_minimo INTEGER DEFAULT 5,
      es_destacado INTEGER DEFAULT 0,
      imagen_url TEXT,
      activo INTEGER DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS clientes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      documento TEXT UNIQUE NOT NULL,
      nombre TEXT NOT NULL,
      apellido TEXT DEFAULT '',
      email TEXT,
      telefono TEXT,
      direccion TEXT,
      porcentaje_descuento REAL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS mesas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      numero INTEGER UNIQUE NOT NULL,
      capacidad INTEGER DEFAULT 4,
      estado TEXT DEFAULT 'Libre' CHECK(estado IN ('Libre', 'Ocupada', 'Atendiendo', 'Reservada')),
      ubicacion TEXT DEFAULT 'Salón Principal'
    );

    CREATE TABLE IF NOT EXISTS caja_diaria (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fecha_apertura TEXT NOT NULL,
      fecha_cierre TEXT,
      monto_inicial REAL NOT NULL,
      monto_final REAL DEFAULT 0,
      estado TEXT DEFAULT 'Abierta' CHECK(estado IN ('Abierta', 'Cerrada')),
      observaciones TEXT,
      usuario_apertura TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS transacciones (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      numero_transaccion TEXT UNIQUE NOT NULL,
      fecha TEXT DEFAULT (datetime('now', 'localtime')),
      cliente_id INTEGER REFERENCES clientes(id),
      tipo_pago TEXT NOT NULL CHECK(tipo_pago IN ('Efectivo', 'Tarjeta', 'Transferencia', 'Mixto', 'MercadoPago', 'PayPal')),
      subtotal REAL NOT NULL,
      impuesto REAL NOT NULL,
      descuento REAL DEFAULT 0,
      total REAL NOT NULL,
      estado TEXT DEFAULT 'Completada' CHECK(estado IN ('Completada', 'Pendiente', 'Anulada')),
      mesa_id INTEGER REFERENCES mesas(id),
      caja_diaria_id INTEGER REFERENCES caja_diaria(id),
      usuario_id INTEGER REFERENCES usuarios(id),
      atendido_por TEXT,
      link_pago TEXT,
      pasarela_pago TEXT
    );

    CREATE TABLE IF NOT EXISTS movimientos_caja (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      caja_diaria_id INTEGER REFERENCES caja_diaria(id),
      tipo TEXT NOT NULL CHECK(tipo IN ('Ingreso', 'Egreso')),
      categoria TEXT NOT NULL,
      monto REAL NOT NULL,
      concepto TEXT NOT NULL,
      comprobante TEXT,
      fecha TEXT DEFAULT (datetime('now', 'localtime')),
      usuario_id INTEGER REFERENCES usuarios(id),
      usuario_nombre TEXT
    );

    CREATE TABLE IF NOT EXISTS detalle_transaccion (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaccion_id INTEGER NOT NULL REFERENCES transacciones(id) ON DELETE CASCADE,
      producto_id INTEGER NOT NULL REFERENCES productos(id),
      cantidad INTEGER NOT NULL,
      precio_unitario REAL NOT NULL,
      subtotal REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pasarelas_config (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      codigo TEXT UNIQUE NOT NULL,
      nombre TEXT NOT NULL,
      activo INTEGER DEFAULT 1,
      modo_sandbox INTEGER DEFAULT 1,
      public_key TEXT,
      access_token TEXT,
      client_id TEXT,
      client_secret TEXT,
      cuenta_o_alias TEXT,
      instrucciones TEXT,
      qr_fijo_url TEXT,
      actualizado_en TEXT DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fecha TEXT DEFAULT (datetime('now', 'localtime')),
      usuario TEXT NOT NULL,
      accion TEXT NOT NULL,
      modulo TEXT NOT NULL,
      detalles TEXT,
      ip TEXT
    );
  `);

  // Migraciones automáticas para bases de datos existentes
  try {
    const transTableSql = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='transacciones'").get();
    if (transTableSql && transTableSql.sql && !transTableSql.sql.includes('MercadoPago')) {
      db.exec('PRAGMA foreign_keys = OFF;');
      db.exec(`
        CREATE TABLE transacciones_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          numero_transaccion TEXT UNIQUE NOT NULL,
          fecha TEXT DEFAULT (datetime('now', 'localtime')),
          cliente_id INTEGER REFERENCES clientes(id),
          tipo_pago TEXT NOT NULL CHECK(tipo_pago IN ('Efectivo', 'Tarjeta', 'Transferencia', 'Mixto', 'MercadoPago', 'PayPal')),
          subtotal REAL NOT NULL,
          impuesto REAL NOT NULL,
          descuento REAL DEFAULT 0,
          total REAL NOT NULL,
          estado TEXT DEFAULT 'Completada' CHECK(estado IN ('Completada', 'Pendiente', 'Anulada')),
          mesa_id INTEGER REFERENCES mesas(id),
          caja_diaria_id INTEGER REFERENCES caja_diaria(id),
          usuario_id INTEGER REFERENCES usuarios(id),
          atendido_por TEXT,
          link_pago TEXT,
          pasarela_pago TEXT
        );
        INSERT INTO transacciones_new (id, numero_transaccion, fecha, cliente_id, tipo_pago, subtotal, impuesto, descuento, total, estado, mesa_id, caja_diaria_id, usuario_id, atendido_por)
        SELECT id, numero_transaccion, fecha, cliente_id, tipo_pago, subtotal, impuesto, descuento, total, estado, mesa_id, caja_diaria_id, usuario_id, atendido_por FROM transacciones;
        DROP TABLE transacciones;
        ALTER TABLE transacciones_new RENAME TO transacciones;
      `);
      db.exec('PRAGMA foreign_keys = ON;');
    }
  } catch (e) {
    console.error('Error migrando tabla transacciones:', e.message);
  }

  try { db.exec('ALTER TABLE transacciones ADD COLUMN link_pago TEXT;'); } catch (e) {}
  try { db.exec('ALTER TABLE transacciones ADD COLUMN pasarela_pago TEXT;'); } catch (e) {}
  try { db.exec("ALTER TABLE transacciones ADD COLUMN estado_cocina TEXT DEFAULT 'Pendiente';"); } catch (e) {}

  // Migraciones para Personalización
  try { db.exec('ALTER TABLE configuracion ADD COLUMN logo_url TEXT DEFAULT "";'); } catch(e){}
  try { db.exec('ALTER TABLE configuracion ADD COLUMN color_primario TEXT DEFAULT "#6C63FF";'); } catch(e){}
  try { db.exec('ALTER TABLE configuracion ADD COLUMN color_secundario TEXT DEFAULT "#00D9A6";'); } catch(e){}
  try { db.exec('ALTER TABLE configuracion ADD COLUMN color_fondo TEXT DEFAULT "#0F172A";'); } catch(e){}
  try { db.exec('ALTER TABLE configuracion ADD COLUMN pie_ticket TEXT DEFAULT "¡Gracias por su compra! Vuelva pronto.";'); } catch(e){}
  try { db.exec('ALTER TABLE configuracion ADD COLUMN mostrar_logo_ticket INTEGER DEFAULT 1;'); } catch(e){}

  // Configuración inicial por defecto
  const configStmt = db.prepare('SELECT COUNT(*) as count FROM configuracion');
  if (configStmt.get().count === 0) {
    db.prepare(`
      INSERT INTO configuracion (id, nombre_negocio, eslogan, moneda, simbolo_moneda, iva)
      VALUES (1, 'SellFast POS Web', 'Vende rápido en Celulares, Tablets y PC', 'COP', '$', 19.0)
    `).run();
  }

  // Usuarios Iniciales
  const userStmt = db.prepare('SELECT COUNT(*) as count FROM usuarios');
  if (userStmt.get().count === 0) {
    const adminPasswordHash = bcrypt.hashSync('admin123', 10);
    const cajeroPasswordHash = bcrypt.hashSync('cajero123', 10);
    const meseroPasswordHash = bcrypt.hashSync('mesero123', 10);

    const insertUser = db.prepare(`
      INSERT INTO usuarios (nombre_usuario, nombre_completo, email, password_hash, rol, avatar_color)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    insertUser.run('admin', 'Administrador General', 'admin@sellfast.app', adminPasswordHash, 'Administrador', '#6C63FF');
    insertUser.run('cajero', 'Cajero Principal', 'cajero@sellfast.app', cajeroPasswordHash, 'Cajero', '#00D9A6');
    insertUser.run('mesero', 'Mesero 1', 'mesero@sellfast.app', meseroPasswordHash, 'Mesero', '#FF9F43');
    insertUser.run('cocina', 'Pantalla Cocina', 'cocina@sellfast.app', meseroPasswordHash, 'Cocina', '#EE5253');
  }

  // Productos Iniciales de Demostración
  const prodStmt = db.prepare('SELECT COUNT(*) as count FROM productos');
  if (prodStmt.get().count === 0) {
    const insertProd = db.prepare(`
      INSERT INTO productos (codigo, nombre, descripcion, categoria, precio, stock_disponible, es_destacado)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    insertProd.run('COM001', 'Almuerzo Ejecutivo', 'Sopa + Arroz + Proteína + Ensalada + Jugo', 'Comida', 16000, 50, 1);
    insertProd.run('COM002', 'Hamburguesa Especial', '180g Carne, Queso Cheddar, Tocino y Papas', 'Comida', 22000, 30, 1);
    insertProd.run('BEB001', 'Gaseosa Personal 350ml', 'Bebida gaseosa refrescante', 'Bebida', 4000, 100, 0);
    insertProd.run('BEB002', 'Jugo Natural en Agua', 'Mora, Lulo, Mango o Maracuyá', 'Bebida', 6000, 40, 1);
    insertProd.run('POS001', 'Postre de Tres Leches', 'Delicioso postre casero', 'Postre', 8000, 20, 1);
    insertProd.run('POS002', 'Flan de Caramelo', 'Porción individual', 'Postre', 7000, 15, 0);
  }

  // Clientes Iniciales
  const cliStmt = db.prepare('SELECT COUNT(*) as count FROM clientes');
  if (cliStmt.get().count === 0) {
    db.prepare(`
      INSERT INTO clientes (documento, nombre, apellido, email, telefono)
      VALUES ('0000000000', 'Cliente', 'General', 'general@sellfast.app', '3000000000')
    `).run();
  }

  // Mesas Iniciales
  const mesaStmt = db.prepare('SELECT COUNT(*) as count FROM mesas');
  if (mesaStmt.get().count === 0) {
    const insertMesa = db.prepare('INSERT INTO mesas (numero, capacidad, estado, ubicacion) VALUES (?, ?, ?, ?)');
    insertMesa.run(1, 4, 'Libre', 'Salón Principal');
    insertMesa.run(2, 4, 'Libre', 'Salón Principal');
    insertMesa.run(3, 2, 'Libre', 'Terraza');
    insertMesa.run(4, 6, 'Libre', 'VIP');
    insertMesa.run(5, 4, 'Libre', 'Terraza');
  }

  // Datos de prueba para Transacciones (Dashboard & Gráficos)
  const transStmt = db.prepare('SELECT COUNT(*) as count FROM transacciones');
  if (transStmt.get().count === 0) {
    // Crear caja inicial cerrada para historial
    const resCaja = db.prepare(`
      INSERT INTO caja_diaria (fecha_apertura, fecha_cierre, monto_inicial, monto_final, estado, usuario_apertura)
      VALUES (datetime('now', '-1 day'), datetime('now', '-1 day', '+8 hours'), 100000, 385000, 'Cerrada', 'Administrador General')
    `).run();
    const cajaId = Number(resCaja.lastInsertRowid);

    const metodos = ['Efectivo', 'Tarjeta', 'Transferencia', 'MercadoPago', 'PayPal'];
    const prods = [
      { id: 1, p: 16000 },
      { id: 2, p: 22000 },
      { id: 3, p: 4000 },
      { id: 4, p: 6000 },
      { id: 5, p: 8000 }
    ];

    const stmtTrans = db.prepare(`
      INSERT INTO transacciones (numero_transaccion, fecha, cliente_id, tipo_pago, subtotal, impuesto, descuento, total, estado, caja_diaria_id, usuario_id, atendido_por)
      VALUES (?, ?, 1, ?, ?, ?, 0, ?, 'Completada', ?, 1, 'Administrador General')
    `);

    const stmtDet = db.prepare(`
      INSERT INTO detalle_transaccion (transaccion_id, producto_id, cantidad, precio_unitario, subtotal)
      VALUES (?, ?, ?, ?, ?)
    `);

    // Crear 15 transacciones distribuidas en los últimos días
    for (let i = 1; i <= 15; i++) {
      const daysAgo = Math.floor((15 - i) / 3);
      const hour = 11 + (i % 9);
      const date = new Date();
      date.setDate(date.getDate() - daysAgo);
      date.setHours(hour, (i * 17) % 60, 0, 0);
      const dateStr = date.toISOString().replace('T', ' ').slice(0, 19);

      const num = `POS-DEMO-${1000 + i}`;
      const metodo = metodos[i % metodos.length];
      const prod = prods[i % prods.length];
      const cant = 1 + (i % 3);
      const subtotal = prod.p * cant;
      const iva = subtotal * 0.19;
      const total = subtotal;

      const r = stmtTrans.run(num, dateStr, metodo, subtotal - iva, iva, total, cajaId);
      stmtDet.run(Number(r.lastInsertRowid), prod.id, cant, prod.p, subtotal);
    }

    // Movimientos iniciales de prueba (Ingresos y Egresos)
    const stmtMov = db.prepare(`
      INSERT INTO movimientos_caja (caja_diaria_id, tipo, categoria, monto, concepto, fecha, usuario_id, usuario_nombre)
      VALUES (?, ?, ?, ?, ?, ?, 1, 'Administrador General')
    `);

    stmtMov.run(cajaId, 'Egreso', 'Compra Insumos', 35000, 'Compra de servilletas y empaques', datetimeNowMinusHours(20));
    stmtMov.run(cajaId, 'Egreso', 'Pago Servicios', 25000, 'Servicio de entrega de hielo', datetimeNowMinusHours(15));
    stmtMov.run(cajaId, 'Ingreso', 'Aporte Extra', 50000, 'Aporte de cambio en caja', datetimeNowMinusHours(22));
  }

  function datetimeNowMinusHours(h) {
    const d = new Date();
    d.setHours(d.getHours() - h);
    return d.toISOString().replace('T', ' ').slice(0, 19);
  }

  // Configuración de Pasarelas de Pago
  const pasarelaStmt = db.prepare('SELECT COUNT(*) as count FROM pasarelas_config');
  if (pasarelaStmt.get().count === 0) {
    const insertPasarela = db.prepare(`
      INSERT INTO pasarelas_config (codigo, nombre, activo, modo_sandbox, public_key, access_token, client_id, cuenta_o_alias, instrucciones)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertPasarela.run(
      'mercadopago',
      'MercadoPago Checkout & QR',
      1,
      1,
      'TEST-99887766-5544-3322-1100',
      'TEST-1234567890987654-081423-abcdef123456',
      '',
      '',
      'Genera enlaces de cobro con tarjeta, débito PSE y QR dinámico compatible con la app de MercadoPago.'
    );

    insertPasarela.run(
      'paypal',
      'PayPal Checkout & Links',
      1,
      1,
      '',
      '',
      'sb-client-id-sample123',
      'sellfastpos',
      'Permite pagos internacionales y locales en divisas globales con tarjetas y saldo PayPal.'
    );

    insertPasarela.run(
      'transferencia',
      'Transferencias Móviles (Nequi / Daviplata / SPEI)',
      1,
      0,
      '',
      '',
      '',
      '3001234567',
      'Muestra número de cuenta o llave para transferencias bancarias directas e inmediatas.'
    );
  }

  // Auditoría inicial
  db.prepare(`
    INSERT INTO audit_logs (usuario, accion, modulo, detalles, ip)
    VALUES ('Sistema', 'Inicialización Base de Datos', 'Sistema', 'Base de datos SQLite (Node.js Engine) inicializada correctamente', '127.0.0.1')
  `).run();
}

initDatabase();

module.exports = db;
