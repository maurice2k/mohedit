import type { EntClass } from './assets.ts';
/**
 * The entities the game knows but has no model for: lights, player starts, triggers, doors, sounds and so on. The game's
 * files don't describe them, so without this list nobody could pick them. Where entdefs.pk3 from the mapping tools is
 * there, its descriptions win. A key at the start of a line in quotes is offered in the panel.
 */
type V = [number, number, number]; type Size = [V, V] | null;
const cube = (n: number): Size => [[-n, -n, -n], [n, n, n]], person: Size = [[-16, -16, 0], [16, 16, 96]], brush: Size = null;
const RED: V = [1, 0, 0], BLUE: V = [0, 0.25, 0.5], GREY: V = [0.75, 0.75, 0.75], SCRIPT: V = [0, 0.5, 1], SOUND: V = [0, 0.75, 0.75], POINT: V = [0, 0.5, 0], VIEW: V = [1, 0, 1];
/* 'x' is an option without a meaning. The place in the list is the bit in spawnflags. */
const WHO = ['x', 'x', 'Not for players', 'Also for AI', 'Also for projectiles'], USERS = WHO.slice(0, 4), DOOR = ['Starts open', 'x', 'Not linked to touching doors', 'Not for players', 'Not for AI', 'Stays until used again', 'Opens when someone is near', 'Only opens when triggered'];
const THREAD = '"setthread" script thread to start, "file.scr::thread" for one in another file', ONOFF = '"triggerable" and "nottriggerable" switch it on and off', AIM = '"angle" only fires for someone facing this way\n"cone" how exactly they have to face it, in degrees (60)';
const START = '"angle" the way the player looks', NOISE = '"noise" the sound\n"volume" how loud (1)\n"channel" 0 automatic, 1 weapon, 2 voice, 3 item, 4 body';
const DOORS = 'Touching doors open together unless told otherwise.\n"speed" how fast it moves\n"wait" seconds until it closes again\n"health" can be shot open if set\n"key" the item that opens it\n"dmg" damage to whoever is in the way\n"targetname" its name, for triggers';
const REPEAT = `"target" what it sets off\n${THREAD}\n"wait" seconds before it can fire again\n"delay" seconds between touching and firing\n"cnt" how often it can fire\n"health" has to be shot instead of touched if set\n${AIM}\n${ONOFF}`;
const PUSH = `"speed" how hard it pushes (1000)\n"target" pushes towards this instead\n${ONOFF}`, USE = `"target" what it sets off\n${THREAD}\n${ONOFF}`;
const LIST: [string, V, Size, string[], string][] = [
  ['light', [0.75, 0.5, 0], cube(8), ['Fades evenly', 'Not on things', 'Shadows on things', 'Only on things'], 'Gives light but cannot be seen itself.\n"light" how bright (300)\n"_color" red, green and blue from 0 to 1\n"target" shines at this like a spotlight\n"radius" how wide the spotlight is at its target'],
  ['info_player_start', [0.75, 0.75, 0], person, [], `Where the player starts in single player maps.\n${START}`],
  ['info_player_deathmatch', [0.6, 1, 0.6], person, [], `A place to start in Free for all.\n${START}`],
  ['info_player_allied', [0.75, 0.75, 1], person, [], `A place for the Allies to start in team games.\n${START}`],
  ['info_player_axis', [1, 0.75, 0.75], person, [], `A place for the Axis to start in team games.\n${START}`],
  ['info_player_intermission', [0.75, 0.75, 0.5], person, [], 'The view everyone gets between two rounds.\n"angles" the way it looks'],
  ['info_null', POINT, cube(4), [], 'A point to aim at, for example for a spotlight.\n"targetname" its name'],
  ['info_notnull', POINT, cube(4), [], 'A point to aim at that stays there during the game.\n"targetname" its name'],
  ['info_waypoint', POINT, cube(8), [], 'A stop on a path for moving objects.\n"targetname" its name\n"target" the next stop'],
  ['info_splinepath', [0.2, 0.5, 1], cube(16), [], 'A point of a curved path, for example for cameras.\n"targetname" its name\n"target" the next point'],
  ['info_vehiclepoint', [0.15, 0.5, 0.25], cube(8), ['Starts to brake', 'Starts to skid', 'Stops skidding'], 'A stop on a path for vehicles.\n"targetname" its name\n"target" the next stop'],
  ['info_pathnode', VIEW, [[-16, -16, 0], [16, 16, 32]], ['Not linked', 'Crouch here', 'Cover', 'Concealment', 'Corner on the left', 'Corner on the right', 'Sniper', 'Crate'], 'Soldiers find their way along these points. Put them wherever they should be able to walk.'],
  ['info_grenadehint', [0.5, 0.5, 0.5], cube(8), [], 'Tells soldiers that a grenade can be thrown through here.'],
  ['ai_actor', [0.5, 1, 1], [[-16, -16, 0], [16, 16, 92]], [], 'A soldier or another person.\n"model" what they look like\n"targetname" the name for scripts'],
  ['sound_speaker', SOUND, cube(8), ['Plays all the time', 'Plays all the time once switched on', 'Not for players', 'Also for AI', 'Also for projectiles', 'Switches on and off'], `Plays a sound here.\n${NOISE}\n${THREAD}`],
  ['sound_randomspeaker', SOUND, cube(8), WHO, `Plays a sound every now and then.\n${NOISE}\n"mindelay" shortest wait in seconds (3)\n"maxdelay" longest wait in seconds (10)\n"chance" how likely it plays, 0 to 1 (1)`],
  ['script_object', SCRIPT, brush, ['Not solid'], 'Blocks that a script can move, turn, hide or remove.\n"targetname" the name for the script'],
  ['script_model', SCRIPT, [[0, 0, 0], [0, 0, 0]], ['Not solid', 'Always drawn'], 'A model that a script can move and animate.\n"model" what it looks like\n"targetname" the name for the script'],
  ['script_origin', RED, cube(8), [], 'A point for scripts. Things bound to it turn around it.\n"targetname" the name for the script'],
  ['script_door', SCRIPT, brush, DOOR, `A door that a script moves.\n${DOORS}`],
  ['script_skyorigin', RED, brush, [], 'The middle of a sky built from blocks.'],
  ['func_door', BLUE, brush, DOOR, `A door that slides.\n"angle" the way it slides, -1 up, -2 down\n"lip" how much of it stays visible\n${DOORS}`],
  ['func_rotatingdoor', BLUE, brush, ['Starts open', 'Opens the other way', ...DOOR.slice(2)], `A door that swings. Put a block with the origin texture where its hinges are.\n${DOORS}`],
  ['func_ladder', GREY, brush, [], 'A space in which players can climb.\n"angle" the way they face on it'],
  ['func_window', BLUE, brush, ['Blocks the way when broken'], 'Glass that breaks.\n"health" how much it takes (250)\n"debristype" 0 clear glass, 1 coloured glass\n"target" the blocks shown once it is broken'],
  ['func_crate', BLUE, brush, ['Unbreakable', 'Holds nothing up'], 'A crate that breaks.\n"health" how much it takes (300)\n"debristype" the kind of pieces\n"spawnitems" what is inside'],
  ['func_barrel', BLUE, brush, ['Unbreakable'], 'A barrel that reacts to shots.\n"barreltype" water, oil, gas or empty'],
  ['func_exploder', BLUE, [[0, 0, 0], [8, 8, 8]], [], `Explodes when triggered.\n"dmg" damage (120)\n"targetname" its name, for triggers\n${THREAD}`],
  ['func_pushobject', GREY, brush, [], 'Something players can push.\n"dmg" damage to whoever is in the way (2)\n"pushsound" the sound while it moves'],
  ['func_emitter', BLUE, brush, [], 'Gives off particles.\n"emitter" the effect'],
  ['func_rain', BLUE, brush, [], 'Rain inside this space.\n"emitter" the effect'],
  ['func_viewjitter', BLUE, cube(8), [], 'Shakes the view of players nearby.\n"radius" how far it reaches (128)\n"jitteramount" how much, as three angles (2 2 3)\n"duration" seconds\n"edgeeffect" what is left of it at the edge (0.2)'],
  ['func_teleportdest', BLUE, [[-32, -32, 0], [32, 32, 8]], [], 'Where a teleporter leads to.\n"targetname" its name\n"angle" the way players look afterwards'],
  ['func_group', [0.5, 0.5, 0.5], brush, [], 'Blocks kept together for editing. In the game they are normal walls.'],
  ['func_remove', GREY, brush, [], 'Blocks that are there for the light only and are gone in the game.'],
  ['trigger_multiple', RED, brush, [...WHO, 'x', 'x', 'Also when shot'], `Fires every time someone steps in.\n${REPEAT}`],
  ['trigger_multipleall', RED, brush, [...WHO, 'x', 'x', 'Also when shot'], `Like trigger_multiple, but for everyone inside at the same time.\n${REPEAT}`],
  ['trigger_use', RED, brush, USERS, `Fires when someone presses Use.\n${USE}`],
  ['trigger_useonce', RED, brush, USERS, `Fires the first time someone presses Use.\n${USE}`],
  ['trigger_relay', RED, cube(8), WHO, 'Passes on a signal. It cannot be touched.\n"targetname" its name\n"target" what it sets off\n"delay" seconds to wait\n"killtarget" what it removes'],
  ['trigger_hurt', RED, brush, WHO, `Hurts whoever is inside.\n"damage" how much (10)\n"damagetype" the kind of damage\n${ONOFF}`],
  ['trigger_push', RED, brush, WHO, `Pushes whoever is inside.\n"angle" the way it pushes, -1 up, -2 down\n${PUSH}`],
  ['trigger_pushany', RED, brush, WHO, `Pushes in any direction.\n"angles" the way it pushes\n${PUSH}`],
  ['trigger_pushobject', RED, brush, [], 'Fires when a pushed object gets here.\n"triggername" only for the object with this name\n"target" what it sets off\n"cnt" how often, -1 for always (1)'],
  ['trigger_teleport', [0.5, 0.5, 0.5], brush, ['Visible', ...WHO.slice(1), 'No effect', 'Quick effect'], 'Takes players somewhere else.\n"target" name of the func_teleportdest\n"key" the item it takes\n"teleportthread" script thread to start'],
  ['trigger_changelevel', RED, brush, ['No statistics', ...WHO.slice(1)], `Ends the map and loads the next one.\n"map" the next map\n"spawnspot" where to start there\n${THREAD}\n${ONOFF}`],
  ['trigger_save', RED, brush, ['Not by touching', ...WHO.slice(1)], `Saves the game once.\n"savename" name of the saved game\n${THREAD}`],
  ['trigger_secret', RED, brush, ['Not by touching', ...WHO.slice(1)], `Counts as a secret that was found.\n"message" the text to show\n${THREAD}\n${ONOFF}`],
  ['trigger_clickitem', RED, brush, [], `Fires when someone uses an item such as binoculars on it.\n${THREAD}\n"wait" seconds before it can fire again\n"delay" seconds before it fires`],
  ['trigger_vehicle', [0.25, 0.5, 0.35], brush, [], `Like trigger_multiple, but only for vehicles.\n${REPEAT}`],
  ['portal_surface', VIEW, cube(8), [], 'Turns the closest portal surface into a screen, or into a mirror without a target.\n"target" name of the portal_camera'],
  ['portal_camera', VIEW, cube(8), ['Turns slowly', 'Turns fast'], 'What a portal_surface shows.\n"targetname" its name\n"angles" the way it looks\n"target" looks at this instead\n"roll" tilts the picture'],
  ['vis_leafgroup', [1, 0.25, 0.25], brush, [], 'Limits by hand what can be seen from where.'],
  ['detail', [0.5, 0, 1], brush, [], 'Small parts kept together. They hide nothing behind them.'],
  ['worldspawn', [0, 0, 0], brush, ['Cinematic'], 'The map itself.\n"message" its name\n"script" the script that starts with it\n"soundtrack" the music\n"nextmap" the map after this one\n"gravity" (800)\n"farplane" how far one can see\n"farplane_color" colour of the fog\n"suncolor" colour and strength of the sun\n"sundirection" where the sun stands\n"ambientlight" light that is everywhere'],
];
export const ENTITIES: EntClass[] = LIST.map(([name, color, size, flags, doc]) => ({ name, color, ...(size ? { min: size[0], max: size[1] } : {}), flags: [...flags], doc }));
