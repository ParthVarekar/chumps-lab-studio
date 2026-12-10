# AI Pack Manifest Signing (`T-0078`)

Release signing guide for hosted optional AI packs (`speech`, `ocr`, `cuda`) served to packaged **Chumps Lab Studio** builds (`app/server/packs.ts`).

## Security Model

1. **HTTPS-only transport (`assertSafePackUrl` / `fetchPackChecked`):**
   - Both the pack manifest URL and every pack archive URL must use `https:` (`http:` is accepted only for localhost test fixtures).
   - Redirects are handled manually (`redirect: 'manual'`), validating every hop before following so an HTTPS or localhost endpoint cannot downgrade a client to plain `http://`.
2. **Packaged build lockdown (`CLS_PACKAGED=1`):**
   - Packaged builds completely ignore caller-supplied `downloadUrl`, `sha256`, `manifestUrl`, and `CLS_PACK_MANIFEST_URL`. Only `BUILTIN_PACK_MANIFEST_URL` compiled into `app/server/packs.ts` is consulted.
   - Development overrides work when `CLS_PACKAGED` is unset or when `CLS_PACK_DEV_OVERRIDES=1` is explicitly set in the environment.
3. **Ed25519 manifest signature (`verifyPackManifest`):**
   - Packaged builds refuse unsigned manifests and verify an Ed25519 signature over the domain-separated canonical JSON string:
     ```
     "cls-pack-manifest-v1\n" + canonicalJson(manifest)
     ```
   - Object keys are sorted recursively and `undefined` properties omitted before signing/verifying so formatting differences do not invalidate valid signatures, while any byte change to a pack URL, SHA-256, version, or size fails verification immediately.

## Key Management (Keep Private Key Out of the Repo)

Generate a dedicated Ed25519 signing keypair offline (store the private key in a password manager / hardware vault outside this repository; **never** commit `.pem` files or private keys to Git):

```bash
node -e "
const { generateKeyPairSync } = require('node:crypto');
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
console.log('--- PUBLIC (embed in app/server/packs.ts) ---');
console.log(publicKey.export({ type: 'spki', format: 'pem' }));
console.log('--- PRIVATE (store OUTSIDE repo, never commit) ---');
console.log(privateKey.export({ type: 'pkcs8', format: 'pem' }));
"
```

Before building a release with hosted packs (`T-0033`):
1. Set `BUILTIN_PACK_MANIFEST_URL` in `app/server/packs.ts` to the `https://...` URL of `packs-manifest.json`.
2. Set `PACK_MANIFEST_PUBLIC_KEY_PEM` in `app/server/packs.ts` to the exported SPKI public PEM.

## Signing a Release Manifest

Prepare `manifest-payload.json`:

```json
{
  "version": "2026.12.1",
  "issuedAt": "2026-12-10T00:00:00Z",
  "packs": {
    "speech": {
      "url": "https://downloads.chumpslab.com/packs/speech-int8-v1.zip",
      "sha256": "<64-hex-sha256>",
      "version": "1.0.0",
      "sizeBytes": 576716800
    }
  }
}
```

Sign it locally with your offline private key (`CLS_PACK_SIGN_KEY_PATH` pointing to your external `.pem` file):

```powershell
cd app
node ../node_modules/tsx/dist/cli.mjs -e "
import { readFileSync, writeFileSync } from 'node:fs';
import { signPackManifest, verifyPackManifest } from './server/packs';
const payload = JSON.parse(readFileSync('D:/secrets/manifest-payload.json', 'utf8'));
const privPem = readFileSync(process.env.CLS_PACK_SIGN_KEY_PATH, 'utf8');
const signed = signPackManifest(payload, privPem);
verifyPackManifest(signed, { requireSignature: true }); // fails fast if public key in packs.ts does not match!
writeFileSync('D:/secrets/packs-manifest.json', JSON.stringify(signed, null, 2));
console.log('Signed and verified packs-manifest.json');
"
```

Upload only `packs-manifest.json` (which contains the public `manifest` + `signature`) and the referenced `.zip` archives to the HTTPS CDN.
