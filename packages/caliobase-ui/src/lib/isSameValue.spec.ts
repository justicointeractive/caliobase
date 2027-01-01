import { isSameValue } from './isSameValue';

const page = (text: string, time: number) => ({
  time,
  version: '2.25.0',
  blocks: [{ id: `block-${time}`, type: 'paragraph', data: { text } }],
});

describe('isSameValue', () => {
  it.each([
    ['an empty text box and no value', '', null, true],
    ['a missing value and no value', undefined, null, true],
    ['no and no value', false, null, false],
    ['zero and no value', 0, null, false],
    ['two copies of a record', { id: 'a', title: 'Old' }, { id: 'a' }, true],
    ['two records', { id: 'a' }, { id: 'b' }, false],
    ['lists of the same records', [{ id: 'a', x: 1 }], [{ id: 'a' }], true],
    [
      'lists in another order',
      [{ id: 'a' }, { id: 'b' }],
      [{ id: 'b' }, { id: 'a' }],
      false,
    ],
    ['the same page saved twice', page('Hello', 1), page('Hello', 2), true],
    ['a changed page', page('Hello', 1), page('Goodbye', 2), false],
  ])('compares %s', (_name, a, b, expected) => {
    expect(isSameValue(a, b)).toBe(expected);
  });
});
