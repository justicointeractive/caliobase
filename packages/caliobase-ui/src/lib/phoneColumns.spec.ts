import { ImageTableCell } from '../components/data/ImageTableCell';
import { SlugValueEditor } from '../components/data/SlugValueEditor';
import { defaultFieldValues } from './commonFields';
import { getPhoneColumns } from './phoneColumns';
import { ContentField } from './types';

function field(
  property: string,
  values: Partial<ContentField> = {}
): ContentField {
  return {
    ...defaultFieldValues,
    label: property,
    property,
    defaultValue: () => null,
    ...values,
  };
}

const { tableCell } = defaultFieldValues;

function summarize(fields: ContentField[]) {
  const { name, details } = getPhoneColumns(fields);
  return {
    name: name?.property,
    details: details.map(({ property }) => property),
  };
}

describe('getPhoneColumns', () => {
  it('uses the first column as the name and the next two as details', () => {
    expect(
      summarize(
        ['title', 'when', 'where', 'cost', 'notes'].map((p) => field(p))
      )
    ).toEqual({ name: 'title', details: ['when', 'where'] });
  });

  it('skips ids, pictures, web addresses and fields that lists leave out', () => {
    expect(
      summarize([
        field('id'),
        field('image', { tableCell: { component: ImageTableCell } }),
        field('title'),
        field('slug', { editor: SlugValueEditor }),
        field('blocks', { tableCell: null }),
        field('date'),
      ])
    ).toEqual({ name: 'title', details: ['date'] });
  });

  it('follows the places that a site chose', () => {
    expect(
      summarize([
        field('code', { tableCell: { ...tableCell, onPhone: 'hidden' } }),
        field('room'),
        field('title', { tableCell: { ...tableCell, onPhone: 'name' } }),
        field('date', { tableCell: { ...tableCell, onPhone: 'detail' } }),
      ])
    ).toEqual({ name: 'title', details: ['date'] });
  });

  it('still names a record that only has an id column', () => {
    expect(summarize([field('id')])).toEqual({ name: 'id', details: [] });
    expect(summarize([])).toEqual({ name: undefined, details: [] });
  });
});
