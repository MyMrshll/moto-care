import fs from 'node:fs';
import path from 'node:path';

it('keeps project metadata and the copyright notice consistent with the existing GPL grant', () => {
  const root = path.resolve(__dirname, '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
  expect(pkg.author).toBe('Ferta Junindi (MyMrshll)');
  expect(pkg.license).toBe('GPL-3.0-or-later');
  expect(lock.packages[''].license).toBe(pkg.license);

  const copyrightPath = path.join(root, 'COPYRIGHT');
  expect(fs.existsSync(copyrightPath)).toBe(true);
  const copyright = fs.readFileSync(copyrightPath, 'utf8');
  expect(copyright).toContain('Copyright (C) 2026 Ferta Junindi (MyMrshll)');
  expect(copyright).toContain('SPDX-License-Identifier: GPL-3.0-or-later');
  expect(copyright).toContain('WITHOUT ANY WARRANTY');
  expect(copyright).toContain('https://github.com/MyMrshll/moto-care');

  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  expect(readme).toContain('GPL-3.0-or-later');
  expect(readme).toContain('[COPYRIGHT](COPYRIGHT)');
  const license = fs.readFileSync(path.join(root, 'LICENSE'), 'utf8');
  expect(license).toContain('GNU GENERAL PUBLIC LICENSE');
  expect(license).toContain('(at your option) any later version.');
});
