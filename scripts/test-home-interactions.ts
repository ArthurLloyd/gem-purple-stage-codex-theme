// Exercise the production Home adapter with real Chromium input and synthetic
// native controls. No desktop connection, network requests or user content.
import assert from 'node:assert/strict';
import { evaluate, probeSource } from '../runtime/injection-session.ts';
import { layoutProbeSource } from '../runtime/qa-layout.ts';
import { delay, startThemeBrowser } from './theme-browser.ts';
import { restoreSource } from '../runtime/apply-theme.ts';

const fixture = `<!doctype html><html data-theme="dark"><head><style>
  *{box-sizing:border-box}
  body{margin:0;overflow:hidden}
  main{position:absolute!important;inset:46px 0 0 var(--sidebar)}
  .layout,[data-app-shell-main-pane]{height:100%}
  .contents{display:contents}
  .composer-slot,.flex{display:flex;flex-direction:column}
  .thread-content-max-width{margin:auto;max-width:768px}
  .pb-4{padding-bottom:16px}
  .grid{display:grid}
  button{min-height:32px}
  fieldset{min-width:0;border:0;padding:8px;margin:0}
  [data-composer-footer-responsive]{display:grid;align-items:center;grid-template-columns:auto minmax(0,1fr) auto;gap:6px}
  [data-composer-input]{min-height:40px;max-height:120px;overflow:auto}
  .ProseMirror{min-height:40px;line-height:24px;padding:8px}
  [data-composer-expanded=true] [data-composer-input]{height:100%;max-height:none}
  [data-composer-leading-controls]{display:flex;gap:4px}
  [data-composer-mode]{width:100%;display:flex;align-items:center;text-align:left}
  .truncate{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  #choices [role=tabpanel] button{position:relative;min-width:0}
  .pointer-events-none{position:absolute;inset:auto 0 0;pointer-events:none}
  .line-clamp-2{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
</style></head><body data-app-shell>
  <button aria-label="切换模式" id="mode">ChatGPT</button>
  <main data-app-shell-main-surface="desktop"><div data-app-shell-main-pane>
    <div class="layout group/home-composer-layout"><div class="contents">
      <div><div class="pb-24"><h1 class="heading-xl">今天想做点什么？</h1></div></div>
      <div class="composer-slot"><div class="ComposerPosition-test pb-4">
        <div class="thread-content-max-width flex">
          <form data-chatgpt-composer><div class="contents"><div class="contents">
            <div data-composer-surface-variant="default"><div class="ComposerModeSurface-test"><div class="grid">
              <fieldset><div class="relative"><div data-composer-body data-composer-layout="single-line">
                <div data-composer-footer-responsive data-composer-rows="responsive">
                  <div data-composer-leading-controls></div>
                  <div class="FooterInput-test"><div data-composer-input><div class="ProseMirror" contenteditable="true" role="textbox"></div></div></div>
                  <div data-composer-trailing-controls><button type="button" data-composer-expand-toggle aria-expanded="false">展开</button></div>
                </div>
              </div></div></fieldset>
            </div></div></div>
          </div></div></form>
          <div id="choices" class="group/home-suggestions"></div>
        </div>
      </div></div>
    </div></div>
  </div></main>
</body></html>`;

// Native controls deliberately do not know about theme state. The adapter must
// discover changes on its own and return via the mode button or editor Escape.
const native = `(() => {
  const $=s=>document.querySelector(s);
  const choices=$('#choices'), controls=$('[data-composer-leading-controls]');
  const expand=$('[data-composer-expand-toggle]'), body=$('[data-composer-body]');
  const editor=$('.ProseMirror');
  const row=(name,label)=>'<div class="group/home-suggestion-list-item"><button data-composer-mode="'+name+'"><span class="truncate">'+label+'</span></button></div>';
  const home=()=>{
    choices.innerHTML='<div>'+row('write','写作建议')+row('image','创建图片')+'</div>';
    controls.querySelector('#remove-mode')?.remove();
  };
  const suggestions=()=>{
    choices.innerHTML='<div class="mt-6"><div class="group/home-suggestions-header">写作建议</div><div>'+
      Array.from({length:16},(_,i)=>row(i,'帮我整理项目复盘并写出下一步计划 '+i)).join('')+'</div></div>';
  };
  const gallery=()=>{
    choices.innerHTML='<div role="tablist"><button role="tab" aria-selected="true">模板</button></div>'+
      '<div role="tabpanel"><section><div class="grid">'+Array.from({length:24},(_,i)=>
      '<button class="group/use" data-template="'+i+'"><div class="pointer-events-none"><span class="line-clamp-2">绘制舞台灯光插画 '+i+'</span></div></button>'
      ).join('')+'</div></section></div>';
    controls.insertAdjacentHTML('beforeend','<button id="remove-mode" type="button" aria-label="移除 创建图片">图片 ×</button>');
    $('#remove-mode').onclick=home;
  };
  choices.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button)return;
    const key=button.dataset.composerMode ?? button.dataset.template;
    if(key==='write')suggestions();
    else if(key==='image')gallery();
    else if(key!==undefined)editor.textContent+=' #'+key;
  });
  expand.onclick=()=>{
    const next=expand.ariaExpanded!=='true';
    expand.ariaExpanded=String(next);expand.textContent=next?'收起':'展开';
    if(choices.querySelector('[role=tabpanel]'))body.dataset.composerExpanded=String(next);
    else expand.toggleAttribute('data-expanded-composer',next);
  };
  editor.addEventListener('keydown',event=>{if(event.key==='Escape' && choices.querySelector('[class~="group/home-suggestions-header"]'))home()});
  home();
})()`;

const {client,source,close}=await startThemeBrowser();
const run=(expression:string)=>evaluate(client,expression);
const settle=()=>delay(110);
async function click(selector:string) {
  const point=await run(`(() => {
    const node=document.querySelector(${JSON.stringify(selector)});
    if(!node)return null;
    const r=node.getBoundingClientRect(), x=r.left+r.width/2,y=r.top+r.height/2;
    return {x,y,hit:node.contains(document.elementFromPoint(x,y))};
  })()`);
  assert.ok(point?.hit,selector+' is missing or obscured: '+JSON.stringify(point));
  for(const type of ['mousePressed','mouseReleased']) {
    await client.call('Input.dispatchMouseEvent',{type,x:point.x,y:point.y,button:'left',clickCount:1});
  }
  await settle();
}
async function key(key:string,code:number) {
  for(const type of ['keyDown','keyUp']) {
    await client.call('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode:code,
      ...(key==='Enter' && type==='keyDown'?{text:'\r'}:{})});
  }
}
async function reset(width:number,height:number,sidebar:number,extra='') {
  await client.call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  const frameId=(await client.call('Page.getFrameTree')).frameTree.frame.id;
  await client.call('Page.setDocumentContent',{frameId,html:fixture});
  await run(`document.body.style.setProperty('--sidebar','${sidebar}px')`);
  await run(native);
  if(extra)await run(extra);
  await run(source);
  await run('document.fonts.ready.then(()=>true)');
  await settle();
}
const failures:string[]=[];
async function check(label:string, test:()=>Promise<void>) {
  try {await test();}
  catch(error){failures.push(label+' '+String(error));}
}
try {
  for(const [width,height,sidebar] of [[1349,955,356],[620,520,52]]) {
    for(const [mode,kind,last] of [['write','suggestions',15],['image','gallery',23]] as const) {
      await check(width+' '+kind,async()=>{
        await reset(width,height,sidebar);
        await click('.ProseMirror');
        await client.call('Input.insertText',{text:'保留草稿'});
        await click('[data-composer-mode='+mode+']');
        assert.equal(await run('document.querySelector("main").dataset.gemV31HomeBrowser'),kind);
        const probe=await run(layoutProbeSource);
        assert.deepEqual(probe.issues,[]);
        assert.equal(probe.homeActionBrowsers,1);
        if(kind==='suggestions')assert.equal(probe.homeActionRows,16);
        await click('#mode');
        await key('Tab',9);
        assert.ok(await run("document.activeElement.matches('.gem-v31-browser-back:focus-visible')"),'Tab reaches the return button');
        for(let i=0;i<6 && !await run("document.activeElement.id==='choices'");i++)await key('Tab',9);
        assert.ok(await run("document.activeElement.id==='choices'"),'Tab reaches the native options viewport');
        await key('End',35);
        // Chromium animates keyboard scrolls. Wait for the actual end before
        // hit testing the last row, independent of the machine's frame rate.
        const atEnd=`(() => {
          const box=document.querySelector('#choices');
          return box.scrollTop>0 && box.scrollTop+box.clientHeight>=box.scrollHeight-1;
        })()`;
        for(let i=0;i<24 && !await run(atEnd);i++)await delay(50);
        assert.ok(await run(atEnd),'End scrolls the options');
        await click(`[${kind==='gallery'?'data-template':'data-composer-mode'}="${last}"]`);
        assert.equal(await run("document.querySelector('.ProseMirror').textContent"),'保留草稿 #'+last);
        await click('[data-composer-expand-toggle]');
        const expanded=await run(layoutProbeSource);
        assert.deepEqual(expanded.issues,[]);
        assert.equal(expanded.homeExpandedEditors,1);
        assert.equal(await run("document.querySelector('#choices').clientHeight"),0);
        await click('[data-composer-expand-toggle]');
        assert.ok(await run("document.querySelector('#choices').clientHeight>40"));
        await click('[data-composer-expand-toggle]');
        await click('#mode');
        await key('Tab',9);
        assert.ok(await run("document.activeElement.matches('.gem-v31-browser-back:focus-visible')"));
        await key('Enter',13);
        await settle();
        assert.equal(await run("document.querySelector('[data-composer-expand-toggle]').ariaExpanded"),'false');
        assert.ok(await run("!!document.querySelector('[data-composer-mode=write]') && !document.querySelector('.gem-v31-browser-back')"));
        assert.equal(await run("document.querySelector('#choices').getAttribute('tabindex')"),null);
        assert.equal(await run("document.querySelector('.ProseMirror').textContent"),'保留草稿 #'+last);
        assert.ok(await run("document.activeElement.matches('.ProseMirror')"),'Return restores keyboard focus to the editor');
        await client.call('Input.insertText',{text:'继续'});
        assert.ok(await run("document.querySelector('.ProseMirror').textContent.includes('继续')"),'Return leaves the draft editable');
      });
    }
  }
  await check('cached editor',async()=>{
    await reset(1349,955,356,`document.querySelector('[data-app-shell-main-pane]').insertAdjacentHTML('afterbegin',
      '<div hidden inert id="thread" class="layout group/thread-scroll-layout"><div class="thread-scroll-container" style="height:100%">'+
      '<div><div data-thread-scroll-footer="true"><div><div data-composer-surface-variant="default">'+
      '<div contenteditable="true" id="cached">既有草稿</div></div></div></div></div></div></div>')`);
    await click('.gem-v3-cards button');
    assert.equal(await run("document.querySelector('#cached').textContent"),'既有草稿');
    const homeDraft=await run("document.querySelector('.ProseMirror').textContent");
    assert.ok(homeDraft.startsWith('帮我'));
    // During the switch the hidden Home is now first, ahead of the live thread.
    await run(`(() => {
      const thread=document.querySelector('#thread'),home=document.querySelector('[class~="group/home-composer-layout"]');
      home.after(thread);home.hidden=home.inert=true;thread.hidden=thread.inert=false;
    })()`);
    await settle();
    assert.equal((await run(probeSource)).route,'conversation');
    assert.equal(await run("document.querySelectorAll('.gem-v3-cards').length"),0);
    assert.equal((await run(layoutProbeSource)).wrappedThreadFooters,1);
    await click('#cached');
    await client.call('Input.insertText',{text:'新增'});
    await run(`(() => {
      const thread=document.querySelector('#thread'),home=document.querySelector('[class~="group/home-composer-layout"]');
      thread.hidden=thread.inert=true;home.hidden=home.inert=false;
    })()`);
    await settle();
    assert.equal((await run(probeSource)).route,'home');
    assert.equal((await run(layoutProbeSource)).homeShortcutButtons,4);
    assert.equal(await run("document.querySelector('.ProseMirror').textContent"),homeDraft);
    assert.ok(await run("document.querySelector('#cached').textContent.includes('新增')"));
  });
  await check('attachment',async()=>{
    await reset(1349,955,356,`document.querySelector('[data-composer-leading-controls]').innerHTML=
      '<button id="file" type="button" aria-label="移除 草稿.txt">草稿 ×</button>';
      document.querySelector('#file').onclick=event=>event.target.remove()`);
    for(const mode of ['image','write']) {
      await click('[data-composer-mode='+mode+']');
      await click('.gem-v31-browser-back');
      assert.ok(await run("!!document.querySelector('#file')"),'Back must never remove an attachment');
      assert.ok(await run("!!document.querySelector('[data-composer-mode=write]')"),'Back exits the '+mode+' mode');
    }
  });
  await check('hidden tab',async()=>{
    await reset(1349,955,356,`document.querySelector('#choices').insertAdjacentHTML('beforeend','<div role="tabpanel" hidden></div>')`);
    assert.equal(await run("document.querySelector('.gem-v31-browser-back')!==null"),false);
  });
  for(const originalTabIndex of ['0',null])await check('restore '+originalTabIndex,async()=>{
    await reset(1349,955,356,originalTabIndex?"document.querySelector('#choices').tabIndex=0":'');
    await click('[data-composer-mode=write]');
    await click('.ProseMirror');
    await client.call('Input.insertText',{text:'重载前的输入'});
    await run(source);
    await settle();
    assert.equal(await run("document.querySelectorAll('.gem-v31-browser-back').length"),1);
    await run(restoreSource);
    await settle();
    assert.deepEqual(await run(`(() => ({
      injected:!!window.__codexThemesRuntime || !!document.querySelector('#codexthemes-runtime-style,.gem-v3-owned,.gem-v31-owned'),
      markers:[...document.querySelectorAll('*')].flatMap(n=>n.getAttributeNames().filter(k=>/^data-(gem-|codexthemes-)/.test(k))),
      tabindex:document.querySelector('#choices').getAttribute('tabindex'),
      rows:document.querySelectorAll('#choices [data-composer-mode]').length,
      draft:document.querySelector('.ProseMirror').textContent
    }))()`),{injected:false,markers:[],tabindex:originalTabIndex,rows:16,draft:'重载前的输入'});
  });
  if(failures.length)throw new Error(failures.join('\n'));
  console.log('Home interaction tests passed in isolated Chromium.');
} finally {
  await close();
}
