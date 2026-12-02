import {type ProductHandler} from './product-handler.js';
import {type INotificationService} from '@/services/notifications.port.js';
import {type ProductRepository} from '@/repositories/product.repository.js';
import {type Product} from '@/db/schema.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export class SeasonalProductHandler implements ProductHandler {
	private readonly productRepository: ProductRepository;
	private readonly ns: INotificationService;

	public constructor({productRepository, ns}: {productRepository: ProductRepository; ns: INotificationService}) {
		this.productRepository = productRepository;
		this.ns = ns;
	}

	public async handle(product: Product, now: Date): Promise<void> {
		const isInSeason = product.seasonStartDate !== null
			&& product.seasonEndDate !== null
			&& now > product.seasonStartDate
			&& now < product.seasonEndDate;
		if (isInSeason && product.available > 0) {
			product.available -= 1;
			await this.productRepository.save(product);
			return;
		}

		await this.handleOffSeasonOrRupture(product, now);
	}

	private async handleOffSeasonOrRupture(product: Product, now: Date): Promise<void> {
		const restockDate = new Date(now.getTime() + (product.leadTime * MS_PER_DAY));
		if (product.seasonEndDate === null || restockDate > product.seasonEndDate) {
			this.ns.sendOutOfStockNotification(product.name);
			product.available = 0;
			await this.productRepository.save(product);
			return;
		}

		if (product.seasonStartDate !== null && product.seasonStartDate > now) {
			this.ns.sendOutOfStockNotification(product.name);
			await this.productRepository.save(product);
			return;
		}

		await this.notifyDelay(product.leadTime, product);
	}

	private async notifyDelay(leadTime: number, product: Product): Promise<void> {
		product.leadTime = leadTime;
		await this.productRepository.save(product);
		this.ns.sendDelayNotification(leadTime, product.name);
	}
}
