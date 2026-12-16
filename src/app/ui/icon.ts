import { Component, computed, input } from '@angular/core';
import { ICONS, type IconName } from '../icons';

@Component({
  selector: 'app-icon',
  host: { class: 'icon' },
  template: `<svg
    [attr.width]="size()"
    [attr.height]="size()"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    [attr.stroke-width]="stroke()"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path [attr.d]="path()" />
  </svg>`,
})
export class Icon {
  readonly name = input.required<IconName>();
  readonly size = input(20);
  readonly stroke = input(1.8);
  protected readonly path = computed(() => ICONS[this.name()]);
}
