```html-figure
<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="yeran-canvas" content="1200x700">
  <title>五个阶段的交付进度</title>
  <style>
    body { padding: 24px; font: 20px/1.45 "Microsoft YaHei", sans-serif; color: #262a32; }
    h1 { font-size: 34px; margin: 0; }
    .legend { margin: 6px 0 20px; color: #606775; }
    article { display: grid; grid-template-columns: 250px 1fr 140px; align-items: center; gap: 22px; margin: 12px 0; padding: 15px 22px; background: #f7f8fa; border-left: 6px solid var(--accent); border-radius: 12px; }
    h2 { margin: 0; font-size: 24px; }
    small { color: #656d7b; }
    .metrics { display: grid; grid-template-columns: 92px 1fr 60px; gap: 4px 12px; align-items: center; font-size: 19px; }
    .track { height: 12px; background: #e7eaf0; border-radius: 6px; overflow: hidden; }
    .track i { display: block; height: 100%; width: var(--progress); background: #0aaa80; border-radius: inherit; transform-origin: left; animation: fill 0.8s ease-out; }
    .track.effort i { width: var(--effort); background: #ec5b56; }
    .value { text-align: right; font-variant-numeric: tabular-nums; }
    .status { text-align: center; padding: 6px; border: 1px solid #d9dee6; border-radius: 7px; }
    @keyframes fill { from { transform: scaleX(0); } to { transform: scaleX(1); } }
  </style>
</head>
<body>
  <h1>五个阶段的交付进度</h1>
  <p class="legend">绿色表示已完成比例，红色表示已用工时占该阶段预算的比例。以下为示例数据。</p>
  <article style="--accent:#3867dc; --progress:100%; --effort:85%">
    <div><h2>需求梳理</h2><small>用户访谈与范围确认</small></div>
    <div class="metrics"><span>完成进度</span><div class="track"><i></i></div><span class="value">100%</span><span>工时占用</span><div class="track effort"><i></i></div><span class="value">85%</span></div>
    <span class="status">已确认</span>
  </article>
  <article style="--accent:#11978c; --progress:90%; --effort:80%">
    <div><h2>交互设计</h2><small>原型与可用性测试</small></div>
    <div class="metrics"><span>完成进度</span><div class="track"><i></i></div><span class="value">90%</span><span>工时占用</span><div class="track effort"><i></i></div><span class="value">80%</span></div>
    <span class="status">收集反馈</span>
  </article>
  <article style="--accent:#d58316; --progress:65%; --effort:55%">
    <div><h2>功能开发</h2><small>编辑、保存与导出</small></div>
    <div class="metrics"><span>完成进度</span><div class="track"><i></i></div><span class="value">65%</span><span>工时占用</span><div class="track effort"><i></i></div><span class="value">55%</span></div>
    <span class="status">开发中</span>
  </article>
  <article style="--accent:#9364c7; --progress:40%; --effort:30%">
    <div><h2>质量验证</h2><small>兼容性与回归测试</small></div>
    <div class="metrics"><span>完成进度</span><div class="track"><i></i></div><span class="value">40%</span><span>工时占用</span><div class="track effort"><i></i></div><span class="value">30%</span></div>
    <span class="status">测试中</span>
  </article>
  <article style="--accent:#df5459; --progress:15%; --effort:10%">
    <div><h2>交付准备</h2><small>安装包与使用说明</small></div>
    <div class="metrics"><span>完成进度</span><div class="track"><i></i></div><span class="value">15%</span><span>工时占用</span><div class="track effort"><i></i></div><span class="value">10%</span></div>
    <span class="status">准备中</span>
  </article>
</body>
</html>
```
