import { acceptsFile } from './acceptsFile';
import { formatTimeOfDay } from './formatTimeOfDay';
import { formatFileSize, getFileName, getFileUrl } from './storedFile';

const key = 'org_1/2027/01/01/Plan #2 (50%).pdf';
const file = {
  key,
  cdnUrl: `https://files.example.com/${key}`,
  contentLength: 1,
};

describe('stored files', () => {
  it('shows the name the file was uploaded with', () => {
    expect(getFileName(file)).toBe('Plan #2 (50%).pdf');
    expect(getFileName({ ...file, key: undefined })).toBe('Plan #2 (50%).pdf');
  });

  it('links to a file whose name has special characters', () => {
    const url = new URL(getFileUrl(file));
    expect(url.hash).toBe('');
    expect(decodeURIComponent(url.pathname)).toBe(`/${key}`);
  });

  it.each([
    [0, '0 bytes'],
    [192, '192 bytes'],
    [2048, '2 KB'],
    [1_500_000, '1.4 MB'],
    [52_428_800, '50 MB'],
  ])('formats %s bytes', (bytes, text) => {
    expect(formatFileSize(bytes)).toBe(text);
  });
});

describe('acceptsFile', () => {
  const pdf = { name: 'Bulletin.PDF', type: 'application/pdf' };

  it.each([
    ['', true],
    ['.pdf', true],
    ['.doc, .pdf', true],
    ['application/pdf', true],
    ['application/*', true],
    ['image/*', false],
    ['.doc', false],
  ])('checks a PDF against "%s"', (accept, expected) => {
    expect(acceptsFile(pdf, accept)).toBe(expected);
  });
});

describe('formatTimeOfDay', () => {
  it.each([
    ['18:30', '6:30 PM'],
    ['09:05:00', '9:05 AM'],
    ['00:00', '12:00 AM'],
  ])('formats %s', (value, text) => {
    expect(formatTimeOfDay(value, 'en-US').replace(/\s/, ' ')).toBe(text);
  });
});
