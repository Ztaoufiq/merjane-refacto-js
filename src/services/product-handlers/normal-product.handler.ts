import {type ProductHandler} from './product-handler.js';
import {type INotificationService} from '@/services/notifications.port.js';
import {type ProductRepository} from '@/repositories/product.repository.js';
import {type Product} from '@/db/schema.js';

export class NormalProductHandler implements ProductHandler {
	private readonly productRepository: ProductRepository;
	private readonly ns: INotificationService;

	public constructor({productRepository, ns}: {productRepository: ProductRepository; ns: INotificationService}) {
		this.productRepository = productRepository;
		this.ns = ns;
	}

	public async handle(product: Product, _now: Date): Promise<void> {
		if (product.available > 0) {
			product.available -= 1;
			await this.productRepository.save(product);
			return;
		}

		const {leadTime} = product;
		if (leadTime > 0) {
			await this.notifyDelay(leadTime, product);
		}
	}

	private async notifyDelay(leadTime: number, product: Product): Promise<void> {
		product.leadTime = leadTime;
		await this.productRepository.save(product);
		this.ns.sendDelayNotification(leadTime, product.name);
	}
}
