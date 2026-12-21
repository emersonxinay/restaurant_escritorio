import React, { useState, useEffect, useMemo } from 'react';
import * as XLSX from 'xlsx';
import { cashierAPI, CashierReport } from '../services/cashierService';
import { printTicket } from '../services/printer';
import api from '../lib/api';

interface CashRegisterControlProps {
  report: CashierReport;
  onUpdate: () => void;
}

export const CashRegisterControl: React.FC<CashRegisterControlProps> = ({ report, onUpdate }) => {
  const [loading, setLoading] = useState(false);
  
  // Calculate leftover from previous close
  const previousLeftover = report.previous_close ? 
    Number(report.previous_close.counted_cash || 0) - Number(report.previous_close.amount_to_deposit || 0) : 0;

  const [openingBalance, setOpeningBalance] = useState(previousLeftover);

  // Update opening balance if report changes (e.g., loaded)
  React.useEffect(() => {
    if (!report.is_open && !report.is_closed) {
      setOpeningBalance(report.previous_close ? 
        Number(report.previous_close.counted_cash || 0) - Number(report.previous_close.amount_to_deposit || 0) : 0);
    }
  }, [report.previous_close, report.is_open, report.is_closed]);
  
  const [showMovementModal, setShowMovementModal] = useState(false);
  const [movementForm, setMovementForm] = useState<{type: 'expense'|'income', amount: number, observation: string}>({
    type: 'expense',
    amount: 0,
    observation: ''
  });

  const [showCloseModal, setShowCloseModal] = useState(false);
  const [closeForm, setCloseForm] = useState({ counted_cash: 0, amount_to_deposit: 0 });

  // Reporte de propinas por garzón (Hoy / Semana / Mes) y buscador de compras de clientes
  const [allOrders, setAllOrders] = useState<any[]>([]);
  const [tipsPeriod, setTipsPeriod] = useState<'day' | 'week' | 'month'>('day');
  const [clientQuery, setClientQuery] = useState('');
  const [clientDate, setClientDate] = useState('');

  useEffect(() => {
    api.get('/orders')
      .then((res) => setAllOrders(res.data?.orders || res.data || []))
      .catch(() => {});
  }, [report.date]);

  const tipsByWaiter = useMemo(() => {
    const now = new Date();
    const start = new Date(now);
    if (tipsPeriod === 'day') {
      start.setHours(0, 0, 0, 0);
    } else if (tipsPeriod === 'week') {
      start.setDate(now.getDate() - 7);
      start.setHours(0, 0, 0, 0);
    } else {
      start.setDate(now.getDate() - 30);
      start.setHours(0, 0, 0, 0);
    }

    const map = new Map<string, { name: string; tips: number; orders: number; sales: number }>();
    for (const o of allOrders) {
      if (o.status === 'cancelled') continue;
      const created = new Date(o.created_at);
      if (created < start) continue;
      const name = o.waiter?.name || o.waiter?.username || (o.cashier_id ? 'Caja / Admin' : 'Web / Cliente');
      const cur = map.get(name) || { name, tips: 0, orders: 0, sales: 0 };
      cur.tips += Number(o.tip_amount || 0);
      cur.sales += Number(o.total || 0);
      cur.orders += 1;
      map.set(name, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.tips - a.tips);
  }, [allOrders, tipsPeriod]);

  const matchingClientOrders = useMemo(() => {
    const q = clientQuery.trim().toLowerCase();
    if (!q && !clientDate) return [];
    return allOrders
      .filter((o) => {
        const matchesDate = clientDate ? String(o.created_at || '').startsWith(clientDate) : true;
        const matchesText = q
          ? String(o.customer_name || '').toLowerCase().includes(q) ||
            String(o.customer_phone || '').toLowerCase().includes(q) ||
            String(o.order_number || '').toLowerCase().includes(q)
          : true;
        return matchesDate && matchesText;
      })
      .slice(0, 10);
  }, [allOrders, clientQuery, clientDate]);

  const handleExportTipsExcel = () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(
      tipsByWaiter.map((w) => ({
        Garzon: w.name,
        Periodo: tipsPeriod === 'day' ? 'Hoy' : tipsPeriod === 'week' ? 'Últimos 7 días' : 'Últimos 30 días',
        Pedidos: w.orders,
        Ventas: w.sales,
        Propinas: w.tips,
      }))
    );
    XLSX.utils.book_append_sheet(wb, ws, 'Propinas');
    XLSX.writeFile(wb, `propinas_${tipsPeriod}_${report.date}.xlsx`);
  };

  const handleOpenRegister = async () => {
    if (openingBalance < 0) return alert('El monto no puede ser negativo');
    setLoading(true);
    try {
      await cashierAPI.openRegister({ date: report.date, opening_balance: openingBalance });
      onUpdate();
    } catch (e: any) {
      alert(e.response?.data?.message || 'Error abriendo caja');
    } finally {
      setLoading(false);
    }
  };

  const handleAddMovement = async () => {
    if (movementForm.amount <= 0 || !movementForm.observation) return alert('Datos inválidos');
    setLoading(true);
    try {
      await cashierAPI.addMovement({
        date: report.date,
        type: movementForm.type,
        amount: movementForm.amount,
        observation: movementForm.observation
      });
      setShowMovementModal(false);
      setMovementForm({ type: 'expense', amount: 0, observation: '' });
      onUpdate();
    } catch (e: any) {
      alert(e.response?.data?.message || 'Error registrando movimiento');
    } finally {
      setLoading(false);
    }
  };

  const handleCloseRegister = async () => {
    setLoading(true);
    try {
      await cashierAPI.closeRegister({
        date: report.date,
        counted_cash: closeForm.counted_cash,
        amount_to_deposit: closeForm.amount_to_deposit
      });
      setShowCloseModal(false);
      onUpdate();
    } catch (e: any) {
      alert(e.response?.data?.message || 'Error cerrando caja');
    } finally {
      setLoading(false);
    }
  };

  const isUnopened = !report.is_open && !report.is_closed;

  // Render variables
  const opening = Number(report.daily_close?.opening_balance || 0);
  const incomes = report.movements?.filter(m => m.type === 'income') || [];
  const expenses = report.movements?.filter(m => m.type === 'expense') || [];
  
  const totalIncomes = incomes.reduce((s, m) => s + Number(m.amount), 0);
  const totalExpenses = expenses.reduce((s, m) => s + Number(m.amount), 0);

  const expectedCash = opening + (report.by_method?.cash || 0) + totalIncomes - totalExpenses;

  const handleExportCloseExcel = () => {
    const summaryRows = [
      { Concepto: 'Fecha', Monto: report.date },
      { Concepto: 'Estado', Monto: report.is_closed ? 'Cerrada' : 'Abierta' },
      { Concepto: 'Fondo Inicial', Monto: opening },
      { Concepto: 'Ventas Efectivo', Monto: report.by_method?.cash || 0 },
      { Concepto: 'Ventas Tarjeta', Monto: report.by_method?.card || 0 },
      { Concepto: 'Ventas Transferencia', Monto: report.by_method?.transfer || 0 },
      { Concepto: 'Ingresos Extra', Monto: totalIncomes },
      { Concepto: 'Gastos / Retiros', Monto: -totalExpenses },
      { Concepto: 'Efectivo Esperado en Caja', Monto: expectedCash },
      ...(report.is_closed
        ? [
            { Concepto: 'Efectivo Contado', Monto: Number(report.daily_close?.counted_cash || 0) },
            { Concepto: 'Diferencia (Arqueo)', Monto: Number(report.daily_close?.counted_cash || 0) - expectedCash },
          ]
        : []),
    ];

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(summaryRows);
    ws['!cols'] = [{ wch: 28 }, { wch: 16 }];
    XLSX.utils.book_append_sheet(wb, ws, 'CierreCaja');

    if (report.movements && report.movements.length > 0) {
      const wsMov = XLSX.utils.json_to_sheet(
        report.movements.map((m) => ({
          Tipo: m.type === 'income' ? 'Ingreso' : 'Gasto/Retiro',
          Monto: Number(m.amount),
          Observacion: m.observation,
        }))
      );
      XLSX.utils.book_append_sheet(wb, wsMov, 'Movimientos');
    }

    XLSX.writeFile(wb, `cierre_caja_${report.date}.xlsx`);
  };

  const handlePrintCloseTicket = async () => {
    try {
      await printTicket({
        header: 'HAZUKI POS',
        subHeader: `CIERRE DE CAJA (${report.date})`,
        items: [
          { name: 'Fondo Inicial', quantity: 1, price: opening },
          { name: 'Ventas Efectivo', quantity: 1, price: report.by_method?.cash || 0 },
          { name: 'Ventas Tarjeta', quantity: 1, price: report.by_method?.card || 0 },
          { name: 'Ventas Transferencia', quantity: 1, price: report.by_method?.transfer || 0 },
          { name: 'Ingresos Extra', quantity: 1, price: totalIncomes },
          { name: 'Gastos / Retiros', quantity: 1, price: -totalExpenses },
        ],
        total: expectedCash,
        footer: report.is_closed ? 'TURNO CERRADO' : 'CORTE PARCIAL (X)',
      });
    } catch (err: any) {
      alert(err?.message || 'Error al imprimir ticket de cierre');
    }
  };

  if (isUnopened) {
    return (
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-12 text-center max-w-lg mx-auto mt-10">
        <div className="w-20 h-20 bg-orange-100 text-orange-600 rounded-full flex items-center justify-center mx-auto mb-6">
          <svg className="w-10 h-10" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"></path></svg>
        </div>
        <h2 className="text-3xl font-black text-gray-800 mb-2">Caja Cerrada</h2>
        <p className="text-gray-500 mb-8">Debes aperturar la caja del día {new Date(report.date).toLocaleDateString()} para registrar pagos y movimientos.</p>
        
        <div className="text-left mb-6">
          <label className="block text-sm font-bold text-gray-700 mb-2">Fondo Inicial de Caja (Efectivo dejado el turno anterior)</label>
          <div className="relative">
            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500 font-bold">$</span>
            <input 
              type="number"
              value={openingBalance || ''}
              readOnly
              className="w-full pl-10 pr-4 py-3 bg-gray-100 border border-gray-200 rounded-xl font-bold text-lg text-gray-600 cursor-not-allowed"
              placeholder="0.00"
            />
          </div>
          <p className="text-xs text-gray-500 mt-2">
            El fondo inicial se calcula automáticamente con el efectivo sobrante del último cierre. Si deseas agregar más efectivo, hazlo a través de un "Ingreso Extra" luego de abrir la caja.
          </p>
        </div>

        <button 
          onClick={handleOpenRegister}
          disabled={loading}
          className="w-full py-4 bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-bold shadow-lg shadow-orange-600/30 transition-all active:scale-95 disabled:opacity-50 text-lg"
        >
          {loading ? 'Abriendo...' : 'Abrir Caja'}
        </button>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-5 sm:p-6 space-y-6">
      {/* Header ordenado en una sola barra */}
      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4 border-b border-gray-100 pb-5">
        <div className="flex items-center gap-3 flex-wrap">
          <h2 className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight">
            Control de Caja ({new Date(report.date).toLocaleDateString('es-CL')})
          </h2>
          {report.is_closed ? (
            <span className="px-3 py-1 rounded-full text-xs font-bold bg-red-100 text-red-700">Caja Cerrada</span>
          ) : (
            <span className="px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-700">Caja Abierta</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCloseExcel}
            className="px-3 py-2 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded-lg font-bold text-xs sm:text-sm transition-colors whitespace-nowrap"
          >
            Exportar Excel
          </button>
          <button
            type="button"
            onClick={handlePrintCloseTicket}
            className="px-3 py-2 bg-gray-100 text-gray-800 hover:bg-gray-200 rounded-lg font-bold text-xs sm:text-sm transition-colors whitespace-nowrap"
          >
            Imprimir Cierre
          </button>
          {!report.is_closed && (
            <>
              <button onClick={() => { setMovementForm({...movementForm, type: 'expense'}); setShowMovementModal(true); }} className="px-3 py-2 bg-red-50 text-red-700 hover:bg-red-100 rounded-lg font-bold text-xs sm:text-sm transition-colors whitespace-nowrap">
                - Gasto / Retiro
              </button>
              <button onClick={() => { setMovementForm({...movementForm, type: 'income'}); setShowMovementModal(true); }} className="px-3 py-2 bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-lg font-bold text-xs sm:text-sm transition-colors whitespace-nowrap">
                + Ingreso Extra
              </button>
              <button onClick={() => setShowCloseModal(true)} className="px-6 py-2 bg-gray-900 text-white hover:bg-gray-800 rounded-xl font-bold shadow-md transition-colors ml-4">
                Realizar Cierre de Caja
              </button>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Left Column: Summary */}
        <div className="lg:col-span-1 space-y-6">
          <div className="bg-gray-50 rounded-2xl p-6 border border-gray-100">
            <h3 className="font-bold text-gray-800 mb-4 text-lg">Resumen de Efectivo</h3>
            
            <div className="space-y-3 text-sm">
              <div className="flex justify-between items-center text-gray-600">
                <span>Fondo Inicial:</span>
                <span className="font-bold text-gray-800">${opening.toFixed(2)}</span>
              </div>
              <div className="flex justify-between items-center text-green-700">
                <span>Ventas Efectivo Sistema:</span>
                <span className="font-bold">+ ${(report.by_method?.cash || 0).toFixed(2)}</span>
              </div>
              <div className="flex justify-between items-center text-blue-700">
                <span>Ingresos Extras / Sodexo:</span>
                <span className="font-bold">+ ${totalIncomes.toFixed(2)}</span>
              </div>
              <div className="flex justify-between items-center text-red-700">
                <span>Gastos / Retiros:</span>
                <span className="font-bold">- ${totalExpenses.toFixed(2)}</span>
              </div>
              
              <div className="pt-3 border-t border-gray-200 mt-3">
                <div className="flex justify-between items-center">
                  <span className="font-bold text-gray-800">Efectivo Esperado:</span>
                  <span className="font-black text-xl text-gray-900">${expectedCash.toFixed(2)}</span>
                </div>
              </div>

              {report.is_closed && (
                <>
                  <div className="flex justify-between items-center text-gray-600 mt-2">
                    <span>Efectivo Físico Contado:</span>
                    <span className="font-bold text-gray-800">${Number(report.daily_close.counted_cash).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between items-center text-gray-600">
                    <span>Diferencia:</span>
                    <span className={`font-bold ${Number(report.daily_close.difference) < 0 ? 'text-red-600' : 'text-blue-600'}`}>
                      ${Number(report.daily_close.difference).toFixed(2)}
                    </span>
                  </div>
                  <div className="pt-3 border-t border-gray-200 mt-3 flex justify-between items-center">
                    <span className="font-bold text-gray-800">Monto a Retirar (Depósito):</span>
                    <span className="font-black text-orange-600">${Number(report.daily_close.amount_to_deposit).toFixed(2)}</span>
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="bg-white rounded-2xl p-6 border border-gray-100 shadow-sm">
            <h3 className="font-bold text-gray-800 mb-4">Otros Métodos de Pago</h3>
            <div className="space-y-3 text-sm">
              <div className="flex justify-between items-center text-gray-600">
                <span>Transbank (Tarjeta):</span>
                <span className="font-bold text-gray-800">${(report.by_method?.card_transbank || 0).toFixed(2)}</span>
              </div>
              <div className="flex justify-between items-center text-gray-600">
                <span>Transferencias:</span>
                <span className="font-bold text-gray-800">${(report.by_method?.transfer || 0).toFixed(2)}</span>
              </div>
              <div className="flex justify-between items-center text-gray-600">
                <span>Pagos Mixtos:</span>
                <span className="font-bold text-gray-800">${(report.by_method?.mixed || 0).toFixed(2)}</span>
              </div>
              <div className="pt-3 border-t border-gray-200 mt-3 flex justify-between items-center">
                <span className="font-bold text-gray-800">Ventas Totales Netas:</span>
                <span className="font-black text-gray-900">${report.total_sales.toFixed(2)}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Movements List */}
        <div className="lg:col-span-2">
          <h3 className="text-lg font-bold text-gray-800 mb-4 border-b pb-2">Detalle de Movimientos de Caja (Varios)</h3>
          
          {report.movements && report.movements.length > 0 ? (
            <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
              <table className="w-full text-left text-sm">
                <thead className="bg-gray-50 text-gray-600 font-medium">
                  <tr>
                    <th className="py-3 px-4">Hora</th>
                    <th className="py-3 px-4">Tipo</th>
                    <th className="py-3 px-4">Observación</th>
                    <th className="py-3 px-4">Responsable</th>
                    <th className="py-3 px-4 text-right">Monto</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {report.movements.map((m, i) => (
                    <tr key={i} className="hover:bg-gray-50">
                      <td className="py-3 px-4 text-gray-500">{m.created_at ? new Date(m.created_at).toLocaleTimeString() : '-'}</td>
                      <td className="py-3 px-4">
                        {m.type === 'expense' ? 
                          <span className="bg-red-100 text-red-700 text-xs font-bold px-2 py-1 rounded">Retiro/Gasto</span> : 
                          <span className="bg-blue-100 text-blue-700 text-xs font-bold px-2 py-1 rounded">Ingreso Extra</span>
                        }
                      </td>
                      <td className="py-3 px-4 text-gray-800">{m.observation}</td>
                      <td className="py-3 px-4 text-gray-500">{m.creator?.name || '-'}</td>
                      <td className={`py-3 px-4 text-right font-bold ${m.type === 'expense' ? 'text-red-600' : 'text-blue-600'}`}>
                        {m.type === 'expense' ? '-' : '+'}${Number(m.amount).toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="bg-gray-50 rounded-xl p-8 text-center border border-dashed border-gray-300">
              <p className="text-gray-500">No se han registrado retiros ni ingresos extras el día de hoy.</p>
            </div>
          )}
        </div>
      </div>

      {/* Reporte de Propinas por Garzón (Hoy / Semana / Mes) + Buscador de Compras de Clientes */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-4 border-t border-gray-100">
        <div className="bg-gray-50 rounded-xl border border-gray-200 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-black text-gray-900">Reporte de Propinas por Garzón</h3>
            <div className="flex items-center gap-1">
              {([
                { id: 'day', label: 'Hoy' },
                { id: 'week', label: 'Semana' },
                { id: 'month', label: 'Mes' },
              ] as const).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setTipsPeriod(p.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-bold transition ${
                    tipsPeriod === p.id ? 'bg-orange-600 text-white' : 'bg-white text-gray-700 border border-gray-200 hover:bg-gray-100'
                  }`}
                >
                  {p.label}
                </button>
              ))}
              <button
                type="button"
                onClick={handleExportTipsExcel}
                className="ml-1 px-2.5 py-1 rounded-md text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-700 transition"
              >
                Excel
              </button>
            </div>
          </div>

          {tipsByWaiter.length === 0 ? (
            <p className="text-xs text-gray-500 py-4 text-center">Sin propinas registradas en este período.</p>
          ) : (
            <div className="space-y-1.5 max-h-56 overflow-y-auto">
              {tipsByWaiter.map((w) => (
                <div key={w.name} className="flex items-center justify-between bg-white px-3 py-2 rounded-lg border border-gray-200 text-xs">
                  <div>
                    <span className="font-bold text-gray-900">{w.name}</span>
                    <span className="text-gray-500 ml-2">({w.orders} ped. · Ventas ${w.sales.toLocaleString('es-CL')})</span>
                  </div>
                  <span className="font-black text-emerald-700 text-sm">${w.tips.toLocaleString('es-CL')}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-gray-50 rounded-xl border border-gray-200 p-4 space-y-3">
          <h3 className="text-sm font-black text-gray-900">Buscar Compra de Cliente (Por Fecha / WhatsApp / Nombre)</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              value={clientQuery}
              onChange={(e) => setClientQuery(e.target.value)}
              placeholder="Nombre, WhatsApp o Nº Pedido..."
              className="px-3 py-2 rounded-lg border border-gray-300 bg-white text-xs focus:outline-none focus:border-orange-500"
            />
            <input
              type="date"
              value={clientDate}
              onChange={(e) => setClientDate(e.target.value)}
              className="px-3 py-2 rounded-lg border border-gray-300 bg-white text-xs focus:outline-none focus:border-orange-500"
            />
          </div>

          {matchingClientOrders.length > 0 ? (
            <div className="space-y-1.5 max-h-56 overflow-y-auto">
              {matchingClientOrders.map((o) => (
                <div key={o.id} className="flex items-center justify-between bg-white px-3 py-2 rounded-lg border border-gray-200 text-xs gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-gray-900 truncate">
                      #{o.order_number} · {o.customer_name || 'Cliente'}
                    </div>
                    <div className="text-[11px] text-gray-500">
                      {new Date(o.created_at).toLocaleString('es-CL')} · {o.customer_phone || 'Sin tel.'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <span className="font-black text-orange-600">${Number(o.total || 0).toLocaleString('es-CL')}</span>
                    <button
                      type="button"
                      onClick={() =>
                        printTicket({
                          header: 'HAZUKI POS',
                          subHeader: 'COPIA DE COMPROBANTE',
                          orderNumber: o.order_number,
                          waiterName: o.customer_name,
                          items: (o.order_items || []).map((it: any) => ({
                            name: it.product?.name || it.product_name || 'Producto',
                            quantity: it.quantity,
                            price: Number(it.price || it.product?.price || 0),
                          })),
                          total: Number(o.total || 0),
                        })
                      }
                      className="px-2 py-1 rounded bg-gray-900 text-white text-[11px] font-bold hover:bg-black"
                    >
                      Reimprimir
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-gray-500 py-4 text-center">
              Escribe un nombre, WhatsApp o elige una fecha para consultar y reimprimir la compra del cliente.
            </p>
          )}
        </div>
      </div>

      {/* Movement Modal */}
      {showMovementModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md overflow-hidden shadow-xl">
            <div className={`p-4 border-b ${movementForm.type === 'expense' ? 'bg-red-50 border-red-100 text-red-900' : 'bg-blue-50 border-blue-100 text-blue-900'}`}>
              <h3 className="font-bold text-lg">
                {movementForm.type === 'expense' ? 'Registrar Gasto / Retiro de Caja' : 'Registrar Ingreso Extra / Vale Sodexo'}
              </h3>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-bold text-gray-700 mb-1">Monto ($)</label>
                <input 
                  type="number" 
                  value={movementForm.amount || ''}
                  onChange={e => setMovementForm({...movementForm, amount: parseFloat(e.target.value) || 0})}
                  className="w-full px-4 py-2 border rounded-xl focus:ring-2 focus:ring-gray-200 outline-none"
                  placeholder="0"
                />
              </div>
              <div>
                <label className="block text-sm font-bold text-gray-700 mb-1">Observación (Motivo)</label>
                <input 
                  type="text" 
                  value={movementForm.observation}
                  onChange={e => setMovementForm({...movementForm, observation: e.target.value})}
                  className="w-full px-4 py-2 border rounded-xl focus:ring-2 focus:ring-gray-200 outline-none"
                  placeholder={movementForm.type === 'expense' ? 'Ej: Compra de hielo' : 'Ej: Vale Sodexo'}
                />
              </div>
            </div>
            <div className="p-4 border-t bg-gray-50 flex justify-end gap-2">
              <button onClick={() => setShowMovementModal(false)} className="px-4 py-2 text-gray-600 hover:bg-gray-200 rounded-xl font-medium">Cancelar</button>
              <button onClick={handleAddMovement} disabled={loading} className={`px-4 py-2 text-white rounded-xl font-bold shadow-sm ${movementForm.type === 'expense' ? 'bg-red-600 hover:bg-red-700' : 'bg-blue-600 hover:bg-blue-700'}`}>
                {loading ? 'Guardando...' : 'Guardar Movimiento'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Close Register Modal */}
      {showCloseModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-xl overflow-hidden shadow-2xl">
            <div className="p-6 border-b border-gray-100 flex justify-between items-center bg-gray-900 text-white">
              <h3 className="text-xl font-bold">Cuadratura y Cierre de Caja</h3>
              <button onClick={() => setShowCloseModal(false)} className="text-gray-400 hover:text-white transition-colors">
                ✕
              </button>
            </div>
            
            <div className="p-6">
              <div className="bg-orange-50 p-4 rounded-xl border border-orange-100 flex justify-between items-center mb-6">
                <span className="font-bold text-orange-800">Efectivo Esperado (Sistema):</span>
                <span className="text-2xl font-black text-orange-600">${expectedCash.toFixed(2)}</span>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-bold text-gray-700 mb-1">Efectivo Físico Contado</label>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500 font-bold">$</span>
                    <input 
                      type="number" 
                      value={closeForm.counted_cash || ''}
                      onChange={(e) => setCloseForm({...closeForm, counted_cash: parseFloat(e.target.value) || 0})}
                      className="w-full pl-10 pr-4 py-3 bg-green-50 font-bold text-green-900 border border-green-200 rounded-xl focus:ring-green-500 focus:border-green-500 text-xl"
                      placeholder="0"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-bold text-gray-700 mb-1">Diferencia (Sobrante/Faltante)</label>
                  <input 
                    type="text" 
                    readOnly
                    value={(closeForm.counted_cash - expectedCash).toFixed(2)}
                    className={`w-full px-4 py-3 font-bold rounded-xl outline-none border text-lg
                      ${(closeForm.counted_cash - expectedCash) < 0 ? 'bg-red-50 text-red-700 border-red-200' : 
                        (closeForm.counted_cash - expectedCash) > 0 ? 'bg-blue-50 text-blue-700 border-blue-200' : 
                        'bg-gray-50 text-gray-700 border-gray-200'}`}
                  />
                </div>

                <div>
                  <label className="block text-sm font-bold text-gray-700 mb-1">Monto a Retirar / Entregar (Depósito)</label>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500 font-bold">$</span>
                    <input 
                      type="number" 
                      value={closeForm.amount_to_deposit || ''}
                      onChange={(e) => setCloseForm({...closeForm, amount_to_deposit: parseFloat(e.target.value) || 0})}
                      className="w-full pl-10 pr-4 py-3 bg-white border border-gray-200 rounded-xl focus:ring-orange-500 focus:border-orange-500 font-bold text-lg"
                      placeholder="0"
                    />
                  </div>
                  <p className="text-xs text-gray-500 mt-1 ml-1">Efectivo final que se sacará de caja para enviar a banco o administrador.</p>
                </div>
              </div>
            </div>

            <div className="p-6 border-t border-gray-100 bg-gray-50 flex justify-end gap-3">
              <button 
                onClick={() => setShowCloseModal(false)}
                className="px-6 py-3 rounded-xl font-bold text-gray-700 hover:bg-gray-200 transition-colors"
              >
                Cancelar
              </button>
              <button 
                onClick={handleCloseRegister}
                disabled={loading}
                className="px-8 py-3 bg-red-600 hover:bg-red-700 text-white rounded-xl font-bold shadow-lg shadow-red-600/30 transition-all active:scale-95 disabled:opacity-50"
              >
                {loading ? 'Procesando...' : 'Confirmar Cierre Definitivo'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
