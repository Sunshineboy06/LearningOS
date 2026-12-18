import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildLatestJson, findInstallerArtifacts, releaseDesktop, resolveEndpointBase } from './release-desktop.mjs';

const tempDirs = [];

function makeTempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'lo-release-desktop-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('release-desktop script', () => {
  it('builds a latest.json manifest with size, sha256 and the renamed installer URL', () => {
    const root = makeTempDir();
    const bundleDir = join(root, 'bundle', 'nsis');
    const outDir = join(root, 'out');
    mkdirSync(bundleDir, { recursive: true });
    const installerName = 'Learning OS_0.2.0_x64-setup.exe';
    const installerBytes = Buffer.from('fake-installer-bytes-for-testing');
    const signature = 'untrusted comment: signature\nRUTEST\n';
    writeFileSync(join(bundleDir, installerName), installerBytes);
    writeFileSync(join(bundleDir, `${installerName}.sig`), signature);
    const configPath = join(root, 'tauri.conf.json');
    writeFileSync(
      configPath,
      JSON.stringify({
        version: '0.2.0',
        plugins: { updater: { endpoints: ['https://download.example.com/desktop/latest.json'] } }
      })
    );

    const result = releaseDesktop({
      config: configPath,
      bundleDir,
      outDir,
      notes: '新增桌面版自动更新。\n修复若干问题。',
      pubDate: '2026-12-20T10:00:00.000Z'
    });

    expect(result.version).toBe('0.2.0');
    expect(result.outputName).toBe('LearningOS-0.2.0-x64-setup.exe');
    const latest = JSON.parse(readFileSync(join(outDir, 'latest.json'), 'utf8'));
    const expectedSha = createHash('sha256').update(installerBytes).digest('hex');
    expect(latest).toEqual({
      version: '0.2.0',
      notes: '新增桌面版自动更新。\n修复若干问题。',
      pub_date: '2026-12-20T10:00:00.000Z',
      size: installerBytes.length,
      sha256: expectedSha,
      platforms: {
        'windows-x86_64': {
          signature: signature.trim(),
          url: 'https://download.example.com/desktop/LearningOS-0.2.0-x64-setup.exe'
        }
      }
    });
    expect(readFileSync(join(outDir, 'LearningOS-0.2.0-x64-setup.exe'))).toEqual(installerBytes);
    expect(readFileSync(join(outDir, 'LearningOS-0.2.0-x64-setup.exe.sig'), 'utf8')).toBe(signature);
  });

  it('uses the primary mirror URL and keeps the base URL as backup_url', () => {
    const root = makeTempDir();
    const bundleDir = join(root, 'bundle', 'nsis');
    const outDir = join(root, 'out');
    mkdirSync(bundleDir, { recursive: true });
    const installerName = 'Learning OS_0.2.1_x64-setup.exe';
    writeFileSync(join(bundleDir, installerName), 'mirror-installer');
    writeFileSync(join(bundleDir, `${installerName}.sig`), 'sig\n');
    const result = releaseDesktop({
      version: '0.2.1',
      baseUrl: 'https://r2.example.com/releases',
      primaryBaseUrl: 'https://cnb.example.com/repo/-/releases/download/v0.2.1/',
      bundleDir,
      outDir,
      notes: 'mirror test',
      pubDate: '2026-12-20T10:00:00.000Z'
    });
    expect(result.url).toBe('https://cnb.example.com/repo/-/releases/download/v0.2.1/LearningOS-0.2.1-x64-setup.exe');
    expect(result.backupUrl).toBe('https://r2.example.com/releases/LearningOS-0.2.1-x64-setup.exe');
    const latest = JSON.parse(readFileSync(join(outDir, 'latest.json'), 'utf8'));
    expect(latest.platforms['windows-x86_64'].url).toBe(result.url);
    expect(latest.platforms['windows-x86_64'].backup_url).toBe(result.backupUrl);
  });

  it('fails clearly when the signature file is missing', () => {
    const root = makeTempDir();
    const bundleDir = join(root, 'nsis');
    mkdirSync(bundleDir, { recursive: true });
    writeFileSync(join(bundleDir, 'Learning OS_0.1.1_x64-setup.exe'), 'installer');
    expect(() => findInstallerArtifacts(bundleDir, '0.1.1')).toThrow('找不到签名文件');
    expect(findInstallerArtifacts).toBeTypeOf('function');
  });

  it('handles endpoint overrides and standalone manifest building', () => {
    const config = { plugins: { updater: { endpoints: ['https://download.example.com/desktop/latest.json'] } } };
    expect(resolveEndpointBase(config)).toBe('https://download.example.com/desktop');
    expect(resolveEndpointBase(config, null, 'http://127.0.0.1:5200/desktop/')).toBe('http://127.0.0.1:5200/desktop');
    expect(
      buildLatestJson({
        version: '0.1.1',
        notes: '测试',
        pubDate: '2026-12-20T10:00:00Z',
        signature: 'sig',
        url: 'http://127.0.0.1:5200/desktop/LearningOS-0.1.1-x64-setup.exe',
        size: 12,
        sha256: 'abc'
      })
    ).toMatchObject({ version: '0.1.1', size: 12, sha256: 'abc' });
  });
});
