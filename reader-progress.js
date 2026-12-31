// Keep the visual meter independent from vocabulary coverage and saved book progress.
(function (root) {
  'use strict';

  function position(y, pageHeight, viewport, end) {
    // Ignore the reading cushion after chapter navigation. Short chapters may
    // only have that cushion to scroll through. A page with no scroll is complete.
    const limit = Math.max(0, pageHeight - viewport);
    if (!limit) return 1;
    const distance = end > viewport ? Math.min(limit, end - viewport) : limit;
    if (y <= 0) return 0;
    if (y >= distance - 0.5) return 1;
    return y / distance;
  }

  function mount(reader, content, bar, fill, label) {
    const win = reader.ownerDocument.defaultView;
    const page = reader.ownerDocument.documentElement;
    let end = null, frame = null, previous = -1;
    function paint() {
      frame = null;
      if (!end || reader.hidden) return;
      const y = win.scrollY;
      const ratio = position(y, page.scrollHeight, page.clientHeight || win.innerHeight,
        end.getBoundingClientRect().bottom + y);
      fill.style.transform = 'scaleX(' + ratio + ')';
      const percent = Math.floor(100 * ratio);
      if (percent !== previous) {
        previous = percent;
        label.textContent = percent + '%';
        bar.setAttribute('aria-valuenow', String(percent));
      }
    }
    function refresh() {
      if (end && !reader.hidden && frame === null) frame = win.requestAnimationFrame(paint);
    }
    function clear() {
      if (frame !== null) win.cancelAnimationFrame(frame);
      frame = end = null;
      bar.hidden = label.hidden = true;
    }
    function start(nav, article) {
      clear();
      end = nav;
      bar.setAttribute('aria-label', article ? '文章阅读进度' : '本章阅读进度');
      bar.hidden = label.hidden = false;
      paint();
    }
    win.addEventListener('scroll', refresh, { passive: true });
    win.addEventListener('resize', refresh);
    win.addEventListener('pageshow', refresh);
    win.visualViewport?.addEventListener('resize', refresh);
    if (win.ResizeObserver) {
      const observer = new win.ResizeObserver(refresh);
      observer.observe(content);
      observer.observe(bar.parentElement);
    }
    return { start, clear, refresh };
  }

  root.ZkProgress = { mount, position };
})(typeof self === 'undefined' ? globalThis : self);
