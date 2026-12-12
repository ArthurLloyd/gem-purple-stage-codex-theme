// Negative controls for the probes themselves. No live window or chat content.
import assert from 'node:assert/strict';
import { evaluate } from '../runtime/injection-session.ts';
import { contrastProbeSource, evaluateSamples } from '../runtime/qa-contrast.ts';
import { layoutProbeSource } from '../runtime/qa-layout.ts';
import { decodePng, judgeSamples } from '../runtime/readability.ts';
import { startThemeBrowser } from './theme-browser.ts';

const {client, close} = await startThemeBrowser();
try {
  const frameId = (await client.call('Page.getFrameTree')).frameTree.frame.id;
  await client.call('Emulation.setDeviceMetricsOverride', {width:960,height:640,deviceScaleFactor:1,mobile:false});
  const load = (body: string) => client.call('Page.setDocumentContent', {frameId, html:
    '<!doctype html><meta charset="UTF-8"><style>body{margin:0;background:#161220;color:white}</style>'+body});
  const inspect = () => evaluate(client, layoutProbeSource);
  const change = async (expression:string) => {
    await evaluate(client, expression);
    return inspect();
  };
  await load(`<style>
      .thread-scroll-container{position:relative;height:360px;margin-left:180px;overflow:hidden}
      [data-thread-scroll-footer]{position:absolute;bottom:0;inset-inline:0}
      .composer-surface-chrome{height:88px;margin-inline:16px}
      [contenteditable]{height:40px}
      .gem-v3-polaroid{position:absolute;left:8px;bottom:8px;width:75px;height:60px}
      #blocker{position:absolute;left:180px;top:270px;width:42px;height:52px}
    </style>
    <main class="main-surface" data-codexthemes-page="conversation">
      <div hidden><div class="composer-surface-chrome"></div></div>
      <div class="thread-scroll-container">
        <div data-thread-scroll-footer="true">
          <div class="composer-surface-chrome"><div data-composer-input>
            <div contenteditable="true">输入</div>
          </div></div>
          <div hidden class="gem-v3-polaroid"></div>
        </div>
      </div>
    </main>
    <div hidden id="blocker"></div>`);
  assert.deepEqual((await inspect()).issues, []);
  assert.ok((await change("document.querySelector('.gem-v3-polaroid').hidden=false")).issues.includes('polaroid-overlap-composer'));
  await change("document.querySelector('.gem-v3-polaroid').hidden=true");
  const shifted = await change("document.querySelector('.thread-scroll-container .composer-surface-chrome').style.transform='translateX(-60px)'");
  assert.ok(shifted.issues.includes('conversation-editor-outside-thread'));
  await change("document.querySelector('.thread-scroll-container .composer-surface-chrome').style.transform=''");
  assert.ok((await change("document.querySelector('#blocker').hidden=false")).issues.includes('conversation-editor-obstructed'));
  assert.deepEqual((await change("document.querySelector('#blocker').role='menu'")).issues, []);

  await load(`<style>
      .unified-search-surface {border:1px solid plum;padding:12px}
      input {background:transparent;border:0;color:white}
      input::placeholder {color:#302a38}
      [role=option],[role=tooltip] {color:#211829}
    </style>
    <main><div style="opacity:0"><p>缓存</p></div></main>
    <div class="unified-search-dialog" role="dialog"><div class="unified-search-surface">
      <input role="searchbox" placeholder="搜索内容">
    </div></div>
    <div role="listbox"><div role="option">新</div></div>
    <div role="tooltip">提示</div>`);
  const search = await inspect();
  assert.equal(search.searchInputs, 1);
  assert.deepEqual(search.issues, []);
  const {samples, viewportWidth} = await evaluate(client, contrastProbeSource);
  const colors = evaluateSamples(samples);
  assert.equal(colors.length, 3, 'placeholder, one-character option and tooltip, excluding cached content');
  assert.ok(colors.some(sample => sample.path.endsWith('input::placeholder')));
  assert.ok(colors.every(sample => sample.verified && sample.ratio < 2.5));
  assert.ok(colors.every(sample => !sample.text), 'no text in the report');
  const shot = await client.call('Page.captureScreenshot', {format:'png'});
  const pixels = judgeSamples(decodePng(Buffer.from(shot.data, 'base64')), samples, viewportWidth);
  assert.equal(pixels.length, colors.length);
  assert.ok(pixels.every(sample => sample.ratio < 2.5 && !sample.text));
  await evaluate(client, "document.querySelector('input').value='content'");
  assert.equal((await evaluate(client, contrastProbeSource)).samples.length, 2, 'hidden placeholder is not sampled');
  const framed = await change("document.querySelector('input').style.cssText='background:white;border:1px solid black'");
  assert.ok(framed.issues.includes('search-double-border'));
  assert.ok(framed.issues.includes('search-opaque-inner-input'));
  console.log('QA probes passed for cached editors, clipped/covered controls, search, popovers and anonymous CSS/pixel sampling.');
} finally {
  await close();
}
