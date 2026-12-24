import { BehaviorSubject, combineLatest, from, interval, of } from 'rxjs';
import { catchError, filter, map, mergeMap, scan, take, toArray } from 'rxjs/operators';

from([1, 2, 3, 4]).pipe(filter((x) => x % 2 === 0), map((x) => x * x), scan((a, b) => a + b, 0)).subscribe((x) => console.log(x));
const subject = new BehaviorSubject(1);
const subscription = combineLatest([subject, of('a', 'b')]).subscribe(([n, text]) => console.log(n, text));
subject.next(2);
subscription.unsubscribe();
interval(5).pipe(take(3), mergeMap((n) => of(n, n * 10)), toArray()).subscribe((all) => console.log(all));
of(1).pipe(map(() => { throw new Error('no'); }), catchError((error) => of(error.message))).subscribe(console.log);
