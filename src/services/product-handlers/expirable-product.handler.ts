import {type ProductHandler} from './product-handler.js';
import {type INotificationService} from '@/services/notifications.port.js';
import {type ProductRepository} from '@/repositories/product.repository.js';
import {type Product} from '@/db/schema.js';

export class ExpirableProductHandler implements ProductHandler {
	private readonly productRepository: ProductRepository;
	private readonly ns: INotificationService;

	public constructor({productRepository, ns}: {productRepository: ProductRepository; ns: INotificationService}) {
		this.productRepository = productRepository;
		this.ns = ns;
	}

	public async handle(product: Product, now: Date): Promise<void> {
		const isSellable = product.available > 0 && product.expiryDate! > now;
		if (isSellable) {
			product.available -= 1;
			await this.productRepository.save(product);
			return;
		}

		this.ns.sendExpirationNotification(product.name, product.expiryDate!);
		product.available = 0;
		await this.productRepository.save(product);
	}
}
