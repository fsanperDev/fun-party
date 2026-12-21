import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  deleteRulebook,
  exportRulebooks,
  fetchRulebookPdf,
  getRulebook,
  getRulebookFiles,
  importRulebooks,
  listRulebooks,
  MAX_RULEBOOK_BYTES,
  RulebookBlockedError,
  saveRulebook,
  validateRulebookFiles,
  type PdfExtractor,
} from './store';

const pdfBlob = (body = 'contenido') => new Blob([`%PDF-1.7\n${body}`], { type: 'application/pdf' });
const file = (blob: Blob, name: string) => Object.assign(blob, { name }) as unknown as File;
const fakeExtract: PdfExtractor = async () => ({ pages: 3, text: ['Objetivo del juego', 'Preparación', 'Puntuación'] });

beforeEach(async () => {
  for (const r of await listRulebooks()) await deleteRulebook(r.game_id);
});

describe('validateRulebookFiles', () => {
  const f = (name: string, type: string, size = 100) => ({ name, type, size });
  it('acepta un PDF o varias fotos', () => {
    expect(validateRulebookFiles([f('reglas.pdf', 'application/pdf')])).toBe('pdf');
    expect(validateRulebookFiles([f('1.jpg', 'image/jpeg'), f('2.png', 'image/png')])).toBe('images');
  });
  it.each([
    [[], 'Elige un PDF'],
    [[f('a.pdf', 'application/pdf'), f('b.jpg', 'image/jpeg')], 'un solo PDF'],
    [[f('a.pdf', 'application/pdf', MAX_RULEBOOK_BYTES + 1)], 'máximo'],
    [[f('reglas.docx', 'application/msword')], 'Formato no admitido'],
    [Array.from({ length: 61 }, (_, i) => f(`${i}.jpg`, 'image/jpeg')), '60 fotos'],
  ])('rechaza casos no válidos (%#)', (files, msg) => {
    expect(() => validateRulebookFiles(files as never)).toThrow(msg as string);
  });
});

describe('guardar y leer reglamentos', () => {
  it('guarda un PDF con su texto por página y lo recupera', async () => {
    const meta = await saveRulebook('skyjo', [file(pdfBlob(), 'skyjo-reglas.pdf')], { source: 'upload', extract: fakeExtract });
    expect(meta).toMatchObject({ game_id: 'skyjo', kind: 'pdf', file_name: 'skyjo-reglas.pdf', pages: 3, source: 'upload' });
    expect((await getRulebook('skyjo'))?.text[0]).toBe('Objetivo del juego');
    const [stored] = await getRulebookFiles('skyjo');
    expect(await stored.text()).toContain('%PDF-1.7');
  });

  it('rechaza un archivo .pdf que no es un PDF', async () => {
    await expect(saveRulebook('x', [file(new Blob(['<html>'], { type: 'application/pdf' }), 'falso.pdf')], { source: 'upload', extract: fakeExtract })).rejects.toThrow(
      'no es un PDF válido',
    );
    expect(await getRulebook('x')).toBeNull();
  });

  it('informa de un PDF dañado', async () => {
    const broken: PdfExtractor = async () => {
      throw new Error('Invalid PDF structure');
    };
    await expect(saveRulebook('x', [file(pdfBlob(), 'a.pdf')], { source: 'upload', extract: broken })).rejects.toThrow('No se pudo leer el PDF');
  });

  it('guarda fotos de las páginas (una página por foto)', async () => {
    const imgs = [1, 2].map((n) => file(new Blob([`img${n}`], { type: 'image/jpeg' }), `${n}.jpg`));
    const meta = await saveRulebook('uno', imgs, { source: 'upload' });
    expect(meta).toMatchObject({ kind: 'images', pages: 2, file_name: '2 fotos', text: ['', ''] });
    expect(await getRulebookFiles('uno')).toHaveLength(2);
  });

  it('reemplazar sustituye el anterior y eliminar lo borra', async () => {
    await saveRulebook('skyjo', [file(pdfBlob('v1'), 'v1.pdf')], { source: 'upload', extract: fakeExtract });
    await saveRulebook('skyjo', [file(pdfBlob('v2'), 'v2.pdf')], { source: 'upload', extract: fakeExtract });
    expect((await getRulebook('skyjo'))?.file_name).toBe('v2.pdf');
    expect(await listRulebooks()).toHaveLength(1);
    await deleteRulebook('skyjo');
    expect(await getRulebook('skyjo')).toBeNull();
    expect(await getRulebookFiles('skyjo')).toEqual([]);
  });

  it('exporta e importa (copia de seguridad) con el contenido intacto', async () => {
    await saveRulebook('skyjo', [file(pdfBlob('ÑÁÉ binario \u0000ÿ'), 'r.pdf')], { source: 'url', url: 'https://ejemplo.com/r.pdf', extract: fakeExtract });
    const backup = JSON.parse(JSON.stringify(await exportRulebooks()));
    await deleteRulebook('skyjo');
    expect(await importRulebooks(backup)).toBe(1);
    const meta = await getRulebook('skyjo');
    expect(meta).toMatchObject({ source: 'url', url: 'https://ejemplo.com/r.pdf', pages: 3 });
    const [f] = await getRulebookFiles('skyjo');
    expect(await f.text()).toBe(await pdfBlob('ÑÁÉ binario \u0000ÿ').text());
    expect(await importRulebooks(undefined)).toBe(0);
  });
});

describe('fetchRulebookPdf (enlace oficial)', () => {
  const respond = (body: BodyInit, status = 200, type = 'application/pdf') =>
    (async () => new Response(body, { status, headers: { 'content-type': type } })) as unknown as typeof fetch;

  it('descarga un PDF', async () => {
    const blob = await fetchRulebookPdf('https://editorial.com/reglas.pdf', respond(await pdfBlob().arrayBuffer(), 200, 'application/octet-stream'));
    expect(blob.type).toBe('application/pdf');
  });
  it('si la web bloquea la descarga (CORS) lanza RulebookBlockedError', async () => {
    const blocked = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    await expect(fetchRulebookPdf('https://editorial.com/reglas.pdf', blocked)).rejects.toBeInstanceOf(RulebookBlockedError);
  });
  it.each([
    ['no-es-un-enlace', 'no es válido'],
    ['http://editorial.com/reglas.pdf', 'https://'],
  ])('valida el enlace: %s', async (url, msg) => {
    await expect(fetchRulebookPdf(url, respond('x'))).rejects.toThrow(msg);
  });
  it('error HTTP y páginas que no son PDF', async () => {
    await expect(fetchRulebookPdf('https://e.com/r.pdf', respond('no', 404))).rejects.toThrow('error 404');
    await expect(fetchRulebookPdf('https://e.com/r', respond('<html>', 200, 'text/html'))).rejects.toThrow('no lleva a un PDF');
  });
});
