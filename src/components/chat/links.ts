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
