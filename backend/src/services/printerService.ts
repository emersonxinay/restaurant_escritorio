import net from 'net';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

export interface TicketItem {
  name: string;
  quantity: number;
  price: number;
  notes?: string;
}

export interface PrintTicketPayload {
  connectionType?: 'network' | 'usb';
  deviceName?: string;
  host?: string;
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

function pickRecommendedThermalPrinter(printers: string[]): string | null {
  if (!printers.length) return null;
  const patterns = [/pos-?5890/i, /pos-?58/i, /58mm/i, /thermal/i, /receipt/i, /xp-?58/i, /gp-?58/i, /pos/i];
  for (const pattern of patterns) {
    const found = printers.find((name) => pattern.test(name));
    if (found) return found;
  }
  return printers[0];
}

export async function listSystemPrinters(): Promise<{ printers: string[]; recommendedPrinter: string | null }> {
  try {
    if (process.platform === 'win32') {
      const { stdout } = await execFileAsync('powershell.exe', [
        '-NoProfile',
        '-Command',
        'Get-Printer | Select-Object -ExpandProperty Name',
      ], { timeout: 4000 });
      const printers = stdout
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      return { printers, recommendedPrinter: pickRecommendedThermalPrinter(printers) };
    } else {
      const { stdout } = await execFileAsync('lpstat', ['-p'], { timeout: 3000 });
      const printers = stdout
        .split(/\r?\n/)
        .map((line) => {
          const match = line.match(/^printer\s+(\S+)/i);
          return match ? match[1] : '';
        })
        .filter(Boolean);
      return { printers, recommendedPrinter: pickRecommendedThermalPrinter(printers) };
    }
  } catch {
    return { printers: [], recommendedPrinter: null };
  }
}

export async function sendToUsbSystemPrinter(deviceName: string | undefined, data: Buffer): Promise<string> {
  let target = deviceName?.trim();
  if (!target) {
    const { recommendedPrinter } = await listSystemPrinters();
    target = recommendedPrinter || '';
  }
  if (!target) {
    throw new Error('No se detectó ninguna impresora USB instalada (POS-5890F). Conéctala y verifica el driver.');
  }

  const tmpFile = path.join(os.tmpdir(), `hazuki-ticket-${Date.now()}-${Math.random().toString(36).slice(2)}.bin`);
  fs.writeFileSync(tmpFile, data);

  try {
    if (process.platform === 'win32') {
      const psScript = `
$printerName = '${target.replace(/'/g, "''")}'
$filePath = '${tmpFile.replace(/'/g, "''")}'
$bytes = [System.IO.File]::ReadAllBytes($filePath)
$code = @"
using System;
using System.Runtime.InteropServices;
public class RawPrinterHelper {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Ansi)]
  public class DOCINFOA {
    [MarshalAs(UnmanagedType.LPStr)] public string pDocName;
    [MarshalAs(UnmanagedType.LPStr)] public string pOutputFile;
    [MarshalAs(UnmanagedType.LPStr)] public string pDataType;
  }
  [DllImport("winspool.Drv", EntryPoint="OpenPrinterA", SetLastError=true, CharSet=CharSet.Ansi)]
  public static extern bool OpenPrinter(string szPrinter, out IntPtr hPrinter, IntPtr pd);
  [DllImport("winspool.Drv", SetLastError=true)]
  public static extern bool ClosePrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint="StartDocPrinterA", SetLastError=true, CharSet=CharSet.Ansi)]
  public static extern bool StartDocPrinter(IntPtr hPrinter, Int32 level, [In, MarshalAs(UnmanagedType.LPStruct)] DOCINFOA di);
  [DllImport("winspool.Drv", SetLastError=true)]
  public static extern bool EndDocPrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", SetLastError=true)]
  public static extern bool StartPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", SetLastError=true)]
  public static extern bool EndPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", SetLastError=true)]
  public static extern bool WritePrinter(IntPtr hPrinter, byte[] pBytes, Int32 dwCount, out Int32 dwWritten);
  public static bool SendBytes(string szPrinterName, byte[] bytes) {
    IntPtr hPrinter;
    if (!OpenPrinter(szPrinterName, out hPrinter, IntPtr.Zero)) return false;
    var di = new DOCINFOA { pDocName = "Hazuki Ticket", pDataType = "RAW" };
    bool ok = false;
    if (StartDocPrinter(hPrinter, 1, di)) {
      if (StartPagePrinter(hPrinter)) {
        int written;
        ok = WritePrinter(hPrinter, bytes, bytes.Length, out written);
        EndPagePrinter(hPrinter);
      }
      EndDocPrinter(hPrinter);
    }
    ClosePrinter(hPrinter);
    return ok;
  }
}
"@
Add-Type -TypeDefinition $code -Language CSharp
if (-not [RawPrinterHelper]::SendBytes($printerName, $bytes)) {
  throw "No se pudo escribir en la impresora $printerName"
}
`;
      await execFileAsync('powershell.exe', ['-NoProfile', '-Command', psScript], { timeout: 6000 });
    } else {
      await execFileAsync('lp', ['-d', target, '-o', 'raw', tmpFile], { timeout: 5000 });
    }
    return target;
  } finally {
    try { fs.unlinkSync(tmpFile); } catch { /* ignore */ }
  }
}
