export function cleanExtractedText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\t/g, ' ')
    .replace(/[ \u00A0]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Splits cleaned text into overlapping chunks respecting paragraph and sentence
 * boundaries wherever possible so semantic context stays intact.
 */
export function chunkText(
  text: string,
  chunkSize = 600,
  chunkOverlap = 100
): string[] {
  const cleaned = cleanExtractedText(text);
  if (!cleaned) return [];

  const safeSize = Math.max(150, Math.min(4000, chunkSize));
  const safeOverlap = Math.max(0, Math.min(Math.floor(safeSize / 2), chunkOverlap));

  if (cleaned.length <= safeSize) {
    return [cleaned];
  }

  const paragraphs = cleaned.split(/\n\n+/);
  const chunks: string[] = [];
  let current = '';

  const pushWithOverlap = (block: string) => {
    chunks.push(block.trim());
    if (safeOverlap > 0 && block.length > safeOverlap) {
      const tail = block.slice(block.length - safeOverlap);
      const spaceIdx = tail.indexOf(' ');
      current = spaceIdx > 0 ? tail.slice(spaceIdx + 1) : tail;
    } else {
      current = '';
    }
  };

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;

    if ((current ? current.length + 2 : 0) + trimmed.length <= safeSize) {
      current = current ? `${current}\n\n${trimmed}` : trimmed;
      continue;
    }

    if (current) {
      pushWithOverlap(current);
    }

    // If a single paragraph exceeds safeSize, split by sentences or fixed window
    if (trimmed.length > safeSize) {
      const sentences = trimmed.match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g) || [trimmed];
      for (const sentence of sentences) {
        const s = sentence.trim();
        if (!s) continue;
        if ((current ? current.length + 1 : 0) + s.length <= safeSize) {
          current = current ? `${current} ${s}` : s;
        } else {
          if (current) {
            pushWithOverlap(current);
          }
          if (s.length > safeSize) {
            let start = 0;
            while (start < s.length) {
              const slice = s.slice(start, start + safeSize);
              chunks.push(slice.trim());
              if (start + safeSize >= s.length) break;
              start += safeSize - safeOverlap;
            }
            current = '';
          } else {
            current = s;
          }
        }
      }
    } else {
      current = trimmed;
    }
  }

  if (current.trim()) {
    chunks.push(current.trim());
  }

  return chunks.filter((c) => c.length > 0);
}
