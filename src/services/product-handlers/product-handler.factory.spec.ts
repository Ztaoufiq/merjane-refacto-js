import {
	describe, expect, it, vi,
} from 'vitest';
import {type ProductHandler} from './product-handler.js';
import {ProductHandlerFactory} from './product-handler.factory.js';

function createHandler(): ProductHandler {
	return {handle: vi.fn()};
}

describe('ProductHandlerFactory', () => {
	const normalHandler = createHandler();
	const seasonalHandler = createHandler();
	const expirableHandler = createHandler();
	const factory = new ProductHandlerFactory({
		normalHandler,
		seasonalHandler,
		expirableHandler,
	});

	it('should return the NORMAL handler for NORMAL type', () => {
		expect(factory.getHandler('NORMAL')).toBe(normalHandler);
	});

	it('should return the SEASONAL handler for SEASONAL type', () => {
		expect(factory.getHandler('SEASONAL')).toBe(seasonalHandler);
	});

	it('should return the EXPIRABLE handler for EXPIRABLE type', () => {
		expect(factory.getHandler('EXPIRABLE')).toBe(expirableHandler);
	});

	it('should return undefined for an unknown type', () => {
		expect(factory.getHandler('UNKNOWN')).toBeUndefined();
	});
});
