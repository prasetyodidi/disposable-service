const pad = (n: number, width = 2): string => String(n).padStart(width, '0');

/** Download filename: watermarked-<yyyymmdd-HHMMSS>.<png|jpg> (local time). Never includes the source filename. */
export function watermarkFilename(now: Date, format: 'png' | 'jpeg'): string {
  const date = `${pad(now.getFullYear(), 4)}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `watermarked-${date}-${time}.${format === 'png' ? 'png' : 'jpg'}`;
}
