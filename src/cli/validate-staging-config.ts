#!/usr/bin/env bun

/**
 * Validate the VPS staging configuration without opening a database or calling
 * an AI provider. This is intentionally a small CLI adapter around the shared
 * configuration boundary so deployment code does not duplicate policy.
 */
import './env-shim';

const { StagingConfigurationError, validateStagingConfiguration } =
	await import('../lib/server/config');

try {
	validateStagingConfiguration();
	console.log('Staging configuration is valid.');
	process.exitCode = 0;
} catch (error) {
	if (error instanceof StagingConfigurationError) {
		console.error(
			`Invalid staging configuration: ${error.issues.map((issue) => issue.code).join(', ')}`
		);
	} else {
		console.error('Invalid staging configuration.');
	}
	process.exitCode = 1;
}
