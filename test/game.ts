/** The game's files are not part of this repo. Tests that need them are skipped without them. */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, sep } from 'node:path';
const above = fileURLToPath(new URL('../../', import.meta.url));
export const GAME = (process.env.MOH_DIR || above).replace(/[\\/]*$/, sep), MAPS = (process.env.MAPS || join(above, 'MOHTools/maps')).replace(/[\\/]*$/, sep);
/** Pass as options of a test. */
export const needsGame = { skip: !existsSync(join(GAME, 'main/Pak5.pk3')) && 'needs the game' }, needsMaps = { skip: !existsSync(join(MAPS, 'MP/mohdm6.map')) && 'needs the .map sources of MOHTools' };
