import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';

/** Puts text on the clipboard. Resolves to whether that worked. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older WebViews: copy through a throwaway text field.
    const field = document.createElement('textarea');
    field.value = text;
    field.style.position = 'fixed';
    field.style.opacity = '0';
    document.body.appendChild(field);
    field.select();
    const ok = document.execCommand('copy');
    field.remove();
    return ok;
  }
}

/**
 * Opens the phone's share sheet with a text. Where there is none (a desktop browser) the text is
 * copied instead. Resolves to 'shared', 'copied' or 'failed'.
 */
export async function shareText(text: string, title: string): Promise<'shared' | 'copied' | 'failed'> {
  try {
    if (Capacitor.isNativePlatform()) await Share.share({ text, dialogTitle: title });
    else if (navigator.share) await navigator.share({ text });
    else return (await copyText(text)) ? 'copied' : 'failed';
  } catch {
    /* closed the share sheet without picking anything */
  }
  return 'shared';
}
