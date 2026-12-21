import sequelize from '../config/database';
import { QueryTypes } from 'sequelize';

interface SyncEventRow {
  id: number;
  entity: string;
  action: string;
  payload: string;
  attempts: number;
  created_at: string;
}

class CloudSyncService {
  private timer: NodeJS.Timeout | null = null;
  private isSyncing = false;
  private lastSyncAt: string | null = null;
  private lastError: string | null = null;

  async init(): Promise<void> {
    await sequelize.query(`
      CREATE TABLE IF NOT EXISTS sync_queue (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        entity TEXT NOT NULL,
        action TEXT NOT NULL,
        payload TEXT NOT NULL,
        attempts INTEGER DEFAULT 0,
        synced_at TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `);

    if (!this.timer) {
      // Attempt cloud sync every 30 seconds when CLOUD_SYNC_URL is configured
      this.timer = setInterval(() => {
        this.syncNow().catch(() => {});
      }, 30_000);
    }
  }

  async enqueue(entity: string, action: string, payload: unknown): Promise<void> {
    await sequelize.query(
      `INSERT INTO sync_queue (entity, action, payload) VALUES (:entity, :action, :payload)`,
      {
        replacements: {
          entity,
          action,
          payload: JSON.stringify(payload)
        },
        type: QueryTypes.INSERT
      }
    );
    // Opportunistic immediate sync when cloud URL is configured
    if (process.env.CLOUD_SYNC_URL) {
      this.syncNow().catch(() => {});
    }
  }

  async getStatus() {
    const rows = await sequelize.query<{ pending: number }>(
      `SELECT COUNT(*) as pending FROM sync_queue WHERE synced_at IS NULL`,
      { type: QueryTypes.SELECT }
    );
    return {
      configured: Boolean(process.env.CLOUD_SYNC_URL),
      cloudUrl: process.env.CLOUD_SYNC_URL || null,
      isSyncing: this.isSyncing,
      pendingCount: Number(rows[0]?.pending || 0),
      lastSyncAt: this.lastSyncAt,
      lastError: this.lastError
    };
  }

  async syncNow(): Promise<{ synced: number; pending: number; error?: string }> {
    const cloudUrl = process.env.CLOUD_SYNC_URL;
    if (!cloudUrl || this.isSyncing) {
      const status = await this.getStatus();
      return { synced: 0, pending: status.pendingCount };
    }

    this.isSyncing = true;
    let synced = 0;

    try {
      const pendingRows = await sequelize.query<SyncEventRow>(
        `SELECT id, entity, action, payload, attempts, created_at
         FROM sync_queue
         WHERE synced_at IS NULL
         ORDER BY id ASC
         LIMIT 50`,
        { type: QueryTypes.SELECT }
      );

      for (const row of pendingRows) {
        const response = await fetch(`${cloudUrl.replace(/\/$/, '')}/api/sync/ingest`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(process.env.CLOUD_SYNC_TOKEN ? { Authorization: `Bearer ${process.env.CLOUD_SYNC_TOKEN}` } : {})
          },
          body: JSON.stringify({
            tenant_id: process.env.TENANT_ID || 'default',
            branch_id: process.env.BRANCH_ID || 'main',
            entity: row.entity,
            action: row.action,
            payload: JSON.parse(row.payload),
            createdAt: row.created_at
          })
        });

        if (!response.ok) {
          throw new Error(`Cloud sync HTTP ${response.status}`);
        }

        await sequelize.query(
          `UPDATE sync_queue SET synced_at = CURRENT_TIMESTAMP WHERE id = :id`,
          { replacements: { id: row.id }, type: QueryTypes.UPDATE }
        );
        synced++;
      }

      this.lastSyncAt = new Date().toISOString();
      this.lastError = null;
    } catch (err: any) {
      this.lastError = err?.message || 'Error de conexión con la nube';
    } finally {
      this.isSyncing = false;
    }

    const status = await this.getStatus();
    return { synced, pending: status.pendingCount, ...(this.lastError ? { error: this.lastError } : {}) };
  }
}

export const cloudSyncService = new CloudSyncService();
