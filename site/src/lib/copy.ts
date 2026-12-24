/** Copies text and says so on the button for a moment. */
export async function flash(button: HTMLButtonElement, text: string): Promise<void> {
  const was = (button.dataset.label ??= button.textContent!);
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = "Copied";
  } catch {
    button.textContent = "Couldn’t copy";
  }
  setTimeout(() => (button.textContent = was), 2000);
}

export function copies(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-copy]")) button.onclick = () => flash(button, button.dataset.copy!);
}
