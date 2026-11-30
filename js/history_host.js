// Star Swimming — Authentic Historical Evolution Host & Live Dual-Engine Split-Screen
// Loads REAL reconstructed builds from versions/<id>/index.html with zero alteration to
// original shaders, physics, or historical bugs, while keeping synchronized keyboard controls.
import {
  MAJOR_ERAS,
  GAME_VERSIONS,
  LATEST_VERSION_ID,
  LATEST_WEB_VERSION_ID,
  getVersionById,
  getVersionsByMajor
} from "./versions.js?v=28";

const urlParams = new URLSearchParams(window.location.search);
const splitParam = urlParams.get("split");

// If user requested ?bench=1 directly on root, forward cleanly to latest playable WebGL2 build (v8.0)
if (urlParams.get("bench") === "1") {
  window.location.replace(`${getVersionById(LATEST_WEB_VERSION_ID).path}?bench=1`);
}

const state = {
  activeId: getVersionById(urlParams.get("version") || LATEST_VERSION_ID).id,
  splitEnabled: Boolean(splitParam),
  splitLeftId: splitParam ? getVersionById(splitParam.split(",")[0]).id : "v1.0",
  splitRightId: splitParam ? getVersionById(splitParam.split(",")[1] || LATEST_VERSION_ID).id : LATEST_VERSION_ID,
  splitRatio: 0.5,
  draggingSplit: false,
  loadedSingleUrl: "",
  loadedLeftUrl: "",
  loadedRightUrl: ""
};

const stageSingle = document.getElementById("stage-single");
const stageSplitWrap = document.getElementById("stage-split-wrap");
const stageLeft = document.getElementById("stage-left");
const stageRight = document.getElementById("stage-right");

const btnVerPanel = document.getElementById("btn-version-panel");
const activeVerBadge = document.getElementById("active-version-badge");
const btnVerPrev = document.getElementById("btn-ver-prev");
const btnVerNext = document.getElementById("btn-ver-next");
const btnSplitMode = document.getElementById("btn-split-mode");
const versionPanel = document.getElementById("version-panel");
const btnCloseVersion = document.getElementById("btn-close-version");
const verPanelHeading = document.getElementById("ver-panel-heading");
const verSingleView = document.getElementById("ver-single-view");
const verSplitView = document.getElementById("ver-split-view");

const verMajorPillsEl = document.getElementById("ver-major-pills");
const verMinorPillsEl = document.getElementById("ver-minor-pills");
const verEraCaptionEl = document.getElementById("ver-era-caption");
const verTitleEl = document.getElementById("ver-title");
const verDateBadgeEl = document.getElementById("ver-date-badge");
const verTagsEl = document.getElementById("ver-tags");
const verSummaryEl = document.getElementById("ver-summary");
const verChangesEl = document.getElementById("ver-changes");
const btnCardPrev = document.getElementById("btn-card-prev");
const btnCardNext = document.getElementById("btn-card-next");
const btnCardSplit = document.getElementById("btn-card-split");

const splitMajorsLeft = document.getElementById("split-majors-left");
const splitMinorsLeft = document.getElementById("split-minors-left");
const splitDescLeft = document.getElementById("split-desc-left");
const splitMajorsRight = document.getElementById("split-majors-right");
const splitMinorsRight = document.getElementById("split-minors-right");
const splitDescRight = document.getElementById("split-desc-right");
const btnExitSplit = document.getElementById("btn-exit-split");

const splitOverlay = document.getElementById("split-overlay");
const splitDivider = document.getElementById("split-divider");
const splitTagLeft = document.getElementById("split-tag-left");
const splitTagRight = document.getElementById("split-tag-right");
const splitControlsHint = document.getElementById("split-controls-hint");

function applySplitRatio() {
  const pct = `${(state.splitRatio * 100).toFixed(2)}%`;
  stageSplitWrap.style.setProperty("--split-pct", pct);
  splitDivider.style.left = pct;
}

function buildTwoTierPicker(majorContainer, minorContainer, selectedVer, onSelectId) {
  majorContainer.innerHTML = "";
  for (const era of MAJOR_ERAS) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `ver-pill${era.major === selectedVer.major ? " is-active" : ""}`;
    b.textContent = era.label;
    b.title = `${era.label} — ${era.eraTitle} (${era.dateSpan})`;
    b.addEventListener("click", () => {
      const list = getVersionsByMajor(era.major);
      // Clicking a new major era selects its first milestone build (x.0), or latest if already inside?
      // Selecting x.0 makes exploring chronologically super natural; latest is 1 click away in sub-row!
      const pick = era.major === "v8" ? list[list.length - 1] : list[0];
      onSelectId(pick.id);
    });
    majorContainer.appendChild(b);
  }

  minorContainer.innerHTML = "";
  const siblings = getVersionsByMajor(selectedVer.major);
  for (const v of siblings) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `ver-sub-pill${v.id === selectedVer.id ? " is-active" : ""}`;
    b.textContent = v.shortLabel;
    b.title = `${v.shortLabel} (${v.date} ${v.time}) — ${v.title}`;
    b.addEventListener("click", () => onSelectId(v.id));
    minorContainer.appendChild(b);
  }
}

function syncIframes() {
  if (state.splitEnabled) {
    // Unload single iframe so we never keep 3 WebGL contexts alive!
    stageSingle.hidden = true;
    if (state.loadedSingleUrl) {
      stageSingle.src = "about:blank";
      state.loadedSingleUrl = "";
    }
    stageSplitWrap.hidden = false;

    const leftVer = getVersionById(state.splitLeftId);
    const rightVer = getVersionById(state.splitRightId);
    const leftUrl = `${leftVer.path}?embed=1&splitSide=left`;
    const rightUrl = `${rightVer.path}?embed=1&splitSide=right`;

    if (state.loadedLeftUrl !== leftUrl) {
      stageLeft.src = leftUrl;
      state.loadedLeftUrl = leftUrl;
    }
    if (state.loadedRightUrl !== rightUrl) {
      stageRight.src = rightUrl;
      state.loadedRightUrl = rightUrl;
    }
    applySplitRatio();
  } else {
    // Unload split iframes so Single Mode uses strictly 1 WebGL context (60 FPS!)
    stageSplitWrap.hidden = true;
    if (state.loadedLeftUrl) {
      stageLeft.src = "about:blank";
      state.loadedLeftUrl = "";
    }
    if (state.loadedRightUrl) {
      stageRight.src = "about:blank";
      state.loadedRightUrl = "";
    }
    stageSingle.hidden = false;

    const activeVer = getVersionById(state.activeId);
    const singleUrl = `${activeVer.path}?embed=1`;
    if (state.loadedSingleUrl !== singleUrl) {
      stageSingle.src = singleUrl;
      state.loadedSingleUrl = singleUrl;
    }
  }
}

function renderUI() {
  const activeVer = getVersionById(state.activeId);
  const activeIdx = GAME_VERSIONS.findIndex((v) => v.id === activeVer.id);
  const activeEra = MAJOR_ERAS.find((e) => e.major === activeVer.major);
  const leftVer = getVersionById(state.splitLeftId);
  const rightVer = getVersionById(state.splitRightId);

  activeVerBadge.textContent = state.splitEnabled
    ? `${leftVer.shortLabel} | ${rightVer.shortLabel}`
    : activeVer.shortLabel;
  btnSplitMode.setAttribute("aria-pressed", String(state.splitEnabled));
  btnVerPrev.disabled = state.splitEnabled || activeIdx <= 0;
  btnVerNext.disabled = state.splitEnabled || activeIdx >= GAME_VERSIONS.length - 1;

  verPanelHeading.textContent = state.splitEnabled
    ? "Comparação Split (Builds Reais)"
    : `Evolução do Jogo (${activeIdx + 1}/${GAME_VERSIONS.length})`;
  verSingleView.hidden = state.splitEnabled;
  verSplitView.hidden = !state.splitEnabled;
  splitOverlay.hidden = !state.splitEnabled;
  splitControlsHint.hidden = !state.splitEnabled;

  // Single-Version 2-tier picker (v1..v7 + x.x)
  buildTwoTierPicker(verMajorPillsEl, verMinorPillsEl, activeVer, (id) => {
    state.activeId = id;
    renderUI();
  });
  verEraCaptionEl.textContent = `${activeEra.label} · ${activeEra.eraTitle}`;
  verTitleEl.textContent = `${activeVer.shortLabel} — ${activeVer.title}`;
  verDateBadgeEl.textContent = `${activeVer.date} · ${activeVer.time}`;
  verTagsEl.innerHTML = activeVer.tags.map((t) => `<span class="ver-tag">${t}</span>`).join("");
  verSummaryEl.textContent = activeVer.summary;
  verChangesEl.innerHTML = activeVer.changes.map((c) => `<li>${c}</li>`).join("");
  btnCardPrev.disabled = activeIdx <= 0;
  btnCardNext.disabled = activeIdx >= GAME_VERSIONS.length - 1;

  // Split-Screen 2-tier pickers (Left & Right)
  buildTwoTierPicker(splitMajorsLeft, splitMinorsLeft, leftVer, (id) => {
    state.splitLeftId = id;
    renderUI();
  });
  buildTwoTierPicker(splitMajorsRight, splitMinorsRight, rightVer, (id) => {
    state.splitRightId = id;
    renderUI();
  });
  splitDescLeft.textContent = `${leftVer.shortLabel} (${leftVer.date} ${leftVer.time}) — ${leftVer.title}: ${leftVer.summary}`;
  splitDescRight.textContent = `${rightVer.shortLabel} (${rightVer.date} ${rightVer.time}) — ${rightVer.title}: ${rightVer.summary}`;

  splitTagLeft.textContent = `◀ ${leftVer.shortLabel} · ${leftVer.title}`;
  splitTagRight.textContent = `${rightVer.shortLabel} · ${rightVer.title} ▶`;

  syncIframes();
}

function stepVersion(delta) {
  if (state.splitEnabled) return;
  const idx = GAME_VERSIONS.findIndex((v) => v.id === state.activeId);
  const next = Math.max(0, Math.min(GAME_VERSIONS.length - 1, idx + delta));
  state.activeId = GAME_VERSIONS[next].id;
  renderUI();
}

function setVersionPanelOpen(open) {
  versionPanel.hidden = !open;
  btnVerPanel.setAttribute("aria-expanded", String(open));
}

function setSplitEnabled(enabled) {
  state.splitEnabled = enabled;
  if (enabled && state.splitLeftId === state.splitRightId) {
    state.splitLeftId = "v1.0";
    state.splitRightId = LATEST_VERSION_ID;
  }
  renderUI();
}

btnVerPanel.addEventListener("click", () => setVersionPanelOpen(versionPanel.hidden));
btnCloseVersion.addEventListener("click", () => setVersionPanelOpen(false));
btnVerPrev.addEventListener("click", () => stepVersion(-1));
btnVerNext.addEventListener("click", () => stepVersion(1));
btnCardPrev.addEventListener("click", () => stepVersion(-1));
btnCardNext.addEventListener("click", () => stepVersion(1));
btnSplitMode.addEventListener("click", () => setSplitEnabled(!state.splitEnabled));
btnCardSplit.addEventListener("click", () => setSplitEnabled(true));
btnExitSplit.addEventListener("click", () => setSplitEnabled(false));

// Draggable vertical Split divider (pointer + keyboard arrows)
splitDivider.addEventListener("pointerdown", (e) => {
  state.draggingSplit = true;
  splitDivider.setPointerCapture(e.pointerId);
  stageSplitWrap.classList.add("is-dragging");
});
splitDivider.addEventListener("pointermove", (e) => {
  if (!state.draggingSplit) return;
  state.splitRatio = Math.max(0.10, Math.min(0.90, e.clientX / Math.max(window.innerWidth, 1)));
  applySplitRatio();
});
const endDrag = () => {
  state.draggingSplit = false;
  stageSplitWrap.classList.remove("is-dragging");
};
splitDivider.addEventListener("pointerup", endDrag);
splitDivider.addEventListener("pointercancel", endDrag);
splitDivider.addEventListener("keydown", (e) => {
  if (e.key === "ArrowLeft") {
    state.splitRatio = Math.max(0.10, state.splitRatio - 0.04);
    applySplitRatio();
  } else if (e.key === "ArrowRight") {
    state.splitRatio = Math.min(0.90, state.splitRatio + 0.04);
    applySplitRatio();
  }
});

// Synchronize keyboard controls from host into active iframe(s)
const GAME_KEYS = new Set([
  "KeyW", "KeyA", "KeyS", "KeyD",
  "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
  "Space", "ShiftLeft", "ShiftRight", "KeyM", "KeyH", "Tab"
]);

function postKeyToTargets(eventName, e, skipSide = null) {
  const payload = {
    type: "HOST_KEY",
    event: eventName,
    code: e.code,
    key: e.key,
    shiftKey: Boolean(e.shiftKey)
  };
  if (state.splitEnabled) {
    if (skipSide !== "left") stageLeft.contentWindow?.postMessage(payload, "*");
    if (skipSide !== "right") stageRight.contentWindow?.postMessage(payload, "*");
  } else {
    stageSingle.contentWindow?.postMessage(payload, "*");
  }
}

window.addEventListener("keydown", (e) => {
  if (e.code === "KeyV") {
    setVersionPanelOpen(versionPanel.hidden);
    return;
  }
  if (e.code === "Escape" && !versionPanel.hidden) {
    setVersionPanelOpen(false);
    return;
  }
  if (GAME_KEYS.has(e.code)) {
    if (e.code === "Space" || e.code === "Tab" || e.code.startsWith("Arrow")) e.preventDefault();
    postKeyToTargets("keydown", e);
  }
});

window.addEventListener("keyup", (e) => {
  if (GAME_KEYS.has(e.code)) {
    postKeyToTargets("keyup", e);
  }
});

window.addEventListener("blur", () => {
  const msg = { type: "HOST_BLUR" };
  stageSingle.contentWindow?.postMessage(msg, "*");
  stageLeft.contentWindow?.postMessage(msg, "*");
  stageRight.contentWindow?.postMessage(msg, "*");
});

// Receive messages forwarded from embedded iframes
window.addEventListener("message", (ev) => {
  const msg = ev.data;
  if (!msg || typeof msg !== "object") return;
  if (msg.type === "EMBED_TOGGLE_VERSION") {
    setVersionPanelOpen(versionPanel.hidden);
  } else if (msg.type === "EMBED_SELECT_VERSION" && msg.id) {
    state.splitEnabled = false;
    state.activeId = getVersionById(msg.id).id;
    renderUI();
  } else if (msg.type === "EMBED_KEY" && state.splitEnabled) {
    postKeyToTargets(msg.event, msg, msg.from);
  }
});

renderUI();
