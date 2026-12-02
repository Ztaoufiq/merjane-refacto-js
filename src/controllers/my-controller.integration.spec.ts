import {
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from 'vitest';
import {type FastifyInstance} from 'fastify';
import supertest from 'supertest';
import {eq} from 'drizzle-orm';
import {type DeepMockProxy, mockDeep} from 'vitest-mock-extended';
import {asValue} from 'awilix';
import {type INotificationService} from '@/services/notifications.port.js';
import {
	type Product,
	type ProductInsert,
	products,
	orders,
	ordersToProducts,
} from '@/db/schema.js';
import {type Database} from '@/db/type.js';
import {buildFastify} from '@/fastify.js';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2025-06-15T12:00:00.000Z');

describe('MyController Integration Tests', () => {
	let fastify: FastifyInstance;
	let database: Database;
	let notificationServiceMock: DeepMockProxy<INotificationService>;

	beforeEach(async () => {
		vi.useFakeTimers({toFake: ['Date']});
		vi.setSystemTime(NOW);

		notificationServiceMock = mockDeep<INotificationService>();

		fastify = await buildFastify();
		fastify.diContainer.register({
			ns: asValue(notificationServiceMock as INotificationService),
		});
		await fastify.ready();
		database = fastify.database;
	});

	afterEach(async () => {
		await fastify.close();
		vi.useRealTimers();
	});

	function createProduct(overrides: Partial<ProductInsert>): ProductInsert {
		return {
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

	function createOrder(items: ProductInsert[]): {orderId: number; productIds: number[]} {
		return database.transaction(tx => {
			const productIds = items.length > 0
				? tx.insert(products).values(items).returning({productId: products.id}).all()
					.map(row => row.productId)
				: [];
			const order = tx.insert(orders).values([{}]).returning({orderId: orders.id}).get();
			if (productIds.length > 0) {
				tx.insert(ordersToProducts)
					.values(productIds.map(productId => ({orderId: order.orderId, productId})))
					.run();
			}

			return {orderId: order.orderId, productIds};
		});
	}

	async function getProduct(id: number): Promise<Product> {
		const product = await database.query.products.findFirst({where: eq(products.id, id)});
		if (!product) {
			throw new Error(`Product ${id} not found`);
		}

		return product;
	}

	function expectNoNotifications(): void {
		expect(notificationServiceMock.sendDelayNotification).not.toHaveBeenCalled();
		expect(notificationServiceMock.sendOutOfStockNotification).not.toHaveBeenCalled();
		expect(notificationServiceMock.sendExpirationNotification).not.toHaveBeenCalled();
	}

	function processOrder(orderId: number) {
		return supertest(fastify.server).post(`/orders/${orderId}/processOrder`);
	}

	function createProductsForSmokeTest(): ProductInsert[] {
		return [
			{
				leadTime: 15, available: 30, type: 'NORMAL', name: 'USB Cable',
			},
			{
				leadTime: 10, available: 0, type: 'NORMAL', name: 'USB Dongle',
			},
			{
				leadTime: 15, available: 30, type: 'EXPIRABLE', name: 'Butter', expiryDate: new Date(NOW.getTime() + (26 * DAY)),
			},
			{
				leadTime: 90, available: 6, type: 'EXPIRABLE', name: 'Milk', expiryDate: new Date(NOW.getTime() - (2 * DAY)),
			},
			{
				leadTime: 15, available: 30, type: 'SEASONAL', name: 'Watermelon', seasonStartDate: new Date(NOW.getTime() - (2 * DAY)), seasonEndDate: new Date(NOW.getTime() + (58 * DAY)),
			},
			{
				leadTime: 15, available: 30, type: 'SEASONAL', name: 'Grapes', seasonStartDate: new Date(NOW.getTime() + (180 * DAY)), seasonEndDate: new Date(NOW.getTime() + (240 * DAY)),
			},
		];
	}

	it('ProcessOrderShouldReturn', async () => {
		const {orderId} = createOrder(createProductsForSmokeTest());

		await processOrder(orderId).expect(200).expect('Content-Type', /application\/json/);

		const resultOrder = await database.query.orders.findFirst({where: eq(orders.id, orderId)});
		expect(resultOrder?.id).toBe(orderId);
	});

	describe('NORMAL products', () => {
		it('should decrement available when available > 0', async () => {
			const {orderId, productIds} = createOrder([
				createProduct({
					type: 'NORMAL', available: 5, leadTime: 3, name: 'normal-in-stock',
				}),
			]);

			await processOrder(orderId).expect(200);

			const product = await getProduct(productIds[0]!);
			expect(product.available).toBe(4);
			expectNoNotifications();
		});

		it('should decrement to 0 when available = 1 (last unit)', async () => {
			const {orderId, productIds} = createOrder([
				createProduct({
					type: 'NORMAL', available: 1, leadTime: 3, name: 'normal-last-unit',
				}),
			]);

			await processOrder(orderId).expect(200);

			const product = await getProduct(productIds[0]!);
			expect(product.available).toBe(0);
			expectNoNotifications();
		});

		it('should notify delay and keep available when available = 0 and leadTime > 0', async () => {
			const {orderId, productIds} = createOrder([
				createProduct({
					type: 'NORMAL', available: 0, leadTime: 5, name: 'normal-out-of-stock-delay',
				}),
			]);

			await processOrder(orderId).expect(200);

			const product = await getProduct(productIds[0]!);
			expect(product.available).toBe(0);
			expect(notificationServiceMock.sendDelayNotification).toHaveBeenCalledWith(5, 'normal-out-of-stock-delay');
		});

		it('should do nothing when available = 0 and leadTime = 0', async () => {
			const {orderId, productIds} = createOrder([
				createProduct({
					type: 'NORMAL', available: 0, leadTime: 0, name: 'normal-out-of-stock-no-delay',
				}),
			]);

			await processOrder(orderId).expect(200);

			const product = await getProduct(productIds[0]!);
			expect(product.available).toBe(0);
			expectNoNotifications();
		});

		it('should notify delay and keep negative available when available < 0 and leadTime > 0', async () => {
			const {orderId, productIds} = createOrder([
				createProduct({
					type: 'NORMAL', available: -1, leadTime: 4, name: 'normal-negative-stock',
				}),
			]);

			await processOrder(orderId).expect(200);

			const product = await getProduct(productIds[0]!);
			expect(product.available).toBe(-1);
			expect(notificationServiceMock.sendDelayNotification).toHaveBeenCalledWith(4, 'normal-negative-stock');
		});
	});

	describe('SEASONAL products', () => {
		const inSeasonStart = new Date(NOW.getTime() - (10 * DAY));
		const inSeasonEnd = new Date(NOW.getTime() + (10 * DAY));

		it('should decrement available when in season and available > 0', async () => {
			const {orderId, productIds} = createOrder([
				createProduct({
					type: 'SEASONAL', available: 3, leadTime: 2, name: 'seasonal-in-season',
					seasonStartDate: inSeasonStart, seasonEndDate: inSeasonEnd,
				}),
			]);

			await processOrder(orderId).expect(200);

			const product = await getProduct(productIds[0]!);
			expect(product.available).toBe(2);
			expectNoNotifications();
		});

		it('should decrement to 0 when in season and available = 1', async () => {
			const {orderId, productIds} = createOrder([
				createProduct({
					type: 'SEASONAL', available: 1, leadTime: 2, name: 'seasonal-last-unit',
					seasonStartDate: inSeasonStart, seasonEndDate: inSeasonEnd,
				}),
			]);

			await processOrder(orderId).expect(200);

			const product = await getProduct(productIds[0]!);
			expect(product.available).toBe(0);
			expectNoNotifications();
		});

		it('should notify delay when in season, available = 0 and now + leadTime < seasonEnd', async () => {
			const {orderId, productIds} = createOrder([
				createProduct({
					type: 'SEASONAL', available: 0, leadTime: 5, name: 'seasonal-rupture-delay',
					seasonStartDate: inSeasonStart, seasonEndDate: inSeasonEnd,
				}),
			]);

			await processOrder(orderId).expect(200);

			const product = await getProduct(productIds[0]!);
			expect(product.available).toBe(0);
			expect(notificationServiceMock.sendDelayNotification).toHaveBeenCalledWith(5, 'seasonal-rupture-delay');
		});

		it('should notify delay when now + leadTime equals seasonEnd', async () => {
			const {orderId, productIds} = createOrder([
				createProduct({
					type: 'SEASONAL', available: 0, leadTime: 10, name: 'seasonal-rupture-exact-end',
					seasonStartDate: inSeasonStart, seasonEndDate: inSeasonEnd,
				}),
			]);

			await processOrder(orderId).expect(200);

			const product = await getProduct(productIds[0]!);
			expect(product.available).toBe(0);
			expect(notificationServiceMock.sendDelayNotification).toHaveBeenCalledWith(10, 'seasonal-rupture-exact-end');
		});

		it('should notify out of stock and set available = 0 when in season, available = 0 and now + leadTime > seasonEnd', async () => {
			const {orderId, productIds} = createOrder([
				createProduct({
					type: 'SEASONAL', available: 0, leadTime: 11, name: 'seasonal-rupture-past-end',
					seasonStartDate: inSeasonStart, seasonEndDate: inSeasonEnd,
				}),
			]);

			await processOrder(orderId).expect(200);

			const product = await getProduct(productIds[0]!);
			expect(product.available).toBe(0);
			expect(notificationServiceMock.sendOutOfStockNotification).toHaveBeenCalledWith('seasonal-rupture-past-end');
		});

		it('should notify out of stock and keep available when before season and now + leadTime <= seasonEnd', async () => {
			const {orderId, productIds} = createOrder([
				createProduct({
					type: 'SEASONAL', available: 30, leadTime: 5, name: 'seasonal-before-season',
					seasonStartDate: new Date(NOW.getTime() + (20 * DAY)),
					seasonEndDate: new Date(NOW.getTime() + (40 * DAY)),
				}),
			]);

			await processOrder(orderId).expect(200);

			const product = await getProduct(productIds[0]!);
			expect(product.available).toBe(30);
			expect(notificationServiceMock.sendOutOfStockNotification).toHaveBeenCalledWith('seasonal-before-season');
		});

		it('should notify out of stock and set available = 0 when before season and now + leadTime > seasonEnd', async () => {
			const {orderId, productIds} = createOrder([
				createProduct({
					type: 'SEASONAL', available: 30, leadTime: 40, name: 'seasonal-before-season-past-end',
					seasonStartDate: new Date(NOW.getTime() + (20 * DAY)),
					seasonEndDate: new Date(NOW.getTime() + (25 * DAY)),
				}),
			]);

			await processOrder(orderId).expect(200);

			const product = await getProduct(productIds[0]!);
			expect(product.available).toBe(0);
			expect(notificationServiceMock.sendOutOfStockNotification).toHaveBeenCalledWith('seasonal-before-season-past-end');
		});

		it('should notify out of stock and set available = 0 when after season', async () => {
			const {orderId, productIds} = createOrder([
				createProduct({
					type: 'SEASONAL', available: 30, leadTime: 5, name: 'seasonal-after-season',
					seasonStartDate: new Date(NOW.getTime() - (40 * DAY)),
					seasonEndDate: new Date(NOW.getTime() - (20 * DAY)),
				}),
			]);

			await processOrder(orderId).expect(200);

			const product = await getProduct(productIds[0]!);
			expect(product.available).toBe(0);
			expect(notificationServiceMock.sendOutOfStockNotification).toHaveBeenCalledWith('seasonal-after-season');
		});

		it('should notify delay and not decrement when exactly at seasonStart with stock', async () => {
			const {orderId, productIds} = createOrder([
				createProduct({
					type: 'SEASONAL', available: 3, leadTime: 2, name: 'seasonal-exact-start',
					seasonStartDate: NOW, seasonEndDate: new Date(NOW.getTime() + (10 * DAY)),
				}),
			]);

			await processOrder(orderId).expect(200);

			const product = await getProduct(productIds[0]!);
			expect(product.available).toBe(3);
			expect(notificationServiceMock.sendDelayNotification).toHaveBeenCalledWith(2, 'seasonal-exact-start');
		});

		it('should notify out of stock and set available = 0 when exactly at seasonEnd with stock', async () => {
			const {orderId, productIds} = createOrder([
				createProduct({
					type: 'SEASONAL', available: 3, leadTime: 2, name: 'seasonal-exact-end',
					seasonStartDate: new Date(NOW.getTime() - (10 * DAY)), seasonEndDate: NOW,
				}),
			]);

			await processOrder(orderId).expect(200);

			const product = await getProduct(productIds[0]!);
			expect(product.available).toBe(0);
			expect(notificationServiceMock.sendOutOfStockNotification).toHaveBeenCalledWith('seasonal-exact-end');
		});

		it('should notify delay when in-season rupture and leadTime = 0', async () => {
			const {orderId, productIds} = createOrder([
				createProduct({
					type: 'SEASONAL', available: 0, leadTime: 0, name: 'seasonal-rupture-no-lead-time',
					seasonStartDate: inSeasonStart, seasonEndDate: inSeasonEnd,
				}),
			]);

			await processOrder(orderId).expect(200);

			const product = await getProduct(productIds[0]!);
			expect(product.available).toBe(0);
			expect(notificationServiceMock.sendDelayNotification).toHaveBeenCalledWith(0, 'seasonal-rupture-no-lead-time');
		});
	});

	describe('EXPIRABLE products', () => {
		const futureExpiry = new Date(NOW.getTime() + (5 * DAY));

		it('should decrement available when not expired and available > 0', async () => {
			const {orderId, productIds} = createOrder([
				createProduct({
					type: 'EXPIRABLE', available: 3, leadTime: 2, name: 'expirable-fresh', expiryDate: futureExpiry,
				}),
			]);

			await processOrder(orderId).expect(200);

			const product = await getProduct(productIds[0]!);
			expect(product.available).toBe(2);
			expectNoNotifications();
		});

		it('should decrement to 0 when not expired and available = 1', async () => {
			const {orderId, productIds} = createOrder([
				createProduct({
					type: 'EXPIRABLE', available: 1, leadTime: 2, name: 'expirable-last-unit', expiryDate: futureExpiry,
				}),
			]);

			await processOrder(orderId).expect(200);

			const product = await getProduct(productIds[0]!);
			expect(product.available).toBe(0);
			expectNoNotifications();
		});

		it('should notify expiration and set available = 0 when not expired but available = 0', async () => {
			const {orderId, productIds} = createOrder([
				createProduct({
					type: 'EXPIRABLE', available: 0, leadTime: 2, name: 'expirable-empty', expiryDate: futureExpiry,
				}),
			]);

			await processOrder(orderId).expect(200);

			const product = await getProduct(productIds[0]!);
			expect(product.available).toBe(0);
			expect(notificationServiceMock.sendExpirationNotification).toHaveBeenCalledWith('expirable-empty', futureExpiry);
		});

		it('should notify expiration and set available = 0 when expired', async () => {
			const pastExpiry = new Date(NOW.getTime() - (5 * DAY));
			const {orderId, productIds} = createOrder([
				createProduct({
					type: 'EXPIRABLE', available: 3, leadTime: 2, name: 'expirable-expired', expiryDate: pastExpiry,
				}),
			]);

			await processOrder(orderId).expect(200);

			const product = await getProduct(productIds[0]!);
			expect(product.available).toBe(0);
			expect(notificationServiceMock.sendExpirationNotification).toHaveBeenCalledWith('expirable-expired', pastExpiry);
		});

		it('should notify expiration and set available = 0 when expiry date equals now', async () => {
			const {orderId, productIds} = createOrder([
				createProduct({
					type: 'EXPIRABLE', available: 3, leadTime: 2, name: 'expirable-expires-now', expiryDate: NOW,
				}),
			]);

			await processOrder(orderId).expect(200);

			const product = await getProduct(productIds[0]!);
			expect(product.available).toBe(0);
			expect(notificationServiceMock.sendExpirationNotification).toHaveBeenCalledWith('expirable-expires-now', NOW);
		});

		it('should notify expiration with null when expiryDate is null', async () => {
			const {orderId, productIds} = createOrder([
				createProduct({
					type: 'EXPIRABLE', available: 3, leadTime: 2, name: 'expirable-no-date', expiryDate: null,
				}),
			]);

			await processOrder(orderId).expect(200);

			const product = await getProduct(productIds[0]!);
			expect(product.available).toBe(0);
			expect(notificationServiceMock.sendExpirationNotification).toHaveBeenCalledWith('expirable-no-date', null);
		});
	});

	describe('cross-cutting processOrder behavior', () => {
		it('should return 200 and {orderId} for a valid order', async () => {
			const {orderId} = createOrder([
				createProduct({
					type: 'NORMAL', available: 2, leadTime: 1, name: 'valid-order',
				}),
			]);

			await processOrder(orderId).expect(200).expect({orderId});
		});

		it('should process a multi-type order independently', async () => {
			const {orderId, productIds} = createOrder([
				createProduct({
					type: 'NORMAL', available: 2, leadTime: 1, name: 'multi-normal',
				}),
				createProduct({
					type: 'EXPIRABLE', available: 2, leadTime: 1, name: 'multi-expirable', expiryDate: new Date(NOW.getTime() + (5 * DAY)),
				}),
				createProduct({
					type: 'SEASONAL', available: 2, leadTime: 1, name: 'multi-seasonal',
					seasonStartDate: new Date(NOW.getTime() - (10 * DAY)), seasonEndDate: new Date(NOW.getTime() + (10 * DAY)),
				}),
			]);

			await processOrder(orderId).expect(200);

			const [normalId, expirableId, seasonalId] = productIds;
			const normal = await getProduct(normalId!);
			const expirable = await getProduct(expirableId!);
			const seasonal = await getProduct(seasonalId!);
			expect(normal.available).toBe(1);
			expect(expirable.available).toBe(1);
			expect(seasonal.available).toBe(1);
			expectNoNotifications();
		});

		it('should return 200 and do nothing when order has no products', async () => {
			const {orderId} = createOrder([]);

			await processOrder(orderId).expect(200).expect({orderId});
			expectNoNotifications();
		});

		it('should ignore unknown product type and return 200', async () => {
			const {orderId, productIds} = createOrder([
				createProduct({
					type: 'UNKNOWN', available: 5, leadTime: 3, name: 'unknown-type',
				}),
			]);

			await processOrder(orderId).expect(200);

			const product = await getProduct(productIds[0]!);
			expect(product.available).toBe(5);
			expectNoNotifications();
		});

		it('should return 500 when order does not exist', async () => {
			await processOrder(999).expect(500);
		});

		it('should return 400 when orderId is not a number', async () => {
			await supertest(fastify.server).post('/orders/not-a-number/processOrder').expect(400);
		});
	});
});
