const sources = {
  cpp17: `#include <iostream>

int main() {
    long long a, b;
    std::cin >> a >> b;
    std::cout << a + b << '\\n';
    return 0;
}`,
  python3: `a, b = map(int, input().split())
print(a + b)`
};

export function mountEditor(host, languageSelect, initialLanguage = "cpp17") {
  let editor = null;
  const textarea = host.querySelector("textarea");
  languageSelect.value = initialLanguage;

  const setSource = language => {
    const value = sources[language] || "";
    if (editor) editor.setValue(value);
    else textarea.value = value;
  };

  const upgrade = () => {
    if (!window.CodeMirror || editor || !textarea) return;
    try {
      const currentValue = textarea.value;
      editor = window.CodeMirror.fromTextArea(textarea, {
        lineNumbers: true,
        mode: languageSelect.value === "python3" ? "python" : "text/x-c++src",
        theme: "material-darker",
        indentUnit: 4,
        lineWrapping: false,
        tabSize: 4
      });
      editor.setValue(currentValue);
      editor.setSize(null, 280);
    } catch {
      editor = null;
    }
  };

  upgrade();
  setSource(languageSelect.value);
  languageSelect.addEventListener("change", () => {
    if (editor) editor.setOption("mode", languageSelect.value === "python3" ? "python" : "text/x-c++src");
    setSource(languageSelect.value);
  });

  return {
    getValue: () => editor ? editor.getValue() : textarea.value,
    focus: () => editor ? editor.focus() : textarea.focus(),
    upgrade
  };
}

export async function loadEditorAssets() {
  if (window.CodeMirror) return true;
  if (window.ojCodeMirrorLoading) return window.ojCodeMirrorLoading;
  window.ojCodeMirrorLoading = (async () => {
    const base = "https://cdnjs.cloudflare.com/ajax/libs/codemirror/5.65.16";
    for (const href of [`${base}/codemirror.min.css`, `${base}/theme/material-darker.min.css`]) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = href;
      document.head.append(link);
    }
    for (const src of [
      `${base}/codemirror.min.js`,
      `${base}/mode/clike/clike.min.js`,
      `${base}/mode/python/python.min.js`
    ]) {
      try {
        await new Promise((resolve, reject) => {
          const script = document.createElement("script");
          const timeout = setTimeout(() => reject(new Error("CodeMirror CDN timeout")), 3000);
          script.src = src;
          script.onload = () => { clearTimeout(timeout); resolve(); };
          script.onerror = () => { clearTimeout(timeout); reject(new Error("CodeMirror CDN unavailable")); };
          document.head.append(script);
        });
      } catch {
        return false;
      }
    }
    return Boolean(window.CodeMirror);
  })();
  return window.ojCodeMirrorLoading;
}
