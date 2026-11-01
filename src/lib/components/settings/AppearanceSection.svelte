<script lang="ts">
	import { settingsStore } from '$lib/stores/settings.svelte';
	import SettingsSection from './SettingsSection.svelte';

	let { open = $bindable(false) } = $props<{ open?: boolean }>();
</script>

<SettingsSection bind:open title="Appearance">
	<label class="block text-xs text-slate-gray"
		>Theme
		<select
			value={settingsStore.theme}
			onchange={(event) =>
				settingsStore.setTheme(
					(event.currentTarget as HTMLSelectElement).value as 'dark' | 'light' | 'system'
				)}
			class="select-dark mt-1.5 w-full text-sm"
		>
			<option value="dark">Dark</option>
			<option value="light">Light</option>
			<option value="system">System</option>
		</select>
	</label>
</SettingsSection>
