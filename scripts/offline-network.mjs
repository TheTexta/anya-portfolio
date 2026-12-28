import { Socket } from "node:net";
import { syncBuiltinESMExports } from "node:module";

function blocked() {
  throw new Error("Offline verification forbids network access.");
}

globalThis.fetch = async () => blocked();
Socket.prototype.connect = blocked;
syncBuiltinESMExports();
