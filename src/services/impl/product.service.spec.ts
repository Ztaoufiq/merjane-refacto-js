import {
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from 'vitest';
import {mockDeep, type DeepMockProxy} from 'vitest-mock-extended';
import {type INotificationService} from '../notifications.port.js';
import {createDatabaseMock, cleanUp} from '../../utils/test-utils/database-tools.ts.js';
import {ProductService} from './product.service.js';
import {products, type Product} from '@/db/schema.js';
import {type Database} from '@/db/type.js';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2025-06-15T12:00:00.000Z');

describe('ProductService Tests', () => {
	let notificationServiceMock: DeepMockProxy<INotificationService>;
	let productService: ProductService;
	let databaseMock: Database;
	let databaseName: string;
	let closeDatabase: () => void;

	beforeEach(async () => {
		vi.useFakeTimers({toFake: ['Date']});
		vi.setSystemTime(NOW);

		({databaseMock, databaseName, close: closeDatabase} = await createDatabaseMock());
		notificationServiceMock = mockDeep<INotificationService>();
		productService = new ProductService({
			ns: notificationServiceMock,
			db: databaseMock,
		});
	});

	afterEach(async () => {
		closeDatabase();
		await cleanUp(databaseName);
		vi.useRealTimers();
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

	async function insertProduct(product: Product): Promise<void> {
		await databaseMock.insert(products).values(product);
	}

	async function getPersistedProduct(id: number): Promise<Product> {
		const product = await databaseMock.query.products.findFirst({
			where: (table, {eq}) => eq(table.id, id),
		});
		if (!product) {
			throw new Error(`Product ${id} not found`);
		}

		return product;
	}

	it('should handle delay notification correctly', async () => {
		// GIVEN
		const product: Product = {
			id: 1,
			leadTime: 15,
			available: 0,
			type: 'NORMAL',
			name: 'RJ45 Cable',
			expiryDate: null,
			seasonStartDate: null,
			seasonEndDate: null,
		};
		await insertProduct(product);

		// WHEN
		await productService.notifyDelay(product.leadTime, product);

		// THEN
		expect(product.available).toBe(0);
		expect(product.leadTime).toBe(15);
		expect(notificationServiceMock.sendDelayNotification).toHaveBeenCalledWith(product.leadTime, product.name);
		const result = await getPersistedProduct(product.id);
		expect(result).toEqual(product);
	});

	describe('handleSeasonalProduct', () => {
		const inSeasonStart = new Date(NOW.getTime() - (10 * DAY));
		const inSeasonEnd = new Date(NOW.getTime() + (10 * DAY));

		it('should notify delay when in season, out of stock and lead time stays within the season', async () => {
			const product = createProduct({
				id: 1,
				type: 'SEASONAL',
				available: 0,
				leadTime: 5,
				name: 'seasonal-delay',
				seasonStartDate: inSeasonStart,
				seasonEndDate: inSeasonEnd,
			});
			await insertProduct(product);

			await productService.handleSeasonalProduct(product);

			const persisted = await getPersistedProduct(product.id);
			expect(persisted.available).toBe(0);
			expect(notificationServiceMock.sendDelayNotification).toHaveBeenCalledWith(5, 'seasonal-delay');
			expect(notificationServiceMock.sendOutOfStockNotification).not.toHaveBeenCalled();
		});

		it('should notify delay when now + leadTime exactly equals seasonEnd', async () => {
			const product = createProduct({
				id: 1,
				type: 'SEASONAL',
				available: 0,
				leadTime: 10,
				name: 'seasonal-exact-end',
				seasonStartDate: inSeasonStart,
				seasonEndDate: inSeasonEnd,
			});
			await insertProduct(product);

			await productService.handleSeasonalProduct(product);

			const persisted = await getPersistedProduct(product.id);
			expect(persisted.available).toBe(0);
			expect(notificationServiceMock.sendDelayNotification).toHaveBeenCalledWith(10, 'seasonal-exact-end');
			expect(notificationServiceMock.sendOutOfStockNotification).not.toHaveBeenCalled();
		});

		it('should notify out of stock and set available = 0 when now + leadTime exceeds seasonEnd', async () => {
			const product = createProduct({
				id: 1,
				type: 'SEASONAL',
				available: 0,
				leadTime: 11,
				name: 'seasonal-past-end',
				seasonStartDate: inSeasonStart,
				seasonEndDate: inSeasonEnd,
			});
			await insertProduct(product);

			await productService.handleSeasonalProduct(product);

			const persisted = await getPersistedProduct(product.id);
			expect(persisted.available).toBe(0);
			expect(notificationServiceMock.sendOutOfStockNotification).toHaveBeenCalledWith('seasonal-past-end');
			expect(notificationServiceMock.sendDelayNotification).not.toHaveBeenCalled();
		});

		it('should notify out of stock and keep available when before the season', async () => {
			const product = createProduct({
				id: 1,
				type: 'SEASONAL',
				available: 30,
				leadTime: 5,
				name: 'seasonal-before',
				seasonStartDate: new Date(NOW.getTime() + (20 * DAY)),
				seasonEndDate: new Date(NOW.getTime() + (40 * DAY)),
			});
			await insertProduct(product);

			await productService.handleSeasonalProduct(product);

			const persisted = await getPersistedProduct(product.id);
			expect(persisted.available).toBe(30);
			expect(notificationServiceMock.sendOutOfStockNotification).toHaveBeenCalledWith('seasonal-before');
			expect(notificationServiceMock.sendDelayNotification).not.toHaveBeenCalled();
		});

		it('should notify out of stock and set available = 0 when after the season', async () => {
			const product = createProduct({
				id: 1,
				type: 'SEASONAL',
				available: 30,
				leadTime: 5,
				name: 'seasonal-after',
				seasonStartDate: new Date(NOW.getTime() - (40 * DAY)),
				seasonEndDate: new Date(NOW.getTime() - (20 * DAY)),
			});
			await insertProduct(product);

			await productService.handleSeasonalProduct(product);

			const persisted = await getPersistedProduct(product.id);
			expect(persisted.available).toBe(0);
			expect(notificationServiceMock.sendOutOfStockNotification).toHaveBeenCalledWith('seasonal-after');
		});
	});

	describe('handleExpiredProduct', () => {
		it('should decrement available when not expired and available > 0', async () => {
			const product = createProduct({
				id: 1,
				type: 'EXPIRABLE',
				available: 3,
				name: 'expirable-fresh',
				expiryDate: new Date(NOW.getTime() + (5 * DAY)),
			});
			await insertProduct(product);

			await productService.handleExpiredProduct(product);

			const persisted = await getPersistedProduct(product.id);
			expect(persisted.available).toBe(2);
			expect(notificationServiceMock.sendExpirationNotification).not.toHaveBeenCalled();
		});

		it('should notify expiration and set available = 0 when expired', async () => {
			const expiryDate = new Date(NOW.getTime() - (5 * DAY));
			const product = createProduct({
				id: 1,
				type: 'EXPIRABLE',
				available: 3,
				name: 'expirable-expired',
				expiryDate,
			});
			await insertProduct(product);

			await productService.handleExpiredProduct(product);

			const persisted = await getPersistedProduct(product.id);
			expect(persisted.available).toBe(0);
			expect(notificationServiceMock.sendExpirationNotification).toHaveBeenCalledWith('expirable-expired', expiryDate);
		});

		it('should notify expiration and set available = 0 when not expired but available = 0', async () => {
			const expiryDate = new Date(NOW.getTime() + (5 * DAY));
			const product = createProduct({
				id: 1,
				type: 'EXPIRABLE',
				available: 0,
				name: 'expirable-empty',
				expiryDate,
			});
			await insertProduct(product);

			await productService.handleExpiredProduct(product);

			const persisted = await getPersistedProduct(product.id);
			expect(persisted.available).toBe(0);
			expect(notificationServiceMock.sendExpirationNotification).toHaveBeenCalledWith('expirable-empty', expiryDate);
		});

		it('should notify expiration and set available = 0 when expiry date equals now', async () => {
			const product = createProduct({
				id: 1,
				type: 'EXPIRABLE',
				available: 3,
				name: 'expirable-now',
				expiryDate: NOW,
			});
			await insertProduct(product);

			await productService.handleExpiredProduct(product);

			const persisted = await getPersistedProduct(product.id);
			expect(persisted.available).toBe(0);
			expect(notificationServiceMock.sendExpirationNotification).toHaveBeenCalledWith('expirable-now', NOW);
		});
	});
});
