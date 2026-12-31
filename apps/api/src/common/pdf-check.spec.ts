import { randomBytes } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import PDFDocument from 'pdfkit';
import { pdfProblem } from './pdf-check.js';

const pdf = (...parts: Array<string | Buffer>) =>
  Buffer.concat(
    ['%PDF-1.7\n', ...parts, '\n%%EOF'].map((part) => Buffer.from(part)),
  );
const objectStream = (content: string | Buffer, extra = '') =>
  Buffer.concat([
    Buffer.from(
      `5 0 obj << /Type /ObjStm /N 1 /First 4 /Filter /FlateDecode ${extra}>>\nstream\r\n`,
    ),
    typeof content === 'string' ? deflateSync(content) : content,
    Buffer.from('\nendstream endobj'),
  ]);

describe('pdfProblem (NFR-007, SEC-005)', () => {
  it('accepts ordinary files, compressed or not', async () => {
    const made = await new Promise<Buffer>((resolve) => {
      const chunks: Buffer[] = [];
      const document = new PDFDocument();
      document.on('data', (chunk: Buffer) => chunks.push(chunk));
      document.on('end', () => resolve(Buffer.concat(chunks)));
      document.text('JavaScript and Launch are only words here').end();
    });
    expect(pdfProblem(made)).toBeNull();
    expect(pdfProblem(pdf(objectStream('1 0 << /Type /Page >>')))).toBeNull();
    expect(pdfProblem(pdf('1 0 obj << /S /GoTo >> endobj'))).toBeNull();
    expect(pdfProblem(pdf('1 0 obj << /LaunchPad 1 >> endobj'))).toBeNull();
  });

  it.each([
    ['a script', '<< /S /JavaScript /JS (app.alert(1)) >>'],
    ['a launch action', '<< /S/Launch/F(cmd.exe) >>'],
    ['an escaped name', '<< /S /J#61va#53cript /JS (x) >>'],
  ])('refuses %s, in the open or in an object stream', (_name, action) => {
    expect(pdfProblem(pdf(`1 0 obj ${action} endobj`))).toContain('script');
    expect(pdfProblem(pdf(objectStream(`1 0 ${action}`)))).toContain('script');
  });

  it('refuses what cannot be checked, but not encrypted files', () => {
    const noise = randomBytes(200);
    noise[0] = 0;
    expect(pdfProblem(pdf(objectStream(noise)))).toContain('not be checked');
    expect(
      pdfProblem(pdf(objectStream(noise), 'trailer << /Encrypt 9 0 R >>')),
    ).toBeNull();
    // 100 MB of nothing in 100 kB.
    expect(
      pdfProblem(
        pdf(objectStream(Buffer.from(deflateSync(Buffer.alloc(1e8))))),
      ),
    ).toContain('not be checked');
  });

  it('checks a 20 MB file quickly', () => {
    const started = Date.now();
    expect(pdfProblem(pdf(randomBytes(20 * 1024 * 1024)))).toBeNull();
    expect(Date.now() - started).toBeLessThan(2000);
  });
});
