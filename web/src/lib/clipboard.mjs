// Clipboard API is absent on HTTP origins and can be denied on HTTPS as well.
// Return an explicit result so callers never label manual selection as copied.
let sequence = 0;

function selectText(element) {
  element.focus({ preventScroll: true });
  element.select();
  element.setSelectionRange(0, element.value.length);
}

function legacyCopy(text) {
  const previous = document.activeElement;
  const selection = document.getSelection();
  const ranges = selection
    ? Array.from({ length: selection.rangeCount }, (_, i) =>
        selection.getRangeAt(i).cloneRange(),
      )
    : [];
  let inputSelection;
  try {
    if (previous && typeof previous.selectionStart === "number")
      inputSelection = [
        previous.selectionStart,
        previous.selectionEnd,
        previous.selectionDirection,
      ];
  } catch {
    /* Some input types do not expose a selection. */
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.readOnly = true;
  area.tabIndex = -1;
  area.setAttribute("aria-label", "Copy text");
  Object.assign(area.style, {
    position: "fixed",
    top: "0",
    left: "0",
    width: "1px",
    height: "1px",
    opacity: "0",
    pointerEvents: "none",
  });
  const dialogs = document.querySelectorAll("dialog[open]");
  // Elements outside the active modal are inert and cannot receive selection.
  const parent = dialogs[dialogs.length - 1] || document.body;
  parent.append(area);
  try {
    selectText(area);
    return (
      typeof document.execCommand === "function" &&
      document.execCommand("copy") === true
    );
  } catch {
    return false;
  } finally {
    area.remove();
    try {
      if (previous?.isConnected) {
        previous.focus({ preventScroll: true });
        if (inputSelection) previous.setSelectionRange(...inputSelection);
      }
      if (selection) {
        selection.removeAllRanges();
        ranges
          .filter(
            (range) =>
              range.startContainer.isConnected &&
              range.endContainer.isConnected,
          )
          .forEach((range) => selection.addRange(range));
      }
    } catch {
      /* Copy must not fail because the old UI was removed. */
    }
  }
}

function manualCopy(text, locale, target) {
  if (target?.isConnected) {
    selectText(target);
    return;
  }
  const english = (locale || document.documentElement.lang).startsWith("en");
  const previous = document.activeElement;
  const dialog = document.createElement("dialog");
  const heading = document.createElement("h2");
  const note = document.createElement("p");
  const area = document.createElement("textarea");
  const button = document.createElement("button");
  dialog.className = "clipboard-dialog";
  dialog.dataset.clipboardManual = "true";
  heading.id = "clipboard-title-" + ++sequence;
  heading.textContent = english ? "Copy text" : "手动复制";
  dialog.setAttribute("aria-labelledby", heading.id);
  note.textContent = english
    ? "Automatic copying was unavailable. Copy the selected text below."
    : "自动复制未成功，请复制下方已选中的内容。";
  area.value = text;
  area.readOnly = true;
  area.rows = 5;
  area.setAttribute("aria-label", english ? "Text to copy" : "待复制内容");
  button.type = "button";
  button.textContent = english ? "Close" : "关闭";
  button.addEventListener("click", () => dialog.close());
  dialog.addEventListener(
    "close",
    () => {
      dialog.remove();
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    },
    { once: true },
  );
  dialog.append(heading, note, area, button);
  document.body.append(dialog);
  if (typeof dialog.showModal === "function") {
    dialog.showModal();
    selectText(area);
  } else {
    dialog.remove();
    window.prompt(note.textContent, text);
  }
}

export async function copyText(value, options = {}) {
  const text = String(value);
  try {
    if (typeof navigator.clipboard?.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return "copied";
    }
  } catch {
    /* A missing permission still permits a legacy/manual fallback. */
  }
  if (legacyCopy(text)) return "copied";
  manualCopy(text, options.locale, options.manualTarget);
  return "manual";
}
