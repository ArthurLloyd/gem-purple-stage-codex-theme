// Exercise the injected fallback in an isolated Chromium profile. Never use the desktop renderer.
import assert from 'node:assert/strict';
import { evaluate } from '../runtime/injection-session.ts';
import { layoutProbeSource } from '../runtime/qa-layout.ts';
import { delay, startThemeBrowser } from './theme-browser.ts';

const fixture = `<!doctype html><style>
  *{box-sizing:border-box}body{margin:0}
  aside{position:relative;width:52px;height:100vh;margin-left:6px}
  .absolute{position:absolute;inset:0 auto 0 0;width:52px;overflow:hidden}
  #app-shell-sidebar{position:absolute;inset:0;contain:layout paint}
  [data-slate-sidebar-content]{position:absolute;left:52px;inset-block:0;width:260px;opacity:0;transform:translateX(-12px)}
  .sidebar-navigation{height:100%;opacity:0}
  button{height:32px}#home,#other{position:absolute;left:6px;top:40px;width:40px}
  #other{top:90px}#outside,#menu{position:absolute;top:210px;left:380px}
  #menu{top:120px}
</style><body data-app-shell-frame data-app-shell-sidebar-open="false">
  <aside class="app-shell-left-panel" data-slate-sidebar-peeking="false" tabindex="-1">
    <div class="absolute inset-y-0"><div id="app-shell-sidebar">
      <div data-slate-sidebar-peek-area="home"><button data-app-shell-sidebar-trigger id="home">主页</button></div>
      <div data-slate-sidebar-content id="drawer" inert aria-hidden="true">
        <div data-sidebar-navigation-root class="sidebar-navigation"><button class="sidebar-item" id="row">对话</button></div>
      </div>
      <button data-slate-sidebar-peek-area="other" id="other">其他</button>
    </div></div>
  </aside>
  <div id="menu" role="menu" data-overlay-owner="slate-sidebar" hidden><button role="menuitem">选项</button></div>
  <button id="outside">正文</button>
</body>`;

const { client, source, close } = await startThemeBrowser();
const size = (width: number) => client.call('Emulation.setDeviceMetricsOverride', {width,height:520,deviceScaleFactor:1,mobile:false});
const move = (x: number,y: number) => client.call('Input.dispatchMouseEvent', {type:'mouseMoved',x,y});
const key = async (key: string, windowsVirtualKeyCode: number) => {
  for (const type of ['keyDown','keyUp']) await client.call('Input.dispatchKeyEvent', {type,key,code:key,windowsVirtualKeyCode});
};
const run = (body: string) => evaluate(client, `(() => {
  const aside=document.querySelector('aside'), drawer=document.querySelector('#drawer');
  const home=document.querySelector('#home'), menu=document.querySelector('#menu');
  ${body}
})()`);
const open = async () => {
  await move(420,220);
  await move(24,55);
  await delay(190);
};
const expectOpen = async () => {
  const probe = await evaluate(client,layoutProbeSource);
  assert.deepEqual(probe.issues,[]);
  assert.equal(probe.sidebarPeeks,1);
  assert.equal(await run("return !drawer.inert && !drawer.hasAttribute('aria-hidden') && drawer.contains(document.elementFromPoint(150,20))"),true);
};
const expectClosed = async () => {
  assert.equal(await run(`return !aside.hasAttribute('data-gem-v31-sidebar-peek') &&
    !aside.style.getPropertyValue('--gem-v31-sidebar-peek-width') && drawer.inert &&
    drawer.getAttribute('aria-hidden') === 'true'`),true);
};

try {
  await size(620);
  const frameId = (await client.call('Page.getFrameTree')).frameTree.frame.id;
  await client.call('Page.setDocumentContent', {frameId,html:fixture});
  // Headless platforms disagree on hover support. Override only the pointer
  // query; viewport changes, hit testing, Tab and Escape use Chromium itself.
  await run(`const media=matchMedia.bind(window);
    window.fine={matches:true};
    window.matchMedia=q=>q==='(hover: hover) and (pointer: fine)' ? fine : media(q);
    window.errors=[];
    window.addEventListener('error',e=>errors.push(e.message));`);
  await evaluate(client,source);
  await move(24,55);
  await move(420,220);
  await delay(190);
  await expectClosed();
  await run("home.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'touch'}))");
  await delay(190);
  await expectClosed();

  await open();
  await expectOpen();
  await move(150,20);
  await run('menu.hidden=false; menu.firstElementChild.focus()');
  await move(400,135);
  await delay(240);
  await key('Escape',27);
  await expectOpen();
  await run('menu.hidden=true; home.focus()');
  await key('Tab',9);
  assert.equal(await run("return document.activeElement.id"),'row');
  await move(420,220);
  await delay(240);
  await expectOpen();
  await key('Escape',27);
  await expectClosed();
  assert.equal(await run("return document.activeElement.id"),'home');

  await open();
  await run("document.querySelector('#outside').focus()");
  await expectClosed();
  await open();
  for (const type of ['mousePressed','mouseReleased']) {
    await client.call('Input.dispatchMouseEvent',{type,x:412,y:225,button:'left',clickCount:1});
  }
  await expectClosed();
  await open();
  await move(24,105);
  await expectClosed();
  await open();
  await move(420,220);
  await delay(240);
  await expectClosed();

  // Native control takes over on wide layouts and when the user pins the panel.
  await open();
  await size(900);
  await delay(120);
  await expectClosed();
  await open();
  await expectClosed();
  await move(420,220);
  await size(620);
  await open();
  await expectOpen();
  await run("aside.dataset.slateSidebarPeeking='true'");
  await delay(100);
  assert.equal(await run("return !drawer.inert && !aside.hasAttribute('data-gem-v31-sidebar-peek')"),true);
  await run("aside.dataset.slateSidebarPeeking='false'; drawer.inert=true; drawer.setAttribute('aria-hidden','true')");
  await open();
  await expectOpen();
  await run("document.body.dataset.appShellSidebarOpen='true'");
  await delay(100);
  assert.equal(await run("return !drawer.inert && !aside.hasAttribute('data-gem-v31-sidebar-peek')"),true);
  await run("document.body.dataset.appShellSidebarOpen='false'; drawer.inert=true; drawer.setAttribute('aria-hidden','true'); fine.matches=false");
  await open();
  await expectClosed();
  await run("fine.matches=true; home.parentElement.removeAttribute('data-slate-sidebar-peek-area')");
  await open();
  await expectClosed();

  // The previous navigation class without its optional drawer must be a no-op.
  await run(`home.parentElement.dataset.slateSidebarPeekArea='home'; aside.removeAttribute('data-slate-sidebar-peeking');
    drawer.firstElementChild.className='_ConversationSidebar_fixture';
    drawer.firstElementChild.removeAttribute('data-sidebar-navigation-root');
    drawer.removeAttribute('data-slate-sidebar-content');`);
  await open();
  await expectClosed();
  await run("drawer.setAttribute('data-slate-sidebar-content','')");
  await open();
  await expectOpen();
  await run("window.dispatchEvent(new Event('blur'))");
  await expectClosed();
  await open();
  await expectOpen();
  await run("globalThis.__codexThemesRuntime.sidebarPeek.dispose()");
  await expectClosed();
  await open();
  await expectClosed();
  await move(420,220);
  await evaluate(client,source);
  await move(24,55);
  await run("globalThis.__codexThemesRuntime.sidebarPeek.dispose()");
  await delay(190);
  await expectClosed();
  assert.deepEqual(await run('return errors'),[]);
  console.log('Sidebar peek passed: current and legacy drawers, pointer and keyboard transitions, menus, native handoff and disposal.');
} finally {
  await close();
}
