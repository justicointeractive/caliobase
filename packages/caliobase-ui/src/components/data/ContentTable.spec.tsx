import { fireEvent, render, screen, within } from '@testing-library/react';
import { ContentField } from '../../lib';
import { defaultFieldValues } from '../../lib/commonFields';
import { ContentTable } from './ContentTable';
import { StringTableCell } from './TableCellComponent';

const fields: ContentField[] = Array.from({ length: 12 }, (_, index) => ({
  ...defaultFieldValues,
  label: index === 0 ? 'Title' : `Fact ${index}`,
  property: index === 0 ? 'title' : `fact${index}`,
  defaultValue: () => null,
  tableCell: { component: StringTableCell, width: '8rem' },
}));

const potluck = { id: 'event_1', title: 'Potluck', fact1: 'May 4' };
const untitled = { id: 'event_2', title: ' ', fact1: 'May 5' };

function usePhone(isPhone: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({
      matches: isPhone,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  });
}

describe('ContentTable', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, 'matchMedia');
  });

  it.each([
    ['on a computer', () => usePhone(false)],
    ['where there is no matchMedia', () => undefined],
  ])('is a table with the widths a site set %s', (_where, prepare) => {
    prepare();
    const { container } = render(
      <ContentTable items={[potluck]} fields={fields} onEditItem={jest.fn()} />
    );

    expect(screen.getAllByRole('cell')).toHaveLength(26);
    const widths = Array.from(container.querySelectorAll('col')).map(
      (column) => column.style.width
    );
    expect(widths).toEqual([...fields.map(() => '8rem'), '4rem']);
  });

  it('shows the name and two facts on a phone, and opens the record', () => {
    usePhone(true);
    const onEditItem = jest.fn();
    const onViewItem = jest.fn();
    render(
      <ContentTable
        items={[potluck, untitled]}
        fields={fields}
        onEditItem={onEditItem}
        onViewItem={onViewItem}
      />
    );

    expect(screen.queryByRole('table')).toBeNull();
    const [card, untitledCard] = screen.getAllByRole('listitem');
    expect(
      within(card)
        .getAllByRole('term')
        .map((term) => term.textContent)
    ).toEqual(['Fact 1', 'Fact 2']);
    expect(card.textContent).toContain('May 4');

    fireEvent.click(within(card).getByRole('button', { name: 'Potluck' }));
    expect(onEditItem).toHaveBeenCalledWith(potluck);

    fireEvent.click(
      within(card).getByRole('button', { name: 'View on the website: Potluck' })
    );
    expect(onViewItem).toHaveBeenCalledWith(potluck);
    expect(onEditItem).toHaveBeenCalledTimes(1);

    fireEvent.click(
      within(untitledCard).getByRole('button', { name: 'No title' })
    );
    expect(onEditItem).toHaveBeenLastCalledWith(untitled);
  });
});
