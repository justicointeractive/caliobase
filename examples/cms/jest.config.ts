/* eslint-disable */
export default {
  displayName: 'cms',
  preset: '../../jest.preset.js',
  setupFiles: ['../../tools/jest/text-encoder.js'],
  transform: {
    '^(?!.*\\.(js|jsx|ts|tsx|css|json)$)': '@nx/react/plugins/jest',
    '^.+\\.[tj]sx?$': ['babel-jest', { presets: ['@nx/react/babel'] }],
  },
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx'],
  coverageDirectory: '../../coverage/examples/cms',
};
