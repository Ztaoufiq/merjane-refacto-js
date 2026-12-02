import {eq} from 'drizzle-orm';
import {orders, type Product} from '@/db/schema.js';
import {type Database} from '@/db/type.js';

export type OrderWithProducts = {
	id: number;
	products: Array<{
		product: Product;
	}>;
};

export type OrderRepository = {
	findWithProducts(orderId: number): Promise<OrderWithProducts | undefined>;
};

export class DrizzleOrderRepository implements OrderRepository {
	private readonly db: Database;

	public constructor({db}: {db: Database}) {
		this.db = db;
	}

	public async findWithProducts(orderId: number): Promise<OrderWithProducts | undefined> {
		return this.db.query.orders.findFirst({
			where: eq(orders.id, orderId),
			with: {
				products: {
					columns: {},
					with: {
						product: true,
					},
				},
			},
		});
	}
}
