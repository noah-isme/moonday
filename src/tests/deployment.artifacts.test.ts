import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function repositoryFile(path: string): string {
	return readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
}

describe('private staging deployment artifacts', () => {
	it('keeps the service on loopback and runs as an unprivileged user', () => {
		const unit = repositoryFile('deploy/moonday-staging.service');

		expect(unit).toContain('User=moonday');
		expect(unit).toContain(
			'ExecStart=/usr/bin/env HOST=127.0.0.1 PORT=3000 NODE_ENV=production APP_ENV=staging'
		);
		expect(unit).toContain('/usr/local/bin/bun server.mjs');
		expect(unit).toContain('UnsetEnvironment=MIGRATION_DATABASE_URL');
		expect(unit).toContain('ProtectSystem=strict');
		expect(unit).toContain('ProtectHome=true');
	});

	it('uses a restricted wrapper with immutable SHA paths and readiness rollback', () => {
		const deploy = repositoryFile('deploy/moonday-staging-deploy');
		const sudoers = repositoryFile('deploy/moonday-staging.sudoers');

		expect(deploy).toContain('=~ ^[0-9a-f]{40}$');
		expect(deploy).toContain('sha256sum --check');
		expect(deploy).toContain('backup reference is required when migrations changed');
		expect(deploy).toContain("readonly LOCK_FILE='/run/lock/moonday-staging.lock'");
		expect(deploy).toContain('backup reference contains unsupported characters');
		expect(deploy).toContain('chown -R root:moonday');
		expect(deploy).toContain('runuser -u moonday -- tar --extract');
		expect(deploy).toContain('readiness check failed');
		expect(repositoryFile('deploy/moonday-staging-rollback')).toContain('/usr/bin/flock -n 9');
		expect(deploy).toContain('rm -rf -- "$RELEASE_ROOT/$sha"');
		expect(sudoers).not.toMatch(/^[^#\n]*systemctl/m);
		expect(sudoers).toContain('/usr/local/sbin/moonday-staging-deploy *');
	});

	it('requires a manual SHA, protected environment, and private tailnet action', () => {
		const workflow = repositoryFile('.github/workflows/deploy-staging.yml');

		expect(workflow).toContain('workflow_dispatch:');
		expect(workflow).toContain('database_backup_reference:');
		expect(workflow).toContain('environment: staging');
		expect(workflow).toContain('id-token: write');
		expect(workflow).toContain('tailscale/github-action@v4');
		expect(workflow).toContain('bun-version: 1.3.5');
		expect(workflow).toContain('\'"status":"ok"\'');
		expect(workflow).not.toContain('tailscale funnel');
	});
});
