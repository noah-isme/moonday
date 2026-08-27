/**
 * Process lifecycle for the terminal client. Shared server modules hold
 * resources (the postgres client keeps sockets open) that would otherwise keep
 * the event loop — and the process — alive after a command finishes. Modules
 * register cleanup hooks as they load; the entrypoint runs them before exit.
 */

const cleanups: Array<() => Promise<unknown>> = [];

export function registerCleanup(cleanup: () => Promise<unknown>): void {
	cleanups.push(cleanup);
}

export async function runCleanups(): Promise<void> {
	for (const cleanup of cleanups.splice(0)) {
		try {
			await cleanup();
		} catch {
			// Shutdown must never throw over the user's result.
		}
	}
}
