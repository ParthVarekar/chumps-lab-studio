/**
 * Encrypted BYOK API-key storage for Electron main process (T-0063).
 *
 * Uses Electron's OS-backed `safeStorage` (Windows DPAPI tied to user login) and stores ciphertexts in
 * `<configDir>/secrets.bin`. Plaintext API keys are never written to disk, config files, project files, or logs.
 */
const fs = require('node:fs');
const path = require('node:path');

const PROVIDERS = ['openrouter', 'openai', 'anthropic', 'custom'];

function secretsFilePath(configDir) {
	return path.join(configDir, 'secrets.bin');
}

function normalizeProvider(provider) {
	const p = String(provider || '').trim().toLowerCase();
	if (!PROVIDERS.includes(p)) {
		throw new Error(`Unsupported cloud provider: ${provider}`);
	}
	return p;
}

function readSecretsDoc(configDir) {
	const file = secretsFilePath(configDir);
	if (!fs.existsSync(file)) return { v: 1, keys: {} };
	try {
		const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
		if (raw && typeof raw === 'object' && raw.keys && typeof raw.keys === 'object') {
			return { v: 1, keys: { ...raw.keys } };
		}
	} catch {
		// Corrupted or unreadable file behaves as empty store
	}
	return { v: 1, keys: {} };
}

function writeSecretsDocAtomic(configDir, doc) {
	const file = secretsFilePath(configDir);
	fs.mkdirSync(configDir, { recursive: true });
	const tmp = `${file}.tmp.${process.pid}`;
	fs.writeFileSync(tmp, JSON.stringify(doc, null, 2), { encoding: 'utf8', mode: 0o600 });
	fs.renameSync(tmp, file);
}

function saveElectronSecret(configDir, safeStorage, provider, plaintext) {
	const prov = normalizeProvider(provider);
	const trimmed = String(plaintext || '').trim();
	if (!trimmed) throw new Error('API key cannot be empty.');
	if (!safeStorage || typeof safeStorage.isEncryptionAvailable !== 'function' || !safeStorage.isEncryptionAvailable()) {
		throw new Error('OS encryption (safeStorage / DPAPI) is unavailable in this session.');
	}
	const doc = readSecretsDoc(configDir);
	const cipher = safeStorage.encryptString(trimmed).toString('base64');
	doc.keys[prov] = {
		backend: 'electron-safestorage',
		cipher,
		updatedAt: new Date().toISOString(),
	};
	writeSecretsDocAtomic(configDir, doc);
}

function clearElectronSecret(configDir, _safeStorage, provider) {
	const prov = normalizeProvider(provider);
	const doc = readSecretsDoc(configDir);
	if (doc.keys && Object.prototype.hasOwnProperty.call(doc.keys, prov)) {
		delete doc.keys[prov];
		writeSecretsDocAtomic(configDir, doc);
	}
}

function loadElectronSecrets(configDir, safeStorage) {
	const out = {};
	if (!safeStorage || typeof safeStorage.isEncryptionAvailable !== 'function' || !safeStorage.isEncryptionAvailable()) {
		return out;
	}
	const doc = readSecretsDoc(configDir);
	for (const prov of PROVIDERS) {
		const entry = doc.keys?.[prov];
		if (!entry || entry.backend !== 'electron-safestorage' || typeof entry.cipher !== 'string') continue;
		try {
			const val = safeStorage.decryptString(Buffer.from(entry.cipher, 'base64')).trim();
			if (val) out[prov] = val;
		} catch {
			// Skip keys encrypted by another user/machine or corrupted entry
		}
	}
	return out;
}

function getElectronSecretStatus(configDir, safeStorage) {
	const available = !!(safeStorage && typeof safeStorage.isEncryptionAvailable === 'function' && safeStorage.isEncryptionAvailable());
	const doc = readSecretsDoc(configDir);
	const configured = {};
	const updatedAt = {};
	for (const prov of PROVIDERS) {
		const entry = doc.keys?.[prov];
		configured[prov] = !!(entry && typeof entry.cipher === 'string' && entry.cipher.length > 0);
		if (entry?.updatedAt) updatedAt[prov] = entry.updatedAt;
	}
	return { available, backend: 'electron-safestorage', configured, updatedAt };
}

module.exports = {
	PROVIDERS,
	secretsFilePath,
	saveElectronSecret,
	clearElectronSecret,
	loadElectronSecrets,
	getElectronSecretStatus,
};
