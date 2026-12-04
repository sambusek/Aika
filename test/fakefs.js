// Finta File System Access API in memoria, per i test.
let clock = 1;
export class FakeFile { constructor(name) { this.kind = 'file'; this.name = name; this.data = new Uint8Array(); this.mod = clock++; }
  async getFile() { const d = this.data, m = this.mod; return { lastModified: m, size: d.length, text: async () => new TextDecoder().decode(d), arrayBuffer: async () => d.buffer.slice(d.byteOffset, d.byteOffset + d.length) }; }
  async createWritable() { const self = this; let buf = []; return { write: async c => { if (typeof c === 'string') buf.push(new TextEncoder().encode(c)); else if (c instanceof Uint8Array) buf.push(c); else if (c && c.arrayBuffer) buf.push(new Uint8Array(await c.arrayBuffer())); }, close: async () => { const n = buf.reduce((s, b) => s + b.length, 0), out = new Uint8Array(n); let o = 0; for (const b of buf) { out.set(b, o); o += b.length; } self.data = out; self.mod = clock++; } }; }
}
export class FakeDir { constructor(name = '') { this.kind = 'directory'; this.name = name; this.kids = new Map(); }
  async getDirectoryHandle(n, o = {}) { let k = this.kids.get(n); if (!k) { if (!o.create) throw new Error('NotFound ' + n); k = new FakeDir(n); this.kids.set(n, k); } return k; }
  async getFileHandle(n, o = {}) { let k = this.kids.get(n); if (!k) { if (!o.create) throw new Error('NotFound ' + n); k = new FakeFile(n); this.kids.set(n, k); } return k; }
  async removeEntry(n) { if (!this.kids.delete(n)) throw new Error('NotFound'); }
  async *entries() { for (const e of [...this.kids]) yield e; }
}
export async function put(root, path, text) { const parts = path.split('/'); const name = parts.pop(); let d = root; for (const p of parts) d = await d.getDirectoryHandle(p, { create: true }); const f = await d.getFileHandle(name, { create: true }); const w = await f.createWritable(); await w.write(text); await w.close(); }
export async function get(root, path) { const parts = path.split('/'); const name = parts.pop(); let d = root; for (const p of parts) d = await d.getDirectoryHandle(p); return (await (await d.getFileHandle(name)).getFile()).text(); }
export function tree(d, pre = '') { let out = []; for (const [n, k] of d.kids) { if (n.startsWith('.')) continue; const p = pre ? pre + '/' + n : n; if (k.kind === 'directory') out = out.concat(tree(k, p)); else out.push(p); } return out.sort(); }
