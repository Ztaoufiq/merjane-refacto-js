/* eslint-disable unicorn/prefer-module */
import path from 'node:path';
import process from 'node:process';
import {defineConfig} from 'drizzle-kit';
import dotenv from 'dotenv';

const dotenvPath = process.env['CONFIG_PATH']
	? path.resolve(process.cwd(), process.env['CONFIG_PATH'])
	: undefined;
dotenv.config(dotenvPath ? {path: dotenvPath} : undefined);

const databaseUri = process.env['DB_URI'];
if (!databaseUri) {
	throw new Error('DB_URI environment variable is required');
}

export default defineConfig({
	schema: path.resolve(__dirname, 'schema.ts'),
	dialect: 'sqlite',
	dbCredentials: {
		url: databaseUri,
	},
});
