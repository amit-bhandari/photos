// Null-safe override of hello-friend menu.js (header now uses unified tab dock without .menu)
const container = document.querySelector(".container");
const menu = document.querySelector(".menu");
const mobileMenuTrigger = document.querySelector(".menu-trigger");
const desktopMenuTrigger = document.querySelector(".menu__sub-inner-more-trigger");
const menuMore = document.querySelector(".menu__sub-inner-more");

if (menu) {
  const mobileQuery = getComputedStyle(document.body).getPropertyValue("--phoneWidth");
  const isMobile = () => window.matchMedia(mobileQuery).matches;
  const isMobileMenu = () => {
    mobileMenuTrigger && mobileMenuTrigger.classList.toggle("hidden", !isMobile());
    menu.classList.toggle("hidden", isMobile());
    menuMore && menuMore.classList.toggle("hidden", !isMobile());
  };

  menu.addEventListener("click", (e) => e.stopPropagation());
  menuMore && menuMore.addEventListener("click", (e) => e.stopPropagation());

  isMobileMenu();

  document.body.addEventListener("click", () => {
    if (!isMobile() && menuMore && !menuMore.classList.contains("hidden")) {
      menuMore.classList.add("hidden");
    } else if (isMobile() && !menu.classList.contains("hidden")) {
      menu.classList.add("hidden");
    }
  });

  window.addEventListener("resize", isMobileMenu);

  mobileMenuTrigger &&
    mobileMenuTrigger.addEventListener("click", (e) => {
      e.stopPropagation();
      menu.classList.toggle("hidden");
    });

  desktopMenuTrigger &&
    desktopMenuTrigger.addEventListener("click", (e) => {
      e.stopPropagation();
      menuMore && menuMore.classList.toggle("hidden");

      if (
        menuMore &&
        container &&
        menuMore.getBoundingClientRect().right > container.getBoundingClientRect().right
      ) {
        menuMore.style.left = "auto";
        menuMore.style.right = 0;
      }
    });
}
