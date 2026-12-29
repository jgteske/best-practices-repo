# How Encryption Works

Encryption turns readable data into something only the holder of a key can read.
HTTPS, disk encryption and password managers are all built from the same few
pieces. This page shows each piece on its own, then how to use them for data
you store yourself. [How HTTPS Works](./https) puts them together.

Example: [`encryption.mjs`](https://github.com/jgteske/best-practices-repo/tree/main/examples/web/encryption.mjs).
It uses only `node:crypto`.

## Pick the right tool

"Encrypt it" often means one of four different things:

| You want to | Use | Can it be reversed? |
| --- | --- | --- |
| Store data and read it again later | Symmetric encryption: AES-256-GCM, ChaCha20-Poly1305 | Yes, with the same key |
| Agree on a key with someone over an open network | Key exchange: X25519 | It produces a shared key, not a message |
| Prove who wrote something, and that it's unchanged | Signature: Ed25519, ECDSA | Nothing is hidden, only proven |
| Check a password at login | [Password hash](./passwords-and-sessions#hashing-passwords): scrypt, Argon2id | No, on purpose |

Base64 isn't on the list. It's an encoding, and anyone can decode it.

::: warning Don't invent your own
Use these algorithms through a well-known library, and prefer a finished tool
or protocol (TLS, `age`, your database's own features) over assembling the
pieces yourself. Most real failures are in how the pieces are combined, not in
the mathematics.
:::

## Symmetric encryption: one key

The same key locks and unlocks. It's fast, so it does the bulk of the work
everywhere, including in HTTPS.

<<< ../../examples/web/encryption.mjs#seal{js}

- **Use an authenticated mode, like GCM.** Hiding data isn't enough, because an
  attacker could still change it. GCM adds a tag, and decryption fails if one
  bit was changed. Older modes like CBC don't do this on their own, and ECB even
  leaves patterns visible.
- **Never reuse a nonce with the same key.** In GCM, reuse reveals information
  about both messages and lets an attacker forge new ones. Random 12-byte nonces
  are fine for up to about 4 billion messages per key.
- **Bind the value to its place.** The `context` argument is mixed into the tag
  without being stored. Someone with write access to the database can't copy user
  1's encrypted IBAN into user 2's row, because decrypting it there fails.
- **A password isn't a key.** Keys are 32 random bytes. If a person has to type
  the secret, derive the key from it with scrypt or Argon2id.

## Key exchange: agreeing on a key in public

Symmetric encryption leaves one problem: how do two computers that have never
met get the same key, when everyone can read what they send?

<<< ../../examples/web/encryption.mjs#exchange{js}

Each side combines its own private key with the other's public key, and both
arrive at the same secret. Someone who recorded both public keys can't.

This doesn't say **who** is on the other end. An attacker in the middle could do
one exchange with each side and pass messages along. That's why a key exchange
needs a signature as well.

## Signatures: proving who wrote it

<<< ../../examples/web/encryption.mjs#sign{js}

The private key signs, and anyone with the public key can check. Signatures
protect software releases, Git commits, and the certificates behind HTTPS.

## Encrypting data you store

"Encrypted at rest" can mean several things, and each stops a different attacker:

| Layer | Stops | Doesn't stop |
| --- | --- | --- |
| Disk or volume (LUKS, your cloud provider's option) | Someone who gets the physical disk | Anyone on the running server, because the disk is unlocked |
| Backups, encrypted before upload | A leaked storage bucket | Someone who also has the backup key |
| Single fields, encrypted by your app | A leaked database dump, or a curious database admin | An attacker who controls the app, because the app has the key |

Turn on disk encryption where your provider offers it, and always encrypt
off-site backups. Add field encryption only for data that would really hurt if the
database leaked, such as bank details or API tokens for other services. It has a
price: the database can no longer search, sort or index those values.

The best protection is still not to store the data at all.

## Managing keys

Encryption swaps the problem "keep all this data secret" for "keep this one key
secret, and don't lose it".

<<< ../../examples/web/encryption.mjs#rotate{js}

- **Keep the key away from the data.** A key in the same database, backup or
  repository protects nothing. Use your platform's secret store or environment
  variables, or a key management service (KMS) for higher stakes.
- **Store a key id with every value.** Without one, changing the key means
  re-encrypting everything in a single step.
- **Rotating isn't enough after a leak.** Whoever has the old key and an old copy
  of the data can still read it. Change the leaked secrets themselves too.
- **Back up the key separately.** If it's lost, so is the data. The
  [servers guide](/servers/operations#backups) has a real example, Coolify's `APP_KEY`.
- **Use a different key per purpose and per environment**, so a leaked staging key
  doesn't open production.

## Tools for files, secrets and backups

| Tool | Use it for |
| --- | --- |
| [age](https://github.com/FiloSottile/age) | Encrypting single files, with a key pair or a passphrase. A simple replacement for GPG |
| [SOPS](https://getsops.io/) | Secrets files in Git. Only the values are encrypted, so diffs stay readable. Works with age or a cloud KMS |
| [Ansible Vault](/servers/ansible#secrets-with-ansible-vault) | The same job, if you already use Ansible |
| [restic](https://restic.net/) | Backups. It always encrypts them before they leave the machine |
| LUKS (`cryptsetup`) | Whole disks on Linux |
| A password manager | The keys and passphrases for everything above |

`openssl rand -base64 32` generates a good key. Avoid `openssl enc` for files:
it doesn't support authenticated modes, so it can't detect tampering.
