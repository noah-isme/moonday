import { beforeEach, describe, expect, it, vi } from 'vitest';
import { checkDatabaseReadiness } from '../lib/server/health/readiness';

const databaseMock = vi.hoisted(() => ({
	execute: vi.fn()
}));

vi.mock('$env/dynamic/private', () => ({
	env: {
		APP_ENV: 'staging',
		MOONDAY_RELEASE_SHA: 'test-release-sha'
	}
}));

vi.mock('$lib/server/db', () => ({
	db: databaseMock
}));

import { GET as liveGET } from '../routes/api/health/live/+server';
import { GET as readyGET } from '../routes/api/health/ready/+server';

describe('health endpoints', () => {
	beforeEach(() => {
		databaseMock.execute.mockReset();
	});

	it('returns liveness without touching the database', async () => {
		const response = await liveGET({} as never);

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({
			status: 'ok',
			environment: 'staging',
			release: 'test-release-sha'
		});
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(databaseMock.execute).not.toHaveBeenCalled();
	});

	it('returns ready after a successful database probe', async () => {
		databaseMock.execute.mockResolvedValueOnce([]);

		const response = await readyGET({} as never);

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ status: 'ready', release: 'test-release-sha' });
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(databaseMock.execute).toHaveBeenCalledTimes(1);
	});

	it('returns a generic 503 when the database probe fails', async () => {
		databaseMock.execute.mockRejectedValueOnce(
			new Error('DATABASE_URL=postgresql://secret:password@example.test/moonday')
		);

		const response = await readyGET({} as never);
		const body = await response.text();

		expect(response.status).toBe(503);
		expect(body).toContain('unavailable');
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(body).not.toContain('secret');
		expect(body).not.toContain('password');
	});

	it('returns false when a probe exceeds the configured bound', async () => {
		const pendingProbe = new Promise<never>(() => {});

		await expect(checkDatabaseReadiness(() => pendingProbe, 10)).resolves.toBe(false);
	});

	it('does not expose unsafe metadata values', async () => {
		// The module-level env mock is safe, but this assertion documents the
		// endpoint contract: metadata is constrained to a small, non-secret shape.
		const response = await liveGET({} as never);
		const body = await response.json();

		expect(Object.keys(body).sort()).toEqual(['environment', 'release', 'status']);
	});
});
