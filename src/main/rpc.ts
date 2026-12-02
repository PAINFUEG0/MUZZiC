/** @format */

import * as net from "node:net";
import { randomUUID } from "node:crypto";
import { EventEmitter, once } from "node:events";

// prettier-ignore
enum OP { HANDSHAKE, FRAME, CLOSE, PING, PONG }

export class RpcClient extends EventEmitter {
  user: any = null;
  #socket?: net.Socket;
  #buffer = Buffer.alloc(0);
  clientId = "1050423676689985606";
  #pending = new Map<string, (error?: Error, data?: any) => void>();

  #lastPayload = null;

  constructor() {
    super();
  }

  async setActivity(args: any) {
    if (!this.#socket || this.#socket.destroyed) await this.#login();
    if (JSON.stringify(args) === JSON.stringify(this.#lastPayload)) return;
    return this.#request("SET_ACTIVITY", args).then(() => (this.#lastPayload = args));
  }

  async clearActivity(pid = 1000) {
    return this.#request("SET_ACTIVITY", { pid });
  }

  async destroy() {
    const socket = this.#socket;
    if (!socket || socket.destroyed) return;
    this.#send(OP.CLOSE, {});
    socket.end();
    await once(socket, "close");
  }

  async #login() {
    await this.#connect();

    if (!this.#socket) throw new Error("Could not connect");

    const socket = this.#socket;
    socket.on("error", () => socket.destroy());
    socket.on("close", () => {
      this.#pending.forEach((done) => done(new Error("connection closed")));
      this.#pending.clear();
      this.emit("disconnected");
    });
    socket.on("data", (chunk) => this.#onData(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));

    const ready = once(this, "ready", { signal: AbortSignal.timeout(10e3) });
    this.#send(OP.HANDSHAKE, { v: 1, client_id: this.clientId });
    await ready;

    return this;
  }

  #connect() {
    return Promise.all(
      Array.from({ length: 10 }, (_, i) => {
        const socket = net.createConnection(
          process.platform === "win32"
            ? `\\\\?\\pipe\\discord-ipc-${i}`
            : `${(process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || process.env.TMP || process.env.TEMP || "/tmp").replace(/\/$/, "")}/discord-ipc-${i}`,
        );
        return once(socket, "connect")
          .then(() => (this.#socket = socket))
          .catch(() => socket.destroy());
      }),
    );
  }

  #send(op: number, data: unknown) {
    const json = JSON.stringify(data);
    const len = Buffer.byteLength(json);
    const packet = Buffer.alloc(8 + len);
    packet.writeInt32LE(op, 0);
    packet.writeInt32LE(len, 4);
    packet.write(json, 8);
    this.#socket?.write(packet);
  }

  #request(cmd: string, args: any) {
    const nonce = randomUUID();
    return new Promise<any>((resolve, reject) => {
      this.#pending.set(nonce, (error, data) => (error ? reject(error) : resolve(data)));
      this.#send(OP.FRAME, { cmd, args, nonce });
    });
  }

  #onData(chunk: Buffer) {
    this.#buffer = Buffer.concat([this.#buffer, chunk]);

    while (this.#buffer.length >= 8) {
      const op = this.#buffer.readInt32LE(0);
      const len = this.#buffer.readInt32LE(4);
      if (this.#buffer.length < 8 + len) return;

      const data = JSON.parse(this.#buffer.subarray(8, 8 + len).toString());
      this.#buffer = this.#buffer.subarray(8 + len);
      this.#onPacket(op, data);
    }
  }

  #onPacket(op: number, message: any) {
    if (op === OP.PING) return this.#send(OP.PONG, message);
    if (op === OP.CLOSE) return this.#socket?.destroy();
    if (op !== OP.FRAME || !message) return;

    if (message.cmd === "DISPATCH" && message.evt === "READY") {
      this.user = message.data.user ?? this.user;
      return this.emit("ready");
    }

    const done = this.#pending.get(message.nonce);
    if (!done) return message.evt && this.emit(message.evt, message.data);

    this.#pending.delete(message.nonce);
    done(message.evt === "ERROR" ? Object.assign(new Error(message.data.message), { code: message.data.code, data: message.data }) : undefined, message.data);
  }
}

export const rpcClient = new RpcClient();
