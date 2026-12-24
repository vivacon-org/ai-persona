type Box = { start: number; end: number };
type Frame = { at: number; size: number };

/** A frame this much larger than every other one around it shows a new picture: the frame before could not be reused. */
const JUMP = 1.35;
const AROUND_SECONDS = 0.6;

/** The length of an MP4 or MOV file; null when it cannot be read. */
export function mp4Seconds(bytes: Uint8Array): number | null {
  const view: DataView = viewOf(bytes);
  const header: Box | null = boxAt(view, ["moov", "mvhd"], { start: 0, end: bytes.length });
  const time: { scale: number; length: number } | null = header && timeOf(view, header);
  return time?.scale && time.length ? time.length / time.scale : null;
}

/**
 * The seconds at which the picture jumps, from the sizes of the stored frames, so nothing is decoded and it runs on
 * Workers too. Finds nearly all cuts of the H.264 files Instagram gives; other encoders hide more of them, so an empty
 * list does not mean one single take.
 */
export function mp4Cuts(bytes: Uint8Array): number[] {
  try {
    const frames: Frame[] = videoFrames(viewOf(bytes));
    const cuts: number[] = [];
    let from: number = 0;
    for (const [index, { at, size }] of frames.entries()) {
      while (frames[from]!.at < at - AROUND_SECONDS) from++;
      let largest: number = 0;
      for (let other: number = from; other < frames.length && frames[other]!.at <= at + AROUND_SECONDS; other++)
        if (other !== index) largest = Math.max(largest, frames[other]!.size);
      if (at >= 0.3 && largest && size > JUMP * largest) cuts.push(Math.round(at * 10) / 10);
    }
    return cuts;
  } catch {
    return []; // a broken table
  }
}

const viewOf = (bytes: Uint8Array): DataView => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** The frames of the video track in the order they are shown, without key frames: those are large at any place. */
function videoFrames(view: DataView): Frame[] {
  const moov: Box | null = boxAt(view, ["moov"], { start: 0, end: view.byteLength });
  const media: Box | undefined = (moov ? boxesIn(view, "trak", moov) : [])
    .flatMap((track) => boxAt(view, ["mdia"], track) ?? [])
    .find((box) => {
      const handler: Box | null = boxAt(view, ["hdlr"], box);
      return handler && nameAt(view, handler.start + 8) === "vide";
    });
  const header: Box | null = media ? boxAt(view, ["mdhd"], media) : null;
  const tables: Box | null = media ? boxAt(view, ["minf", "stbl"], media) : null;
  const sizes: Box | null = tables && boxAt(view, ["stsz"], tables);
  const durations: Box | null = tables && boxAt(view, ["stts"], tables);
  if (!header || !tables || !sizes || !durations || view.getUint32(sizes.start + 4)) return [];
  const { scale }: { scale: number } = timeOf(view, header);
  const delays: Box | null = boxAt(view, ["ctts"], tables);
  const keys: Box | null = boxAt(view, ["stss"], tables);
  const keyFrames: Set<number> = new Set();
  for (let i: number = 0; keys && i < view.getUint32(keys.start + 4); i++)
    keyFrames.add(view.getUint32(keys.start + 8 + i * 4));

  const duration: () => number = runs(view, durations);
  const delay: () => number = delays ? runs(view, delays) : () => 0;
  const frames: Frame[] = [];
  const count: number = Math.min(view.getUint32(sizes.start + 8), (sizes.end - sizes.start - 12) / 4);
  let decoded: number = 0;
  let first: number = Infinity;
  for (let i: number = 0; i < count; i++) {
    const at: number = (decoded + delay()) / scale;
    decoded += duration();
    first = Math.min(first, at);
    if (!keyFrames.has(i + 1)) frames.push({ at, size: view.getUint32(sizes.start + 12 + i * 4) });
  }
  return frames.map(({ at, size }) => ({ at: at - first, size })).sort((a, b) => a.at - b.at);
}

/** Reads a table of (count, value) pairs one frame at a time. */
function runs(view: DataView, table: Box): () => number {
  let at: number = table.start + 8;
  let left: number = 0;
  let value: number = 0;
  return () => {
    while (left === 0 && at + 8 <= table.end) {
      left = view.getUint32(at);
      value = view.getInt32(at + 4);
      at += 8;
    }
    left--;
    return value;
  };
}

/** Time units per second and length, from an "mvhd" or "mdhd" box. */
function timeOf(view: DataView, box: Box): { scale: number; length: number } {
  if (box.end - box.start < 20) return { scale: 0, length: 0 };
  const long: boolean = view.getUint8(box.start) === 1; // version 1 has 64-bit times
  const at: number = box.start + (long ? 20 : 12);
  if (at + (long ? 12 : 8) > box.end) return { scale: 0, length: 0 };
  return { scale: view.getUint32(at), length: long ? Number(view.getBigUint64(at + 4)) : view.getUint32(at + 4) };
}

function boxAt(view: DataView, path: string[], within: Box): Box | null {
  let box: Box | undefined = within;
  for (const name of path) box = box && boxesIn(view, name, box)[0];
  return box ?? null;
}

function boxesIn(view: DataView, name: string, { start, end }: Box): Box[] {
  const found: Box[] = [];
  for (let at: number = start; at + 8 <= end;) {
    let size: number = view.getUint32(at);
    let header: number = 8;
    if (size === 1 && at + 16 <= end) {
      size = Number(view.getBigUint64(at + 8));
      header = 16;
    } else if (size === 0) size = end - at; // up to the end of the file
    if (size < header) break;
    if (nameAt(view, at + 4) === name) found.push({ start: at + header, end: Math.min(end, at + size) });
    at += size;
  }
  return found;
}

const nameAt = (view: DataView, at: number): string =>
  String.fromCharCode(...[0, 1, 2, 3].map((offset) => view.getUint8(at + offset)));
