/** Link helpers shared by Markdown, citation pills and the Inspector Sources list. */

export const isHttpUrl = (u: string | null | undefined): u is string =>
  !!u && /^https?:\/\//i.test(u);

/** Host of an http(s) URL, or null. Shown next to external links so the real target is visible. */
export function hostOf(url: string | null | undefined): string | null {
  if (!isHttpUrl(url)) return null;
  try {
    return new URL(url).host || null;
  } catch {
    return null;
  }
}

/**
 * Only `obsidian://open?vault=…&file=…` is renderable as a link. Other obsidian:// actions
 * (new, search, hook, plugin URIs) can create notes or trigger plugins, so they stay blocked.
 */
export function isObsidianOpenUri(u: string | null | undefined): u is string {
  if (!u || !/^obsidian:\/\/open\?/i.test(u)) return false;
  try {
    const url = new URL(u);
    if (url.protocol !== 'obsidian:' || url.hostname.toLowerCase() !== 'open') return false;
    const keys = [...url.searchParams.keys()];
    return (
      keys.every((k) => k === 'vault' || k === 'file') &&
      url.searchParams.has('vault') &&
      !!url.searchParams.get('file')
    );
  } catch {
    return false;
  }
}
