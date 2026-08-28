import { getRuntimeEnvironment } from '$lib/server/config/runtime';

export type HealthMetadata = Readonly<{
	environment: string;
	release: string;
}>;

function safeMetadataValue(value: string | undefined, fallback: string): string {
	const trimmed = value?.trim();
	if (!trimmed || trimmed.length > 128 || !/^[a-zA-Z0-9._:/-]+$/.test(trimmed)) return fallback;
	return trimmed;
}

export function getHealthMetadata(): HealthMetadata {
	const runtime = getRuntimeEnvironment();
	const environment = runtime.APP_ENV;
	const release = runtime.MOONDAY_RELEASE_SHA;

	return {
		environment: safeMetadataValue(environment, 'development'),
		release: safeMetadataValue(release, 'unknown')
	};
}
