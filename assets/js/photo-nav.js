(() => {
  if (window.__photoNavInitialized) return;
  window.__photoNavInitialized = true;

  const isEditableTarget = (target) =>
    Boolean(
      target &&
        (target.isContentEditable ||
          /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
    );

  const getArrowDirection = (e) => {
    if (
      e.key === "ArrowLeft" ||
      e.key === "Left" ||
      e.code === "ArrowLeft" ||
      e.keyCode === 37
    ) {
      return -1;
    }
    if (
      e.key === "ArrowRight" ||
      e.key === "Right" ||
      e.code === "ArrowRight" ||
      e.keyCode === 39
    ) {
      return 1;
    }
    return 0;
  };

  const shouldIgnoreKeyEvent = (e) =>
    e.defaultPrevented ||
    e.isComposing ||
    e.repeat ||
    e.metaKey ||
    e.ctrlKey ||
    e.altKey ||
    e.shiftKey ||
    isEditableTarget(e.target);

  const bindFallbackKeyboard = () => {
    let isNavigating = false;
    window.addEventListener("pageshow", () => {
      isNavigating = false;
    });
    window.addEventListener(
      "keydown",
      (e) => {
        if (isNavigating || shouldIgnoreKeyEvent(e)) return;
        const dir = getArrowDirection(e);
        if (!dir) return;
        const link = document.querySelector(
          dir < 0 ? ".photo-nav--prev" : ".photo-nav--next"
        );
        if (link && link.href) {
          e.preventDefault();
          isNavigating = true;
          window.location.assign(link.href);
        }
      },
      true
    );
  };

  const dataEl = document.getElementById("photo-series-data");
  let series = null;
  if (dataEl && dataEl.textContent) {
    try {
      series = JSON.parse(dataEl.textContent);
    } catch {
      series = null;
    }
  }

  const isPortrait = series && series.kind === "portrait";
  const stageFrame = isPortrait
    ? document.querySelector(".portrait-frame")
    : document.querySelector(".photo-viewport");

  if (
    !series ||
    !Array.isArray(series.items) ||
    series.items.length === 0 ||
    !Number.isInteger(series.currentIndex) ||
    series.currentIndex < 0 ||
    series.currentIndex >= series.items.length ||
    !stageFrame
  ) {
    bindFallbackKeyboard();
    return;
  }

  const items = series.items;
  const writtenBy = series.writtenBy || "Written by";
  const postEl = document.querySelector("article.post");
  const figureEl = document.querySelector("figure.post-cover");
  const prevSideEl = document.querySelector(".photo-stage__side--prev");
  const nextSideEl = document.querySelector(".photo-stage__side--next");
  const reducedMotionQuery = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  );
  const isEmbedded = (() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  })();

  const safeReplaceState = (state, url) => {
    if (isEmbedded) return;
    try {
      window.history.replaceState(state, "", url);
    } catch {
      // Ignore history restrictions in embedded/opaque contexts
    }
  };

  const safePushState = (state, url) => {
    if (isEmbedded || !url) return;
    try {
      window.history.pushState(state, "", url);
    } catch {
      // Ignore history restrictions in embedded/opaque contexts
    }
  };

  let currentIndex = series.currentIndex;
  let navToken = 0;
  let activeTransition = null;
  let idleHandle = null;
  const preloaded = new Map();

  const prefersReducedMotion = () => Boolean(reducedMotionQuery.matches);

  const normalizePath = (url) => {
    try {
      const u = new URL(url, window.location.origin);
      return u.pathname.replace(/\/+$/, "") || "/";
    } catch {
      return String(url || "").replace(/\/+$/, "") || "/";
    }
  };

  const focusPostArticle = () => {
    if (!postEl) return;
    if (!postEl.hasAttribute("tabindex")) {
      postEl.setAttribute("tabindex", "-1");
    }
    postEl.focus({ preventScroll: true });
  };

  const preloadUrl = (src) => {
    if (!src || preloaded.has(src)) return;
    const img = new Image();
    img.decoding = "async";
    img.src = src;
    preloaded.set(src, img);
  };

  const preloadItem = (idx, placeholderOnly = false) => {
    if (idx < 0 || idx >= items.length) return;
    const item = items[idx];
    if (isPortrait && item.placeholderSrc) {
      preloadUrl(item.placeholderSrc);
    }
    if (!placeholderOnly) {
      preloadUrl(item.imgSrc);
    }
  };

  const scheduleIdle = (fn) => {
    if (idleHandle !== null) {
      if (typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idleHandle);
      } else {
        clearTimeout(idleHandle);
      }
      idleHandle = null;
    }
    if (typeof window.requestIdleCallback === "function") {
      idleHandle = window.requestIdleCallback(
        () => {
          idleHandle = null;
          fn();
        },
        { timeout: 600 }
      );
    } else {
      idleHandle = setTimeout(() => {
        idleHandle = null;
        fn();
      }, 150);
    }
  };

  const preloadNeighbors = (idx) => {
    preloadItem(idx - 1);
    preloadItem(idx + 1);
    scheduleIdle(() => {
      preloadItem(idx - 2, isPortrait);
      preloadItem(idx + 2, isPortrait);
    });
  };

  const waitForImage = (img, timeoutMs = 140) => {
    if (!img) return Promise.resolve();
    return new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(done, timeoutMs);
      if (typeof img.decode === "function") {
        img.decode().then(done, done);
      } else if (img.complete) {
        done();
      } else {
        img.addEventListener("load", done, { once: true });
        img.addEventListener("error", done, { once: true });
      }
    });
  };

  const createArrowLink = (dir, item) => {
    const isPrev = dir === "prev";
    const a = document.createElement("a");
    a.className = `photo-nav photo-nav--${dir}`;
    a.href = item.url;
    a.rel = dir;
    a.setAttribute(
      "aria-label",
      `${isPrev ? "Previous" : "Next"} photo: ${item.title}`
    );
    a.title = item.title;

    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("width", "20");
    svg.setAttribute("height", "20");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2.25");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");

    const polyline = document.createElementNS(svgNS, "polyline");
    polyline.setAttribute("points", isPrev ? "15 18 9 12 15 6" : "9 6 15 12 9 18");
    svg.appendChild(polyline);
    a.appendChild(svg);
    return a;
  };

  const syncSideArrow = (sideEl, dir, targetItem) => {
    if (!sideEl) return false;
    const isPrev = dir === "prev";
    const existing = sideEl.querySelector(`.photo-nav--${dir}`);
    if (targetItem) {
      if (existing) {
        existing.href = targetItem.url;
        existing.setAttribute(
          "aria-label",
          `${isPrev ? "Previous" : "Next"} photo: ${targetItem.title}`
        );
        existing.title = targetItem.title;
      } else {
        sideEl.appendChild(createArrowLink(dir, targetItem));
      }
      return false;
    }
    if (existing) {
      const hadFocus = existing === document.activeElement;
      existing.remove();
      return hadFocus;
    }
    return false;
  };

  const createPaginationButton = (isPrev, targetItem) => {
    const span = document.createElement("span");
    span.className = `button ${isPrev ? "previous" : "next"}`;
    const a = document.createElement("a");
    a.href = targetItem.url;

    const icon = document.createElement("span");
    icon.className = "button__icon";
    icon.textContent = isPrev ? "←" : "→";

    const text = document.createElement("span");
    text.className = "button__text";
    text.textContent = targetItem.title;

    if (isPrev) {
      a.appendChild(icon);
      a.appendChild(document.createTextNode(" "));
      a.appendChild(text);
    } else {
      a.appendChild(text);
      a.appendChild(document.createTextNode(" "));
      a.appendChild(icon);
    }
    span.appendChild(a);
    return span;
  };

  const syncPagination = (prevItem, nextItem) => {
    const buttonsEl = document.querySelector(".pagination__buttons");
    if (!buttonsEl) return false;
    let lostFocus = false;

    const prevSpan = buttonsEl.querySelector(".button.previous");
    if (prevItem) {
      if (prevSpan) {
        const a = prevSpan.querySelector("a");
        const text = prevSpan.querySelector(".button__text");
        if (a) a.href = prevItem.url;
        if (text) text.textContent = prevItem.title;
      } else {
        const created = createPaginationButton(true, prevItem);
        const nextSpanNow = buttonsEl.querySelector(".button.next");
        buttonsEl.insertBefore(created, nextSpanNow || null);
      }
    } else if (prevSpan) {
      if (prevSpan.contains(document.activeElement)) lostFocus = true;
      prevSpan.remove();
    }

    const nextSpan = buttonsEl.querySelector(".button.next");
    if (nextItem) {
      if (nextSpan) {
        const a = nextSpan.querySelector("a");
        const text = nextSpan.querySelector(".button__text");
        if (a) a.href = nextItem.url;
        if (text) text.textContent = nextItem.title;
      } else {
        buttonsEl.appendChild(createPaginationButton(false, nextItem));
      }
    } else if (nextSpan) {
      if (nextSpan.contains(document.activeElement)) lostFocus = true;
      nextSpan.remove();
    }

    return lostFocus;
  };

  const updateMetadata = (idx) => {
    const item = items[idx];
    const prevItem = idx > 0 ? items[idx - 1] : null;
    const nextItem = idx < items.length - 1 ? items[idx + 1] : null;

    if (item.pageTitle) {
      document.title = item.pageTitle;
    }

    const canonical = document.querySelector('link[rel="canonical"]');
    if (canonical && item.url) {
      try {
        canonical.href = new URL(item.url, window.location.origin).href;
      } catch {
        // Ignore invalid URL
      }
    }

    const titleEl = postEl && postEl.querySelector("h1.post-title");
    if (titleEl) {
      if (item.titleHtml) {
        titleEl.innerHTML = item.titleHtml;
      } else {
        titleEl.textContent = item.title;
      }
    }

    const metaEl = postEl && postEl.querySelector(".post-meta");
    if (metaEl) {
      let dateEl = metaEl.querySelector("time.post-date");
      if (item.date) {
        if (!dateEl) {
          dateEl = document.createElement("time");
          dateEl.className = "post-date";
          metaEl.insertBefore(dateEl, metaEl.firstChild);
        }
        dateEl.textContent = item.date;
        if (item.dateIso) {
          dateEl.setAttribute("datetime", item.dateIso);
        } else {
          dateEl.removeAttribute("datetime");
        }
      } else if (dateEl) {
        dateEl.remove();
      }

      let authorEl = metaEl.querySelector(".post-author");
      if (item.author) {
        if (!authorEl) {
          authorEl = document.createElement("span");
          authorEl.className = "post-author";
          metaEl.appendChild(authorEl);
        }
        authorEl.textContent = `— ${writtenBy} ${item.author}`;
      } else if (authorEl) {
        authorEl.remove();
      }
    }

    if (postEl) {
      let tagsEl = postEl.querySelector(".post-tags");
      const tags = Array.isArray(item.tags) ? item.tags : [];
      if (tags.length > 0) {
        if (!tagsEl) {
          tagsEl = document.createElement("span");
          tagsEl.className = "post-tags";
          if (metaEl && metaEl.parentNode === postEl) {
            metaEl.insertAdjacentElement("afterend", tagsEl);
          } else if (figureEl && figureEl.parentNode === postEl) {
            postEl.insertBefore(tagsEl, figureEl);
          } else {
            postEl.appendChild(tagsEl);
          }
        }
        tagsEl.textContent = "";
        tags.forEach((tag) => {
          const a = document.createElement("a");
          a.href = tag.url;
          a.textContent = `#${tag.name}`;
          tagsEl.appendChild(a);
          tagsEl.appendChild(document.createTextNode("\u00A0"));
        });
      } else if (tagsEl) {
        tagsEl.remove();
      }
    }

    if (figureEl) {
      let captionEl = figureEl.querySelector("figcaption");
      if (item.caption) {
        if (!captionEl) {
          captionEl = document.createElement("figcaption");
          captionEl.className = "center";
          figureEl.appendChild(captionEl);
        }
        captionEl.innerHTML = item.caption;
      } else if (captionEl) {
        captionEl.remove();
      }
    }

    if (postEl) {
      let contentEl = postEl.querySelector(".post-content");
      const trimmedContent = (item.contentHtml || "").trim();
      if (trimmedContent) {
        if (!contentEl) {
          contentEl = document.createElement("div");
          contentEl.className = "post-content";
          const paginationEl = postEl.querySelector(".pagination");
          if (figureEl && figureEl.parentNode === postEl) {
            figureEl.insertAdjacentElement("afterend", contentEl);
          } else if (paginationEl && paginationEl.parentNode === postEl) {
            postEl.insertBefore(contentEl, paginationEl);
          } else {
            postEl.appendChild(contentEl);
          }
        }
        contentEl.innerHTML = item.contentHtml;
      } else if (contentEl) {
        contentEl.remove();
      }
    }

    const lostPrevFocus = syncSideArrow(prevSideEl, "prev", prevItem);
    const lostNextFocus = syncSideArrow(nextSideEl, "next", nextItem);
    const lostPagerFocus = syncPagination(prevItem, nextItem);
    if (lostPrevFocus || lostNextFocus || lostPagerFocus) {
      focusPostArticle();
    }
  };

  const createSlideElement = (item) => {
    const slide = document.createElement("div");
    slide.className = "photo-slide";

    if (isPortrait) {
      const pos = item.coverPosition || "center 25%";
      let placeholderImg = null;
      if (item.placeholderSrc) {
        const ph = document.createElement("img");
        ph.className = "portrait-frame__placeholder";
        ph.src = item.placeholderSrc;
        ph.alt = "";
        ph.setAttribute("aria-hidden", "true");
        ph.decoding = "sync";
        ph.style.objectPosition = pos;
        slide.appendChild(ph);
        placeholderImg = ph;
      }

      const full = document.createElement("img");
      full.className = "portrait-frame__full";
      full.src = item.imgSrc;
      full.alt = item.alt || item.title || "";
      if (item.imgWidth > 0 && item.imgHeight > 0) {
        full.width = item.imgWidth;
        full.height = item.imgHeight;
      }
      full.setAttribute("fetchpriority", "high");
      full.decoding = "async";
      full.style.objectPosition = pos;
      slide.appendChild(full);
      return { slide, primaryImg: full, placeholderImg };
    }

    const img = document.createElement("img");
    img.src = item.imgSrc;
    img.alt = item.alt || item.title || "";
    if (item.imgWidth > 0 && item.imgHeight > 0) {
      img.width = item.imgWidth;
      img.height = item.imgHeight;
    }
    img.setAttribute("fetchpriority", "high");
    img.decoding = "async";
    slide.appendChild(img);
    return { slide, primaryImg: img, placeholderImg: null };
  };

  const finalizeActiveTransition = () => {
    if (activeTransition) {
      activeTransition.finalize();
    }
  };

  const goTo = async (targetIndex, direction, options = {}) => {
    if (
      !Number.isInteger(targetIndex) ||
      targetIndex < 0 ||
      targetIndex >= items.length ||
      targetIndex === currentIndex
    ) {
      return;
    }

    const item = items[targetIndex];
    if (!item || !item.imgSrc) {
      if (item && item.url) {
        window.location.assign(item.url);
      }
      return;
    }

    const dir = direction || (targetIndex > currentIndex ? 1 : -1);
    const myToken = ++navToken;
    currentIndex = targetIndex;

    if (!options.fromPopState && item.url) {
      safePushState(
        { photoNavIndex: targetIndex, photoNavUrl: item.url },
        item.url
      );
    }

    preloadNeighbors(targetIndex);

    if (options.scrollToTopIfScrolled && window.scrollY > 120) {
      window.scrollTo({
        top: 0,
        behavior: prefersReducedMotion() ? "auto" : "smooth",
      });
    }

    const { slide: newSlide, primaryImg, placeholderImg } =
      createSlideElement(item);
    const waitImg = isPortrait && placeholderImg ? placeholderImg : primaryImg;
    const waitTimeout = isPortrait && placeholderImg ? 120 : 140;
    await waitForImage(waitImg, waitTimeout);

    if (myToken !== navToken) return;

    updateMetadata(targetIndex);
    finalizeActiveTransition();

    if (prefersReducedMotion()) {
      stageFrame.textContent = "";
      newSlide.className = "photo-slide is-current";
      stageFrame.appendChild(newSlide);
      if (!isPortrait) {
        stageFrame.style.height = "";
      }
      return;
    }

    const oldSlide =
      stageFrame.querySelector(".photo-slide.is-current") ||
      stageFrame.querySelector(".photo-slide");

    if (!oldSlide) {
      newSlide.className = "photo-slide is-current";
      stageFrame.appendChild(newSlide);
      return;
    }

    let toHeight = 0;
    if (!isPortrait) {
      const fromHeight = stageFrame.getBoundingClientRect().height;
      if (fromHeight <= 0) {
        stageFrame.textContent = "";
        newSlide.className = "photo-slide is-current";
        stageFrame.appendChild(newSlide);
        stageFrame.style.height = "";
        return;
      }
      const targetWidth = stageFrame.clientWidth;
      if (item.imgWidth > 0 && item.imgHeight > 0 && targetWidth > 0) {
        toHeight = Math.round((targetWidth * item.imgHeight) / item.imgWidth);
      } else if (
        primaryImg.naturalWidth > 0 &&
        primaryImg.naturalHeight > 0 &&
        targetWidth > 0
      ) {
        toHeight = Math.round(
          (targetWidth * primaryImg.naturalHeight) / primaryImg.naturalWidth
        );
      }
      stageFrame.style.height = `${Math.round(fromHeight)}px`;
    }

    oldSlide.classList.remove("is-current");
    oldSlide.classList.add("is-leaving");

    newSlide.className =
      dir > 0
        ? "photo-slide is-entering is-from-right"
        : "photo-slide is-entering is-from-left";
    stageFrame.appendChild(newSlide);

    // Commit initial offscreen transform and starting viewport height
    void newSlide.offsetWidth;

    newSlide.classList.remove("is-from-right", "is-from-left");
    oldSlide.classList.add(dir > 0 ? "is-to-left" : "is-to-right");
    if (!isPortrait && toHeight > 0) {
      stageFrame.style.height = `${toHeight}px`;
    }

    let finished = false;
    let fallbackTimer = null;

    const finalize = () => {
      if (finished) return;
      finished = true;
      if (fallbackTimer !== null) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      newSlide.removeEventListener("transitionend", onTransitionEnd);
      Array.from(stageFrame.querySelectorAll(".photo-slide")).forEach((el) => {
        if (el !== newSlide) el.remove();
      });
      newSlide.className = "photo-slide is-current";
      if (!isPortrait) {
        stageFrame.style.height = "";
      }
      if (activeTransition && activeTransition.finalize === finalize) {
        activeTransition = null;
      }
    };

    const onTransitionEnd = (e) => {
      if (e.target === newSlide && e.propertyName === "transform") {
        finalize();
      }
    };

    newSlide.addEventListener("transitionend", onTransitionEnd);
    fallbackTimer = setTimeout(finalize, 380);
    activeTransition = { finalize };
  };

  document.addEventListener(
    "pointerdown",
    () => {
      if (typeof window.focus === "function") {
        window.focus();
      }
    },
    { passive: true }
  );

  document.addEventListener("click", (e) => {
    if (
      e.defaultPrevented ||
      e.button !== 0 ||
      e.metaKey ||
      e.ctrlKey ||
      e.altKey ||
      e.shiftKey
    ) {
      return;
    }

    const targetEl =
      e.target instanceof Element
        ? e.target
        : e.target && e.target.parentElement;
    if (!targetEl || typeof targetEl.closest !== "function") {
      return;
    }

    const arrowLink = targetEl.closest(".photo-nav--prev, .photo-nav--next");
    if (arrowLink) {
      e.preventDefault();
      const dir = arrowLink.classList.contains("photo-nav--prev") ? -1 : 1;
      goTo(currentIndex + dir, dir);
      return;
    }

    const pagerLink = targetEl.closest(
      ".pagination .button.previous a, .pagination .button.next a"
    );
    if (pagerLink) {
      e.preventDefault();
      const isPrev = Boolean(pagerLink.closest(".button.previous"));
      const dir = isPrev ? -1 : 1;
      goTo(currentIndex + dir, dir, { scrollToTopIfScrolled: true });
    }
  });

  window.addEventListener(
    "keydown",
    (e) => {
      if (shouldIgnoreKeyEvent(e)) return;
      const dir = getArrowDirection(e);
      if (!dir) return;

      const targetIndex = currentIndex + dir;
      if (targetIndex < 0 || targetIndex >= items.length) return;

      e.preventDefault();
      goTo(targetIndex, dir);
    },
    true
  );

  window.addEventListener("popstate", (e) => {
    let targetIndex = -1;
    if (
      e.state &&
      Number.isInteger(e.state.photoNavIndex) &&
      e.state.photoNavIndex >= 0 &&
      e.state.photoNavIndex < items.length
    ) {
      targetIndex = e.state.photoNavIndex;
    } else {
      const currentPath = normalizePath(window.location.pathname);
      targetIndex = items.findIndex(
        (it) => normalizePath(it.url) === currentPath
      );
    }

    if (targetIndex >= 0 && targetIndex !== currentIndex) {
      const dir = targetIndex > currentIndex ? 1 : -1;
      goTo(targetIndex, dir, { fromPopState: true });
    }
  });

  safeReplaceState(
    { photoNavIndex: currentIndex, photoNavUrl: items[currentIndex].url },
    window.location.href
  );

  preloadNeighbors(currentIndex);
})();
