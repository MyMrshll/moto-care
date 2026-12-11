import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const readJson = (name: string) => JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'));

describe('Android release-candidate identity', () => {
  it('keeps the application identity and synchronizes prerelease versions with the lockfile', () => {
    const app = readJson('app.json').expo;
    const pkg = readJson('package.json');
    const lock = readJson('package-lock.json');
    expect(app.android.package).toBe('com.motocare.app');
    expect(app.version).toBe('1.1.1-rc.1');
    expect(app.android.versionCode).toBe(3);
    expect(pkg.version).toBe(app.version);
    expect(lock.version).toBe(app.version);
    expect(lock.packages[''].version).toBe(app.version);
    expect(pkg.license).toBe('GPL-3.0-or-later');
  });
});
