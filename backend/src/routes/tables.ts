import { Router, Response } from 'express';
import { Table, Order, OrderItem, Product } from '../models';
import { Op } from 'sequelize';
import { authenticateToken, requireRole, AuthRequest } from '../middleware/auth';

const router = Router();

// GET /api/tables
router.get('/', async (req, res) => {
  try {
    const tables = await Table.findAll({ order: [['number', 'ASC']] });
    
    // Fetch active order for each table to know what is missing
    const tablesWithOrder = await Promise.all(tables.map(async (table) => {
      const activeOrder = await Order.findOne({
        where: {
          table_id: table.id,
          [Op.not]: [
            { status: 'cancelled' },
            { status: 'delivered', payment_status: 'paid' }
          ]
        },
        order: [['created_at', 'DESC']]
      });
      return {
        ...table.toJSON(),
        active_order: activeOrder ? activeOrder.toJSON() : null
      };
    }));

    res.json(tablesWithOrder);
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
});

// POST /api/tables
router.post('/', authenticateToken, requireRole(['admin']), async (req: AuthRequest, res: Response) => {
  try {
    const { number, capacity } = req.body;
    const table = await Table.create({ number, capacity, status: 'available' });
    res.status(201).json(table);
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
});

// GET /api/tables/:id/active-order
router.get('/:id/active-order', authenticateToken, requireRole(['admin', 'waiter', 'cashier']), async (req: AuthRequest, res: Response) => {
  try {
    const order = await Order.findOne({
      where: {
        table_id: req.params.id,
        [Op.not]: [
          { status: 'cancelled' },
          { status: 'delivered', payment_status: 'paid' }
        ]
      },
      include: [{ model: OrderItem, as: 'order_items', include: [{ model: Product, as: 'product' }] }],
      order: [['created_at', 'DESC']]
    });
    
    if (!order) {
      res.status(404).json({ message: 'No active order found for this table' });
      return;
    }
    
    res.json(order);
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
});

// PATCH /api/tables/:id/status
router.patch('/:id/status', authenticateToken, requireRole(['admin', 'waiter', 'cashier']), async (req: AuthRequest, res: Response) => {
  try {
    const { status, force } = req.body;
    const table = await Table.findByPk(req.params.id);
    if (!table) {
      res.status(404).json({ message: 'Mesa no encontrada' });
      return;
    }

    // Reglas de liberación segura de mesa (Casos A, B y C)
    if (status === 'available') {
      const activeOrders = await Order.findAll({
        where: {
          table_id: table.id,
          status: { [Op.ne]: 'cancelled' },
          payment_status: { [Op.ne]: 'paid' }
        }
      });

      if (activeOrders.length > 0) {
        const canForce = (req.user?.role === 'admin' || req.user?.role === 'cashier') && force === true;
        if (!canForce) {
          res.status(409).json({
            message: 'No se puede liberar la mesa: tiene pedidos activos en Cocina/Barra. Primero deben ser rechazados desde KDS o cobrados en Caja.'
          });
          return;
        }
      }
    }

    table.status = status;
    await table.save();
    res.json(table);
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
});

// PUT /api/tables/:id
router.put('/:id', authenticateToken, requireRole(['admin']), async (req: AuthRequest, res: Response) => {
  try {
    const { number, capacity } = req.body;
    const table = await Table.findByPk(req.params.id);
    if (!table) {
      res.status(404).json({ message: 'Table not found' });
      return;
    }
    table.number = number;
    table.capacity = capacity;
    await table.save();
    res.json(table);
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
});

// DELETE /api/tables/:id
router.delete('/:id', authenticateToken, requireRole(['admin']), async (req: AuthRequest, res: Response) => {
  try {
    const table = await Table.findByPk(req.params.id);
    if (!table) {
      res.status(404).json({ message: 'Table not found' });
      return;
    }
    await table.destroy();
    res.json({ message: 'Table deleted successfully' });
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
});

// POST /api/tables/transfer - Cambiar pedido activo de una mesa a otra
router.post('/transfer', authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const { fromTableId, toTableId } = req.body;
    if (!fromTableId || !toTableId || fromTableId === toTableId) {
      return res.status(400).json({ message: 'Mesas de origen y destino inválidas' });
    }

    const fromTable = await Table.findByPk(fromTableId);
    const toTable = await Table.findByPk(toTableId);
    if (!fromTable || !toTable) {
      return res.status(404).json({ message: 'Mesa no encontrada' });
    }

    await Order.update(
      { table_id: Number(toTableId) },
      { where: { table_id: Number(fromTableId), payment_status: { [Op.ne]: 'paid' }, status: { [Op.ne]: 'cancelled' } } }
    );

    fromTable.status = 'available';
    toTable.status = 'occupied';
    await fromTable.save();
    await toTable.save();

    return res.json({ success: true, message: `Mesa #${fromTable.number} transferida a Mesa #${toTable.number}` });
  } catch (error: any) {
    return res.status(500).json({ message: error.message });
  }
});

// POST /api/tables/merge - Unir pedidos activos de una mesa origen dentro de una mesa destino
router.post('/merge', authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const { sourceTableId, targetTableId } = req.body;
    if (!sourceTableId || !targetTableId || sourceTableId === targetTableId) {
      return res.status(400).json({ message: 'Mesas de origen y destino inválidas' });
    }

    const sourceOrder = await Order.findOne({
      where: { table_id: Number(sourceTableId), payment_status: { [Op.ne]: 'paid' }, status: { [Op.ne]: 'cancelled' } }
    });
    const targetOrder = await Order.findOne({
      where: { table_id: Number(targetTableId), payment_status: { [Op.ne]: 'paid' }, status: { [Op.ne]: 'cancelled' } }
    });

    if (!sourceOrder || !targetOrder) {
      return res.status(404).json({ message: 'Ambas mesas deben tener un pedido activo para unirlas' });
    }

    await OrderItem.update({ order_id: targetOrder.id }, { where: { order_id: sourceOrder.id } });
    targetOrder.total = Number(targetOrder.total || 0) + Number(sourceOrder.total || 0);
    await targetOrder.save();

    sourceOrder.status = 'cancelled';
    await sourceOrder.save();

    await Table.update({ status: 'available' }, { where: { id: Number(sourceTableId) } });

    return res.json({ success: true, targetOrderId: targetOrder.id, message: 'Mesas unidas correctamente' });
  } catch (error: any) {
    return res.status(500).json({ message: error.message });
  }
});

// POST /api/tables/split-order - Dividir cuenta moviendo items seleccionados a un nuevo pedido en la misma mesa
router.post('/split-order', authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const { orderId, itemIds } = req.body;
    if (!orderId || !Array.isArray(itemIds) || itemIds.length === 0) {
      return res.status(400).json({ message: 'Se requiere orderId y al menos un itemId para dividir la cuenta' });
    }

    const originalOrder = await Order.findByPk(orderId);
    if (!originalOrder) return res.status(404).json({ message: 'Pedido no encontrado' });

    const itemsToMove = await OrderItem.findAll({
      where: { id: { [Op.in]: itemIds }, order_id: originalOrder.id }
    });
    if (itemsToMove.length === 0) {
      return res.status(400).json({ message: 'No se encontraron ítems válidos para dividir' });
    }

    const splitTotal = itemsToMove.reduce((sum, it: any) => sum + Number(it.price || 0) * Number(it.quantity || 1), 0);

    const newOrder = await Order.create({
      order_number: `${originalOrder.order_number}-DIV`,
      table_id: originalOrder.table_id,
      waiter_id: originalOrder.waiter_id,
      customer_name: originalOrder.customer_name,
      delivery_type: originalOrder.delivery_type,
      status: originalOrder.status,
      payment_status: 'pending',
      total: splitTotal
    } as any);

    await OrderItem.update({ order_id: newOrder.id }, { where: { id: { [Op.in]: itemIds } } });
    originalOrder.total = Math.max(0, Number(originalOrder.total || 0) - splitTotal);
    await originalOrder.save();

    return res.status(201).json({ success: true, newOrderId: newOrder.id, splitTotal });
  } catch (error: any) {
    return res.status(500).json({ message: error.message });
  }
});

export default router;
