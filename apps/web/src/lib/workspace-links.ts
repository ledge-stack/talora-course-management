export function classWorkspaceHref(offeringId: string) {
  return `/class-rep?offering=${encodeURIComponent(offeringId)}#work-queue-title`;
}

export function withOffering(href: string, offeringId: string) {
  const url = new URL(href, 'https://talora.invalid');
  url.searchParams.set('offering', offeringId);
  return url.pathname + url.search + url.hash;
}
