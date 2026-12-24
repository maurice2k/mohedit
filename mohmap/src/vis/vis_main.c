/* SPDX-License-Identifier: GPL-2.0-or-later */
/*
 * mohmap -vis: the visibility section. GPL-2.0-or-later. Built on id Software's q3map (vis.c, visflow.c).
 *
 * As in EA's compiler, whatever the BSP stage has already cleared (vis_leafgroup) stays cleared.
 */
#include "vis.h"
#include "../common/bspfile.h"
float farplanedist = 0;
extern qboolean fastvis, noPassageVis, passageVisOnly, mergevis, nosort;
void LoadPortals( char *name ); void CalcVis( void ); int CountActivePortals( void ); void MergeLeaves( void ); void MergeLeafPortals( void );
/* EA's compiler also leaves name.vis: a header with nothing but the visibility, before the hidden places are taken out. Its
 * light tool reads the visibility from there. */
static void WriteVisFile( const char *bsp ) {
	char name[1100]; dheader_t h; FILE *f; strcpy( name, bsp ); StripExtension( name ); strcat( name, ".vis" ); memset( &h, 0, sizeof( h ) ); h.ident = BSP_IDENT; h.version = BSP_VERSION; h.lumps[LUMP_VISIBILITY].fileofs = sizeof( h ); h.lumps[LUMP_VISIBILITY].filelen = numVisBytes; h.checksum = HeaderChecksum( &h );
	f = SafeOpenWrite( name ); SafeWrite( f, &h, sizeof( h ) ); SafeWrite( f, visBytes, numVisBytes ); fclose( f ); _printf( "writing %s\n", name );
}
int VisMain( int argc, char **argv ) {
	char bsp[1024], prt[1024]; int i, had; byte *manual; double start = I_FloatTime();
	for ( i = 1 ; i < argc && argv[i][0] == '-' ; i++ ) {
		if ( !strcmp( argv[i], "-fast" ) ) fastvis = qtrue; else if ( !strcmp( argv[i], "-nopassage" ) ) noPassageVis = qtrue; else if ( !strcmp( argv[i], "-passageOnly" ) ) passageVisOnly = qtrue;
		else if ( !strcmp( argv[i], "-nosort" ) ) nosort = qtrue; else if ( !strcmp( argv[i], "-merge" ) ) mergevis = qtrue; else Error( "Unknown option \"%s\"", argv[i] );
	}
	if ( i != argc - 1 ) Error( "usage: mohmap -vis [-fast] [-threads n] map" );
	strcpy( bsp, ExpandArg( argv[i] ) ); StripExtension( bsp ); strcpy( prt, bsp ); strcat( bsp, ".bsp" ); strcat( prt, ".prt" );
	LoadBSPFile( bsp ); ParseEntities(); farplanedist = FloatForKey( &entities[0], "farplane" ); if ( farplanedist > 0 ) _printf( "farplane_dist = %f\n", farplanedist ); had = numVisBytes; manual = malloc( had + 8 ); memcpy( manual, visBytes, had );
	LoadPortals( prt ); if ( mergevis ) { MergeLeaves(); MergeLeafPortals(); } CountActivePortals(); memset( visBytes + 8, 0, numVisBytes - 8 ); CalcVis(); WriteVisFile( bsp );
	if ( had == numVisBytes && !memcmp( manual, visBytes, 8 ) ) for ( i = 8 ; i < had ; i++ ) visBytes[i] &= manual[i];
	free( manual ); WriteBSPFile( bsp ); _printf( "%5.1f seconds elapsed\n", I_FloatTime() - start ); return 0;
}
