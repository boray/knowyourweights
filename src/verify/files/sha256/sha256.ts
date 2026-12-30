import init from "./sha256.wasm?init";

/** sha256.rs has room for exactly this much at a time. A multiple of 64, so only the last slice needs padding. */
const SLICE = 8 * 1024 * 1024;

interface Exports {
  memory: WebAssembly.Memory;
  input(): number;
  state(): number;
  start(): void;
  blocks(count: number): void;
}

const loading = init().then((instance) => instance.exports as unknown as Exports);

/**
 * Lowercase hex SHA-256 of a file, read a slice at a time. The browser's own digest() needs the whole file in
 * memory, which doesn't work for weights of many gigabytes.
 */
export async function sha256(file: File, onRead: (bytes: number) => void): Promise<string> {
  const { memory, input, state, start, blocks } = await loading;
  const target = new Uint8Array(memory.buffer, input());
  start();
  let read = 0;
  do {
    const slice = new Uint8Array(await file.slice(read, read + SLICE).arrayBuffer());
    target.set(slice);
    read += slice.length;
    blocks((read < file.size ? slice.length : pad(target, slice.length, file.size)) / 64);
    onRead(slice.length);
  } while (read < file.size);
  return Array.from(new Uint32Array(memory.buffer, state(), 8), (word) => word.toString(16).padStart(8, "0")).join("");
}

/** Ends the message: a 1 bit, zeros, and its length in bits, up to a full block. Returns where that ends. */
function pad(target: Uint8Array, length: number, total: number): number {
  const end = Math.ceil((length + 9) / 64) * 64;
  target.fill(0, length, end);
  target[length] = 0x80;
  new DataView(target.buffer, target.byteOffset).setBigUint64(end - 8, BigInt(total) * 8n);
  return end;
}
