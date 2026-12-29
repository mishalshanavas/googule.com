export function sourceExcerpt(text: string, limit = 220) {
  const clean = text.replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/(^|\s)(?:#{1,6}|[-*>])(?=\s)/g, ' ')
    .replace(/\s+/g, ' ').trim();
  if (clean.length <= limit) return clean;
  const excerpt = clean.slice(0, limit).replace(/[\uD800-\uDBFF]$/, '');
  const lastSpace = excerpt.lastIndexOf(' ');
  return excerpt.slice(0, lastSpace > limit / 2 ? lastSpace : limit).trimEnd() + '…';
}
