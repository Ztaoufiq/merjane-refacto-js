import {type Product} from '@/db/schema.js';

export type ProductHandler = {
	handle(product: Product, now: Date): Promise<void>;
};
