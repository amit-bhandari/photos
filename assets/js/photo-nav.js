(() => {
  if (window.__photoNavInitialized) return;
  window.__photoNavInitialized = true;

  const getArrowDir = (e) =>
    e.key === "ArrowLeft" || e.key === "Left" || e.code === "ArrowLeft" || e.keyCode === 37 ? -1
    : e.key === "ArrowRight" || e.key === "Right" || e.code === "ArrowRight" || e.keyCode === 39 ? 1
    : 0;

  const shouldIgnoreKey = (e) =>
    e.defaultPrevented || e.isComposing || e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey ||
    Boolean(e.target && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)));

  const normalizePath = (url) => {
    try { return new URL(url, window.location.origin).pathname.replace(/\/+$/, "") || "/"; }
    catch { return String(url || "").replace(/\/+$/, "") || "/"; }
  };

  let meta = null;
  try {
    const metaEl = document.getElementById("photo-series-meta");
    if (metaEl && metaEl.textContent) meta = JSON.parse(metaEl.textContent);
  } catch { meta = null; }

  const isPortrait = Boolean(meta && meta.kind === "portrait");
  const stageFrame = document.querySelector(isPortrait ? ".portrait-frame" : ".photo-viewport");
  const hasSeriesMeta = Boolean(
    meta && typeof meta.manifestUrl === "string" && meta.manifestUrl &&
    Number.isInteger(meta.currentIndex) && meta.currentIndex >= 0 && stageFrame
  );

  const writtenBy = (meta && meta.writtenBy) || "Written by";
  const postEl = document.querySelector("article.post");
  const figureEl = document.querySelector("figure.post-cover");
  const prevArrowEl = document.querySelector(".photo-nav--prev");
  const nextArrowEl = document.querySelector(".photo-nav--next");
  const paginationEl = document.querySelector(".pagination");
  const prevPagerEl = document.querySelector(".pagination .button.previous");
  const nextPagerEl = document.querySelector(".pagination .button.next");
  const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  const isEmbedded = (() => { try { return window.self !== window.top; } catch { return true; } })();

  const updateHistory = (method, state, url) => {
    if (isEmbedded || !url) return;
    try { window.history[method](state, "", url); } catch { /* ignore opaque/embedded contexts */ }
  };

  let items = null;
  let currentIndex = hasSeriesMeta ? meta.currentIndex : -1;
  let navToken = 0;
  let activeTransition = null;
  let idleHandle = null;
  let isFallbackNavigating = false;
  const preloaded = new Map();

  const prefersReducedMotion = () => Boolean(reducedMotionQuery.matches);

  const focusPostArticle = () => {
    if (!postEl) return;
    if (!postEl.hasAttribute("tabindex")) postEl.setAttribute("tabindex", "-1");
    postEl.focus({ preventScroll: true });
  };

  const IMAGE_SIZES = isPortrait
    ? "(max-width: 684px) min(calc(100vw - 128px), 44vh), min(44vh, 460px)"
    : "(max-width: 684px) calc(100vw - 128px), (max-width: 900px) min(calc(100vw - 160px), 500px), min(calc(100vw - 160px), 1120px)";

  const preloadItem = (idx) => {
    if (!items || idx < 0 || idx >= items.length) return;
    const item = items[idx];
    const key = item.imgSrcset || item.imgSrc;
    if (!key || preloaded.has(key)) return;
    const img = new Image();
    img.decoding = "async";
    if (item.imgSrcset) {
      img.sizes = IMAGE_SIZES;
      img.srcset = item.imgSrcset;
    }
    if (item.imgSrc) img.src = item.imgSrc;
    preloaded.set(key, img);
  };

  const scheduleIdle = (fn) => {
    const cancel = typeof window.cancelIdleCallback === "function" ? window.cancelIdleCallback : clearTimeout;
    if (idleHandle !== null) cancel(idleHandle);
    const run = () => { idleHandle = null; fn(); };
    idleHandle = typeof window.requestIdleCallback === "function"
      ? window.requestIdleCallback(run, { timeout: 600 })
      : setTimeout(run, 150);
  };

  const preloadNeighbors = (idx, immediateOnly = false) => {
    preloadItem(idx - 1);
    preloadItem(idx + 1);
    if (!immediateOnly) {
      scheduleIdle(() => {
        preloadItem(idx - 2);
        preloadItem(idx + 2);
      });
    }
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
      if (typeof img.decode === "function") img.decode().then(done, done);
      else if (img.complete) done();
      else {
        img.addEventListener("load", done, { once: true });
        img.addEventListener("error", done, { once: true });
      }
    });
  };

  const syncArrow = (el, dir, item) => {
    if (!el) return false;
    if (item) {
      el.hidden = false;
      el.href = item.url;
      el.rel = dir;
      el.title = item.title;
      el.setAttribute("aria-label", `${dir === "prev" ? "Previous" : "Next"} photo: ${item.title}`);
      el.removeAttribute("aria-hidden");
      el.removeAttribute("tabindex");
      return false;
    }
    const hadFocus = el === document.activeElement;
    el.hidden = true;
    ["href", "rel", "title", "aria-label"].forEach((a) => el.removeAttribute(a));
    el.setAttribute("aria-hidden", "true");
    el.setAttribute("tabindex", "-1");
    return hadFocus;
  };

  const syncPagerButton = (spanEl, item) => {
    if (!spanEl) return false;
    const a = spanEl.querySelector("a");
    const text = spanEl.querySelector(".button__text");
    if (item) {
      spanEl.hidden = false;
      spanEl.removeAttribute("aria-hidden");
      if (a) {
        a.href = item.url;
        a.removeAttribute("aria-hidden");
        a.removeAttribute("tabindex");
      }
      if (text) text.textContent = item.title;
      return false;
    }
    const hadFocus = spanEl.contains(document.activeElement);
    spanEl.hidden = true;
    spanEl.setAttribute("aria-hidden", "true");
    if (a) {
      a.removeAttribute("href");
      a.setAttribute("aria-hidden", "true");
      a.setAttribute("tabindex", "-1");
    }
    if (text) text.textContent = "";
    return hadFocus;
  };

  const syncSlot = (parent, selector, tag, cls, place, show, fill) => {
    if (!parent) return;
    let el = parent.querySelector(selector);
    if (!show) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement(tag);
      if (cls) el.className = cls;
      place(el);
    }
    fill(el);
  };

  const updateMetadata = (idx) => {
    const item = items[idx];
    const prevItem = idx > 0 ? items[idx - 1] : null;
    const nextItem = idx < items.length - 1 ? items[idx + 1] : null;

    if (item.pageTitle) document.title = item.pageTitle;
    const canonical = document.querySelector('link[rel="canonical"]');
    if (canonical && item.url) {
      try { canonical.href = new URL(item.url, window.location.origin).href; } catch { /* ignore */ }
    }

    const titleEl = postEl && postEl.querySelector("h1.post-title");
    if (titleEl) {
      if (item.titleHtml) titleEl.innerHTML = item.titleHtml;
      else titleEl.textContent = item.title;
    }

    const metaRow = postEl && postEl.querySelector(".post-meta");
    syncSlot(metaRow, "time.post-date", "time", "post-date", (el) => metaRow.insertBefore(el, metaRow.firstChild), Boolean(item.date), (el) => {
      el.textContent = item.date;
      if (item.dateIso) el.setAttribute("datetime", item.dateIso);
      else el.removeAttribute("datetime");
    });
    syncSlot(metaRow, ".post-author", "span", "post-author", (el) => metaRow.appendChild(el), Boolean(item.author), (el) => {
      el.textContent = `— ${writtenBy} ${item.author}`;
    });

    const tags = Array.isArray(item.tags) ? item.tags : [];
    syncSlot(postEl, ".post-tags", "span", "post-tags", (el) => {
      if (metaRow && metaRow.parentNode === postEl) metaRow.insertAdjacentElement("afterend", el);
      else if (figureEl && figureEl.parentNode === postEl) postEl.insertBefore(el, figureEl);
      else postEl.appendChild(el);
    }, tags.length > 0, (el) => {
      el.textContent = "";
      tags.forEach((tag) => {
        const a = document.createElement("a");
        a.href = tag.url;
        a.textContent = `#${tag.name}`;
        el.append(a, document.createTextNode("\u00A0"));
      });
    });

    syncSlot(figureEl, "figcaption", "figcaption", "center", (el) => figureEl.appendChild(el), Boolean(item.caption), (el) => {
      el.innerHTML = item.caption;
    });

    syncSlot(postEl, ".post-content", "div", "post-content", (el) => {
      if (figureEl && figureEl.parentNode === postEl) figureEl.insertAdjacentElement("afterend", el);
      else if (paginationEl && paginationEl.parentNode === postEl) postEl.insertBefore(el, paginationEl);
      else postEl.appendChild(el);
    }, Boolean((item.contentHtml || "").trim()), (el) => {
      el.innerHTML = item.contentHtml;
    });

    if (paginationEl) paginationEl.hidden = !(prevItem || nextItem);
    const lostFocus = [
      syncArrow(prevArrowEl, "prev", prevItem),
      syncArrow(nextArrowEl, "next", nextItem),
      syncPagerButton(prevPagerEl, prevItem),
      syncPagerButton(nextPagerEl, nextItem),
    ].some(Boolean);
    if (lostFocus) focusPostArticle();
  };

  const createSlideElement = (item) => {
    const slide = document.createElement("div");
    slide.className = "photo-slide";

    const img = document.createElement("img");
    img.alt = item.alt || item.title || "";
    if (item.imgWidth > 0 && item.imgHeight > 0) {
      img.width = item.imgWidth;
      img.height = item.imgHeight;
    }
    img.setAttribute("fetchpriority", "high");
    img.decoding = "async";

    if (isPortrait) {
      img.className = "portrait-frame__full";
      img.style.objectPosition = item.coverPosition || "center 25%";
    }
    if (item.imgSrcset) {
      img.sizes = IMAGE_SIZES;
      img.srcset = item.imgSrcset;
    }
    img.src = item.imgSrc;

    slide.appendChild(img);
    return { slide, primaryImg: img };
  };

  const swapInstant = (newSlide) => {
    stageFrame.textContent = "";
    newSlide.className = "photo-slide is-current";
    stageFrame.appendChild(newSlide);
    if (!isPortrait) stageFrame.style.height = "";
  };

  const goTo = async (targetIndex, direction, options = {}) => {
    if (!items || !Number.isInteger(targetIndex) || targetIndex < 0 || targetIndex >= items.length || targetIndex === currentIndex) {
      return;
    }

    const item = items[targetIndex];
    if (!item || !item.imgSrc) {
      if (item && item.url) window.location.assign(item.url);
      return;
    }

    const dir = direction || (targetIndex > currentIndex ? 1 : -1);
    const myToken = ++navToken;
    currentIndex = targetIndex;

    if (!options.fromPopState && item.url) {
      updateHistory("pushState", { photoNavIndex: targetIndex, photoNavUrl: item.url }, item.url);
    }

    preloadNeighbors(targetIndex);
    if (options.scrollToTopIfScrolled && window.scrollY > 120) {
      window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "auto" : "smooth" });
    }

    const { slide: newSlide, primaryImg } = createSlideElement(item);
    await waitForImage(primaryImg, 140);
    if (myToken !== navToken) return;

    updateMetadata(targetIndex);
    if (activeTransition) activeTransition.finalize();

    if (prefersReducedMotion()) {
      swapInstant(newSlide);
      return;
    }

    const oldSlide = stageFrame.querySelector(".photo-slide.is-current") || stageFrame.querySelector(".photo-slide");
    if (!oldSlide) {
      newSlide.className = "photo-slide is-current";
      stageFrame.appendChild(newSlide);
      return;
    }

    let toHeight = 0;
    if (!isPortrait) {
      const fromHeight = stageFrame.getBoundingClientRect().height;
      if (fromHeight <= 0) {
        swapInstant(newSlide);
        return;
      }
      const targetWidth = stageFrame.clientWidth;
      const w = item.imgWidth > 0 ? item.imgWidth : primaryImg.naturalWidth;
      const h = item.imgHeight > 0 ? item.imgHeight : primaryImg.naturalHeight;
      if (w > 0 && h > 0 && targetWidth > 0) toHeight = Math.round((targetWidth * h) / w);
      stageFrame.style.height = `${Math.round(fromHeight)}px`;
    }

    oldSlide.classList.remove("is-current");
    oldSlide.classList.add("is-leaving");
    newSlide.className = `photo-slide is-entering ${dir > 0 ? "is-from-right" : "is-from-left"}`;
    stageFrame.appendChild(newSlide);

    // Commit initial offscreen transform and starting viewport height
    void newSlide.offsetWidth;

    newSlide.classList.remove("is-from-right", "is-from-left");
    oldSlide.classList.add(dir > 0 ? "is-to-left" : "is-to-right");
    if (!isPortrait && toHeight > 0) stageFrame.style.height = `${toHeight}px`;

    let finished = false;
    let fallbackTimer = null;

    const finalize = () => {
      if (finished) return;
      finished = true;
      if (fallbackTimer !== null) clearTimeout(fallbackTimer);
      newSlide.removeEventListener("transitionend", onTransitionEnd);
      Array.from(stageFrame.querySelectorAll(".photo-slide")).forEach((el) => {
        if (el !== newSlide) el.remove();
      });
      newSlide.className = "photo-slide is-current";
      if (!isPortrait) stageFrame.style.height = "";
      if (activeTransition && activeTransition.finalize === finalize) activeTransition = null;
    };

    const onTransitionEnd = (e) => {
      if (e.target === newSlide && e.propertyName === "transform") finalize();
    };

    newSlide.addEventListener("transitionend", onTransitionEnd);
    fallbackTimer = setTimeout(finalize, 380);
    activeTransition = { finalize };
  };

  const manifestPromise = hasSeriesMeta
    ? fetch(meta.manifestUrl, { credentials: "same-origin" })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => (Array.isArray(data) && currentIndex < data.length ? (items = data) : null))
        .catch(() => null)
    : Promise.resolve(null);

  const navigateBy = async (dir, fallbackUrl, options = {}) => {
    const list = await manifestPromise;
    if (!list) {
      if (fallbackUrl && !isFallbackNavigating) {
        isFallbackNavigating = true;
        window.location.assign(fallbackUrl);
      }
      return;
    }
    goTo(currentIndex + dir, dir, options);
  };

  window.addEventListener("pageshow", () => { isFallbackNavigating = false; });
  document.addEventListener("pointerdown", () => { if (typeof window.focus === "function") window.focus(); }, { passive: true });

  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const targetEl = e.target instanceof Element ? e.target : e.target && e.target.parentElement;
    if (!targetEl || typeof targetEl.closest !== "function") return;

    const arrowLink = targetEl.closest(".photo-nav--prev, .photo-nav--next");
    if (arrowLink && !arrowLink.hidden && arrowLink.href) {
      e.preventDefault();
      navigateBy(arrowLink.classList.contains("photo-nav--prev") ? -1 : 1, arrowLink.href);
      return;
    }

    const pagerLink = targetEl.closest(".pagination .button.previous a, .pagination .button.next a");
    const pagerBtn = pagerLink && pagerLink.closest(".button");
    if (pagerLink && pagerBtn && !pagerBtn.hidden && pagerLink.href) {
      e.preventDefault();
      navigateBy(pagerBtn.classList.contains("previous") ? -1 : 1, pagerLink.href, { scrollToTopIfScrolled: true });
    }
  });

  window.addEventListener("keydown", (e) => {
    if (shouldIgnoreKey(e)) return;
    const dir = getArrowDir(e);
    if (!dir) return;

    if (items) {
      const targetIndex = currentIndex + dir;
      if (targetIndex < 0 || targetIndex >= items.length) return;
      e.preventDefault();
      goTo(targetIndex, dir);
      return;
    }

    const link = dir < 0 ? prevArrowEl : nextArrowEl;
    if (link && !link.hidden && link.href) {
      e.preventDefault();
      navigateBy(dir, link.href);
    }
  }, true);

  window.addEventListener("popstate", async (e) => {
    const list = await manifestPromise;
    if (!list) return;
    let targetIndex = -1;
    if (e.state && Number.isInteger(e.state.photoNavIndex) && e.state.photoNavIndex >= 0 && e.state.photoNavIndex < list.length) {
      targetIndex = e.state.photoNavIndex;
    } else {
      const currentPath = normalizePath(window.location.pathname);
      targetIndex = list.findIndex((it) => normalizePath(it.url) === currentPath);
    }
    if (targetIndex >= 0 && targetIndex !== currentIndex) {
      goTo(targetIndex, targetIndex > currentIndex ? 1 : -1, { fromPopState: true });
    }
  });

  const scheduleInitialPreload = () => {
    const heroImg = stageFrame && stageFrame.querySelector("img");
    const run = () => preloadNeighbors(currentIndex, true);
    if (!heroImg || (heroImg.complete && heroImg.naturalWidth > 0)) {
      run();
      return;
    }
    let done = false;
    const timer = setTimeout(() => {
      if (!done) {
        done = true;
        heroImg.removeEventListener("load", finish);
        heroImg.removeEventListener("error", finish);
        run();
      }
    }, 2000);
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      heroImg.removeEventListener("load", finish);
      heroImg.removeEventListener("error", finish);
      run();
    };
    heroImg.addEventListener("load", finish, { once: true });
    heroImg.addEventListener("error", finish, { once: true });
  };

  if (hasSeriesMeta) {
    updateHistory("replaceState", { photoNavIndex: currentIndex, photoNavUrl: window.location.pathname }, window.location.href);
    manifestPromise.then((list) => {
      if (!list) return;
      updateHistory("replaceState", { photoNavIndex: currentIndex, photoNavUrl: list[currentIndex].url }, window.location.href);
      scheduleInitialPreload();
    });
  }
})();
