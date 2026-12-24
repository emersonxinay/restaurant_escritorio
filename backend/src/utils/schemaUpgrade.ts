import fs from 'fs';
import path from 'path';
import { DataTypes, Sequelize } from 'sequelize';

const MAX_BACKUPS = 10;

type MissingColumn = { table: string; column: string; attribute: any };

function backupSqliteFile(storage: string): string | null {
  if (!storage || !fs.existsSync(storage)) return null;
  const backupDir = path.join(path.dirname(storage), 'backups');
  fs.mkdirSync(backupDir, { recursive: true });

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const target = path.join(backupDir, `database-${stamp}.sqlite`);
  fs.copyFileSync(storage, target);

  const old = fs
    .readdirSync(backupDir)
    .filter((f) => f.startsWith('database-') && f.endsWith('.sqlite'))
    .sort()
    .reverse()
    .slice(MAX_BACKUPS);
  for (const f of old) {
    try { fs.unlinkSync(path.join(backupDir, f)); } catch { /* ignore */ }
  }
  return target;
}

/**
 * Upgrades an existing database in place after an app update without touching data:
 * creates missing tables and ADDs missing columns (never drops or alters existing ones).
 * A copy of the database file is saved first whenever a change is needed.
 */
export async function upgradeSchemaSafely(sequelize: Sequelize): Promise<void> {
  const qi = sequelize.getQueryInterface();
  const existingTables = new Set(
    (await qi.showAllTables()).map((t: any) => (typeof t === 'string' ? t : t.tableName))
  );

  const missingColumns: MissingColumn[] = [];
  let hasMissingTables = false;

  for (const model of Object.values(sequelize.models)) {
    const table = model.getTableName() as unknown as string;
    if (!existingTables.has(table)) {
      hasMissingTables = true;
      continue;
    }
    const description = await qi.describeTable(table);
    for (const attribute of Object.values(model.getAttributes()) as any[]) {
      const column = attribute.field || attribute.fieldName;
      if (attribute.type instanceof DataTypes.VIRTUAL) continue;
      if (!description[column]) missingColumns.push({ table, column, attribute });
    }
  }

  if (missingColumns.length > 0 || hasMissingTables) {
    const storage = (sequelize as any).options?.storage as string;
    const backup = backupSqliteFile(storage);
    if (backup) console.log(`✓ Database backup before upgrade: ${backup}`);
  }

  // Only creates tables that don't exist yet; existing tables are left untouched.
  await sequelize.sync();

  for (const { table, column, attribute } of missingColumns) {
    const definition: any = {
      type: attribute.type,
      allowNull: attribute.allowNull !== false || attribute.defaultValue === undefined,
    };
    const dv = attribute.defaultValue;
    if (dv !== undefined && typeof dv !== 'function' && !(dv instanceof DataTypes.ABSTRACT)) {
      definition.defaultValue = dv;
    }
    // SQLite cannot add UNIQUE/PRIMARY KEY columns via ALTER TABLE, so those constraints are skipped.
    await qi.addColumn(table, column, definition);
    console.log(`✓ Added column ${table}.${column}`);
  }
}
