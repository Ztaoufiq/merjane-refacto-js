import {eq} from 'drizzle-orm';
import {products, type Product} from '@/db/schema.js';
import {type Database} from '@/db/type.js';

export type ProductRepository = {
	save(product: Product): Promise<void>;
};

export class DrizzleProductRepository implements ProductRepository {
	private readonly db: Database;

	public constructor({db}: {db: Database}) {
		this.db = db;
	}

	public async save(product: Product): Promise<void> {
		await this.db.update(products).set(product).where(eq(products.id, product.id));
	}
}
