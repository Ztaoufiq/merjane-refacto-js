import {
	beforeEach, describe, expect, it,
} from 'vitest';
import {mockDeep, type DeepMockProxy} from 'vitest-mock-extended';
import {type INotificationService} from '../notifications.port.js';
import {ExpirableProductHandler} from './expirable-product.handler.js';
import {type ProductRepository} from '@/repositories/product.repository.js';
import {type Product} from '@/db/schema.js';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2025-06-15T12:00:00.000Z');

describe('ExpirableProductHandler', () => {
	let productRepository: DeepMockProxy<ProductRepository>;
	let notificationService: DeepMockProxy<INotificationService>;
	let handler: ExpirableProductHandler;

	beforeEach(() => {
		productRepository = mockDeep<ProductRepository>();
		notificationService = mockDeep<INotificationService>();
		handler = new ExpirableProductHandler({
			productRepository,
			ns: notificationService,
		});
	});

	function createProduct(overrides: Partial<Product>): Product {
		return {
			id: 1,
			leadTime: 0,
			available: 0,
			type: 'EXPIRABLE',
			name: 'Product',
			expiryDate: new Date(NOW.getTime() + (5 * DAY)),
			seasonStartDate: null,
			seasonEndDate: null,
			...overrides,
		};
	}

	it('should decrement available when not expired and available > 0', async () => {
		const product = createProduct({available: 3});

		await handler.handle(product, NOW);

		expect(product.available).toBe(2);
		expect(productRepository.save).toHaveBeenCalledTimes(1);
		expect(notificationService.sendExpirationNotification).not.toHaveBeenCalled();
	});

	it('should decrement to 0 when not expired and available = 1', async () => {
		const product = createProduct({available: 1});

		await handler.handle(product, NOW);

		expect(product.available).toBe(0);
		expect(productRepository.save).toHaveBeenCalledTimes(1);
		expect(notificationService.sendExpirationNotification).not.toHaveBeenCalled();
	});

	it('should notify expiration and set available = 0 when not expired but available = 0', async () => {
		const expiryDate = new Date(NOW.getTime() + (5 * DAY));
		const product = createProduct({available: 0, expiryDate, name: 'expirable-empty'});

		await handler.handle(product, NOW);

		expect(product.available).toBe(0);
		expect(notificationService.sendExpirationNotification).toHaveBeenCalledWith('expirable-empty', expiryDate);
	});

	it('should notify expiration and set available = 0 when expired', async () => {
		const expiryDate = new Date(NOW.getTime() - (5 * DAY));
		const product = createProduct({available: 3, expiryDate, name: 'expirable-expired'});

		await handler.handle(product, NOW);

		expect(product.available).toBe(0);
		expect(notificationService.sendExpirationNotification).toHaveBeenCalledWith('expirable-expired', expiryDate);
	});

	it('should notify expiration and set available = 0 when expiry date equals now', async () => {
		const product = createProduct({available: 3, expiryDate: NOW, name: 'expirable-now'});

		await handler.handle(product, NOW);

		expect(product.available).toBe(0);
		expect(notificationService.sendExpirationNotification).toHaveBeenCalledWith('expirable-now', NOW);
	});

	it('should notify expiration with null and set available = 0 when expiryDate is null', async () => {
		const product = createProduct({available: 3, expiryDate: null, name: 'expirable-no-date'});

		await handler.handle(product, NOW);

		expect(product.available).toBe(0);
		expect(notificationService.sendExpirationNotification).toHaveBeenCalledWith('expirable-no-date', null);
	});
});
