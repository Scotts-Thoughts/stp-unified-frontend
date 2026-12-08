import { deflateRawSync, inflateRawSync } from "zlib";

/**
 * Plain zips with no library: the Report button's zip (src/main/report.ts) and the Pokémon box's
 * "Export all boxes" and its import (src/main/box.ts).
 */

const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        table[n] = c >>> 0;
    }
    return table;
})();

function crc32(data: Buffer): number {
    let c = 0xffffffff;
    for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

export interface ZipEntry {
    name: string;
    data: Buffer;
}

/** A plain zip (PKZIP 2.0, UTF-8 names). PNGs are stored as they are; everything else is deflated. */
export function buildZip(entries: ZipEntry[], when: Date): Buffer {
    const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
    const date = ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
    const locals: Buffer[] = [];
    const centrals: Buffer[] = [];
    let offset = 0;
    for (const entry of entries) {
        const name = Buffer.from(entry.name, "utf-8");
        const store = entry.name.endsWith(".png");
        const body = store ? entry.data : deflateRawSync(entry.data);
        const crc = crc32(entry.data);

        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(20, 4);
        local.writeUInt16LE(0x0800, 6); // UTF-8 name
        local.writeUInt16LE(store ? 0 : 8, 8);
        local.writeUInt16LE(time, 10);
        local.writeUInt16LE(date, 12);
        local.writeUInt32LE(crc, 14);
        local.writeUInt32LE(body.length, 18);
        local.writeUInt32LE(entry.data.length, 22);
        local.writeUInt16LE(name.length, 26);
        locals.push(local, name, body);

        const central = Buffer.alloc(46);
        central.writeUInt32LE(0x02014b50, 0);
        central.writeUInt16LE(20, 4);
        central.writeUInt16LE(20, 6);
        central.writeUInt16LE(0x0800, 8);
        central.writeUInt16LE(store ? 0 : 8, 10);
        central.writeUInt16LE(time, 12);
        central.writeUInt16LE(date, 14);
        central.writeUInt32LE(crc, 16);
        central.writeUInt32LE(body.length, 20);
        central.writeUInt32LE(entry.data.length, 24);
        central.writeUInt16LE(name.length, 28);
        central.writeUInt32LE(offset, 42);
        centrals.push(central, name);

        offset += local.length + name.length + body.length;
    }
    const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(centralSize, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...locals, ...centrals, end]);
}


// --- reading -----------------------------------------------------------------------

export const MAX_ENTRY = 8 * 1024 * 1024;
export const MAX_TOTAL = 256 * 1024 * 1024;

/** Reads a plain zip (stored or deflated entries; what buildZip writes, and what Windows and the Mac make). */
export function readZip(data: Buffer): { name: string; data: Buffer }[] {
    let end = -1;
    for (let i = data.length - 22; i >= Math.max(0, data.length - 22 - 0xffff); i--) {
        if (data.readUInt32LE(i) === 0x06054b50) {
            end = i;
            break;
        }
    }
    if (end < 0) throw new Error("not a zip file");
    const count = data.readUInt16LE(end + 10);
    let offset = data.readUInt32LE(end + 16);
    const entries: { name: string; data: Buffer }[] = [];
    let total = 0;
    for (let n = 0; n < count; n++) {
        if (data.readUInt32LE(offset) !== 0x02014b50) throw new Error("the zip's directory is damaged");
        const method = data.readUInt16LE(offset + 10);
        const compressed = data.readUInt32LE(offset + 20);
        const size = data.readUInt32LE(offset + 24);
        const nameLength = data.readUInt16LE(offset + 28);
        const extraLength = data.readUInt16LE(offset + 30);
        const commentLength = data.readUInt16LE(offset + 32);
        const local = data.readUInt32LE(offset + 42);
        const name = data.toString("utf-8", offset + 46, offset + 46 + nameLength).replace(/\\/g, "/");
        offset += 46 + nameLength + extraLength + commentLength;
        if (name.endsWith("/")) continue;
        if (size > MAX_ENTRY || (total += size) > MAX_TOTAL) throw new Error(`${name} is too big for a box file`);
        if (data.readUInt32LE(local) !== 0x04034b50) throw new Error("the zip is damaged");
        const start = local + 30 + data.readUInt16LE(local + 26) + data.readUInt16LE(local + 28);
        const body = data.subarray(start, start + compressed);
        if (method === 0) entries.push({ name, data: Buffer.from(body) });
        else if (method === 8) entries.push({ name, data: inflateRawSync(body, { maxOutputLength: MAX_ENTRY }) });
        // other methods (and encrypted entries) are skipped
    }
    return entries;
}

