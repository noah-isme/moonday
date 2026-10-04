<script lang="ts">
	// App-level browser services with no UI: the production service worker and the
	// optional in-app check-in reminders. Mounted once by +layout.svelte.
	import { onMount } from 'svelte';
	import { dev } from '$app/environment';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { settingsStore } from '$lib/stores/settings.svelte';
	import {
		readNotificationPermission,
		startReminderLoop,
		type ReminderNotification,
		type ReminderStorage
	} from '$lib/reminders/notifier';

	let registration = $state<ServiceWorkerRegistration | null>(null);
	let notificationsSupported = $state(false);

	onMount(() => {
		notificationsSupported = typeof Notification !== 'undefined';

		// Skipped in dev so `vite dev` and e2e never run a worker. The `type`
		// expression documents SvelteKit's formats: ES module in dev, classic in a build.
		if (!dev && 'serviceWorker' in navigator) {
			navigator.serviceWorker
				.register('/service-worker.js', { type: dev ? 'module' : 'classic' })
				.then((reg) => {
					registration = reg;
				})
				.catch((err) => {
					console.warn('Service worker registration failed:', err);
				});
		}
	});

	function safeStorage(): ReminderStorage | null {
		try {
			return window.localStorage;
		} catch {
			return null;
		}
	}

	function showNotification(
		reg: ServiceWorkerRegistration | null,
		{ title, ...options }: ReminderNotification
	): Promise<unknown> | void {
		// A worker notification outlives tab focus changes; its click is handled in
		// src/service-worker.ts. `new Notification` is only the no-worker (dev) path.
		if (reg) return reg.showNotification(title, options);
		const notification = new Notification(title, options);
		notification.onclick = () => {
			window.focus();
			notification.close();
			void goto(resolve('/'));
		};
	}

	$effect(() => {
		if (!notificationsSupported) return;
		if (!(settingsStore.checkInRemindersEnabled && settingsStore.proactiveCheckInsEnabled)) return;

		// Read here so a change of time/frequency (or the worker becoming ready)
		// restarts the loop with exactly one timer.
		const time = settingsStore.proactiveCheckInTime;
		const frequency = settingsStore.proactiveCheckInFrequency;
		const reg = registration;

		return startReminderLoop<number>({
			getSettings: () => ({
				enabled: settingsStore.checkInRemindersEnabled && settingsStore.proactiveCheckInsEnabled,
				time,
				frequency
			}),
			now: () => Date.now(),
			setTimer: (callback, delayMs) => window.setTimeout(callback, delayMs),
			clearTimer: (handle) => window.clearTimeout(handle),
			notify: (notification) => showNotification(reg, notification),
			getPermission: () => readNotificationPermission(globalThis),
			storage: safeStorage()
		});
	});
</script>
