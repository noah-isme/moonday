<script lang="ts">
	import type { MoonState } from '$lib/stores/ui.svelte';

	let { state = 'idle' }: { state?: MoonState } = $props();

	const colors = {
		idle: {
			glow: 'rgba(167, 139, 250, 0.25)',
			moon: 'from-amber-100 to-amber-200',
			border: 'border-violet-500/20'
		},
		listening: {
			glow: 'rgba(34, 211, 238, 0.45)',
			moon: 'from-cyan-100 to-cyan-300',
			border: 'border-cyan-400/50'
		},
		thinking: {
			glow: 'rgba(139, 92, 246, 0.4)',
			moon: 'from-purple-100 to-indigo-300',
			border: 'border-purple-400/30'
		},
		speaking: {
			glow: 'rgba(254, 240, 138, 0.4)',
			moon: 'from-yellow-100 to-yellow-300',
			border: 'border-yellow-400/40'
		},
		happy: {
			glow: 'rgba(254, 240, 138, 0.5)',
			moon: 'from-yellow-200 to-amber-300',
			border: 'border-yellow-300/50'
		},
		concerned: {
			glow: 'rgba(96, 165, 250, 0.35)',
			moon: 'from-sky-100 to-blue-300',
			border: 'border-blue-400/30'
		},
		sleepy: {
			glow: 'rgba(148, 163, 184, 0.15)',
			moon: 'from-slate-300 to-slate-500',
			border: 'border-slate-500/10'
		}
	};

	let colorConfig = $derived(colors[state] || colors.idle);
</script>

<div class="relative flex h-full w-full max-h-[200px] max-w-[200px] items-center justify-center">
	<div
		class="absolute inset-0 rounded-full blur-xl transition-colors duration-700 ease-in-out"
		style="background-color: {colorConfig.glow}; transform: scale(1);"
	></div>

	<svg
		viewBox="0 0 100 100"
		class="relative z-10 h-full w-full"
		style="filter: drop-shadow(0 10px 15px rgba(0,0,0,0.4));"
	>
		<defs>
			<radialGradient id="moonGrad-{state}" cx="50%" cy="50%" r="50%" fx="30%" fy="30%">
				<stop offset="0%" stop-color="#ffffff" />
				{#if state === 'sleepy'}
					<stop offset="70%" stop-color="#94a3b8" />
					<stop offset="100%" stop-color="#475569" />
				{:else if state === 'happy' || state === 'speaking'}
					<stop offset="70%" stop-color="#fef08a" />
					<stop offset="100%" stop-color="#eab308" />
				{:else if state === 'listening'}
					<stop offset="75%" stop-color="#cffafe" />
					<stop offset="100%" stop-color="#0891b2" />
				{:else if state === 'concerned'}
					<stop offset="75%" stop-color="#e0f2fe" />
					<stop offset="100%" stop-color="#2563eb" />
				{:else if state === 'thinking'}
					<stop offset="75%" stop-color="#f3e8ff" />
					<stop offset="100%" stop-color="#7c3aed" />
				{:else}
					<stop offset="75%" stop-color="#fef3c7" />
					<stop offset="100%" stop-color="#d97706" />
				{/if}
			</radialGradient>

			<radialGradient id="shadowGrad-{state}" cx="70%" cy="30%" r="40%">
				<stop offset="0%" stop-color="#000000" stop-opacity="0" />
				<stop offset="100%" stop-color="#000000" stop-opacity="0.5" />
			</radialGradient>
		</defs>

		<circle cx="50" cy="50" r="45" fill="url(#moonGrad-{state})" />

		<g class="opacity-15 transition-opacity duration-500" fill="#475569">
			<circle cx="30" cy="35" r="5" />
			<circle cx="28" cy="33" r="3" opacity="0.5" />
			<circle cx="70" cy="40" r="7" />
			<circle cx="67" cy="38" r="4" opacity="0.5" />
			<circle cx="40" cy="72" r="6" />
			<circle cx="62" cy="70" r="4" />
		</g>

		<circle cx="50" cy="50" r="45" fill="url(#shadowGrad-{state})" pointer-events="none" />

		<g class="transition-all duration-300">
			{#if state === 'happy'}
				<path
					d="M 28 48 Q 35 40 42 48"
					stroke="#1e293b"
					stroke-width="3"
					stroke-linecap="round"
					fill="none"
				/>
				<path
					d="M 58 48 Q 65 40 72 48"
					stroke="#1e293b"
					stroke-width="3"
					stroke-linecap="round"
					fill="none"
				/>
			{:else if state === 'sleepy' || state === 'idle'}
				<path
					d="M 28 46 Q 35 52 42 46"
					stroke="#1e293b"
					stroke-width="3"
					stroke-linecap="round"
					fill="none"
				/>
				<path
					d="M 58 46 Q 65 52 72 46"
					stroke="#1e293b"
					stroke-width="3"
					stroke-linecap="round"
					fill="none"
				/>
			{:else if state === 'listening'}
				<circle cx="35" cy="46" r="3" fill="#1e293b" />
				<circle cx="65" cy="46" r="3" fill="#1e293b" />
				<path
					d="M 28 39 Q 35 34 42 39"
					stroke="#1e293b"
					stroke-width="1.5"
					stroke-linecap="round"
					fill="none"
				/>
				<path
					d="M 58 39 Q 65 34 72 39"
					stroke="#1e293b"
					stroke-width="1.5"
					stroke-linecap="round"
					fill="none"
				/>
			{:else if state === 'thinking'}
				<ellipse cx="36" cy="44" rx="2.5" ry="3" fill="#1e293b" />
				<ellipse cx="64" cy="44" rx="2.5" ry="3" fill="#1e293b" />
				<path
					d="M 29 38 Q 36 36 43 39"
					stroke="#1e293b"
					stroke-width="1.5"
					stroke-linecap="round"
					fill="none"
				/>
				<path
					d="M 57 39 Q 64 36 71 38"
					stroke="#1e293b"
					stroke-width="1.5"
					stroke-linecap="round"
					fill="none"
				/>
			{:else if state === 'concerned'}
				<circle cx="35" cy="47" r="3" fill="#1e293b" />
				<circle cx="65" cy="47" r="3" fill="#1e293b" />
				<path
					d="M 28 42 Q 35 44 42 40"
					stroke="#1e293b"
					stroke-width="2"
					stroke-linecap="round"
					fill="none"
				/>
				<path
					d="M 58 40 Q 65 44 72 42"
					stroke="#1e293b"
					stroke-width="2"
					stroke-linecap="round"
					fill="none"
				/>
			{:else if state === 'speaking'}
				<circle cx="35" cy="46" r="3.5" fill="#1e293b" />
				<circle cx="65" cy="46" r="3.5" fill="#1e293b" />
				<path
					d="M 28 38 Q 35 36 42 38"
					stroke="#1e293b"
					stroke-width="1.5"
					stroke-linecap="round"
					fill="none"
				/>
				<path
					d="M 58 38 Q 65 36 72 38"
					stroke="#1e293b"
					stroke-width="1.5"
					stroke-linecap="round"
					fill="none"
				/>
			{/if}

			{#if state === 'happy'}
				<path
					d="M 40 58 Q 50 68 60 58"
					stroke="#1e293b"
					stroke-width="3"
					stroke-linecap="round"
					fill="none"
				/>
			{:else if state === 'concerned'}
				<path
					d="M 42 60 Q 50 56 58 60"
					stroke="#1e293b"
					stroke-width="2.5"
					stroke-linecap="round"
					fill="none"
				/>
			{:else if state === 'sleepy'}
				<circle cx="50" cy="58" r="2" fill="#1e293b" />
			{:else if state === 'thinking'}
				<path
					d="M 44 59 Q 50 57 56 59"
					stroke="#1e293b"
					stroke-width="2.5"
					stroke-linecap="round"
					fill="none"
				/>
			{:else if state === 'speaking'}
				<ellipse cx="50" cy="60" rx="4" ry="5" fill="#1e293b" />
			{:else if state === 'listening'}
				<path
					d="M 43 57 Q 50 62 57 57"
					stroke="#1e293b"
					stroke-width="2"
					stroke-linecap="round"
					fill="none"
				/>
			{:else}
				<path
					d="M 44 57 Q 50 61 56 57"
					stroke="#1e293b"
					stroke-width="2"
					stroke-linecap="round"
					fill="none"
				/>
			{/if}

			{#if state === 'happy' || state === 'speaking' || state === 'idle'}
				<ellipse cx="25" cy="53" rx="4" ry="2.5" fill="#f87171" opacity="0.35" />
				<ellipse cx="75" cy="53" rx="4" ry="2.5" fill="#f87171" opacity="0.35" />
			{:else if state === 'concerned'}
				<ellipse cx="25" cy="53" rx="3.5" ry="2" fill="#60a5fa" opacity="0.25" />
				<ellipse cx="75" cy="53" rx="3.5" ry="2" fill="#60a5fa" opacity="0.25" />
			{/if}
		</g>
	</svg>
</div>
