import { error, type Handle } from '@sveltejs/kit';
import { isLoopbackAddress, LOCAL_ONLY_MESSAGE } from '$lib/server/security/loopback';

/** Keep the private MVP inaccessible from non-loopback clients. */
export const handle: Handle = ({ event, resolve }) => {
	if (!isLoopbackAddress(event.getClientAddress())) {
		throw error(403, LOCAL_ONLY_MESSAGE);
	}
	return resolve(event);
};
