import { useState, useEffect } from 'react';
import { Printer, CheckCircle2, AlertCircle, Wifi, Bluetooth, Monitor, Usb, RefreshCw } from 'lucide-react';
import {
  PrinterConfig,
  PrinterConnectionType,
  PrinterStationKey,
  TicketTemplateConfig,
  getSavedPrinterConfig,
  savePrinterConfig,
  getSavedTicketTemplate,
  saveTicketTemplate,
  listUsbPrinters,
  printTicket,
} from '../services/printer';
import api from '../lib/api';
import { CurrencyCode, getSavedCurrency, saveCurrency, formatMoney } from '../utils/currency';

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
  const [storeOrigin, setStoreOrigin] = useState<{ address: string; lat: string; lng: string }>(() => {
    try {
      const raw = localStorage.getItem('hazuki_restaurant_origin');
      if (raw) {
        const p = JSON.parse(raw);
        return {
          address: p.address || 'Av. Quilín 6957, Peñalolén, Santiago',
          lat: String(p.lat ?? -33.499202),
          lng: String(p.lng ?? -70.561227),
        };
      }
    } catch {
      // ignore
    }
    return {
      address: 'Av. Quilín 6957, Peñalolén, Santiago',
      lat: '-33.499202',
      lng: '-70.561227',
    };
  });
  const [originSavedMsg, setOriginSavedMsg] = useState<string | null>(null);
  const [ticketTpl, setTicketTpl] = useState<TicketTemplateConfig>(() => getSavedTicketTemplate());
  const [tplSavedMsg, setTplSavedMsg] = useState<string | null>(null);
  const [currency, setCurrency] = useState<CurrencyCode>(() => getSavedCurrency());
  const [usbPrinters, setUsbPrinters] = useState<string[]>([]);
  const [loadingUsb, setLoadingUsb] = useState(false);

  const detectUsbPrinters = async () => {
    setLoadingUsb(true);
    try {
      const { printers, recommendedPrinter } = await listUsbPrinters();
      setUsbPrinters(printers);
      if (recommendedPrinter && !config.deviceName) {
        const next = { ...config, deviceName: recommendedPrinter };
        setConfig(next);
        savePrinterConfig(next, station);
      }
    } finally {
      setLoadingUsb(false);
    }
  };

  useEffect(() => {
    detectUsbPrinters();
  }, []);

  const handleSelectCurrency = (code: CurrencyCode) => {
    setCurrency(code);
    saveCurrency(code);
    setTplSavedMsg(`Moneda cambiada a ${code === 'PEN' ? 'Soles Peruanos (S/)' : 'Pesos Chilenos ($ CLP)'}.`);
  };

  const handleSaveTemplate = () => {
    saveTicketTemplate(ticketTpl);
    setTplSavedMsg('Diseño del ticket guardado correctamente.');
  };

  const handleSaveOrigin = () => {
    const latNum = parseFloat(storeOrigin.lat);
    const lngNum = parseFloat(storeOrigin.lng);
    if (Number.isNaN(latNum) || Number.isNaN(lngNum)) {
      setOriginSavedMsg('Latitud o longitud inválida.');
      return;
    }
    localStorage.setItem(
      'hazuki_restaurant_origin',
      JSON.stringify({ address: storeOrigin.address.trim(), lat: latNum, lng: lngNum })
    );
    setOriginSavedMsg('Ubicación del local guardada correctamente.');
  };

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
      if (config.type === 'usb') {
        const res = await api.post('/printers/test', {
          connectionType: 'usb',
          deviceName: config.deviceName || undefined,
          paperWidth: config.paperWidth || 58,
          openDrawer: config.openDrawer ?? false,
          header: ticketTpl.businessName || 'HAZUKI POS',
        });
        setStatus({
          type: 'success',
          text: res.data?.message || 'Todo está bien: la prueba se imprimió bien y correctamente.',
        });
      } else if (config.type === 'network') {
        if (!config.host) {
          setStatus({ type: 'error', text: 'Ingresa la dirección IP de la impresora (ej. 192.168.1.200).' });
          return;
        }
        const res = await api.post('/printers/test', {
          connectionType: 'network',
          host: config.host.trim(),
          port: config.port || 9100,
          paperWidth: config.paperWidth,
          openDrawer: config.openDrawer ?? false,
          header: ticketTpl.businessName || 'HAZUKI POS',
        });
        setStatus({
          type: 'success',
          text: res.data?.message || 'Todo está bien: la prueba se imprimió bien y correctamente.',
        });
      } else {
        const msg = await printTicket(
          {
            header: ticketTpl.businessName || 'HAZUKI POS',
            subHeader: `Prueba de Impresora (${config.paperWidth}mm)`,
            items: [{ name: 'Prueba de ticket termico', quantity: 1, price: 0 }],
            total: 0,
            footer: 'Impresora configurada correctamente',
          },
          config
        );
        setStatus({ type: 'success', text: msg });
      }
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
    { id: 'usb', label: 'USB Directo (POS-5890F)', desc: 'Impresión directa 58/80mm sin diálogo (Mac/Win + Móvil)', icon: Usb },
    { id: 'network', label: 'Red LAN / Wi-Fi', desc: 'Epson, Star, Bixolon, 3nStar (Puerto 9100)', icon: Wifi },
    { id: 'bluetooth', label: 'Bluetooth Móvil', desc: 'Impresoras portátiles 58/80mm', icon: Bluetooth },
    { id: 'system', label: 'Diálogo del Sistema', desc: 'Ventana de impresión del navegador', icon: Monitor },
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

        {config.type === 'usb' && (
          <div className="p-4 rounded-xl bg-orange-50/60 border border-orange-200 space-y-2">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-bold text-gray-700">Impresora USB Detectada (POS-5890F)</label>
              <button
                type="button"
                onClick={detectUsbPrinters}
                disabled={loadingUsb}
                className="text-xs font-bold text-orange-600 hover:underline flex items-center gap-1"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingUsb ? 'animate-spin' : ''}`} />
                {loadingUsb ? 'Detectando...' : 'Detectar ahora'}
              </button>
            </div>
            <select
              value={config.deviceName || ''}
              onChange={(e) => setConfig({ ...config, deviceName: e.target.value })}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white focus:outline-none focus:border-orange-500"
            >
              {usbPrinters.length === 0 && (
                <option value="">Auto-detectar impresora térmica USB (POS-5890F)</option>
              )}
              {usbPrinters.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-gray-600">
              Imprime directo por USB sin diálogos tanto desde este equipo (Windows/macOS) como desde celulares conectados por QR.
            </p>
          </div>
        )}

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

        <div className="pt-6 mt-6 border-t border-gray-200 space-y-4">
          <div>
            <h3 className="text-base font-bold text-gray-900">Ubicación del Local (Punto de Partida Delivery)</h3>
            <p className="text-xs text-gray-500">Dirección por defecto usada en el mapa de Delivery y cálculo de distancia.</p>
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">Dirección del Restaurante</label>
            <input
              type="text"
              value={storeOrigin.address}
              onChange={(e) => setStoreOrigin({ ...storeOrigin, address: e.target.value })}
              placeholder="Ej: Av. Quilín 6957, Peñalolén, Santiago"
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:border-orange-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Latitud</label>
              <input
                type="text"
                value={storeOrigin.lat}
                onChange={(e) => setStoreOrigin({ ...storeOrigin, lat: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:border-orange-500"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Longitud</label>
              <input
                type="text"
                value={storeOrigin.lng}
                onChange={(e) => setStoreOrigin({ ...storeOrigin, lng: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:border-orange-500"
              />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleSaveOrigin}
              className="px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white font-bold text-sm transition"
            >
              Guardar Ubicación del Local
            </button>
            {originSavedMsg && <span className="text-xs font-semibold text-emerald-700">{originSavedMsg}</span>}
          </div>
        </div>

        <div className="pt-6 mt-6 border-t border-gray-200 space-y-4">
          <div>
            <h3 className="text-base font-bold text-gray-900">Diseño Editable del Ticket / Boleta ({config.paperWidth}mm)</h3>
            <p className="text-xs text-gray-500">Se aplica automáticamente a todas las impresiones y reimpresiones desde Caja y Admin.</p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Moneda del Local</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleSelectCurrency('CLP')}
                    className={`py-2 px-3 rounded-lg text-xs font-bold border-2 transition ${
                      currency === 'CLP' ? 'border-orange-500 bg-orange-50 text-orange-700' : 'border-gray-200 text-gray-700 hover:bg-gray-50'
                    }`}
                  >
                    Chile (CLP $)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectCurrency('PEN')}
                    className={`py-2 px-3 rounded-lg text-xs font-bold border-2 transition ${
                      currency === 'PEN' ? 'border-orange-500 bg-orange-50 text-orange-700' : 'border-gray-200 text-gray-700 hover:bg-gray-50'
                    }`}
                  >
                    Perú (PEN S/)
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Nombre del Local</label>
                <input
                  type="text"
                  value={ticketTpl.businessName}
                  onChange={(e) => setTicketTpl({ ...ticketTpl, businessName: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:border-orange-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Subtítulo / RUT</label>
                <input
                  type="text"
                  value={ticketTpl.subHeader}
                  onChange={(e) => setTicketTpl({ ...ticketTpl, subHeader: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:border-orange-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Dirección</label>
                <input
                  type="text"
                  value={ticketTpl.addressLine}
                  onChange={(e) => setTicketTpl({ ...ticketTpl, addressLine: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:border-orange-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Teléfono / WhatsApp</label>
                <input
                  type="text"
                  value={ticketTpl.phoneLine}
                  onChange={(e) => setTicketTpl({ ...ticketTpl, phoneLine: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:border-orange-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Mensaje Final (Pie de Ticket)</label>
                <input
                  type="text"
                  value={ticketTpl.footer}
                  onChange={(e) => setTicketTpl({ ...ticketTpl, footer: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:border-orange-500"
                />
              </div>
              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleSaveTemplate}
                  className="px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white font-bold text-sm transition"
                >
                  Guardar Diseño de Ticket
                </button>
                {tplSavedMsg && <span className="text-xs font-semibold text-emerald-700">{tplSavedMsg}</span>}
              </div>
            </div>

            {/* Vista previa térmica en vivo */}
            <div className="flex justify-center">
              <div
                className="bg-white text-black border border-gray-300 shadow-md p-4 font-mono text-xs leading-relaxed"
                style={{ width: config.paperWidth === 58 ? '230px' : '300px' }}
              >
                <div className="text-center font-bold text-sm">{ticketTpl.businessName || 'HAZUKI POS'}</div>
                {ticketTpl.subHeader && <div className="text-center text-[11px]">{ticketTpl.subHeader}</div>}
                {ticketTpl.addressLine && <div className="text-center text-[11px]">{ticketTpl.addressLine}</div>}
                {ticketTpl.phoneLine && <div className="text-center text-[11px]">{ticketTpl.phoneLine}</div>}
                <div className="border-t border-dashed border-gray-500 my-2" />
                <div className="font-bold">Pedido: 001 - Mesa 2</div>
                <div>Fecha: {new Date().toLocaleString('es-CL')}</div>
                <div className="border-t border-dashed border-gray-500 my-2" />
                <div className="flex justify-between"><span>1x Causa Acevichada</span><span>{formatMoney(10500, currency)}</span></div>
                <div className="flex justify-between"><span>2x Pisco Sour</span><span>{formatMoney(13000, currency)}</span></div>
                <div className="border-t border-dashed border-gray-500 my-2" />
                <div className="flex justify-between font-bold text-sm"><span>TOTAL</span><span>{formatMoney(23500, currency)}</span></div>
                <div className="border-t border-dashed border-gray-500 my-2" />
                <div className="text-center text-[11px]">{ticketTpl.footer || 'Gracias por su preferencia'}</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
