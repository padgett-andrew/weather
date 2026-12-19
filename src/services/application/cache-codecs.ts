export interface EdgeCodec<T> {
  readonly namespace: string;
  readonly serialize: (value: T) => { body: BodyInit; contentType: string };
  readonly deserialize: (response: Response) => Promise<T>;
}

export interface CachedTile {
  readonly bytes: Uint8Array;
  readonly contentType: string;
}

export const jsonEdgeCodec: EdgeCodec<unknown> = {
  namespace: "json",
  serialize: (value) => ({
    body: JSON.stringify(value),
    contentType: "application/json; charset=utf-8",
  }),
  deserialize: (response) => response.json(),
};

export const tileEdgeCodec: EdgeCodec<CachedTile> = {
  namespace: "tile",
  serialize: (tile) => ({
    body: new Uint8Array(tile.bytes),
    contentType: tile.contentType,
  }),
  deserialize: async (response) => ({
    bytes: new Uint8Array(await response.arrayBuffer()),
    contentType: response.headers.get("Content-Type") || "image/png",
  }),
};

const utf8Encoder = new TextEncoder();

export function estimateJsonBytes(value: unknown): number {
  try {
    return utf8Encoder.encode(JSON.stringify(value)).byteLength;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}
