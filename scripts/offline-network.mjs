import { Socket } from "node:net";
import { syncBuiltinESMExports } from "node:module";

function blocked() {
  throw new Error("Offline verification forbids network access.");
}

// Covers fetch/SDK calls and TCP/TLS HTTP clients, including loopback.
globalThis.fetch = async () => blocked();
Socket.prototype.connect = blocked;
syncBuiltinESMExports();
