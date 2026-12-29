/**
 * Encryption with node:crypto only: AES-256-GCM with key rotation, a key
 * exchange between two parties, and a signature.
 *
 * Run: node examples/web/encryption.mjs
 */

import assert from "node:assert/strict";
import {
  createCipheriv, createDecipheriv, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, sign, verify,
} from "node:crypto";

// #region seal
// In production the keys come from a secret store, never from the code or the database they protect.
const keys = new Map([["2026-01", randomBytes(32)]]);
let currentKeyId = "2026-01";

function encrypt(plaintext, context) {
  const nonce = randomBytes(12); // new for every message: reusing one with the same key breaks GCM
  const cipher = createCipheriv("aes-256-gcm", keys.get(currentKeyId), nonce);
  cipher.setAAD(Buffer.from(context)); // not secret, but decryption fails if it differs
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  // The nonce and tag aren't secret. The key id says which key opens this value.
  return [currentKeyId, ...[nonce, cipher.getAuthTag(), ciphertext].map((b) => b.toString("base64url"))].join(".");
}

function decrypt(sealed, context) {
  const [keyId, ...parts] = sealed.split(".");
  const key = keys.get(keyId);
  if (!key) throw new Error(`unknown key ${keyId}`);
  const [nonce, tag, ciphertext] = parts.map((part) => Buffer.from(part, "base64url"));
  const decipher = createDecipheriv("aes-256-gcm", key, nonce, { authTagLength: 16 }); // refuse shortened tags
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(tag);
  // final() throws if a single bit was changed, so don't use the output before it returns.
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}
// #endregion seal

const sealed = encrypt("DE89 3704 0044 0532 0130 00", "user:1:iban");
assert.equal(decrypt(sealed, "user:1:iban"), "DE89 3704 0044 0532 0130 00");
assert.notEqual(sealed, encrypt("DE89 3704 0044 0532 0130 00", "user:1:iban"), "same text, different ciphertext");

// Tampering: flip one bit of the ciphertext.
const [id, nonce, tag, ciphertext] = sealed.split(".");
const flipped = Buffer.from(ciphertext, "base64url");
flipped[0] ^= 1;
assert.throws(() => decrypt([id, nonce, tag, flipped.toString("base64url")].join("."), "user:1:iban"), /authenticate/);
// A shortened tag would be far easier to guess.
const shortTag = Buffer.from(tag, "base64url").subarray(0, 4).toString("base64url");
assert.throws(() => decrypt([id, nonce, shortTag, ciphertext].join("."), "user:1:iban"), /tag length/i);
// Copying user 1's encrypted value into user 2's row.
assert.throws(() => decrypt(sealed, "user:2:iban"), /authenticate/);

// #region rotate
// Add the new key and encrypt with it from now on. Old values still open with the old key.
keys.set("2027-01", randomBytes(32));
currentKeyId = "2027-01";

const rotate = (sealed, context) => encrypt(decrypt(sealed, context), context);
// #endregion rotate

const rotated = rotate(sealed, "user:1:iban");
assert.ok(rotated.startsWith("2027-01."));
assert.equal(decrypt(sealed, "user:1:iban"), decrypt(rotated, "user:1:iban"));
keys.delete("2026-01"); // only once every value is re-encrypted...
assert.equal(decrypt(rotated, "user:1:iban"), "DE89 3704 0044 0532 0130 00");
assert.throws(() => decrypt(sealed, "user:1:iban"), /unknown key/, "...because the old values are now gone for good");

// #region exchange
// Each side makes a key pair and sends only the public half over the network.
const browser = generateKeyPairSync("x25519");
const server = generateKeyPairSync("x25519");

const browserSecret = diffieHellman({ privateKey: browser.privateKey, publicKey: server.publicKey });
const serverSecret = diffieHellman({ privateKey: server.privateKey, publicKey: browser.publicKey });
assert.deepEqual(browserSecret, serverSecret); // the same secret, and it was never sent

// Don't use the raw secret as a key. A key derivation function turns it into one.
const sessionKey = Buffer.from(hkdfSync("sha256", browserSecret, "", "example session key", 32));
// #endregion exchange

assert.equal(sessionKey.length, 32);
const eavesdropper = generateKeyPairSync("x25519");
assert.notDeepEqual(
  diffieHellman({ privateKey: eavesdropper.privateKey, publicKey: server.publicKey }), serverSecret,
  "both public keys are not enough to get the secret");

// #region sign
const signer = generateKeyPairSync("ed25519");
const message = Buffer.from("release 1.4.0");

const signature = sign(null, message, signer.privateKey); // only the private key can create it
assert.ok(verify(null, message, signer.publicKey, signature)); // anyone can check it
assert.ok(!verify(null, Buffer.from("release 6.6.6"), signer.publicKey, signature));
// #endregion sign

console.log("encryption: sealing, tampering, rotation, key exchange and signatures checked");
