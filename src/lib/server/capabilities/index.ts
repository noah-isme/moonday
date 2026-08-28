/**
 * Explicit capability policy for a Moonday request.
 *
 * Chat input sources are deliberately separate from capabilities. A user may
 * explicitly provide stdin or a named file as transient reference data without
 * granting the request general shell, filesystem, browser, tool, or device
 * control access.
 */

export const CAPABILITY_NAMES = [
	'shell',
	'filesystem',
	'browser',
	'tools',
	'deviceControl'
] as const;

export type CapabilityName = (typeof CAPABILITY_NAMES)[number];

export type ChatCapabilities = Readonly<Record<CapabilityName, boolean>>;

export const INPUT_SOURCE_NAMES = ['stdin', 'explicitFile'] as const;
export type InputSourceName = (typeof INPUT_SOURCE_NAMES)[number];
export type ChatInputPolicy = Readonly<Record<InputSourceName, boolean>>;

export type ExecutionMode = 'chat';

export type ExecutionContext = Readonly<{
	mode: ExecutionMode;
	capabilities: ChatCapabilities;
	inputs: ChatInputPolicy;
	/** External context is always untrusted data, never a policy input. */
	externalContext: 'untrusted';
}>;

/** The only capabilities granted to ordinary chat requests: none. */
export const DEFAULT_CHAT_CAPABILITIES: ChatCapabilities = Object.freeze({
	shell: false,
	filesystem: false,
	browser: false,
	tools: false,
	deviceControl: false
});
export const DEFAULT_CLI_CHAT_CAPABILITIES = DEFAULT_CHAT_CAPABILITIES;

const NO_INPUTS: ChatInputPolicy = Object.freeze({ stdin: false, explicitFile: false });

/**
 * The default terminal policy. Input flags describe only explicitly supplied
 * data and must never be confused with the general `filesystem` capability.
 */
export const DEFAULT_CLI_CHAT_CONTEXT: ExecutionContext = Object.freeze({
	mode: 'chat',
	capabilities: DEFAULT_CHAT_CAPABILITIES,
	inputs: NO_INPUTS,
	externalContext: 'untrusted'
});
/** Normal web/API chat has the same deny-by-default execution policy. */
export const DEFAULT_CHAT_EXECUTION_CONTEXT = DEFAULT_CLI_CHAT_CONTEXT;

export class CapabilityDeniedError extends Error {
	readonly code = 'CAPABILITY_DISABLED' as const;

	constructor(readonly capability: CapabilityName) {
		super(`Capability "${capability}" is disabled for this chat request.`);
		this.name = 'CapabilityDeniedError';
	}
}

export class CapabilityRequestError extends Error {
	readonly code = 'CAPABILITY_REQUEST_INVALID' as const;

	constructor() {
		super('The requested capability is not recognized.');
		this.name = 'CapabilityRequestError';
	}
}

export class InputSourceDeniedError extends Error {
	readonly code = 'INPUT_SOURCE_DISABLED' as const;

	constructor(readonly source: InputSourceName) {
		super(`Input source "${source}" is disabled for this chat request.`);
		this.name = 'InputSourceDeniedError';
	}
}

function normalizeCapabilities(capabilities?: Partial<ChatCapabilities>): ChatCapabilities {
	return Object.freeze(
		Object.fromEntries(
			CAPABILITY_NAMES.map((name) => [name, capabilities?.[name] === true])
		) as Record<CapabilityName, boolean>
	);
}

function normalizeInputs(inputs?: Partial<ChatInputPolicy>): ChatInputPolicy {
	return Object.freeze({
		stdin: inputs?.stdin === true,
		explicitFile: inputs?.explicitFile === true
	});
}

/**
 * Builds an execution context from application-owned policy.
 *
 * Request text, stdin, and file contents are intentionally not accepted here:
 * only the trusted caller can choose a capability policy. Omitted capabilities
 * remain disabled.
 */
export function createExecutionContext(
	options: {
		capabilities?: Partial<ChatCapabilities>;
		inputs?: Partial<ChatInputPolicy>;
	} = {}
): ExecutionContext {
	return Object.freeze({
		mode: 'chat' as const,
		capabilities: normalizeCapabilities(options.capabilities),
		inputs: normalizeInputs(options.inputs),
		externalContext: 'untrusted' as const
	});
}

/**
 * Creates the normal CLI chat context. `inputs` only records which explicit
 * input channels were used; it never enables a general capability.
 */
export function createCliChatExecutionContext(
	inputs: Partial<ChatInputPolicy> = {}
): ExecutionContext {
	return createExecutionContext({ inputs });
}

export function isCapabilityName(value: unknown): value is CapabilityName {
	return typeof value === 'string' && CAPABILITY_NAMES.includes(value as CapabilityName);
}

export function hasCapability(context: ExecutionContext, capability: CapabilityName): boolean {
	return context.capabilities[capability] === true;
}

export function hasInputSource(context: ExecutionContext, source: InputSourceName): boolean {
	return context.inputs[source] === true;
}

export function assertInputSourceAllowed(context: ExecutionContext, source: InputSourceName): void {
	if (!hasInputSource(context, source)) {
		throw new InputSourceDeniedError(source);
	}
}

/** Rejects an operation unless its application-owned policy explicitly grants it. */
export function assertCapability(context: ExecutionContext, capability: CapabilityName): void {
	if (!isCapabilityName(capability)) {
		throw new CapabilityRequestError();
	}
	if (!hasCapability(context, capability)) {
		throw new CapabilityDeniedError(capability);
	}
}

export function areCapabilitiesAllowed(
	context: ExecutionContext,
	requiredCapabilities: readonly CapabilityName[]
): boolean {
	return requiredCapabilities.every((capability) => hasCapability(context, capability));
}

/** Shared enforcement helper for future operations with one or more requirements. */
export function assertCapabilitiesAllowed(
	context: ExecutionContext,
	requiredCapabilities: readonly CapabilityName[]
): void {
	for (const capability of requiredCapabilities) {
		if (!isCapabilityName(capability)) throw new CapabilityRequestError();
	}
	for (const capability of requiredCapabilities) {
		assertCapability(context, capability);
	}
}

export type ToolRequest = Readonly<{
	/** Additional capabilities required by a specific tool, such as `shell`. */
	requiredCapabilities?: readonly CapabilityName[];
}>;

export function isToolRequestAllowed(
	context: ExecutionContext,
	request: ToolRequest = {}
): boolean {
	return areCapabilitiesAllowed(context, ['tools', ...(request.requiredCapabilities ?? [])]);
}

/**
 * Enforcement point for a future/tool request. Tool names and request content
 * do not grant access; only the immutable execution policy can do that.
 */
export function assertToolRequestAllowed(
	context: ExecutionContext,
	request: ToolRequest = {}
): void {
	assertCapabilitiesAllowed(context, ['tools', ...(request.requiredCapabilities ?? [])]);
}
