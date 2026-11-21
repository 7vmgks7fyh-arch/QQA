// 〔左下角用量统计卡片〕
'use strict';

(function() {
  // 仅在大厅场景显示
  function shouldShowUsageWidget() {
    return document.body.classList.contains('workspace-lobby') && !document.body.classList.contains('workspace-panel-open');
  }

  // 更新用量统计卡片的显示状态
  function updateUsageWidgetVisibility() {
    const widget = document.getElementById('workspace-usage-widget');
    if (!widget) return;
    
    if (shouldShowUsageWidget()) {
      widget.style.display = 'flex';
    } else {
      widget.style.display = 'none';
    }
  }

  // 格式化货币
  function formatCurrency(value) {
    return `¥${value.toFixed(2)}`;
  }

  // 更新用量数据
  async function updateUsageData() {
    try {
      const response = await api('/api/usage');
      if (!response) return;

      const todayValue = response.today || 0;
      const dailyAverage = response.dailyAverage || 0;
      const status = response.status || '平稳';

      // 更新今日用量
      const todayValueEl = document.getElementById('usage-today-value');
      if (todayValueEl) {
        todayValueEl.textContent = formatCurrency(todayValue);
      }

      // 更新今日进度条（假设每日预算为某个值，这里用 100 作为示例）
      const todayBarEl = document.getElementById('usage-today-bar');
      if (todayBarEl) {
        const percentage = Math.min((todayValue / 100) * 100, 100);
        todayBarEl.style.width = `${percentage}%`;
        
        // 根据百分比设置进度条颜色
        todayBarEl.classList.remove('warning', 'danger');
        if (percentage >= 90) {
          todayBarEl.classList.add('danger');
        } else if (percentage >= 70) {
          todayBarEl.classList.add('warning');
        }
      }

      // 更新状态文本
      const detailTextEl = document.getElementById('usage-today-detail');
      if (detailTextEl) {
        detailTextEl.textContent = `${status} · 日均${formatCurrency(dailyAverage)}`;
      }
    } catch (e) {
      console.error('Failed to update usage data:', e);
    }
  }

  // 监听页面状态变化
  function initUsageWidget() {
    // Share the left column's document flow with the bone controls, not a fixed overlay.
    const widget = document.getElementById('workspace-usage-widget');
    const panel = document.getElementById('workspace-action-panel');
    if (widget && panel) panel.before(widget);
    // 初始化可见性
    updateUsageWidgetVisibility();

    // 监听 body class 变化
    const observer = new MutationObserver(() => {
      updateUsageWidgetVisibility();
    });

    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ['class']
    });

    // 绑定详情链接点击事件
    const detailLink = document.getElementById('usage-detail-link');
    if (detailLink) {
      detailLink.addEventListener('click', (e) => {
        e.preventDefault();
        // 切换到用量面板
        switchPanel('usage');
      });
    }

    // 初始化数据
    updateUsageData();

    // 定期更新数据（每 30 秒）
    setInterval(updateUsageData, 30000);
  }

  // 页面加载完成后初始化
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initUsageWidget);
  } else {
    initUsageWidget();
  }
})();
