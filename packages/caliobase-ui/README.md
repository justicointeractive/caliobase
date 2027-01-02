# caliobase-ui

This library was generated with [Nx](https://nx.dev).

## Upgrading

Version 0.5 needs `react-router-dom` `^7.18.3` from the site. See
[Upgrading from 0.8](https://github.com/justicointeractive/caliobase/blob/main/packages/caliobase/README.md#upgrading-from-08)
in the API's guide.

## The admin brings its own router

The site and the admin share one copy of React Router, and React Router refuses
a router inside another one. Don't put a `BrowserRouter` or `RouterProvider`
around `CaliobaseUI` or `CaliobaseProviders`: the admin stops with an error, and
the page stays blank.

- **To read the address above the admin**, use `window.location`. It doesn't
  render again when the address changes. A component that has to follow the
  address goes inside the admin, where `useLocation()` works. Addresses there
  leave out `uiBasePath`.
- **A page that works outside the admin**, such as a public shared link, needs a
  router of its own beside the admin, not around it:

  ```tsx
  export function App() {
    if (window.location.pathname.startsWith('/shared/')) {
      return (
        <BrowserRouter>
          <SharedPage />
        </BrowserRouter>
      );
    }
    return <CaliobaseUI configuration={appConfig} routes={routes} />;
  }
  ```

  Link between the two with a plain `<a href>`, which loads the page again.

## Mounting the UI below a subdirectory

`CaliobaseUI` is root-hosted by default. If the CMS is served below a path such as `/cms`, pass `uiBasePath` when building the configuration so React Router generates and matches links under that mount point:

```ts
const appConfig = new CaliobaseUiConfigurationBuilder(Api, {
  baseUrl: '',
  frontEndBaseUrl: '',
  preferredLoginMethod: 'password',
  uiBasePath: '/cms',
}).build();
```

The option accepts `cms`, `/cms`, or `/cms/` and normalizes them to `/cms`. Apps still need their bundler/static host configured to serve built assets from the same subdirectory.

## Saving a record

The edit screens need no configuration for any of this.

- **A failed save** says what went wrong in plain words and keeps what was typed.
  Messages from `class-validator` appear beside their field. A lost connection,
  an expired sign-in, missing permission and a server error each get their own
  message. So do a linked record that was deleted in the meantime and a value that
  has to be unique and is already used. A person whose sign-in expired can sign in
  again without leaving the page.
- **A failed delete** says why and stays on the page. Besides the reasons above,
  it tells when other records still use the record, when someone changed it
  after it was opened, and when it was already deleted.
- **A list or record that can't be opened** says why, instead of loading forever.
  Signing in and accepting an invitation explain a refusal as well.
- **Leaving with unsaved changes** asks first. That covers links, the back
  button, closing the tab and signing out.
- **Two people editing:** the second person's save is refused with a message, and
  what they typed stays on the screen. Turn this on for each entity in the API:
  see "Two people editing the same record" in the `@caliobase/caliobase` README.

`class-validator` messages that start with the property's name are matched to
that field and reworded. Any other text, such as your own `message`, is shown as
you wrote it.

A screen of your own can use the same warning. Pass `useUnsavedChanges` a
function that says whether there is anything to lose:

```tsx
import { useUnsavedChanges } from '@caliobase/caliobase-ui';

useUnsavedChanges(() => draft !== savedDraft);
```

## Buttons that run something

`PendingButton` shows whether its action is running and whether it worked, as an
icon on the button's corner. Its label stays readable and its name never changes,
so say why something failed elsewhere on the page.

`ConfirmButton` asks before it deletes. Its dialog stays open until
`onConfirmedClick` has finished, and `onFailed` receives the error if it fails.

## On a phone

Every screen works by touch from 320 pixels wide, and on a phone turned sideways.
A site needs no configuration for this.

- **Nothing scrolls sideways**, except a site's own wide content, which scrolls
  inside its own box.
- **The title and buttons stay at the top** while the page scrolls, also with the
  keyboard open, so Save is always within reach. Buttons move to a line below the
  title when they don't fit beside it.
- **Delete** is below the form on a narrow phone, away from Save.
- **Buttons and fields** are at least 44 pixels high. Fields use 16-pixel text, so
  iPhones don't zoom in.
- **Dialogs** fit the screen, scroll when they're taller, and have a button that
  closes them.
- **The start page** lists what the menu holds, because the menu is closed.
  A page of your own at `/` replaces it.

"Forgot password" says that an email is on its way. The link in that email can
open `/forgotPassword?token=…` in the admin, which asks for a new password.

### Your own screens and controls

- **Use `FocusView`** for a screen of your own. It keeps clear of the menu button.
  Anything in it that is wider than the screen scrolls sideways in one box below
  the title. Give charts a width of `100%` to avoid that.
- **`accessories`** get a line of their own below the title on a phone. Let them
  wrap, for example with Tailwind's `flex-wrap`. They scroll sideways if they
  can't.
- **Pick the right keyboard** with `editorOptions`, which takes any `<input>`
  attribute:

  ```tsx
  { label: 'Website', property: 'url', defaultValue: () => '',
    editor: TextValueEditor, editorOptions: { type: 'url' } },
  { label: 'Seats', property: 'seats', defaultValue: () => '',
    editor: TextValueEditor, editorOptions: { inputMode: 'numeric' } },
  ```

- **`touchTarget`** is the set of Tailwind classes that Caliobase's own buttons
  use to be large enough on a touch screen and unchanged with a mouse.

## Lists on a phone

Below 768 pixels, and on touch screens below 1024, a list shows each record as a card with its name and one or two
details, and the whole card opens the record. Wider screens show the table, with
the `tableCell.width` of each column.

This needs no configuration. The first column becomes the name and the next two
become the details. Ids, pictures from `ImageTableCell` and fields edited with
`SlugValueEditor` are passed over. To choose for yourself, set
`tableCell.onPhone`:

```tsx
{
  label: 'Date',
  property: 'startsOn',
  defaultValue: () => null,
  tableCell: { component: LocaleDateTableCell, onPhone: 'detail' },
}
```

| `onPhone`  | On a phone                                                    |
| ---------- | ------------------------------------------------------------- |
| `'name'`   | The card's title                                              |
| `'detail'` | A labeled line below it. Only the fields you mark are details |
| `'hidden'` | Not shown                                                     |

A card uses the same `tableCell.component` as the table, in a narrower space. Long
names wrap to three lines.

## Fields for yes or no, a time and a file

```tsx
import {
  BooleanTableCell,
  BooleanValueEditor,
  FileTableCell,
  FileValueEditor,
  TimeTableCell,
  TimeValueEditor,
} from '@caliobase/caliobase-ui';

builder.addEntity('event', {
  label: { singular: 'Event', plural: 'Events' },
  fields: [
    {
      label: 'Show on the website',
      property: 'isPublished',
      defaultValue: () => false,
      editor: BooleanValueEditor,
      editorOptions: { description: 'Visitors can see this event.' },
      tableCell: { component: BooleanTableCell },
    },
    {
      label: 'Start time',
      property: 'startTime',
      defaultValue: () => null,
      editor: TimeValueEditor,
      tableCell: { component: TimeTableCell },
    },
    {
      label: 'Flyer',
      property: 'flyer',
      defaultValue: () => null,
      editor: FileValueEditor,
      editorOptions: { accept: '.pdf', fileTypeName: 'PDF' },
      tableCell: { component: FileTableCell },
    },
  ],
});
```

The matching columns in the API:

```ts
@Column({ default: false })
@IsBoolean()
@IsOptional()
@ApiPropertyOptional()
isPublished?: boolean;

@Column({ type: String, nullable: true })
@IsMilitaryTime()
@IsOptional()
@ApiPropertyOptional({ type: String, nullable: true })
startTime?: string | null;

@ManyToOne(() => ObjectStorageObject, { eager: true })
@Allow()
@IsOptional()
@ApiPropertyOptional()
flyer?: ObjectStorageObject;
```

| Field                | Value                                         | Options                                                                                                      |
| -------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `BooleanValueEditor` | `true` or `false`                             | `description`: what ticking the box does                                                                     |
| `TimeValueEditor`    | `HH:mm` text in 24-hour time, or `null`       | Any `<input>` attribute                                                                                      |
| `FileValueEditor`    | The uploaded `ObjectStorageObject`, or `null` | `accept`: allowed types, as in `<input accept>`. `fileTypeName`: what to call one in messages, such as "PDF" |

- A time has no date or time zone. `TimeValueEditor` also reads the `HH:mm:ss`
  that a database `time` column returns.
- A chosen file uploads when the record is saved. It needs the same object
  storage and bucket CORS rules as pictures: allow `PUT`, and expose `ETag`.
- `accept` only guides the person. Check the file in the API as well if the type
  matters.
- "Remove" clears the link. The uploaded file stays in storage.

### Messages in your own fields

An editor receives `isValid`, and `describedBy` with the id of the message below
it. Pass `describedBy` to your input as `aria-describedby`, so that screen readers
read the message.

## Declaring custom Editor.js block tools

`EditorJsValueEditor` includes Caliobase's built-in `header`, `list`, `image`, and `attaches` tools. Host applications can add site-specific Editor.js block tools through the field `editorOptions.tools` map; the map is merged into the default tools before Editor.js starts.

```tsx
const publicPageBlocks = {
  'site/hero': SiteHeroEditorTool,
  'site/cardGrid': SiteCardGridEditorTool,
};

builder.addEntity('page', {
  fields: [
    {
      label: 'Content',
      property: 'blocks',
      defaultValue: () => ({ blocks: [] }),
      editor: EditorJsValueEditor,
      editorOptions: {
        placeholder: 'Write page content',
        tools: publicPageBlocks,
      },
    },
  ],
});
```

If a host declares a key that matches a built-in tool, the host tool intentionally overrides the default. `defaultBlock`, `inlineToolbar`, `tunes`, and `i18n` can also be passed through `editorOptions` for custom tool configuration.

## Running unit tests

Run `nx test caliobase-ui` to execute the unit tests via [Jest](https://jestjs.io).
