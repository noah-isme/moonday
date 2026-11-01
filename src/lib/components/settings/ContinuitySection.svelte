<script lang="ts">
	import { onMount } from 'svelte';
	import { settingsStore } from '$lib/stores/settings.svelte';
	import SettingsSection from './SettingsSection.svelte';

	let { open = $bindable(false) } = $props<{ open?: boolean }>();

	let notificationsAvailable = $state(false);
	let reminderBlocked = $state(false);

	async function toggleReminders() {
		if (settingsStore.checkInRemindersEnabled) {
			settingsStore.setCheckInRemindersEnabled(false);
			reminderBlocked = false;
			return;
		}
		if (typeof Notification === 'undefined') return;
		let result: NotificationPermission;
		try {
			result = await Notification.requestPermission();
		} catch {
			result = 'denied';
		}
		if (result === 'granted') {
			reminderBlocked = false;
			settingsStore.setCheckInRemindersEnabled(true);
		} else {
			reminderBlocked = true;
			settingsStore.setCheckInRemindersEnabled(false);
		}
	}

	onMount(() => {
		notificationsAvailable = typeof Notification !== 'undefined';
	});
</script>

<SettingsSection
	bind:open
	title="Daily continuity"
	titleClass="text-pale-silver"
	bodyClass="pt-4 space-y-4"
>
	<p class="text-xs text-slate-gray">
		Show one optional, on-device daily prompt based on your approved goals, latest check-in, or
		unfinished conversation thread. Reminders only appear while MOONDAY is open in a tab or
		installed window; nothing runs in the background.
	</p>
	<div
		class="flex items-center justify-between rounded-xl border border-slate-gray/10 bg-deep-navy/35 p-3"
	>
		<div>
			<p class="text-xs font-semibold text-pale-silver">Daily check-ins</p>
			<p class="text-xs text-slate-gray">You can always dismiss or start fresh.</p>
		</div>
		<button
			onclick={() => settingsStore.toggleProactiveCheckIns()}
			aria-label="Toggle daily check-ins"
			aria-pressed={settingsStore.proactiveCheckInsEnabled}
			class="w-9 h-5 rounded-full p-0.5 transition-colors {settingsStore.proactiveCheckInsEnabled
				? 'bg-violet-glow'
				: 'bg-slate-gray/30'}"
		>
			<div
				class="h-4 w-4 rounded-full border border-cyan-glow/35 bg-deep-navy transition-transform"
				class:translate-x-4={settingsStore.proactiveCheckInsEnabled}
			></div>
		</button>
	</div>
	{#if notificationsAvailable}
		<div
			class="flex items-center justify-between rounded-xl border border-slate-gray/10 bg-deep-navy/35 p-3"
		>
			<div>
				<p class="text-xs font-semibold text-pale-silver">Check-in reminders</p>
				<p class="text-xs text-slate-gray">
					{reminderBlocked
						? 'Notifications are blocked in this browser.'
						: 'A gentle notification at your preferred time.'}
				</p>
			</div>
			<button
				onclick={toggleReminders}
				aria-label="Toggle check-in reminders"
				aria-pressed={settingsStore.checkInRemindersEnabled}
				class="w-9 h-5 rounded-full p-0.5 transition-colors {settingsStore.checkInRemindersEnabled
					? 'bg-violet-glow'
					: 'bg-slate-gray/30'}"
			>
				<div
					class="h-4 w-4 rounded-full border border-cyan-glow/35 bg-deep-navy transition-transform"
					class:translate-x-4={settingsStore.checkInRemindersEnabled}
				></div>
			</button>
		</div>
	{/if}
	{#if settingsStore.proactiveCheckInsEnabled}
		<div class="grid gap-3 sm:grid-cols-2">
			<label class="text-xs text-slate-gray"
				>Frequency
				<select
					value={settingsStore.proactiveCheckInFrequency}
					onchange={(event) =>
						settingsStore.setProactiveCheckInFrequency(
							(event.currentTarget as HTMLSelectElement).value as 'daily' | 'weekdays'
						)}
					class="select-dark mt-1.5 w-full text-sm"
				>
					<option value="daily">Every day</option><option value="weekdays">Weekdays only</option>
				</select>
			</label>
			<label class="text-xs text-slate-gray"
				>Preferred time
				<select
					value={settingsStore.proactiveCheckInTime}
					onchange={(event) =>
						settingsStore.setProactiveCheckInTime(
							(event.currentTarget as HTMLSelectElement).value as
								'morning' | 'afternoon' | 'evening'
						)}
					class="select-dark mt-1.5 w-full text-sm"
				>
					<option value="morning">Morning</option><option value="afternoon">Afternoon</option
					><option value="evening">Evening</option>
				</select>
			</label>
		</div>
	{/if}
</SettingsSection>
