// Shared by the isolated layout tests. Never connect to a running desktop session.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CdpClient, checkedSocket, targetsAt } from '../runtime/injection-session.ts';
import { runtimeSource, inlineLocalAssets } from '../runtime/apply-theme.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const option = (name: string) => process.argv[process.argv.indexOf(name) + 1];
export const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export async function startThemeBrowser() {
  const candidates = [
    process.argv.includes('--browser') ? option('--browser') : '',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  ];
  let browser: string | undefined;
  for (const candidate of candidates.filter(Boolean)) {
    try { await fs.access(candidate); browser = candidate; break; } catch {}
  }
  if (!browser) throw new Error('Layout tests need installed Chrome/Edge; pass --browser with its executable path.');
  const themeDir = path.join(root, 'library/themes/gem-purple-stage-v3.1');
  const css = process.argv.includes('--css')
    ? await inlineLocalAssets(await fs.readFile(path.resolve(option('--css')), 'utf8'), themeDir)
    : await fs.readFile(path.join(themeDir, 'theme.css'), 'utf8');
  // Only relax the protocol guard in the isolated test document, never production.
  const source = runtimeSource('gem-purple-stage-v3-1', 'workspace', css)
    .replace("if (location.protocol !== 'app:' || location.host !== '-') return;", '');
  const temporaryRoot = path.join(root, '.tmp');
  await fs.mkdir(temporaryRoot, {recursive:true});
  const profile = await fs.mkdtemp(path.join(temporaryRoot, 'theme-browser-'));
  const child = spawn(browser, ['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check',
    '--disable-background-networking','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],
    {windowsHide:true,stdio:'ignore'});
  let client: CdpClient | undefined;
  async function close() {
    if (client) {
      try { await client.call('Browser.close'); } catch { child.kill(); }
      client.close();
    } else child.kill();
    await delay(300);
    assert.ok(profile.startsWith(temporaryRoot+path.sep), 'Browser cleanup remains in .tmp');
    await fs.rm(profile, {recursive:true,force:true,maxRetries:6,retryDelay:200});
  }
  try {
    let port = 0;
    for (let i=0; i<120 && !port; i++) {
      try { port = Number((await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); } catch {}
      if (!port) await delay(100);
    }
    assert.ok(port, 'Chromium started');
    let target;
    for (let i=0; i<20 && !target; i++) {
      target = (await targetsAt(port)).find(t => t.type==='page' && t.url==='about:blank');
      if (!target) await delay(100);
    }
    assert.ok(target, 'Chromium page is ready');
    client = await CdpClient.connect(checkedSocket(target, port));
    await client.call('Page.enable');
    return {client, source, close};
  } catch (error) {
    await close();
    throw error;
  }
}
