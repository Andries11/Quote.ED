import { BaseRepository } from './BaseRepository';
import type { Product, ProductInput, ProductMaterial } from '../domain/types';

type Row = Omit<Product, 'active'> & { active: number };
const toProduct = (r: Row): Product => ({ ...r, active: r.active === 1 });

export class ProductRepository extends BaseRepository {
  create(p: ProductInput): Product {
    const info = this.db.prepare(`INSERT INTO product (name, description, defaultUnitPrice, defaultUnitCost, unitLabel, defaultProductionValue, defaultProductionUnit)
      VALUES (@name, @description, @defaultUnitPrice, @defaultUnitCost, @unitLabel, @defaultProductionValue, @defaultProductionUnit)`).run(p);
    return this.get(Number(info.lastInsertRowid))!;
  }
  update(id: number, p: ProductInput): void {
    this.db.prepare(`UPDATE product SET name=@name, description=@description, defaultUnitPrice=@defaultUnitPrice, defaultUnitCost=@defaultUnitCost, unitLabel=@unitLabel,
      defaultProductionValue=@defaultProductionValue, defaultProductionUnit=@defaultProductionUnit WHERE id=@id`).run({ ...p, id });
  }
  get(id: number): Product | null {
    const r = this.db.prepare('SELECT * FROM product WHERE id = ?').get(id) as Row | undefined;
    return r ? toProduct(r) : null;
  }
  search(text = '', includeInactive = false): Product[] {
    const rows = this.db.prepare(`SELECT * FROM product WHERE (name LIKE @q ESCAPE '\\' OR description LIKE @q ESCAPE '\\')
      AND (@all = 1 OR active = 1) ORDER BY name COLLATE NOCASE LIMIT 500`).all({ q: this.like(text), all: includeInactive ? 1 : 0 }) as Row[];
    return rows.map(toProduct);
  }
  setActive(id: number, active: boolean): void {
    this.db.prepare('UPDATE product SET active = ? WHERE id = ?').run(active ? 1 : 0, id);
  }

  getMaterials(productId: number): ProductMaterial[] {
    return this.db.prepare(`SELECT pm.id, pm.productId, pm.materialId, pm.quantityRequired, m.name AS materialName, m.unitOfMeasure
      FROM product_material pm JOIN material m ON m.id = pm.materialId WHERE pm.productId = ? ORDER BY m.name COLLATE NOCASE`).all(productId) as ProductMaterial[];
  }
  /** Replaces the whole recipe for a product. Call inside a transaction. */
  replaceMaterials(productId: number, rows: { materialId: number; quantityRequired: string }[]): void {
    this.db.prepare('DELETE FROM product_material WHERE productId = ?').run(productId);
    const ins = this.db.prepare('INSERT INTO product_material (productId, materialId, quantityRequired) VALUES (?, ?, ?)');
    for (const r of rows) ins.run(productId, r.materialId, r.quantityRequired);
  }
}
