// Writes the file format of a PDF: numbered objects, and a list of where each one is.

/** Written into the PDF, so the app knows later that it is set in its own font. */
export const pdfCreator = 'Book Club';

const encoder = new TextEncoder();

export const hex = (value: number) => value.toString(16).padStart(4, '0');

/** Text outside of the pages, such as the title. */
export const hexText = (text: string) =>
  `<feff${Array.from({ length: text.length }, (_, at) => hex(text.charCodeAt(at))).join('')}>`;

// Firefox has it only since version 113. Without it the file is about four times larger, and works.
const canPack = typeof CompressionStream !== 'undefined';

async function pack(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([data]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export class PdfFile {
  private parts: Uint8Array<ArrayBuffer>[] = [];
  /** Objects are counted from 1. */
  private offsets: number[] = [0];
  private length = 0;

  constructor() {
    this.write('%PDF-1.7\n%âãÏÓ\n');
  }

  private write(part: string | Uint8Array<ArrayBuffer>) {
    const bytes = typeof part === 'string' ? encoder.encode(part) : part;
    this.parts.push(bytes);
    this.length += bytes.length;
  }

  /** Takes a number for an object that is added later, so that others can point to it. */
  reserve(): number {
    this.offsets.push(0);
    return this.offsets.length - 1;
  }

  add(content: string, id = this.reserve()): number {
    this.offsets[id] = this.length;
    this.write(`${id} 0 obj\n${content}\nendobj\n`);
    return id;
  }

  addPacked(data: Uint8Array<ArrayBuffer>, details: string): number {
    const id = this.reserve();
    this.offsets[id] = this.length;
    this.write(`${id} 0 obj\n<<${details}/Length ${data.length}>>stream\n`);
    this.write(data);
    this.write('\nendstream\nendobj\n');
    return id;
  }

  async addStream(content: string | Uint8Array<ArrayBuffer>): Promise<number> {
    const data = typeof content === 'string' ? encoder.encode(content) : content;
    return canPack
      ? this.addPacked(await pack(data), '/Filter/FlateDecode')
      : this.addPacked(data, '');
  }

  finish(root: number, info: number, fingerprint: string): Blob {
    const start = this.length;
    const count = this.offsets.length;
    const rows = this.offsets
      .slice(1)
      .map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`)
      .join('');
    this.write(`xref\n0 ${count}\n0000000000 65535 f \n${rows}`);
    this.write(
      `trailer\n<</Size ${count}/Root ${root} 0 R/Info ${info} 0 R/ID[<${fingerprint}><${fingerprint}>]>>\nstartxref\n${start}\n%%EOF\n`,
    );
    return new Blob(this.parts, { type: 'application/pdf' });
  }
}
