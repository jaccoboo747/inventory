import { describe, expect, it } from 'vitest';
import {
  autoId,
  decodeFields,
  encodeFields,
  Firestore,
  FirestoreError,
  updateWrite,
  createWrite,
} from '../src/firestore';

describe('value codec', () => {
  it('round-trips plain data', () => {
    const data = { s: 'á', i: 3, d: 0.5, b: true, n: null, a: [1, 'x'], m: { k: 2 } };
    expect(decodeFields(encodeFields(data))).toEqual(data);
  });

  it('encodes integers as strings and rejects non-finite numbers', () => {
    expect(encodeFields({ q: 400 })).toEqual({ q: { integerValue: '400' } });
    expect(encodeFields({ q: 1.5 })).toEqual({ q: { doubleValue: 1.5 } });
    expect(() => encodeFields({ q: Number.NaN })).toThrow();
  });

  it('decodes timestamps to millis', () => {
    expect(decodeFields({ t: { timestampValue: '2026-12-25T10:00:00Z' } })).toEqual({ t: Date.parse('2026-12-25T10:00:00Z') });
  });
});

describe('write builders', () => {
  it('never sends an empty update mask', () => {
    expect(() => updateWrite('x', {})).toThrow();
  });

  it('builds masked updates with transforms', () => {
    expect(updateWrite('doc', { status: 'x' }, { serverTime: ['updatedAt'], increment: { quantity: -2 } })).toEqual({
      update: { name: 'doc', fields: { status: { stringValue: 'x' } } },
      updateMask: { fieldPaths: ['status'] },
      currentDocument: { exists: true },
      updateTransforms: [
        { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
        { fieldPath: 'quantity', increment: { integerValue: '-2' } },
      ],
    });
    expect(createWrite('doc', { a: 1 }).currentDocument).toEqual({ exists: false });
  });
});

describe('autoId', () => {
  it('makes 20 alphanumeric characters', () => {
    for (let i = 0; i < 50; i++) expect(autoId()).toMatch(/^[A-Za-z0-9]{20}$/);
  });
});

function client(responses: Array<{ status: number; body: unknown }>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const r = responses.shift()!;
    return new Response(JSON.stringify(r.body), { status: r.status });
  }) as unknown as typeof fetch;
  return { fs: new Firestore({ projectId: 'proj', idToken: 'tok', fetch: fetchFn }), calls };
}

describe('Firestore client', () => {
  it('sends the user token and encodes path segments', async () => {
    const { fs, calls } = client([{ status: 200, body: { name: 'x/users/a b', fields: { k: { stringValue: 'v' } } } }]);
    const d = await fs.get('users', 'a b');
    expect(d).toEqual({ id: 'a b', data: { k: 'v' } });
    expect(calls[0]!.url).toBe('https://firestore.googleapis.com/v1/projects/proj/databases/(default)/documents/users/a%20b');
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('returns null for missing docs and typed errors for denied ones', async () => {
    const { fs } = client([
      { status: 404, body: { error: { status: 'NOT_FOUND' } } },
      { status: 403, body: { error: { status: 'PERMISSION_DENIED', message: 'Missing or insufficient permissions.' } } },
    ]);
    expect(await fs.get('users', 'x')).toBeNull();
    const err = await fs.get('users', 'y').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FirestoreError);
    expect((err as FirestoreError).permissionDenied).toBe(true);
  });

  it('rejects path traversal', () => {
    const { fs } = client([]);
    expect(() => fs.path('users', '..')).toThrow();
    expect(() => fs.path('users', 'a/b')).toThrow();
    expect(() => fs.path('users', '')).toThrow();
  });

  it('pages through collections and commits to documents:commit', async () => {
    const { fs, calls } = client([
      { status: 200, body: { documents: [{ name: 'a/1' }], nextPageToken: 'n' } },
      { status: 200, body: { documents: [{ name: 'a/2' }] } },
      { status: 200, body: {} },
    ]);
    expect((await fs.list('households', 'h', 'items')).map((d) => d.id)).toEqual(['1', '2']);
    expect(calls[1]!.url).toContain('pageToken=n');
    await fs.commit([createWrite('n', { a: 1 })]);
    expect(calls[2]!.url).toBe('https://firestore.googleapis.com/v1/projects/proj/databases/(default)/documents:commit');
  });
});
