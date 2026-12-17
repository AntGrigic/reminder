import { Component, ElementRef, afterNextRender, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { addDays, dayLabel, localDateTime, minutesLabel, money, parsePrice, remindLabel, weekend } from '../format';
import { t } from '../i18n';
import type { Repeat } from '../models';
import { toItemPhoto } from '../photo';
import { Reminders } from '../reminders';
import { SECTIONS, guessSection, sectionName } from '../sections';
import { Store } from '../store';
import { UiState, type SheetRequest } from '../ui-state';
import { isShopping } from '../words';
import { Avatar } from './avatar';
import { Icon } from './icon';

/**
 * The "New reminder" bottom sheet (also used to edit one).
 * It is always in the page and slides in with a transform, and every section has a fixed height
 * (the rows of lists and people scroll sideways), so opening it or picking something never moves
 * anything else around.
 */
@Component({
  selector: 'app-item-sheet',
  imports: [Icon, Avatar],
  host: { class: 'overlay', '[class.open]': 'open()', '[attr.inert]': "open() ? null : ''" },
  template: `
    <div class="backdrop" (click)="close()"></div>
    <!-- novalidate: the browser's own "value too early" bubble would block saving without saying why; save() checks instead. -->
    <form class="sheet" role="dialog" aria-modal="true" novalidate [attr.aria-label]="title()" (submit)="save($event)">
      <div class="grabber" aria-hidden="true"></div>
      <div class="sheet-head">
        @if (editing()) {
          <button type="button" class="sheet-btn danger" [attr.aria-label]="t('Delete this reminder')" (click)="remove()">
            <app-icon name="trash" />
          </button>
        } @else {
          <span></span>
        }
        <h2>{{ title() }}</h2>
        <button type="button" class="sheet-btn" [attr.aria-label]="t('Close')" (click)="close()"><app-icon name="x" [stroke]="2" /></button>
      </div>

      <div class="sheet-body" #body>
        <div class="group">
          <label class="label" for="what">{{ t('What needs doing') }}</label>
          <input
            #what
            id="what"
            class="what"
            type="text"
            autocomplete="off"
            autocapitalize="sentences"
            enterkeyhint="done"
            maxlength="80"
            [placeholder]="t('Buy milk')"
            [value]="text()"
            (input)="text.set(value($event))"
          />
          <input
            class="note"
            type="text"
            autocomplete="off"
            enterkeyhint="done"
            maxlength="80"
            [placeholder]="t('Add a note (optional)')"
            [attr.aria-label]="t('Note')"
            [value]="note()"
            (input)="note.set(value($event))"
          />
        </div>

        <div class="group">
          <span class="label">{{ t('List') }}</span>
          <div class="chips">
            @for (l of lists(); track l.id) {
              <button type="button" class="chip" [class.on]="listId() === l.id" [attr.aria-pressed]="listId() === l.id" (click)="pickList(l.id)">
                {{ l.name }}
              </button>
            }
          </div>
        </div>

        <div class="group">
          <span class="label">{{ t('Who does it') }}</span>
          <div class="chips">
            <button type="button" class="chip" [class.on]="!assignee()" [attr.aria-pressed]="!assignee()" (click)="assignee.set('')">{{ t('Anyone') }}</button>
            @for (p of people(); track p.uid) {
              <button
                type="button"
                class="chip person"
                [class.on]="assignee() === p.uid"
                [style.--c]="p.color"
                [attr.aria-pressed]="assignee() === p.uid"
                (click)="assignee.set(p.uid)"
              >
                <app-avatar [person]="p" [size]="24" />{{ p.short }}
              </button>
            }
          </div>
        </div>

        <div class="group" [class.off]="!!repeat()" [attr.inert]="repeat() ? '' : null">
          <span class="label">{{ t('When') }}</span>
          <div class="chips">
            @for (d of days(); track d.date) {
              <button type="button" class="chip" [class.on]="due() === d.date" [attr.aria-pressed]="due() === d.date" (click)="pickDue(d.date)">
                {{ d.label }}
              </button>
            }
            <label class="chip" [class.on]="customDue()">
              <app-icon name="calendar" [size]="18" />{{ customDue() ? dueLabel() : '' }}
              <input type="date" [attr.aria-label]="t('Pick a date')" [value]="due()" [min]="store.today()" (change)="due.set(value($event))" />
            </label>
          </div>
        </div>

        <div class="group">
          <span class="label">{{ t('Repeat') }}</span>
          <div class="tabs">
            @for (r of repeats; track r.value) {
              <button type="button" [class.on]="repeat() === r.value" [attr.aria-pressed]="repeat() === r.value" (click)="repeat.set(r.value)">
                {{ t(r.label) }}
              </button>
            }
          </div>
          <!-- Always there (dimmed until it applies), so picking a repeat moves nothing. -->
          <button
            type="button"
            class="check"
            role="switch"
            [class.on]="rotate() && canRotate()"
            [class.off]="!canRotate()"
            [disabled]="!canRotate()"
            [attr.aria-checked]="rotate() && canRotate()"
            (click)="rotate.set(!rotate())"
          >
            <span class="box"><app-icon name="check" [size]="14" [stroke]="3" /></span>
            <span class="clip">{{ t('Take turns: it passes to the next person each time') }}</span>
          </button>
        </div>

        <div class="group">
          <span class="label">{{ t('Remind me') }}</span>
          <div class="chips rows">
            @for (m of presets; track m) {
              <button type="button" class="chip" [class.on]="remindIn() === m" [attr.aria-pressed]="remindIn() === m" (click)="pickMinutes(m)">
                {{ minutes(m) }}
              </button>
            }
            <!-- Any other number of minutes: typed straight into the chip. -->
            <label class="chip field" [class.on]="customMinutes()">
              <input
                type="text"
                inputmode="numeric"
                autocomplete="off"
                enterkeyhint="done"
                maxlength="4"
                placeholder="…"
                [attr.aria-label]="t('Remind me in this many minutes')"
                [value]="typed()"
                (input)="typeMinutes(value($event))"
              />min
            </label>
            <!-- A day and time: the chip is a real date-and-time field, so the phone's own picker opens. -->
            <label class="chip" [class.on]="!!remindAt()">
              <app-icon name="clock" [size]="18" />{{ remindAt() ? atLabel() : t('At a time') }}
              <input type="datetime-local" [attr.aria-label]="t('Remind me at a day and time')" [value]="atValue()" [min]="nowValue()" (change)="pickTime(value($event))" />
            </label>
          </div>
          <span class="muted-xs hint">{{ remindHint() }}</span>
        </div>

        <div class="group">
          <span class="label">{{ t('How many and price') }}</span>
          <div class="amount">
            <div class="stepper">
              <button type="button" [attr.aria-label]="t('One less')" [disabled]="qty() <= 1" (click)="step(-1)"><app-icon name="minus" [size]="18" [stroke]="2.4" /></button>
              <output [attr.aria-label]="t('How many')">{{ qty() }}</output>
              <button type="button" [attr.aria-label]="t('One more')" [disabled]="qty() >= 99" (click)="step(1)"><app-icon name="plus" [size]="18" [stroke]="2.4" /></button>
            </div>
            <label class="price">
              <span>€</span>
              <input
                #price
                type="text"
                inputmode="decimal"
                autocomplete="off"
                enterkeyhint="done"
                maxlength="8"
                placeholder="0.00"
                [attr.aria-label]="t('Price of one, in euros')"
                [value]="priceText()"
                (input)="priceText.set(value($event))"
              />
              <span class="muted-xs">{{ t('each') }}</span>
            </label>
          </div>
          <span class="muted-xs hint">{{ priceHint() }}</span>
        </div>

        <!-- Shop sections only mean something on a shopping list; elsewhere the row stays, dimmed. -->
        <div class="group" [class.off]="!shopping()" [attr.inert]="shopping() ? null : ''">
          <span class="label">{{ t('Where in the shop') }}</span>
          <div class="chips">
            <button type="button" class="chip" [class.on]="!section()" [attr.aria-pressed]="!section()" (click)="section.set('')">{{ t('Automatic') }}</button>
            @for (s of sections; track s) {
              <button type="button" class="chip" [class.on]="section() === s" [attr.aria-pressed]="section() === s" (click)="section.set(s)">
                {{ sectionName(s) }}
              </button>
            }
          </div>
        </div>

        <div class="group">
          <span class="label">{{ t('Priority and picture') }}</span>
          <div class="extras">
            <button type="button" class="chip" [class.on]="urgent()" [attr.aria-pressed]="urgent()" (click)="urgent.set(!urgent())">
              <app-icon name="flag" [size]="18" />{{ t('Urgent') }}
            </button>
            <button type="button" class="chip" [disabled]="busy()" (click)="picker.click()">
              <app-icon name="camera" [size]="18" />{{ photo() ? t('Change picture') : t('Add picture') }}
            </button>
            <!-- The preview's place is always kept, so adding a picture moves nothing. -->
            <button type="button" class="preview" [class.none]="!photo()" [disabled]="!photo()" [attr.aria-label]="t('Remove the picture')" (click)="photo.set('')">
              @if (photo()) {
                <img [src]="photo()" alt="" />
                <span><app-icon name="x" [size]="12" [stroke]="3" /></span>
              }
            </button>
          </div>
          <input #picker type="file" accept="image/*" hidden (change)="pick(picker)" />
        </div>
      </div>

      <div class="sheet-foot">
        <button type="submit" class="btn primary big" [class.dim]="!valid()">{{ saveLabel() }}</button>
      </div>
    </form>
  `,
})
export class ItemSheet {
  protected readonly store = inject(Store);
  private readonly ui = inject(UiState);
  private readonly reminders = inject(Reminders);
  private readonly body = viewChild.required<ElementRef<HTMLElement>>('body');
  private readonly what = viewChild.required<ElementRef<HTMLInputElement>>('what');
  private readonly price = viewChild.required<ElementRef<HTMLInputElement>>('price');
  protected readonly t = t;
  protected readonly sectionName = sectionName;
  protected readonly sections = SECTIONS;
  protected readonly repeats: { value: Repeat; label: string }[] = [
    { value: '', label: 'Never' },
    { value: 'daily', label: 'Daily' },
    { value: 'weekly', label: 'Weekly' },
    { value: 'monthly', label: 'Monthly' },
  ];

  /** Quick choices for "remind me in", in minutes. */
  protected readonly presets = [10, 15, 30, 60];
  protected readonly minutes = minutesLabel;

  protected readonly open = computed(() => !!this.ui.sheet());
  // The fields keep their values while the sheet slides away, so it does not change as it closes.
  protected readonly editing = signal(false);
  protected readonly text = signal('');
  protected readonly note = signal('');
  protected readonly listId = signal<string | null>(null);
  protected readonly assignee = signal('');
  protected readonly due = signal('');
  protected readonly repeat = signal<Repeat>('');
  /** A reminder is either "in this many minutes" or "at this moment" (milliseconds); both 0 = none. */
  protected readonly remindIn = signal(0);
  protected readonly remindAt = signal(0);
  /** What is typed in the "other minutes" chip. */
  protected readonly typed = signal('');
  protected readonly qty = signal(1);
  protected readonly priceText = signal('');
  /** '' = let the app pick the shop section from the name. */
  protected readonly section = signal('');
  protected readonly photo = signal('');
  protected readonly urgent = signal(false);
  protected readonly rotate = signal(false);
  protected readonly busy = signal(false);

  /** The lists you can add to (and the one the edited item is on). */
  protected readonly lists = computed(() => {
    const current = this.ui.sheet()?.edit?.listId;
    return (this.store.lists() ?? []).filter((l) => l.id === current || this.store.canAdd(l.id));
  });
  private readonly list = computed(() => this.store.list(this.listId()));
  protected readonly shopping = computed(() => isShopping(this.list()?.name ?? ''));
  protected readonly people = computed(() => {
    const list = this.list();
    return list ? this.store.membersOf(list) : [];
  });
  /** Taking turns needs something that repeats and someone to take turns with. */
  protected readonly canRotate = computed(() => !!this.repeat() && this.people().length > 1);
  protected readonly days = computed(() => {
    const today = this.store.today();
    const tomorrow = addDays(today, 1);
    const saturday = weekend(today);
    const days = [
      { label: t('Today'), date: today },
      { label: t('Tomorrow'), date: tomorrow },
    ];
    // "Weekend" is only its own choice when it is neither today nor tomorrow.
    if (saturday !== today && saturday !== tomorrow) days.push({ label: t('Weekend'), date: saturday });
    return days;
  });
  protected readonly customDue = computed(() => !!this.due() && !this.days().some((d) => d.date === this.due()));
  protected readonly dueLabel = computed(() => dayLabel(this.due(), this.store.today()));
  protected readonly customMinutes = computed(() => this.remindIn() > 0 && !this.presets.includes(this.remindIn()));
  protected readonly atLabel = computed(() => remindLabel(this.remindAt(), this.store.today()));
  protected readonly atValue = computed(() => (this.remindAt() ? localDateTime(this.remindAt()) : ''));
  protected readonly remindHint = computed(() => {
    if (!this.remindIn() && !this.remindAt()) return t('No reminder.');
    const when = this.remindIn() ? t('in {time}', { time: minutesLabel(this.remindIn()) }) : this.atLabel();
    return `${this.reminders.available ? t('Your phone rings') : t('Rings on your Android phone')}: ${when}`;
  });
  protected readonly priceHint = computed(() => {
    const price = parsePrice(this.priceText());
    if (!price) return this.priceText().trim() ? t('That is not a price.') : t('No price.');
    return this.qty() > 1 ? t('{n} × {price} = {total}', { n: this.qty(), price: money(price), total: money(price * this.qty()) }) : t('Counts toward the list total.');
  });
  protected readonly valid = computed(() => !!this.text().trim() && !!this.list());
  protected readonly title = computed(() => (this.editing() ? t('Edit reminder') : t('New reminder')));
  protected readonly saveLabel = computed(() => {
    if (this.editing()) return t('Save changes');
    const name = this.list()?.name;
    return name ? t('Add to {list}', { list: name }) : t('Add');
  });

  constructor() {
    effect(() => {
      const request = this.ui.sheet();
      if (request) untracked(() => this.load(request));
    });
    // UiState.openSheet puts the cursor in the field as part of the tap that opens the sheet.
    afterNextRender(() => (this.ui.sheetField = this.what().nativeElement));
  }

  protected value(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected close(): void {
    // Puts the keyboard away together with the sheet.
    (document.activeElement as HTMLElement | null)?.blur();
    this.ui.sheet.set(null);
  }

  protected pickList(id: string): void {
    this.listId.set(id);
    // Someone who is not on the newly picked list cannot be the one doing it.
    if (!this.people().some((p) => p.uid === this.assignee())) this.assignee.set('');
  }

  /** The earliest moment the time picker offers: now. */
  protected nowValue(): string {
    return localDateTime(Date.now());
  }

  /** Tapping the choice that is already picked clears it again. */
  protected pickMinutes(minutes: number): void {
    this.remindIn.set(this.remindIn() === minutes ? 0 : minutes);
    this.remindAt.set(0);
    this.typed.set('');
  }

  protected typeMinutes(text: string): void {
    const digits = text.replace(/\D/g, '').slice(0, 4);
    this.typed.set(digits);
    this.remindIn.set(Math.min(Number(digits) || 0, 7 * 24 * 60));
    this.remindAt.set(0);
  }

  protected pickTime(value: string): void {
    const at = value ? new Date(value).getTime() : 0;
    this.remindAt.set(Number.isFinite(at) ? at : 0);
    this.remindIn.set(0);
    this.typed.set('');
  }

  /** Tapping the day that is already picked clears it again. */
  protected pickDue(date: string): void {
    this.due.set(this.due() === date ? '' : date);
  }

  protected step(by: number): void {
    this.qty.set(Math.min(Math.max(this.qty() + by, 1), 99));
  }

  protected async pick(picker: HTMLInputElement): Promise<void> {
    const file = picker.files?.[0];
    picker.value = ''; // so the same picture can be picked again later
    if (!file) return;
    this.busy.set(true);
    try {
      this.photo.set(await toItemPhoto(file));
    } catch (e) {
      this.ui.showToast(e instanceof Error ? e.message : t('Could not use that picture'));
    } finally {
      this.busy.set(false);
    }
  }

  protected save(event: Event): void {
    event.preventDefault();
    const listId = this.listId();
    const list = this.list();
    if (!this.valid() || !listId || !list) {
      this.ui.showToast(this.lists().length ? t('Type what needs doing first') : t('Make a list first'));
      return;
    }
    const remindAt = this.remindIn() ? Date.now() + this.remindIn() * 60000 : this.remindAt();
    if (remindAt && remindAt <= Date.now()) {
      this.ui.showToast(t('That reminder time has already passed'));
      return;
    }
    if (this.priceText().trim() && !parsePrice(this.priceText())) {
      this.ui.showToast(t('That is not a price.'));
      return;
    }
    const input = {
      text: this.text(),
      note: this.note(),
      assignee: this.assignee(),
      due: this.due(),
      repeat: this.repeat(),
      remindAt,
      qty: this.qty(),
      price: parsePrice(this.priceText()),
      section: this.shopping() ? this.section() || guessSection(this.text()) : '',
      photo: this.photo(),
      urgent: this.urgent(),
      rotate: this.rotate() && this.canRotate(),
    };
    const edit = this.ui.sheet()?.edit;
    // What you may do here can change while the sheet is open (the list's owner decides it).
    if (!this.store.canAdd(listId) || (edit && !this.store.canChange(edit))) {
      this.close();
      this.ui.cannot(edit?.listId ?? listId);
      return;
    }
    this.close();
    // Rows glide to their place instead of jumping (see UiState.transition).
    this.ui.transition(() => {
      if (edit) this.store.updateItem(edit, listId, input);
      else this.store.addItem(listId, input);
    });
    this.ui.rememberList(listId);
    this.ui.showToast(edit ? t('Changes saved') : t('Added to {list}', { list: list.name }));
    // The first reminder is when Android asks whether this app may show notifications.
    if (remindAt) {
      void this.reminders.allow().then((allowed) => {
        if (!allowed) this.ui.showToast(t('Notifications are off for Reminder. Turn them on in Android settings.'));
      });
    }
  }

  protected remove(): void {
    const item = this.ui.sheet()?.edit;
    if (!item) return;
    if (!this.store.canChange(item)) {
      this.close();
      this.ui.cannot(item.listId);
      return;
    }
    this.ui.confirm.set({
      title: t('Delete this reminder?'),
      text: t('It disappears for everyone on the list.'),
      action: t('Delete'),
      run: () => {
        this.close();
        this.ui.transition(() => this.store.deleteItem(item));
        this.ui.showToast(t('Reminder deleted'));
      },
    });
  }

  private load(request: SheetRequest): void {
    const item = request.edit;
    const lists = this.lists();
    const wanted = item?.listId ?? request.listId ?? this.ui.lastList();
    this.editing.set(!!item);
    this.text.set(item?.text ?? '');
    this.note.set(item?.note ?? '');
    this.listId.set(lists.find((l) => l.id === wanted)?.id ?? lists[0]?.id ?? null);
    this.assignee.set(item && this.people().some((p) => p.uid === item.assignee) ? item.assignee : '');
    this.due.set(item?.due ?? '');
    this.repeat.set(item?.repeat ?? '');
    this.remindIn.set(0);
    this.remindAt.set(item ? this.store.reminder(item) : 0);
    this.typed.set('');
    this.qty.set(item?.qty ?? 1);
    this.priceText.set(item?.price ? item.price.toFixed(2) : '');
    this.section.set(item?.section ?? '');
    this.photo.set(item?.photo ?? '');
    this.urgent.set(item?.urgent ?? false);
    this.rotate.set(item?.rotate ?? false);
    this.what().nativeElement.value = item?.text ?? '';
    this.price().nativeElement.value = this.priceText();
    this.body().nativeElement.scrollTop = 0;
  }
}
