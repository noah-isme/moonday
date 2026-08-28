// Keep the supported production shape private by default. adapter-node reads
// HOST and PORT from process.env when the generated server starts; operators
// can still make an intentional deployment decision by setting them explicitly.
process.env.HOST ||= '127.0.0.1';
process.env.PORT ||= '3000';

if (
	process.env.APP_ENV === 'staging' &&
	(process.env.HOST !== '127.0.0.1' || process.env.NODE_ENV !== 'production')
) {
	throw new Error('Staging must use NODE_ENV=production and bind to 127.0.0.1.');
}

await import('./build/index.js');
