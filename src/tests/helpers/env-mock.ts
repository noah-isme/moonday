/**
 * Builds the module shape returned by a `$env/dynamic/private` mock: the real
 * (Vitest-provided) environment, which in test mode includes `.env.test.local`,
 * plus per-suite overrides. Tests must never read `.env` themselves.
 */
export function mockPrivateEnv(
	actual: { env: Record<string, string | undefined> },
	overrides: Record<string, string>
) {
	return { env: { ...actual.env, ...overrides } };
}
