import {
  trigger,
  transition,
  style,
  query,
  animate
} from '@angular/animations';

export const slideInAnimation = trigger('routeAnimations', [
  transition('* <=> *', [
    style({ position: 'relative' }),
    query(':enter', [
      style({ 
        opacity: 0,
        transform: 'translateY(8px)'
      })
    ], { optional: true }),
    query(':enter', [
      animate('300ms cubic-bezier(0.16, 1, 0.3, 1)', style({ 
        opacity: 1,
        transform: 'translateY(0)'
      }))
    ], { optional: true })
  ])
]);
