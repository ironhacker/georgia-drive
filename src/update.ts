declare const __VERSION__: number;
export const VERSION = __VERSION__;

/** The published version if it is newer than `current`, otherwise 0. */
export const newer = (data: unknown, current = VERSION) => {
  const v = (data as { version?: unknown } | null)?.version;
  return typeof v === 'number' && Number.isInteger(v) && v > current ? v : 0;
};

/** Asks the site for its version. Being offline or getting an odd answer just means no update. */
export async function findUpdate(): Promise<number> {
  try {
    const r = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
    return r.ok ? newer(await r.json()) : 0;
  } catch { return 0; }
}

/** A new address makes the browser fetch the page again instead of using its saved copy. */
export const loadUpdate = (version: number) => location.replace(`${location.pathname}?v=${version}`);
