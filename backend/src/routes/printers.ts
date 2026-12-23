import { Router, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import {
  buildEscPosTicket,
  sendToNetworkPrinter,
  listSystemPrinters,
  sendToUsbSystemPrinter,
  PrintTicketPayload,
} from '../services/printerService';

const router = Router();

const CONFIG_FILE = path.resolve(
  path.dirname(process.env.DB_STORAGE || path.resolve(process.cwd(), 'database.sqlite')),
  'printers-config.json'
);

interface StoredPrinterSettings {
  stations: {
    caja: { type: string; paperWidth: 58 | 80; deviceName?: string; host?: string; port?: number; openDrawer?: boolean };
    cocina?: { type: string; paperWidth: 58 | 80; deviceName?: string; host?: string; port?: number; openDrawer?: boolean };
    barra?: { type: string; paperWidth: 58 | 80; deviceName?: string; host?: string; port?: number; openDrawer?: boolean };
  };
  ticketTemplate?: Record<string, any>;
}

const DEFAULT_SETTINGS: StoredPrinterSettings = {
  stations: {
    caja: { type: 'usb', paperWidth: 58, port: 9100, openDrawer: false },
  },
};

function readPrinterSettings(): StoredPrinterSettings {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
      return {
        stations: { ...DEFAULT_SETTINGS.stations, ...(parsed.stations || {}) },
        ticketTemplate: parsed.ticketTemplate,
      };
    }
  } catch {
    // ignore corrupt config
  }
  return { ...DEFAULT_SETTINGS };
}

function writePrinterSettings(next: StoredPrinterSettings): void {
  fs.mkdirSync(path.dirname(CONFIG_FILE), { recursive: true });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(next, null, 2), 'utf8');
}

router.get('/config', (_req: Request, res: Response) => {
  return res.json({ success: true, ...readPrinterSettings() });
});

router.post('/config', (req: Request, res: Response) => {
  try {
    const current = readPrinterSettings();
    const { station, config, ticketTemplate } = req.body || {};
    const updated: StoredPrinterSettings = {
      stations: { ...current.stations },
      ticketTemplate: ticketTemplate !== undefined ? ticketTemplate : current.ticketTemplate,
    };
    if (station && config && ['caja', 'cocina', 'barra'].includes(station)) {
      (updated.stations as any)[station] = config;
    }
    writePrinterSettings(updated);
    return res.json({ success: true, ...updated });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || 'Error al guardar configuración' });
  }
});

router.get('/usb-list', async (_req: Request, res: Response) => {
  try {
    const result = await listSystemPrinters();
    return res.json({ success: true, ...result });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      printers: [],
      recommendedPrinter: null,
      message: error?.message || 'Error al listar impresoras USB',
    });
  }
});

router.post('/print-ticket', async (req: Request, res: Response) => {
  try {
    const payload = req.body as PrintTicketPayload & { station?: 'caja' | 'cocina' | 'barra' };
    if (!Array.isArray(payload.items)) {
      return res.status(400).json({ message: 'Se requiere items para imprimir' });
    }

    // Resolve station printer from centralized server config (with automatic fallback to Caja)
    const saved = readPrinterSettings();
    const stationKey = payload.station || 'caja';
    const stationCfg = (saved.stations as any)[stationKey] || saved.stations.caja;

    const effectiveType = payload.connectionType || (stationCfg?.type as 'usb' | 'network') || 'usb';
    const effectiveDevice = payload.deviceName || stationCfg?.deviceName;
    const effectiveHost = payload.host || stationCfg?.host;
    const effectivePort = payload.port || stationCfg?.port || 9100;
    const effectiveWidth = payload.paperWidth || stationCfg?.paperWidth || 58;

    const buffer = buildEscPosTicket({ ...payload, paperWidth: effectiveWidth });

    if (effectiveType === 'usb' || !effectiveHost) {
      const usedPrinter = await sendToUsbSystemPrinter(effectiveDevice, buffer);
      return res.json({
        success: true,
        deviceName: usedPrinter,
        message: `Se imprimió bien y correctamente en "${usedPrinter}".`,
      });
    }

    await sendToNetworkPrinter(effectiveHost, buffer, effectivePort);
    return res.json({
      success: true,
      message: `Se imprimió bien y correctamente en ${effectiveHost}:${effectivePort}.`,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Error al imprimir ticket en impresora térmica'
    });
  }
});

router.post('/test', async (req: Request, res: Response) => {
  try {
    const {
      connectionType = 'network',
      deviceName,
      host,
      port = 9100,
      paperWidth = 58,
      openDrawer = false,
      header = 'HAZUKI POS',
    } = req.body || {};

    const buffer = buildEscPosTicket({
      connectionType,
      deviceName,
      host,
      port,
      paperWidth,
      openDrawer,
      header,
      subHeader: `Prueba POS-5890F (${paperWidth}mm)`,
      items: [{ name: 'Prueba de impresion directa', quantity: 1, price: 0 }],
      total: 0,
      footer: 'TODO OK - Imprimio correctamente'
    });

    if (connectionType === 'usb') {
      const usedPrinter = await sendToUsbSystemPrinter(deviceName, buffer);
      return res.json({
        success: true,
        deviceName: usedPrinter,
        message: `Todo está bien: la prueba se imprimió bien y correctamente en "${usedPrinter}".`,
      });
    }

    if (!host) {
      return res.status(400).json({ message: 'Se requiere host (IP de impresora)' });
    }

    await sendToNetworkPrinter(host, buffer, port);
    return res.json({
      success: true,
      message: `Todo está bien: la prueba se imprimió bien y correctamente en ${host}:${port}.`,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'No se pudo conectar con la impresora'
    });
  }
});

export default router;
