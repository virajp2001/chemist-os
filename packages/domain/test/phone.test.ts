import { describe, expect, it } from 'vitest';
import { maskPhone, normalizeIndianMobile } from '../src/phone.js';

describe('normalizeIndianMobile', () => {
  it.each([
    ['9876543210', '+919876543210'],
    ['98765 43210', '+919876543210'],
    ['098765-43210', '+919876543210'],
    ['+91 98765 43210', '+919876543210'],
    ['+91-(98765)-43210', '+919876543210'],
    ['919876543210', '+919876543210'],
    ['  6000000000 ', '+916000000000']
  ])('accepts %s', (input, expected) => {
    expect(normalizeIndianMobile(input)).toBe(expected);
  });

  it.each([
    ['5876543210', 'starts with 5'],
    ['987654321', 'nine digits'],
    ['98765432101', 'eleven digits without a leading 0'],
    ['+1 9876543210', 'foreign code'],
    ['+9198765432', 'too short after +91'],
    ['98765abcde', 'letters'],
    ['', 'empty']
  ])('rejects %s (%s)', (input) => {
    expect(normalizeIndianMobile(input)).toBeNull();
  });
});

describe('maskPhone', () => {
  it('shows only the last four digits', () => {
    expect(maskPhone('+919876543210')).toBe('+91 ******3210');
  });
});
