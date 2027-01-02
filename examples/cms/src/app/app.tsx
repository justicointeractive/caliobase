import {
  BooleanTableCell,
  BooleanValueEditor,
  CaliobaseUI,
  CaliobaseUiConfigurationBuilder,
  ContentFieldInput,
  EditorJsValueEditor,
  FileTableCell,
  FileValueEditor,
  ImageTableCell,
  ImageValueEditor,
  loadImage,
  RelationalDetailEditor,
  StringTableCell,
  TextValueEditor,
  TimeTableCell,
  TimeValueEditor,
  TitleTextValueEditor,
} from '@caliobase/caliobase-ui';
import { Api, Image } from '@caliobase/examples-client';
import type { OutputData } from '@editorjs/editorjs';
import { faObjectGroup } from '@fortawesome/free-regular-svg-icons';
import {
  faChartColumn,
  faTag,
  faTents,
} from '@fortawesome/free-solid-svg-icons';
import { ComponentProps } from 'react';
import { RouteObject } from 'react-router-dom';
import { Attendance, DateRange } from './attendance';
import { FieldTypes } from './field-types';
import { TestDialog } from './test-dialog';

const idField: ContentFieldInput<'id', string, unknown> = {
  label: 'Id',
  property: 'id',
  readOnly: true,
  defaultValue: () => null,
  editor: null,
  tableCell: null,
};

const nameField: ContentFieldInput<'name', string, ComponentProps<'input'>> = {
  label: 'Name',
  property: 'name',
  defaultValue: () => '',
  editor: TitleTextValueEditor,
  editorOptions: { placeholder: 'Add Name' },
  validator: async (value) => {
    if (value.length < 3) {
      return [{ message: 'Name must be at least 3 characters' }];
    }

    if (value === 'Invalid') {
      return [{ message: 'Name cannot be "Invalid"' }];
    }

    return null;
  },
};

const appConfig = new CaliobaseUiConfigurationBuilder(Api, {
  baseUrl: '',
  frontEndBaseUrl: '',
  preferredLoginMethod: 'password',
})
  .useImageHandler((api, builder) => ({
    toUrl: (image: Image) => image.objectStorageObject.cdnUrl,
    uploadImageFile: async (file) => {
      const previewUrl = URL.createObjectURL(file);

      const { width, height } = await loadImage(previewUrl);

      const objectStorageObject = await builder.uploadFile(api, file);

      const {
        data: { item: image },
      } = await api.image.create({
        objectStorageObjectId: objectStorageObject.id,
        width,
        height,
      });

      image.objectStorageObject = objectStorageObject;

      return image;
    },
    uploadImageUrl: async () => {
      throw new Error('not implemented');
    },
  }))
  .addMenuItem({
    label: 'Test Dialog',
    menuItemIcon: faTents,
    to: 'test-dialog',
  })
  .addMenuItem({
    label: 'Attendance',
    menuItemIcon: faChartColumn,
    to: 'attendance',
  })
  .addProfileType('organizationProfile', {
    fields: [
      {
        label: 'Name',
        property: 'name',
        defaultValue: () => '',
        editor: TextValueEditor,
        editorOptions: { placeholder: 'Organization Name' },
      },
    ],
  })
  .addProfileType('userProfile', {
    fields: [
      {
        label: 'First Name',
        property: 'firstName',
        defaultValue: () => '',
        editor: TextValueEditor,
        editorOptions: { placeholder: 'First Name' },
      },
      {
        label: 'Last Name',
        property: 'lastName',
        defaultValue: () => '',
        editor: TextValueEditor,
        editorOptions: { placeholder: 'Last Name' },
      },
    ],
  })
  .addEntity('example', {
    label: { singular: 'Example', plural: 'Examples' },
    fields: [
      idField,
      nameField,
      {
        label: 'Show on the website',
        property: 'isPublished',
        defaultValue: () => false,
        editor: BooleanValueEditor,
        editorOptions: { description: 'Visitors can see this page.' },
        tableCell: { component: BooleanTableCell, width: '8rem' },
      },
      {
        label: 'Start time',
        property: 'startTime',
        defaultValue: () => null,
        editor: TimeValueEditor,
        tableCell: { component: TimeTableCell, width: '7rem' },
      },
      {
        label: 'Handout',
        property: 'handout',
        defaultValue: () => null,
        editor: FileValueEditor,
        editorOptions: { accept: '.pdf', fileTypeName: 'PDF' },
        tableCell: { component: FileTableCell },
      },
      {
        label: 'Image',
        property: 'image',
        defaultValue: () => null,
        editor: ImageValueEditor,
        tableCell: { component: ImageTableCell, width: '6rem' },
      },
      {
        label: 'Content',
        property: 'blocks',
        defaultValue: (): OutputData => ({
          blocks: [],
        }),
        editor: EditorJsValueEditor,
        tableCell: null,
        editorOptions: { placeholder: 'Add Content' },
      },
      {
        label: 'Topic',
        property: 'topic',
        defaultValue: () => null,
        editor: RelationalDetailEditor,
        editorOptions: { relationship: 'topic', titleField: 'name' },
        tableCell: {
          component: StringTableCell,
          width: '8rem',
          options: { property: 'name' },
        },
      },
    ],
    menuItemIcon: faObjectGroup,
  })
  .addEntity('topic', {
    label: { singular: 'Topic', plural: 'Topics' },
    fields: [
      {
        label: 'Name',
        property: 'name',
        defaultValue: () => '',
        editor: TitleTextValueEditor,
      },
      {
        label: 'Web address',
        property: 'webAddress',
        defaultValue: () => null,
        editor: TextValueEditor,
      },
    ],
    menuItemIcon: faTag,
    accessories: (props) =>
      'items' in props && props.items.length > 0 ? <DateRange /> : <></>,
  })
  .build();

const routes: RouteObject[] = [
  {
    path: '/',
    children: [
      { path: 'test-dialog', element: <TestDialog /> },
      { path: 'attendance', element: <Attendance /> },
      { path: 'field-types', element: <FieldTypes /> },
    ],
  },
];

export function App() {
  return <CaliobaseUI configuration={appConfig} routes={routes} />;
}

export default App;
