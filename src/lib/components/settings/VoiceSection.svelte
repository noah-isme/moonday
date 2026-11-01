<script lang="ts">
	import { TriangleAlert } from 'lucide-svelte';
	import { settingsStore } from '$lib/stores/settings.svelte';
	import { voiceStore } from '$lib/stores/voice.svelte';
	import SettingsSection from './SettingsSection.svelte';

	let { open = $bindable(false) } = $props<{ open?: boolean }>();
</script>

<SettingsSection bind:open title="Speech & Voice Controls" surface="tinted">
	<p class="text-xs text-slate-gray">
		Control microphone dictation and synthesized reading of responses. Dictation sends a short,
		user-started recording to Groq Whisper for transcription; audio is not stored by MOONDAY.
	</p>

	<!-- Voice API Support Banner -->
	{#if !voiceStore.isSupported}
		<div
			class="p-3.5 bg-soft-red/10 border border-soft-red/20 rounded-xl text-xs text-soft-red/80 flex items-start gap-2.5 leading-normal"
		>
			<TriangleAlert size={16} class="shrink-0" aria-hidden="true" />
			<span
				>Web Speech API is not supported or partially blocked by your browser. Try opening MOONDAY
				in Chrome, Safari, or Microsoft Edge for the best experience.</span
			>
		</div>
	{/if}

	<div class="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
		<!-- Voice Input Toggle -->
		<div
			class="flex items-center justify-between p-4 bg-deep-navy/40 border border-slate-gray/5 rounded-2xl"
		>
			<div class="flex flex-col">
				<span class="text-xs font-semibold text-pale-silver">Voice Dictation (Input)</span>
				<span class="text-xs text-slate-gray mt-0.5">Toggle browser microphone access</span>
			</div>
			<button
				onclick={() => settingsStore.toggleVoiceInput()}
				aria-label="Toggle voice dictation"
				aria-pressed={settingsStore.voiceInputEnabled}
				class="w-9 h-5 rounded-full p-0.5 transition-colors duration-300 cursor-pointer {settingsStore.voiceInputEnabled
					? 'bg-cyan-glow'
					: 'bg-slate-gray/30'}"
				disabled={!voiceStore.isSupported}
			>
				<div
					class="h-4 w-4 rounded-full border border-cyan-glow/35 bg-deep-navy transition-transform duration-300"
					class:translate-x-4={settingsStore.voiceInputEnabled}
				></div>
			</button>
		</div>

		<!-- Voice Output Toggle -->
		<div
			class="flex items-center justify-between p-4 bg-deep-navy/40 border border-slate-gray/5 rounded-2xl"
		>
			<div class="flex flex-col">
				<span class="text-xs font-semibold text-pale-silver">MOONDAY Voice (Output)</span>
				<span class="text-xs text-slate-gray mt-0.5"
					>Uses local Kokoro for English; browser fallback otherwise</span
				>
			</div>
			<button
				onclick={() => settingsStore.toggleVoiceOutput()}
				aria-label="Toggle speech synthesis"
				aria-pressed={settingsStore.voiceOutputEnabled}
				class="w-9 h-5 rounded-full p-0.5 transition-colors duration-300 cursor-pointer {settingsStore.voiceOutputEnabled
					? 'bg-violet-glow'
					: 'bg-slate-gray/30'}"
			>
				<div
					class="h-4 w-4 rounded-full border border-cyan-glow/35 bg-deep-navy transition-transform duration-300"
					class:translate-x-4={settingsStore.voiceOutputEnabled}
				></div>
			</button>
		</div>
	</div>

	{#if voiceStore.isSynthesisSupported}
		<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
			<label class="flex flex-col gap-1.5 text-xs text-slate-gray">
				<span class="font-semibold text-pale-silver">Browser fallback voice</span>
				<select
					value={settingsStore.voiceName}
					onchange={(event) =>
						settingsStore.setVoiceName((event.currentTarget as HTMLSelectElement).value)}
					class="select-dark w-full text-sm"
				>
					<option value="">Use a voice matching the conversation language</option>
					{#each voiceStore.voices as voice (voice.name)}
						<option value={voice.name}>{voice.name} ({voice.lang})</option>
					{/each}
				</select>
			</label>
			<label class="flex flex-col gap-1.5 text-xs text-slate-gray">
				<span class="font-semibold text-pale-silver"
					>Speaking pace: {settingsStore.voiceRate.toFixed(1)}×</span
				>
				<input
					type="range"
					min="0.7"
					max="1.3"
					step="0.1"
					value={settingsStore.voiceRate}
					oninput={(event) =>
						settingsStore.setVoiceRate(Number((event.currentTarget as HTMLInputElement).value))}
					class="range-dark"
				/>
				<span class="text-xs text-slate-gray"
					>MOONDAY reads only the first few sentences aloud.</span
				>
			</label>
		</div>
	{/if}
</SettingsSection>
