import { describe, it, expect } from 'vitest';
import { titleCore, splitArtists, dice, matchScore, bestMatch, titleSimilarity } from '../src/spotify/match';

const locals = [
  { id: '1', title: 'One More Time', artist: 'Daft Punk', duration: 320 },
  { id: '2', title: 'Strobe (Original Mix)', artist: 'deadmau5', duration: 637 },
  { id: '3', title: 'Opus', artist: 'Eric Prydz', duration: 543 },
  { id: '4', title: 'Opus (Four Tet Remix)', artist: 'Eric Prydz', duration: 480 },
  { id: '5', title: 'Ona tańczy dla mnie', artist: 'Weekend', duration: 200 },
  { id: '6', title: 'Bicep - Glue', artist: '', duration: 269 },
  { id: '7', title: 'Losing It', artist: 'FISHER', duration: 247 },
];

describe('normalizacja', () => {
  it('usuwa feat. i dopiski wersji, ale zostawia remiks', () => {
    expect(titleCore('Strobe - Original Mix')).toBe('strobe');
    expect(titleCore('Strobe (Radio Edit)')).toBe('strobe');
    expect(titleCore('Titanium (feat. Sia)')).toBe('titanium');
    expect(titleCore('Hey Boy Hey Girl - 2011 Remaster')).toBe('hey boy hey girl');
    expect(titleCore('Opus (Four Tet Remix)')).toBe('opus four tet remix');
  });
  it('dzieli listę wykonawców', () => {
    expect(splitArtists('Calvin Harris feat. Rihanna')).toEqual(['calvin harris', 'rihanna']);
    expect(splitArtists(['Disclosure', 'Sam Smith'])).toEqual(['disclosure', 'sam smith']);
    expect(splitArtists('Above & Beyond')).toEqual(['above', 'beyond']);
  });
  it('dice', () => {
    expect(dice('abc', 'abc')).toBe(1);
    expect(dice('night', 'nacht')).toBeLessThanOrEqual(0.5);
    expect(dice('', 'x')).toBe(0);
  });
});

describe('dopasowanie Spotify → pliki lokalne', () => {
  it('dopasowuje tytuł i wykonawcę mimo różnic w zapisie', () => {
    expect(bestMatch({ title: 'One More Time', artists: ['Daft Punk'], duration: 320 }, locals)?.track.id).toBe('1');
    expect(bestMatch({ title: 'Strobe - Radio Edit', artists: ['deadmau5'], duration: 200 }, locals)?.track.id).toBe('2');
    expect(bestMatch({ title: 'Ona Tańczy Dla Mnie', artists: ['WEEKEND'] }, locals)?.track.id).toBe('5');
    expect(bestMatch({ title: 'Losing It', artists: ['Fisher'] }, locals)?.track.id).toBe('7');
  });
  it('rozróżnia remiks od oryginału', () => {
    expect(bestMatch({ title: 'Opus - Four Tet Remix', artists: ['Eric Prydz', 'Four Tet'] }, locals)?.track.id).toBe('4');
    expect(bestMatch({ title: 'Opus', artists: ['Eric Prydz'], duration: 543 }, locals)?.track.id).toBe('3');
  });
  it('radzi sobie z wykonawcą zapisanym w tytule pliku', () => {
    expect(bestMatch({ title: 'Glue', artists: ['Bicep'] }, locals)?.track.id).toBe('6');
  });
  it('nie dopasowuje innych utworów', () => {
    expect(bestMatch({ title: 'Around the World', artists: ['Daft Punk'] }, locals)).toBeNull();
    expect(bestMatch({ title: 'One More Time', artists: ['Britney Spears'] }, locals)).toBeNull();
    expect(matchScore({ title: 'Glue', artists: ['Someone Else'] }, { id: 'x', title: 'Blue', artist: 'Eiffel 65' })).toBeLessThan(0.74);
  });
  it('podobieństwo tytułu z zawieraniem', () => {
    expect(titleSimilarity('Sandstorm', 'Sandstorm (Original Mix)')).toBe(1);
  });
});
