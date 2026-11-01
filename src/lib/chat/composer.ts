/**
 * True only for a plain Enter that should send the message. Shift+Enter inserts
 * a newline, and Enter while an IME is composing (keyCode 229 on some browsers)
 * confirms the composition instead of sending.
 */
export function shouldSubmitOnEnter(
	e: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'isComposing' | 'keyCode'>
): boolean {
	if (e.isComposing || e.keyCode === 229) return false;
	return e.key === 'Enter' && !e.shiftKey;
}
