const express = require('express');
const db = require('../config/database');
const { authenticateToken, requireRoles } = require('../middleware/auth');

const router = express.Router();

/**
 * GET /api/dashboard/stats
 * Obtener métricas KPI y datos para gráficos del Administrador
 * Parámetro querystring: periodo = 'hoy' | '7dias' | '30dias' | 'todo'
 */
router.get('/stats', authenticateToken, requireRoles('Administrador', 'Supervisor'), (req, res) => {
  const { periodo = '30dias' } = req.query;

  let fechaFiltro = '';
  if (periodo === 'hoy') {
    fechaFiltro = "AND strftime('%Y-%m-%d', fecha) = strftime('%Y-%m-%d', 'now', 'localtime')";
  } else if (periodo === '7dias') {
    fechaFiltro = "AND fecha >= datetime('now', '-7 days', 'localtime')";
  } else if (periodo === '30dias') {
    fechaFiltro = "AND fecha >= datetime('now', '-30 days', 'localtime')";
  }

  try {
    // 1. Resumen KPI General
    const kpiVentas = db.prepare(`
      SELECT 
        COALESCE(SUM(total), 0) as total_ventas,
        COALESCE(SUM(subtotal), 0) as total_subtotal,
        COALESCE(SUM(impuesto), 0) as total_impuestos,
        COALESCE(SUM(descuento), 0) as total_descuentos,
        COUNT(id) as cantidad_transacciones
      FROM transacciones
      WHERE estado = 'Completada' ${fechaFiltro}
    `).get();

    const kpiMovimientos = db.prepare(`
      SELECT 
        COALESCE(SUM(CASE WHEN tipo = 'Ingreso' THEN monto ELSE 0 END), 0) as total_ingresos_extra,
        COALESCE(SUM(CASE WHEN tipo = 'Egreso' THEN monto ELSE 0 END), 0) as total_egresos
      FROM movimientos_caja
      WHERE 1=1 ${fechaFiltro}
    `).get();

    const ticketPromedio = kpiVentas.cantidad_transacciones > 0 
      ? (kpiVentas.total_ventas / kpiVentas.cantidad_transacciones) 
      : 0;

    const gananciaNeta = (kpiVentas.total_ventas + kpiMovimientos.total_ingresos_extra) - kpiMovimientos.total_egresos;

    // Producto Estrella
    const prodEstrella = db.prepare(`
      SELECT p.nombre, SUM(d.cantidad) as total_vendido
      FROM detalle_transaccion d
      JOIN transacciones t ON d.transaccion_id = t.id
      JOIN productos p ON d.producto_id = p.id
      WHERE t.estado = 'Completada' ${fechaFiltro.replace(/fecha/g, 't.fecha')}
      GROUP BY p.id
      ORDER BY total_vendido DESC
      LIMIT 1
    `).get() || { nombre: 'N/A', total_vendido: 0 };

    // 2. Gráfico: Ventas Históricas por Día (Últimos 14 días por defecto o según filtro)
    const ventasPorDia = db.prepare(`
      SELECT 
        strftime('%Y-%m-%d', fecha) as dia,
        COALESCE(SUM(total), 0) as total,
        COUNT(id) as transacciones
      FROM transacciones
      WHERE estado = 'Completada' ${fechaFiltro}
      GROUP BY strftime('%Y-%m-%d', fecha)
      ORDER BY dia ASC
    `).all();

    // 3. Gráfico: Distribución por Métodos de Pago
    const metodosPago = db.prepare(`
      SELECT 
        tipo_pago,
        COALESCE(SUM(total), 0) as total,
        COUNT(id) as cantidad
      FROM transacciones
      WHERE estado = 'Completada' ${fechaFiltro}
      GROUP BY tipo_pago
      ORDER BY total DESC
    `).all();

    // 4. Gráfico: Top 5 Productos más Vendidos
    const topProductos = db.prepare(`
      SELECT 
        p.nombre,
        p.categoria,
        SUM(d.cantidad) as cantidad_vendida,
        SUM(d.subtotal) as total_generado
      FROM detalle_transaccion d
      JOIN transacciones t ON d.transaccion_id = t.id
      JOIN productos p ON d.producto_id = p.id
      WHERE t.estado = 'Completada' ${fechaFiltro.replace(/fecha/g, 't.fecha')}
      GROUP BY p.id
      ORDER BY cantidad_vendida DESC
      LIMIT 5
    `).all();

    // 5. Gráfico: Horas Pico (Distribución por Hora 00-23)
    const horasRaw = db.prepare(`
      SELECT 
        CAST(strftime('%H', fecha) AS INTEGER) as hora,
        COALESCE(SUM(total), 0) as total,
        COUNT(id) as transacciones
      FROM transacciones
      WHERE estado = 'Completada' ${fechaFiltro}
      GROUP BY hora
      ORDER BY hora ASC
    `).all();

    const horasPicoMap = Array.from({ length: 24 }, (_, h) => {
      const match = horasRaw.find(item => item.hora === h);
      return {
        hora: `${h.toString().padStart(2, '0')}:00`,
        total: match ? match.total : 0,
        transacciones: match ? match.transacciones : 0
      };
    });

    res.json({
      success: true,
      periodo,
      kpi: {
        total_ventas: kpiVentas.total_ventas,
        cantidad_transacciones: kpiVentas.cantidad_transacciones,
        ticket_promedio: ticketPromedio,
        total_ingresos_extra: kpiMovimientos.total_ingresos_extra,
        total_egresos: kpiMovimientos.total_egresos,
        ganancia_neta: gananciaNeta,
        producto_estrella: prodEstrella.nombre,
        cantidad_producto_estrella: prodEstrella.total_vendido
      },
      charts: {
        ventas_por_dia: ventasPorDia,
        metodos_pago: metodosPago,
        top_productos: topProductos,
        horas_pico: horasPicoMap
      }
    });

  } catch (err) {
    console.error('Error al generar estadísticas del Dashboard:', err);
    res.status(500).json({ success: false, message: 'Error al obtener datos del dashboard' });
  }
});

module.exports = router;
