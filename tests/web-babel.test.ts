import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const babel = require('@babel/core') as typeof import('@babel/core');

test('web Metro transforms Zustand import.meta into classic-script-compatible syntax', () => {
  const root = path.resolve(__dirname, '..');
  const configPath = path.join(root, 'babel.config.js');
  const hasConfig = fs.existsSync(configPath);
  const middlewarePath = path.join(path.dirname(require.resolve('zustand/package.json')), 'esm/middleware.mjs');
  const caller = {
    name: 'metro',
    bundler: 'metro',
    platform: 'web',
    isDev: true,
    supportsStaticESM: false,
    supportsDynamicImport: true,
  };
  const result = babel.transformFileSync(middlewarePath, {
    cwd: root,
    babelrc: false,
    configFile: hasConfig ? configPath : false,
    ...(!hasConfig ? { presets: ['babel-preset-expo'] } : {}),
    caller,
  });
  expect(result?.code).toBeTruthy();
  expect(result!.code).not.toMatch(/\bimport\.meta\b/);
  expect(() => new vm.Script(result!.code!)).not.toThrow();
});
