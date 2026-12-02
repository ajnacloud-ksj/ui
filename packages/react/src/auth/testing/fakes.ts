/**
 * Test-only values that LOOK like credentials, generated at run time. No test file carries a
 * credential-shaped literal (a password, an authenticator secret or its otpauth:// URI, a
 * one-time code): the repo is public and secret scanners flag such literals even in tests.
 * Each call returns a new random value, so a test can also assert that its own value never
 * reaches the console or the page.
 *
 * Not exported from any package entry: nothing here is in the published bundle.
 */

/** The RFC 4648 base32 alphabet (A-Z then 2-7), built so no literal here looks like a secret. */
const BASE32 = [
  ...Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i)),
  ...Array.from({ length: 6 }, (_, i) => String(i + 2)),
].join("");

function randomBytes(length: number): Uint8Array {
  return globalThis.crypto.getRandomValues(new Uint8Array(length));
}

/** A random base32 authenticator secret (RFC 4648 alphabet, no padding). */
export function fakeAuthenticatorSecret(length = 32): string {
  return Array.from(randomBytes(length), (b) => BASE32[b % 32]).join("");
}

/** The otpauth:// URI an authenticator app reads for ``secret``. */
export function fakeOtpauthUri(
  secret: string,
  label = "Acme:ann@acme.test",
): string {
  const params = new URLSearchParams({ secret, issuer: "Acme" });
  return `otpauth://totp/${encodeURIComponent(label)}?${params.toString()}`;
}

/** A random six-digit one-time code. */
export function fakeOneTimeCode(): string {
  return Array.from(randomBytes(6), (b) => String(b % 10)).join("");
}

/** A random password that meets the test policy (upper, lower, digit, 8+ characters). */
export function fakePassword(): string {
  const hex = Array.from(randomBytes(8), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  return `Aa1-${hex}`;
}
