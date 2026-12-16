import { Component, computed, input } from '@angular/core';
import type { Person } from '../models';

/**
 * A person as a circle: their own picture when they chose one, otherwise their first letter on
 * their color. A picture keeps a thin ring in the person's color, so "who ticked this" still
 * reads from the color alone.
 */
@Component({
  selector: 'app-avatar',
  host: {
    class: 'avatar',
    '[class.mine]': 'person().me',
    '[class.photo]': '!!person().photo',
    '[style.--c]': 'person().color',
    '[style.background-color]': 'person().color',
    '[style.background-image]': 'image()',
    '[style.width.px]': 'size()',
    '[style.height.px]': 'size()',
    '[style.font-size.px]': 'size() * 0.43',
    'aria-hidden': 'true',
  },
  template: `{{ person().photo ? '' : person().initial }}`,
})
export class Avatar {
  readonly person = input.required<Person>();
  readonly size = input(28);
  protected readonly image = computed(() => (this.person().photo ? `url("${this.person().photo}")` : null));
}
