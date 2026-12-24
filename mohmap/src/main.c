/* SPDX-License-Identifier: GPL-2.0-or-later */
/* mohmap -- a map compiler for Medal of Honor: Allied Assault. GPL-2.0-or-later, see COPYING.txt. */
#include "common/cmdlib.h"
#include "common/gamefs.h"
#include "common/threads.h"
int BspMain( int argc, char **argv );
int VisMain( int argc, char **argv );
int LightMain( int argc, char **argv );
/* Finds the folder above main/ from the path of the map, unless -gamedir was given. */
static void FindGame( const char *map ) { char p[1024], *m = NULL, *q; strncpy( p, ExpandArg( map ), sizeof(p) - 1 ); p[1023] = 0; for ( q = p ; *q ; q++ ) { if ( *q == '\\' ) *q = '/'; if ( !Q_strncasecmp( q, "/main/", 6 ) ) m = q; } if ( !m ) Error( "The map is not in a main/ folder. Use -gamedir." ); m[1] = 0; FS_Init( p ); }
int main( int argc, char **argv ) {
	int i, n = 1; const char *game = NULL, *stock = NULL; int (*stage)( int, char ** ) = BspMain; SetPrecision(); setvbuf( stdout, NULL, _IOLBF, 1024 );
	for ( i = 1 ; i < argc ; i++ ) {
		if ( !strcmp( argv[i], "-gamedir" ) && i + 1 < argc ) game = argv[++i];
		else if ( !strcmp( argv[i], "-stockdir" ) && i + 1 < argc ) stock = argv[++i];
		else if ( !strcmp( argv[i], "-threads" ) && i + 1 < argc ) numthreads = atoi( argv[++i] );
		else if ( !strcmp( argv[i], "-v" ) ) verbose = qtrue;
		else if ( !strcmp( argv[i] + ( !strncmp( argv[i], "--", 2 ) ), "-use-legacy-ea-logic" ) ) legacy = qtrue;
		else if ( n == 1 && stage == BspMain && !strcmp( argv[i], "-vis" ) ) stage = VisMain;
		else if ( n == 1 && stage == BspMain && !strcmp( argv[i], "-light" ) ) stage = LightMain;
		else argv[n++] = argv[i];
	}
	if ( n < 2 ) { printf( "usage: mohmap [-vis | -light] [--use-legacy-ea-logic] [-gamedir folder] [-stockdir folder] [-threads n] [-v] [options] map\n" ); return 1; }
	_printf( legacy ? "rules: EA's, with its mistakes (--use-legacy-ea-logic)\n" : "rules: improved (--use-legacy-ea-logic for EA's own)\n" );
	ThreadSetDefault(); if ( stock ) FS_AddStock( stock ); if ( game ) FS_Init( game ); else FindGame( argv[n-1] );
	return stage( n, argv );
}
