import { Router, Response } from 'express';
import { QueryTypes } from 'sequelize';
import sequelize from '../config/database';
import { authenticateToken, AuthRequest } from '../middleware/auth';

const router = Router();
let billingReady = false;

async function ensureBillingTable() {
  if (billingReady) return;
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS electronic_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      country TEXT NOT NULL DEFAULT 'CL',
      doc_type TEXT NOT NULL DEFAULT 'boleta',
      folio TEXT NOT NULL,
      customer_tax_id TEXT,
      customer_name TEXT,
      total REAL NOT NULL,
      provider TEXT NOT NULL DEFAULT 'local',
      status TEXT NOT NULL DEFAULT 'issued_local',
      external_id TEXT,
      pdf_url TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);
  billingReady = true;
}

// GET /api/billing/documents
router.get('/documents', authenticateToken, async (_req: AuthRequest, res: Response) => {
  try {
    await ensureBillingTable();
    const docs = await sequelize.query(
      `SELECT * FROM electronic_documents ORDER BY id DESC LIMIT 100`,
      { type: QueryTypes.SELECT }
    );
    res.json(docs);
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
});

// POST /api/billing/emit - Emit SII (Chile) or SUNAT (Peru) Boleta / Factura
router.post('/emit', authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    await ensureBillingTable();
    const {
      order_id,
      country = process.env.BILLING_COUNTRY || 'CL', // 'CL' (SII) or 'PE' (SUNAT)
      doc_type = 'boleta', // 'boleta' | 'factura'
      customer_tax_id = '', // RUT (Chile) or RUC/DNI (Peru)
      customer_name = 'Consumidor Final',
      total
    } = req.body || {};

    if (!order_id || total === undefined) {
      return res.status(400).json({ message: 'Se requiere order_id y total' });
    }

    const prefix = doc_type === 'factura' ? (country === 'PE' ? 'F001' : '33') : (country === 'PE' ? 'B001' : '39');
    const countRows = await sequelize.query<{ cnt: number }>(
      `SELECT COUNT(*) as cnt FROM electronic_documents WHERE doc_type = :doc_type`,
      { replacements: { doc_type }, type: QueryTypes.SELECT }
    );
    const nextNumber = Number(countRows[0]?.cnt || 0) + 1;
    let folio = `${prefix}-${String(nextNumber).padStart(6, '0')}`;
    let status = 'issued_local';
    let externalId: string | null = null;
    let pdfUrl: string | null = null;
    const provider = process.env.BILLING_PROVIDER || 'local';

    // If external electronic billing API (Haulmer/OpenFactura for Chile or Nubefact for Peru) is configured
    if (process.env.BILLING_API_URL && process.env.BILLING_API_KEY) {
      try {
        const apiRes = await fetch(process.env.BILLING_API_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${process.env.BILLING_API_KEY}`
          },
          body: JSON.stringify({
            country,
            doc_type,
            folio,
            customer_tax_id,
            customer_name,
            total: Number(total),
            order_id
          })
        });
        if (apiRes.ok) {
          const data: any = await apiRes.json();
          folio = data.folio || folio;
          externalId = data.id || data.external_id || null;
          pdfUrl = data.pdf_url || data.enlace_del_pdf || null;
          status = 'issued_electronic';
        } else {
          status = 'pending_sync';
        }
      } catch {
        // Offline fallback: save locally as pending_sync so sales never stop
        status = 'pending_sync';
      }
    }

    await sequelize.query(
      `INSERT INTO electronic_documents
        (order_id, country, doc_type, folio, customer_tax_id, customer_name, total, provider, status, external_id, pdf_url)
       VALUES
        (:order_id, :country, :doc_type, :folio, :customer_tax_id, :customer_name, :total, :provider, :status, :externalId, :pdfUrl)`,
      {
        replacements: {
          order_id: Number(order_id),
          country,
          doc_type,
          folio,
          customer_tax_id,
          customer_name,
          total: Number(total),
          provider,
          status,
          externalId,
          pdfUrl
        },
        type: QueryTypes.INSERT
      }
    );

    return res.status(201).json({
      success: true,
      folio,
      country,
      doc_type,
      status,
      pdf_url: pdfUrl
    });
  } catch (error: any) {
    return res.status(500).json({ message: error.message || 'Error emitiendo comprobante electrónico' });
  }
});

export default router;
