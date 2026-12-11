// The catalog publishes each descriptor and recording directly inside its immutable revision directory.
export const guidedLabRevision = (publishedUrl: string): string =>
  new URL(publishedUrl).pathname.split('/').at(-2) ?? ''

export const guidedLabActionPath = (
  slug: string,
  action: 'lab-media' | 'open-lab',
  publishedUrl: string
) =>
  `/open-science/use-cases/${encodeURIComponent(slug)}/${action}?revision=${encodeURIComponent(guidedLabRevision(publishedUrl))}`
