import { Component, computed, inject } from '@angular/core';
import { dateStr, dayLabel, timeLabel } from '../format';
import { did, t } from '../i18n';
import { Store, type Activity as Entry } from '../store';
import { UiState } from '../ui-state';
import { wordsFor } from '../words';

interface Day {
  label: string;
  entries: { id: string; color: string; who: string; did: string; what: string; list: string; listId: string; time: string }[];
}

const LIMIT = 60;

/** Who added or ticked what, across all your lists, newest first. */
@Component({
  selector: 'app-activity',
  host: { class: 'screen' },
  template: `
    <header class="pagebar"><h1>{{ t('Activity') }}</h1></header>

    @if (store.lists()) {
      @for (day of days(); track day.label) {
        <section class="block tight">
          <h2 class="label">{{ day.label }}</h2>
          <div>
            @for (e of day.entries; track e.id) {
              <button type="button" class="event row" (click)="ui.openList(e.listId)">
                <span class="dot" [style.background]="e.color"></span>
                <span class="event-text">
                  <span class="clip"><b>{{ e.who }}</b> {{ e.did }} {{ e.what }}</span>
                  <span class="muted-xs clip">{{ e.list }}</span>
                </span>
                <span class="muted-xs">{{ e.time }}</span>
              </button>
            }
          </div>
        </section>
      } @empty {
        <p class="empty tall">{{ t('Nothing has happened yet. When someone adds or ticks something, it shows up here.') }}</p>
      }
    }
  `,
})
export class Activity {
  protected readonly store = inject(Store);
  protected readonly ui = inject(UiState);
  protected readonly t = t;

  protected readonly days = computed(() => {
    const today = this.store.today();
    const days: Day[] = [];
    for (const entry of this.store.activity(null, LIMIT)) {
      const label = dayLabel(dateStr(new Date(entry.at)), today);
      let day = days[days.length - 1];
      if (!day || day.label !== label) days.push((day = { label, entries: [] }));
      day.entries.push(this.view(entry));
    }
    return days;
  });

  private view(entry: Entry): Day['entries'][number] {
    const person = this.store.person(entry.who);
    const list = this.store.list(entry.listId);
    const kind = entry.kind === 'nudged' ? 'nudged' : entry.kind === 'done' ? wordsFor(list?.name ?? '').verb : 'added';
    return {
      id: entry.id,
      color: person.color,
      who: person.short,
      did: did(kind, person.me),
      what: entry.text,
      list: list?.name ?? '',
      listId: entry.listId,
      time: timeLabel(entry.at),
    };
  }
}
