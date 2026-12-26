/** The objects in kinds. The first that fits wins; the names in the game's files are quite orderly, those of map makers less so. */
export const CHAPTERS: [string, RegExp][] = [
  ['Player starts', /^info_player/i], ['Triggers', /^trigger_/i], ['Sounds', /^sound_/i], ['Points and scripts', /^(func|info|portal|script)_/i],
  ['Lamps and lights', /^light$|lamp|lantern|corona|searchlight|sconce|chand[ae]l|light(post|bulb)|(cage|dome|street)light/i], ['Effects', /^((animate|static)_)?fx_/i],
  ['Plants and rocks', /natural|haystack|yucca|shrub|(^|[_-])(bush|tree|rock|plant|grass|hedge(?!hog)|palm)/i],
  ['Submarine', /^static_(uboat|submodels)_/i], ['Vehicles', /vehicle|sdkfz|jeep|truck|halftrack|airplane|wagon|produce_?cart|(^|[_-])(cars?|(?<!(welding|and)[_-])tank|boat|bike|train|mercedes)([_-]|$)/i],
  ['Soldiers', /^(ai|posed)_|deadbod|dead-|^test_(prototype|wehr|headless)/i],
  ['Containers and tools', /crate|cask|basket|bucket|barrel|toolbox|trunk|jug|canteen|ceramic|flourbag|(^|[_-])pots?([_-]|$)|hammer|shovel|pitchfork|wrench|screwdriver|plunger|wirecutters|metal-f|cablespool|welding/i],
  ['Weapons and defences', /weapon|^ammo|ammo_?box|obstacle_(?!rubble|ramp)|sand_?bag|barb_?wire|hedgehog|mg42|88shell|bangalore|explosive|detpack|detonator|radiobomb|torpedo|grenade|flaregun|bomb/i],
  ['Furniture', /furniture|chair|table(?!t)|couch|sofa|desk|cabinet|dresser|shelf|shelves|wardrobe|vanity|bench|stool|hutch|toilet|piano|hanging[_-]stand|(^|[_-])(single|double|bunk)?_?bed([_-]|$)/i],
  ['Building parts', /signpost|flag|banner|rubble|ramp|bell$|(^|[_-])(window|door|fence|gate|railing|stairs|pillar|beam)/i],
  ['Small things', /^(static_(items?|decor|equipment|food|microphone|projector|attached)|interactobject|item|animate_(item|equipment)|equipment)/i], ['Other', /./]];
export const kindOf = (name: string) => CHAPTERS.find(x => x[1].test(name))![0];
/** Objects of the user's own have a kind of their own, first in the list. */
export const MINE = 'My objects', chapterOf = (c: { name: string; own?: boolean }) => c.own ? MINE : kindOf(c.name), ALL = [MINE, ...CHAPTERS.map(x => x[0])];
const NAMES: Record<string, string> = {
  light: 'Light', info_player_start: 'Single player start', info_player_deathmatch: 'Free for all start', info_player_allied: 'Allies start', info_player_axis: 'Axis start', info_player_intermission: 'View between rounds',
  info_null: 'Point to aim at', info_notnull: 'Point to aim at, kept in the game', info_waypoint: 'Stop on a path', info_splinepath: 'Point of a curved path', info_vehiclepoint: 'Stop on a path for vehicles', info_pathnode: 'Point soldiers walk along', info_grenadehint: 'Spot to throw grenades through',
  ai_actor: 'Soldier, any model', sound_speaker: 'Sound', sound_randomspeaker: 'Sound, now and then', script_model: 'Model moved by a script', script_origin: 'Point for scripts',
  func_exploder: 'Explosion', func_viewjitter: 'Shaking view', func_teleportdest: 'Where a teleporter leads', portal_surface: 'Screen or mirror', portal_camera: 'Camera for a screen',
  trigger_multiple: 'Trigger, every time', trigger_multipleall: 'Trigger, for everyone inside', trigger_use: 'Trigger, press Use', trigger_useonce: 'Trigger, press Use once', trigger_relay: 'Trigger, passes a signal on', trigger_hurt: 'Trigger, hurts players', trigger_push: 'Trigger, pushes players', trigger_pushany: 'Trigger, pushes any way', trigger_pushobject: 'Trigger, for pushed objects', trigger_teleport: 'Teleporter', trigger_changelevel: 'Trigger, ends the map', trigger_save: 'Trigger, saves the game', trigger_secret: 'Trigger, secret found', trigger_clickitem: 'Trigger, for binoculars', trigger_vehicle: 'Trigger, for vehicles',
  func_door: 'Door that slides', func_rotatingdoor: 'Door that turns', func_window: 'Window that breaks', func_ladder: 'Ladder', func_crate: 'Crate that breaks', func_barrel: 'Barrel' };
/** What people call it. Letters and digits in front, as in bb21_, are how makers of maps mark their files. */
export const nice = (n: string) => { if (NAMES[n]) return NAMES[n]; const s = n.replace(/^(static|interactobject|playerweapon|turretweapon|vehicles?|ai|posed|animate|fx|equipment)_/i, '').replace(/^(?!mg42)[a-z]{2,3}\d\d_/i, '').replace(/^(fx|furniture|lamp|natural|items?|decor|obstacle|vehicles?|uboat|submodels|equipment|weapon|deadbodies|farm|town|food|miscobj)_/i, '').replace(/[_-]+/g, ' ').replace(/\bgeman\b/i, 'German').replace(/\bwehrmact\b/i, 'Wehrmacht').replace(/\b(german|us|mg42|allied)\b/gi, w => w.length === 2 || /^mg/i.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)).trim(); return s ? s[0].toUpperCase() + s.slice(1) : n; };
/** Two things of one name differ in what stands in front of it. The one that just stands there needs no word. */
const SORT: [RegExp, string][] = [[/^static_/i, ''], [/^animate_/i, 'moves'], [/^vehicle_/i, 'can drive'], [/^posed_/i, 'in a pose'], [/^ai_/i, 'soldier'], [/^(playerweapon|item)_/i, 'to pick up'], [/^turretweapon_/i, 'to fire'], [/^interactobject_/i, 'can be shot'], [/^(fx|equipment)_/i, 'effect']];
export const sortOf = (n: string) => SORT.find(x => x[0].test(n))?.[1] ?? n;
/** The first words of its description, without the keys. */
export const aboutOf = (doc: string) => doc.split(/\n\s*"|\n\s*\n/)[0].replace(/^\s*".*$/s, '').replace(/\s+/g, ' ').replace(/[=*-]{3,}/g, '').trim().slice(0, 240);
