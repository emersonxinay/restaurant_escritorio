import { Router, Request, Response } from 'express';
import { buildEscPosTicket, sendToNetworkPrinter, PrintTicketPayload } from '../services/printerService';

const router = Router();

router.post('/print-ticket', async (req: Request, res: Response) => {
  try {
    const payload = req.body as PrintTicketPayload;
    if (!payload.host || !Array.isArray(payload.items)) {
      return res.status(400).json({ message: 'Se requiere host (IP de impresora) e items' });
    }

    const buffer = buildEscPosTicket(payload);
    await sendToNetworkPrinter(payload.host, buffer, payload.port || 9100);
    return res.json({ success: true, message: `Ticket enviado a ${payload.host}:${payload.port || 9100}` });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Error al imprimir ticket en impresora térmica'
    });
  }
});

router.post('/test', async (req: Request, res: Response) => {
  try {
    const { host, port = 9100, paperWidth = 80, openDrawer = false } = req.body || {};
    if (!host) {
      return res.status(400).json({ message: 'Se requiere host (IP de impresora)' });
    }

    const buffer = buildEscPosTicket({
      host,
      port,
      paperWidth,
      openDrawer,
      header: 'HAZUKI POS',
      subHeader: `Prueba de Impresora (${paperWidth}mm)`,
      items: [{ name: 'Prueba de conexion ESC/POS', quantity: 1, price: 0 }],
      total: 0,
      footer: 'Impresora configurada correctamente'
    });

    await sendToNetworkPrinter(host, buffer, port);
    return res.json({ success: true, message: `Prueba enviada a ${host}:${port}` });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'No se pudo conectar con la impresora'
    });
  }
});

export default router;
