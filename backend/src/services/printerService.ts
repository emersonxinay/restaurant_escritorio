import net from 'net';

export interface TicketItem {
  name: string;
  quantity: number;
  price: number;
  notes?: string;
}

export interface PrintTicketPayload {
  host: string;
  port?: number;
  paperWidth?: 58 | 80;
  openDrawer?: boolean;
  header?: string;
  subHeader?: string;
  orderNumber?: string | number;
  tableName?: string;
  waiterName?: string;
  date?: string;
  items: TicketItem[];
  subtotal?: number;
  discount?: number;
  total: number;
  footer?: string;
}

// Standard ESC/POS command bytes compatible with Epson, Star, Bixolon, 3nStar, and generic 58/80mm printers
const ESC = 0x1b;
const GS = 0x1d;
const CMD = {
  INIT: Buffer.from([ESC, 0x40]),
  ALIGN_LEFT: Buffer.from([ESC, 0x61, 0x00]),
  ALIGN_CENTER: Buffer.from([ESC, 0x61, 0x01]),
  ALIGN_RIGHT: Buffer.from([ESC, 0x61, 0x02]),
  BOLD_ON: Buffer.from([ESC, 0x45, 0x01]),
  BOLD_OFF: Buffer.from([ESC, 0x45, 0x00]),
  DOUBLE_ON: Buffer.from([GS, 0x21, 0x11]),
  DOUBLE_OFF: Buffer.from([GS, 0x21, 0x00]),
  FEED_LINES: Buffer.from([ESC, 0x64, 0x04]),
  CUT_PARTIAL: Buffer.from([GS, 0x56, 0x42, 0x00]),
  OPEN_DRAWER: Buffer.from([ESC, 0x70, 0x00, 0x19, 0xfa]),
};

function sanitizeText(text: string): Buffer {
  // Replace common Spanish accents with ASCII equivalents for universal ESC/POS compatibility
  const normalized = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E\n]/g, '');
  return Buffer.from(normalized, 'ascii');
}

function formatLine(left: string, right: string, cols: number): string {
  const maxLeft = Math.max(1, cols - right.length - 1);
  const trimmedLeft = left.length > maxLeft ? left.slice(0, maxLeft) : left;
  const spaces = Math.max(1, cols - trimmedLeft.length - right.length);
  return `${trimmedLeft}${' '.repeat(spaces)}${right}\n`;
}

export function buildEscPosTicket(payload: PrintTicketPayload): Buffer {
  const cols = payload.paperWidth === 58 ? 32 : 48;
  const divider = `${'-'.repeat(cols)}\n`;
  const parts: Buffer[] = [CMD.INIT];

  parts.push(CMD.ALIGN_CENTER, CMD.BOLD_ON, CMD.DOUBLE_ON);
  parts.push(sanitizeText(`${payload.header || 'HAZUKI POS'}\n`));
  parts.push(CMD.DOUBLE_OFF, CMD.BOLD_OFF);

  if (payload.subHeader) {
    parts.push(sanitizeText(`${payload.subHeader}\n`));
  }
  parts.push(sanitizeText(divider));

  parts.push(CMD.ALIGN_LEFT);
  if (payload.orderNumber !== undefined) {
    parts.push(CMD.BOLD_ON, sanitizeText(`Pedido: #${payload.orderNumber}\n`), CMD.BOLD_OFF);
  }
  if (payload.tableName) {
    parts.push(sanitizeText(`Mesa: ${payload.tableName}\n`));
  }
  if (payload.waiterName) {
    parts.push(sanitizeText(`Atendido por: ${payload.waiterName}\n`));
  }
  parts.push(sanitizeText(`Fecha: ${payload.date || new Date().toLocaleString('es-CL')}\n`));
  parts.push(sanitizeText(divider));

  for (const item of payload.items) {
    const qtyName = `${item.quantity}x ${item.name}`;
    const amount = `$${Math.round(item.price * item.quantity).toLocaleString('es-CL')}`;
    parts.push(sanitizeText(formatLine(qtyName, amount, cols)));
    if (item.notes) {
      parts.push(sanitizeText(`  * ${item.notes}\n`));
    }
  }

  parts.push(sanitizeText(divider));
  if (payload.subtotal !== undefined) {
    parts.push(sanitizeText(formatLine('Subtotal:', `$${Math.round(payload.subtotal).toLocaleString('es-CL')}`, cols)));
  }
  if (payload.discount && payload.discount > 0) {
    parts.push(sanitizeText(formatLine('Descuento:', `-$${Math.round(payload.discount).toLocaleString('es-CL')}`, cols)));
  }
  parts.push(CMD.BOLD_ON);
  parts.push(sanitizeText(formatLine('TOTAL:', `$${Math.round(payload.total).toLocaleString('es-CL')}`, cols)));
  parts.push(CMD.BOLD_OFF);

  if (payload.footer) {
    parts.push(sanitizeText(divider), CMD.ALIGN_CENTER, sanitizeText(`${payload.footer}\n`));
  }

  parts.push(CMD.FEED_LINES, CMD.CUT_PARTIAL);
  if (payload.openDrawer) {
    parts.push(CMD.OPEN_DRAWER);
  }

  return Buffer.concat(parts);
}

export function sendToNetworkPrinter(host: string, data: Buffer, port = 9100, timeoutMs = 2500): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = new net.Socket();
    let settled = false;

    const finish = (err?: any) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (err) {
        const code = err?.code;
        if (code === 'ECONNREFUSED') {
          reject(new Error(`Impresora en ${host}:${port} rechazó la conexión. Verifica que el puerto ESC/POS (${port}) esté activo.`));
        } else if (code === 'EHOSTUNREACH' || code === 'ENETUNREACH') {
          reject(new Error(`No se alcanza la impresora (${host}). Verifica que esté encendida y en el mismo Wi-Fi/LAN.`));
        } else if (code === 'ENOTFOUND') {
          reject(new Error(`Dirección IP o nombre de impresora inválido: ${host}.`));
        } else {
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      } else {
        resolve();
      }
    };

    socket.setTimeout(timeoutMs);
    socket.on('timeout', () => finish(new Error(`Sin respuesta de la impresora ${host}:${port} (2.5s). Revisa si está apagada, sin cable de red o con otra IP.`)));
    socket.on('error', (err) => finish(err));

    socket.connect(port, host, () => {
      socket.write(data, (err) => {
        if (err) finish(err);
        else socket.end(() => finish());
      });
    });
  });
}
