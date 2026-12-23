import api from '../lib/api';
import { formatMoney } from '../utils/currency';

export type PrinterConnectionType = 'usb' | 'network' | 'bluetooth' | 'system';

export interface PrinterConfig {
  type: PrinterConnectionType;
  paperWidth: 58 | 80;
  deviceName?: string; // USB thermal printer name (e.g. POS-5890F)
  host?: string; // LAN/Wi-Fi printer IP (e.g. 192.168.1.200)
  port?: number; // Default 9100 for ESC/POS
  openDrawer?: boolean;
}

export interface PrintableTicket {
  header?: string;
  subHeader?: string;
  orderNumber?: string | number;
  tableName?: string;
  waiterName?: string;
  date?: string;
  items: Array<{
    name: string;
    quantity: number;
    price: number;
    notes?: string;
  }>;
  subtotal?: number;
  discount?: number;
  total: number;
  footer?: string;
}

export type PrinterStationKey = 'caja' | 'cocina' | 'barra';

const PRINTER_CONFIG_KEY = 'hazuki_printer_config';

export function getSavedPrinterConfig(station: PrinterStationKey = 'caja'): PrinterConfig {
  try {
    const raw = localStorage.getItem(`${PRINTER_CONFIG_KEY}_${station}`) || (station === 'caja' ? localStorage.getItem(PRINTER_CONFIG_KEY) : null);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore storage errors
  }
  return { type: 'usb', paperWidth: 58, port: 9100 };
}

export function getEffectivePrinterConfig(station: PrinterStationKey): PrinterConfig {
  const raw = localStorage.getItem(`${PRINTER_CONFIG_KEY}_${station}`);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as PrinterConfig;
      if (parsed.type === 'usb' || (parsed.type === 'network' && parsed.host) || parsed.type === 'bluetooth') {
        return parsed;
      }
    } catch {
      // fallback to caja
    }
  }
  return getSavedPrinterConfig('caja');
}

export async function listUsbPrinters(): Promise<{ printers: string[]; recommendedPrinter: string | null }> {
  try {
    const res = await api.get('/printers/usb-list');
    return {
      printers: res.data?.printers || [],
      recommendedPrinter: res.data?.recommendedPrinter || null,
    };
  } catch {
    return { printers: [], recommendedPrinter: null };
  }
}

export function savePrinterConfig(config: PrinterConfig, station: PrinterStationKey = 'caja'): void {
  localStorage.setItem(`${PRINTER_CONFIG_KEY}_${station}`, JSON.stringify(config));
  if (station === 'caja') {
    localStorage.setItem(PRINTER_CONFIG_KEY, JSON.stringify(config));
  }
  api.post('/printers/config', { station, config }).catch(() => {});
}

function buildPlainEscPosBytes(ticket: PrintableTicket, paperWidth: 58 | 80): Uint8Array {
  const cols = paperWidth === 58 ? 32 : 48;
  const line = '-'.repeat(cols);
  const rows: string[] = [
    '\x1B@', // ESC @ init
    '\x1Ba\x01', // center
    `${ticket.header || 'HAZUKI POS'}\n`,
    ...(ticket.subHeader ? [`${ticket.subHeader}\n`] : []),
    `${line}\n`,
    '\x1Ba\x00', // left
    ...(ticket.orderNumber !== undefined ? [`Pedido: #${ticket.orderNumber}\n`] : []),
    ...(ticket.tableName ? [`Mesa: ${ticket.tableName}\n`] : []),
    `Fecha: ${ticket.date || new Date().toLocaleString('es-CL')}\n`,
    `${line}\n`,
    ...ticket.items.map((it) => {
      const totalItem = formatMoney(it.price * it.quantity);
      return `${it.quantity}x ${it.name} ${totalItem}\n${it.notes ? `  * ${it.notes}\n` : ''}`;
    }),
    `${line}\n`,
    `TOTAL: ${formatMoney(ticket.total)}\n`,
    ...(ticket.footer ? [`${line}\n${ticket.footer}\n`] : []),
    '\n\n\n\x1DV\x42\x00', // partial cut
  ];

  const text = rows
    .join('')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  return new TextEncoder().encode(text);
}

async function printViaBluetooth(ticket: PrintableTicket, paperWidth: 58 | 80): Promise<void> {
  const nav = navigator as any;
  if (!nav.bluetooth) {
    throw new Error('Bluetooth no disponible en este navegador. Usa Android Chrome o la app Capacitor.');
  }

  const device = await nav.bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: ['000018f0-0000-1000-8000-00805f9b34fb']
  });

  const server = await device.gatt.connect();
  const service = await server.getPrimaryService('000018f0-0000-1000-8000-00805f9b34fb');
  const characteristic = await service.getCharacteristic('00002af1-0000-1000-8000-00805f9b34fb');

  const bytes = buildPlainEscPosBytes(ticket, paperWidth);
  const chunkSize = 100;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    await characteristic.writeValue(bytes.slice(i, i + chunkSize));
  }
}

function printViaSystemDialog(ticket: PrintableTicket, paperWidth: 58 | 80): void {
  const widthMm = paperWidth === 58 ? '58mm' : '80mm';
  const printWindow = window.open('', '_blank', 'width=360,height=600');
  if (!printWindow) {
    window.print();
    return;
  }

  const itemsHtml = ticket.items
    .map(
      (item) => `
      <div class="row">
        <span>${item.quantity}x ${item.name}</span>
        <span>${formatMoney(item.price * item.quantity)}</span>
      </div>
      ${item.notes ? `<div class="note">* ${item.notes}</div>` : ''}`
    )
    .join('');

  printWindow.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    @page { size: ${widthMm} auto; margin: 0; }
    body { font-family: monospace; width: ${widthMm}; margin: 0; padding: 6px; font-size: 12px; color: #000; }
    .center { text-align: center; }
    .bold { font-weight: bold; }
    .divider { border-top: 1px dashed #000; margin: 6px 0; }
    .row { display: flex; justify-content: space-between; gap: 8px; }
    .note { font-size: 10px; padding-left: 8px; }
  </style>
</head>
<body>
  <div class="center bold">${ticket.header || 'HAZUKI POS'}</div>
  ${ticket.subHeader ? `<div class="center">${ticket.subHeader}</div>` : ''}
  <div class="divider"></div>
  ${ticket.orderNumber !== undefined ? `<div class="bold">Pedido: #${ticket.orderNumber}</div>` : ''}
  ${ticket.tableName ? `<div>Mesa: ${ticket.tableName}</div>` : ''}
  <div>Fecha: ${ticket.date || new Date().toLocaleString('es-CL')}</div>
  <div class="divider"></div>
  ${itemsHtml}
  <div class="divider"></div>
  <div class="row bold"><span>TOTAL</span><span>${formatMoney(ticket.total)}</span></div>
  ${ticket.footer ? `<div class="divider"></div><div class="center">${ticket.footer}</div>` : ''}
  <script>window.onload = function() { window.print(); window.close(); };</script>
</body>
</html>`);
  printWindow.document.close();
}

export interface TicketTemplateConfig {
  businessName: string;
  taxIdLine?: string;
  subHeader: string;
  addressLine: string;
  phoneLine: string;
  footer: string;
}

const TICKET_TEMPLATE_KEY = 'hazuki_ticket_template';

export function getSavedTicketTemplate(): TicketTemplateConfig {
  try {
    const raw = localStorage.getItem(TICKET_TEMPLATE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return {
    businessName: 'HAZUKI POS',
    taxIdLine: 'RUT: 12.345.678-9',
    subHeader: 'Sushi & Comida Peruana',
    addressLine: 'Av. Quilín 6957, Peñalolén',
    phoneLine: 'WhatsApp: +56 9 5818 4425',
    footer: 'Gracias por su preferencia',
  };
}

export function saveTicketTemplate(template: TicketTemplateConfig): void {
  localStorage.setItem(TICKET_TEMPLATE_KEY, JSON.stringify(template));
  api.post('/printers/config', { ticketTemplate: template }).catch(() => {});
}

export async function printTicket(ticket: PrintableTicket, customConfig?: PrinterConfig): Promise<string> {
  const config = customConfig || getSavedPrinterConfig();
  const tpl = getSavedTicketTemplate();
  const mergedTicket: PrintableTicket = {
    ...ticket,
    header: ticket.header && ticket.header !== 'HAZUKI POS' ? ticket.header : tpl.businessName,
    subHeader: [tpl.subHeader, tpl.taxIdLine, tpl.addressLine, tpl.phoneLine, ticket.subHeader].filter(Boolean).join('\n'),
    footer: ticket.footer && ticket.footer !== 'Gracias por su preferencia' ? ticket.footer : tpl.footer,
  };

  if (config.type === 'usb') {
    const res = await api.post('/printers/print-ticket', {
      ...mergedTicket,
      connectionType: 'usb',
      deviceName: config.deviceName,
      paperWidth: config.paperWidth || 58,
      openDrawer: config.openDrawer ?? false,
    });
    return res.data?.message || 'Se imprimió bien y correctamente.';
  }

  if (config.type === 'network' && config.host) {
    const res = await api.post('/printers/print-ticket', {
      ...mergedTicket,
      connectionType: 'network',
      host: config.host,
      port: config.port || 9100,
      paperWidth: config.paperWidth,
      openDrawer: config.openDrawer ?? false,
    });
    return res.data?.message || 'Se imprimió bien y correctamente.';
  }

  if (config.type === 'bluetooth') {
    await printViaBluetooth(mergedTicket, config.paperWidth);
    return 'Se imprimió bien y correctamente por Bluetooth.';
  }

  printViaSystemDialog(mergedTicket, config.paperWidth);
  return 'Se abrió el diálogo de impresión del sistema.';
}
