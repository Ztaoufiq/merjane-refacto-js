import {type ProductHandler} from './product-handler.js';

export class ProductHandlerFactory {
	private readonly handlers: Record<string, ProductHandler>;

	public constructor(dependencies: {
		normalHandler: ProductHandler;
		seasonalHandler: ProductHandler;
		expirableHandler: ProductHandler;
	}) {
		this.handlers = {
			NORMAL: dependencies.normalHandler,
			SEASONAL: dependencies.seasonalHandler,
			EXPIRABLE: dependencies.expirableHandler,
		};
	}

	public getHandler(type: string): ProductHandler | undefined {
		return this.handlers[type];
	}
}
