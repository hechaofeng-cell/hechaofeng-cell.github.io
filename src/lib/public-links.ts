export function webUrl(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.href;
  } catch {
    return undefined;
  }
}

export function emailUrl(value: string): string | undefined {
  const email = value.trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return `mailto:${encodeURIComponent(email).replace('%40', '@')}`;
  }
}
