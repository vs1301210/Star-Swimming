// Lightweight host bridge for embedded historical Star Swimming builds (?embed=1).
// Never alters WebGL shaders, physics, or historical bugs — ONLY syncs keyboard
// input during Split-Screen and avoids duplicate HUD overlays.
(function () {
  const params = new URLSearchParams(window.location.search);
  if (params.get("embed") !== "1") return;

  const splitSide = params.get("splitSide"); // "left" | "right" | null

  // Inject minimal CSS overrides for clean embedding
  const style = document.createElement("style");
  let css = "";
  if (splitSide) {
    // In Split-Screen, hide per-build HUDs so the host's unified split badges & divider stay clean
    css += ".top-bar, .m3-sheet, .controls-hint, .version-dock, .version-card { display: none !important; }\n";
  } else {
    // In Single Mode, keep the build's native top-right MilkDrop panel & bottom hint!
    // Only hide any inner version-dock if present.
    css += ".version-dock, .version-card, .split-overlay { display: none !important; }\n";
  }
  style.textContent = css;
  document.head.appendChild(style);

  // Receive synchronized keyboard events from parent host (especially in Split-Screen!)
  window.addEventListener("message", (ev) => {
    const msg = ev.data;
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "HOST_KEY") {
      const e = new KeyboardEvent(msg.event, {
        code: msg.code,
        key: msg.key,
        shiftKey: Boolean(msg.shiftKey),
        bubbles: true,
        cancelable: true
      });
      window.dispatchEvent(e);
    } else if (msg.type === "HOST_BLUR") {
      window.dispatchEvent(new Event("blur"));
    }
  });

  // Forward V (toggle version card) and keyboard input when user clicks inside an iframe in Split Mode
  const forwardToHost = (eventName, e) => {
    if (e.code === "KeyV") {
      window.parent?.postMessage({ type: "EMBED_TOGGLE_VERSION" }, "*");
      return;
    }
    if (splitSide && e.isTrusted) {
      window.parent?.postMessage(
        {
          type: "EMBED_KEY",
          from: splitSide,
          event: eventName,
          code: e.code,
          key: e.key,
          shiftKey: Boolean(e.shiftKey)
        },
        "*"
      );
    }
  };
  window.addEventListener("keydown", (e) => forwardToHost("keydown", e));
  window.addEventListener("keyup", (e) => forwardToHost("keyup", e));
})();
