import {
	beforeEach, describe, expect, it,
} from 'vitest';
import {mockDeep, type DeepMockProxy} from 'vitest-mock-extended';
import {type INotificationService} from '../notifications.port.js';
import {NormalProductHandler} from './normal-product.handler.js';
import {type ProductRepository} from '@/repositories/product.repository.js';
import {type Product} from '@/db/schema.js';

const NOW = new Date('2025-06-15T12:00:00.000Z');

describe('NormalProductHandler', () => {
	let productRepository: DeepMockProxy<ProductRepository>;
	let notificationService: DeepMockProxy<INotificationService>;
	let handler: NormalProductHandler;

	beforeEach(() => {
		productRepository = mockDeep<ProductRepository>();
		notificationService = mockDeep<INotificationService>();
		handler = new NormalProductHandler({
			productRepository,
			ns: notificationService,
		});
	});

	function createProduct(overrides: Partial<Product>): Product {
		return {
			id: 1,
			leadTime: 0,
			available: 0,
			type: 'NORMAL',
			name: 'Product',
			expiryDate: null,
			seasonStartDate: null,
			seasonEndDate: null,
			...overrides,
		};
	}

	it('should decrement available when available > 0', async () => {
		const product = createProduct({available: 5, leadTime: 3});

		await handler.handle(product, NOW);

		expect(product.available).toBe(4);
		expect(productRepository.save).toHaveBeenCalledTimes(1);
		expect(notificationService.sendDelayNotification).not.toHaveBeenCalled();
	});

	it('should decrement to 0 when available = 1 (last unit)', async () => {
		const product = createProduct({available: 1, leadTime: 3});

		await handler.handle(product, NOW);

		expect(product.available).toBe(0);
		expect(productRepository.save).toHaveBeenCalledTimes(1);
		expect(notificationService.sendDelayNotification).not.toHaveBeenCalled();
	});

	it('should notify delay and keep available when available = 0 and leadTime > 0', async () => {
		const product = createProduct({available: 0, leadTime: 5, name: 'normal-delay'});

		await handler.handle(product, NOW);

		expect(product.available).toBe(0);
		expect(product.leadTime).toBe(5);
		expect(productRepository.save).toHaveBeenCalledTimes(1);
		expect(notificationService.sendDelayNotification).toHaveBeenCalledWith(5, 'normal-delay');
	});

	it('should do nothing when available = 0 and leadTime = 0', async () => {
		const product = createProduct({available: 0, leadTime: 0});

		await handler.handle(product, NOW);

		expect(product.available).toBe(0);
		expect(productRepository.save).not.toHaveBeenCalled();
		expect(notificationService.sendDelayNotification).not.toHaveBeenCalled();
	});

	it('should notify delay and keep negative available when available < 0 and leadTime > 0', async () => {
		const product = createProduct({available: -1, leadTime: 4, name: 'normal-negative'});

		await handler.handle(product, NOW);

		expect(product.available).toBe(-1);
		expect(notificationService.sendDelayNotification).toHaveBeenCalledWith(4, 'normal-negative');
	});
});
