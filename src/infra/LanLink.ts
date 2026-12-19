import { connect, createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { seal, unseal } from './SyncCrypto';

/** The largest message accepted (a batch of 200 records stays far below it). */
export const MAX_MESSAGE = 16 * 1024 * 1024;
/** At most this many other PCs may be connected at once. */
const MAX_CONNECTIONS = 8;

/** How the link checks addresses, encrypts and answers. */
export interface LinkOptions {
  key: Buffer;
  /** whether an address is on this PC's local network */
  isLan: (address: string) => boolean;
  /** answers one decrypted question */
  answer: (q: unknown) => object;
}

/**
 * The encrypted question-and-answer link between PCs of a sync group (#383), over TCP on the local network only. One question per
 * connection: a 4-byte length, then the sealed message. A connection from outside the local network, or one that does not open with
 * the group key, is closed without an answer.
 */
export class LanLink {
  private server: Server | null = null;

  /** @param o the key, the address check and the answering side */
  constructor(private readonly o: LinkOptions) {}

  /**
   * Starts answering questions from other PCs.
   * @param port the TCP port (0 = any free port, which the announcements carry)
   * @returns the port it listens on
   */
  start(port = 0): Promise<number> {
    return new Promise((resolve, reject) => {
      const srv = createServer(sock => this.serve(sock));
      srv.maxConnections = MAX_CONNECTIONS;
      srv.once('error', reject);
      srv.listen(port, '0.0.0.0', () => {
        srv.removeListener('error', reject);
        srv.on('error', () => undefined);
        this.server = srv;
        resolve((srv.address() as AddressInfo).port);
      });
    });
  }

  /**
   * Answers one question on one connection.
   * @param sock the connection
   */
  private serve(sock: Socket): void {
    sock.on('error', () => undefined);
    sock.setTimeout(30_000, () => sock.destroy());
    if (!this.o.isLan(sock.remoteAddress ?? '')) { sock.destroy(); return; }
    readMessage(sock).then(data => {
      const q = unseal(this.o.key, data);
      if (q === undefined) { sock.destroy(); return; }
      let a: object;
      try { a = this.o.answer(q); } catch { a = { c: (q as { c?: unknown } | null)?.c, error: 'failed' }; }   // the tag tells "could not answer" from "not reached" (#420)
      writeMessage(sock, seal(this.o.key, a));
      sock.end();
    }, () => sock.destroy());
  }

  /**
   * Asks another PC of the group one question.
   * @param address the other PC's address (must be on the local network)
   * @param port its sync port
   * @param q the question
   * @param timeoutMs how long to wait for the answer
   * @returns the decrypted answer
   */
  ask(address: string, port: number, q: object, timeoutMs = 30_000): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (!this.o.isLan(address)) { reject(new Error('That address is not on the local network.')); return; }
      const sock = connect({ host: address, port });
      const fail = (e: Error) => { sock.destroy(); reject(e); };
      sock.setTimeout(timeoutMs, () => fail(new Error('timed out')));
      sock.on('error', fail);
      sock.on('connect', () => writeMessage(sock, seal(this.o.key, q)));
      readMessage(sock).then(data => {
        sock.end();
        const a = unseal(this.o.key, data);
        if (a === undefined) reject(new Error('The answer did not open with this group\'s code.')); else resolve(a);
      }, fail);
    });
  }

  /**
   * Stops answering.
   * @returns when the server is closed
   */
  stop(): Promise<void> {
    const s = this.server;
    this.server = null;
    return new Promise(resolve => { if (!s) { resolve(); return; } s.close(() => resolve()); });
  }
}

/**
 * Sends one message with its length in front.
 * @param sock the connection
 * @param data the sealed message
 */
function writeMessage(sock: Socket, data: Buffer): void {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  sock.write(Buffer.concat([len, data]));
}

/**
 * Reads one message with its length in front.
 * @param sock the connection
 * @returns the message, without its length
 */
function readMessage(sock: Socket): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = [];
    let have = 0, need = -1;
    const done = () => { sock.removeListener('data', onData); sock.removeListener('end', onEnd); sock.removeListener('close', onEnd); };
    const onEnd = () => { done(); reject(new Error('The connection closed before the whole message arrived.')); };
    const onData = (d: Buffer) => {
      parts.push(d); have += d.length;
      if (need < 0 && have >= 4) {
        need = Buffer.concat(parts).readUInt32BE(0);
        if (need > MAX_MESSAGE) { done(); reject(new Error('message too large')); return; }
      }
      if (need >= 0 && have >= 4 + need) { done(); resolve(Buffer.concat(parts).subarray(4, 4 + need)); }
    };
    sock.on('data', onData); sock.on('end', onEnd); sock.on('close', onEnd);
  });
}
