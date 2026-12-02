/* eslint-disable no-await-in-loop */
import {type OrderRepository} from '@/repositories/order.repository.js';
import {type ProductHandlerFactory} from '@/services/product-handlers/product-handler.factory.js';

export class ProcessOrderService {
	private readonly orderRepository: OrderRepository;

	private readonly productHandlerFactory: ProductHandlerFactory;

	public constructor({orderRepository, productHandlerFactory}: {
		orderRepository: OrderRepository;
		productHandlerFactory: ProductHandlerFactory;
	}) {
		this.orderRepository = orderRepository;
		this.productHandlerFactory = productHandlerFactory;
	}

	public async processOrder(orderId: number): Promise<number> {
		const now = new Date();
		const order = await this.orderRepository.findWithProducts(orderId);
		if (!order) {
			throw new Error(`Order ${orderId} not found`);
		}

		for (const {product} of order.products) {
			const handler = this.productHandlerFactory.getHandler(product.type);
			if (handler) {
				await handler.handle(product, now);
			}
		}

		return order.id;
	}
}
