import { Router, Request, Response } from 'express';
import { cloudSyncService } from '../services/syncService';

const router = Router();

router.get('/status', async (_req: Request, res: Response) => {
  try {
    const status = await cloudSyncService.getStatus();
    res.json(status);
  } catch (error: any) {
    res.status(500).json({ message: error?.message || 'Error obteniendo estado de sincronización' });
  }
});

router.post('/trigger', async (_req: Request, res: Response) => {
  try {
    const result = await cloudSyncService.syncNow();
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ message: error?.message || 'Error ejecutando sincronización' });
  }
});

router.post('/enqueue', async (req: Request, res: Response) => {
  try {
    const { entity, action, payload } = req.body || {};
    if (!entity || !action) {
      return res.status(400).json({ message: 'Se requiere entity y action' });
    }
    await cloudSyncService.enqueue(entity, action, payload ?? {});
    return res.json({ success: true });
  } catch (error: any) {
    return res.status(500).json({ message: error?.message || 'Error encolando evento de sincronización' });
  }
});

export default router;
