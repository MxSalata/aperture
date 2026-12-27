import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * IRIS serves index.html as ISO-8859-1, which overrides the page's own charset: until the script
 * runs, a character outside ASCII shows garbled ("Aperture Â· IRIS Management Portal").
 */
describe('index.html', () => {
  it('writes characters outside ASCII as entities where they are shown', () => {
    const shown = readFileSync('index.html', 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    expect([...shown].filter((c) => c.charCodeAt(0) > 126)).toEqual([]);
  });
});
