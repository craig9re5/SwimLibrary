import {
  STORAGE_KEYS,
  readStorageJson,
  writeStorageJson,
  removeStorageItem,
  validateBackupPayload,
  type StoredProgress,
  type StoredReaderSettings,
} from "../lib/storage";

(() => {
  const shell = document.querySelector<HTMLElement>("[data-reader-shell]");
  const article = document.querySelector<HTMLElement>("[data-reader-article]");
  const prose = document.querySelector<HTMLElement>("[data-reader-prose]");
  const header = document.querySelector<HTMLElement>("[data-reader-header]");
  const progressBar = document.querySelector<HTMLElement>("[data-reader-progress]");
  const fontInput = document.querySelector<HTMLInputElement>("[data-reader-font-size]");
  const lineInput = document.querySelector<HTMLInputElement>("[data-reader-line-height]");
  const widthInput = document.querySelector<HTMLInputElement>("[data-reader-width]");

  if (!shell || !article || !prose || !header || !progressBar || !fontInput || !lineInput || !widthInput) {
    return;
  }

  const bookSlug = shell.dataset.bookSlug || "";
  const bookTitle = shell.dataset.bookTitle || "";
  const chapterSlug = shell.dataset.chapterSlug || "";
  const chapterTitle = shell.dataset.chapterTitle || "";
  const chapterIndex = Number(shell.dataset.chapterIndex) || 0;
  const chapterCount = Math.max(1, Number(shell.dataset.chapterCount) || 1);

  if ("scrollRestoration" in history) history.scrollRestoration = "manual";

  const toastEl = document.getElementById("reader-toast");
  const zenExitWrap = document.querySelector<HTMLElement>("[data-zen-exit]");
  const fontOutput = document.querySelector<HTMLElement>("[data-font-size-output]");
  const lineOutput = document.querySelector<HTMLElement>("[data-line-height-output]");
  const widthOutput = document.querySelector<HTMLElement>("[data-reader-width-output]");

  let ticking = false;
  let toastHideTimer = 0;
  let toastRemoveTimer = 0;

  const showToast = (msg: string, duration = 2400) => {
    if (!toastEl) return;
    clearTimeout(toastHideTimer);
    clearTimeout(toastRemoveTimer);
    toastEl.textContent = msg;
    toastEl.hidden = false;
    toastEl.classList.add("is-visible");
    toastHideTimer = window.setTimeout(() => {
      toastEl.classList.remove("is-visible");
      toastRemoveTimer = window.setTimeout(() => {
        toastEl.hidden = true;
      }, 300);
    }, duration);
  };

  const settings: Required<StoredReaderSettings> = {
    fontSize: 19,
    lineHeight: 1.85,
    width: 36,
    zenMode: false,
    ...readStorageJson<StoredReaderSettings>(STORAGE_KEYS.READER_SETTINGS, {}),
  };

  settings.fontSize = Math.min(24, Math.max(17, Math.round(Number(settings.fontSize) || 19)));
  settings.lineHeight = Math.min(2.2, Math.max(1.65, Number(settings.lineHeight) || 1.85));
  const rawWidth = Number(settings.width) || 36;
  settings.width = Math.min(42, Math.max(26, Math.round(rawWidth > 42 ? rawWidth / 2 : rawWidth)));

  const syncSliderProgress = (el: HTMLInputElement) => {
    const min = Number(el.min) || 0;
    const max = Number(el.max) || 100;
    const val = Number(el.value) || 0;
    const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
    el.style.setProperty("--slider-progress", `${pct}%`);
  };

  const applySettings = () => {
    shell.style.setProperty("--reader-font-size", `${settings.fontSize}px`);
    shell.style.setProperty("--reader-line-height", String(settings.lineHeight));
    shell.style.setProperty("--reader-measure", String(settings.width));
    fontInput.value = String(settings.fontSize);
    lineInput.value = String(settings.lineHeight);
    widthInput.value = String(settings.width);
    fontInput.setAttribute("aria-valuetext", `${settings.fontSize} 像素`);
    lineInput.setAttribute("aria-valuetext", `行高 ${Number(settings.lineHeight).toFixed(2)}`);
    widthInput.setAttribute("aria-valuetext", `每行 ${settings.width} 字`);
    syncSliderProgress(fontInput);
    syncSliderProgress(lineInput);
    syncSliderProgress(widthInput);
    if (fontOutput) fontOutput.textContent = `${settings.fontSize} px`;
    if (lineOutput) lineOutput.textContent = Number(settings.lineHeight).toFixed(2);
    if (widthOutput) widthOutput.textContent = `${settings.width} 字/行`;
  };

  const saveSettings = () => {
    writeStorageJson(STORAGE_KEYS.READER_SETTINGS, settings);
  };

  fontInput.addEventListener("input", () => {
    settings.fontSize = Number(fontInput.value);
    applySettings();
    saveSettings();
  });

  lineInput.addEventListener("input", () => {
    settings.lineHeight = Number(lineInput.value);
    applySettings();
    saveSettings();
  });

  widthInput.addEventListener("input", () => {
    settings.width = Number(widthInput.value);
    applySettings();
    saveSettings();
  });

  // Tag paragraph blocks for precise scroll anchor recovery
  const paragraphs = Array.from(
    prose.querySelectorAll<HTMLElement>("p, h2, h3, blockquote, ul, ol"),
  );
  paragraphs.forEach((el, index) => {
    el.dataset.paraIdx = String(index);
  });

  // Cache geometry, heading offsets, and paragraph offsets to eliminate per-frame layout thrashing
  const headingElements = Array.from(prose.querySelectorAll<HTMLElement>("h2, h3"));
  const sectionLinks = Array.from(document.querySelectorAll<HTMLAnchorElement>("[data-section-link]"));
  let headingOffsets: Array<{ id: string; top: number }> = [];
  let paragraphTops: number[] = [];
  let lastActiveSectionId = "";
  const geom = { top: 0, height: 1 };

  const measure = () => {
    const scrollY = window.scrollY;
    geom.top = article.getBoundingClientRect().top + scrollY;
    geom.height = Math.max(1, article.offsetHeight);
    headingOffsets = headingElements
      .map((h) => ({
        id: h.getAttribute("id") || "",
        top: h.getBoundingClientRect().top + scrollY,
      }))
      .filter((item) => Boolean(item.id));
    paragraphTops = paragraphs.map((p) => p.getBoundingClientRect().top + scrollY);
  };

  // O(log N) binary search over cached paragraph positions (zero DOM reads during scroll)
  const getActiveParagraphIndex = (): number => {
    if (paragraphTops.length === 0) return 0;
    const viewCenter = window.scrollY + window.innerHeight * 0.35;
    let lo = 0;
    let hi = paragraphTops.length - 1;
    let activeIdx = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      if (paragraphTops[mid] <= viewCenter) {
        activeIdx = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return activeIdx;
  };

  // --- Zen Focus Mode ---
  const toggleZenMode = (forcedState?: boolean) => {
    const isZen =
      forcedState !== undefined ? forcedState : !document.body.classList.contains("zen-mode");
    const anchorEl = paragraphs[getActiveParagraphIndex()];
    const prevTop = anchorEl ? anchorEl.getBoundingClientRect().top : null;

    document.body.classList.toggle("zen-mode", isZen);
    if (zenExitWrap) zenExitWrap.hidden = !isZen;

    measure();
    if (anchorEl && prevTop !== null && window.scrollY > 20) {
      const nextTop = anchorEl.getBoundingClientRect().top;
      window.scrollBy({ top: nextTop - prevTop, behavior: "auto" });
      measure();
    }
    updateReadingState();

    if (isZen) {
      showToast("已开启专注模式（按 Z 或 ESC 退出）", 2000);
    }
  };

  document.querySelectorAll<HTMLButtonElement>("[data-zen-toggle]").forEach((btn) => {
    btn.addEventListener("click", () => toggleZenMode());
  });

  // --- Settings Popover ---
  const settingsToggle = document.querySelector<HTMLButtonElement>("[data-settings-toggle]");
  const settingsPopover = document.getElementById("settings-popover");
  const settingsClose = document.querySelector<HTMLButtonElement>("[data-settings-close]");

  const openSettings = () => {
    if (!settingsPopover) return;
    settingsPopover.hidden = false;
    settingsToggle?.setAttribute("aria-expanded", "true");
  };

  const closeSettings = () => {
    if (!settingsPopover) return;
    settingsPopover.hidden = true;
    settingsToggle?.setAttribute("aria-expanded", "false");
  };

  const toggleSettings = () => {
    if (settingsPopover?.hidden) openSettings();
    else closeSettings();
  };

  settingsToggle?.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleSettings();
  });

  settingsClose?.addEventListener("click", (e) => {
    e.stopPropagation();
    closeSettings();
  });

  document.addEventListener("click", (e) => {
    const target = e.target as Node | null;
    if (
      settingsPopover &&
      !settingsPopover.hidden &&
      target &&
      !settingsPopover.contains(target) &&
      !settingsToggle?.contains(target)
    ) {
      closeSettings();
    }
  });

  // --- Data Backup & Restore ---
  const exportBackupBtn = document.querySelector<HTMLButtonElement>("[data-export-backup]");
  const importBackupInput = document.querySelector<HTMLInputElement>("[data-import-backup]");
  const resetProgressBtn = document.querySelector<HTMLButtonElement>("[data-reset-progress]");

  exportBackupBtn?.addEventListener("click", () => {
    const data = {
      version: 1,
      timestamp: new Date().toISOString(),
      progress: readStorageJson<StoredProgress>(STORAGE_KEYS.PROGRESS, {}),
      favorites: readStorageJson<string[]>(STORAGE_KEYS.FAVORITES, []),
      settings: readStorageJson<StoredReaderSettings>(STORAGE_KEYS.READER_SETTINGS, {}),
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `oyogu-backup-${new Date().toISOString().split("T")[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("已成功导出备份文件！");
  });

  importBackupInput?.addEventListener("change", (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const imported: unknown = JSON.parse(String(event.target?.result || ""));
        if (!validateBackupPayload(imported)) {
          throw new Error("Invalid backup payload");
        }
        if (imported.progress) writeStorageJson(STORAGE_KEYS.PROGRESS, imported.progress);
        if (imported.favorites) writeStorageJson(STORAGE_KEYS.FAVORITES, imported.favorites);
        if (imported.settings) writeStorageJson(STORAGE_KEYS.READER_SETTINGS, imported.settings);
        showToast("数据恢复成功，正在刷新...");
        window.setTimeout(() => window.location.reload(), 800);
      } catch {
        alert("导入失败：无效的备份文件内容或格式错误。");
      }
    };
    reader.readAsText(file);
  });

  resetProgressBtn?.addEventListener("click", () => {
    if (confirm("确定要清空本站的所有阅读进度与偏好设置吗？此操作无法撤销。")) {
      removeStorageItem(STORAGE_KEYS.PROGRESS);
      removeStorageItem(STORAGE_KEYS.FAVORITES);
      removeStorageItem(STORAGE_KEYS.READER_SETTINGS);
      showToast("阅读数据已全部重置");
      window.setTimeout(() => window.location.reload(), 600);
    }
  });

  // --- Mobile TOC Dialog ---
  document.querySelectorAll<HTMLButtonElement>("[data-dialog-open]").forEach((button) => {
    button.addEventListener("click", () => {
      const targetId = button.dataset.dialogOpen;
      if (!targetId) return;
      const dlg = document.getElementById(targetId) as HTMLDialogElement | null;
      dlg?.showModal();
    });
  });

  document.querySelectorAll<HTMLElement>("[data-dialog-close]").forEach((button) => {
    button.addEventListener("click", () => {
      button.closest<HTMLDialogElement>("dialog")?.close();
    });
  });

  const isOutsideDialog = (e: PointerEvent, dlg: HTMLDialogElement) => {
    const r = dlg.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  const tocDialog = document.getElementById("toc-dialog") as HTMLDialogElement | null;
  if (tocDialog) {
    let pressedOutside = false;
    tocDialog.addEventListener("pointerdown", (event) => {
      pressedOutside = isOutsideDialog(event, tocDialog);
    });
    tocDialog.addEventListener("pointerup", (event) => {
      if (pressedOutside && isOutsideDialog(event, tocDialog)) tocDialog.close();
    });
  }

  // --- Progress Persistence (debounced) ---
  let pendingProgress: { chapterProgress: number; overallProgress: number } | null = null;
  let flushTimer = 0;

  const flushProgress = () => {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = 0;
    }
    if (!pendingProgress) return;
    const snapshot = pendingProgress;
    pendingProgress = null;
    const paragraphIndex = getActiveParagraphIndex();
    const allProgress = readStorageJson<StoredProgress>(STORAGE_KEYS.PROGRESS, {});
    allProgress[bookSlug] = {
      bookTitle,
      chapterTitle,
      chapter: chapterSlug,
      progress: snapshot.overallProgress,
      chapterProgress: snapshot.chapterProgress,
      paragraphIndex,
      href: `read/${bookSlug}/${chapterSlug}/`,
      updatedAt: Date.now(),
    };
    writeStorageJson(STORAGE_KEYS.PROGRESS, allProgress);
  };

  const saveProgress = (chapterProgress: number, overallProgress: number) => {
    pendingProgress = { chapterProgress, overallProgress };
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = window.setTimeout(flushProgress, 600);
  };

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) flushProgress();
  });

  window.addEventListener("pagehide", flushProgress);

  const updateReadingState = () => {
    const y = window.scrollY;
    const chapterProgress = Math.max(
      0,
      Math.min(100, ((y + window.innerHeight - geom.top) / geom.height) * 100),
    );
    const overallProgress = ((chapterIndex + chapterProgress / 100) / chapterCount) * 100;

    // GPU-composited progress bar via scaleX(0..1)
    progressBar.style.setProperty("--reading-progress", (chapterProgress / 100).toFixed(4));

    const isScrolled = String(y > 20);
    if (header.dataset.scrolled !== isScrolled) {
      header.dataset.scrolled = isScrolled;
    }

    if (headingOffsets.length > 0) {
      const threshold = y + 120;
      let activeId = headingOffsets[0].id;
      for (let i = 0; i < headingOffsets.length; i++) {
        if (headingOffsets[i].top <= threshold) {
          activeId = headingOffsets[i].id;
        } else {
          break;
        }
      }
      if (activeId !== lastActiveSectionId) {
        lastActiveSectionId = activeId;
        sectionLinks.forEach((link) => {
          const match = link.dataset.sectionLink === activeId;
          link.classList.toggle("is-active", match);
          if (match) link.setAttribute("aria-current", "location");
          else link.removeAttribute("aria-current");
        });
      }
    }

    saveProgress(chapterProgress, overallProgress);
    ticking = false;
  };

  window.addEventListener(
    "scroll",
    () => {
      if (!ticking) {
        requestAnimationFrame(updateReadingState);
        ticking = true;
      }
    },
    { passive: true },
  );

  let resizeFrame = 0;
  const scheduleMeasure = () => {
    if (resizeFrame) return;
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0;
      measure();
      updateReadingState();
    });
  };

  window.addEventListener("resize", scheduleMeasure, { passive: true });
  if ("ResizeObserver" in window) {
    new ResizeObserver(scheduleMeasure).observe(article);
  }

  // --- Keyboard Shortcuts ---
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (settingsPopover && !settingsPopover.hidden) {
        closeSettings();
        return;
      }
      if (document.body.classList.contains("zen-mode")) {
        toggleZenMode(false);
        return;
      }
    }
    const activeTag = document.activeElement?.tagName || "";
    if (
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      document.querySelector("dialog[open]") ||
      (settingsPopover && !settingsPopover.hidden) ||
      ["INPUT", "TEXTAREA", "SELECT"].includes(activeTag)
    ) {
      return;
    }

    if (event.key === "z" || event.key === "Z" || event.key === "f" || event.key === "F") {
      event.preventDefault();
      toggleZenMode();
      return;
    }

    if (event.key === "ArrowLeft") {
      document.querySelector<HTMLAnchorElement>("[data-previous-chapter]")?.click();
    }
    if (event.key === "ArrowRight") {
      document.querySelector<HTMLAnchorElement>("[data-next-chapter]")?.click();
    }
  });

  applySettings();
  measure();

  // Paragraph anchor restoration
  const saved = readStorageJson<StoredProgress>(STORAGE_KEYS.PROGRESS, {})[bookSlug];
  if (saved?.chapter === chapterSlug && !window.location.hash) {
    requestAnimationFrame(() => {
      measure();
      if (saved.paragraphIndex !== undefined && paragraphs[saved.paragraphIndex]) {
        paragraphs[saved.paragraphIndex].scrollIntoView({ behavior: "auto", block: "start" });
        window.scrollBy({ top: -80, behavior: "auto" });
        showToast("已恢复至上次阅读位置", 2200);
      } else if (saved.chapterProgress > 2 && saved.chapterProgress < 97) {
        window.scrollTo({
          top: geom.top + geom.height * (saved.chapterProgress / 100) - window.innerHeight,
          behavior: "auto",
        });
      }
      updateReadingState();
    });
  } else {
    updateReadingState();
  }
})();
