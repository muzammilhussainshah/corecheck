import { inflateSync } from 'node:zlib';

/** A PDF name; any of its letters may be written as #xx. */
const name = (text: string): string =>
  `/${[...text]
    .map(
      (char) =>
        `(?:${char}|#${char
          .charCodeAt(0)
          .toString(16)
          .replace(/[a-f]/g, (h) => `[${h}${h.toUpperCase()}]`)})`,
    )
    .join('')}(?![\\w#])`;

/** Actions that run code or start a program when the file is opened. */
const ACTIVE = new RegExp(`${name('JavaScript')}|${name('Launch')}`);
const OBJECT_STREAM = new RegExp(name('ObjStm'), 'g');
const FILTER = new RegExp(`${name('Filter')}|${name('F')}`);
const ENCRYPTED = new RegExp(name('Encrypt'));

/** The most unpacked from one file, so a small one cannot exhaust memory. */
const MAX_UNPACKED = 64 * 1024 * 1024;

const ACTIVE_MESSAGE =
  'This PDF contains a script or a launch action, which CoreCheck does not accept. Print it to a new PDF and upload that.';
const UNREADABLE_MESSAGE =
  'This PDF could not be checked. Print it to a new PDF and upload that.';

/**
 * Why a PDF may not be kept, or null (NFR-007, SEC-005). Looks in the file
 * and in its compressed object streams, where newer files hold their actions.
 * An encrypted file's streams cannot be read, so only its open part is seen.
 */
export const pdfProblem = (body: Buffer): string | null => {
  const text = body.toString('latin1');
  if (ACTIVE.test(text)) return ACTIVE_MESSAGE;
  const encrypted = ENCRYPTED.test(text);
  let unpacked = 0;
  for (const match of text.matchAll(OBJECT_STREAM)) {
    const keyword = text.indexOf('stream', match.index);
    if (keyword === -1) continue;
    const dictionary = text.slice(
      text.lastIndexOf('obj', match.index) + 3,
      keyword,
    );
    // Uncompressed: already read with the rest of the file.
    if (!FILTER.test(dictionary)) continue;
    let start = keyword + 'stream'.length;
    if (text[start] === '\r') start += 1;
    if (text[start] === '\n') start += 1;
    let content: Buffer;
    try {
      content = inflateSync(body.subarray(start), {
        maxOutputLength: Math.max(1, MAX_UNPACKED - unpacked),
      });
    } catch {
      if (encrypted) continue;
      return UNREADABLE_MESSAGE;
    }
    unpacked += content.length;
    if (ACTIVE.test(content.toString('latin1'))) return ACTIVE_MESSAGE;
  }
  return null;
};
