import {
	beforeEach, describe, expect, it, vi,
} from 'vitest';
import {mockDeep, type DeepMockProxy} from 'vitest-mock-extended';
import {ProcessOrderService} from './process-order.service.js';
import {type Product} from '@/db/schema.js';
import {type OrderRepository, type OrderWithProducts} from '@/repositories/order.repository.js';
import {type ProductHandler} from '@/services/product-handlers/product-handler.js';
import {type ProductHandlerFactory} from '@/services/product-handlers/product-handler.factory.js';

function createProduct(overrides: Partial<Product>): Product {
	return {
		id: 1,
		leadTime: 0,
		available: 1,
		type: 'NORMAL',
		name: 'Product',
		expiryDate: null,
		seasonStartDate: null,
		seasonEndDate: null,
		...overrides,
	};
}

function createOrder(id: number, products: Product[]): OrderWithProducts {
	return {
		id,
		products: products.map(product => ({product})),
	};
}

function createHandler() {
	return {handle: vi.fn<ProductHandler['handle']>()};
}

describe('ProcessOrderService', () => {
	let orderRepository: DeepMockProxy<OrderRepository>;
	let productHandlerFactory: DeepMockProxy<ProductHandlerFactory>;
	let service: ProcessOrderService;

	beforeEach(() => {
		orderRepository = mockDeep<OrderRepository>();
		productHandlerFactory = mockDeep<ProductHandlerFactory>();
		service = new ProcessOrderService({orderRepository, productHandlerFactory});
	});

	it('should return the order id', async () => {
		orderRepository.findWithProducts.mockResolvedValue(createOrder(42, []));

		const orderId = await service.processOrder(42);

		expect(orderId).toBe(42);
		expect(orderRepository.findWithProducts).toHaveBeenCalledWith(42);
	});

	it('should delegate each product to its handler with the same computed now', async () => {
		const received: Array<{product: Product; now: Date}> = [];
		const handler = {
			handle: vi.fn(async (product: Product, now: Date) => {
				received.push({product, now});
			}),
		};
		productHandlerFactory.getHandler.mockReturnValue(handler);
		const first = createProduct({id: 1});
		const second = createProduct({id: 2});
		orderRepository.findWithProducts.mockResolvedValue(createOrder(7, [first, second]));

		await service.processOrder(7);

		expect(productHandlerFactory.getHandler).toHaveBeenCalledTimes(2);
		expect(handler.handle).toHaveBeenCalledTimes(2);
		expect(handler.handle).toHaveBeenNthCalledWith(1, first, expect.any(Date));
		expect(handler.handle).toHaveBeenNthCalledWith(2, second, expect.any(Date));
		expect(received).toHaveLength(2);
		expect(received[0]?.now).toBe(received[1]?.now);
	});

	it('should use the handler matching each product type', async () => {
		const normalHandler = createHandler();
		const seasonalHandler = createHandler();
		productHandlerFactory.getHandler.mockImplementation(type => (type === 'SEASONAL' ? seasonalHandler : normalHandler));
		const normal = createProduct({id: 1, type: 'NORMAL'});
		const seasonal = createProduct({id: 2, type: 'SEASONAL'});
		orderRepository.findWithProducts.mockResolvedValue(createOrder(9, [normal, seasonal]));

		await service.processOrder(9);

		expect(productHandlerFactory.getHandler).toHaveBeenCalledWith('NORMAL');
		expect(productHandlerFactory.getHandler).toHaveBeenCalledWith('SEASONAL');
		expect(normalHandler.handle).toHaveBeenCalledWith(normal, expect.any(Date));
		expect(seasonalHandler.handle).toHaveBeenCalledWith(seasonal, expect.any(Date));
	});

	it('should ignore an unknown product type', async () => {
		productHandlerFactory.getHandler.mockReturnValue(undefined);
		const unknown = createProduct({id: 3, type: 'UNKNOWN'});
		orderRepository.findWithProducts.mockResolvedValue(createOrder(11, [unknown]));

		const orderId = await service.processOrder(11);

		expect(orderId).toBe(11);
		expect(productHandlerFactory.getHandler).toHaveBeenCalledWith('UNKNOWN');
	});

	it('should throw when the order does not exist', async () => {
		orderRepository.findWithProducts.mockResolvedValue(undefined);

		await expect(service.processOrder(999)).rejects.toThrow();
	});
});
