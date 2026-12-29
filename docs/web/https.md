# How HTTPS Works

HTTPS is ordinary HTTP sent through an encrypted connection. The encryption
protocol is called **TLS**. "SSL" is the name of its old, broken predecessor,
though people still say "SSL certificate". This page explains what TLS does and
what a certificate proves. To set it up, go to
[HTTPS for Your Own Sites](./managing-https).

Example: [`https.mjs`](https://github.com/jgteske/best-practices-repo/tree/main/examples/web/https.mjs).
It creates a small certificate authority with `openssl`, then runs real HTTP and
HTTPS servers with a wiretap in between.

## What it protects, and what it doesn't

Everyone between the browser and the server can read and change plain HTTP: the
café's Wi-Fi, the internet provider, any network on the way. The example records
what such an observer sees:

<<< ../../examples/web/https.mjs#wiretap{js}

HTTPS gives you three things:

1. **Secrecy.** Paths, headers, cookies and bodies are unreadable.
2. **Integrity.** Nobody can change the page or inject ads and scripts.
3. **Identity.** You're talking to the server that controls this hostname.

It does **not**:

- **Hide which site you visit.** The hostname is normally readable in the first
  message, and the IP address always is. (Encrypted Client Hello hides the
  hostname, where both sides support it.)
- **Make a site trustworthy.** The padlock says you're really connected to
  `paypa1.example`. It doesn't say that's an honest site.
- **Protect data once it arrives.** Your server sees everything decrypted, so
  [injection](./injection), weak passwords and leaked databases are still your job.

Even a site without a login needs HTTPS. Without it, anyone on the network can
change the page, and browsers mark it "Not secure" and turn off features such as
service workers and geolocation.

## The handshake

Before any HTTP is sent, the two sides agree on keys. TLS 1.3 needs one round trip:

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as Server
  B->>S: ClientHello: hostname, supported ciphers, public key share
  S->>B: ServerHello: chosen cipher, public key share
  Note over B,S: Both compute the same secret. Everything below is encrypted.
  S->>B: Certificate chain
  S->>B: Signature over the handshake so far
  S->>B: Finished
  Note over B: Checks the certificate and the signature
  B->>S: Finished
  B->>S: GET /orders
  S->>B: 200 OK
```

Each step is a piece from [How Encryption Works](./encryption):

- The **key exchange** creates a secret that's never sent.
- The **signature** proves that the server holds the private key belonging to its
  certificate. That keeps out an attacker in the middle.
- **Symmetric encryption** protects the actual traffic, because it's fast.

The certificate's key only signs. It doesn't encrypt your traffic. The exchanged
keys are new for each connection and thrown away afterwards, so someone who steals
the server's private key later can't decrypt traffic recorded earlier. This is
called **forward secrecy**. TLS 1.3 always has it, while TLS 1.2 has it only with
ECDHE or DHE ciphers.

A future quantum computer could break today's key exchange, including for traffic
recorded now. Current browsers and servers therefore combine X25519 with a
post-quantum algorithm, ML-KEM (you'll see `X25519MLKEM768`). You get this by
keeping your server software up to date.

## Certificates: who are you talking to?

A certificate is a signed statement: "this public key belongs to this hostname,
until this date". The signer is a **certificate authority** (CA), which first
checks that you control the domain.

<<< ../../examples/web/https.mjs#certificates{js}

Your browser or operating system comes with a list of CAs it trusts. A server
sends its own certificate plus one or more **intermediate** certificates, which
link it to a CA on that list:

```mermaid
flowchart LR
  R[Root CA, on your device] -->|signs| I[Intermediate CA] -->|signs| L[example.com]
```

The browser checks four things: the chain leads to a trusted CA, the hostname is
in the certificate, the date is valid, and the server can sign with the matching
private key. The example breaks the first three:

<<< ../../examples/web/https.mjs#verify{js}

::: danger Never turn verification off
`rejectUnauthorized: false`, `NODE_TLS_REJECT_UNAUTHORIZED=0`, `curl -k` and
Python's `verify=False` all accept the attacker's certificate, as the example
shows. The connection is still encrypted, but possibly to the wrong person. If a
service uses a private CA, trust that CA (`ca:` or `NODE_EXTRA_CA_CERTS`) instead.
:::

## Do you need to pay for a certificate?

No. Free certificates from CAs like [Let's Encrypt](https://letsencrypt.org/)
encrypt exactly as well as paid ones, and browsers show them the same way. Paid
"organization" and "extended validation" certificates check the company behind the
site, but browsers no longer display that prominently. Buy one only if a contract
or regulation demands it.

A certificate isn't secret, and every public one is listed in searchable
**Certificate Transparency** logs. So don't put anything confidential in a
hostname, like `secret-client-project.example.com`. The **private key** is the
secret part. If it leaks, get a new certificate with a new key and revoke the old one.
