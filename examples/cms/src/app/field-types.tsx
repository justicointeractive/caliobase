import { FocusView, SelectInput, TextInput } from '@caliobase/caliobase-ui';
import { useState } from 'react';

const inputs = [
  { label: 'Nickname', type: 'text' },
  { label: 'Publish date', type: 'date' },
  { label: 'Starts at', type: 'datetime-local' },
  { label: 'Doors open', type: 'time' },
  { label: 'Billing month', type: 'month' },
  { label: 'Camp week', type: 'week' },
  { label: 'Theme color', type: 'color' },
  { label: 'Volume', type: 'range' },
  { label: 'Seats', type: 'number' },
  { label: 'Seats left', type: 'number', start: 0 },
];

/** Every type of field before anyone fills it in. */
export function FieldTypes() {
  const [size, setSize] = useState<string | null>(null);
  const [tickets, setTickets] = useState(0);
  return (
    <FocusView preTitle="Example" title="Field types" buttons={[]}>
      <div className="grid grid-cols-1 gap-4">
        {inputs.map((input) => (
          <Field key={input.label} {...input} />
        ))}
        <SelectInput
          label="Shirt size"
          value={size}
          onChange={setSize}
          options={['Small', 'Large']}
        />
        <SelectInput
          label="Tickets"
          value={tickets}
          onChange={setTickets}
          options={[0, 1, 2]}
        />
      </div>
    </FocusView>
  );
}

function Field(props: { label: string; type: string; start?: number }) {
  const [value, setValue] = useState<string | number>(props.start ?? '');
  return (
    <TextInput
      label={props.label}
      type={props.type}
      value={value}
      onChange={(event) =>
        setValue(
          props.type === 'number' && event.target.value
            ? Number(event.target.value)
            : event.target.value
        )
      }
    />
  );
}
