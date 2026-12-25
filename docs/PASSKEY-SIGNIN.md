# Signing in on another device

The web build can carry the cloud key to another device with a passkey.

- Set up once on a device that has the list: Settings, Cloud backup, "Set up passkey sign-in".
- On another device: "Sign in with passkey" (welcome screen or Cloud backup). A device that already
  has titles merges them, the same way "Add a device" does.
- The passkey syncs through iCloud Keychain or Google Password Manager. Its PRF output gives a lookup
  id and an AES key; the worker (`pk_put`, `pk_get`, `pk_del`) stores only the encrypted cloud key.
- Needs a browser with WebAuthn PRF. The cloud key remains the fallback.
- Not offered in the iOS app, which keeps its identity in the Keychain.

Test: `node scripts/passkey-signin-test.mjs`.
