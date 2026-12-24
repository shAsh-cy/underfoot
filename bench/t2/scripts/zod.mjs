import * as z from 'zod';

const Player = z.object({ username: z.string().min(2), xp: z.number().int().optional() });
console.log(Player.parse({ username: 'billie', xp: 100 }));
const result = Player.safeParse({ username: 'b', xp: '100' });
console.log(result.success, result.error.issues.length);
const Shape = z.union([z.array(z.enum(['a', 'b'])), z.string().transform((text) => text.length)]);
console.log(Shape.parse(['a']), Shape.parse('four'));
