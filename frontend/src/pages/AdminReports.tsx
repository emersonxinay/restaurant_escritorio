import React, { useState, useEffect, useMemo } from 'react';
import { cashierAPI } from '../services/cashierService';
import api from '../lib/api';
import * as xlsx from 'xlsx';

export default function AdminReports() {
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  const [closes, setCloses] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [salesRange, setSalesRange] = useState<'today' | 'week' | 'month' | 'date'>('today');
  const [exactDate, setExactDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [salesSearch, setSalesSearch] = useState('');
  const [loading, setLoading] = useState(false);

  const fetchCloses = async () => {
    try {
      setLoading(true);
      const [closesData, ordersRes] = await Promise.all([
        cashierAPI.getMonthlyCloses(month),
        api.get('/orders').catch(() => ({ data: [] })),
      ]);
      setCloses(closesData);
      setOrders(ordersRes.data?.orders || ordersRes.data || []);
    } catch (error) {
      console.error('Error fetching closes:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCloses();
  }, [month]);

  const filteredSales = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);

    const q = salesSearch.trim().toLowerCase();

    return orders.filter((o) => {
      if (o.status === 'cancelled') return false;
      const d = new Date(o.created_at);
      let inRange = false;
      if (salesRange === 'today') inRange = d >= startOfToday;
      else if (salesRange === 'week') {
        const s = new Date(startOfToday);
        s.setDate(s.getDate() - 7);
        inRange = d >= s;
      } else if (salesRange === 'month') {
        const s = new Date(startOfToday);
        s.setDate(s.getDate() - 30);
        inRange = d >= s;
      } else {
        inRange = String(o.created_at || '').startsWith(exactDate);
      }
      if (!inRange) return false;
      if (!q) return true;
      return (
        String(o.order_number || '').toLowerCase().includes(q) ||
        String(o.customer_name || '').toLowerCase().includes(q) ||
        String(o.customer_phone || '').toLowerCase().includes(q) ||
        String(o.waiter?.name || o.waiter?.username || '').toLowerCase().includes(q) ||
        (o.table_id ? `mesa ${o.table_id}`.includes(q) : false)
      );
    });
  }, [orders, salesRange, exactDate, salesSearch]);

  const periodTotalSales = filteredSales.reduce((sum, o) => sum + Number(o.total || 0), 0);
  const periodPaidCount = filteredSales.filter((o) => o.payment_status === 'paid').length;
  const periodTips = filteredSales.reduce((sum, o) => sum + Number(o.tip_amount || 0), 0);
  const avgTicket = filteredSales.length > 0 ? Math.round(periodTotalSales / filteredSales.length) : 0;

  const handleExportSalesExcel = () => {
    if (filteredSales.length === 0) return;
    const rows = filteredSales.map((o) => ({
      Pedido: o.order_number,
      Fecha: new Date(o.created_at).toLocaleString('es-CL'),
      Cliente: o.customer_name || 'Cliente',
      Tipo: o.delivery_type === 'dine_in' ? `Mesa ${o.table_id || ''}` : o.delivery_type,
      Garzon: o.waiter?.name || o.waiter?.username || 'Caja / Admin',
      EstadoPago: o.payment_status === 'paid' ? 'Pagado' : o.payment_status === 'partial' ? 'Parcial' : 'Pendiente',
      Propina: Number(o.tip_amount || 0),
      Total: Number(o.total || 0),
    }));
    const ws = xlsx.utils.json_to_sheet(rows);
    const wb = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wb, ws, 'Ventas');
    xlsx.writeFile(wb, `ventas_${salesRange}_${exactDate}.xlsx`);
  };

  const handleExportExcel = () => {
    if (closes.length === 0) return alert("No hay datos para exportar");

    // Format data to match exactly their "Cuadratura" sheet
    const dataToExport = closes.map(close => ({
      'Dia': new Date(close.date).toLocaleDateString(),
      'Boleta inicial': '',
      'Boleta Final': '',
      'monto ventas': Number(close.total_sales).toFixed(2),
      'Monto ventas Sin IVA': (Number(close.total_sales) / 1.19).toFixed(2), // Assumes 19% IVA, modify if different
      'Transbank': Number(close.total_card).toFixed(2),
      'monto sodexo y otros': (Number(close.total_other) + Number(close.extra_incomes)).toFixed(2), // Incorporating extra incomes here for simplicity or creating its own column
      'retiros': Number(close.withdrawals).toFixed(2),
      'saldo caja inicio': Number(close.opening_balance).toFixed(2),
      'Saldo Efectivo': Number(close.expected_cash).toFixed(2),
      'Digite el Efectivo en Caja Real': Number(close.counted_cash).toFixed(2),
      'diferencia': Number(close.difference).toFixed(2),
      'Monto a Retirar': Number(close.amount_to_deposit).toFixed(2),
      'entegado': ''
    }));

    const ws = xlsx.utils.json_to_sheet(dataToExport);
    const wb = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wb, ws, "Cuadratura");
    
    // Save
    xlsx.writeFile(wb, `Cuadratura_${month}.xlsx`);
  };

  const totalSales = closes.reduce((sum, c) => sum + Number(c.total_sales), 0);
  const totalDifference = closes.reduce((sum, c) => sum + Number(c.difference), 0);

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-8">
      {/* Ventas en vivo e Historial de Ventas */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-black text-gray-900">Ventas del Día e Historial</h1>
            <p className="text-xs text-gray-500">Resumen en vivo de todos los pedidos y ventas cobradas</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {([
              { id: 'today', label: 'Hoy' },
              { id: 'week', label: '7 días' },
              { id: 'month', label: '30 días' },
              { id: 'date', label: 'Fecha' },
            ] as const).map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setSalesRange(r.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                  salesRange === r.id ? 'bg-orange-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
              >
                {r.label}
              </button>
            ))}
            {salesRange === 'date' && (
              <input
                type="date"
                value={exactDate}
                onChange={(e) => setExactDate(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-gray-300 text-xs"
              />
            )}
            <button
              type="button"
              onClick={handleExportSalesExcel}
              className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition"
            >
              Exportar Ventas Excel
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-gray-200 p-4 bg-gray-50">
            <p className="text-xs font-bold uppercase text-gray-500">Ventas Totales</p>
            <p className="text-2xl font-black text-orange-600 mt-1">${periodTotalSales.toLocaleString('es-CL')}</p>
          </div>
          <div className="rounded-xl border border-gray-200 p-4 bg-gray-50">
            <p className="text-xs font-bold uppercase text-gray-500">Pedidos ({periodPaidCount} pagados)</p>
            <p className="text-2xl font-black text-gray-900 mt-1">{filteredSales.length}</p>
          </div>
          <div className="rounded-xl border border-gray-200 p-4 bg-gray-50">
            <p className="text-xs font-bold uppercase text-gray-500">Propinas</p>
            <p className="text-2xl font-black text-emerald-700 mt-1">${periodTips.toLocaleString('es-CL')}</p>
          </div>
          <div className="rounded-xl border border-gray-200 p-4 bg-gray-50">
            <p className="text-xs font-bold uppercase text-gray-500">Ticket Promedio</p>
            <p className="text-2xl font-black text-gray-900 mt-1">${avgTicket.toLocaleString('es-CL')}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={salesSearch}
            onChange={(e) => setSalesSearch(e.target.value)}
            placeholder="Buscar rápido por Nº pedido (ej. 009), cliente, mesa, WhatsApp o garzón..."
            className="w-full px-3.5 py-2 rounded-xl border border-gray-300 text-sm focus:outline-none focus:border-orange-500"
          />
          {salesSearch && (
            <button
              type="button"
              onClick={() => setSalesSearch('')}
              className="px-3 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-bold text-gray-700"
            >
              Limpiar
            </button>
          )}
        </div>

        <div className="overflow-x-auto max-h-80 overflow-y-auto border border-gray-200 rounded-xl">
          <table className="w-full text-left text-xs">
            <thead className="bg-gray-50 text-gray-600 uppercase font-bold sticky top-0">
              <tr>
                <th className="px-3 py-2.5">Pedido</th>
                <th className="px-3 py-2.5">Fecha / Hora</th>
                <th className="px-3 py-2.5">Cliente / Mesa</th>
                <th className="px-3 py-2.5">Garzón</th>
                <th className="px-3 py-2.5">Pago</th>
                <th className="px-3 py-2.5 text-right">Propina</th>
                <th className="px-3 py-2.5 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filteredSales.map((o) => (
                <tr key={o.id} className="hover:bg-gray-50">
                  <td className="px-3 py-2 font-bold text-gray-900">{o.order_number}</td>
                  <td className="px-3 py-2 text-gray-600">{new Date(o.created_at).toLocaleString('es-CL')}</td>
                  <td className="px-3 py-2 text-gray-800">{o.customer_name || (o.table_id ? `Mesa ${o.table_id}` : 'Cliente')}</td>
                  <td className="px-3 py-2 text-gray-600">{o.waiter?.name || o.waiter?.username || 'Caja / Admin'}</td>
                  <td className="px-3 py-2">
                    <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                      o.payment_status === 'paid' ? 'bg-emerald-100 text-emerald-700' : o.payment_status === 'partial' ? 'bg-blue-100 text-blue-700' : 'bg-amber-100 text-amber-800'
                    }`}>
                      {o.payment_status === 'paid' ? 'Pagado' : o.payment_status === 'partial' ? 'Parcial' : 'Pendiente'}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right font-semibold text-emerald-700">${Number(o.tip_amount || 0).toLocaleString('es-CL')}</td>
                  <td className="px-3 py-2 text-right font-black text-gray-900">${Number(o.total || 0).toLocaleString('es-CL')}</td>
                </tr>
              ))}
              {filteredSales.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-center text-gray-400">No hay ventas registradas en este período.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h2 className="text-2xl font-black text-gray-900 tracking-tight">Cierres de Caja Mensuales</h2>
          <p className="text-gray-500 text-sm font-medium mt-1">Historial y cuadratura mensual</p>
        </div>

        <div className="flex gap-4 items-center">
          <input 
            type="month" 
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="border-gray-200 rounded-xl focus:ring-orange-500 focus:border-orange-500 shadow-sm"
          />
          <button 
            onClick={handleExportExcel}
            className="flex items-center gap-2 bg-green-600 hover:bg-green-700 text-white px-5 py-2.5 rounded-xl font-bold shadow-md transition-colors"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"></path></svg>
            Exportar Excel
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex items-center justify-between">
          <div>
            <p className="text-sm font-bold text-gray-500 uppercase tracking-wider">Ventas del Mes</p>
            <p className="text-3xl font-black text-gray-900 mt-1">${totalSales.toFixed(2)}</p>
          </div>
          <div className="w-12 h-12 rounded-full bg-orange-100 flex items-center justify-center text-orange-600">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>
          </div>
        </div>
        
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex items-center justify-between">
          <div>
            <p className="text-sm font-bold text-gray-500 uppercase tracking-wider">Días Cerrados</p>
            <p className="text-3xl font-black text-gray-900 mt-1">{closes.length}</p>
          </div>
          <div className="w-12 h-12 rounded-full bg-blue-100 flex items-center justify-center text-blue-600">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"></path></svg>
          </div>
        </div>

        <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex items-center justify-between">
          <div>
            <p className="text-sm font-bold text-gray-500 uppercase tracking-wider">Balance Diferencias</p>
            <p className={`text-3xl font-black mt-1 ${totalDifference < 0 ? 'text-red-600' : totalDifference > 0 ? 'text-blue-600' : 'text-green-600'}`}>
              ${totalDifference.toFixed(2)}
            </p>
          </div>
          <div className={`w-12 h-12 rounded-full flex items-center justify-center ${totalDifference < 0 ? 'bg-red-100 text-red-600' : totalDifference > 0 ? 'bg-blue-100 text-blue-600' : 'bg-green-100 text-green-600'}`}>
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 6l3 1m0 0l-3 9a5.002 5.002 0 006.001 0M6 7l3 9M6 7l6-2m6 2l3-1m-3 1l-3 9a5.002 5.002 0 006.001 0M18 7l3 9m-3-9l-6-2m0-2v2m0 16V5m0 16H9m3 0h3"></path></svg>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-100 text-xs uppercase tracking-wider text-gray-500 font-bold">
                <th className="p-4">Día</th>
                <th className="p-4">Cajero</th>
                <th className="p-4 text-right">Fondo Inicio</th>
                <th className="p-4 text-right">Ventas Totales</th>
                <th className="p-4 text-right">Efectivo Sistema</th>
                <th className="p-4 text-right bg-gray-100/50">Efectivo Físico</th>
                <th className="p-4 text-right">Diferencia</th>
                <th className="p-4 text-right text-orange-600">Retiro</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading ? (
                <tr><td colSpan={8} className="p-8 text-center text-gray-500">Cargando...</td></tr>
              ) : closes.length === 0 ? (
                <tr><td colSpan={8} className="p-8 text-center text-gray-500">No hay cierres registrados en este mes.</td></tr>
              ) : (
                closes.map((close) => (
                  <tr key={close.id} className="hover:bg-gray-50/50 transition-colors">
                    <td className="p-4 font-bold text-gray-900 whitespace-nowrap">
                      {new Date(close.date).toLocaleDateString()}
                    </td>
                    <td className="p-4 text-gray-600">
                      {close.cashier?.name || 'Desconocido'}
                    </td>
                    <td className="p-4 text-right text-gray-600 font-medium">
                      ${Number(close.opening_balance).toFixed(2)}
                    </td>
                    <td className="p-4 text-right text-gray-900 font-bold">
                      ${Number(close.total_sales).toFixed(2)}
                    </td>
                    <td className="p-4 text-right text-gray-600 font-medium">
                      ${Number(close.expected_cash).toFixed(2)}
                    </td>
                    <td className="p-4 text-right font-black text-green-700 bg-green-50/30">
                      ${Number(close.counted_cash).toFixed(2)}
                    </td>
                    <td className="p-4 text-right">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded font-bold text-xs
                        ${Number(close.difference) < 0 ? 'bg-red-100 text-red-700' : 
                          Number(close.difference) > 0 ? 'bg-blue-100 text-blue-700' : 
                          'bg-green-100 text-green-700'}`}>
                        {Number(close.difference) > 0 ? '+' : ''}{Number(close.difference).toFixed(2)}
                      </span>
                    </td>
                    <td className="p-4 text-right font-bold text-orange-600">
                      ${Number(close.amount_to_deposit).toFixed(2)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
