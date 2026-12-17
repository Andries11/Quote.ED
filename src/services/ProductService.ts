import { ProductRepository } from '../repositories/ProductRepository';
import { MaterialRepository } from '../repositories/MaterialRepository';
import { Database } from '../infra/Database';
import { NotFoundError, ValidationError } from '../domain/errors';
import { Money } from '../domain/Money';
import { Validators } from './Validators';
import { ProductionRules } from './ProductionRules';
import type { ProductionUnitRepository } from '../repositories/ProductionUnitRepository';
import type { Product, ProductInput, ProductMaterial } from '../domain/types';

/** Products: add, change, look up and deactivate, with their selling price, private cost and private material recipe. */
export class ProductService {
  /**
   * @param repo where products are stored
   * @param materials where materials are stored (to check a recipe)
   * @param database the connection, for all-or-nothing changes
   * @param units the master list of production units
   */
  constructor(private readonly repo: ProductRepository, private readonly materials: MaterialRepository, private readonly database: Database, private readonly units: ProductionUnitRepository) {}

  /**
   * Adds a product after cleaning and checking the input.
   * @param input the product as the screen sent it
   * @returns the new product
   */
  create(input: ProductInput): Product { return this.repo.create(this.clean(input)); }
  /**
   * Changes a product after cleaning and checking the input.
   * @param id the product
   * @param input the product as the screen sent it
   * @returns the product after the change
   */
  update(id: number, input: ProductInput): Product { this.get(id); this.repo.update(id, this.clean(input)); return this.get(id); }
  /**
   * @param id the product
   * @returns that product
   * @throws NotFoundError when there is no such product
   */
  get(id: number): Product { const p = this.repo.get(id); if (!p) throw new NotFoundError('Product', id); return p; }
  /**
   * Powers the quote builder type-ahead.
   * @param text what to look for ('' matches every product)
   * @param includeInactive true to include deactivated products
   * @returns the matching products, alphabetical, at most 500
   */
  search(text = '', includeInactive = false): Product[] { return this.repo.search(text, includeInactive); }
  /**
   * Deactivates a product; it is never deleted, so quotes that use it keep their link.
   * @param id the product
   */
  deactivate(id: number): void { this.get(id); this.repo.setActive(id, false); }
  /**
   * Makes a deactivated product active again.
   * @param id the product
   */
  reactivate(id: number): void { this.get(id); this.repo.setActive(id, true); }

  /**
   * @param productId the product
   * @returns the product's material recipe
   */
  getMaterials(productId: number): ProductMaterial[] { this.get(productId); return this.repo.getMaterials(productId); }

  /**
   * Replaces the product's material recipe. Materials are internal and never reach customer PDFs.
   * @param productId the product
   * @param rows each material once, with a quantity above zero
   * @returns the recipe as saved
   */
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

  /**
   * Trims and checks what the screen sent: the name is required, cost and price are worked out, and the production time and unit are checked.
   * @param i the product as the screen sent it
   * @returns the values to store
   */
  private clean(i: ProductInput): ProductInput {
    return {
      name: Validators.required(i.name, 'Product name'), description: (i.description ?? '').trim(),
      ...this.costAndPrice(i), unitLabel: (i.unitLabel ?? '').trim() || 'each',
      defaultProductionValue: ProductionRules.time(i.defaultProductionValue, 'defaultProductionValue'), defaultProductionUnit: ProductionRules.unit(this.units, i.defaultProductionUnit, 'defaultProductionUnit'),
    };
  }
}
