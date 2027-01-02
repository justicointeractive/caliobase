import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { BrowserRouter, Link } from 'react-router-dom';
import { CaliobaseUiConfigurationBuilder } from '../lib/CaliobaseUiConfiguration.builder';
import type { ICaliobaseApi } from '../lib/ICaliobaseApi';
import type { Constructor, ICaliobaseApiProps } from '../lib/types';
import { CaliobaseProviders } from './CaliobaseProviders';

jest.mock('use-async-effect-state', () => ({
  ...jest.requireActual('use-async-effect-state'),
  useAsyncEffectState: () => [undefined],
}));

jest.mock('../context/UserContext', () => ({
  UserContextProvider: ({ children }: { children: ReactNode }) => (
    <div data-testid="user-context">{children}</div>
  ),
}));

const TestApi = class {
  public readonly props: ICaliobaseApiProps;

  constructor(props: ICaliobaseApiProps) {
    this.props = props;
  }

  root = {
    getRoot: jest.fn(),
  };
} as unknown as Constructor<[ICaliobaseApiProps], ICaliobaseApi>;

describe('CaliobaseProviders', () => {
  it('mounts the router at the configured UI base path', () => {
    window.history.replaceState(null, '', '/cms/');
    const configuration = new CaliobaseUiConfigurationBuilder(TestApi, {
      baseUrl: '',
      frontEndBaseUrl: '',
      preferredLoginMethod: 'password',
      uiBasePath: '/cms/',
    }).build();

    render(
      <CaliobaseProviders configuration={configuration}>
        <Link to="/content-editor/page">CMS content</Link>
      </CaliobaseProviders>
    );

    expect(screen.getByText('CMS content').getAttribute('href')).toBe(
      '/cms/content-editor/page'
    );
  });

  it('keeps root-hosted apps at the default root basename', () => {
    window.history.replaceState(null, '', '/');
    const configuration = new CaliobaseUiConfigurationBuilder(TestApi, {
      baseUrl: '',
      frontEndBaseUrl: '',
      preferredLoginMethod: 'password',
    }).build();

    render(
      <CaliobaseProviders configuration={configuration}>
        <Link to="/content-editor/page">Root content</Link>
      </CaliobaseProviders>
    );

    expect(screen.getByText('Root content').getAttribute('href')).toBe(
      '/content-editor/page'
    );
  });

  it('leaves errors to the site that hosts the UI', () => {
    const configuration = new CaliobaseUiConfigurationBuilder(TestApi, {
      baseUrl: '',
      frontEndBaseUrl: '',
      preferredLoginMethod: 'password',
    }).build();
    const BrokenScreen = () => {
      throw new Error('broken screen');
    };
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(() =>
      render(
        <CaliobaseProviders configuration={configuration}>
          <BrokenScreen />
        </CaliobaseProviders>
      )
    ).toThrow('broken screen');
  });

  it('asks a site to remove its own router around the admin', () => {
    window.history.replaceState(null, '', '/');
    const configuration = new CaliobaseUiConfigurationBuilder(TestApi, {
      baseUrl: '',
      frontEndBaseUrl: '',
      preferredLoginMethod: 'password',
    }).build();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(() =>
      render(
        <BrowserRouter>
          <CaliobaseProviders configuration={configuration}>
            <Link to="/content-editor/page">Content</Link>
          </CaliobaseProviders>
        </BrowserRouter>
      )
    ).toThrow(
      'The admin brings its own router. Remove the one around CaliobaseProviders or CaliobaseUI.'
    );
  });
});
