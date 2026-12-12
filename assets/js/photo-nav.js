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
  const postEl = document.querySelector("article.post");
  const figureEl = postEl && postEl.querySelector("figure.post-cover");
  const stageFrame = figureEl && figureEl.querySelector(isPortrait ? ".portrait-frame" : ".photo-viewport");
  const hasSeriesMeta = Boolean(
    meta && typeof meta.manifestUrl === "string" && meta.manifestUrl &&
    Number.isInteger(meta.currentIndex) && meta.currentIndex >= 0 &&
    postEl && figureEl && stageFrame
  );

  const heroSizes = (stageFrame && stageFrame.querySelector("img") && stageFrame.querySelector("img").getAttribute("sizes")) || "";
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
  const preloadedImages = new Map();
  const htmlCache = new Map();

  // Seed htmlCache with an offline snapshot of the initial document for instant Back navigation.
  if (hasSeriesMeta) {
    const initialDoc = document.implementation.createHTMLDocument(document.title);
    initialDoc.documentElement.replaceWith(document.documentElement.cloneNode(true));
    htmlCache.set(normalizePath(window.location.pathname), Promise.resolve(initialDoc));
  }

  const prefersReducedMotion = () => Boolean(reducedMotionQuery.matches);

  const focusPostArticle = () => {
    if (!postEl) return;
    if (!postEl.hasAttribute("tabindex")) postEl.setAttribute("tabindex", "-1");
    postEl.focus({ preventScroll: true });
  };

  const fetchPageDoc = (url) => {
    if (!url) return Promise.resolve(null);
    const key = normalizePath(url);
    if (htmlCache.has(key)) return htmlCache.get(key);
    const promise = fetch(url, { credentials: "same-origin" })
      .then((res) => (res.ok ? res.text() : null))
      .then((html) => (html ? new DOMParser().parseFromString(html, "text/html") : null))
      .catch(() => null);
    htmlCache.set(key, promise);
    promise.then((doc) => {
      if (!doc && htmlCache.get(key) === promise) htmlCache.delete(key);
    });
    return promise;
  };

  const preloadItem = (idx) => {
    if (!items || idx < 0 || idx >= items.length) return;
    const item = items[idx];
    if (item.url) fetchPageDoc(item.url);
    const key = item.imgSrcset || item.imgSrc;
    if (!key || preloadedImages.has(key)) return;
    const img = new Image();
    img.decoding = "async";
    if (item.imgSrcset) {
      if (heroSizes) img.sizes = heroSizes;
      img.srcset = item.imgSrcset;
    }
    if (item.imgSrc) img.src = item.imgSrc;
    preloadedImages.set(key, img);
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

  const NAV_FOCUS_SELECTORS = [
    ".photo-nav--prev",
    ".photo-nav--next",
    ".pagination .button.previous a",
    ".pagination .button.next a",
  ];

  const getFocusedNavSelector = () => {
    const active = document.activeElement;
    if (!active || !postEl || !postEl.contains(active)) return null;
    for (const sel of NAV_FOCUS_SELECTORS) {
      if (active.matches(sel)) return sel;
    }
    return null;
  };

  const syncDocumentFromFetched = (doc, fetchedArticle, fetchedFigure, itemUrl) => {
    const focusedSel = getFocusedNavSelector();

    if (doc.title) document.title = doc.title;
    const canonical = document.querySelector('link[rel="canonical"]');
    const fetchedCanonical = doc.querySelector('link[rel="canonical"]');
    if (canonical) {
      if (fetchedCanonical && fetchedCanonical.href) {
        canonical.href = fetchedCanonical.href;
      } else if (itemUrl) {
        try { canonical.href = new URL(itemUrl, window.location.origin).href; } catch { /* ignore */ }
      }
    }

    // Replace siblings before <figure class="post-cover"> (back link, title, meta, tags).
    while (postEl.firstElementChild && postEl.firstElementChild !== figureEl) {
      postEl.firstElementChild.remove();
    }
    const beforeFrag = document.createDocumentFragment();
    for (let el = fetchedArticle.firstElementChild; el && el !== fetchedFigure; el = el.nextElementSibling) {
      if (el.tagName !== "SCRIPT") beforeFrag.appendChild(document.importNode(el, true));
    }
    postEl.insertBefore(beforeFrag, figureEl);

    // Replace prev/next stage arrows and optional <figcaption> while keeping stageFrame mounted.
    for (const sideSel of [".photo-stage__side--prev", ".photo-stage__side--next"]) {
      const curSide = figureEl.querySelector(sideSel);
      const nextSide = fetchedFigure.querySelector(sideSel);
      if (curSide && nextSide) {
        curSide.replaceChildren(...Array.from(nextSide.children, (c) => document.importNode(c, true)));
      }
    }
    const curCaption = figureEl.querySelector("figcaption");
    if (curCaption) curCaption.remove();
    const nextCaption = fetchedFigure.querySelector("figcaption");
    if (nextCaption) figureEl.appendChild(document.importNode(nextCaption, true));

    // Replace siblings after <figure class="post-cover"> (post-content, pagination), keeping #photo-series-meta.
    let sibling = figureEl.nextElementSibling;
    while (sibling) {
      const next = sibling.nextElementSibling;
      if (sibling.id !== "photo-series-meta") sibling.remove();
      sibling = next;
    }
    const afterFrag = document.createDocumentFragment();
    for (let el = fetchedFigure.nextElementSibling; el; el = el.nextElementSibling) {
      if (el.tagName !== "SCRIPT") afterFrag.appendChild(document.importNode(el, true));
    }
    const metaEl = document.getElementById("photo-series-meta");
    if (metaEl && metaEl.parentNode === postEl) postEl.insertBefore(afterFrag, metaEl);
    else postEl.appendChild(afterFrag);

    if (focusedSel) {
      const nextFocused = postEl.querySelector(focusedSel);
      if (nextFocused && !nextFocused.hidden && !nextFocused.closest("[hidden]")) {
        nextFocused.focus({ preventScroll: true });
      } else {
        focusPostArticle();
      }
    }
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
    if (!item || !item.url) return;

    const dir = direction || (targetIndex > currentIndex ? 1 : -1);
    const myToken = ++navToken;

    const doc = await fetchPageDoc(item.url);
    if (myToken !== navToken) return;

    const fetchedArticle = doc && doc.querySelector("article.post");
    const fetchedFigure = fetchedArticle && fetchedArticle.querySelector("figure.post-cover");
    const fetchedSlide = fetchedFigure && fetchedFigure.querySelector(".photo-slide");
    if (!doc || !fetchedArticle || !fetchedFigure || !fetchedSlide) {
      window.location.assign(item.url);
      return;
    }

    currentIndex = targetIndex;

    if (!options.fromPopState) {
      updateHistory("pushState", { photoNavIndex: targetIndex, photoNavUrl: item.url }, item.url);
    }

    preloadNeighbors(targetIndex);
    if (options.scrollToTopIfScrolled && window.scrollY > 120) {
      window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "auto" : "smooth" });
    }

    const newSlide = document.importNode(fetchedSlide, true);
    const primaryImg = newSlide.querySelector("img");
    await waitForImage(primaryImg, 140);
    if (myToken !== navToken) return;

    syncDocumentFromFetched(doc, fetchedArticle, fetchedFigure, item.url);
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
      const w = item.imgWidth > 0 ? item.imgWidth : (primaryImg ? primaryImg.naturalWidth : 0);
      const h = item.imgHeight > 0 ? item.imgHeight : (primaryImg ? primaryImg.naturalHeight : 0);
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

    const link = document.querySelector(dir < 0 ? ".photo-nav--prev" : ".photo-nav--next");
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
