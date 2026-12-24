import { describe, expect, it } from 'vitest';
import { parseCsv, parseLgdDistricts, resolveStates, stateNameKey } from '../src/modules/ref/lgd-import.js';

// Synthetic rows in the LGD export layout (not real codes).
const CSV = [
  '\uFEFFS.No.,State Code,State Name (In English),District Code,District Name (In English),District Name (In Local),Census 2011 Code',
  '1,90,UTTAR PRADESH,9001,"Test, North",टेस्ट,1',
  '2,90,Uttar Pradesh,9002,Test South,,2',
  '3,91,THE DADRA AND NAGAR HAVELI AND DAMAN AND DIU,9101,Test Coast,,3',
  ''
].join('\r\n');

const STATES = [
  { code: 'UP', name: 'Uttar Pradesh' },
  { code: 'DH', name: 'Dadra and Nagar Haveli and Daman and Diu' }
];

describe('LGD district import', () => {
  it('parses quoted fields and skips blank lines', () => {
    expect(parseCsv('a,"b, c","d ""e"""\n\n1,2,3')).toEqual([
      ['a', 'b, c', 'd "e"'],
      ['1', '2', '3']
    ]);
  });

  it('finds the columns by header and ignores the local-language and census columns', () => {
    expect(parseLgdDistricts(CSV)).toEqual([
      { lgdCode: 9001, name: 'Test, North', stateName: 'UTTAR PRADESH' },
      { lgdCode: 9002, name: 'Test South', stateName: 'Uttar Pradesh' },
      { lgdCode: 9101, name: 'Test Coast', stateName: 'THE DADRA AND NAGAR HAVELI AND DAMAN AND DIU' }
    ]);
  });

  it('matches state names regardless of case, "THE" and "&"', () => {
    expect(stateNameKey('THE DADRA & NAGAR HAVELI AND DAMAN & DIU')).toBe(
      stateNameKey('Dadra and Nagar Haveli and Daman and Diu')
    );
    expect(resolveStates(parseLgdDistricts(CSV), STATES).map((d) => d.stateCode)).toEqual(['UP', 'UP', 'DH']);
  });

  it('fails loudly on unknown states, duplicates, bad codes and missing columns', () => {
    expect(() => resolveStates([{ lgdCode: 1, name: 'X', stateName: 'Atlantis' }], STATES)).toThrow(/Atlantis/);
    expect(() => parseLgdDistricts(CSV + '\r\n4,90,Uttar Pradesh,9001,Again,,4')).toThrow(
      /duplicate district code 9001/
    );
    expect(() => parseLgdDistricts(CSV + '\r\n4,90,Uttar Pradesh,abc,Bad,,4')).toThrow(/bad district code/);
    expect(() => parseLgdDistricts('Name,Code\nA,1')).toThrow(/District Code/);
  });
});
