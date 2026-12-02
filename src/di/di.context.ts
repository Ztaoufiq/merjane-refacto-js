import {type Cradle, diContainer} from '@fastify/awilix';
import {asClass, asValue} from 'awilix';
import {type FastifyBaseLogger, type FastifyInstance} from 'fastify';
import {type INotificationService} from '@/services/notifications.port.js';
import {NotificationService} from '@/services/impl/notification.service.js';
import {type Database} from '@/db/type.js';
import {DrizzleProductRepository, type ProductRepository} from '@/repositories/product.repository.js';
import {DrizzleOrderRepository, type OrderRepository} from '@/repositories/order.repository.js';
import {NormalProductHandler} from '@/services/product-handlers/normal-product.handler.js';
import {SeasonalProductHandler} from '@/services/product-handlers/seasonal-product.handler.js';
import {ExpirableProductHandler} from '@/services/product-handlers/expirable-product.handler.js';
import {ProductHandlerFactory} from '@/services/product-handlers/product-handler.factory.js';
import {ProcessOrderService} from '@/services/impl/process-order.service.js';

declare module '@fastify/awilix' {

	interface Cradle { // eslint-disable-line @typescript-eslint/consistent-type-definitions
		logger: FastifyBaseLogger;
		db: Database;
		ns: INotificationService;
		productRepository: ProductRepository;
		orderRepository: OrderRepository;
		normalHandler: NormalProductHandler;
		seasonalHandler: SeasonalProductHandler;
		expirableHandler: ExpirableProductHandler;
		productHandlerFactory: ProductHandlerFactory;
		processOrderService: ProcessOrderService;
	}
}

export async function configureDiContext(
	server: FastifyInstance,
): Promise<void> {
	diContainer.register({
		logger: asValue(server.log),
	});
	diContainer.register({
		db: asValue(server.database),
	});
	diContainer.register({
		ns: asClass(NotificationService),
	});
	diContainer.register({
		productRepository: asClass(DrizzleProductRepository),
	});
	diContainer.register({
		orderRepository: asClass(DrizzleOrderRepository),
	});
	diContainer.register({
		normalHandler: asClass(NormalProductHandler),
	});
	diContainer.register({
		seasonalHandler: asClass(SeasonalProductHandler),
	});
	diContainer.register({
		expirableHandler: asClass(ExpirableProductHandler),
	});
	diContainer.register({
		productHandlerFactory: asClass(ProductHandlerFactory),
	});
	diContainer.register({
		processOrderService: asClass(ProcessOrderService),
	});
}

export function resolve<Service extends keyof Cradle>(
	service: Service,
): Cradle[Service] {
	return diContainer.resolve(service);
}
