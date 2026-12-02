import {
	beforeEach, describe, expect, it,
} from 'vitest';
import {mockDeep, type DeepMockProxy} from 'vitest-mock-extended';
import {type INotificationService} from '../notifications.port.js';
import {SeasonalProductHandler} from './seasonal-product.handler.js';
import {type ProductRepository} from '@/repositories/product.repository.js';
import {type Product} from '@/db/schema.js';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2025-06-15T12:00:00.000Z');

describe('SeasonalProductHandler', () => {
	let productRepository: DeepMockProxy<ProductRepository>;
	let notificationService: DeepMockProxy<INotificationService>;
	let handler: SeasonalProductHandler;

	beforeEach(() => {
		productRepository = mockDeep<ProductRepository>();
		notificationService = mockDeep<INotificationService>();
		handler = new SeasonalProductHandler({
			productRepository,
			ns: notificationService,
		});
	});

	function createProduct(overrides: Partial<Product>): Product {
		return {
			id: 1,
			leadTime: 0,
			available: 0,
			type: 'SEASONAL',
			name: 'Product',
			expiryDate: null,
			seasonStartDate: new Date(NOW.getTime() - (10 * DAY)),
			seasonEndDate: new Date(NOW.getTime() + (10 * DAY)),
			...overrides,
		};
	}

	it('should decrement available when in season and available > 0', async () => {
		const product = createProduct({available: 3, leadTime: 2});

		await handler.handle(product, NOW);

		expect(product.available).toBe(2);
		expect(productRepository.save).toHaveBeenCalledTimes(1);
		expect(notificationService.sendDelayNotification).not.toHaveBeenCalled();
		expect(notificationService.sendOutOfStockNotification).not.toHaveBeenCalled();
	});

	it('should decrement to 0 when in season and available = 1', async () => {
		const product = createProduct({available: 1, leadTime: 2});

		await handler.handle(product, NOW);

		expect(product.available).toBe(0);
		expect(productRepository.save).toHaveBeenCalledTimes(1);
	});

	it('should notify delay when in season, available = 0 and restock stays within the season', async () => {
		const product = createProduct({available: 0, leadTime: 5, name: 'seasonal-delay'});

		await handler.handle(product, NOW);

		expect(product.available).toBe(0);
		expect(product.leadTime).toBe(5);
		expect(notificationService.sendDelayNotification).toHaveBeenCalledWith(5, 'seasonal-delay');
		expect(notificationService.sendOutOfStockNotification).not.toHaveBeenCalled();
	});

	it('should notify delay when restock exactly equals seasonEnd', async () => {
		const product = createProduct({available: 0, leadTime: 10, name: 'seasonal-exact-end'});

		await handler.handle(product, NOW);

		expect(product.available).toBe(0);
		expect(notificationService.sendDelayNotification).toHaveBeenCalledWith(10, 'seasonal-exact-end');
		expect(notificationService.sendOutOfStockNotification).not.toHaveBeenCalled();
	});

	it('should notify out of stock and set available = 0 when restock exceeds seasonEnd', async () => {
		const product = createProduct({available: 0, leadTime: 11, name: 'seasonal-past-end'});

		await handler.handle(product, NOW);

		expect(product.available).toBe(0);
		expect(notificationService.sendOutOfStockNotification).toHaveBeenCalledWith('seasonal-past-end');
		expect(notificationService.sendDelayNotification).not.toHaveBeenCalled();
	});

	it('should notify out of stock and keep available when before the season', async () => {
		const product = createProduct({
			available: 30,
			leadTime: 5,
			name: 'seasonal-before',
			seasonStartDate: new Date(NOW.getTime() + (20 * DAY)),
			seasonEndDate: new Date(NOW.getTime() + (40 * DAY)),
		});

		await handler.handle(product, NOW);

		expect(product.available).toBe(30);
		expect(notificationService.sendOutOfStockNotification).toHaveBeenCalledWith('seasonal-before');
		expect(notificationService.sendDelayNotification).not.toHaveBeenCalled();
	});

	it('should notify out of stock and set available = 0 when before season and restock exceeds seasonEnd', async () => {
		const product = createProduct({
			available: 30,
			leadTime: 40,
			name: 'seasonal-before-past-end',
			seasonStartDate: new Date(NOW.getTime() + (20 * DAY)),
			seasonEndDate: new Date(NOW.getTime() + (25 * DAY)),
		});

		await handler.handle(product, NOW);

		expect(product.available).toBe(0);
		expect(notificationService.sendOutOfStockNotification).toHaveBeenCalledWith('seasonal-before-past-end');
	});

	it('should notify out of stock and set available = 0 when after the season', async () => {
		const product = createProduct({
			available: 30,
			leadTime: 5,
			name: 'seasonal-after',
			seasonStartDate: new Date(NOW.getTime() - (40 * DAY)),
			seasonEndDate: new Date(NOW.getTime() - (20 * DAY)),
		});

		await handler.handle(product, NOW);

		expect(product.available).toBe(0);
		expect(notificationService.sendOutOfStockNotification).toHaveBeenCalledWith('seasonal-after');
	});

	it('should notify delay and not decrement when exactly at seasonStart with stock', async () => {
		const product = createProduct({
			available: 3,
			leadTime: 2,
			name: 'seasonal-exact-start',
			seasonStartDate: NOW,
			seasonEndDate: new Date(NOW.getTime() + (10 * DAY)),
		});

		await handler.handle(product, NOW);

		expect(product.available).toBe(3);
		expect(notificationService.sendDelayNotification).toHaveBeenCalledWith(2, 'seasonal-exact-start');
	});

	it('should notify out of stock and set available = 0 when exactly at seasonEnd with stock', async () => {
		const product = createProduct({
			available: 3,
			leadTime: 2,
			name: 'seasonal-exact-end-boundary',
			seasonStartDate: new Date(NOW.getTime() - (10 * DAY)),
			seasonEndDate: NOW,
		});

		await handler.handle(product, NOW);

		expect(product.available).toBe(0);
		expect(notificationService.sendOutOfStockNotification).toHaveBeenCalledWith('seasonal-exact-end-boundary');
	});

	it('should notify delay when in-season rupture and leadTime = 0', async () => {
		const product = createProduct({available: 0, leadTime: 0, name: 'seasonal-rupture-no-lead-time'});

		await handler.handle(product, NOW);

		expect(product.available).toBe(0);
		expect(notificationService.sendDelayNotification).toHaveBeenCalledWith(0, 'seasonal-rupture-no-lead-time');
	});
});
