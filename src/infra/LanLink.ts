import { connect, createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { seal, unseal } from './SyncCrypto';

/** The largest message accepted (a batch of 200 records stays far below it). */
export const MAX_MESSAGE = 16 * 1024 * 1024;
/** The largest question the answering side reads (#419): a question names at most 200 records, so only answers need MAX_MESSAGE. */
export const MAX_QUESTION = 64 * 1024;
/** A connection that has not delivered its whole question within this time is closed (#419). */
export const QUESTION_MS = 5_000;
/** At most this many other PCs may be connected at once. */
const MAX_CONNECTIONS = 8;

/** Thrown by ask() for every failure of the connection itself (cannot connect, timed out, closed early, wrong code, address not local), so the Sync screen can tell a network problem from any other failure (#506). */
export class LinkError extends Error {}

/** How the link checks addresses, encrypts and answers. */
export interface LinkOptions {
  key: Buffer;
  /** whether an address is on this PC's local network */
  isLan: (address: string) => boolean;
  /** answers one decrypted question */
  answer: (q: unknown) => object;
  /** how long a connection may take to deliver its whole question (default QUESTION_MS) */
  questionMs?: number;
}

/**
 * The encrypted question-and-answer link between PCs of a sync group (#383), over TCP on the local network only. One question per
 * connection: a 4-byte length, then the sealed message. A connection from outside the local network, or whose question does not open
 * with the group key, is over 64 KB or is not whole within 5 s (#419), is closed without an answer.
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
    const late = setTimeout(() => sock.destroy(), this.o.questionMs ?? QUESTION_MS);   // however slowly the bytes trickle in (#419)
    readMessage(sock, MAX_QUESTION).finally(() => clearTimeout(late)).then(data => {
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
      if (!this.o.isLan(address)) { reject(new LinkError('That address is not on the local network.')); return; }
      if (!Number.isInteger(port) || port < 1 || port > 65535) { reject(new LinkError('That PC announced an unusable port.')); return; }
      const sock = connect({ host: address, port });
      const fail = (e: Error) => { sock.destroy(); reject(e instanceof LinkError ? e : new LinkError(e.message)); };
      sock.setTimeout(timeoutMs, () => fail(new Error('timed out')));
      sock.on('error', fail);
      sock.on('connect', () => writeMessage(sock, seal(this.o.key, q)));
      readMessage(sock, MAX_MESSAGE).then(data => {
        sock.end();
        const a = unseal(this.o.key, data);
        if (a === undefined) reject(new LinkError('The answer did not open with this group\'s code.')); else resolve(a);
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
 * @param max the longest message accepted: a longer one is refused as soon as its length arrives
 * @returns the message, without its length
 */
function readMessage(sock: Socket, max: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = [];
    let have = 0, need = -1;
    const done = () => { sock.removeListener('data', onData); sock.removeListener('end', onEnd); sock.removeListener('close', onEnd); };
    const onEnd = () => { done(); reject(new Error('The connection closed before the whole message arrived.')); };
    const onData = (d: Buffer) => {
      parts.push(d); have += d.length;
      if (need < 0 && have >= 4) {
        need = Buffer.concat(parts).readUInt32BE(0);
        if (need > max) { done(); reject(new Error('message too large')); return; }
      }
      if (need >= 0 && have >= 4 + need) { done(); resolve(Buffer.concat(parts).subarray(4, 4 + need)); }
    };
    sock.on('data', onData); sock.on('end', onEnd); sock.on('close', onEnd);
  });
}
