import { sanitizeFilename, formatBytes, getFilenameFromUrl } from '../../src/utils/formatters';

describe('formatters', () => {
  describe('sanitizeFilename', () => {
    it('returns a fallback filename with timestamp when input is missing or not a string', () => {
      const inputs = [null, undefined, 123, {}, [], true, false];
      inputs.forEach((input) => {
        const result = sanitizeFilename(input);
        expect(result).toMatch(/^file_\d+$/);
      });
    });

    it('returns fallback filename when empty or only whitespace string is passed', () => {
      expect(sanitizeFilename('')).toMatch(/^file_\d+$/);
      expect(sanitizeFilename('   ')).toMatch(/^file_\d+$/);
    });

    it('replaces illegal characters with underscores', () => {
      const input = 'my/file\\is?invalid*for:win<dos>pipe|name"test.mp4';
      const result = sanitizeFilename(input);
      expect(result).toBe('my_file_is_invalid_for_win_dos_pipe_name_test.mp4');
    });

    it('collapses consecutive underscores and normalizes spaces', () => {
      const input = '  Movie   Title:::Part   1____Final???Version  .mkv ';
      const result = sanitizeFilename(input);
      expect(result).toBe('Movie Title_Part 1_Final_Version .mkv');
    });

    it('clamps length to 200 characters without extension', () => {
      const longName = 'a'.repeat(250);
      const result = sanitizeFilename(longName);
      expect(result.length).toBe(200);
      expect(result).toBe('a'.repeat(200));
    });

    it('clamps length to 200 characters preserving extension', () => {
      const extension = '.mp4';
      const baseName = 'a'.repeat(250);
      const input = baseName + extension;
      const result = sanitizeFilename(input);

      expect(result.length).toBe(200);
      expect(result.endsWith(extension)).toBe(true);
      expect(result).toBe('a'.repeat(200 - extension.length) + extension);
    });

    it('handles files with multiple dots correctly during clamping', () => {
      const baseName = 'a'.repeat(250);
      const input = `${baseName}.tar.gz`;
      const result = sanitizeFilename(input);

      expect(result.length).toBe(200);
      expect(result.endsWith('.gz')).toBe(true);
    });

    it('returns valid string unchanged when no illegal characters or excessive whitespace exist', () => {
      expect(sanitizeFilename('Normal_File_Name 123.mp4')).toBe('Normal_File_Name 123.mp4');
    });
  });

  describe('formatBytes', () => {
    it('returns "0 Bytes" for invalid or non-finite inputs', () => {
      expect(formatBytes(NaN)).toBe('0 Bytes');
      expect(formatBytes(Infinity)).toBe('0 Bytes');
      expect(formatBytes(-100)).toBe('0 Bytes');
      expect(formatBytes(0)).toBe('0 Bytes');
      expect(formatBytes(null)).toBe('0 Bytes');
      expect(formatBytes('string')).toBe('0 Bytes');
    });

    it('formats bytes into KB, MB, GB, TB correctly', () => {
      expect(formatBytes(1024)).toBe('1 KB');
      expect(formatBytes(1536, 1)).toBe('1.5 KB');
      expect(formatBytes(1048576)).toBe('1 MB');
      expect(formatBytes(1073741824)).toBe('1 GB');
      expect(formatBytes(1099511627776)).toBe('1 TB');
    });

    it('handles negative decimals parameter safely', () => {
      expect(formatBytes(1536, -2)).toBe('2 KB');
    });
  });

  describe('getFilenameFromUrl', () => {
    it('extracts filename from search query parameters', () => {
      expect(getFilenameFromUrl('https://example.com/download?filename=my_movie.mp4')).toBe('my_movie.mp4');
      expect(getFilenameFromUrl('https://example.com/download?name=stream_file.mkv')).toBe('stream_file.mkv');
    });

    it('extracts filename from URL pathname', () => {
      expect(getFilenameFromUrl('https://example.com/media/videos/sample.mp4')).toBe('sample.mp4');
    });

    it('handles download query parameter fallback', () => {
      expect(getFilenameFromUrl('https://example.com/media/video?download=1')).toBe('video_video.mp4');
    });

    it('returns timestamp fallback when no filename can be extracted', () => {
      expect(getFilenameFromUrl('https://example.com/')).toMatch(/^file_\d+$/);
      expect(getFilenameFromUrl('invalid-url')).toMatch(/^(invalid-url|file_\d+)$/);
    });
  });
});
