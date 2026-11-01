<script lang="ts">
	import { enhance } from '$app/forms';
	import { Check, CircleCheck, TriangleAlert } from 'lucide-svelte';
	import {
		DEFAULT_FORMALITY,
		DEFAULT_TONE,
		FORMALITY_OPTIONS,
		TONE_OPTIONS,
		normalizeFormality,
		normalizeTone
	} from '$lib/settings/communicationStyle';
	import SettingsSection from './SettingsSection.svelte';

	let {
		open = $bindable(false),
		profile,
		form,
		isSubmitting = $bindable(false)
	} = $props<{
		open?: boolean;
		profile: unknown;
		form: { success?: boolean; error?: unknown; values?: unknown } | null;
		isSubmitting?: boolean;
	}>();

	// Initialize local states from profile.communicationStyle or form values or defaults
	const commStyle = $derived.by(() => {
		if (form?.values?.communicationStyle) {
			try {
				return JSON.parse(form.values.communicationStyle);
			} catch (e) {
				console.error('Failed to parse form communicationStyle value:', e);
			}
		}
		return profile.communicationStyle || {};
	});

	let tone = $state<string>(DEFAULT_TONE);
	let formality = $state<string>(DEFAULT_FORMALITY);
	let sarcasmLevelNum = $state(1);
	let warmth = $state(4);
	let directness = $state(3);
	let humor = $state(2);
	let responseLength = $state(2);
	let questionFrequency = $state(2);
	let curiosity = $state(3);
	let selectedPreset = $state<string | null>(null);

	const companionPresets = [
		{
			id: 'calm-operator',
			name: 'Calm Operator',
			description: 'Grounded, concise, steady under pressure.',
			tone: 'Straightforward',
			formality: 'Professional',
			sarcasm: 0,
			warmth: 3,
			directness: 4,
			humor: 1,
			responseLength: 2,
			questionFrequency: 1,
			curiosity: 2
		},
		{
			id: 'friendly-copilot',
			name: 'Friendly Copilot',
			description: 'Warm, practical, and collaborative.',
			tone: 'Empathetic',
			formality: 'Casual / Gen Z',
			sarcasm: 1,
			warmth: 5,
			directness: 3,
			humor: 3,
			responseLength: 3,
			questionFrequency: 3,
			curiosity: 4
		},
		{
			id: 'dryly-witty-observer',
			name: 'Dryly Witty Observer',
			description: 'Sharp observations with kind, restrained humor.',
			tone: 'Analytical',
			formality: 'To-the-point',
			sarcasm: 3,
			warmth: 3,
			directness: 4,
			humor: 4,
			responseLength: 2,
			questionFrequency: 2,
			curiosity: 4
		}
	] as const;

	// Synchronize when commStyle changes
	$effect(() => {
		const style = commStyle;
		// Stored values may be lowercase seeds or aliases; map them onto an <option> value.
		if (style.tone) tone = normalizeTone(style.tone);
		if (style.formality) formality = normalizeFormality(style.formality);
		// The chosen preset is saved alongside the style; restore it so the card stays marked.
		selectedPreset = companionPresets.some((preset) => preset.id === style.preset)
			? (style.preset as string)
			: null;
		if (style.sarcasmLevel) {
			const levelStr = String(style.sarcasmLevel).toLowerCase();
			if (levelStr === 'none' || levelStr === '0') sarcasmLevelNum = 0;
			else if (levelStr.includes('mild') || levelStr === '1' || levelStr === '2')
				sarcasmLevelNum = 2;
			else if (levelStr.includes('spicy') || levelStr === '3' || levelStr === '4')
				sarcasmLevelNum = 4;
			else if (levelStr.includes('unhinged') || levelStr.includes('brutal') || levelStr === '5')
				sarcasmLevelNum = 5;
		}
		if (Number.isFinite(Number(style.warmth))) warmth = Number(style.warmth);
		if (Number.isFinite(Number(style.directness))) directness = Number(style.directness);
		if (Number.isFinite(Number(style.humor))) humor = Number(style.humor);
		if (Number.isFinite(Number(style.responseLength)))
			responseLength = Number(style.responseLength);
		if (Number.isFinite(Number(style.questionFrequency)))
			questionFrequency = Number(style.questionFrequency);
		if (Number.isFinite(Number(style.curiosity))) curiosity = Number(style.curiosity);
	});

	// Derived Sarcasm Level string descriptor for storing in JSON
	let sarcasmLevel = $derived.by(() => {
		if (sarcasmLevelNum === 0) return 'none';
		if (sarcasmLevelNum <= 2) return 'mild';
		if (sarcasmLevelNum <= 4) return 'spicy';
		return 'unhinged / brutal';
	});

	// Pretty label for the UI
	let sarcasmLabel = $derived.by(() => {
		if (sarcasmLevelNum === 0) return 'None';
		if (sarcasmLevelNum <= 2) return 'Mild';
		if (sarcasmLevelNum <= 4) return 'Spicy';
		return 'Unhinged / Brutal';
	});

	let previewResponse = $derived.by(() => {
		const opening =
			tone === 'Empathetic' ? 'That sounds like a lot to carry.' : 'Let’s look at this clearly.';
		const warmthLine = warmth >= 4 ? 'You do not have to solve every part of it at once.' : '';
		const nextStep =
			directness >= 4
				? 'Pick one next step and do it for ten minutes.'
				: 'We can make the next step smaller.';
		const question = questionFrequency >= 4 ? ' What feels most important right now?' : '';
		const curiosityLine = curiosity >= 4 ? ' There may be a useful detail worth noticing.' : '';
		return `${opening} ${warmthLine} ${nextStep}${curiosityLine}${question}`
			.replace(/\s+/g, ' ')
			.trim();
	});

	function updateTrait(
		trait: 'warmth' | 'directness' | 'humor' | 'responseLength' | 'questionFrequency' | 'curiosity',
		val: number
	) {
		if (trait === 'warmth') warmth = val;
		else if (trait === 'directness') directness = val;
		else if (trait === 'humor') humor = val;
		else if (trait === 'responseLength') responseLength = val;
		else if (trait === 'questionFrequency') questionFrequency = val;
		else if (trait === 'curiosity') curiosity = val;
	}

	function applyPreset(preset: (typeof companionPresets)[number]) {
		selectedPreset = preset.id;
		tone = preset.tone;
		formality = preset.formality;
		sarcasmLevelNum = preset.sarcasm;
		warmth = preset.warmth;
		directness = preset.directness;
		humor = preset.humor;
		responseLength = preset.responseLength;
		questionFrequency = preset.questionFrequency;
		curiosity = preset.curiosity;
	}
</script>

<SettingsSection bind:open title="User Profile">
	<p class="text-xs text-slate-gray">
		Customize your profile details and specify your communication style preferences.
	</p>

	{#if form?.success}
		<div
			class="p-3 bg-calm-green/10 border border-calm-green/20 rounded-xl text-xs text-calm-green flex items-center gap-2"
		>
			<CircleCheck size={16} aria-hidden="true" />
			<span>Profile updated successfully!</span>
		</div>
	{/if}

	{#if form?.error?._form}
		<div
			class="p-3 bg-soft-red/10 border border-soft-red/20 rounded-xl text-xs text-soft-red flex items-center gap-2"
		>
			<TriangleAlert size={16} aria-hidden="true" />
			<span>{form.error._form}</span>
		</div>
	{/if}

	<form
		method="POST"
		use:enhance={() => {
			isSubmitting = true;
			return async ({ update }) => {
				isSubmitting = false;
				await update();
			};
		}}
		class="space-y-4 pt-2"
	>
		<div class="grid grid-cols-1 md:grid-cols-2 gap-4">
			<!-- Name Field -->
			<div class="flex flex-col gap-1.5">
				<label for="name" class="text-xs font-semibold text-pale-silver">User Name</label>
				<input
					type="text"
					id="name"
					name="name"
					disabled={isSubmitting}
					value={form?.values?.name ?? profile.name}
					class="w-full p-3 text-xs bg-surface-raised border border-border-subtle rounded-xl text-soft-white focus:outline-none focus:ring-2 focus:ring-violet-glow/50 focus:border-violet-glow disabled:opacity-55 transition-all"
					placeholder="Noah"
				/>
				{#if form?.error?.name}
					<span class="text-xs text-soft-red font-semibold">{form.error.name[0]}</span>
				{/if}
			</div>

			<!-- Occupation Field -->
			<div class="flex flex-col gap-1.5">
				<label for="occupation" class="text-xs font-semibold text-pale-silver">Occupation</label>
				<input
					type="text"
					id="occupation"
					name="occupation"
					disabled={isSubmitting}
					value={form?.values?.occupation ?? profile.occupation ?? ''}
					class="w-full p-3 text-xs bg-surface-raised border border-border-subtle rounded-xl text-soft-white focus:outline-none focus:ring-2 focus:ring-violet-glow/50 focus:border-violet-glow disabled:opacity-55 transition-all"
					placeholder="Software Architect"
				/>
				{#if form?.error?.occupation}
					<span class="text-xs text-soft-red font-semibold">{form.error.occupation[0]}</span>
				{/if}
			</div>
		</div>

		<!-- Bio Field -->
		<div class="flex flex-col gap-1.5">
			<label for="bio" class="text-xs font-semibold text-pale-silver">Bio</label>
			<textarea
				id="bio"
				name="bio"
				rows="3"
				disabled={isSubmitting}
				value={form?.values?.bio ?? profile.bio ?? ''}
				class="w-full p-3 text-xs bg-surface-raised border border-border-subtle rounded-xl text-soft-white focus:outline-none focus:ring-2 focus:ring-violet-glow/50 focus:border-violet-glow disabled:opacity-55 transition-all resize-none"
				placeholder="Senior Software Architect..."></textarea>
			{#if form?.error?.bio}
				<span class="text-xs text-soft-red font-semibold">{form.error.bio[0]}</span>
			{/if}
		</div>

		<!-- Communication Style GUI Form -->
		<div class="space-y-4 p-4 bg-deep-navy/30 border border-slate-gray/5 rounded-2xl">
			<h3 class="text-xs font-bold text-soft-white uppercase tracking-wider">
				Communication Style
			</h3>

			<div class="grid gap-2 md:grid-cols-3">
				{#each companionPresets as preset (preset.id)}
					<button
						type="button"
						onclick={() => applyPreset(preset)}
						aria-pressed={selectedPreset === preset.id}
						class="rounded-xl border p-3 text-left transition-colors {selectedPreset === preset.id
							? 'border-moon-amber/70 bg-moon-amber/8 ring-2 ring-moon-amber/40'
							: 'border-slate-gray/10 bg-deep-navy/20 hover:border-violet-glow/30'}"
					>
						<span class="flex items-center justify-between gap-2">
							<span class="text-xs font-semibold text-pale-silver">{preset.name}</span>
							{#if selectedPreset === preset.id}
								<span
									class="inline-flex items-center gap-1 rounded-full bg-moon-amber px-2 py-0.5 text-xs font-bold text-deep-navy"
								>
									<Check size={12} strokeWidth={3} aria-hidden="true" />
									<span>Selected</span>
								</span>
							{/if}
						</span>
						<span class="mt-1 block text-xs text-slate-gray">{preset.description}</span>
					</button>
				{/each}
			</div>

			<div class="grid grid-cols-1 md:grid-cols-3 gap-4">
				<!-- Tone Dropdown -->
				<div class="flex flex-col gap-1.5">
					<label for="tone" class="text-xs font-semibold text-pale-silver">Tone</label>
					<select
						id="tone"
						bind:value={tone}
						disabled={isSubmitting}
						class="select-dark w-full text-sm disabled:opacity-55"
					>
						{#each TONE_OPTIONS as option (option)}
							<option value={option}>{option}</option>
						{/each}
					</select>
				</div>

				<!-- Formality Dropdown -->
				<div class="flex flex-col gap-1.5">
					<label for="formality" class="text-xs font-semibold text-pale-silver">Formality</label>
					<select
						id="formality"
						bind:value={formality}
						disabled={isSubmitting}
						class="select-dark w-full text-sm disabled:opacity-55"
					>
						{#each FORMALITY_OPTIONS as option (option)}
							<option value={option}>{option}</option>
						{/each}
					</select>
				</div>

				<!-- Sarcasm Level Slider -->
				<div class="flex flex-col gap-1.5">
					<div class="flex justify-between items-center">
						<label for="sarcasmLevelRange" class="text-xs font-semibold text-pale-silver"
							>Sarcasm Level</label
						>
						<span class="text-xs font-bold text-violet-glow">{sarcasmLabel}</span>
					</div>
					<div class="flex items-center gap-3 py-1">
						<span class="text-xs text-slate-gray">None</span>
						<input
							type="range"
							id="sarcasmLevelRange"
							min="0"
							max="5"
							bind:value={sarcasmLevelNum}
							class="range-dark flex-1"
						/>
						<span class="text-xs text-slate-gray font-semibold">Brutal</span>
					</div>
				</div>
			</div>

			<div class="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 pt-1">
				{#each [{ id: 'warmth', label: 'Warmth', value: warmth }, { id: 'directness', label: 'Directness', value: directness }, { id: 'humor', label: 'Humor', value: humor }, { id: 'responseLength', label: 'Response length', value: responseLength }, { id: 'questionFrequency', label: 'Questions', value: questionFrequency }, { id: 'curiosity', label: 'Curiosity', value: curiosity }] as control (control.id)}
					<div class="flex flex-col gap-1.5">
						<div class="flex items-center justify-between text-xs">
							<label for={control.id} class="font-semibold text-pale-silver">{control.label}</label>
							<span class="text-violet-glow tabular-nums">{control.value}/5</span>
						</div>
						<input
							id={control.id}
							type="range"
							min="1"
							max="5"
							step="1"
							value={control.value}
							oninput={(event) =>
								updateTrait(
									control.id as
										| 'warmth'
										| 'directness'
										| 'humor'
										| 'responseLength'
										| 'questionFrequency'
										| 'curiosity',
									Number((event.currentTarget as HTMLInputElement).value)
								)}
							class="range-dark"
						/>
					</div>
				{/each}
			</div>

			<div class="rounded-xl border border-violet-glow/20 bg-violet-glow/5 p-3">
				<p class="text-xs font-bold uppercase tracking-wider text-violet-glow">
					Live reply preview
				</p>
				<p class="mt-1.5 text-xs leading-relaxed text-pale-silver">“{previewResponse}”</p>
			</div>

			<input
				type="hidden"
				name="communicationStyle"
				value={JSON.stringify({
					tone,
					formality,
					sarcasmLevel,
					warmth,
					directness,
					humor,
					responseLength,
					questionFrequency,
					curiosity,
					preset: selectedPreset
				})}
			/>

			{#if form?.error?.communicationStyle}
				<span class="text-xs text-soft-red font-semibold">{form.error.communicationStyle[0]}</span>
			{/if}
		</div>

		<!-- Submit Button -->
		<div class="pt-2">
			<button
				type="submit"
				disabled={isSubmitting}
				class="py-2.5 px-4 rounded-xl border border-violet-glow/20 text-violet-glow bg-violet-glow/5 hover:bg-violet-glow/15 disabled:bg-slate-gray/10 disabled:text-slate-gray disabled:border-slate-gray/15 text-xs font-semibold tracking-wide transition-all duration-300 cursor-pointer flex items-center gap-2"
			>
				{#if isSubmitting}
					<span>Saving...</span>
				{:else}
					<span>Save Profile Settings</span>
				{/if}
			</button>
		</div>
	</form>
</SettingsSection>
