(() => {
  if (window.__photoNavKeyBound) return;
  window.__photoNavKeyBound = true;

  let isNavigating = false;

  window.addEventListener("pageshow", () => {
    isNavigating = false;
  });

  window.addEventListener("keydown", (e) => {
    if (
      e.defaultPrevented ||
      e.isComposing ||
      e.repeat ||
      e.metaKey ||
      e.ctrlKey ||
      e.altKey ||
      e.shiftKey ||
      isNavigating
    ) {
      return;
    }

    const target = e.target;
    if (
      target &&
      (target.isContentEditable ||
        /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
    ) {
      return;
    }

    let selector = null;
    if (e.key === "ArrowLeft" || e.keyCode === 37) {
      selector = ".photo-nav--prev";
    } else if (e.key === "ArrowRight" || e.keyCode === 39) {
      selector = ".photo-nav--next";
    } else {
      return;
    }

    const link = document.querySelector(selector);
    if (link && link.href) {
      e.preventDefault();
      isNavigating = true;
      window.location.assign(link.href);
    }
  });
})();
