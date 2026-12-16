import { Component, ElementRef, afterNextRender, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { cleanCode, showCode } from '../format';
import { t } from '../i18n';
import { UiState, type PromptRequest } from '../ui-state';

const EMPTY: PromptRequest = { title: '', text: '', placeholder: '', action: '', maxlength: 30, run: () => {} };

/** A small dialog with one text field: name a new list, rename one, type an invite code, add several things. */
@Component({
  selector: 'app-prompt-dialog',
  host: { class: 'overlay center', '[class.open]': 'open()', '[attr.inert]': "open() ? null : ''" },
  template: `
    <div class="backdrop" (click)="cancel()"></div>
    <form class="modal" role="dialog" aria-modal="true" [attr.aria-label]="view().title" (submit)="accept($event)">
      <h2>{{ view().title }}</h2>
      <p>{{ view().text }}</p>
      <!-- Both fields are always in the page (one is hidden), so the keyboard can open inside the tap. -->
      <input
        #field
        type="text"
        class="modal-field"
        [hidden]="view().multiline"
        [class.code-field]="view().code"
        autocomplete="off"
        autocapitalize="{{ view().code ? 'characters' : 'sentences' }}"
        [attr.autocorrect]="view().code ? 'off' : null"
        [attr.spellcheck]="view().code ? 'false' : null"
        enterkeyhint="done"
        [attr.aria-label]="view().title"
        [attr.maxlength]="view().maxlength"
        [placeholder]="view().multiline ? '' : view().placeholder"
        [value]="text()"
        (input)="onInput($event)"
      />
      <textarea
        #area
        class="modal-field modal-area"
        [hidden]="!view().multiline"
        autocomplete="off"
        autocapitalize="sentences"
        rows="6"
        [attr.aria-label]="view().title"
        [attr.maxlength]="view().maxlength"
        [placeholder]="view().multiline ? view().placeholder : ''"
        [value]="text()"
        (input)="onInput($event)"
      ></textarea>
      <!-- Room for a message is always there, so showing one does not move the buttons. -->
      <p class="modal-error" role="alert">{{ error() }}</p>
      <div class="modal-actions">
        <button type="button" class="btn" (click)="cancel()">{{ t('Cancel') }}</button>
        <button type="submit" class="btn primary" [disabled]="busy()">{{ busy() ? t('One moment…') : view().action }}</button>
      </div>
    </form>
  `,
})
export class PromptDialog {
  private readonly ui = inject(UiState);
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');
  private readonly area = viewChild.required<ElementRef<HTMLTextAreaElement>>('area');
  protected readonly t = t;
  protected readonly open = computed(() => !!this.ui.prompt());
  /** Keeps showing the last question while the dialog fades out. */
  protected readonly view = signal<PromptRequest>(EMPTY);
  protected readonly text = signal('');
  protected readonly error = signal('');
  protected readonly busy = signal(false);

  constructor() {
    effect(() => {
      const request = this.ui.prompt();
      if (!request) return;
      untracked(() => {
        this.view.set(request);
        this.text.set(request.value ?? '');
        this.error.set('');
        this.busy.set(false);
        this.field().nativeElement.value = request.value ?? '';
        this.area().nativeElement.value = request.value ?? '';
      });
    });
    // UiState.ask puts the cursor in the field as part of the tap that opens the dialog.
    afterNextRender(() => {
      this.ui.promptField = this.field().nativeElement;
      this.ui.promptArea = this.area().nativeElement;
    });
  }

  protected onInput(event: Event): void {
    const field = event.target as HTMLInputElement | HTMLTextAreaElement;
    if (this.view().code) {
      const typed = typedCode(field.value, (event as InputEvent).inputType ?? '');
      if (typed !== field.value) {
        // Typing at the end keeps the cursor at the end; fixing a letter in the middle keeps it there.
        const at = field.selectionStart ?? field.value.length;
        const atEnd = at >= field.value.length;
        field.value = typed;
        const caret = atEnd ? typed.length : at;
        field.setSelectionRange(caret, caret);
        // Some Android keyboards move the cursor once more after the text was changed under them.
        setTimeout(() => document.activeElement === field && field.value === typed && field.setSelectionRange(caret, caret));
      }
    }
    this.text.set(field.value);
    this.error.set('');
  }

  protected cancel(): void {
    this.blur();
    this.ui.prompt.set(null);
  }

  protected async accept(event: Event): Promise<void> {
    event.preventDefault();
    const request = this.ui.prompt();
    if (!request || this.busy()) return;
    this.busy.set(true);
    const problem = await request.run(this.text());
    this.busy.set(false);
    if (problem) {
      this.error.set(problem);
      return;
    }
    this.blur();
    // Only closes the question it answered (the answer may have opened another one).
    if (this.ui.prompt() === request) this.ui.prompt.set(null);
  }

  private blur(): void {
    this.field().nativeElement.blur();
    this.area().nativeElement.blur();
  }
}

/**
 * An invite code as it is typed: capitals, and the dash put in by the app ("4K2P" → "4K2P-",
 * "4k2phr" → "4K2P-HR"). While deleting, the dash is not put back, so it can be deleted too.
 */
export function typedCode(value: string, inputType: string): string {
  const code = cleanCode(value);
  if (code.length === 4 && !inputType.startsWith('delete')) return `${code}-`;
  return showCode(code);
}
