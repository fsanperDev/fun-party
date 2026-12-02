import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { bggIdFromUrl, decodeEntities, parseSearch, parseThing } from '../src/core/bgg.js';

const fixture = (f: string) => fs.readFileSync(path.join(__dirname, 'fixtures', f), 'utf8');

describe('BoardGameGeek: lectura del XML', () => {
  it('búsqueda: nombres, años, sin duplicados y entidades decodificadas', () => {
    expect(parseSearch(fixture('bgg-search.xml'))).toEqual([
      { id: 63268, name: 'Spot it!', year: 2009 },
      { id: 216595, name: 'Dobble Kids', year: 2011 },
      { id: 999999, name: "Tom & Jerry's Dobble", year: null },
    ]);
    expect(parseSearch(fixture('bgg-search.xml'), 1)).toHaveLength(1);
  });

  it('ficha: datos, editorial (sin «Uncredited»), categorías, imágenes y alias latinos', () => {
    const t = parseThing(fixture('bgg-thing.xml'))!;
    expect(t).toMatchObject({
      id: 63268,
      name: 'Spot it!',
      year: 2009,
      publisher: 'Asmodee',
      publishers: ['Asmodee', 'Zygomatic'],
      minPlayers: 2,
      maxPlayers: 8,
      playingTime: 15,
      categories: ['Action / Dexterity', 'Party Game'],
      image: 'https://cf.geekdo-images.com/original/img/xyz=/0x0/pic1903816.jpg',
      alternateNames: ['Dobble', 'Dobble: Clásico'],
    });
    expect(t.description).toBe('Spot it! is a speedy observation game.\n\nEach card has 8 symbols — and "exactly one" matches.');
  });

  it('ficha inexistente → null', () => {
    expect(parseThing('<items termsofuse="x"></items>')).toBeNull();
  });

  it('entidades dobles y numéricas', () => {
    expect(decodeEntities('&amp;quot;Hola&amp;quot; &#233; &#x41;')).toBe('"Hola" é A');
  });

  it('id desde enlace', () => {
    expect(bggIdFromUrl('https://boardgamegeek.com/boardgame/63268/spot-it')).toBe(63268);
    expect(bggIdFromUrl(' 13 ')).toBe(13);
    expect(bggIdFromUrl('https://example.com')).toBeNull();
  });
});
