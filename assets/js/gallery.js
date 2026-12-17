(() => {
  /* 1. Instant zero-network in-DOM Landscape / Portrait tab switcher */
  const tabBar = document.querySelector(".section-tabs__inner");
  const panelsWrap = document.querySelector("[data-tab-panels]");
  let onTabActivated = null;

  const stripTrailingSlash = (p) => (p.length > 1 ? p.replace(/\/+$/, "") : p);

  if (tabBar && panelsWrap) {
    const buttons = Array.from(tabBar.querySelectorAll("button.section-tabs__tab"));
    const panels = {
      landscape: panelsWrap.querySelector('[data-panel="landscape"]'),
      portrait: panelsWrap.querySelector('[data-panel="portrait"]'),
    };

    if (buttons.length >= 2 && panels.landscape && panels.portrait) {
      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
      const isEmbedded = (() => {
        try {
          return window.self !== window.top;
        } catch {
          return true;
        }
      })();

      let activeTab = tabBar.dataset.active || "landscape";
      let animSeq = 0;

      const TAB_STORAGE_KEY = "preferredTab";
      const readStoredTab = () => {
        try {
          const val = window.localStorage && window.localStorage.getItem(TAB_STORAGE_KEY);
          return val === "landscape" || val === "portrait" ? val : null;
        } catch {
          return null;
        }
      };
      const writeStoredTab = (tab) => {
        try {
          window.localStorage && window.localStorage.setItem(TAB_STORAGE_KEY, tab);
        } catch {}
      };

      const hasPortraitHive = () => Boolean(panels.portrait.querySelector("[data-hive-viewport]"));

      const clearClasses = () => {
        panelsWrap.classList.remove(
          "is-leaving-left",
          "is-leaving-right",
          "is-entering-from-right",
          "is-entering-from-left",
          "is-entering-active"
        );
      };

      const syncTabUI = (target) => {
        tabBar.dataset.active = target;
        buttons.forEach((btn) => {
          const active = btn.dataset.tab === target;
          btn.classList.toggle("is-active", active);
          btn.setAttribute("aria-selected", active ? "true" : "false");
          btn.tabIndex = active ? 0 : -1;
        });
      };

      const applyPanelVisibility = (target) => {
        const isPortrait = target === "portrait";
        document.body.classList.toggle("is-portrait-mode", isPortrait && hasPortraitHive());
        panels.landscape.hidden = isPortrait;
        panels.portrait.hidden = !isPortrait;
        const title = isPortrait ? tabBar.dataset.portraitTitle : tabBar.dataset.landscapeTitle;
        if (title) document.title = title;
        if (typeof onTabActivated === "function") onTabActivated(target);
      };

      const switchTab = (target, { updateHistory = true, persist = true } = {}) => {
        if (target !== "landscape" && target !== "portrait") return;
        if (persist) writeStoredTab(target);

        if (target === activeTab) {
          if (updateHistory && window.scrollY > 0) {
            window.scrollTo({ top: 0, behavior: reducedMotion.matches ? "auto" : "smooth" });
          }
          return;
        }

        const seq = ++animSeq;
        const movingRight = activeTab === "landscape" && target === "portrait";
        activeTab = target;
        syncTabUI(target);

        if (updateHistory && !isEmbedded) {
          const nextUrl = target === "portrait" ? tabBar.dataset.portraitUrl : tabBar.dataset.landscapeUrl;
          if (nextUrl) {
            try {
              window.history.pushState({ tab: target }, "", nextUrl);
            } catch {}
          }
        }

        clearClasses();

        if (reducedMotion.matches) {
          applyPanelVisibility(target);
          if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: "auto" });
          return;
        }

        panelsWrap.classList.add(movingRight ? "is-leaving-left" : "is-leaving-right");

        window.setTimeout(() => {
          if (seq !== animSeq) return;
          applyPanelVisibility(target);
          if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: "auto" });

          clearClasses();
          panelsWrap.classList.add(movingRight ? "is-entering-from-right" : "is-entering-from-left");
          void panelsWrap.offsetWidth;
          panelsWrap.classList.remove("is-entering-from-right", "is-entering-from-left");
          panelsWrap.classList.add("is-entering-active");

          window.setTimeout(() => {
            if (seq === animSeq) clearClasses();
          }, 290);
        }, 150);
      };

      /* Restore last selected tab immediately when landing on the website root */
      const savedTab = readStoredTab();
      const homeNorm = stripTrailingSlash(tabBar.dataset.landscapeUrl || "/");
      const currentNorm = stripTrailingSlash(window.location.pathname);
      if (savedTab === "portrait" && activeTab === "landscape" && currentNorm === homeNorm) {
        const slider = tabBar.querySelector(".section-tabs__slider");
        if (slider) slider.style.transition = "none";
        activeTab = "portrait";
        syncTabUI("portrait");
        applyPanelVisibility("portrait");
        if (slider) {
          void slider.offsetWidth;
          slider.style.transition = "";
        }
        if (!isEmbedded && tabBar.dataset.portraitUrl) {
          try {
            window.history.replaceState({ tab: "portrait" }, "", tabBar.dataset.portraitUrl);
          } catch {}
        }
      } else if (!isEmbedded) {
        try {
          window.history.replaceState({ tab: activeTab }, "", window.location.pathname + window.location.search + window.location.hash);
        } catch {}
      }

      buttons.forEach((btn, idx) => {
        btn.addEventListener("click", () => {
          switchTab(btn.dataset.tab, { updateHistory: true, persist: true });
        });
        btn.addEventListener("keydown", (e) => {
          if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
            e.preventDefault();
            const nextIdx = (idx + (e.key === "ArrowRight" ? 1 : buttons.length - 1)) % buttons.length;
            buttons[nextIdx].focus();
            switchTab(buttons[nextIdx].dataset.tab, { updateHistory: true, persist: true });
          }
        });
      });

      if (!isEmbedded) {
        window.addEventListener("popstate", (event) => {
          const fromState = event.state && event.state.tab;
          const portraitNorm = stripTrailingSlash(tabBar.dataset.portraitUrl || "/portraits");
          const pathNorm = stripTrailingSlash(window.location.pathname);
          const detected = fromState || (pathNorm === portraitNorm || pathNorm.startsWith(portraitNorm + "/") ? "portrait" : "landscape");
          switchTab(detected, { updateHistory: false, persist: true });
        });
      }
    }
  }

  /* 2. Full-viewport 2D natural-beehive honeycomb gallery
        - Newest portrait at center (0, 0); older portraits radiate outward in an organic beehive contour
        - Draggable in ALL 2D directions (mouse, touch, 2D wheel, 4-way arrow keys)
        - Bounded smoothly at the outer perimeter of the last photos
        - 2D viewport virtualization: mounts only visible + buffered hexes, frees trailing hexes
        - Updates top-left Year indicator live as you explore outward from the center */
  const initCircularHive = () => {
    const section = document.querySelector(".portraits-page--hive");
    if (!section) return;
    const viewport = section.querySelector("[data-hive-viewport]");
    const track = section.querySelector("[data-hive-track]");
    const manifestEl = section.querySelector("[data-hive-manifest]");
    const yearEl = section.querySelector("[data-hive-year]");
    const recenterBtn = section.querySelector("[data-hive-recenter]");
    if (!viewport || !track || !manifestEl) return;

    let items = [];
    try {
      items = JSON.parse(manifestEl.textContent || "[]");
    } catch {
      return;
    }
    const total = items.length;
    if (total === 0) return;

    const SQRT3_2 = 0.8660254;
    const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const HEX_DIRS = [
      [1, 0],
      [0, 1],
      [-1, 1],
      [-1, 0],
      [0, -1],
      [1, -1],
    ];

    const generateHiveUnitCoords = (count) => {
      if (count <= 1) return [{ ux: 0, uy: 0, ur: 0, metric: 0, ang: 0 }];
      const approxRings = Math.ceil(Math.sqrt(count / 2.6)) + 3;
      const candidates = [{ ux: 0, uy: 0, ur: 0, metric: 0, ang: 0 }];

      for (let k = 1; k <= approxRings; k++) {
        let q = 0;
        let r = -k;
        for (let dir = 0; dir < 6; dir++) {
          const dq = HEX_DIRS[dir][0];
          const dr = HEX_DIRS[dir][1];
          for (let s = 0; s < k; s++) {
            const ux = q + 0.5 * r;
            const uy = SQRT3_2 * r;
            const euclid = Math.hypot(ux, uy);
            const hexNorm = Math.max(Math.abs(ux), Math.abs(ux) * 0.5 + Math.abs(uy) * SQRT3_2);
            let ang = Math.atan2(ux, -uy);
            if (ang < 0) ang += Math.PI * 2;
            const organic = euclid > 2.2
              ? 1 + 0.032 * Math.sin(ang * 3 + 0.6) + 0.02 * Math.cos(ang * 6 - 0.4)
              : 1;
            const hiveMetric = (hexNorm * 0.58 + euclid * 0.42) * organic;
            candidates.push({ ux, uy, ur: euclid, metric: hiveMetric, ang });
            q += dq;
            r += dr;
          }
        }
      }

      candidates.sort((a, b) => {
        const dm = (a.metric || 0) - (b.metric || 0);
        if (Math.abs(dm) > 1e-4) return dm;
        return a.ang - b.ang;
      });

      return candidates.slice(0, count);
    };

    const unitCoords = generateHiveUnitCoords(total);

    let hexW = 176;
    let hexH = hexW * 1.1547005;
    let hexGap = 10;
    let hoverW = 234;
    let hoverH = 416;
    let step = hexW + hexGap;
    let vpWidth = 0;
    let vpHeight = 0;
    let worldCoords = [];
    let hiveRadius = 0;
    let maxCamX = 0;
    let maxCamY = 0;

    let camX = 0;
    let camY = 0;
    let vx = 0;
    let vy = 0;
    let rafId = 0;
    let lastShownYear = "";
    let hasExpandedPad = false;
    const mounted = new Map(); /* itemIndex -> HTMLElement */
    const noHoverQuery = window.matchMedia("(hover: none)");
    let expandedIdx = null;
    let lastPointerType = "";

    const upgradeHexImage = (el, idx) => {
      const item = items[idx];
      if (!el || !item || !item.l || item.l === item.i) return;
      const img = el.querySelector(".hex-shape img");
      if (!img || img.dataset.upgraded === "1" || img.dataset.upgraded === "loading") return;
      img.dataset.upgraded = "loading";
      const hi = new Image();
      hi.decoding = "async";
      const apply = () => {
        if (!img.isConnected) {
          delete img.dataset.upgraded;
          return;
        }
        img.dataset.upgraded = "1";
        img.src = item.l;
        if (hi.naturalWidth > 0 && hi.naturalHeight > 0) {
          img.width = hi.naturalWidth;
          img.height = hi.naturalHeight;
        }
      };
      const reset = () => {
        if (img.dataset.upgraded === "loading") {
          delete img.dataset.upgraded;
        }
      };
      hi.src = item.l;
      if (typeof hi.decode === "function") {
        hi.decode().then(apply, () => {
          if (hi.complete && hi.naturalWidth > 0) apply();
          else reset();
        });
      } else {
        hi.addEventListener("load", apply, { once: true });
        hi.addEventListener("error", reset, { once: true });
      }
    };

    const isTouchTap = () =>
      lastPointerType === "touch" ||
      lastPointerType === "pen" ||
      noHoverQuery.matches;

    const closingTimers = new WeakMap();

    const clearClosing = (el) => {
      if (!el) return;
      const prev = closingTimers.get(el);
      if (prev) {
        window.clearTimeout(prev);
        closingTimers.delete(el);
      }
      el.classList.remove("is-closing");
    };

    const markClosing = (el) => {
      if (!el || reducedMotionQuery.matches) return;
      clearClosing(el);
      el.classList.add("is-closing");
      const tid = window.setTimeout(() => {
        el.classList.remove("is-closing");
        closingTimers.delete(el);
      }, 400);
      closingTimers.set(el, tid);
    };

    const collapseExpanded = () => {
      if (expandedIdx === null) return;
      const el = mounted.get(expandedIdx);
      if (el) {
        el.classList.remove("is-expanded");
        markClosing(el);
        if (el === document.activeElement) el.blur();
      }
      expandedIdx = null;
      viewport.classList.remove("has-expanded");
    };

    const expandHex = (el, idx) => {
      if (expandedIdx !== null && expandedIdx !== idx) {
        collapseExpanded();
      }
      clearClosing(el);
      upgradeHexImage(el, idx);
      updateHoverNudge(el, idx);
      el.classList.add("is-expanded");
      expandedIdx = idx;
      viewport.classList.add("has-expanded");
    };

    const readMetrics = () => {
      const nextVpW = viewport.clientWidth;
      const nextVpH = viewport.clientHeight;
      if (nextVpW <= 0 || nextVpH <= 0) return false;

      const style = window.getComputedStyle(section);
      const parsedW = parseFloat(style.getPropertyValue("--hex-w")) || 176;
      const parsedGap = parseFloat(style.getPropertyValue("--hex-gap")) || 10;
      let computedHoverH;
      if (window.innerWidth <= 600) {
        const maxMobileH = Math.max(180, nextVpH - 104);
        const maxMobileW = Math.max(180, Math.min(nextVpW - 32, nextVpW * 0.74));
        computedHoverH = Math.min(540, maxMobileH, maxMobileW / 0.5625);
      } else {
        const maxWebH = Math.max(180, nextVpH - 104);
        const baseHoverH = window.innerWidth <= 1120 ? 540 : 600;
        computedHoverH = Math.min(baseHoverH, maxWebH);
      }
      const computedHoverW = computedHoverH * 0.5625;
      const nextStep = parsedW + parsedGap;

      const stepChanged = worldCoords.length === 0 || Math.abs(nextStep - step) > 0.5;

      vpWidth = nextVpW;
      vpHeight = nextVpH;
      hexW = parsedW;
      hexH = hexW * 1.1547005;
      hexGap = parsedGap;
      hoverH = computedHoverH;
      hoverW = computedHoverW;
      step = nextStep;

      if (stepChanged) {
        worldCoords = unitCoords.map((c) => ({
          x: c.ux * step,
          y: c.uy * step,
          r: c.ur * step,
        }));
      }

      let outerR = 0;
      for (let i = 0; i < worldCoords.length; i++) {
        if (worldCoords[i].r > outerR) outerR = worldCoords[i].r;
      }
      hiveRadius = outerR + hexH * 0.5 + 48;
      maxCamX = Math.max(0, hiveRadius - vpWidth * 0.34);
      maxCamY = Math.max(0, hiveRadius - vpHeight * 0.34);
      viewport.dataset.hiveRadius = String(Math.round(hiveRadius));
      viewport.classList.toggle("is-static", maxCamX <= 0 && maxCamY <= 0);

      return stepChanged;
    };

    const clampCamera = (x, y) => {
      if (maxCamX <= 0 && maxCamY <= 0) return [0, 0];
      if (maxCamX <= 0) return [0, Math.max(-maxCamY, Math.min(maxCamY, y))];
      if (maxCamY <= 0) return [Math.max(-maxCamX, Math.min(maxCamX, x)), 0];
      const nx = x / maxCamX;
      const ny = y / maxCamY;
      const mag = Math.hypot(nx, ny);
      if (mag > 1) {
        return [(nx / mag) * maxCamX, (ny / mag) * maxCamY];
      }
      return [x, y];
    };

    const updateHoverNudge = (el, idx) => {
      const wc = worldCoords[idx];
      if (!wc) return;
      const screenX = vpWidth * 0.5 + (wc.x - camX);
      const screenY = vpHeight * 0.5 + (wc.y - camY);
      const margin = 12;
      const topMargin = window.innerWidth <= 684 ? 68 : 74;
      let nudgeX = 0;
      let nudgeY = 0;

      if (screenX - hoverW * 0.5 < margin) {
        nudgeX = Math.ceil(margin - (screenX - hoverW * 0.5));
      } else if (screenX + hoverW * 0.5 > vpWidth - margin) {
        nudgeX = Math.floor((vpWidth - margin) - (screenX + hoverW * 0.5));
      }

      if (screenY - hoverH * 0.5 < topMargin) {
        nudgeY = Math.ceil(topMargin - (screenY - hoverH * 0.5));
      } else if (screenY + hoverH * 0.5 > vpHeight - margin) {
        nudgeY = Math.floor((vpHeight - margin) - (screenY + hoverH * 0.5));
      }

      el.style.setProperty("--hover-nudge-x", `${nudgeX}px`);
      el.style.setProperty("--hover-nudge-y", `${nudgeY}px`);
    };

    const createHexNode = (idx) => {
      const item = items[idx];
      const wc = worldCoords[idx];

      const a = document.createElement("a");
      a.className = "hex-item";
      a.href = item.u;
      a.setAttribute("aria-label", item.d ? `${item.t} — ${item.d}` : item.t);
      a.draggable = false;
      a.dataset.index = String(idx);
      a.style.left = `${wc.x}px`;
      a.style.top = `${wc.y}px`;

      a.addEventListener("pointerenter", () => {
        clearClosing(a);
        upgradeHexImage(a, idx);
        updateHoverNudge(a, idx);
      });
      a.addEventListener("pointerleave", (e) => {
        if (e.pointerType === "mouse" && !viewport.classList.contains("is-dragging") && !viewport.classList.contains("is-panning")) {
          markClosing(a);
        }
      });
      a.addEventListener("focus", () => {
        clearClosing(a);
        upgradeHexImage(a, idx);
        updateHoverNudge(a, idx);
      });
      a.addEventListener("blur", () => {
        markClosing(a);
      });

      const border = document.createElement("div");
      border.className = "hex-border";

      const shape = document.createElement("div");
      shape.className = "hex-shape";

      if (item.i) {
        const img = document.createElement("img");
        img.alt = "";
        if (item.w && item.h) {
          img.width = item.w;
          img.height = item.h;
        }
        img.loading = "eager";
        img.decoding = "async";
        img.fetchPriority = idx === 0 ? "high" : idx < 7 ? "auto" : "low";
        img.draggable = false;
        img.style.objectPosition = item.p || "center 25%";
        img.src = item.i;
        shape.appendChild(img);
      }

      const caption = document.createElement("div");
      caption.className = "hex-caption";

      const titleEl = document.createElement("span");
      titleEl.className = "hex-caption__title";
      titleEl.textContent = item.t;
      caption.appendChild(titleEl);

      if (item.d) {
        const dateEl = document.createElement("time");
        dateEl.className = "hex-caption__date";
        dateEl.textContent = item.d;
        caption.appendChild(dateEl);
      }

      shape.appendChild(caption);
      border.appendChild(shape);
      a.appendChild(border);
      return a;
    };

    const repositionMounted = () => {
      mounted.forEach((el, idx) => {
        const wc = worldCoords[idx];
        el.style.left = `${wc.x}px`;
        el.style.top = `${wc.y}px`;
      });
    };

    const syncVirtualWindow = () => {
      if (vpWidth <= 0 || vpHeight <= 0 || worldCoords.length === 0) return;

      const padX = hasExpandedPad ? step * 1.4 : hexW * 0.5 + 2;
      const padY = hasExpandedPad ? step * 1.4 : hexH * 0.5 + 2;
      const unmountPad = step * 2.2;

      const minMountX = camX - vpWidth * 0.5 - padX;
      const maxMountX = camX + vpWidth * 0.5 + padX;
      const minMountY = camY - vpHeight * 0.5 - padY;
      const maxMountY = camY + vpHeight * 0.5 + padY;

      const minKeepX = camX - vpWidth * 0.5 - unmountPad;
      const maxKeepX = camX + vpWidth * 0.5 + unmountPad;
      const minKeepY = camY - vpHeight * 0.5 - unmountPad;
      const maxKeepY = camY + vpHeight * 0.5 + unmountPad;

      /* Free trailing hexagons outside hysteresis margin, preserving keyboard focus safely */
      mounted.forEach((el, idx) => {
        const wc = worldCoords[idx];
        if (wc.x < minKeepX || wc.x > maxKeepX || wc.y < minKeepY || wc.y > maxKeepY) {
          clearClosing(el);
          if (idx === expandedIdx) {
            expandedIdx = null;
            viewport.classList.remove("has-expanded");
          }
          if (el === document.activeElement) {
            viewport.focus({ preventScroll: true });
          }
          el.remove();
          mounted.delete(idx);
        }
      });

      const frag = document.createDocumentFragment();
      let closestIdx = 0;
      let closestDistSq = Infinity;

      /* Natural beehive silhouette radii inside viewport (kept <= half-width on narrow phones) */
      const rx = Math.max(hexW * 0.85, vpWidth * 0.5 - hexW * 0.36);
      const ry = Math.max(hexH * 0.85, vpHeight * 0.5 - hexH * 0.38);
      const fadeStart = 0.60;
      const fadeEnd = 1.06;
      const minOpacity = 0.22;
      const minScale = 0.88;

      for (let i = 0; i < total; i++) {
        const wc = worldCoords[i];
        if (wc.x >= minMountX && wc.x <= maxMountX && wc.y >= minMountY && wc.y <= maxMountY) {
          let node = mounted.get(i);
          if (!node) {
            node = createHexNode(i);
            mounted.set(i, node);
            frag.appendChild(node);
          }
          const dx = wc.x - camX;
          const dy = wc.y - camY;
          const dSq = dx * dx + dy * dy;
          if (dSq < closestDistSq) {
            closestDistSq = dSq;
            closestIdx = i;
          }

          const nx = dx / rx;
          const ny = dy / ry;
          const widthProfile = Math.max(0.76, 1 - 0.08 * ny * ny - 0.03 * ny);
          const adjX = nx / widthProfile;
          const euclid = Math.hypot(adjX, ny);
          const hexNorm = Math.max(Math.abs(adjX) * 0.94, Math.abs(adjX) * 0.48 + Math.abs(ny) * 0.88);
          const ang = Math.atan2(ny, adjX);
          const organicWave = 1 + 0.022 * Math.sin(ang * 5 + 0.5) + 0.015 * Math.cos(ang * 3 - 0.4);
          const d = (hexNorm * 0.56 + euclid * 0.44) * organicWave;

          let op = 1;
          let sc = 1;
          if (d >= fadeEnd) {
            op = minOpacity;
            sc = minScale;
          } else if (d > fadeStart) {
            const t = (d - fadeStart) / (fadeEnd - fadeStart);
            const smooth = t * t * (3 - 2 * t);
            op = 1 - (1 - minOpacity) * smooth;
            sc = 1 - (1 - minScale) * smooth;
          }

          const opStr = op.toFixed(3);
          const scStr = sc.toFixed(3);
          if (node.dataset.op !== opStr) {
            node.dataset.op = opStr;
            node.style.setProperty("--hive-opacity", opStr);
          }
          if (node.dataset.sc !== scStr) {
            node.dataset.sc = scStr;
            node.style.setProperty("--hive-scale", scStr);
          }
          const offscreen =
            Math.abs(dx) > vpWidth * 0.5 + hexW * 0.5 ||
            Math.abs(dy) > vpHeight * 0.5 + hexH * 0.5;
          node.classList.toggle("is-faded-out", offscreen);
          node.tabIndex = offscreen ? -1 : 0;
        }
      }

      if (frag.childNodes.length > 0) {
        track.appendChild(frag);
      }

      viewport.dataset.mountedCount = String(mounted.size);
      viewport.dataset.centerIndex = String(closestIdx);
      viewport.dataset.cam = `${Math.round(camX)},${Math.round(camY)}`;

      if (yearEl && closestDistSq < Infinity) {
        const yr = items[closestIdx] && items[closestIdx].y ? items[closestIdx].y : "";
        if (yr !== lastShownYear) {
          lastShownYear = yr;
          if (yr) {
            yearEl.textContent = yr;
            yearEl.hidden = false;
          } else {
            yearEl.hidden = true;
          }
        }
      }

      if (recenterBtn) {
        recenterBtn.hidden = Math.hypot(camX, camY) < step * 1.4;
      }
    };

    const render = () => {
      const clamped = clampCamera(camX, camY);
      camX = clamped[0];
      camY = clamped[1];
      track.style.transform = `translate3d(${-camX}px, ${-camY}px, 0)`;
      syncVirtualWindow();
    };

    let panClearTimer = 0;

    const refreshActiveHoverNudge = () => {
      const hovered = track.querySelector(".hex-item:hover");
      if (hovered) {
        const idx = Number(hovered.dataset.index);
        if (Number.isFinite(idx)) updateHoverNudge(hovered, idx);
      }
    };

    const markPanning = (active) => {
      if (panClearTimer) {
        window.clearTimeout(panClearTimer);
        panClearTimer = 0;
      }
      if (active) {
        viewport.classList.add("is-panning");
      } else {
        panClearTimer = window.setTimeout(() => {
          viewport.classList.remove("is-panning");
          panClearTimer = 0;
          refreshActiveHoverNudge();
        }, 120);
      }
    };

    const stopMotion = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      vx = 0;
      vy = 0;
      markPanning(false);
    };

    const startMomentum = () => {
      if (reducedMotionQuery.matches) {
        vx = 0;
        vy = 0;
        markPanning(false);
        return;
      }
      if (rafId) window.cancelAnimationFrame(rafId);
      markPanning(true);
      const stepFrame = () => {
        if (Math.hypot(vx, vy) < 0.25) {
          vx = 0;
          vy = 0;
          rafId = 0;
          markPanning(false);
          return;
        }
        const prevX = camX;
        const prevY = camY;
        const clamped = clampCamera(camX + vx, camY + vy);
        camX = clamped[0];
        camY = clamped[1];
        if (Math.abs(camX - prevX) < 0.05 && Math.abs(camY - prevY) < 0.05) {
          vx = 0;
          vy = 0;
          render();
          rafId = 0;
          markPanning(false);
          return;
        }
        vx *= 0.92;
        vy *= 0.92;
        render();
        rafId = window.requestAnimationFrame(stepFrame);
      };
      rafId = window.requestAnimationFrame(stepFrame);
    };

    const animateToCenter = () => {
      collapseExpanded();
      stopMotion();
      if (reducedMotionQuery.matches) {
        camX = 0;
        camY = 0;
        render();
        return;
      }
      markPanning(true);
      const startX = camX;
      const startY = camY;
      const startTime = performance.now();
      const duration = 520;
      const tick = (now) => {
        const t = Math.max(0, Math.min(1, (now - startTime) / duration));
        const ease = 1 - Math.pow(1 - t, 3);
        camX = startX * (1 - ease);
        camY = startY * (1 - ease);
        render();
        if (t < 1) {
          rafId = window.requestAnimationFrame(tick);
        } else {
          rafId = 0;
          markPanning(false);
        }
      };
      rafId = window.requestAnimationFrame(tick);
    };

    if (recenterBtn) {
      recenterBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        animateToCenter();
      });
    }

    /* Prevent native anchor drag-and-drop (especially in Firefox) */
    viewport.addEventListener("dragstart", (e) => e.preventDefault());

    /* Omnidirectional 2D drag-to-pan with multi-touch and window-release safety */
    let pointerDown = false;
    let isDragging = false;
    let activePointerId = null;
    let startClientX = 0;
    let startClientY = 0;
    let lastClientX = 0;
    let lastClientY = 0;
    let lastTime = 0;
    let suppressClickUntil = 0;

    const clampVel = (v) => Math.max(-55, Math.min(55, v));

    const endDrag = (e) => {
      if (!pointerDown || (e && e.pointerId !== activePointerId)) return;
      const pointerId = activePointerId;
      pointerDown = false;
      activePointerId = null;
      if (isDragging) {
        isDragging = false;
        viewport.classList.remove("is-dragging");
        suppressClickUntil = performance.now() + 280;
        try {
          if (pointerId !== null && viewport.hasPointerCapture(pointerId)) {
            viewport.releasePointerCapture(pointerId);
          }
        } catch {}
        if (performance.now() - lastTime > 80) {
          vx = 0;
          vy = 0;
        }
        if (Math.hypot(vx, vy) >= 0.5) {
          startMomentum();
        } else {
          markPanning(false);
        }
      }
    };

    viewport.addEventListener("pointerdown", (e) => {
      lastPointerType = e.pointerType || "";
      if (expandedIdx !== null && !e.target.closest(".hex-item") && !e.target.closest(".hive-recenter")) {
        collapseExpanded();
      }
      if (pointerDown) return;
      if (maxCamX <= 0 && maxCamY <= 0) return;
      if (e.target.closest(".hive-recenter")) return;
      if (e.button !== 0 && e.pointerType === "mouse") return;
      stopMotion();
      pointerDown = true;
      isDragging = false;
      activePointerId = e.pointerId;
      startClientX = e.clientX;
      startClientY = e.clientY;
      lastClientX = e.clientX;
      lastClientY = e.clientY;
      lastTime = performance.now();
    });

    viewport.addEventListener("pointermove", (e) => {
      if (!pointerDown || e.pointerId !== activePointerId) return;
      if (e.pointerType === "mouse" && (e.buttons & 1) === 0) {
        endDrag(e);
        return;
      }
      const dist = Math.hypot(e.clientX - startClientX, e.clientY - startClientY);
      if (!isDragging && dist > 3) {
        isDragging = true;
        hasExpandedPad = true;
        collapseExpanded();
        viewport.classList.add("is-dragging");
        if (document.activeElement && document.activeElement.classList && document.activeElement.classList.contains("hex-item")) {
          document.activeElement.blur();
        }
        try {
          viewport.setPointerCapture(e.pointerId);
        } catch {}
      }
      if (!isDragging) return;

      const now = performance.now();
      const dt = Math.max(4, now - lastTime);
      const dx = e.clientX - lastClientX;
      const dy = e.clientY - lastClientY;

      const clamped = clampCamera(camX - dx, camY - dy);
      vx = clampVel(((clamped[0] - camX) / dt) * 16);
      vy = clampVel(((clamped[1] - camY) / dt) * 16);
      camX = clamped[0];
      camY = clamped[1];

      lastClientX = e.clientX;
      lastClientY = e.clientY;
      lastTime = now;
      render();
    });

    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", endDrag);

    document.addEventListener("pointerdown", (e) => {
      if (expandedIdx !== null && !viewport.contains(e.target)) {
        collapseExpanded();
      }
    });

    viewport.addEventListener(
      "click",
      (e) => {
        if (performance.now() < suppressClickUntil) {
          suppressClickUntil = 0;
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        if (e.target.closest(".hive-recenter")) return;

        const hex = e.target.closest(".hex-item");
        if (expandedIdx !== null) {
          if (hex && Number(hex.dataset.index) === expandedIdx) {
            return;
          }
          e.preventDefault();
          e.stopPropagation();
          collapseExpanded();
          return;
        }

        if (isTouchTap() && hex && !hex.classList.contains("is-faded-out")) {
          const idx = Number(hex.dataset.index);
          if (Number.isFinite(idx)) {
            e.preventDefault();
            e.stopPropagation();
            expandHex(hex, idx);
          }
        }
      },
      true
    );

    /* 2D trackpad / mouse wheel panning (respects pinch-zoom & Firefox deltaMode) */
    viewport.addEventListener(
      "wheel",
      (e) => {
        if (e.ctrlKey || e.metaKey) return;
        if (maxCamX <= 0 && maxCamY <= 0) return;
        const unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? Math.max(200, vpHeight * 0.8) : 1;
        const dx = e.deltaX * unit;
        const dy = e.deltaY * unit;
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
        e.preventDefault();
        hasExpandedPad = true;
        collapseExpanded();
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
          vx = 0;
          vy = 0;
        }
        markPanning(true);
        const clamped = clampCamera(camX + dx, camY + dy);
        camX = clamped[0];
        camY = clamped[1];
        render();
        markPanning(false);
      },
      { passive: false }
    );

    /* 4-way keyboard navigation + Home to recenter + Escape to collapse */
    viewport.addEventListener("keydown", (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === "Escape" && expandedIdx !== null) {
        e.preventDefault();
        collapseExpanded();
        return;
      }
      const nudge = 24;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        hasExpandedPad = true;
        collapseExpanded();
        vx = nudge;
        startMomentum();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        hasExpandedPad = true;
        collapseExpanded();
        vx = -nudge;
        startMomentum();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        hasExpandedPad = true;
        collapseExpanded();
        vy = nudge;
        startMomentum();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        hasExpandedPad = true;
        collapseExpanded();
        vy = -nudge;
        startMomentum();
      } else if (e.key === "Home") {
        e.preventDefault();
        animateToCenter();
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && expandedIdx !== null) {
        collapseExpanded();
      }
    });

    window.addEventListener("pageshow", () => {
      collapseExpanded();
    });

    let idlePadScheduled = false;
    let idlePadTimer = 0;
    let idlePadRic = 0;
    let idleLoadHandler = null;

    const cancelIdlePadExpand = () => {
      if (idleLoadHandler) {
        window.removeEventListener("load", idleLoadHandler);
        idleLoadHandler = null;
      }
      if (idlePadTimer) {
        window.clearTimeout(idlePadTimer);
        idlePadTimer = 0;
      }
      if (idlePadRic && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idlePadRic);
        idlePadRic = 0;
      }
      idlePadScheduled = false;
    };

    const scheduleIdlePadExpand = () => {
      if (hasExpandedPad || idlePadScheduled) return;
      idlePadScheduled = true;
      const expand = () => {
        idlePadRic = 0;
        idlePadScheduled = false;
        if (hasExpandedPad || viewport.clientWidth <= 0 || viewport.clientHeight <= 0) return;
        hasExpandedPad = true;
        syncVirtualWindow();
      };
      const queueExpand = () => {
        idleLoadHandler = null;
        if (hasExpandedPad || viewport.clientWidth <= 0 || viewport.clientHeight <= 0) {
          idlePadScheduled = false;
          return;
        }
        idlePadTimer = window.setTimeout(() => {
          idlePadTimer = 0;
          if (hasExpandedPad || viewport.clientWidth <= 0 || viewport.clientHeight <= 0) {
            idlePadScheduled = false;
            return;
          }
          if ("requestIdleCallback" in window) {
            idlePadRic = window.requestIdleCallback(expand, { timeout: 1000 });
          } else {
            expand();
          }
        }, 2500);
      };
      if (document.readyState === "complete") {
        queueExpand();
      } else {
        idleLoadHandler = queueExpand;
        window.addEventListener("load", queueExpand, { once: true });
      }
    };

    const ensureReady = () => {
      const stepChanged = readMetrics();
      if (vpWidth > 0 && vpHeight > 0) {
        if (stepChanged) repositionMounted();
        render();
        scheduleIdlePadExpand();
        if (expandedIdx !== null) {
          const expandedEl = mounted.get(expandedIdx);
          if (expandedEl) updateHoverNudge(expandedEl, expandedIdx);
        }
      }
    };

    onTabActivated = (tab) => {
      if (tab === "portrait") {
        ensureReady();
        if (vpWidth <= 0) window.requestAnimationFrame(ensureReady);
      } else {
        cancelIdlePadExpand();
        collapseExpanded();
        stopMotion();
      }
    };

    if ("ResizeObserver" in window) {
      const ro = new ResizeObserver(() => ensureReady());
      ro.observe(viewport);
    } else {
      window.addEventListener("resize", ensureReady, { passive: true });
    }
    ensureReady();
  };

  initCircularHive();
})();
