// Toggle theme (null-safe and iframe/storage-safe)

const readStoredTheme = () => {
  try {
    const val = window.localStorage && window.localStorage.getItem("theme");
    return val === "dark-theme" || val === "light-theme" ? val : null;
  } catch {
    return null;
  }
};

const writeStoredTheme = (theme) => {
  try {
    window.localStorage && window.localStorage.setItem("theme", theme);
  } catch {}
};

const localTheme = readStoredTheme();
const themeToggle = document.querySelector(".theme-toggle");

if (localTheme) {
  document.body.classList.remove("light-theme", "dark-theme");
  document.body.classList.add(localTheme);
}

if (themeToggle) {
  themeToggle.addEventListener("click", () => {
    const themeUndefined = !new RegExp("(dark|light)-theme").test(document.body.className);
    const isOSDark = window.matchMedia("(prefers-color-scheme: dark)").matches;

    if (themeUndefined) {
      if (isOSDark) {
        document.body.classList.add("light-theme");
      } else {
        document.body.classList.add("dark-theme");
      }
    } else {
      document.body.classList.toggle("light-theme");
      document.body.classList.toggle("dark-theme");
    }

    writeStoredTheme(document.body.classList.contains("dark-theme") ? "dark-theme" : "light-theme");
  });
}

document.addEventListener("click", (e) => {
  const link = e.target.closest("a.section-tabs__tab, .photo-back__link, .portrait-back__link");
  if (!link) return;
  const tab =
    link.dataset.tab ||
    (link.classList.contains("portrait-back__link") ? "portrait" : "landscape");
  if (tab === "landscape" || tab === "portrait") {
    try {
      window.localStorage && window.localStorage.setItem("preferredTab", tab);
    } catch {}
  }
});

if (document.body.classList.contains("is-photo-view") && !window.__photoNavKeyBound) {
  window.__photoNavKeyBound = true;
  let isNavigating = false;

  window.addEventListener("pageshow", () => {
    isNavigating = false;
  });

  document.addEventListener("keydown", (e) => {
    if (
      e.defaultPrevented ||
      e.isComposing ||
      e.repeat ||
      isNavigating ||
      e.metaKey ||
      e.ctrlKey ||
      e.altKey ||
      e.shiftKey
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

    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;

    const selector = e.key === "ArrowLeft" ? ".photo-nav--prev" : ".photo-nav--next";
    const link = document.querySelector(selector);
    if (link && link.href) {
      e.preventDefault();
      isNavigating = true;
      window.location.assign(link.href);
    }
  });
}
