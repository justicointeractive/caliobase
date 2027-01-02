import { FocusView } from '@caliobase/caliobase-ui';

const meetings = ['Early service', 'Late service', 'Choir', 'Youth group'];
const weeks = Array.from({ length: 12 }, (_, index) => index + 1);

/** Controls that a site puts in the header of its own or Caliobase's screens. */
export function DateRange() {
  return (
    <div className="flex items-center gap-2 rounded border border-gray-300 bg-white p-2 text-base">
      <label className="grid text-xs font-bold text-gray-700">
        From
        <input
          type="date"
          defaultValue="2026-09-01"
          className="h-11 w-[9.5rem] rounded border border-gray-500 px-2 text-base font-normal"
        />
      </label>
      <label className="grid text-xs font-bold text-gray-700">
        To
        <input
          type="date"
          defaultValue="2026-11-30"
          className="h-11 w-[9.5rem] rounded border border-gray-500 px-2 text-base font-normal"
        />
      </label>
    </div>
  );
}

/** A site's own screen, with a chart and a table that don't fit a phone. */
export function Attendance() {
  return (
    <FocusView
      preTitle="Reports"
      title="Volunteers and visitors by week"
      accessories={<DateRange />}
      buttons={[<button type="button">Add visitor count</button>]}
    >
      <svg
        role="img"
        aria-label="Visitors each week, from 42 to 86"
        width={720}
        height={200}
        className="rounded bg-white shadow"
      >
        {weeks.map((week) => (
          <rect
            key={week}
            x={week * 54 - 34}
            y={190 - readCount(week, 0)}
            width={36}
            height={readCount(week, 0)}
            className="fill-indigo-600"
          />
        ))}
      </svg>
      <table className="w-[960px] rounded bg-white text-left text-sm shadow">
        <thead>
          <tr>
            <th className="p-2">Meeting</th>
            {weeks.map((week) => (
              <th key={week} className="p-2">
                Week {week}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {meetings.map((meeting, row) => (
            <tr key={meeting}>
              <th className="p-2">{meeting}</th>
              {weeks.map((week) => (
                <td key={week} className="p-2">
                  {readCount(week, row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </FocusView>
  );
}

/** Made-up numbers. */
function readCount(week: number, row: number) {
  return 42 + ((week * 17 + row * 29) % 45);
}
