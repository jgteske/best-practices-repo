/**
 * What HTTPS does and doesn't protect, on real servers: a wiretap on HTTP and
 * HTTPS, and a client that meets untrusted, wrong and expired certificates.
 *
 * Needs the `openssl` command, for a throwaway certificate authority.
 * Run: node examples/web/https.mjs
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import tls from "node:tls";

const dir = mkdtempSync(join(tmpdir(), "https-example-"));
const servers = [];

// #region certificates
const openssl = (...args) => execFileSync("openssl", args, { cwd: dir, stdio: "pipe" });
const EC_KEY = ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes"];

// A certificate authority is a key pair, plus a certificate it signed for itself.
function createAuthority(name) {
  openssl("req", "-x509", ...EC_KEY, "-keyout", `${name}.key`, "-out", `${name}.crt`, "-subj", `/CN=${name}`, "-days", "1");
}

// The site makes its own key and sends the authority a signing request (CSR).
// The authority returns a certificate: "this public key belongs to this hostname".
function issueCertificate(authority, name, hostname, days) {
  openssl("req", "-new", ...EC_KEY, "-keyout", `${name}.key`, "-out", `${name}.csr`, "-subj", `/CN=${hostname}`);
  writeFileSync(join(dir, `${name}.ext`), `subjectAltName=DNS:${hostname}\n`);
  openssl("x509", "-req", "-in", `${name}.csr`, "-CA", `${authority}.crt`, "-CAkey", `${authority}.key`,
    "-CAcreateserial", "-days", String(days), "-extfile", `${name}.ext`, "-out", `${name}.crt`);
  return { key: read(`${name}.key`), cert: read(`${name}.crt`) };
}
// #endregion certificates

function read(file) {
  return readFileSync(join(dir, file));
}

async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  servers.push(server);
  return server.address().port;
}

const reply = (request, response) => response.end("hello");

/** A TCP proxy that forwards everything and keeps a copy: anyone on the network path. */
async function wiretap(targetPort) {
  const captured = [];
  const port = await listen(net.createServer((client) => {
    const target = net.connect(targetPort, "127.0.0.1");
    client.on("data", (chunk) => captured.push(chunk));
    client.pipe(target).pipe(client);
    client.on("error", () => target.destroy());
    target.on("error", () => client.destroy());
  }));
  return { port, seen: () => Buffer.concat(captured).toString("latin1") };
}

/** Sends a request with a session cookie, as if DNS had resolved shop.example to this port. */
function request(client, port, options = {}) {
  return new Promise((resolve, reject) => {
    client.get({
      host: "127.0.0.1", port, path: "/orders", agent: false,
      servername: "shop.example",
      headers: { host: "shop.example", cookie: "session=s3cret" },
      ...options,
    }, (response) => {
      const protocol = response.socket.getProtocol?.();
      response.resume().on("end", () => resolve({ status: response.statusCode, protocol }));
    }).on("error", reject);
  });
}

try {
  createAuthority("trusted-ca");
  createAuthority("attacker-ca");
  const ca = read("trusted-ca.crt");
  const site = issueCertificate("trusted-ca", "site", "shop.example", 1);
  const sitePort = await listen(https.createServer(site, reply));

  // #region wiretap
  const plain = await wiretap(await listen(http.createServer(reply)));
  await request(http, plain.port);
  assert.ok(plain.seen().includes("session=s3cret")); // HTTP: anyone on the way can copy the session

  const encrypted = await wiretap(sitePort);
  await request(https, encrypted.port, { ca });
  assert.ok(!encrypted.seen().includes("session=s3cret")); // HTTPS: the cookie is hidden...
  assert.ok(!encrypted.seen().includes("/orders"));        // ...and so is the path
  assert.ok(encrypted.seen().includes("shop.example"));    // but the hostname is readable
  // #endregion wiretap

  // #region verify
  const rejectedWith = (code) => (error) => error.code === code;

  // The certificate checks out: signed by a CA we trust, for this name, still valid.
  assert.deepEqual(await request(https, sitePort, { ca }), { status: 200, protocol: "TLSv1.3" });

  // An attacker can create a certificate for any name, but not one signed by a CA we trust.
  const fake = issueCertificate("attacker-ca", "fake", "shop.example", 1);
  const fakePort = await listen(https.createServer(fake, reply));
  await assert.rejects(request(https, fakePort, { ca }), rejectedWith("UNABLE_TO_VERIFY_LEAF_SIGNATURE"));

  // With verification switched off, the same attacker receives the session cookie.
  assert.equal((await request(https, fakePort, { rejectUnauthorized: false })).status, 200);

  // A real certificate, but for another name.
  await assert.rejects(request(https, sitePort, { ca, servername: "bank.example" }),
    rejectedWith("ERR_TLS_CERT_ALTNAME_INVALID"));

  // An expired certificate: this is what visitors get when renewal stops working.
  const old = issueCertificate("trusted-ca", "old", "shop.example", 0); // valid until right now
  const oldPort = await listen(https.createServer(old, reply));
  await sleep(1500);
  await assert.rejects(request(https, oldPort, { ca }), rejectedWith("CERT_HAS_EXPIRED"));
  // #endregion verify

  // #region expiry
  async function daysLeft(host, port = 443, options = {}) {
    const socket = tls.connect({ host, port, servername: host, ...options });
    try {
      // Fails on an invalid certificate too, which is worth an alert as well.
      await once(socket, "secureConnect", { signal: AbortSignal.timeout(10_000) });
      return (Date.parse(socket.getPeerCertificate().valid_to) - Date.now()) / 86_400_000;
    } finally {
      socket.destroy();
    }
  }
  // #endregion expiry

  const left = await daysLeft("127.0.0.1", sitePort, { servername: "shop.example", ca });
  assert.ok(left > 0.9 && left <= 1, `one day left, got ${left}`);
  await assert.rejects(daysLeft("127.0.0.1", oldPort, { servername: "shop.example", ca }), rejectedWith("CERT_HAS_EXPIRED"));
} finally {
  for (const server of servers) server.close();
  rmSync(dir, { recursive: true, force: true });
}

console.log("https: wiretap, certificate checks and expiry checked");
