import { withBase } from "../lib/paths";
import { STORAGE_KEYS, removeStorageItem } from "../lib/storage";

(() => {
  if (document.body.classList.contains("closed-body")) return;

  const root = document.documentElement;
  const lightThemeColor = root.dataset.lightThemeColor || "#eaf1f5";
  const darkThemeColor = root.dataset.darkThemeColor || "#0b1220";

  // Register Service Worker only on active site pages
  if ("serviceWorker" in navigator && window.location.protocol.startsWith("http")) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register(withBase("sw.js")).catch((err) => {
        console.warn("[SW] Registration error:", err);
      });
    });
  }

  const resolve = (pref: string) => {
    if (pref === "light" || pref === "dark") return pref;
    try {
      return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    } catch {
      return "light";
    }
  };

  const syncChoices = (pref: string) => {
    document.querySelectorAll<HTMLButtonElement>("[data-theme-choice]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.themeChoice === pref));
    });
  };

  const syncToggles = (pref: string) => {
    let label = "当前：跟随系统，点击切换为日间模式";
    if (pref === "light") label = "当前：日间模式，点击切换为夜间模式";
    else if (pref === "dark") label = "当前：夜间模式，点击恢复跟随系统";
    document.querySelectorAll<HTMLButtonElement>("[data-theme-toggle]").forEach((button) => {
      button.setAttribute("aria-label", label);
      button.setAttribute("title", label);
    });
  };

  const setTheme = (choice?: string) => {
    const pref = choice === "light" || choice === "dark" ? choice : "system";
    try {
      if (pref === "system") {
        removeStorageItem(STORAGE_KEYS.THEME);
      } else {
        localStorage.setItem(STORAGE_KEYS.THEME, pref);
      }
    } catch {}
    const theme = resolve(pref);
    root.dataset.theme = theme;
    root.dataset.themePref = pref;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", theme === "dark" ? darkThemeColor : lightThemeColor);
    syncChoices(pref);
    syncToggles(pref);
  };

  document.querySelectorAll<HTMLButtonElement>("[data-theme-toggle]").forEach((button) => {
    button.addEventListener("click", () => {
      const currentPref = root.dataset.themePref || "system";
      const nextPref =
        currentPref === "system" ? "light" : currentPref === "light" ? "dark" : "system";
      setTheme(nextPref);
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-theme-choice]").forEach((button) => {
    button.addEventListener("click", () => setTheme(button.dataset.themeChoice));
  });

  const initialPref = root.dataset.themePref || "system";
  syncChoices(initialPref);
  syncToggles(initialPref);

  const markReady = () => root.classList.add("theme-ready");
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => requestAnimationFrame(markReady));
    setTimeout(markReady, 300);
  } else {
    markReady();
  }
})();
