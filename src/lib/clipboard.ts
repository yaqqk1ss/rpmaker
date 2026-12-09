/**
 * Копирование в буфер. В exe navigator.clipboard.writeText молча падает: приложение запрещает
 * все разрешения Chromium (см. electron/main.cjs), а запись в буфер требует clipboard-sanitized-write.
 * Поэтому запасной путь — execCommand('copy') через скрытое поле: он разрешений не требует.
 * Возвращает true, только если текст реально попал в буфер.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* нет разрешения или нет фокуса — пробуем запасной путь */ }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
  document.body.appendChild(ta);
  const prev = document.activeElement as HTMLElement | null;
  ta.select();
  ta.setSelectionRange(0, text.length);
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  prev?.focus?.();
  return ok;
}
