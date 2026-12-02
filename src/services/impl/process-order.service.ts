/* eslint-disable no-await-in-loop */
import {eq} from 'drizzle-orm';
import {orders} from '@/db/schema.js';
import {type Database} from '@/db/type.js';
import {type ProductHandlerFactory} from '@/services/product-handlers/product-handler.factory.js';

export class ProcessOrderService {
	private readonly db: Database;

	private readonly productHandlerFactory: ProductHandlerFactory;

	public constructor({db, productHandlerFactory}: {
		db: Database;
		productHandlerFactory: ProductHandlerFactory;
	}) {
		this.db = db;
		this.productHandlerFactory = productHandlerFactory;
	}

	public async processOrder(orderId: number): Promise<number> {
		const now = new Date();
		const order = (await this.db.query.orders
			.findFirst({
				where: eq(orders.id, orderId),
				with: {
					products: {
						columns: {},
						with: {
							product: true,
						},
					},
				},
			}))!;
		const {products: productList} = order;

		for (const {product} of productList) {
			const handler = this.productHandlerFactory.getHandler(product.type);
			if (handler) {
				await handler.handle(product, now);
			}
		}

		return order.id;
	}
}
