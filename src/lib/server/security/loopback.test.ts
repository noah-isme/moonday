import { describe, expect, it } from 'vitest';
import { handle } from '../../../hooks.server';
import { isLoopbackAddress } from './loopback';

describe('loopback request boundary', () => {
	it('accepts IPv4 and IPv6 loopback forms', () => {
		expect(isLoopbackAddress('127.0.0.1')).toBe(true);
		expect(isLoopbackAddress('127.42.7.9')).toBe(true);
		expect(isLoopbackAddress('::1')).toBe(true);
		expect(isLoopbackAddress('::ffff:127.0.0.1')).toBe(true);
	});

	it('rejects unspecified, private-network, and empty addresses', () => {
		expect(isLoopbackAddress('0.0.0.0')).toBe(false);
		expect(isLoopbackAddress('127.999.1.1')).toBe(false);
		expect(isLoopbackAddress('192.168.1.10')).toBe(false);
		expect(isLoopbackAddress('10.0.0.2')).toBe(false);
		expect(isLoopbackAddress(undefined)).toBe(false);
	});

	it('enforces the loopback decision at the SvelteKit request boundary', async () => {
		const response = new Response('ok');
		const invoke = (address: string) =>
			Promise.resolve().then(() =>
				handle({
					event: { getClientAddress: () => address },
					resolve: async () => response
				} as never)
			);

		await expect(invoke('127.0.0.1')).resolves.toBe(response);
		await expect(invoke('192.168.1.20')).rejects.toMatchObject({ status: 403 });
	});
});
