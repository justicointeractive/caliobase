// React Router 7 needs these browser globals, which jsdom doesn't provide.
const { TextDecoder, TextEncoder } = require('node:util');

Object.assign(globalThis, { TextDecoder, TextEncoder });
