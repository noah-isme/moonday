<script lang="ts">
	import { chatStore, type Conversation } from '$lib/stores/chat.svelte';
	import { settingsStore } from '$lib/stores/settings.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import AvatarMoon from '$lib/components/AvatarMoon.svelte';
	import Popover from '$lib/components/Popover.svelte';
	import {
		BookOpenText,
		History,
		MoreHorizontal,
		PanelLeftClose,
		Settings2,
		Volume2,
		VolumeX,
		Wind
	} from 'lucide-svelte';

	let {
		activeConv,
		activeCompanionName,
		historyPanelOpen = $bindable(true),
		drawerOpen = $bindable(false),
		// Write-only here: the page reads it to open BreatheWithMe.
		// eslint-disable-next-line no-useless-assignment
		breatheOpen = $bindable(false),
		onSummary,
		onToggleHistoryDrawer
	}: {
		activeConv: Conversation | null | undefined;
		activeCompanionName: string;
		historyPanelOpen?: boolean;
		drawerOpen?: boolean;
		breatheOpen?: boolean;
		onSummary: () => void;
		onToggleHistoryDrawer: () => void;
	} = $props();

	let moreOpen = $state(false);

	const menuItemClass =
		'flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm text-pale-silver hover:bg-soft-white/6 disabled:opacity-50';
</script>

<header
	class="mb-2 grid shrink-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-1 pb-2 select-none md:mb-3 md:pb-3"
>
	<div class="row-span-2 h-11 w-11 shrink-0 md:h-14 md:w-14">
		<AvatarMoon detail="compact" />
	</div>
	<h2 class="font-display min-w-0 truncate text-base font-semibold text-soft-white md:text-lg">
		{activeConv?.title || `Chatting with ${activeCompanionName}`}
	</h2>
	<div class="flex shrink-0 items-center justify-end gap-1">
		<!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
		<label
			for="conversation-history-toggle"
			role="button"
			tabindex="0"
			onkeydown={(event) => {
				if (event.key === 'Enter' || event.key === ' ') {
					event.preventDefault();
					onToggleHistoryDrawer();
				}
			}}
			class="inline-flex h-11 w-11 items-center justify-center rounded-xl text-slate-gray hover:bg-soft-white/6 md:h-9 md:w-9 xl:hidden"
			title="Open conversation history"
			aria-label="Open conversation history"
		>
			<History size={18} aria-hidden="true" />
		</label>
		<button
			type="button"
			onclick={() => (historyPanelOpen = !historyPanelOpen)}
			class="hidden h-9 w-9 items-center justify-center rounded-xl text-slate-gray hover:bg-soft-white/6 xl:inline-flex"
			title={historyPanelOpen ? 'Collapse conversation history' : 'Open conversation history'}
			aria-label={historyPanelOpen ? 'Collapse conversation history' : 'Open conversation history'}
			aria-expanded={historyPanelOpen}
		>
			{#if historyPanelOpen}
				<PanelLeftClose size={18} aria-hidden="true" />
			{:else}
				<History size={18} aria-hidden="true" />
			{/if}
		</button>
		<button
			type="button"
			onclick={onSummary}
			disabled={!activeConv || chatStore.isThinking || chatStore.isStreaming}
			class="hidden h-9 items-center gap-1.5 rounded-xl border border-border-subtle px-3 text-xs font-semibold text-pale-silver hover:bg-soft-white/5 disabled:opacity-50 md:flex"
			title="Create conversation summary and action items"
		>
			<BookOpenText size={16} aria-hidden="true" />
			<span>Summary</span>
		</button>
		<button
			type="button"
			onclick={() => settingsStore.toggleVoiceOutput()}
			class="icon-button hidden h-11 w-11 md:inline-flex md:h-9 md:w-9 {settingsStore.voiceOutputEnabled
				? 'text-cyan-glow'
				: 'text-slate-gray'}"
			title={settingsStore.voiceOutputEnabled ? 'Mute MOONDAY voice' : 'Enable MOONDAY voice'}
			aria-label={settingsStore.voiceOutputEnabled ? 'Mute MOONDAY voice' : 'Enable MOONDAY voice'}
			aria-pressed={settingsStore.voiceOutputEnabled}
		>
			{#if settingsStore.voiceOutputEnabled}
				<Volume2 size={18} aria-hidden="true" />
			{:else}
				<VolumeX size={18} aria-hidden="true" />
			{/if}
		</button>
		<button
			type="button"
			onclick={() => (breatheOpen = true)}
			class="icon-button hidden h-11 w-11 text-slate-gray md:inline-flex md:h-9 md:w-9"
			title="Breathe with me"
			aria-label="Breathe with me"
			aria-haspopup="dialog"
		>
			<Wind size={18} aria-hidden="true" />
		</button>
		<button
			type="button"
			onclick={() => (drawerOpen = !drawerOpen)}
			class="icon-button hidden h-11 w-11 text-slate-gray md:inline-flex md:h-9 md:w-9"
			title="Open companion context"
			aria-label="Open companion context"
			aria-expanded={drawerOpen}
		>
			<Settings2 size={18} aria-hidden="true" />
		</button>
		<div class="md:hidden">
			<Popover bind:open={moreOpen} placement="bottom-end" side="bottom">
				{#snippet trigger(props)}
					<button
						type="button"
						{...props}
						class="icon-button h-11 min-h-11 w-11 min-w-11 text-slate-gray"
						title="More chat actions"
						aria-label="More chat actions"
					>
						<MoreHorizontal size={18} aria-hidden="true" />
					</button>
				{/snippet}
				<div
					role="menu"
					aria-label="More chat actions"
					class="ambient-panel w-56 rounded-2xl p-1.5 shadow-2xl"
				>
					<button
						type="button"
						role="menuitem"
						class={menuItemClass}
						disabled={!activeConv || chatStore.isThinking || chatStore.isStreaming}
						onclick={() => {
							moreOpen = false;
							onSummary();
						}}
					>
						<BookOpenText size={16} aria-hidden="true" />
						<span>Summary</span>
					</button>
					<button
						type="button"
						role="menuitem"
						class={menuItemClass}
						onclick={() => {
							moreOpen = false;
							settingsStore.toggleVoiceOutput();
						}}
					>
						{#if settingsStore.voiceOutputEnabled}
							<VolumeX size={16} aria-hidden="true" />
							<span>Mute voice</span>
						{:else}
							<Volume2 size={16} aria-hidden="true" />
							<span>Unmute voice</span>
						{/if}
					</button>
					<button
						type="button"
						role="menuitem"
						class={menuItemClass}
						onclick={() => {
							moreOpen = false;
							breatheOpen = true;
						}}
					>
						<Wind size={16} aria-hidden="true" />
						<span>Breathe with me</span>
					</button>
					<button
						type="button"
						role="menuitem"
						class={menuItemClass}
						onclick={() => {
							moreOpen = false;
							drawerOpen = true;
						}}
					>
						<Settings2 size={16} aria-hidden="true" />
						<span>Companion context</span>
					</button>
				</div>
			</Popover>
		</div>
	</div>

	<p class="flex min-w-0 items-center gap-2 text-xs text-slate-gray">
		<span
			class="h-1.5 w-1.5 shrink-0 rounded-full bg-moon-amber shadow-[0_0_9px_var(--color-moon-amber)]"
			aria-hidden="true"
		></span>
		<!-- The name ellipsizes first so the activity label always stays visible. -->
		<span class="flex min-w-0 {uiStore.activity === 'speaking' ? 'text-moon-amber' : ''}">
			<span class="truncate">{activeCompanionName}</span>
			<span class="shrink-0 whitespace-pre">{` · ${uiStore.activityLabel}`}</span>
		</span>
	</p>
	<div class="hidden justify-self-end md:block">
		<label class="sr-only" for="response-language">Response language</label>
		<select
			id="response-language"
			value={settingsStore.responseLanguage}
			onchange={(event) =>
				settingsStore.setResponseLanguage(
					(event.currentTarget as HTMLSelectElement).value as 'auto' | 'en' | 'id'
				)}
			class="select-dark min-h-11 py-1 text-xs md:min-h-9"
			title="Response language"
		>
			<option value="auto">Auto language</option>
			<option value="en">English</option>
			<option value="id">Bahasa Indonesia</option>
		</select>
	</div>
</header>
