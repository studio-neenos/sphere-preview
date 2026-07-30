const observer = new MutationObserver(() => {
  const preview = document.querySelector('.compare-panel video');
  if (!preview || preview.dataset.synced === 'true') return;
  preview.dataset.synced = 'true';
  preview.muted = true;
  preview.playsInline = true;
  const sync = () => {
    if (!preview.isConnected) return;
    const timeline = document.querySelector('.timeline');
    if (timeline && Number.isFinite(Number(timeline.value))) {
      const desired = Number(timeline.value);
      if (Math.abs((preview.currentTime || 0) - desired) > 0.08) preview.currentTime = desired;
    }
    requestAnimationFrame(sync);
  };
  sync();
});

observer.observe(document.body, { childList: true, subtree: true });
