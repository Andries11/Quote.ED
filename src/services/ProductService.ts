import { ProductRepository } from '../repositories/ProductRepository';
import { MaterialRepository } from '../repositories/MaterialRepository';
import { Database } from '../infra/Database';
import { NotFoundError, ValidationError } from '../domain/errors';
import { Money } from '../domain/Money';
import { Validators } from './Validators';
import { ProductionRules } from './ProductionRules';
import type { ProductionUnitRepository } from '../repositories/ProductionUnitRepository';
import type { Product, ProductInput, ProductMaterial } from '../domain/types';

export class ProductService {
  constructor(private readonly repo: ProductRepository, private readonly materials: MaterialRepository, private readonly database: Database, private readonly units: ProductionUnitRepository) {}

  create(input: ProductInput): Product { return this.repo.create(this.clean(input)); }
  update(id: number, input: ProductInput): Product { this.get(id); this.repo.update(id, this.clean(input)); return this.get(id); }
  get(id: number): Product { const p = this.repo.get(id); if (!p) throw new NotFoundError('Product', id); return p; }
  /** Powers the quote builder type-ahead. */
  search(text = '', includeInactive = false): Product[] { return this.repo.search(text, includeInactive); }
  deactivate(id: number): void { this.get(id); this.repo.setActive(id, false); }
  reactivate(id: number): void { this.get(id); this.repo.setActive(id, true); }

  getMaterials(productId: number): ProductMaterial[] { this.get(productId); return this.repo.getMaterials(productId); }

  /** Replaces the product's material recipe. Materials are internal and never reach customer PDFs. */
  setMaterials(productId: number, rows: { materialId: number; quantityRequired: string }[]): ProductMaterial[] {
    this.get(productId);
    const seen = new Set<number>();
    const clean = rows.map(r => {
      if (!this.materials.get(r.materialId)) throw new NotFoundError('Material', r.materialId);
      if (seen.has(r.materialId)) throw new ValidationError('A material can only be listed once per product.');
      seen.add(r.materialId);
      let q: Money;
      try { q = Money.of(r.quantityRequired); } catch { throw new ValidationError('Material quantity is not a valid number.'); }
      if (!q.gt(Money.zero())) throw new ValidationError('Material quantity must be greater than zero.');
      return { materialId: r.materialId, quantityRequired: r.quantityRequired.trim() };
    });
    this.database.transaction(() => this.repo.replaceMaterials(productId, clean));
    return this.repo.getMaterials(productId);
  }

  /**
   * Works out the cost and the selling price (ticket #255). With a cost typed, price = cost + profit; with none, the typed price stands (older products).
   * @param i the typed product
   * @returns the cost ('' when none) and the price to store
   */
  private costAndPrice(i: ProductInput): { defaultUnitCost: string; defaultUnitPrice: string } {
    if (!(i.defaultUnitCost ?? '').trim()) return { defaultUnitCost: '', defaultUnitPrice: Validators.amount(i.defaultUnitPrice, 'Unit price') };
    if (!(i.profit ?? '').trim()) throw new ValidationError('Profit is needed when a cost is given (type 0 for none).');
    const cost = Validators.amount(i.defaultUnitCost, 'Cost'), profit = Validators.amount(i.profit, 'Profit');
    return { defaultUnitCost: cost, defaultUnitPrice: Money.of(cost).plus(Money.of(profit)).toString() };
  }

  private clean(i: ProductInput): ProductInput {
    return {
      name: Validators.required(i.name, 'Product name'), description: (i.description ?? '').trim(),
      ...this.costAndPrice(i), unitLabel: (i.unitLabel ?? '').trim() || 'each',
      defaultProductionValue: ProductionRules.time(i.defaultProductionValue), defaultProductionUnit: ProductionRules.unit(this.units, i.defaultProductionUnit),
    };
  }
}
