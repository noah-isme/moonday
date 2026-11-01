<script lang="ts">
	import './layout.css';
	import favicon from '$lib/assets/favicon.svg';
	// The webfonts are only referenced from inside layout.css, so the browser cannot
	// discover them until that render-blocking stylesheet has downloaded and parsed.
	// Importing the URLs here lets us preload them in parallel with the CSS; going
	// through Vite keeps the content hash correct across builds.
	import soraLatin from '@fontsource-variable/sora/files/sora-latin-wght-normal.woff2?url';
	import nunitoSansLatin from '@fontsource-variable/nunito-sans/files/nunito-sans-latin-wght-normal.woff2?url';
	import AvatarMoon from '$lib/components/AvatarMoon.svelte';
	import { characterStore } from '$lib/stores/character.svelte';
	import { navigating, page } from '$app/state';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { voiceStore } from '$lib/stores/voice.svelte';
	import { settingsStore } from '$lib/stores/settings.svelte';
	import { applyTheme, resolveTheme } from '$lib/theme/theme';
	import AppServices from '$lib/components/AppServices.svelte';
	import Onboarding from '$lib/components/Onboarding.svelte';
	import { resolveRoute } from '$app/paths';
	import {
		Bookmark,
		CircleAlert,
		CircleCheck,
		Home,
		MessageCircle,
		NotebookTabs,
		Settings,
		X
	} from 'lucide-svelte';

	let { children } = $props();

	// Navigation items
	const navItems = [
		{
			href: '/',
			label: 'Home',
			Icon: Home
		},
		{
			href: '/chat',
			label: 'Reflections',
			Icon: MessageCircle
		},
		{
			href: '/journal',
			label: 'Journal',
			Icon: NotebookTabs
		},
		{
			href: '/memories',
			label: 'Memories',
			Icon: Bookmark
		},
		{
			href: '/settings',
			label: 'Settings',
			Icon: Settings
		}
	] as const;

	// Extract active pathname helper
	let currentPath = $derived(page.url.pathname);

	// Where we are heading, if a navigation is in flight. Routes with a server load
	// (currently /settings) can take a moment, and without this the whole shell just
	// sits there looking frozen.
	let pendingPath = $derived(navigating.to?.url.pathname ?? null);

	// Highlight the destination immediately, but leave aria-current on the page that
	// is actually rendered so assistive tech is not told we have arrived early.
	let highlightPath = $derived(pendingPath ?? currentPath);

	// Home and chat mount their own live moon (hero / chat header). Everywhere else the
	// shell provides it, so exactly one animated moon is ever on screen.
	let routeHasOwnMoon = $derived(currentPath === '/' || currentPath.startsWith('/chat'));
	let isChatRoute = $derived(currentPath.startsWith('/chat'));

	// One-way bridge: the voice store owns mic/TTS state; the moon only mirrors it.
	$effect(() => {
		uiStore.setMicListening(voiceStore.isListening);
		uiStore.setVoiceSpeaking(voiceStore.isSpeaking);
	});

	// Theme: re-resolve whenever the preference changes; while following the system,
	// also react to the OS flipping between light and dark.
	$effect(() => {
		const pref = settingsStore.theme;
		const mq = window.matchMedia('(prefers-color-scheme: light)');
		applyTheme(document, resolveTheme(pref, mq.matches));
		if (pref !== 'system') return;
		const onChange = (e: MediaQueryListEvent) =>
			applyTheme(document, resolveTheme(pref, e.matches));
		mq.addEventListener('change', onChange);
		return () => mq.removeEventListener('change', onChange);
	});

	function matchesRoute(path: string, href: string) {
		return path === href || (href !== '/' && path.startsWith(href));
	}
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<!-- crossorigin is required even same-origin: fonts are fetched in CORS mode, and
	     a mismatch here makes the browser ignore the preload and download twice. -->
	<link rel="preload" href={soraLatin} as="font" type="font/woff2" crossorigin="anonymous" />
	<link rel="preload" href={nunitoSansLatin} as="font" type="font/woff2" crossorigin="anonymous" />
	<title>MOONDAY - AI Emotional Companion</title>
</svelte:head>

<div
	class="app-shell relative flex h-dvh flex-col overflow-hidden bg-deep-navy text-soft-white antialiased md:flex-row"
>
	{#if navigating.to}
		<div class="nav-progress" role="status" aria-label="Loading page"></div>
	{/if}

	<!-- Left Sidebar (Desktop) -->
	<aside
		class="relative z-10 hidden w-[220px] flex-shrink-0 flex-col border-r border-cyan-glow/10 bg-surface-sunken/80 p-5 backdrop-blur-xl select-none md:flex"
	>
		<!-- App Brand Header -->
		<div class="mb-6 flex items-center gap-2">
			<span class="font-display text-xl font-extrabold tracking-[0.08em] text-soft-white"
				>MOONDAY</span
			>
			<span
				class="rounded-full border border-cyan-glow/20 bg-cyan-glow/10 px-2 py-0.5 text-xs font-bold uppercase tracking-wider text-cyan-glow"
				>online</span
			>
		</div>

		<!-- Global Avatar Space -->
		<div
			class="dark-section my-4 flex flex-col items-center justify-center rounded-[2rem] px-3 py-4"
		>
			{#if !routeHasOwnMoon}
				<div class="flex h-28 w-28 items-center justify-center">
					<AvatarMoon />
				</div>
			{/if}
			<div class="text-center {routeHasOwnMoon ? '' : 'mt-4'}">
				<span class="eyebrow block">Companion</span>
				<span class="text-sm font-bold text-soft-white">{characterStore.activeCharacter.name}</span>
				<span
					class="mt-1 flex items-center justify-center gap-1.5 text-xs capitalize text-cyan-glow"
				>
					<span
						class="h-1.5 w-1.5 rounded-full bg-cyan-glow shadow-[0_0_10px_var(--color-cyan-glow)]"
					></span>
					{uiStore.activityLabel}
				</span>
			</div>
		</div>

		<!-- Navigation Menu -->
		<nav class="flex-1 space-y-1.5 mt-3">
			{#each navItems as item (item.href)}
				{@const isActive = matchesRoute(currentPath, item.href)}
				{@const isHighlighted = matchesRoute(highlightPath, item.href)}
				<a
					href={resolveRoute(item.href)}
					aria-current={isActive ? 'page' : undefined}
					class="group flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-all duration-300 {isHighlighted
						? 'border border-cyan-glow/20 bg-cyan-glow/12 text-cyan-glow shadow-[0_0_24px_color-mix(in_srgb,var(--color-glow-cyan)_8%,transparent)]'
						: 'border border-transparent text-pale-silver hover:bg-soft-white/5 hover:text-soft-white'}"
				>
					<item.Icon
						size={16}
						class="flex-shrink-0 transition-transform duration-300 group-hover:scale-110"
					/>
					<span>{item.label}</span>
				</a>
			{/each}
		</nav>

		<!-- Bottom Footer / Info -->
		<div class="mt-auto border-t border-cyan-glow/10 pt-4">
			<p class="text-xs leading-relaxed text-slate-gray">
				Private by design<br />
				<span class="text-pale-silver">Your orbit, your pace.</span>
			</p>
		</div>
	</aside>

	<!-- Mobile Header Bar -->
	<header
		class="z-40 flex h-14 shrink-0 items-center justify-between border-b border-cyan-glow/10 bg-surface-sunken/90 px-4 backdrop-blur-xl select-none md:hidden"
	>
		<div class="flex items-center gap-2">
			<span class="font-display text-lg font-extrabold tracking-[0.08em] text-soft-white"
				>MOONDAY</span
			>
		</div>
		<div class="flex items-center gap-3">
			<span class="text-xs font-semibold text-slate-gray capitalize"
				>{characterStore.activeCharacter.name}</span
			>
			{#if !routeHasOwnMoon}
				<div class="h-10 w-10 shrink-0">
					<AvatarMoon detail="compact" />
				</div>
			{/if}
		</div>
	</header>

	<!-- Main App Content Area -->
	<main
		class="relative z-[1] flex min-h-0 flex-1 flex-col overflow-y-auto md:pb-0 {isChatRoute
			? 'pb-[calc(4rem+env(safe-area-inset-bottom))]'
			: 'pb-[calc(5.5rem+env(safe-area-inset-bottom))]'}"
	>
		<div
			class="mx-auto flex min-h-0 w-full flex-1 flex-col {isChatRoute
				? 'max-w-[1800px] p-0 md:p-5'
				: 'max-w-4xl px-4 py-4 sm:px-6 md:px-8 md:py-8'}"
		>
			{@render children()}
		</div>
	</main>

	{#if uiStore.notice}
		<div
			role="status"
			class="fixed top-4 right-4 z-50 max-w-sm flex items-center gap-3 px-4 py-3 rounded-2xl border shadow-2xl text-sm font-medium {uiStore
				.notice.tone === 'error'
				? 'bg-soft-red/15 border-soft-red/30 text-soft-white'
				: uiStore.notice.tone === 'info'
					? 'bg-cyan-glow/15 border-cyan-glow/30 text-soft-white'
					: 'bg-calm-green/15 border-calm-green/30 text-soft-white'}"
		>
			{#if uiStore.notice.tone === 'error'}
				<CircleAlert size={18} aria-hidden="true" />
			{:else}
				<CircleCheck size={18} aria-hidden="true" />
			{/if}
			<span>{uiStore.notice.message}</span>
			<button
				type="button"
				onclick={() => uiStore.clearNotice()}
				aria-label="Dismiss notification"
				class="ml-1 cursor-pointer text-slate-gray hover:text-soft-white"
			>
				<X size={16} aria-hidden="true" />
			</button>
		</div>
	{/if}

	<!-- Mobile Bottom Navigation Bar -->
	<nav
		class="fixed right-0 bottom-0 left-0 z-40 flex h-[calc(4rem+env(safe-area-inset-bottom))] items-center justify-around border-t border-cyan-glow/10 bg-surface-sunken/95 px-2 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl select-none md:hidden"
	>
		{#each navItems as item (item.href)}
			{@const isActive = matchesRoute(currentPath, item.href)}
			{@const isHighlighted = matchesRoute(highlightPath, item.href)}
			<a
				href={resolveRoute(item.href)}
				aria-current={isActive ? 'page' : undefined}
				class="flex h-12 w-14 flex-col items-center justify-center rounded-xl text-xs transition-all duration-300"
				class:text-cyan-glow={isHighlighted}
				class:font-bold={isHighlighted}
				class:text-slate-gray={!isHighlighted}
			>
				<item.Icon size={20} strokeWidth={2} class="mb-0.5" aria-hidden="true" />
				<span>{item.label}</span>
			</a>
		{/each}
	</nav>

	<AppServices />

	<!-- `ready` stays false on the server and until stored settings are loaded, so the
	     tour never flashes for someone who has already finished it. -->
	{#if settingsStore.ready && !settingsStore.onboardingCompleted}
		<Onboarding />
	{/if}
</div>

<style>
	.nav-progress {
		position: fixed;
		inset-inline: 0;
		top: 0;
		z-index: 60;
		height: 2px;
		background: linear-gradient(90deg, transparent, var(--color-cyan-glow), transparent);
		animation: nav-progress-sweep 1.1s ease-in-out infinite;
	}

	@keyframes nav-progress-sweep {
		from {
			transform: translateX(-100%);
		}
		to {
			transform: translateX(100%);
		}
	}

	/* The global reduced-motion block only clamps duration, which would leave this
	   invisible. Show a steady bar instead of a sweeping one. */
	@media (prefers-reduced-motion: reduce) {
		.nav-progress {
			animation: none;
			background: var(--color-cyan-glow);
			opacity: 0.75;
		}
	}
</style>
