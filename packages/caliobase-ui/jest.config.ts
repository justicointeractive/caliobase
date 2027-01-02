/* eslint-disable */
export default {
  displayName: 'caliobase-ui',
  preset: '../../jest.preset.js',
  setupFiles: ['../../tools/jest/text-encoder.js'],
  transform: {
    '^.+\\.[tj]sx?$': ['babel-jest', { presets: ['@nx/react/babel'] }],
  },
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx'],
  coverageDirectory: '../../coverage/packages/caliobase-ui',
};
