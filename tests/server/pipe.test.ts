import { constants, createDeflateRaw } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { Unpacker } from '../../src/client/net/unpacker.ts';

/** Comprime como o servidor: uma mensagem por linha, com memória entre elas. */
const packer = () => {
  const deflate = createDeflateRaw({ windowBits: 13 });
  let ready: Buffer[] = [];
  deflate.on('data', (chunk: Buffer) => ready.push(chunk));
  return (text: string) =>
    new Promise<Uint8Array>((resolve) => {
      deflate.write(`${text}\n`);
      deflate.flush(constants.Z_SYNC_FLUSH, () => {
        const data = new Uint8Array(Buffer.concat(ready));
        ready = [];
        resolve(data);
      });
    });
};

describe('abrir o que o servidor comprimiu', () => {
  test('cada mensagem sai inteira assim que chega, com acento e emoji', async () => {
    const pack = packer();
    const unpacker = new Unpacker();
    for (const text of ['{"nome":"João 🐔"}', '{"nome":"Coxão"}', '{"nome":"João 🐔"}']) {
      expect(unpacker.push(await pack(text))).toEqual([text]);
    }
  });

  test('não importa onde a rede corta: a mensagem só sai quando está completa', async () => {
    const pack = packer();
    const unpacker = new Unpacker();
    const texts = ['{"a":"çãé 🎩"}', '{"b":2}', '{"c":[1,2,3]}'];
    const stream = Buffer.concat(await Promise.all(texts.map((text) => pack(text))));
    const got: string[] = [];
    for (const byte of stream) got.push(...unpacker.push(new Uint8Array([byte])));
    expect(got).toEqual(texts);
  });

  test('várias mensagens num pedaço só saem separadas e na ordem', async () => {
    const pack = packer();
    const both = Buffer.concat([await pack('{"n":1}'), await pack('{"n":2}')]);
    expect(new Unpacker().push(new Uint8Array(both))).toEqual(['{"n":1}', '{"n":2}']);
  });

  test('dados corrompidos dão erro, em vez de virar uma mensagem errada', () => {
    expect(() => new Unpacker().push(new Uint8Array([0xff, 0xfe, 0x12, 0x99, 0x03, 0x44]))).toThrow();
  });
});
