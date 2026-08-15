/* ==========================================================================
   SELLFAST POS WEB - CLIENT LOGIC (SPA)
   ========================================================================== */

const API_BASE = '/api';

// Estado global de la aplicación
let currentUser = null;
let currentProducts = [];
let cart = [];
let businessConfig = { simbolo_moneda: '$', iva: 19 };
let activeCategory = 'Todas';

// ==========================================
// INICIALIZACIÓN
// ==========================================
document.addEventListener('DOMContentLoaded', async () => {
  setupEventListeners();
  await checkAuthSession();

  // Registro de Service Worker para PWA y soporte Offline
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/service-worker.js')
        .then(reg => console.log('[PWA] Service Worker registrado:', reg.scope))
        .catch(err => console.warn('[PWA] Registro de SW omitido:', err));
    });
  }
});

function setupEventListeners() {
  // Login Form
  document.getElementById('login-form')?.addEventListener('submit', handleLogin);

  // Búsqueda de productos POS
  document.getElementById('pos-search')?.addEventListener('input', (e) => {
    renderProducts(e.target.value);
  });

  // Navegación Sidebar y Bottom Nav
  document.querySelectorAll('.nav-item, .bottom-nav-item').forEach(item => {
    item.addEventListener('click', (e) => {
      const target = item.getAttribute('data-target');
      if (target) switchView(target);
    });
  });
}

// ==========================================
// AUTENTICACIÓN
// ==========================================
async function checkAuthSession() {
  const token = localStorage.getItem('sellfast_token');
  if (!token) {
    showAuthView();
    return;
  }

  try {
    const res = await fetch(`${API_BASE}/auth/me`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const data = await res.json();

    if (data.success) {
      currentUser = data.user;
      showMainView();
    } else {
      logout();
    }
  } catch (err) {
    showAuthView();
  }
}

async function handleLogin(e) {
  e.preventDefault();
  const usernameInput = document.getElementById('login-username').value;
  const passwordInput = document.getElementById('login-password').value;
  const errorDiv = document.getElementById('login-error');

  errorDiv.style.display = 'none';

  try {
    const res = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nombre_usuario: usernameInput, password: passwordInput })
    });

    const data = await res.json();

    if (data.success) {
      localStorage.setItem('sellfast_token', data.token);
      currentUser = data.user;
      showMainView();
    } else {
      errorDiv.textContent = data.message || 'Error de autenticación';
      errorDiv.style.display = 'block';
    }
  } catch (err) {
    errorDiv.textContent = 'Error conectando al servidor';
    errorDiv.style.display = 'block';
  }
}

function quickLogin(username, password) {
  document.getElementById('login-username').value = username;
  document.getElementById('login-password').value = password;
  document.getElementById('login-form').dispatchEvent(new Event('submit'));
}

function logout() {
  localStorage.removeItem('sellfast_token');
  currentUser = null;
  showAuthView();
}

function showAuthView() {
  document.getElementById('auth-view').style.display = 'flex';
  document.getElementById('main-view').style.display = 'none';
}

async function showMainView() {
  document.getElementById('auth-view').style.display = 'none';
  document.getElementById('main-view').style.display = 'flex';

  // Configurar info de usuario en Header
  document.getElementById('user-display-name').textContent = currentUser.nombre_completo;
  document.getElementById('user-display-role').textContent = currentUser.rol;
  document.getElementById('user-display-role').className = `role-badge ${currentUser.rol}`;
  document.getElementById('user-avatar-circle').textContent = currentUser.nombre_completo.charAt(0).toUpperCase();
  document.getElementById('user-avatar-circle').style.backgroundColor = currentUser.avatar_color || '#6C63FF';

  // Control de Roles en UI
  document.querySelectorAll('.admin-only').forEach(el => {
    el.style.display = currentUser.rol === 'Administrador' ? '' : 'none';
  });

  // Cargar Datos Iniciales
  await loadConfig();
  await loadProducts();
  await loadCajaStatus();
}

// ==========================================
// NAVEGACIÓN Y VISTAS
// ==========================================
function switchView(viewId) {
  document.querySelectorAll('.view-section').forEach(section => {
    section.style.display = 'none';
  });

  const selected = document.getElementById(viewId);
  if (selected) {
    selected.style.display = viewId === 'pos-view' ? 'block' : 'block';
  }

  // Actualizar clases activas en menús
  document.querySelectorAll('.nav-item, .bottom-nav-item').forEach(item => {
    item.classList.toggle('active', item.getAttribute('data-target') === viewId);
  });

  // Cargar contenido específico de cada vista
  if (viewId === 'dashboard-view') loadDashboardStats();
  if (viewId === 'cocina-view') loadCocinaOrders();
  if (viewId === 'pasarelas-view') loadPasarelasConfig();
  if (viewId === 'personalizacion-view') loadPersonalizacionView();
  if (viewId === 'usuarios-view') loadUsuarios();
  if (viewId === 'mesas-view') loadMesas();
  if (viewId === 'caja-view') renderCajaView();
  if (viewId === 'productos-view') renderProductosTable();
  if (viewId === 'audit-view') loadAuditLogs();
}

// ==========================================
// CONFIGURACIÓN Y PRODUCTOS
// ==========================================
async function loadConfig() {
  try {
    const token = localStorage.getItem('sellfast_token');
    const res = await fetch(`${API_BASE}/configuracion`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const data = await res.json();
    if (data.success && data.configuracion) {
      businessConfig = data.configuracion;
      applyBrandIdentity(businessConfig);
    }
  } catch (e) {
    console.error('Error cargando configuración:', e);
  }
}

async function loadProducts() {
  try {
    const token = localStorage.getItem('sellfast_token');
    const res = await fetch(`${API_BASE}/productos`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const data = await res.json();
    if (data.success) {
      currentProducts = data.productos;
      renderProducts();
    }
  } catch (e) {
    console.error('Error cargando productos:', e);
  }
}

function filterCategory(cat) {
  activeCategory = cat;
  document.querySelectorAll('#category-chips .chip').forEach(c => {
    c.classList.toggle('active', c.textContent.trim().toLowerCase() === cat.toLowerCase());
  });
  renderProducts();
}

function renderProducts(searchQuery = '') {
  const grid = document.getElementById('product-grid');
  if (!grid) return;

  const query = searchQuery.toLowerCase();

  const filtered = currentProducts.filter(p => {
    const matchCat = activeCategory === 'Todas' || p.categoria.toLowerCase() === activeCategory.toLowerCase();
    const matchSearch = p.nombre.toLowerCase().includes(query) || p.codigo.toLowerCase().includes(query);
    return matchCat && matchSearch;
  });

  grid.innerHTML = filtered.map(p => {
    const isOutOfStock = p.stock_disponible <= 0;
    const isLowStock = p.stock_disponible <= (p.stock_minimo || 5) && !isOutOfStock;

    let stockBadge = `<span class="stock-badge">Stock: ${p.stock_disponible}</span>`;
    if (isOutOfStock) {
      stockBadge = `<span class="stock-badge" style="background: rgba(238, 82, 83, 0.25); color: var(--accent-danger); font-weight: 700;">❌ Agotado</span>`;
    } else if (isLowStock) {
      stockBadge = `<span class="stock-badge" style="background: rgba(245, 158, 11, 0.25); color: var(--accent-warning); font-weight: 700;">⚠️ Bajo (${p.stock_disponible})</span>`;
    }

    return `
      <div class="product-card ${isOutOfStock ? 'disabled' : ''}" style="${isOutOfStock ? 'opacity: 0.6; cursor: not-allowed;' : ''}" onclick="${isOutOfStock ? '' : `addToCart(${p.id})`}">
        <div>
          <div class="product-name">${p.nombre}</div>
          <div class="product-desc">${p.descripcion || ''}</div>
        </div>
        <div class="product-footer">
          <div class="product-price">${businessConfig.simbolo_moneda}${p.precio.toLocaleString()}</div>
          ${stockBadge}
        </div>
      </div>
    `;
  }).join('');
}

// ==========================================
// MANEJO DEL CARRITO DE COMPRAS (POS)
// ==========================================
function addToCart(productId) {
  const product = currentProducts.find(p => p.id === productId);
  if (!product) return;

  if (product.stock_disponible <= 0) {
    alert(`El producto "${product.nombre}" no tiene stock disponible.`);
    return;
  }

  const existingIndex = cart.findIndex(item => item.producto_id === productId);

  if (existingIndex > -1) {
    if (cart[existingIndex].cantidad + 1 > product.stock_disponible) {
      alert(`No hay suficiente stock. Límite: ${product.stock_disponible}`);
      return;
    }
    cart[existingIndex].cantidad += 1;
  } else {
    cart.push({
      producto_id: product.id,
      nombre: product.nombre,
      precio: product.precio,
      cantidad: 1
    });
  }

  updateCartUI();
}

function updateCartQuantity(productId, delta) {
  const index = cart.findIndex(item => item.producto_id === productId);
  if (index > -1) {
    cart[index].cantidad += delta;
    if (cart[index].cantidad <= 0) {
      cart.splice(index, 1);
    }
  }
  updateCartUI();
}

function clearCart() {
  cart = [];
  updateCartUI();
}

function updateCartUI() {
  const cartList = document.getElementById('cart-items-list');
  if (!cartList) return;

  if (cart.length === 0) {
    cartList.innerHTML = `
      <div style="text-align: center; color: var(--text-muted); margin-top: 3rem;">
        <i class="fa-solid fa-basket-shopping" style="font-size: 3rem; margin-bottom: 1rem; opacity: 0.4;"></i>
        <p>No hay productos en la orden</p>
        <span style="font-size: 0.8rem;">Toca un producto para agregarlo</span>
      </div>
    `;
    document.getElementById('cart-subtotal').textContent = `${businessConfig.simbolo_moneda}0.00`;
    document.getElementById('cart-tax').textContent = `${businessConfig.simbolo_moneda}0.00`;
    document.getElementById('cart-total').textContent = `${businessConfig.simbolo_moneda}0.00`;
    return;
  }

  let subtotal = 0;

  cartList.innerHTML = cart.map(item => {
    const itemTotal = item.precio * item.cantidad;
    subtotal += itemTotal;

    return `
      <div class="cart-item">
        <div class="cart-item-info">
          <div class="cart-item-title">${item.nombre}</div>
          <div class="cart-item-price">${businessConfig.simbolo_moneda}${item.precio.toLocaleString()} x ${item.cantidad} = <strong>${businessConfig.simbolo_moneda}${itemTotal.toLocaleString()}</strong></div>
        </div>
        <div class="cart-item-controls">
          <button class="btn-qty" onclick="updateCartQuantity(${item.producto_id}, -1)">-</button>
          <span style="font-weight: 600; width: 20px; text-align: center;">${item.cantidad}</span>
          <button class="btn-qty" onclick="updateCartQuantity(${item.producto_id}, 1)">+</button>
        </div>
      </div>
    `;
  }).join('');

  const tax = businessConfig.iva ? (subtotal * (businessConfig.iva / 100)) : 0;
  const total = subtotal;

  document.getElementById('cart-subtotal').textContent = `${businessConfig.simbolo_moneda}${subtotal.toLocaleString()}`;
  document.getElementById('cart-tax').textContent = `${businessConfig.simbolo_moneda}${tax.toLocaleString()}`;
  document.getElementById('cart-total').textContent = `${businessConfig.simbolo_moneda}${total.toLocaleString()}`;
}

// ==========================================
// PROCESAMIENTO DE VENTA (PAGO & TICKET)
// ==========================================
function openPaymentModal() {
  if (cart.length === 0) {
    alert('Por favor agrega productos a la orden antes de cobrar');
    return;
  }

  const subtotal = cart.reduce((sum, item) => sum + (item.precio * item.cantidad), 0);
  document.getElementById('payment-modal-total').textContent = `${businessConfig.simbolo_moneda}${subtotal.toLocaleString()}`;

  openModal('payment-modal');
}

async function processSale() {
  const token = localStorage.getItem('sellfast_token');
  const tipoPago = document.getElementById('payment-method-select').value;

  try {
    const res = await fetch(`${API_BASE}/transacciones`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({
        tipo_pago: tipoPago,
        items: cart
      })
    });

    const data = await res.json();

    if (data.success) {
      closeModal('payment-modal');
      
      // Mostrar ticket digital interactivo en el modal
      document.getElementById('receipt-tx-number').textContent = data.numero_transaccion;
      renderReceiptTicket({
        numero_transaccion: data.numero_transaccion,
        tipo_pago: tipoPago,
        total: data.total,
        subtotal: data.subtotal,
        impuesto: data.impuesto,
        items: [...cart]
      });

      const mensajeWA = encodeURIComponent(
        `*${businessConfig.nombre_negocio || 'SellFast POS'} - Comprobante de Compra*\n` +
        `🧾 Factura: ${data.numero_transaccion}\n` +
        `💳 Método: ${tipoPago}\n` +
        `💰 Total Pagado: ${businessConfig.simbolo_moneda}${data.total.toLocaleString()}\n\n` +
        `${businessConfig.pie_ticket || '¡Gracias por su compra!'}`
      );
      document.getElementById('whatsapp-share-btn').href = `https://wa.me/?text=${mensajeWA}`;

      openModal('receipt-modal');

      // Limpiar y recargar
      clearCart();
      await loadProducts();
    } else {
      alert(`Error al procesar la venta: ${data.message}`);
    }
  } catch (err) {
    alert('Error al comunicarse con el servidor de ventas');
  }
}

// ==========================================
// CONTROL DE MESAS (CAMBIO DE ESTADO)
// ==========================================
async function loadMesas() {
  const token = localStorage.getItem('sellfast_token');
  try {
    const res = await fetch(`${API_BASE}/mesas`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const data = await res.json();

    if (data.success) {
      const grid = document.getElementById('mesas-grid');
      grid.innerHTML = data.mesas.map(m => `
        <div class="mesa-card ${m.estado}" onclick="cycleMesaState(${m.id}, '${m.estado}')">
          <span class="role-badge" style="background: rgba(255,255,255,0.1); margin-bottom: 0.5rem;">${m.ubicacion}</span>
          <div class="mesa-number">Mesa #${m.numero}</div>
          <p style="font-size: 0.85rem; color: var(--text-muted); margin-top: 0.25rem;">Capacidad: ${m.capacidad} personas</p>
          <div style="margin-top: 1rem; font-weight: 600;">Estado: ${m.estado}</div>
        </div>
      `).join('');
    }
  } catch (e) {
    console.error('Error cargando mesas:', e);
  }
}

async function cycleMesaState(mesaId, currentState) {
  const states = ['Libre', 'Ocupada', 'Atendiendo'];
  const nextIndex = (states.indexOf(currentState) + 1) % states.length;
  const nextState = states[nextIndex];

  const token = localStorage.getItem('sellfast_token');
  await fetch(`${API_BASE}/mesas/${mesaId}/estado`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify({ estado: nextState })
  });

  loadMesas();
}

// ==========================================
// CAJA DIARIA & ARQUEO DE TURNOS
// ==========================================
async function loadCajaStatus() {
  const token = localStorage.getItem('sellfast_token');
  try {
    const res = await fetch(`${API_BASE}/caja/estado`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const data = await res.json();
    const pill = document.getElementById('caja-status-pill');
    if (pill) pill.style.display = data.cajaAbierta ? 'inline-flex' : 'none';
    return data;
  } catch (e) {
    return { cajaAbierta: false };
  }
}

async function renderCajaView() {
  const container = document.getElementById('caja-info-container');
  const cajaData = await loadCajaStatus();

  if (!cajaData.cajaAbierta) {
    container.innerHTML = `
      <div style="max-width: 500px; margin: 2rem auto; background: var(--bg-card); padding: 2rem; border-radius: var(--radius-md); text-align: center;">
        <i class="fa-solid fa-vault" style="font-size: 3.5rem; color: var(--accent-warning); margin-bottom: 1rem;"></i>
        <h2>Caja Diaria Cerrada</h2>
        <p style="color: var(--text-muted); margin-bottom: 1.5rem;">Debe realizar la apertura de caja para iniciar operaciones de cobro.</p>
        <div class="form-group">
          <label class="form-label">Monto Inicial en Efectivo ($)</label>
          <input type="number" id="caja-monto-inicial" class="form-control" placeholder="Ej. 100000" value="50000">
        </div>
        <button class="btn btn-primary" style="width: 100%; padding: 0.9rem;" onclick="aperturarCaja()">
          <i class="fa-solid fa-key"></i> APERTURAR CAJA DIARIA
        </button>
      </div>
    `;
  } else {
    const r = cajaData.resumen;
    container.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.5rem; flex-wrap: wrap; gap: 1rem;">
        <div>
          <h3 style="margin: 0;"><i class="fa-solid fa-vault" style="color: var(--accent-neon);"></i> Control de Caja & Flujo de Dinero</h3>
          <span style="font-size: 0.85rem; color: var(--text-muted);">Caja aperturada por: ${cajaData.caja.usuario_apertura || 'Usuario'} (Base inicial: ${businessConfig.simbolo_moneda}${cajaData.caja.monto_inicial.toLocaleString()})</span>
        </div>

        <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
          <button class="btn btn-secondary" style="color: var(--accent-neon); border-color: var(--accent-neon);" onclick="openMovimientoModal('Ingreso')">
            <i class="fa-solid fa-plus-circle"></i> + Ingreso Extra
          </button>
          <button class="btn btn-secondary" style="color: var(--accent-danger); border-color: var(--accent-danger);" onclick="openMovimientoModal('Egreso')">
            <i class="fa-solid fa-minus-circle"></i> - Registrar Egreso / Gasto
          </button>
        </div>
      </div>

      <!-- RESUMEN FINANCIERO DE CAJA -->
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 1rem; margin-bottom: 2rem;">
        <div class="product-card">
          <span class="form-label">Ventas en Efectivo</span>
          <h2 style="color: var(--accent-neon);">${businessConfig.simbolo_moneda}${(r.total_efectivo || 0).toLocaleString()}</h2>
        </div>
        <div class="product-card">
          <span class="form-label">Tarjeta / Transferencias</span>
          <h2>${businessConfig.simbolo_moneda}${((r.total_tarjeta || 0) + (r.total_transferencia || 0)).toLocaleString()}</h2>
        </div>
        <div class="product-card">
          <span class="form-label">MercadoPago / PayPal</span>
          <h2 style="color: #009EE3;">${businessConfig.simbolo_moneda}${((r.total_mercadopago || 0) + (r.total_paypal || 0)).toLocaleString()}</h2>
        </div>
        <div class="product-card">
          <span class="form-label">Ingresos Extras (+)</span>
          <h2 style="color: var(--accent-neon);">+${businessConfig.simbolo_moneda}${(r.total_ingresos_extra || 0).toLocaleString()}</h2>
        </div>
        <div class="product-card">
          <span class="form-label">Egresos / Gastos (-)</span>
          <h2 style="color: var(--accent-danger);">-${businessConfig.simbolo_moneda}${(r.total_egresos || 0).toLocaleString()}</h2>
        </div>
        <div class="product-card" style="border-color: var(--accent-primary); background: rgba(108, 99, 255, 0.1);">
          <span class="form-label">Efectivo Real Esperado</span>
          <h2 style="color: var(--accent-primary);">${businessConfig.simbolo_moneda}${(r.efectivo_en_caja || 0).toLocaleString()}</h2>
        </div>
      </div>

      <!-- TABLA DE MOVIMIENTOS DE CAJA (INGRESOS Y EGRESOS) -->
      <div style="background: var(--bg-card); padding: 1.5rem; border-radius: var(--radius-md); border: 1px solid var(--border-color); margin-bottom: 2rem;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem;">
          <h4><i class="fa-solid fa-list-check"></i> Historial de Movimientos de Caja (Ingresos & Egresos)</h4>
          <button class="btn btn-secondary" style="padding: 0.3rem 0.6rem; font-size: 0.8rem;" onclick="loadMovimientos()">
            <i class="fa-solid fa-rotate-right"></i> Actualizar
          </button>
        </div>

        <div class="table-responsive">
          <table class="data-table">
            <thead>
              <tr>
                <th>Tipo</th>
                <th>Categoría</th>
                <th>Concepto / Descripción</th>
                <th>Monto</th>
                <th>Registrado Por</th>
                <th>Fecha & Hora</th>
                ${currentUser.rol === 'Administrador' ? '<th>Acción</th>' : ''}
              </tr>
            </thead>
            <tbody id="movimientos-table-body">
              <tr><td colspan="7" style="text-align: center;">Cargando movimientos...</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- SECCIÓN ARQUEO Y CIERRE DE CAJA -->
      <div style="background: var(--bg-card); padding: 1.5rem; border-radius: var(--radius-md); max-width: 500px; margin: 0 auto; border: 1px solid var(--border-color);">
        <h3><i class="fa-solid fa-calculator"></i> Cierre y Arqueo de Caja</h3>
        <p style="font-size: 0.85rem; color: var(--text-muted); margin-bottom: 1rem;">Ingrese el dinero contado físicamente al cerrar el turno</p>
        <div class="form-group">
          <label class="form-label">Monto Final Contado ($)</label>
          <input type="number" id="caja-monto-final" class="form-control" value="${r.efectivo_en_caja}">
        </div>
        <button class="btn btn-danger" style="width: 100%; padding: 0.9rem;" onclick="cerrarCaja()">
          <i class="fa-solid fa-lock"></i> CERRAR Y ARQUEAR CAJA
        </button>
      </div>
    `;

    // Cargar movimientos inmediatamente
    loadMovimientos();
  }
}

async function aperturarCaja() {
  const token = localStorage.getItem('sellfast_token');
  const monto = document.getElementById('caja-monto-inicial').value;

  const res = await fetch(`${API_BASE}/caja/aperturar`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify({ monto_inicial: monto })
  });

  const data = await res.json();
  if (data.success) {
    alert('Caja aperturada con éxito');
    renderCajaView();
  } else {
    alert(data.message);
  }
}

async function cerrarCaja() {
  const token = localStorage.getItem('sellfast_token');
  const montoFinal = document.getElementById('caja-monto-final').value;

  if (!confirm('¿Está seguro de que desea cerrar la caja diaria?')) return;

  const res = await fetch(`${API_BASE}/caja/cerrar`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify({ monto_final: montoFinal })
  });

  const data = await res.json();
  if (data.success) {
    alert('Caja cerrada correctamente');
    renderCajaView();
  } else {
    alert(data.message);
  }
}

// ==========================================
// AUDITORÍA Y PRODUCTOS TABLA
// ==========================================
async function renderProductosTable() {
  await loadProducts();
  const tbody = document.getElementById('productos-table-body');
  if (!tbody) return;

  tbody.innerHTML = currentProducts.map(p => {
    const isOutOfStock = p.stock_disponible <= 0;
    const isLowStock = p.stock_disponible <= (p.stock_minimo || 5) && !isOutOfStock;

    let stockBadge = `<span class="chip" style="font-size: 0.75rem;">${p.stock_disponible} unid</span>`;
    if (isOutOfStock) {
      stockBadge = `<span class="role-badge" style="background: rgba(238, 82, 83, 0.2); color: var(--accent-danger); font-size: 0.75rem;">Agotado (0)</span>`;
    } else if (isLowStock) {
      stockBadge = `<span class="role-badge" style="background: rgba(245, 158, 11, 0.2); color: var(--accent-warning); font-size: 0.75rem;">Stock Bajo (${p.stock_disponible})</span>`;
    }

    return `
      <tr>
        <td><code>${p.codigo}</code></td>
        <td><strong>${p.nombre}</strong></td>
        <td>${p.categoria}</td>
        <td>${businessConfig.simbolo_moneda}${p.precio.toLocaleString()}</td>
        <td>${stockBadge}</td>
        <td><span class="role-badge Cajero">Activo</span></td>
      </tr>
    `;
  }).join('');
}

// ==========================================
// GESTIÓN Y CONTROL DE USUARIOS (ADMIN)
// ==========================================
let currentUsuariosList = [];

async function loadUsuarios() {
  const token = localStorage.getItem('sellfast_token');
  try {
    const res = await fetch(`${API_BASE}/usuarios`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const data = await res.json();

    if (data.success) {
      currentUsuariosList = data.usuarios;
      renderUsuariosTable();
    }
  } catch (e) {
    console.error('Error cargando lista de usuarios:', e);
  }
}

function renderUsuariosTable() {
  const tbody = document.getElementById('usuarios-table-body');
  if (!tbody) return;

  if (currentUsuariosList.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: var(--text-muted);">No se encontraron usuarios registrados.</td></tr>`;
    return;
  }

  tbody.innerHTML = currentUsuariosList.map(u => {
    const isSelf = u.id === currentUser.id;
    const isBlocked = u.estado === 'Bloqueado';
    const isInactive = u.estado === 'Inactivo';

    let estadoBadge = `<span class="role-badge Cajero" style="background: rgba(0, 217, 166, 0.15); color: var(--accent-neon); border: 1px solid var(--accent-neon);">Activo</span>`;
    if (isBlocked) {
      estadoBadge = `<span class="role-badge" style="background: rgba(238, 82, 83, 0.2); color: var(--accent-danger); border: 1px solid var(--accent-danger);"><i class="fa-solid fa-lock"></i> Bloqueado</span>`;
    } else if (isInactive) {
      estadoBadge = `<span class="role-badge" style="background: rgba(255, 255, 255, 0.1); color: var(--text-muted);">Inactivo</span>`;
    }

    const intentosBadge = u.intentos_fallidos > 0 
      ? `<span style="color: var(--accent-danger); font-weight: 700;">${u.intentos_fallidos}/5 intentos</span>` 
      : `<span style="color: var(--accent-neon);">0/5 (Seguro)</span>`;

    return `
      <tr>
        <td>
          <div style="display: flex; align-items: center; gap: 0.75rem;">
            <div class="user-avatar" style="width: 34px; height: 34px; font-size: 0.85rem; background-color: ${u.avatar_color || '#6C63FF'};">
              ${u.nombre_completo.charAt(0).toUpperCase()}
            </div>
            <div>
              <strong>${u.nombre_completo}</strong> ${isSelf ? '<span style="font-size: 0.7rem; color: var(--accent-neon);">(Tú)</span>' : ''}
              <div style="font-size: 0.75rem; color: var(--text-muted); font-family: monospace;">@${u.nombre_usuario}</div>
            </div>
          </div>
        </td>
        <td style="font-size: 0.85rem;">${u.email || '-'}</td>
        <td><span class="role-badge ${u.rol}">${u.rol}</span></td>
        <td>${estadoBadge}</td>
        <td style="font-size: 0.8rem;">${intentosBadge}</td>
        <td style="font-size: 0.8rem; color: var(--text-muted);">${u.fecha_creacion ? u.fecha_creacion.slice(0, 16) : '-'}</td>
        <td>
          <div style="display: flex; gap: 0.35rem;">
            <button class="btn btn-secondary" style="padding: 0.3rem 0.5rem; font-size: 0.75rem;" title="Editar Usuario" onclick="openEditUserModal(${u.id})">
              <i class="fa-solid fa-pen-to-square"></i>
            </button>
            <button class="btn btn-secondary" style="padding: 0.3rem 0.5rem; font-size: 0.75rem; color: var(--accent-warning);" title="Restablecer Contraseña" onclick="openResetPasswordModal(${u.id}, '${u.nombre_usuario}')">
              <i class="fa-solid fa-key"></i>
            </button>
            ${!isSelf ? `
              <button class="btn btn-secondary" style="padding: 0.3rem 0.5rem; font-size: 0.75rem; color: ${isBlocked ? 'var(--accent-neon)' : (isInactive ? 'var(--accent-neon)' : 'var(--accent-warning)')};" 
                title="${isBlocked ? 'Desbloquear Cuenta' : (isInactive ? 'Activar Cuenta' : 'Desactivar Cuenta')}" 
                onclick="toggleUserStatus(${u.id}, '${u.estado}')">
                <i class="fa-solid ${isBlocked ? 'fa-lock-open' : (isInactive ? 'fa-user-check' : 'fa-user-slash')}"></i>
              </button>
              <button class="btn btn-secondary" style="padding: 0.3rem 0.5rem; font-size: 0.75rem; color: var(--accent-danger);" title="Eliminar Usuario" onclick="deleteUser(${u.id})">
                <i class="fa-solid fa-trash"></i>
              </button>
            ` : ''}
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

function openNewUserModal() {
  document.getElementById('usuario-modal-title').innerHTML = '<i class="fa-solid fa-user-plus"></i> Nuevo Usuario';
  document.getElementById('user-edit-id').value = '';
  document.getElementById('user-nombre-usuario').value = '';
  document.getElementById('user-nombre-usuario').disabled = false;
  document.getElementById('user-nombre-completo').value = '';
  document.getElementById('user-email').value = '';
  document.getElementById('user-rol').value = 'Cajero';

  const pwdGroup = document.getElementById('user-password-group');
  if (pwdGroup) {
    pwdGroup.style.display = 'block';
    document.getElementById('user-password').required = true;
    document.getElementById('user-password').value = '';
  }

  openModal('usuario-modal');
}

function openEditUserModal(id) {
  const user = currentUsuariosList.find(u => u.id === id);
  if (!user) return;

  document.getElementById('usuario-modal-title').innerHTML = `<i class="fa-solid fa-user-pen"></i> Editar Usuario (${user.nombre_usuario})`;
  document.getElementById('user-edit-id').value = user.id;
  document.getElementById('user-nombre-usuario').value = user.nombre_usuario;
  document.getElementById('user-nombre-usuario').disabled = true;
  document.getElementById('user-nombre-completo').value = user.nombre_completo;
  document.getElementById('user-email').value = user.email || '';
  document.getElementById('user-rol').value = user.rol;

  const pwdGroup = document.getElementById('user-password-group');
  if (pwdGroup) {
    pwdGroup.style.display = 'none';
    document.getElementById('user-password').required = false;
  }

  openModal('usuario-modal');
}

async function saveUser(e) {
  e.preventDefault();
  const token = localStorage.getItem('sellfast_token');
  const editId = document.getElementById('user-edit-id').value;
  const nombre_usuario = document.getElementById('user-nombre-usuario').value;
  const nombre_completo = document.getElementById('user-nombre-completo').value;
  const email = document.getElementById('user-email').value;
  const rol = document.getElementById('user-rol').value;
  const password = document.getElementById('user-password')?.value;

  try {
    let res;
    if (editId) {
      res = await fetch(`${API_BASE}/usuarios/${editId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ nombre_completo, email, rol })
      });
    } else {
      res = await fetch(`${API_BASE}/usuarios`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ nombre_usuario, nombre_completo, email, password, rol })
      });
    }

    const data = await res.json();
    if (data.success) {
      closeModal('usuario-modal');
      alert(data.message);
      loadUsuarios();
    } else {
      alert(data.message);
    }
  } catch (err) {
    alert('Error al procesar la solicitud de usuario');
  }
}

async function toggleUserStatus(id, currentStatus) {
  const token = localStorage.getItem('sellfast_token');
  const newStatus = (currentStatus === 'Activo') ? 'Inactivo' : 'Activo';
  const accionTexto = currentStatus === 'Bloqueado' ? 'desbloquear y activar' : (newStatus === 'Activo' ? 'activar' : 'desactivar');

  if (!confirm(`¿Está seguro de que desea ${accionTexto} esta cuenta de usuario?`)) return;

  try {
    const res = await fetch(`${API_BASE}/usuarios/${id}/estado`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({ estado: newStatus })
    });

    const data = await res.json();
    if (data.success) {
      loadUsuarios();
    } else {
      alert(data.message);
    }
  } catch (err) {
    alert('Error cambiando estado del usuario');
  }
}

function openResetPasswordModal(id, username) {
  document.getElementById('reset-pwd-user-id').value = id;
  document.getElementById('user-pwd-target-name').innerHTML = `Usuario: <strong>@${username}</strong>`;
  document.getElementById('reset-pwd-input').value = '';
  openModal('user-password-modal');
}

async function savePasswordReset(e) {
  e.preventDefault();
  const token = localStorage.getItem('sellfast_token');
  const userId = document.getElementById('reset-pwd-user-id').value;
  const newPassword = document.getElementById('reset-pwd-input').value;

  try {
    const res = await fetch(`${API_BASE}/usuarios/${userId}/password`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({ nueva_password: newPassword })
    });

    const data = await res.json();
    if (data.success) {
      closeModal('user-password-modal');
      alert('Contraseña actualizada con éxito');
      loadUsuarios();
    } else {
      alert(data.message);
    }
  } catch (err) {
    alert('Error al restablecer la contraseña');
  }
}

async function deleteUser(id) {
  if (!confirm('¿Confirma que desea eliminar este usuario del sistema?')) return;
  const token = localStorage.getItem('sellfast_token');

  try {
    const res = await fetch(`${API_BASE}/usuarios/${id}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${token}` }
    });

    const data = await res.json();
    if (data.success) {
      alert(data.message);
      loadUsuarios();
    } else {
      alert(data.message);
    }
  } catch (err) {
    alert('Error al eliminar el usuario');
  }
}

// ==========================================
// AUDITORÍA AVANZADA & SEGURIDAD
// ==========================================
let currentAuditLogs = [];

async function loadAuditLogs() {
  const token = localStorage.getItem('sellfast_token');
  const modulo = document.getElementById('audit-modulo-filter')?.value || 'Todos';
  const usuario = document.getElementById('audit-user-filter')?.value || 'Todos';

  let url = `${API_BASE}/audit?limite=150`;
  if (modulo !== 'Todos') url += `&modulo=${encodeURIComponent(modulo)}`;
  if (usuario !== 'Todos') url += `&usuario=${encodeURIComponent(usuario)}`;

  try {
    // 1. Cargar Logs
    const res = await fetch(url, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const data = await res.json();

    if (data.success) {
      currentAuditLogs = data.logs;
      renderAuditTable(data.logs);

      // Llenar select de usuarios si no está poblado
      const userSelect = document.getElementById('audit-user-filter');
      if (userSelect && data.filtrosDisponibles && data.filtrosDisponibles.usuarios) {
        const currentVal = userSelect.value;
        userSelect.innerHTML = '<option value="Todos">Todos los Usuarios</option>' + 
          data.filtrosDisponibles.usuarios.map(u => `<option value="${u}">${u}</option>`).join('');
        userSelect.value = currentVal;
      }
    }

    // 2. Cargar Métricas de Seguridad
    loadAuditStats();
  } catch (e) {
    console.error('Error cargando bitácora de auditoría:', e);
  }
}

async function loadAuditStats() {
  const token = localStorage.getItem('sellfast_token');
  try {
    const res = await fetch(`${API_BASE}/audit/stats`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const data = await res.json();

    if (data.success && data.stats) {
      const s = data.stats;
      if (document.getElementById('audit-stat-total')) document.getElementById('audit-stat-total').textContent = s.totalEventos.toLocaleString();
      if (document.getElementById('audit-stat-hoy')) document.getElementById('audit-stat-hoy').textContent = s.eventosHoy.toLocaleString();
      if (document.getElementById('audit-stat-fallidos')) document.getElementById('audit-stat-fallidos').textContent = s.loginsFallidos.toLocaleString();
      if (document.getElementById('audit-stat-bloqueos')) document.getElementById('audit-stat-bloqueos').textContent = s.bloqueosHoy.toLocaleString();
    }
  } catch (e) {}
}

function renderAuditTable(logs) {
  const tbody = document.getElementById('audit-table-body');
  if (!tbody) return;

  if (logs.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: var(--text-muted);">No se encontraron eventos con los filtros seleccionados.</td></tr>`;
    return;
  }

  tbody.innerHTML = logs.map(l => {
    let accionColor = 'var(--text-main)';
    let accionBadgeClass = 'chip';

    if (l.accion.includes('Fallido') || l.accion.includes('Bloquead') || l.accion.includes('Eliminaci')) {
      accionColor = 'var(--accent-danger)';
    } else if (l.accion.includes('Exitoso') || l.accion.includes('Apertura') || l.accion.includes('Creaci')) {
      accionColor = 'var(--accent-neon)';
    } else if (l.accion.includes('Venta') || l.accion.includes('Pago')) {
      accionColor = 'var(--accent-primary)';
    }

    return `
      <tr>
        <td style="font-size: 0.8rem; color: var(--text-muted); white-space: nowrap;">${l.fecha}</td>
        <td><strong>${l.usuario}</strong></td>
        <td><span class="role-badge" style="background: rgba(255,255,255,0.08);">${l.modulo}</span></td>
        <td><strong style="color: ${accionColor}; font-size: 0.85rem;">${l.accion}</strong></td>
        <td style="font-size: 0.85rem;">${l.detalles || '-'}</td>
        <td><code style="font-size: 0.75rem; background: rgba(0,0,0,0.3); padding: 0.2rem 0.4rem; border-radius: 4px;">${l.ip}</code></td>
      </tr>
    `;
  }).join('');
}

function filterAuditLogs() {
  const q = document.getElementById('audit-search-input')?.value.toLowerCase().trim() || '';
  if (!q) {
    renderAuditTable(currentAuditLogs);
    return;
  }

  const filtered = currentAuditLogs.filter(l => 
    (l.detalles && l.detalles.toLowerCase().includes(q)) ||
    (l.usuario && l.usuario.toLowerCase().includes(q)) ||
    (l.accion && l.accion.toLowerCase().includes(q)) ||
    (l.ip && l.ip.toLowerCase().includes(q))
  );

  renderAuditTable(filtered);
}

function exportAuditLogsCSV() {
  if (currentAuditLogs.length === 0) {
    alert('No hay registros de auditoría para exportar');
    return;
  }

  const headers = ['ID', 'Fecha', 'Usuario', 'Modulo', 'Accion', 'Detalles', 'IP'];
  const rows = currentAuditLogs.map(l => [
    l.id,
    `"${l.fecha}"`,
    `"${l.usuario}"`,
    `"${l.modulo}"`,
    `"${l.accion}"`,
    `"${(l.detalles || '').replace(/"/g, '""')}"`,
    `"${l.ip}"`
  ]);

  const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
  const encodedUri = encodeURI(csvContent);
  const link = document.createElement('a');
  link.setAttribute('href', encodedUri);
  link.setAttribute('download', `SellFast_Auditoria_${new Date().toISOString().slice(0, 10)}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

async function purgeOldAuditLogs() {
  const dias = prompt('¿Desea purgar los registros de auditoría más antiguos que cuántos días? (Ej. 30):', '30');
  if (!dias || isNaN(dias) || parseInt(dias) < 1) return;

  if (!confirm(`¿Confirma eliminar todos los registros de auditoría anteriores a ${dias} días? Esta acción no se puede deshacer.`)) return;

  const token = localStorage.getItem('sellfast_token');
  try {
    const res = await fetch(`${API_BASE}/audit/limpiar`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({ dias: parseInt(dias) })
    });

    const data = await res.json();
    if (data.success) {
      alert(data.message);
      loadAuditLogs();
    } else {
      alert(data.message);
    }
  } catch (err) {
    alert('Error al purgar los registros de auditoría');
  }
}

// ==========================================
// UTILS MODALS
// ==========================================
function openModal(id) {
  document.getElementById(id)?.classList.add('active');
}

function closeModal(id) {
  document.getElementById(id)?.classList.remove('active');
}

// ==========================================
// DASHBOARD & ANALÍTICA (CHART.JS)
// ==========================================
let dashboardCharts = {
  ventasDias: null,
  metodosPago: null,
  topProductos: null,
  horasPico: null
};

async function loadDashboardStats() {
  const token = localStorage.getItem('sellfast_token');
  const periodoSelect = document.getElementById('dashboard-period-select');
  const periodo = periodoSelect ? periodoSelect.value : '30dias';

  try {
    const res = await fetch(`${API_BASE}/dashboard/stats?periodo=${periodo}`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const data = await res.json();

    if (!data.success) return;

    const { kpi, charts } = data;

    // Actualizar Tarjetas KPI
    if (document.getElementById('kpi-total-ventas')) {
      document.getElementById('kpi-total-ventas').textContent = `${businessConfig.simbolo_moneda}${kpi.total_ventas.toLocaleString()}`;
      document.getElementById('kpi-cant-ventas').textContent = `${kpi.cantidad_transacciones} transacciones completadas`;
      
      document.getElementById('kpi-ganancia-neta').textContent = `${businessConfig.simbolo_moneda}${kpi.ganancia_neta.toLocaleString()}`;
      document.getElementById('kpi-ticket-promedio').textContent = `${businessConfig.simbolo_moneda}${kpi.ticket_promedio.toLocaleString('es-CO', { maximumFractionDigits: 2 })}`;
      
      document.getElementById('kpi-total-egresos').textContent = `${businessConfig.simbolo_moneda}${kpi.total_egresos.toLocaleString()}`;
      document.getElementById('kpi-ingresos-extra').textContent = `+${businessConfig.simbolo_moneda}${kpi.total_ingresos_extra.toLocaleString()} Ingresos extra`;
      
      document.getElementById('kpi-prod-estrella').textContent = kpi.producto_estrella;
      document.getElementById('kpi-cant-prod-estrella').textContent = `${kpi.cantidad_producto_estrella} unidades vendidas`;
    }

    // Renderizar / Actualizar Gráficos Chart.js
    renderDashboardCharts(charts);
  } catch (err) {
    console.error('Error al cargar datos del Dashboard:', err);
  }
}

function renderDashboardCharts(chartsData) {
  if (typeof Chart === 'undefined') return;

  Chart.defaults.color = '#94A3B8';
  Chart.defaults.font.family = "'Inter', system-ui, sans-serif";

  // 1. Gráfico de Tendencia de Ventas (Line)
  const ctxVentas = document.getElementById('chart-ventas-dias')?.getContext('2d');
  if (ctxVentas) {
    if (dashboardCharts.ventasDias) dashboardCharts.ventasDias.destroy();

    const labels = chartsData.ventas_por_dia.map(item => item.dia);
    const dataValues = chartsData.ventas_por_dia.map(item => item.total);

    dashboardCharts.ventasDias = new Chart(ctxVentas, {
      type: 'line',
      data: {
        labels: labels.length ? labels : ['Sin datos'],
        datasets: [{
          label: 'Ventas ($)',
          data: dataValues.length ? dataValues : [0],
          borderColor: '#00D9A6',
          backgroundColor: 'rgba(0, 217, 166, 0.15)',
          borderWidth: 3,
          fill: true,
          tension: 0.4,
          pointRadius: 5,
          pointBackgroundColor: '#00D9A6'
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { color: 'rgba(255,255,255,0.05)' } },
          y: { grid: { color: 'rgba(255,255,255,0.05)' }, beginAtZero: true }
        }
      }
    });
  }

  // 2. Gráfico de Métodos de Pago (Doughnut)
  const ctxMetodos = document.getElementById('chart-metodos-pago')?.getContext('2d');
  if (ctxMetodos) {
    if (dashboardCharts.metodosPago) dashboardCharts.metodosPago.destroy();

    const labels = chartsData.metodos_pago.map(item => item.tipo_pago);
    const dataValues = chartsData.metodos_pago.map(item => item.total);

    const colorsMap = {
      'Efectivo': '#00D9A6',
      'Tarjeta': '#6C63FF',
      'Transferencia': '#FF9F43',
      'MercadoPago': '#009EE3',
      'PayPal': '#003087',
      'Mixto': '#EE5253'
    };
    const bgColors = labels.map(l => colorsMap[l] || '#3498db');

    dashboardCharts.metodosPago = new Chart(ctxMetodos, {
      type: 'doughnut',
      data: {
        labels: labels.length ? labels : ['Sin ventas'],
        datasets: [{
          data: dataValues.length ? dataValues : [1],
          backgroundColor: bgColors,
          borderWidth: 2,
          borderColor: '#1E293B'
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'bottom' }
        }
      }
    });
  }

  // 3. Gráfico Top 5 Productos (Horizontal Bar)
  const ctxTop = document.getElementById('chart-top-productos')?.getContext('2d');
  if (ctxTop) {
    if (dashboardCharts.topProductos) dashboardCharts.topProductos.destroy();

    const labels = chartsData.top_productos.map(item => item.nombre);
    const dataValues = chartsData.top_productos.map(item => item.cantidad_vendida);

    dashboardCharts.topProductos = new Chart(ctxTop, {
      type: 'bar',
      data: {
        labels: labels.length ? labels : ['Sin registros'],
        datasets: [{
          label: 'Unidades Vendidas',
          data: dataValues.length ? dataValues : [0],
          backgroundColor: '#6C63FF',
          borderRadius: 6
        }]
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { color: 'rgba(255,255,255,0.05)' }, beginAtZero: true },
          y: { grid: { display: false } }
        }
      }
    });
  }

  // 4. Gráfico Horas Pico (Bar / Line)
  const ctxHoras = document.getElementById('chart-horas-pico')?.getContext('2d');
  if (ctxHoras) {
    if (dashboardCharts.horasPico) dashboardCharts.horasPico.destroy();

    const labels = chartsData.horas_pico.map(item => item.hora);
    const dataValues = chartsData.horas_pico.map(item => item.total);

    dashboardCharts.horasPico = new Chart(ctxHoras, {
      type: 'bar',
      data: {
        labels,
        datasets: [{
          label: 'Ventas por Hora ($)',
          data: dataValues,
          backgroundColor: 'rgba(255, 159, 67, 0.7)',
          borderColor: '#FF9F43',
          borderWidth: 1,
          borderRadius: 4
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false } },
          y: { grid: { color: 'rgba(255,255,255,0.05)' }, beginAtZero: true }
        }
      }
    });
  }
}

// ==========================================
// CONTROL DE INGRESOS Y EGRESOS (MOVIMIENTOS)
// ==========================================
let currentMovimientosList = [];

async function loadMovimientos() {
  const token = localStorage.getItem('sellfast_token');
  try {
    const res = await fetch(`${API_BASE}/movimientos`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const data = await res.json();
    if (data.success) {
      currentMovimientosList = data.movimientos;
      renderMovimientosTable();
    }
  } catch (e) {
    console.error('Error cargando movimientos:', e);
  }
}

function renderMovimientosTable() {
  const container = document.getElementById('movimientos-table-body');
  if (!container) return;

  if (currentMovimientosList.length === 0) {
    container.innerHTML = `<tr><td colspan="7" style="text-align:center; color: var(--text-muted);">No hay ingresos ni egresos registrados en este turno.</td></tr>`;
    return;
  }

  container.innerHTML = currentMovimientosList.map(m => `
    <tr>
      <td><span class="${m.tipo === 'Ingreso' ? 'badge-ingreso' : 'badge-egreso'}">${m.tipo}</span></td>
      <td><strong>${m.categoria}</strong></td>
      <td>${m.concepto}</td>
      <td style="font-weight: 700; color: ${m.tipo === 'Ingreso' ? 'var(--accent-neon)' : 'var(--accent-danger)'};">
        ${m.tipo === 'Ingreso' ? '+' : '-'}${businessConfig.simbolo_moneda}${m.monto.toLocaleString()}
      </td>
      <td style="font-size: 0.85rem; color: var(--text-muted);">${m.usuario_nombre || 'Sistema'}</td>
      <td style="font-size: 0.8rem; color: var(--text-muted);">${m.fecha}</td>
      ${currentUser.rol === 'Administrador' ? `
        <td>
          <button class="btn btn-secondary" style="padding: 0.2rem 0.5rem; font-size: 0.75rem; color: var(--accent-danger);" onclick="deleteMovimiento(${m.id})">
            <i class="fa-solid fa-trash"></i>
          </button>
        </td>
      ` : ''}
    </tr>
  `).join('');
}

function openMovimientoModal(tipo = 'Egreso') {
  setMovimientoTipo(tipo);
  document.getElementById('mov-monto').value = '';
  document.getElementById('mov-concepto').value = '';
  document.getElementById('mov-comprobante').value = '';
  openModal('movimiento-modal');
}

function setMovimientoTipo(tipo) {
  document.getElementById('mov-tipo').value = tipo;
  const btnEgreso = document.getElementById('btn-tipo-egreso');
  const btnIngreso = document.getElementById('btn-tipo-ingreso');

  if (tipo === 'Egreso') {
    btnEgreso.className = 'btn btn-primary';
    btnEgreso.style.background = 'var(--accent-danger)';
    btnIngreso.className = 'btn btn-secondary';
    btnIngreso.style.background = '';
  } else {
    btnIngreso.className = 'btn btn-primary';
    btnIngreso.style.background = 'var(--accent-neon)';
    btnIngreso.style.color = 'var(--text-dark)';
    btnEgreso.className = 'btn btn-secondary';
    btnEgreso.style.background = '';
  }
}

async function saveMovimiento(e) {
  e.preventDefault();
  const token = localStorage.getItem('sellfast_token');
  const tipo = document.getElementById('mov-tipo').value;
  const categoria = document.getElementById('mov-categoria').value;
  const monto = document.getElementById('mov-monto').value;
  const concepto = document.getElementById('mov-concepto').value;
  const comprobante = document.getElementById('mov-comprobante').value;

  try {
    const res = await fetch(`${API_BASE}/movimientos`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({ tipo, categoria, monto, concepto, comprobante })
    });

    const data = await res.json();
    if (data.success) {
      closeModal('movimiento-modal');
      renderCajaView();
      if (document.getElementById('dashboard-view').style.display !== 'none') {
        loadDashboardStats();
      }
    } else {
      alert(data.message);
    }
  } catch (err) {
    alert('Error guardando el movimiento de caja');
  }
}

async function deleteMovimiento(id) {
  if (!confirm('¿Desea eliminar este movimiento de caja?')) return;
  const token = localStorage.getItem('sellfast_token');

  try {
    const res = await fetch(`${API_BASE}/movimientos/${id}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const data = await res.json();
    if (data.success) {
      renderCajaView();
    } else {
      alert(data.message);
    }
  } catch (err) {
    alert('Error eliminando movimiento');
  }
}

// ==========================================
// PASARELAS DE PAGO DIGITAL (MERCADOPAGO / PAYPAL)
// ==========================================
let currentPasarelaData = null;

async function togglePaymentMethodOptions(method) {
  if (method === 'MercadoPago' || method === 'PayPal') {
    const subtotal = cart.reduce((sum, item) => sum + (item.precio * item.cantidad), 0);
    await generatePasarelaLink(method, subtotal);
  }
}

async function generatePasarelaLink(plataforma, monto) {
  const token = localStorage.getItem('sellfast_token');
  const refCode = `POS-${Date.now().toString().slice(-6)}`;

  try {
    const res = await fetch(`${API_BASE}/pasarelas/crear-link`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({
        plataforma: plataforma.toLowerCase(),
        monto: monto,
        referencia: refCode,
        descripcion: `Compra POS - ${cart.length} productos`
      })
    });

    const data = await res.json();

    if (data.success) {
      currentPasarelaData = data;

      document.getElementById('pasarela-modal-title').innerHTML = `
        <i class="fa-solid fa-qrcode"></i> Cobro por Link (${data.pasarela_nombre})
      `;
      document.getElementById('pasarela-modal-monto').textContent = data.valor_formateado;
      document.getElementById('pasarela-modal-ref').textContent = `Ref: ${data.referencia}`;
      document.getElementById('pasarela-qr-img').src = data.qr_code_url;
      document.getElementById('pasarela-link-input').value = data.checkout_url;
      document.getElementById('pasarela-wa-btn').href = data.whatsapp_url;
      document.getElementById('pasarela-open-btn').href = data.checkout_url;

      closeModal('payment-modal');
      openModal('pasarela-modal');
    } else {
      alert(data.message);
    }
  } catch (err) {
    alert('Error generando enlace de pago digital');
  }
}

function copyPasarelaLink() {
  const input = document.getElementById('pasarela-link-input');
  if (input && input.value) {
    navigator.clipboard.writeText(input.value);
    alert('Enlace de pago copiado al portapapeles! 📋');
  }
}

async function confirmPasarelaPayment() {
  closeModal('pasarela-modal');
  const token = localStorage.getItem('sellfast_token');
  const tipoPago = currentPasarelaData ? (currentPasarelaData.plataforma === 'paypal' ? 'PayPal' : 'MercadoPago') : 'MercadoPago';

  try {
    const res = await fetch(`${API_BASE}/transacciones`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({
        tipo_pago: tipoPago,
        items: cart,
        link_pago: currentPasarelaData ? currentPasarelaData.checkout_url : '',
        pasarela_pago: tipoPago
      })
    });

    const data = await res.json();

    if (data.success) {
      document.getElementById('receipt-tx-number').textContent = data.numero_transaccion;
      renderReceiptTicket({
        numero_transaccion: data.numero_transaccion,
        tipo_pago: tipoPago,
        total: data.total,
        subtotal: data.subtotal,
        impuesto: data.impuesto,
        items: [...cart]
      });

      const mensajeWA = encodeURIComponent(
        `*${businessConfig.nombre_negocio || 'SellFast POS'} - Comprobante de Compra*\n` +
        `🧾 Transacción: ${data.numero_transaccion}\n` +
        `💳 Método de Pago: ${tipoPago} (Link/QR)\n` +
        `💰 Total Pagado: ${businessConfig.simbolo_moneda}${data.total.toLocaleString()}\n\n` +
        `${businessConfig.pie_ticket || '¡Gracias por su compra!'}`
      );
      document.getElementById('whatsapp-share-btn').href = `https://wa.me/?text=${mensajeWA}`;

      openModal('receipt-modal');

      clearCart();
      await loadProducts();
      currentPasarelaData = null;
    } else {
      alert(`Error al procesar la venta: ${data.message}`);
    }
  } catch (err) {
    alert('Error al procesar el pago digital');
  }
}

// ==========================================
// CONTROL & CONFIGURACIÓN DE PASARELAS (ADMIN)
// ==========================================
let currentPasarelasSettings = [];

async function loadPasarelasConfig() {
  const token = localStorage.getItem('sellfast_token');
  try {
    const res = await fetch(`${API_BASE}/pasarelas/config`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const data = await res.json();

    if (data.success && data.pasarelas) {
      currentPasarelasSettings = data.pasarelas;

      // 1. MercadoPago
      const mp = data.pasarelas.find(p => p.codigo === 'mercadopago');
      if (mp) {
        document.getElementById('mp-activo').checked = Boolean(mp.activo);
        document.getElementById('mp-sandbox').value = mp.modo_sandbox ? '1' : '0';
        document.getElementById('mp-access-token').value = mp.access_token || '';
        document.getElementById('mp-public-key').value = mp.public_key || '';
      }

      // 2. PayPal
      const pp = data.pasarelas.find(p => p.codigo === 'paypal');
      if (pp) {
        document.getElementById('pp-activo').checked = Boolean(pp.activo);
        document.getElementById('pp-sandbox').value = pp.modo_sandbox ? '1' : '0';
        document.getElementById('pp-alias').value = pp.cuenta_o_alias || '';
        document.getElementById('pp-client-id').value = pp.client_id || '';
      }

      // 3. Transferencias
      const tf = data.pasarelas.find(p => p.codigo === 'transferencia');
      if (tf) {
        document.getElementById('tf-activo').checked = Boolean(tf.activo);
        document.getElementById('tf-cuenta').value = tf.cuenta_o_alias || '';
        document.getElementById('tf-instrucciones').value = tf.instrucciones || '';
      }
    }
  } catch (e) {
    console.error('Error cargando configuración de pasarelas:', e);
  }
}

async function savePasarelaConfig(codigo, e) {
  e.preventDefault();
  const token = localStorage.getItem('sellfast_token');
  let payload = {};

  if (codigo === 'mercadopago') {
    payload = {
      activo: document.getElementById('mp-activo').checked ? 1 : 0,
      modo_sandbox: parseInt(document.getElementById('mp-sandbox').value),
      access_token: document.getElementById('mp-access-token').value,
      public_key: document.getElementById('mp-public-key').value
    };
  } else if (codigo === 'paypal') {
    payload = {
      activo: document.getElementById('pp-activo').checked ? 1 : 0,
      modo_sandbox: parseInt(document.getElementById('pp-sandbox').value),
      cuenta_o_alias: document.getElementById('pp-alias').value,
      client_id: document.getElementById('pp-client-id').value
    };
  } else if (codigo === 'transferencia') {
    payload = {
      activo: document.getElementById('tf-activo').checked ? 1 : 0,
      cuenta_o_alias: document.getElementById('tf-cuenta').value,
      instrucciones: document.getElementById('tf-instrucciones').value
    };
  }

  try {
    const res = await fetch(`${API_BASE}/pasarelas/config/${codigo}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify(payload)
    });

    const data = await res.json();
    if (data.success) {
      alert(`Configuración guardada correctamente! ✅`);
      loadPasarelasConfig();
    } else {
      alert(data.message);
    }
  } catch (err) {
    alert('Error al guardar la configuración de la pasarela');
  }
}

function testPasarelaLink(codigo) {
  generatePasarelaLink(codigo, 50000);
}

// ==========================================
// MÓDULO DE PERSONALIZACIÓN VISUAL Y TICKETS
// ==========================================
function applyBrandIdentity(cfg) {
  if (!cfg) return;

  // 1. Aplicar Títulos y Eslogan en Sidebar
  const nameEl = document.getElementById('sidebar-brand-name');
  if (nameEl) nameEl.textContent = cfg.nombre_negocio || 'SellFast POS';

  const esloganEl = document.getElementById('sidebar-brand-eslogan');
  if (esloganEl) esloganEl.textContent = cfg.eslogan || 'v2.0 Web Edition';

  // 2. Aplicar Logotipo en Sidebar
  const logoImg = document.getElementById('sidebar-brand-logo-img');
  const logoIcon = document.getElementById('sidebar-brand-logo-icon');

  if (cfg.logo_url && logoImg && logoIcon) {
    logoImg.src = cfg.logo_url;
    logoImg.style.display = 'block';
    logoIcon.style.display = 'none';
  } else if (logoImg && logoIcon) {
    logoImg.style.display = 'none';
    logoIcon.style.display = 'block';
  }

  // 3. Aplicar Colores al :root
  applyThemeColors(cfg.color_primario, cfg.color_secundario, cfg.color_fondo);
}

function applyThemeColors(primario, secundario, fondo) {
  const root = document.documentElement;
  if (primario) root.style.setProperty('--accent-primary', primario);
  if (secundario) root.style.setProperty('--accent-neon', secundario);
  if (fondo) root.style.setProperty('--bg-main', fondo);
}

function applyThemePreset(primario, secundario, fondo) {
  document.getElementById('cfg-color-primario').value = primario;
  document.getElementById('cfg-color-primario-hex').value = primario;
  document.getElementById('cfg-color-secundario').value = secundario;
  document.getElementById('cfg-color-secundario-hex').value = secundario;

  applyThemeColors(primario, secundario, fondo);
  updateLiveTicketPreview();
}

function updateLiveThemeColors() {
  const p = document.getElementById('cfg-color-primario').value;
  const s = document.getElementById('cfg-color-secundario').value;
  document.getElementById('cfg-color-primario-hex').value = p;
  document.getElementById('cfg-color-secundario-hex').value = s;
  applyThemeColors(p, s);
}

function syncColorInput(targetId, hex) {
  if (/^#[0-9A-F]{6}$/i.test(hex)) {
    document.getElementById(targetId).value = hex;
    updateLiveThemeColors();
  }
}

function handleLogoUpload(event) {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = function(e) {
    const dataUrl = e.target.result;
    document.getElementById('cfg-logo-url').value = dataUrl;
    updateLiveTicketPreview();
  };
  reader.readAsDataURL(file);
}

function updateLiveTicketPreview() {
  const nombre = document.getElementById('cfg-nombre-negocio')?.value || businessConfig.nombre_negocio || 'SELLFAST POS';
  const eslogan = document.getElementById('cfg-eslogan')?.value || businessConfig.eslogan || '';
  const nit = document.getElementById('cfg-nit')?.value || businessConfig.nit || '';
  const tel = document.getElementById('cfg-telefono')?.value || businessConfig.telefono || '';
  const dir = document.getElementById('cfg-direccion')?.value || businessConfig.direccion || '';
  const pie = document.getElementById('cfg-pie-ticket')?.value || businessConfig.pie_ticket || '¡Gracias por su compra!';
  const logoUrl = document.getElementById('cfg-logo-url')?.value || businessConfig.logo_url;
  const mostrarLogo = document.getElementById('cfg-mostrar-logo-ticket')?.checked;

  const titleEl = document.getElementById('preview-ticket-title');
  if (titleEl) titleEl.textContent = nombre.toUpperCase();

  const esloganEl = document.getElementById('preview-ticket-eslogan');
  if (esloganEl) esloganEl.textContent = eslogan;

  const nitEl = document.getElementById('preview-ticket-nit');
  if (nitEl) nitEl.textContent = nit ? `NIT: ${nit}` : '';

  const dirEl = document.getElementById('preview-ticket-dir');
  if (dirEl) dirEl.textContent = dir;

  const telEl = document.getElementById('preview-ticket-tel');
  if (telEl) telEl.textContent = tel ? `Tel: ${tel}` : '';

  const pieEl = document.getElementById('preview-ticket-pie');
  if (pieEl) pieEl.textContent = pie;

  const logoImg = document.getElementById('preview-ticket-logo');
  const logoContainer = document.getElementById('ticket-logo-container');
  if (logoImg && logoContainer) {
    if (mostrarLogo && logoUrl) {
      logoImg.src = logoUrl;
      logoContainer.style.display = 'block';
    } else {
      logoContainer.style.display = 'none';
    }
  }
}

function loadPersonalizacionView() {
  const cfg = businessConfig;
  if (!cfg) return;

  document.getElementById('cfg-nombre-negocio').value = cfg.nombre_negocio || 'SellFast POS';
  document.getElementById('cfg-eslogan').value = cfg.eslogan || '';
  document.getElementById('cfg-nit').value = cfg.nit || '';
  document.getElementById('cfg-telefono').value = cfg.telefono || '';
  document.getElementById('cfg-direccion').value = cfg.direccion || '';
  document.getElementById('cfg-logo-url').value = cfg.logo_url || '';
  document.getElementById('cfg-pie-ticket').value = cfg.pie_ticket || '¡Gracias por su compra! Vuelva pronto.';
  document.getElementById('cfg-mostrar-logo-ticket').checked = cfg.mostrar_logo_ticket !== 0;

  const primario = cfg.color_primario || '#6C63FF';
  const secundario = cfg.color_secundario || '#00D9A6';

  document.getElementById('cfg-color-primario').value = primario;
  document.getElementById('cfg-color-primario-hex').value = primario;
  document.getElementById('cfg-color-secundario').value = secundario;
  document.getElementById('cfg-color-secundario-hex').value = secundario;

  updateLiveTicketPreview();
}

async function savePersonalizacion(e) {
  e.preventDefault();
  const token = localStorage.getItem('sellfast_token');

  const payload = {
    nombre_negocio: document.getElementById('cfg-nombre-negocio').value,
    eslogan: document.getElementById('cfg-eslogan').value,
    nit: document.getElementById('cfg-nit').value,
    telefono: document.getElementById('cfg-telefono').value,
    direccion: document.getElementById('cfg-direccion').value,
    logo_url: document.getElementById('cfg-logo-url').value,
    color_primario: document.getElementById('cfg-color-primario').value,
    color_secundario: document.getElementById('cfg-color-secundario').value,
    pie_ticket: document.getElementById('cfg-pie-ticket').value,
    mostrar_logo_ticket: document.getElementById('cfg-mostrar-logo-ticket').checked ? 1 : 0,
    moneda: businessConfig.moneda || 'COP',
    simbolo_moneda: businessConfig.simbolo_moneda || '$',
    iva: businessConfig.iva || 0,
    iva_incluido: businessConfig.iva_incluido || 1,
    mesas_habilitadas: businessConfig.mesas_habilitadas || 1,
    comandas_habilitadas: businessConfig.comandas_habilitadas || 1,
    fichos_habilitados: businessConfig.fichos_habilitados || 1,
    tema_oscuro: businessConfig.tema_oscuro || 1
  };

  try {
    const res = await fetch(`${API_BASE}/configuracion`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify(payload)
    });

    const data = await res.json();
    if (data.success) {
      businessConfig = { ...businessConfig, ...payload };
      applyBrandIdentity(businessConfig);
      alert('¡Personalización y marca guardadas con éxito! 🎨✨');
    } else {
      alert(data.message);
    }
  } catch (err) {
    alert('Error al guardar la personalización');
  }
}

function renderReceiptTicket(txData) {
  const container = document.getElementById('sale-digital-ticket');
  if (!container) return;

  const cfg = businessConfig;
  const now = new Date();
  const fechaStr = `${now.toLocaleDateString()} ${now.toLocaleTimeString()}`;

  const showLogo = cfg.mostrar_logo_ticket !== 0 && cfg.logo_url;
  const logoHtml = showLogo 
    ? `<div style="text-align: center;"><img src="${cfg.logo_url}" class="ticket-header-logo" alt="Logo"></div>` 
    : '';

  const itemsHtml = (txData.items || []).map(it => `
    <tr>
      <td class="qty">${it.cantidad}</td>
      <td>${it.nombre}</td>
      <td class="price">${cfg.simbolo_moneda}${(it.precio * it.cantidad).toLocaleString()}</td>
    </tr>
  `).join('');

  container.innerHTML = `
    ${logoHtml}
    <div style="text-align: center;">
      <strong style="font-size: 1.05rem; text-transform: uppercase;">${cfg.nombre_negocio || 'SELLFAST POS'}</strong>
      ${cfg.eslogan ? `<div style="font-size: 0.75rem;">${cfg.eslogan}</div>` : ''}
      ${cfg.nit ? `<div style="font-size: 0.75rem;">NIT: ${cfg.nit}</div>` : ''}
      ${cfg.direccion ? `<div style="font-size: 0.75rem;">${cfg.direccion}</div>` : ''}
      ${cfg.telefono ? `<div style="font-size: 0.75rem;">Tel: ${cfg.telefono}</div>` : ''}
    </div>

    <div class="ticket-divider"></div>

    <div style="display: flex; justify-content: space-between; font-size: 0.75rem;">
      <span>Factura: <strong>${txData.numero_transaccion}</strong></span>
      <span>Cajero: <strong>${currentUser.nombre_usuario || 'Admin'}</strong></span>
    </div>
    <div style="font-size: 0.75rem; color: #4b5563;">Fecha: ${fechaStr}</div>

    <div class="ticket-divider"></div>

    <table class="ticket-table">
      <thead>
        <tr>
          <th>Cant</th>
          <th>Descripción</th>
          <th style="text-align: right;">Total</th>
        </tr>
      </thead>
      <tbody>
        ${itemsHtml}
      </tbody>
    </table>

    <div class="ticket-divider"></div>

    <div style="display: flex; justify-content: space-between; font-size: 0.8rem;">
      <span>Subtotal:</span>
      <span>${cfg.simbolo_moneda}${(txData.subtotal || txData.total).toLocaleString()}</span>
    </div>
    ${txData.impuesto > 0 ? `
      <div style="display: flex; justify-content: space-between; font-size: 0.8rem;">
        <span>IVA (${cfg.iva}%):</span>
        <span>${cfg.simbolo_moneda}${txData.impuesto.toLocaleString()}</span>
      </div>
    ` : ''}
    <div style="display: flex; justify-content: space-between; font-weight: 700; font-size: 1.05rem; margin-top: 0.2rem;">
      <span>TOTAL:</span>
      <span>${cfg.simbolo_moneda}${txData.total.toLocaleString()}</span>
    </div>
    <div style="font-size: 0.75rem; color: #4b5563; margin-top: 0.2rem;">
      Método de Pago: <strong>${txData.tipo_pago}</strong>
    </div>

    <div class="ticket-divider"></div>

    <div style="text-align: center; margin: 0.4rem 0;">
      <img src="https://api.qrserver.com/v1/create-qr-code/?size=90x90&data=${encodeURIComponent(txData.numero_transaccion)}" alt="QR" style="width: 75px; height: 75px; display: inline-block;">
      <div style="font-size: 0.65rem; color: #6b7280; margin-top: 0.2rem;">Comprobante Digital Verificado</div>
    </div>

    <div class="ticket-divider"></div>

    <div style="text-align: center; font-size: 0.75rem; font-style: italic;">
      ${cfg.pie_ticket || '¡Gracias por su compra! Vuelva pronto.'}
    </div>
  `;
}

function printSampleTicket() {
  const printWindow = window.open('', '_blank');
  const ticketContent = document.getElementById('thermal-ticket-box').innerHTML;
  printWindow.document.write(`
    <html>
      <head>
        <title>Ticket de Venta</title>
        <style>
          body { font-family: 'Courier New', Courier, monospace; font-size: 12px; margin: 0; padding: 10px; width: 280px; }
          .ticket-header-logo { max-height: 50px; max-width: 130px; display: block; margin: 0 auto 5px auto; }
          .ticket-divider { border-top: 1px dashed #000; margin: 8px 0; }
          .ticket-table { width: 100%; border-collapse: collapse; font-size: 11px; }
          .ticket-table th, .ticket-table td { padding: 2px 0; }
          .ticket-table th { text-align: left; border-bottom: 1px solid #000; }
          .ticket-table td.qty { width: 20px; }
          .ticket-table td.price { text-align: right; }
        </style>
      </head>
      <body>
        ${ticketContent}
        <script>window.onload = function() { window.print(); window.close(); }<\/script>
      </body>
    </html>
  `);
  printWindow.document.close();
}

function printCurrentSaleTicket() {
  const printWindow = window.open('', '_blank');
  const ticketContent = document.getElementById('sale-digital-ticket').innerHTML;
  printWindow.document.write(`
    <html>
      <head>
        <title>Ticket de Compra</title>
        <style>
          body { font-family: 'Courier New', Courier, monospace; font-size: 12px; margin: 0; padding: 10px; width: 280px; }
          .ticket-header-logo { max-height: 50px; max-width: 130px; display: block; margin: 0 auto 5px auto; }
          .ticket-divider { border-top: 1px dashed #000; margin: 8px 0; }
          .ticket-table { width: 100%; border-collapse: collapse; font-size: 11px; }
          .ticket-table th, .ticket-table td { padding: 2px 0; }
          .ticket-table th { text-align: left; border-bottom: 1px solid #000; }
          .ticket-table td.qty { width: 20px; }
          .ticket-table td.price { text-align: right; }
        </style>
      </head>
      <body>
        ${ticketContent}
        <script>window.onload = function() { window.print(); window.close(); }<\/script>
      </body>
    </html>
  `);
  printWindow.document.close();
}

// ==========================================
// PANTALLA DE COCINA (KDS MONITOR EN VIVO)
// ==========================================
let currentCocinaOrders = [];
let kdsActiveFilter = 'Todos';
let kdsAutoRefreshInterval = null;

async function loadCocinaOrders() {
  const token = localStorage.getItem('sellfast_token');
  try {
    const res = await fetch(`${API_BASE}/transacciones/cocina`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const data = await res.json();

    if (data.success && data.comandas) {
      currentCocinaOrders = data.comandas;
      updateKdsCounters();
      renderKdsOrders();
    }
  } catch (e) {
    console.error('Error cargando comandas de cocina:', e);
  }

  // Configurar auto-refresco de 10s si está activo
  if (!kdsAutoRefreshInterval) {
    kdsAutoRefreshInterval = setInterval(() => {
      const isAuto = document.getElementById('kds-auto-refresh')?.checked;
      const currentActiveView = document.querySelector('.nav-item.active')?.getAttribute('data-target');
      if (isAuto && currentActiveView === 'cocina-view') {
        loadCocinaOrders();
      }
    }, 10000);
  }
}

function updateKdsCounters() {
  const pendientes = currentCocinaOrders.filter(o => !o.estado_cocina || o.estado_cocina === 'Pendiente').length;
  const preparacion = currentCocinaOrders.filter(o => o.estado_cocina === 'En Preparación').length;
  const listos = currentCocinaOrders.filter(o => o.estado_cocina === 'Listo para Servir').length;

  if (document.getElementById('kds-count-todos')) document.getElementById('kds-count-todos').textContent = currentCocinaOrders.length;
  if (document.getElementById('kds-count-pendiente')) document.getElementById('kds-count-pendiente').textContent = pendientes;
  if (document.getElementById('kds-count-preparacion')) document.getElementById('kds-count-preparacion').textContent = preparacion;
  if (document.getElementById('kds-count-listo')) document.getElementById('kds-count-listo').textContent = listos;
}

function filterKdsStatus(status) {
  kdsActiveFilter = status;
  document.querySelectorAll('#cocina-view .chip').forEach(c => c.classList.remove('active'));

  if (status === 'Todos') document.getElementById('kds-filter-todos')?.classList.add('active');
  if (status === 'Pendiente') document.getElementById('kds-filter-pendiente')?.classList.add('active');
  if (status === 'En Preparación') document.getElementById('kds-filter-preparacion')?.classList.add('active');
  if (status === 'Listo para Servir') document.getElementById('kds-filter-listo')?.classList.add('active');

  renderKdsOrders();
}

function renderKdsOrders() {
  const grid = document.getElementById('cocina-orders-grid');
  if (!grid) return;

  let filtered = currentCocinaOrders;
  if (kdsActiveFilter !== 'Todos') {
    filtered = currentCocinaOrders.filter(o => (o.estado_cocina || 'Pendiente') === kdsActiveFilter);
  }

  if (filtered.length === 0) {
    grid.innerHTML = `
      <div style="grid-column: 1/-1; text-align: center; color: var(--text-muted); padding: 3rem; background: var(--bg-card); border-radius: var(--radius-md); border: 1px dashed var(--border-color);">
        <i class="fa-solid fa-circle-check" style="font-size: 2.5rem; color: var(--accent-neon); margin-bottom: 0.8rem;"></i>
        <h4>¡No hay comandas pendientes en este momento!</h4>
        <span style="font-size: 0.85rem;">Las nuevas ventas del POS aparecerán aquí de forma automática</span>
      </div>
    `;
    return;
  }

  grid.innerHTML = filtered.map(order => {
    const estado = order.estado_cocina || 'Pendiente';
    let cardClass = 'Atendiendo';
    let statusBadgeColor = 'var(--accent-danger)';
    let nextStatus = 'En Preparación';
    let nextStatusBtn = `<button class="btn btn-primary" style="width: 100%; margin-top: 0.8rem; background: var(--accent-warning); color: var(--text-dark);" onclick="updateKdsOrderStatus(${order.id}, 'En Preparación')"><i class="fa-solid fa-fire"></i> Iniciar Preparación</button>`;

    if (estado === 'En Preparación') {
      cardClass = 'Ocupada';
      statusBadgeColor = 'var(--accent-warning)';
      nextStatusBtn = `<button class="btn btn-primary" style="width: 100%; margin-top: 0.8rem; background: var(--accent-neon); color: var(--text-dark);" onclick="updateKdsOrderStatus(${order.id}, 'Listo para Servir')"><i class="fa-solid fa-bell"></i> Marcar Listo para Servir</button>`;
    } else if (estado === 'Listo para Servir') {
      cardClass = 'Libre';
      statusBadgeColor = 'var(--accent-neon)';
      nextStatusBtn = `<button class="btn btn-secondary" style="width: 100%; margin-top: 0.8rem; color: var(--accent-neon); border-color: var(--accent-neon);" onclick="updateKdsOrderStatus(${order.id}, 'Entregado')"><i class="fa-solid fa-circle-check"></i> Despachar / Entregado</button>`;
    }

    const itemsListHtml = (order.items || []).map(it => `
      <div style="display: flex; justify-content: space-between; align-items: center; padding: 0.35rem 0; border-bottom: 1px dashed rgba(255,255,255,0.08);">
        <div>
          <strong style="font-size: 0.95rem; color: var(--accent-neon);">${it.cantidad}x</strong> 
          <span style="font-size: 0.9rem; font-weight: 600;">${it.producto_nombre}</span>
          ${it.descripcion ? `<div style="font-size: 0.75rem; color: var(--text-muted); padding-left: 1.5rem;">${it.descripcion}</div>` : ''}
        </div>
      </div>
    `).join('');

    return `
      <div class="mesa-card ${cardClass}" style="text-align: left; padding: 1.25rem; display: flex; flex-direction: column; justify-content: space-between;">
        <div>
          <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 0.75rem;">
            <div>
              <span class="role-badge ${order.mesa_numero ? 'Mesero' : 'Cajero'}" style="font-size: 0.8rem;">
                ${order.mesa_numero ? `Mesa #${order.mesa_numero}` : 'Para Llevar / Mostrador'}
              </span>
              <div style="font-size: 0.75rem; color: var(--text-muted); font-family: monospace; margin-top: 0.2rem;">${order.numero_transaccion}</div>
            </div>
            <span style="font-size: 0.75rem; font-weight: 700; color: ${statusBadgeColor}; background: rgba(0,0,0,0.3); padding: 0.2rem 0.5rem; border-radius: 4px;">
              ${estado}
            </span>
          </div>

          <div style="margin-bottom: 1rem;">
            ${itemsListHtml}
          </div>
        </div>

        <div>
          <div style="font-size: 0.75rem; color: var(--text-muted); display: flex; justify-content: space-between; margin-top: 0.5rem;">
            <span><i class="fa-solid fa-user"></i> ${order.atendido_por || 'Cajero'}</span>
            <span><i class="fa-solid fa-clock"></i> ${order.fecha ? order.fecha.slice(11, 16) : ''}</span>
          </div>
          ${nextStatusBtn}
        </div>
      </div>
    `;
  }).join('');
}

async function updateKdsOrderStatus(transaccionId, newStatus) {
  const token = localStorage.getItem('sellfast_token');
  try {
    const res = await fetch(`${API_BASE}/transacciones/${transaccionId}/estado-cocina`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({ estado_cocina: newStatus })
    });

    const data = await res.json();
    if (data.success) {
      loadCocinaOrders();
    } else {
      alert(data.message);
    }
  } catch (e) {
    alert('Error al actualizar estado de comanda');
  }
}




