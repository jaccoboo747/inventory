// Node stand-ins for the Workers runtime, used by the end-to-end flow test.

export const TEST_RESOURCE = 'https://mcp.test/mcp';

/** `import { env } from 'cloudflare:workers'` resolves here in tests. */
export const env = {
  MCP_RESOURCE: TEST_RESOURCE,
  ALLOWED_REDIRECT_HOSTS: 'claude.ai,claude.com,chatgpt.com',
};

export class WorkerEntrypoint {
  constructor(
    readonly ctx: unknown,
    readonly env: unknown,
  ) {}
}

interface Entry {
  value: string;
  metadata?: unknown;
  expiresAt?: number;
}

/** Enough of KVNamespace for the OAuth provider. */
export class MemoryKV {
  private readonly map = new Map<string, Entry>();

  private live(key: string): Entry | undefined {
    const e = this.map.get(key);
    if (e?.expiresAt !== undefined && e.expiresAt <= Date.now()) {
      this.map.delete(key);
      return undefined;
    }
    return e;
  }

  async get(key: string, opts?: { type?: string } | string): Promise<unknown> {
    const e = this.live(key);
    if (!e) return null;
    const type = typeof opts === 'string' ? opts : opts?.type;
    return type === 'json' ? JSON.parse(e.value) : e.value;
  }

  async put(key: string, value: string, opts: { expirationTtl?: number; expiration?: number; metadata?: unknown } = {}) {
    const expiresAt = opts.expirationTtl
      ? Date.now() + opts.expirationTtl * 1000
      : opts.expiration
        ? opts.expiration * 1000
        : undefined;
    this.map.set(key, { value, metadata: opts.metadata, expiresAt });
  }

  async delete(key: string) {
    this.map.delete(key);
  }

  async list(opts: { prefix?: string; limit?: number; cursor?: string } = {}) {
    const keys = [...this.map.keys()]
      .filter((k) => k.startsWith(opts.prefix ?? '') && this.live(k))
      .sort()
      .map((name) => {
        const e = this.map.get(name)!;
        return { name, metadata: e.metadata, expiration: e.expiresAt ? Math.floor(e.expiresAt / 1000) : undefined };
      });
    return { keys, list_complete: true, cursor: '' };
  }
}

/** Minimal cookie jar keyed by cookie name. */
export class CookieJar {
  private readonly cookies = new Map<string, string>();

  store(res: Response) {
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const i = pair!.indexOf('=');
      const name = pair!.slice(0, i);
      const value = pair!.slice(i + 1);
      if (/max-age=0/i.test(c) || value === '') this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  header(): string {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }
}
