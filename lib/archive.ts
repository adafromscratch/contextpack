import { crc32, deflateRaw } from "node:zlib";
import { promisify } from "node:util";
import type { Source } from "./schema";

const deflate = promisify(deflateRaw);
type Note = Pick<Source, "title" | "markdown_content">;

export function safeName(title: string) {
  const clean = title.normalize("NFC").replace(/[\p{Cc}<>:"/\\|?*#^\[\]]+/gu, " ")
    .replace(/\s+/g, " ").trim().replace(/^[. ]+|[. ]+$/g, "");
  const name = Array.from(clean).slice(0, 56).join("").trimEnd() || "Untitled";
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name) ? "_" + name : name;
}

// Stream ZIP32 entries as they are compressed. Retain only the directory in memory.
export async function* zipNotes(notes: AsyncIterable<Note>) {
  const directory: Buffer[] = [];
  const names = new Set<string>();
  let offset = 0;
  let directorySize = 0;
  for await (const note of notes) {
    const base = safeName(note.title);
    let name = base;
    for (let n = 2; names.has(name.toLowerCase()); n++) name = `${base} (${n})`;
    names.add(name.toLowerCase());
    const filename = Buffer.from(name + ".md");
    const plain = Buffer.from(note.markdown_content);
    const data = await deflate(plain);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x800, 6); // UTF-8 filenames
    local.writeUInt16LE(8, 8); // DEFLATE
    local.writeUInt16LE(33, 12); // 1980-01-01, the first valid ZIP date
    local.writeUInt32LE(crc32(plain), 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(plain.length, 22);
    local.writeUInt16LE(filename.length, 26);

    const entry = Buffer.alloc(46 + filename.length);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(20, 4);
    local.copy(entry, 6, 4);
    entry.writeUInt32LE(offset, 42);
    filename.copy(entry, 46);
    directory.push(entry);
    directorySize += entry.length;
    offset += local.length + filename.length + data.length;
    if (offset + directorySize >= 0xffffffff || directory.length >= 65535)
      throw new Error("Folder exceeds ZIP32 limits.");
    yield Buffer.concat([local, filename, data]);
  }
  yield* directory;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(directory.length, 8);
  end.writeUInt16LE(directory.length, 10);
  end.writeUInt32LE(directorySize, 12);
  end.writeUInt32LE(offset, 16);
  yield end;
}
