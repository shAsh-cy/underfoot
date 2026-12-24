# 0051: How the fall is chosen and played

Twelve falls with fixed seeds run unseen, and the one with the lowest score is played. The seeds and the world size do not depend on time or on the screen's pixels, so the same result in the same space always falls in the same way.

Decisions:

1. The score asks for names that can be read, files that end lower than they stood, no block in front of a name, and a pile that lies on the ground. A stack that only drops by one row costs more than one that topples.
2. The sides of the scene have no friction. Nothing is drawn there, and blocks that held on to a side seemed to float.
3. A tower has 3.25 units of free turf beside it where the screen allows it. With less, a tower of the usual width could not lie down.
4. A block is turned back when its name goes past 83 degrees, also after a throw.
5. Changed units are on their own layer. They drop to the turf in front and touch nothing else, so the calm result moves nothing but the change.
6. Towers over an uncertain link are not simulated. They tilt by a few degrees over a dashed outline of the change and stay there.
7. The rehearsal runs in slices with a budget of 4 ms and stops when another structure or size replaces it. The first steps of a slice can run before the code is warm, so the budget is half of the 8 ms that a slice may take.
8. Without the physics file, for example offline, the end is drawn: every loose block sinks by one row. With reduced motion the rehearsed end fades in.
9. A fall that takes longer than two and a half seconds costs points, and blocks have more friction than at first. Over 37 results per size, the longest chosen fall went from 6.0 to 4.3 seconds and the median on a wide screen from 3.1 to 2.5 seconds. A brake for slow blocks was tried and dropped, because it stopped blocks that were still tipping and they hung in the air.

`matter-js` is imported by its modules, not by its bundle. The chunk is 17.8 KB with gzip instead of 25.8 KB. The modules have no types of their own, so `matter.d.ts` maps them to the types of the package.
