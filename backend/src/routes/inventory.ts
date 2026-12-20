import { Router, Response } from 'express';
import { QueryTypes } from 'sequelize';
import sequelize from '../config/database';
import { authenticateToken, requireAdmin, AuthRequest } from '../middleware/auth';

const router = Router();
let tablesReady = false;

async function ensureInventoryTables() {
  if (tablesReady) return;
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS ingredients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      unit TEXT NOT NULL DEFAULT 'unidad',
      stock REAL NOT NULL DEFAULT 0,
      min_stock REAL NOT NULL DEFAULT 0,
      unit_cost REAL NOT NULL DEFAULT 0,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS product_recipes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      ingredient_id INTEGER NOT NULL,
      quantity REAL NOT NULL,
      UNIQUE(product_id, ingredient_id)
    )
  `);
  tablesReady = true;
}

// GET /api/inventory/ingredients
router.get('/ingredients', authenticateToken, async (_req: AuthRequest, res: Response) => {
  try {
    await ensureInventoryTables();
    const ingredients = await sequelize.query(
      `SELECT *, (stock <= min_stock) as low_stock FROM ingredients ORDER BY name ASC`,
      { type: QueryTypes.SELECT }
    );
    res.json(ingredients);
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
});

// POST /api/inventory/ingredients
router.post('/ingredients', authenticateToken, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    await ensureInventoryTables();
    const { name, unit = 'unidad', stock = 0, min_stock = 0, unit_cost = 0 } = req.body;
    if (!name) return res.status(400).json({ message: 'El nombre del insumo es requerido' });

    await sequelize.query(
      `INSERT INTO ingredients (name, unit, stock, min_stock, unit_cost)
       VALUES (:name, :unit, :stock, :min_stock, :unit_cost)`,
      {
        replacements: { name: String(name).trim(), unit, stock: Number(stock), min_stock: Number(min_stock), unit_cost: Number(unit_cost) },
        type: QueryTypes.INSERT
      }
    );
    return res.status(201).json({ success: true, message: 'Insumo creado' });
  } catch (error: any) {
    return res.status(500).json({ message: error.message });
  }
});

// PUT /api/inventory/ingredients/:id
router.put('/ingredients/:id', authenticateToken, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    await ensureInventoryTables();
    const { name, unit, stock, min_stock, unit_cost } = req.body;
    await sequelize.query(
      `UPDATE ingredients
       SET name = COALESCE(:name, name),
           unit = COALESCE(:unit, unit),
           stock = COALESCE(:stock, stock),
           min_stock = COALESCE(:min_stock, min_stock),
           unit_cost = COALESCE(:unit_cost, unit_cost),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = :id`,
      {
        replacements: {
          id: Number(req.params.id),
          name: name ?? null,
          unit: unit ?? null,
          stock: stock !== undefined ? Number(stock) : null,
          min_stock: min_stock !== undefined ? Number(min_stock) : null,
          unit_cost: unit_cost !== undefined ? Number(unit_cost) : null
        },
        type: QueryTypes.UPDATE
      }
    );
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
});

// GET /api/inventory/recipes/:productId
router.get('/recipes/:productId', authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    await ensureInventoryTables();
    const rows = await sequelize.query<any>(
      `SELECT r.id, r.product_id, r.ingredient_id, r.quantity,
              i.name as ingredient_name, i.unit, i.unit_cost,
              (r.quantity * i.unit_cost) as line_cost
       FROM product_recipes r
       JOIN ingredients i ON i.id = r.ingredient_id
       WHERE r.product_id = :productId`,
      { replacements: { productId: Number(req.params.productId) }, type: QueryTypes.SELECT }
    );
    const totalCost = rows.reduce((sum, r) => sum + Number(r.line_cost || 0), 0);
    res.json({ items: rows, totalCost });
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
});

// POST /api/inventory/recipes/:productId
router.post('/recipes/:productId', authenticateToken, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    await ensureInventoryTables();
    const productId = Number(req.params.productId);
    const { items } = req.body; // [{ ingredient_id, quantity }]
    if (!Array.isArray(items)) return res.status(400).json({ message: 'items debe ser un arreglo' });

    await sequelize.query(`DELETE FROM product_recipes WHERE product_id = :productId`, {
      replacements: { productId },
      type: QueryTypes.DELETE
    });

    for (const item of items) {
      if (!item.ingredient_id || Number(item.quantity) <= 0) continue;
      await sequelize.query(
        `INSERT INTO product_recipes (product_id, ingredient_id, quantity) VALUES (:productId, :ingredientId, :quantity)`,
        {
          replacements: { productId, ingredientId: Number(item.ingredient_id), quantity: Number(item.quantity) },
          type: QueryTypes.INSERT
        }
      );
    }
    return res.json({ success: true });
  } catch (error: any) {
    return res.status(500).json({ message: error.message });
  }
});

// POST /api/inventory/deduct-order/:orderId
router.post('/deduct-order/:orderId', authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    await ensureInventoryTables();
    const orderItems = await sequelize.query<{ product_id: number; quantity: number }>(
      `SELECT product_id, quantity FROM order_items WHERE order_id = :orderId`,
      { replacements: { orderId: Number(req.params.orderId) }, type: QueryTypes.SELECT }
    );

    let deductedIngredients = 0;
    for (const oi of orderItems) {
      const recipe = await sequelize.query<{ ingredient_id: number; quantity: number }>(
        `SELECT ingredient_id, quantity FROM product_recipes WHERE product_id = :productId`,
        { replacements: { productId: oi.product_id }, type: QueryTypes.SELECT }
      );
      for (const r of recipe) {
        await sequelize.query(
          `UPDATE ingredients SET stock = stock - :qty, updated_at = CURRENT_TIMESTAMP WHERE id = :ingredientId`,
          { replacements: { qty: Number(r.quantity) * Number(oi.quantity), ingredientId: r.ingredient_id }, type: QueryTypes.UPDATE }
        );
        deductedIngredients++;
      }
    }
    res.json({ success: true, deductedIngredients });
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
});

export default router;
