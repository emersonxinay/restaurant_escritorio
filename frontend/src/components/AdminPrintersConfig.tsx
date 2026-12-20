import { useState } from 'react';
import { Printer, CheckCircle2, AlertCircle, Wifi, Bluetooth, Monitor } from 'lucide-react';
import {
  PrinterConfig,
  PrinterConnectionType,
  PrinterStationKey,
  getSavedPrinterConfig,
  savePrinterConfig,
  printTicket,
} from '../services/printer';
import api from '../lib/api';

const STATIONS: Array<{ key: PrinterStationKey; label: string }> = [
  { key: 'caja', label: 'Caja (Boletas / Cierres)' },
  { key: 'cocina', label: 'Cocina (Comandas)' },
  { key: 'barra', label: 'Barra (Tragos / Sushi)' },
];

export default function AdminPrintersConfig() {
  const [station, setStation] = useState<PrinterStationKey>('caja');
  const [config, setConfig] = useState<PrinterConfig>(() => getSavedPrinterConfig('caja'));
  const [testing, setTesting] = useState(false);
  const [status, setStatus] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleSelectStation = (nextStation: PrinterStationKey) => {
    setStation(nextStation);
    setConfig(getSavedPrinterConfig(nextStation));
    setStatus(null);
  };

  const handleSave = () => {
    savePrinterConfig(config, station);
    setStatus({ type: 'success', text: `Configuración de impresora de ${station.toUpperCase()} guardada.` });
  };

  const handleTestPrint = async () => {
    setTesting(true);
    setStatus(null);
    savePrinterConfig(config, station);

    try {
      if (config.type === 'network') {
        if (!config.host) {
          setStatus({ type: 'error', text: 'Ingresa la dirección IP de la impresora (ej. 192.168.1.200).' });
          return;
        }
        await api.post('/printers/test', {
          host: config.host.trim(),
          port: config.port || 9100,
          paperWidth: config.paperWidth,
          openDrawer: config.openDrawer ?? false,
        });
      } else {
        await printTicket(
          {
            header: 'HAZUKI POS',
            subHeader: `Prueba de Impresora (${config.paperWidth}mm)`,
            items: [{ name: 'Prueba de ticket termico', quantity: 1, price: 0 }],
            total: 0,
            footer: 'Impresora configurada correctamente',
          },
          config
        );
      }
      setStatus({ type: 'success', text: 'Ticket de prueba enviado correctamente.' });
    } catch (err: any) {
      setStatus({
        type: 'error',
        text: err?.response?.data?.message || err?.message || 'No se pudo imprimir el ticket de prueba.',
      });
    } finally {
      setTesting(false);
    }
  };

  const connectionOptions: Array<{ id: PrinterConnectionType; label: string; desc: string; icon: any }> = [
    { id: 'network', label: 'Red LAN / Wi-Fi', desc: 'Epson, Star, Bixolon, 3nStar (Puerto 9100)', icon: Wifi },
    { id: 'bluetooth', label: 'Bluetooth Móvil', desc: 'Impresoras portátiles 58/80mm', icon: Bluetooth },
    { id: 'system', label: 'USB / Sistema', desc: 'Impresora instalada en Mac, Windows o AirPrint', icon: Monitor },
  ];

  return (
    <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6 max-w-2xl">
      <div className="flex items-center gap-3 mb-6">
        <div className="p-2.5 rounded-lg bg-orange-100 text-orange-600">
          <Printer className="h-6 w-6" />
        </div>
        <div>
          <h2 className="text-xl font-bold text-gray-900">Configuración de Impresoras Térmicas</h2>
          <p className="text-sm text-gray-500">Compatible con impresoras ESC/POS de 58mm y 80mm para Caja, Cocina y Barra.</p>
        </div>
      </div>

      <div className="space-y-6">
        <div>
          <label className="block text-sm font-bold text-gray-700 mb-2">Estación / Punto de Impresión</label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {STATIONS.map((st) => (
              <button
                key={st.key}
                type="button"
                onClick={() => handleSelectStation(st.key)}
                className={`py-2.5 px-3 rounded-lg font-bold text-xs sm:text-sm border-2 transition ${
                  station === st.key
                    ? 'border-orange-500 bg-orange-50 text-orange-700'
                    : 'border-gray-200 text-gray-700 hover:bg-gray-50'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-sm font-bold text-gray-700 mb-2">Tipo de conexión</label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {connectionOptions.map((opt) => {
              const IconComp = opt.icon;
              const active = config.type === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setConfig({ ...config, type: opt.id })}
                  className={`text-left p-3.5 rounded-xl border-2 transition ${
                    active
                      ? 'border-orange-500 bg-orange-50'
                      : 'border-gray-200 hover:border-gray-300 bg-white'
                  }`}
                >
                  <IconComp className={`h-5 w-5 mb-2 ${active ? 'text-orange-600' : 'text-gray-500'}`} />
                  <div className="font-bold text-sm text-gray-900">{opt.label}</div>
                  <div className="text-xs text-gray-500 mt-0.5">{opt.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        {config.type === 'network' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-4 rounded-xl bg-gray-50 border border-gray-200">
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-gray-700 mb-1">IP de la Impresora *</label>
              <input
                type="text"
                value={config.host || ''}
                onChange={(e) => setConfig({ ...config, host: e.target.value })}
                placeholder="Ej: 192.168.1.200"
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:border-orange-500"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Puerto ESC/POS</label>
              <input
                type="number"
                value={config.port || 9100}
                onChange={(e) => setConfig({ ...config, port: Number(e.target.value) || 9100 })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:border-orange-500"
              />
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-bold text-gray-700 mb-2">Ancho de papel</label>
            <div className="grid grid-cols-2 gap-2">
              {([58, 80] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setConfig({ ...config, paperWidth: w })}
                  className={`py-2.5 rounded-lg font-bold text-sm border-2 transition ${
                    config.paperWidth === w
                      ? 'border-orange-500 bg-orange-50 text-orange-700'
                      : 'border-gray-200 text-gray-700 hover:bg-gray-50'
                  }`}
                >
                  {w} mm
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-end">
            <label className="flex items-center gap-3 p-3 rounded-lg border border-gray-200 w-full cursor-pointer hover:bg-gray-50">
              <input
                type="checkbox"
                checked={Boolean(config.openDrawer)}
                onChange={(e) => setConfig({ ...config, openDrawer: e.target.checked })}
                className="h-4 w-4 text-orange-600 rounded"
              />
              <span className="text-sm font-semibold text-gray-700">Abrir gaveta de dinero al imprimir</span>
            </label>
          </div>
        </div>

        {status && (
          <div
            className={`flex items-center gap-2 rounded-lg p-3 text-sm font-medium ${
              status.type === 'success'
                ? 'bg-green-50 text-green-700 border border-green-200'
                : 'bg-red-50 text-red-700 border border-red-200'
            }`}
          >
            {status.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 flex-shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 flex-shrink-0" />
            )}
            <span>{status.text}</span>
          </div>
        )}

        <div className="flex flex-wrap gap-3 pt-2">
          <button
            type="button"
            onClick={handleSave}
            className="px-5 py-2.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white font-bold text-sm transition shadow"
          >
            Guardar Configuración
          </button>
          <button
            type="button"
            disabled={testing}
            onClick={handleTestPrint}
            className="px-5 py-2.5 rounded-lg bg-gray-900 hover:bg-black text-white font-bold text-sm transition disabled:opacity-60"
          >
            {testing ? 'Enviando prueba...' : 'Probar Impresión'}
          </button>
        </div>
      </div>
    </div>
  );
}
