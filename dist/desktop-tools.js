import {escapeHTML as esc, loopbackTarget} from './core.js';

const format = new Intl.NumberFormat('zh-CN', {maximumFractionDigits: 1});
const percent = value => Number.isFinite(value) ? format.format(value) + '%' : '暂无读数';
const gib = value => format.format(value / 1024 ** 3) + ' GiB';

function meter(label, value, detail) {
  const progress = Number.isFinite(value)
    ? `<progress aria-label="${label}" max="100" value="${value}"></progress>` : '';
  return `<section class="usage-card"><h3>${label}</h3><strong>${percent(value)}</strong>${progress}<small>${detail}</small></section>`;
}

function capacityMeter(label, sample) {
  if (sample?.total === 0) return `<section class="usage-card"><h3>${label}</h3><strong>未启用</strong></section>`;
  const detail = sample ? gib(sample.used) + ' / ' + gib(sample.total) : '当前系统未提供数据';
  return meter(label, sample?.percent, detail);
}

function metricsHTML(data) {
  const hours = Math.floor(data.uptime / 3600);
  const duration = Math.floor(hours / 24) + ' 天 ' + hours % 24 + ' 小时';
  return `<div class="usage-grid">${meter('CPU',data.cpu,data.cores+' 个逻辑核心')}
    ${capacityMeter('物理内存 · RAM',data.memory)}${capacityMeter('交换空间 · Swap',data.swap)}
    ${capacityMeter('数据目录所在磁盘',data.disk)}</div>
    <p class="tool-caption">主机已运行 ${duration} · ${new Date(data.sampledAt).toLocaleTimeString('zh-CN',{hour12:false})} 采样</p>`;
}

function watchMetrics(win, local) {
  const panel = win.querySelector('[data-readings]');
  let timer, busy = false;
  const visible = () => win.isConnected && !win.hidden && !document.hidden;
  async function refresh() {
    clearTimeout(timer);
    if (busy || !visible()) return;
    busy = true;
    try { panel.innerHTML = metricsHTML(await local.api('/api/system/metrics')); }
    catch (error) { panel.textContent = error.message; }
    finally {
      busy = false;
      if (visible()) timer = setTimeout(refresh, 4000);
    }
  }
  function changed() {
    clearTimeout(timer);
    if (!win.isConnected) {
      observer.disconnect();
      document.removeEventListener('visibilitychange', changed);
    } else if (visible()) refresh();
  }
  const observer = new MutationObserver(changed);
  observer.observe(win, {attributes:true, attributeFilter:['hidden']});
  observer.observe(win.parentNode, {childList:true});
  document.addEventListener('visibilitychange',changed);
  refresh();
}

export function desktopTools({openWindow,local,getApps,icon,toast}) {
  let serviceList, lastEntries;
  function monitor() {
    const win = openWindow('system-monitor','系统运行状态',
      '<div class="tool-head"><h2>主机资源</h2><span>每 4 秒刷新</span></div><div data-readings>正在采样…</div>',{width:500,height:420});
    if (!win.dataset.watching) {
      win.dataset.watching='1';
      watchMetrics(win,local);
    }
  }
  function codex() {
    openWindow('codex-agent','Codex Agent',`<div class="agent-head"><span class="shortcut-icon agent">${icon('terminal')}</span><div><h2>Codex Agent</h2><p>在专用目录中打开交互式终端</p></div></div>
      <p class="tool-copy">${local.remote?'你正在从局域网访问。通过 SSH 登录部署主机，再运行下方命令。':'在部署主机的 Linux 桌面上启动后，Codex 将使用当前 Linux 用户的账号和权限。'}</p>
      ${local.remote?'':'<a class="btn primary" href="orbit-codex://open">打开本机 Codex ↗</a>'}
      <h3 class="tool-subtitle">通过 SSH 或终端使用</h3><p class="tool-copy">在部署主机的终端运行下面的命令。首次使用前，请用自己的 Linux 账号安装 Codex CLI 并登录。</p>
      <div class="tool-command"><code>/usr/local/bin/orbit-codex</code><button class="btn" data-action="copy-codex">复制</button></div>`,{width:475,height:385});
  }
  function entry(app,localService) {
    const id=esc(app.id);
    const address=esc(new URL(app.url).host);
    return `<div class="service-row"><div><strong>${esc(app.name)}</strong><small>${address}</small></div>
      <div class="service-buttons">${localService?`<button class="btn" data-action="check-service" data-id="${id}">检查端口</button>`:''}
      <button class="btn" data-action="launch" data-id="${id}">打开</button>
      <button class="btn" data-action="edit-app" data-id="${id}" aria-label="编辑 ${esc(app.name)}">编辑</button></div>
      ${localService?'<small class="port-result" role="status"></small>':''}</div>`;
  }
  function refreshServices() {
    if (!serviceList?.isConnected) return;
    const apps=getApps();
    const entries=JSON.stringify(apps.map(({id,name,url})=>[id,name,url]));
    if (entries===lastEntries) return;
    lastEntries=entries;
    const rows = localService => apps.filter(app=>Boolean(loopbackTarget(app.url))===localService)
      .map(app=>entry(app,localService)).join('');
    serviceList.innerHTML = `<h3 class="tool-subtitle">本机服务</h3>
      <div class="service-row"><div><strong>Orbit 工作台</strong><small>${esc(location.host)}</small></div>
      <button class="btn" data-action="system-monitor">查看主机状态</button></div>
      ${rows(true)}<h3 class="tool-subtitle">其他站点</h3>${rows(false)||'<p class="tool-copy">尚未添加站点。</p>'}`;
  }
  function services() {
    const win=openWindow('service-manager','站点／服务管理',
      `<div class="tool-head"><h2>站点与服务</h2><button class="btn primary" data-action="new-app">${icon('plus')} 添加入口</button></div>
      <p class="tool-copy">管理已保存的网址，也可检查 Linux 主机上本地服务的端口。</p><div data-service-list></div>`,{width:600,height:465});
    const list=win.querySelector('[data-service-list]');
    if (list!==serviceList) lastEntries=undefined;
    serviceList=list;
    refreshServices();
  }
  async function checkService(id, button) {
    const result=button.closest('.service-row').querySelector('.port-result');
    button.disabled=true;
    result.textContent='正在检查…';
    try {
      await local.flush();
      const data=await local.api('/api/services/check',{method:'POST',body:JSON.stringify({id})});
      result.textContent=data.reachable?'端口可连接':'端口未响应';
    } catch(error) { result.textContent=error.message; }
    finally { button.disabled=false; }
  }
  async function copyCodex() {
    try { await navigator.clipboard.writeText('/usr/local/bin/orbit-codex'); toast('启动命令已复制'); }
    catch { toast('请选中并复制窗口中的命令',true); }
  }
  return {refreshServices,actions:{'system-monitor':monitor,'codex-agent':codex,
    'service-manager':services,'check-service':checkService,'copy-codex':copyCodex}};
}
