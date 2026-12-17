import { Component, computed, inject, signal } from '@angular/core';
import { t } from '../i18n';
import { parseEntry, parseLines } from '../parse';
import { Store } from '../store';
import { UiState } from '../ui-state';
import { wordsFor } from '../words';
import { Icon } from './icon';

/**
 * The bar under a list: type, press the button (or the keyboard's Done), and it is on the list.
 * "2x Milk" adds two. Pasting several lines adds them all. Pressing the button with nothing typed
 * opens the full sheet instead.
 */
@Component({
  selector: 'app-quick-add',
  imports: [Icon],
  template: `
    @if (locked()) {
      <!-- In the place of the field, so the list above keeps its size. -->
      <p class="addbar locked"><app-icon name="eye" [size]="20" />{{ t('You can only look at this list.') }}</p>
    } @else {
    <form class="addbar" (submit)="add($event)">
      <input
        #field
        type="text"
        autocomplete="off"
        autocapitalize="sentences"
        enterkeyhint="done"
        maxlength="80"
        [attr.aria-label]="t('Add to this list')"
        [placeholder]="placeholder()"
        [value]="text()"
        (input)="text.set(field.value)"
        (paste)="paste($event)"
      />
      <!-- mousedown is stopped so pressing the button does not close the keyboard: several items can be typed in a row. -->
      <button type="submit" class="round" [attr.aria-label]="t('Add')" (mousedown)="$event.preventDefault()">
        <app-icon name="plus" [size]="22" [stroke]="2.4" />
      </button>
    </form>
    }
  `,
})
export class QuickAdd {
  private readonly store = inject(Store);
  private readonly ui = inject(UiState);
  protected readonly t = t;
  protected readonly text = signal('');
  /** True on a list whose owner lets you only look (not while the list is still arriving). */
  protected readonly locked = computed(() => !!this.store.list(this.ui.listId()) && !this.store.canAdd(this.ui.listId()));
  protected readonly placeholder = computed(() => wordsFor(this.store.list(this.ui.listId())?.name ?? '').placeholder);

  protected add(event: Event): void {
    event.preventDefault();
    const listId = this.ui.listId();
    if (!listId) return;
    const entry = parseEntry(this.text());
    // With nothing typed, the button opens the full sheet (person, day, repeat).
    if (!entry) return this.ui.openSheet({ listId });
    this.text.set('');
    this.ui.transition(() => this.store.addItem(listId, entry));
  }

  /** A pasted shopping list (several lines) goes straight onto the list, one item per line. */
  protected paste(event: ClipboardEvent): void {
    const listId = this.ui.listId();
    const pasted = event.clipboardData?.getData('text') ?? '';
    if (!listId || !/\n/.test(pasted.trim())) return;
    const entries = parseLines(pasted);
    if (entries.length < 2) return;
    event.preventDefault();
    this.ui.transition(() => this.store.addMany(listId, entries));
    this.ui.showToast(t('Added {n} things', { n: entries.length }));
  }
}
