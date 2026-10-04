import { describe, expect, it, vi } from 'vitest';

const { building, origin } = vi.hoisted(() => ({
	building: { value: false },
	origin: { value: undefined as string | undefined }
}));

vi.mock('$app/environment', () => ({
	get building() {
		return building.value;
	}
}));
vi.mock('$lib/server/config/runtime', () => ({
	getRuntimeEnvironment: () => ({ ORIGIN: origin.value })
}));

import { handle } from '../../../hooks.server';
import { isAllowedHost, isLoopbackAddress } from './loopback';

const response = new Response('ok');
const invoke = (
	getClientAddress: () => string,
	host: string | null = '127.0.0.1:5180',
	isSubRequest = false
) =>
	Promise.resolve().then(() =>
		handle({
			event: {
				getClientAddress,
				isSubRequest,
				request: new Request('http://127.0.0.1:5180/', {
					headers: host === null ? {} : { host }
				})
			},
			resolve: async () => response
		} as never)
	);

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
		await expect(invoke(() => '127.0.0.1')).resolves.toBe(response);
		await expect(invoke(() => '192.168.1.20')).rejects.toMatchObject({ status: 403 });
	});

	it('fails closed with 403 when the client address cannot be determined', async () => {
		await expect(
			invoke(() => {
				throw new Error('Could not determine clientAddress');
			})
		).rejects.toMatchObject({ status: 403 });
	});

	it('skips the address check while building', async () => {
		building.value = true;
		try {
			const getClientAddress = vi.fn(() => {
				throw new Error('should not be called');
			});
			await expect(invoke(getClientAddress)).resolves.toBe(response);
			expect(getClientAddress).not.toHaveBeenCalled();
		} finally {
			building.value = false;
		}
	});

	it('allows loopback Host headers on any port', async () => {
		for (const host of ['localhost:5180', '127.0.0.1:3000', '[::1]:5191']) {
			await expect(invoke(() => '127.0.0.1', host)).resolves.toBe(response);
		}
	});

	it('rejects foreign or missing Host headers', async () => {
		for (const host of ['evil.example', 'moonday.example:443']) {
			await expect(invoke(() => '127.0.0.1', host)).rejects.toMatchObject({ status: 403 });
		}
		await expect(invoke(() => '127.0.0.1', null)).rejects.toMatchObject({ status: 403 });
	});

	it('lets a server-side subrequest through without a Host header, but still checks its address', async () => {
		await expect(invoke(() => '127.0.0.1', null, true)).resolves.toBe(response);
		await expect(invoke(() => '192.168.1.20', null, true)).rejects.toMatchObject({
			status: 403
		});
	});

	it('allows the configured ORIGIN host only', async () => {
		origin.value = 'https://moonday.tail1234.ts.net';
		try {
			await expect(invoke(() => '127.0.0.1', 'moonday.tail1234.ts.net')).resolves.toBeInstanceOf(
				Response
			);
			await expect(invoke(() => '127.0.0.1', 'other.ts.net')).rejects.toMatchObject({
				status: 403
			});
		} finally {
			origin.value = undefined;
		}
	});
});

describe('isAllowedHost', () => {
	it('compares ORIGIN host with port exactly', () => {
		expect(isAllowedHost('moonday.example:8443', 'https://moonday.example:8443')).toBe(true);
		expect(isAllowedHost('moonday.example', 'https://moonday.example:8443')).toBe(false);
		expect(isAllowedHost('x', 'not a url')).toBe(false);
	});
});
