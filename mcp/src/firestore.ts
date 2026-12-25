// Minimal Firestore REST client. Every call carries the signed-in user's own
// Firebase ID token, so firestore.rules apply exactly as they do in the app.

export type Value =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { stringValue: string }
  | { arrayValue: { values?: Value[] } }
  | { mapValue: { fields?: Record<string, Value> } }
  | { referenceValue: string }
  | { bytesValue: string }
  | { geoPointValue: { latitude: number; longitude: number } };

export type Fields = Record<string, Value>;
export type Plain = null | boolean | number | string | Plain[] | { [k: string]: Plain };

export interface Doc {
  /** Last path segment. */
  id: string;
  data: Record<string, unknown>;
}

export function encodeValue(v: Plain): Value {
  if (v === null) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new TypeError('Non-finite number');
    return Number.isSafeInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  }
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encodeValue) } };
  return { mapValue: { fields: encodeFields(v) } };
}

export function encodeFields(o: Record<string, Plain>): Fields {
  const out: Fields = {};
  for (const [k, v] of Object.entries(o)) out[k] = encodeValue(v);
  return out;
}

export function decodeValue(v: Value): unknown {
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('timestampValue' in v) return Date.parse(v.timestampValue);
  if ('stringValue' in v) return v.stringValue;
  if ('arrayValue' in v) return (v.arrayValue.values ?? []).map(decodeValue);
  if ('mapValue' in v) return decodeFields(v.mapValue.fields ?? {});
  if ('referenceValue' in v) return v.referenceValue;
  if ('bytesValue' in v) return v.bytesValue;
  return v.geoPointValue;
}

export function decodeFields(f: Fields): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(f)) out[k] = decodeValue(v);
  return out;
}

export class FirestoreError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'FirestoreError';
  }
  get permissionDenied(): boolean {
    return this.status === 403 || this.code === 'PERMISSION_DENIED';
  }
}

export interface FieldTransform {
  fieldPath: string;
  setToServerValue?: 'REQUEST_TIME';
  increment?: Value;
}

export type Write = UpdateWrite | DeleteWrite;

export interface DeleteWrite {
  delete: string;
  currentDocument?: { exists: boolean };
}

export interface UpdateWrite {
  update: { name: string; fields: Fields };
  updateMask?: { fieldPaths: string[] };
  updateTransforms?: FieldTransform[];
  currentDocument?: { exists: boolean };
}

export interface FirestoreOptions {
  projectId: string;
  idToken: string;
  /** e.g. 'http://127.0.0.1:8080' for the emulator. */
  emulatorOrigin?: string;
  fetch?: typeof fetch;
}

const AUTO_ID_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** 20-character random id, the same shape the Firestore SDKs generate. */
export function autoId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(40));
  let id = '';
  for (const b of bytes) {
    // Rejection sampling keeps the distribution uniform (62 * 4 = 248).
    if (b < 248) id += AUTO_ID_CHARS[b % 62];
    if (id.length === 20) return id;
  }
  return id + autoId().slice(0, 20 - id.length);
}

const SEGMENT = /^[^/]{1,1500}$/;

export class Firestore {
  readonly root: string;
  private readonly base: string;
  private readonly fetchFn: typeof fetch;

  constructor(private readonly opts: FirestoreOptions) {
    this.root = `projects/${opts.projectId}/databases/(default)/documents`;
    const origin = opts.emulatorOrigin ?? 'https://firestore.googleapis.com';
    this.base = `${origin}/v1`;
    this.fetchFn = opts.fetch ?? ((input, init) => fetch(input, init));
  }

  /** Full resource name of a document or collection under the database root. */
  path(...segments: string[]): string {
    for (const s of segments) {
      if (!SEGMENT.test(s) || s === '.' || s === '..') throw new TypeError('Invalid path segment');
    }
    return `${this.root}/${segments.join('/')}`;
  }

  private url(resource: string, suffix = ''): string {
    const encoded = resource
      .split('/')
      .map((s) => (s === '(default)' ? s : encodeURIComponent(s)))
      .join('/');
    return `${this.base}/${encoded}${suffix}`;
  }

  private async call(url: string, init: RequestInit = {}): Promise<unknown> {
    const res = await this.fetchFn(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.opts.idToken}`,
        'Content-Type': 'application/json',
        ...(init.headers ?? {}),
      },
    });
    if (res.ok) return res.json();
    let code = 'UNKNOWN';
    let message = `Firestore HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { error?: { status?: string; message?: string } };
      code = body.error?.status ?? code;
      if (body.error?.message) message = body.error.message;
    } catch {
      // Non-JSON error body; keep the generic message.
    }
    throw new FirestoreError(res.status, code, message);
  }

  async get(...segments: string[]): Promise<Doc | null> {
    try {
      const d = (await this.call(this.url(this.path(...segments)))) as { name: string; fields?: Fields };
      return toDoc(d);
    } catch (e) {
      if (e instanceof FirestoreError && e.status === 404) return null;
      throw e;
    }
  }

  /** All documents of a collection (paged). */
  async list(...segments: string[]): Promise<Doc[]> {
    const out: Doc[] = [];
    let pageToken = '';
    for (let page = 0; page < 50; page++) {
      const q = new URLSearchParams({ pageSize: '300' });
      if (pageToken) q.set('pageToken', pageToken);
      const res = (await this.call(`${this.url(this.path(...segments))}?${q}`)) as {
        documents?: { name: string; fields?: Fields }[];
        nextPageToken?: string;
      };
      for (const d of res.documents ?? []) out.push(toDoc(d));
      if (!res.nextPageToken) return out;
      pageToken = res.nextPageToken;
    }
    return out;
  }

  /** Documents of `collectionId` under `parent` where `field == value`. */
  async whereEqual(parent: string[], collectionId: string, field: string, value: Plain): Promise<Doc[]> {
    const res = (await this.call(this.url(this.path(...parent), ':runQuery'), {
      method: 'POST',
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId }],
          where: { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: encodeValue(value) } },
          limit: 2000,
        },
      }),
    })) as { document?: { name: string; fields?: Fields } }[];
    return res.filter((r) => r.document).map((r) => toDoc(r.document!));
  }

  /**
   * Newest documents first by a timestamp field, optionally only from `since`
   * (epoch ms). Range and order on the same field need no composite index.
   */
  async recent(
    parent: string[],
    collectionId: string,
    field: string,
    opts: { since?: number; limit: number },
  ): Promise<Doc[]> {
    const structuredQuery: Record<string, unknown> = {
      from: [{ collectionId }],
      orderBy: [{ field: { fieldPath: field }, direction: 'DESCENDING' }],
      limit: opts.limit,
    };
    if (opts.since !== undefined) {
      structuredQuery.where = {
        fieldFilter: {
          field: { fieldPath: field },
          op: 'GREATER_THAN_OR_EQUAL',
          value: { timestampValue: new Date(opts.since).toISOString() },
        },
      };
    }
    const res = (await this.call(this.url(this.path(...parent), ':runQuery'), {
      method: 'POST',
      body: JSON.stringify({ structuredQuery }),
    })) as { document?: { name: string; fields?: Fields } }[];
    return res.filter((r) => r.document).map((r) => toDoc(r.document!));
  }

  /** Atomic commit of up to a handful of writes. */
  async commit(writes: Write[]): Promise<void> {
    if (writes.length === 0) return;
    await this.call(this.url(this.root, ':commit'), {
      method: 'POST',
      body: JSON.stringify({ writes }),
    });
  }
}

function toDoc(d: { name: string; fields?: Fields }): Doc {
  return { id: d.name.slice(d.name.lastIndexOf('/') + 1), data: decodeFields(d.fields ?? {}) };
}

// ---------- write builders ----------

/** Replaces (or creates) the whole document; `serverTime` fields get request.time. */
export function setWrite(name: string, data: Record<string, Plain>, serverTime: string[] = []): UpdateWrite {
  const w: UpdateWrite = { update: { name, fields: encodeFields(data) } };
  if (serverTime.length) w.updateTransforms = serverTime.map((f) => ({ fieldPath: f, setToServerValue: 'REQUEST_TIME' }));
  return w;
}

/** Creates the document; fails if it already exists. */
export function createWrite(name: string, data: Record<string, Plain>, serverTime: string[] = []): UpdateWrite {
  return { ...setWrite(name, data, serverTime), currentDocument: { exists: false } };
}

/** Updates only the given fields of an existing document. */
export function updateWrite(
  name: string,
  data: Record<string, Plain>,
  opts: { serverTime?: string[]; increment?: Record<string, number> } = {},
): UpdateWrite {
  // An empty mask could be read as "replace the whole document": never send one.
  if (Object.keys(data).length === 0) throw new TypeError('updateWrite needs at least one field');
  const transforms: FieldTransform[] = (opts.serverTime ?? []).map((f) => ({
    fieldPath: f,
    setToServerValue: 'REQUEST_TIME',
  }));
  for (const [f, by] of Object.entries(opts.increment ?? {})) {
    transforms.push({ fieldPath: f, increment: encodeValue(by) });
  }
  const w: UpdateWrite = {
    update: { name, fields: encodeFields(data) },
    updateMask: { fieldPaths: Object.keys(data) },
    currentDocument: { exists: true },
  };
  if (transforms.length) w.updateTransforms = transforms;
  return w;
}
