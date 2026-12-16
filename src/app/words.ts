import { t } from './i18n';
import type { IconName } from './icons';

/** The icon and the wording a list gets, picked from its name. */
export interface ListWords {
  icon: IconName;
  /** True for lists of things to buy: they get quantities, prices and shop sections. */
  shopping: boolean;
  /** Heading over what is still open / what is ticked off. */
  open: string;
  done: string;
  /** Which word says that something was ticked: "Ana bought Milk" / "Ana finished Laundry" (see did() in i18n.ts). */
  verb: 'bought' | 'finished';
  /** "3 of 9 picked up" / "3 of 9 done" */
  counted: string;
  placeholder: string;
}

export function isShopping(name: string): boolean {
  return /shop|grocer|market|store|buy|kupov|kupnj|trgovin|du[cć]an|[sš]pe[cz]|namirnic/i.test(name);
}

export function wordsFor(name: string): ListWords {
  if (isShopping(name)) {
    return {
      icon: 'basket',
      shopping: true,
      open: t('To get'),
      done: t('In the basket'),
      verb: 'bought',
      counted: t('picked up'),
      placeholder: t('Add an item, everyone sees it'),
    };
  }
  const tasks: ListWords = {
    icon: 'list',
    shopping: false,
    open: t('To do'),
    done: t('Done'),
    verb: 'finished',
    counted: t('done'),
    placeholder: t('Add something to do'),
  };
  if (/house|home|flat|apartment|ku[cć]|stan\b|dom\b/i.test(name)) return { ...tasks, icon: 'home' };
  if (/chore|clean|tidy|posl|[cč]i[sš][cć]/i.test(name)) return { ...tasks, icon: 'sparkle' };
  return tasks;
}
