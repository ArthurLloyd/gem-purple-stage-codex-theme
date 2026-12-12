// Isolated structural fixtures. No user profile, chat data, or client files are needed.
import assert from 'node:assert/strict';
import { evaluate, probeSource } from '../runtime/injection-session.ts';
import { restoreSource } from '../runtime/apply-theme.ts';
import { contrastProbeSource, evaluateSamples } from '../runtime/qa-contrast.ts';
import { layoutProbeSource } from '../runtime/qa-layout.ts';
import { delay, startThemeBrowser } from './theme-browser.ts';

const css = `
  *{box-sizing:border-box}
  body{margin:0;overflow:hidden}
  aside{position:absolute;inset:0 auto 0 0;width:var(--sidebar);padding:16px}
  .sidebar-item{display:block;padding:5px;line-height:20px;overflow:hidden}
  .sidebar-item span{display:block}
  main{position:absolute!important;inset:46px 0 6px var(--sidebar)}
  [data-app-shell-pane-frame]{position:absolute;inset:46px 0 6px auto;width:var(--panel)}
  .thread-scroll-container{height:100%;overflow:auto;scrollbar-gutter:stable both-edges}
  .layout{height:100%;margin-right:var(--panel)}
  .transcript{height:2250px}
  .footer{position:absolute;bottom:0;inset-inline:0;z-index:20;transform:translateY(32px);pointer-events:none}
  [data-thread-scroll-footer]{position:relative;padding-bottom:16px}
  .bg-surface{position:absolute;inset:0;background:#383838}
  [data-thread-composer-backdrop]{position:relative;max-width:768px;padding-inline:16px;margin:auto;pointer-events:auto}
  [data-composer-surface-variant]{display:flex;flex-direction:column}
  [data-composer-body]{flex:1;min-height:0;padding:8px}
  /* Reproduce the zero basis seen when the ChatGPT page is restored. */
  [data-chatgpt-composer] [data-composer-body]{flex-basis:0}
  [data-composer-footer-responsive]{display:grid;gap:6px;--composer-layout-surface-background:#383838}
  [data-composer-rows="stacked"]{grid-template-columns:minmax(0,auto) auto minmax(0,1fr)}
  [data-composer-rows="stacked"]>:first-child,.col-span-full{grid-column:1/-1}
  .row-start-2{grid-row:2}
  [data-composer-trailing-controls]{grid-column:3}
  [data-composer-input]{max-height:140px;overflow:auto}
  .ProseMirror{white-space:pre-wrap;line-height:22px;min-height:36px}
  .actions{display:flex;justify-content:flex-end}
  [class~="bg-(--composer-layout-surface-background)"]{background:var(--composer-layout-surface-background)}
  .actions button{height:32px;min-width:32px}
  @media(max-width:700px){aside.app-shell-left-panel>*{display:none}}
`;

type Controls = 'legacy' | 'stacked' | 'split';
function fixture(wrapped: boolean, controls: Controls) {
  const codex = controls==='stacked';
  const split = controls==='split';
  const footer = `<div data-thread-scroll-footer="true" class="${wrapped ? '' : 'footer'}">
    <div class="pointer-events-none absolute bg-surface"></div>
    <div data-thread-composer-backdrop><div class="min-w-0" ${codex ? 'data-codex-composer-root' : 'data-chatgpt-composer'}>
      <div class="relative"><div data-composer-surface-variant="default" data-composer-layout="multiline">
        <div data-composer-body>
          <div data-composer-footer-responsive ${controls==='legacy' ? 'data-composer-layout="multiline"' : 'data-composer-rows="stacked"'}>
            <div><div data-composer-input data-composer-layout="multiline">
              <div class="ProseMirror" contenteditable="true" role="textbox"></div>
            </div></div>
            ${split ? '<div data-composer-leading-controls class="row-start-2"><button type="button" aria-label="添加">＋</button></div>' : ''}
            <div ${split ? 'data-composer-trailing-controls' : ''} class="actions ${controls==='legacy'?'':'row-start-2'} ${codex ? 'col-span-full' : 'bg-(--composer-layout-surface-background)'}">
              <button type="button" aria-label="发送">↑</button>
            </div>
          </div>
        </div>
      </div></div>
    </div></div>
  </div>`;
  return `<!doctype html><html data-theme="dark" data-codex-window-type="electron"><head><style>${css}</style></head>
    <body data-app-shell style="--sidebar:328px;--panel:0px">
      <aside class="app-shell-left-panel">
        <div class="group/pr-row"><div class="sidebar-item">
          <span class="line-clamp-2" data-tooltip-overflow-target>改进界面<br>适配小窗口</span><span>作者 · 1 小时前</span>
        </div></div>
        <div class="sidebar-item"><span data-thread-title-trigger>通知</span><span data-thread-secondary-title>测试完成</span></div>
      </aside>
      <main data-app-shell-main-surface="desktop"><div class="layout group/thread-scroll-layout">
        <div class="thread-scroll-container">
          <div class="transcript" data-thread-find-target="conversation"><p>滚动区域</p></div>
          <div style="height:300px"></div>
          ${wrapped ? '<div class="footer">'+footer+'</div>' : footer}
        </div>
      </div></main>
      <div data-app-shell-pane-frame="true"></div>
    </body></html>`;
}

// Check the actual paint and hit targets, independently of the production QA probe.
const inspect = `(() => {
  const rect = node => node.getBoundingClientRect();
  const hit = node => {
    const r=rect(node);
    return node.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
  };
  const scroller=document.querySelector('.thread-scroll-container');
  const footer=document.querySelector('[data-thread-scroll-footer]');
  const bounds=rect(scroller), f=rect(footer);
  const editor=document.querySelector('[data-composer-input]'), actions=document.querySelector('.actions');
  const body=rect(document.querySelector('[data-composer-body]'));
  const rows=[...document.querySelectorAll('.sidebar-item')].filter(n=>n.clientWidth);
  return {
    aligned:Math.abs(f.left-bounds.left)<1 && Math.abs(f.right-bounds.right)<1 && Math.abs(f.bottom-bounds.bottom)<1,
    visible:body.height>=rect(actions).bottom-rect(editor).top-1 && rect(editor).height>=30 && rect(editor).bottom<=rect(actions).top,
    interactive:hit(editor) && hit(actions.querySelector('button')),
    transparent:[actions,document.querySelector('.bg-surface')].every(n=>getComputedStyle(n).backgroundColor==='rgba(0, 0, 0, 0)'),
    sidebar:rows.length,
    photo:document.querySelector('.gem-v3-polaroid').getBoundingClientRect().width>0,
    fullWidth:Math.abs(rect(editor.closest('.composer-surface-chrome')).width-rect(editor.closest('.gem-v3-conversation-composer-shell')).width)<1,
    fits:rows.every(n=>n.scrollHeight<=n.clientHeight+1 && rect(n.lastElementChild).bottom<=rect(n).bottom+1),
    scroll:scroller.scrollTop
  };
})()`;

const {client, source, close} = await startThemeBrowser();
let cases = 0;
try {
  const frameId = (await client.call('Page.getFrameTree')).frameTree.frame.id;
  for (const wrapped of [false,true]) for (const controls of ['legacy','stacked','split'] as const) {
    await client.call('Page.setDocumentContent', {frameId,html:fixture(wrapped,controls)});
    await evaluate(client, source);
    await evaluate(client, 'document.fonts.ready.then(()=>true)');
    for (const [width,height,sidebar,panel,lines] of [
      [1408,836,328,0,1], [1215,812,280,400,3], [620,520,52,0,60], [1440,640,328,0,1],
    ]) {
      const label = `${controls} ${wrapped?'wrapped':'direct'} ${width}×${height}, ${lines} line(s)`;
      // While a page is cached, geometry can briefly report zero. Never replace
      // the last good footer width with it, even when only the scroller hides.
      const hidden = panel ? '.thread-scroll-container' : 'main';
      const savedWidth = "document.querySelector('.footer').style.getPropertyValue('--gem-v31-footer-width')";
      const previous = await evaluate(client, savedWidth);
      await evaluate(client, `document.querySelector('${hidden}').hidden=true`);
      await client.call('Emulation.setDeviceMetricsOverride', {width,height,deviceScaleFactor:1,mobile:false});
      await evaluate(client, `document.body.style.cssText='--sidebar:${sidebar}px;--panel:${panel}px'`);
      await delay(100);
      assert.ok(parseFloat(previous)>0, label+' starts with valid geometry');
      assert.equal(await evaluate(client, savedWidth), previous, label+' preserves geometry while hidden');
      await evaluate(client, `(() => {
        document.querySelector('${hidden}').hidden=false;
        document.querySelector('.ProseMirror').textContent=Array(${lines}).fill('测试').join('\\n');
      })()`);
      await delay(120);
      for (const top of [0,720,99999]) {
        const scroll = await evaluate(client, `(() => {
          const s=document.querySelector('.thread-scroll-container');
          s.scrollTop=${top};
          return Math.min(${top},s.scrollHeight-s.clientHeight);
        })()`);
        const state = await evaluate(client, inspect);
        assert.deepEqual(state, {aligned:true,visible:true,interactive:true,transparent:true,
          sidebar:width>700?2:0,fits:true,photo:width>=1408,fullWidth:true,scroll},label+' at scroll '+top);
        if (top) assert.ok(scroll>=720, label+' scrolls through the transcript');
        const probe = await evaluate(client, layoutProbeSource);
        assert.deepEqual(probe.issues, [], label+': '+JSON.stringify(probe));
        assert.equal(probe.multilineComposers, 1, label+' checks the multiline editor');
        assert.equal(probe.composerActionGroups, controls==='split'?2:1, label+' checks the action bar');
        assert.equal(probe.threadFooters, 1, label+' checks the visible footer');
        assert.equal(probe.wrappedThreadFooters, Number(wrapped), label+' recognizes the footer layout');
        assert.equal(probe.conversationTranscripts, 1, label+' checks the transcript');
        assert.equal(probe.conversationEditors, 1, label+' checks the editor');
        assert.equal(probe.sidebarActivityRows, Number(width>700), label+' checks notification rows');
        assert.equal(probe.sidebarPullRequestRows, Number(width>700), label+' checks pull request rows');
      }
      // Type into the surviving native editor with the transcript scrolled to the end.
      const point = await evaluate(client, `(() => {
        const r=document.querySelector('[data-composer-input]').getBoundingClientRect();
        return {x:r.left+10,y:r.top+10};
      })()`);
      for (const type of ['mousePressed','mouseReleased']) {
        await client.call('Input.dispatchMouseEvent', {type,...point,button:'left',clickCount:1});
      }
      await client.call('Input.insertText', {text:'可编辑'});
      assert.ok(await evaluate(client, "document.querySelector('.ProseMirror').textContent.includes('可编辑')"),
        label+' accepts input after scrolling');
      cases++;
    }
    // Negative control: a shifted wrapper must not silently pass the probe.
    if (wrapped) {
      await evaluate(client, "document.querySelector('.footer').style.setProperty('bottom','42px','important')");
      assert.ok((await evaluate(client, layoutProbeSource)).issues.includes('thread-footer-misaligned'));
    }
  }
  // One main can cache several threads. Clone before injection so the second
  // wrapper starts without coordinates inherited from the previous thread.
  await client.call('Page.setDocumentContent', {frameId,html:fixture(true,'stacked')});
  await client.call('Emulation.setDeviceMetricsOverride', {width:1349,height:955,deviceScaleFactor:1,mobile:false});
  await evaluate(client, `(() => {
    document.body.style.setProperty('--sidebar','356px');
    const first=document.querySelector('.thread-scroll-container');
    first.after(first.cloneNode(true));
    first.hidden=true;
  })()`);
  await evaluate(client, source);
  for (const [active,width] of [[1,1349],[0,1090],[1,1250]]) {
    await evaluate(client, `document.querySelectorAll('.thread-scroll-container').forEach((n,i)=>n.hidden=i!==${active})`);
    await client.call('Emulation.setDeviceMetricsOverride', {width,height:955,deviceScaleFactor:1,mobile:false});
    await delay(120);
    const label = `cached thread ${active} at ${width}×955`;
    const probe = await evaluate(client, layoutProbeSource);
    assert.deepEqual(probe.issues, [], label);
    assert.equal(probe.wrappedThreadFooters, 1, label+' has exactly one visible footer');
    const point = await evaluate(client, `(() => {
      const thread=document.querySelector('.thread-scroll-container:not([hidden])');
      const bounds=thread.getBoundingClientRect(), box=thread.querySelector('.composer-surface-chrome').getBoundingClientRect();
      const input=thread.querySelector('.ProseMirror').getBoundingClientRect();
      return {x:input.left+8,y:input.top+8,centered:Math.abs(box.left+box.right-bounds.left-bounds.right)<2};
    })()`);
    assert.ok(point.centered, label+' centers the editor in the active column');
    for (const type of ['mousePressed','mouseReleased']) {
      await client.call('Input.dispatchMouseEvent', {type,x:point.x,y:point.y,button:'left',clickCount:1});
    }
    assert.ok(await evaluate(client, "document.activeElement.matches('.thread-scroll-container:not([hidden]) .ProseMirror')"),
      label+' accepts clicks at the left edge');
  }
  // The settings slug lives on the sidebar button. The page itself has a
  // different marker. Exercise the keyboard and portal styles without changing
  // any client settings, accessing a real account or opening a shell.
  await client.call('Page.setDocumentContent', {frameId,html:`<!doctype html><html><body>
    <aside class="app-shell-left-panel"><button data-settings-panel-slug="general-settings" class="sidebar-item" aria-current="page">常规</button></aside>
    <main data-app-shell-main-surface="desktop">
      <div data-settings-panel="true" class="group/settings">
        <button role="switch" aria-checked="false"><span data-state="unchecked">开关</span></button>
        <button role="switch" aria-checked="true"><span data-state="checked">开关</span></button>
      </div>
      <div data-codex-terminal="true" style="position:relative;width:600px;height:220px">
        <div class="pointer-events-auto"><div role="group" aria-label="终端源目录"><button id="path">目录</button></div></div>
        <div class="xterm-viewport" style="background:white"></div>
      </div>
    </main>
    <div class="unified-search-dialog" role="dialog"><div class="unified-search-surface">
      <input role="searchbox" aria-label="搜索">
      <div role="listbox" cmdk-list><div role="option" data-selected="true">选项</div></div>
    </div></div>
  </body></html>`});
  await evaluate(client, source);
  assert.equal((await evaluate(client, probeSource)).route, 'settings');
  await evaluate(client, "document.querySelector('[data-settings-panel-slug]').focus()");
  for (const type of ['keyDown','keyUp']) {
    await client.call('Input.dispatchKeyEvent', {type,key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
  }
  const chrome = await evaluate(client, `(() => {
    const style=selector=>getComputedStyle(document.querySelector(selector));
    return {
      focused:document.activeElement.matches('[role=switch]:focus-visible') && parseFloat(getComputedStyle(document.activeElement).outlineWidth)>=2,
      switchStates:style('[data-state=checked]').backgroundColor!==style('[data-state=unchecked]').backgroundColor,
      singleFrame:['[role=dialog]','[role=listbox]','[role=searchbox]'].every(s=>parseFloat(style(s).borderTopWidth)===0)
        && parseFloat(style('.unified-search-surface').borderTopWidth)>0,
      terminal:style('.xterm-viewport').backgroundColor===style('body').backgroundColor
    };
  })()`);
  assert.deepEqual(chrome,{focused:true,switchStates:true,singleFrame:true,terminal:true});
  const directoryState = `[document.querySelector('.gem-v31-directory-toggle').ariaExpanded,
    getComputedStyle(document.querySelector('[role=group]')).visibility]`;
  assert.deepEqual(await evaluate(client, directoryState),['false','hidden']);
  await evaluate(client, "document.querySelector('.gem-v31-directory-toggle').focus()");
  for (const [key,code] of [['Enter',13],['Escape',27]] as const) {
    for (const type of ['keyDown','keyUp']) {
      await client.call('Input.dispatchKeyEvent', {type,key,code:key,windowsVirtualKeyCode:code,
        ...(type==='keyDown' && key==='Enter' ? {text:'\r'} : {})});
    }
    await delay(200);
    assert.deepEqual(await evaluate(client, directoryState),key==='Enter'?['true','visible']:['false','hidden']);
    const focused = key==='Enter' ? '#path' : '.gem-v31-directory-toggle';
    assert.ok(await evaluate(client, `document.activeElement.matches('${focused}')`),'keyboard focus on '+focused);
  }
  await evaluate(client, `document.querySelector('[role=group]').remove()`);
  await delay(120);
  assert.equal(await evaluate(client, "document.querySelectorAll('.gem-v31-directory-toggle,[data-gem-v31-directory-panel]').length"),0);
  await evaluate(client, `document.querySelector('.pointer-events-auto').innerHTML='<div role="group" aria-label="Terminal source directory">test</div>'`);
  await delay(120);
  assert.deepEqual(await evaluate(client, directoryState),['false','hidden']);
  assert.equal(await evaluate(client, "document.querySelector('.gem-v31-directory-toggle').ariaLabel"),'Show terminal source directory');
  await evaluate(client, restoreSource);
  assert.equal(await evaluate(client, "getComputedStyle(document.querySelector('[role=group]')).visibility"),'visible');
  assert.equal(await evaluate(client, "document.querySelectorAll('.gem-v31-directory-toggle,[data-gem-v31-directory-panel]').length"),0);
  // Verify desktop-specific motion preferences independently of the OS setting.
  await client.call('Page.setDocumentContent', {frameId,html:fixture(true,'stacked')});
  await evaluate(client, source);
  await evaluate(client, `(() => {
    document.documentElement.dataset.reducedMotion='true';
    const panel=document.createElement('div');
    panel.setAttribute('role','dialog');
    panel.style.cssText='position:fixed;left:50px;top:100px;background:var(--gem-selected)!important;z-index:500';
    for(const name of ['danger','warning','success','caution']){
      const line=document.createElement('div');
      line.className='feedback-'+name;
      line.style.color='var(--color-text-'+name+')';
      line.textContent=name;
      panel.append(line);
    }
    document.body.append(panel);
  })()`);
  await delay(100);
  assert.equal(await evaluate(client, "getComputedStyle(document.querySelector('.composer-surface-chrome')).transitionDuration"),'0s');
  const feedback=evaluateSamples((await evaluate(client,contrastProbeSource)).samples)
    .filter(row=>row.path.includes('feedback-'));
  assert.equal(feedback.length,4);
  for(const row of feedback) assert.ok(row.verified && row.ratio>=4.5,row.path+' '+row.ratio);
  console.log(`Desktop surfaces: ${cases} isolated restore and typing scenarios, ${cases*3} scroll positions, 3 cached thread layouts, settings, search and terminal controls passed.`);
} finally {
  await close();
}
