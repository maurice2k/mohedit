/*
===========================================================================
Copyright (C) 1999-2005 Id Software, Inc.

This file is part of Quake III Arena source code.

Quake III Arena source code is free software; you can redistribute it
and/or modify it under the terms of the GNU General Public License as
published by the Free Software Foundation; either version 2 of the License,
or (at your option) any later version.

Quake III Arena source code is distributed in the hope that it will be
useful, but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU General Public License for more details.

You should have received a copy of the GNU General Public License
along with Foobar; if not, write to the Free Software
Foundation, Inc., 51 Franklin St, Fifth Floor, Boston, MA  02110-1301  USA
===========================================================================
*/
/* surfstub.c -- see surfstage.h */
#include "surfstage.h"
#define WEAK __attribute__((weak))
static float Num( void ) { GetToken( qfalse ); return atof( token ); }
WEAK void ParsePatch( void ) {
	char shader[MAXTOKEN+16]; int w, h, i, j; faceWords_t k; parseMesh_t *pm = calloc( 1, sizeof(*pm) );
	MatchToken( "{" ); GetToken( qtrue ); sprintf( shader, "textures/%s", token ); if ( strlen( shader ) >= MAX_QPATH ) Error( "line %i: texture name too long", scriptline ); pm->shaderInfo = ShaderInfoForShader( shader );
	MatchToken( "(" ); w = Num(); h = Num(); Num(); Num(); Num(); if ( w < 3 || h < 3 || w > 31 || h > 31 || !( w & 1 ) || !( h & 1 ) ) Error( "ParsePatch: bad size, line %i", scriptline );
	ParseFaceWords( pm->shaderInfo, &k ); pm->contents = k.contents; pm->surfaceFlags = k.surfaceFlags; pm->density = k.density; pm->subdivisions = k.subdivisions; MatchToken( ")" );
	pm->mesh.width = w; pm->mesh.height = h; pm->mesh.verts = calloc( w * h, sizeof(drawVert_t) ); MatchToken( "(" );
	for ( j = 0 ; j < w ; j++ ) { MatchToken( "(" ); for ( i = 0 ; i < h ; i++ ) { drawVert_t *v = &pm->mesh.verts[i * w + j]; MatchToken( "(" ); v->xyz[0] = Num(); v->xyz[1] = Num(); v->xyz[2] = Num(); v->st[0] = Num(); v->st[1] = Num(); MatchToken( ")" ); } MatchToken( ")" ); }
	MatchToken( ")" ); MatchToken( "}" ); MatchToken( "}" ); pm->next = mapent->patches; mapent->patches = pm;
}
/* terrain: only its textures, which come first in the list of shaders */
static struct { shaderInfo_t *si; int surfaceFlags, contents; } ter[65536]; static int numTer;
WEAK void ParseTerrain( void ) {
	int d, w, h, i, hole;
	MatchToken( "{" ); GetToken( qtrue ); w = ( atoi( token ) - 1 ) / 8 + 1; GetToken( qtrue ); h = ( atoi( token ) - 1 ) / 8 + 1; for ( i = 0 ; i < 4 ; i++ ) GetToken( qtrue ); MatchToken( "{" );
	for ( i = 0 ; i < w * h ; i++ ) {
		char shader[MAXTOKEN+16]; faceWords_t k; int j; shaderInfo_t *si;
		GetToken( qtrue ); hole = atoi( token ); GetToken( qtrue ); MatchToken( "(" ); GetToken( qtrue ); sprintf( shader, "textures/%s", token ); for ( j = 0 ; j < 9 ; j++ ) GetToken( qtrue );
		if ( hole || i % w == w - 1 || i / w == h - 1 ) { do GetToken( qtrue ); while ( strcmp( token, ")" ) ); continue; }	/* no patch here */
		if ( numTer == 65536 ) Error( "Too much terrain" );
		si = ShaderInfoForShader( shader ); ParseFaceWords( si, &k ); ter[numTer].si = si; ter[numTer].surfaceFlags = k.surfaceFlags; ter[numTer++].contents = k.contents; MatchToken( ")" );
	}
	MatchToken( "}" ); MatchToken( "{" ); d = 3; while ( d && GetToken( qtrue ) ) { if ( !strcmp( token, "{" ) ) d++; else if ( !strcmp( token, "}" ) ) d--; }
}
WEAK void SurfBeforeWorld( void ) { int i; for ( i = 0 ; i < numTer ; i++ ) EmitTerrainShader( ter[i].si, ter[i].surfaceFlags, ter[i].contents ); }
WEAK void SurfModel( entity_t *e, tree_t *tree ) { (void)e; (void)tree; }
WEAK void SurfAfterModels( void ) {}
WEAK qboolean SurfOption( int argc, char **argv, int *i ) { (void)argc; (void)argv; (void)i; return qfalse; }
WEAK void EmitLeafExtras( const node_t *node, dleaf_t *leaf ) {	/* the leafs of the other models keep zeros */
	if ( nummodels > 0 ) return;
	int i;
	if ( numTerraIndexes + node->numTerra > MAX_MAP_LEAFFACES || numStaticIndexes + node->numStatics > MAX_MAP_LEAFFACES ) Error( "MAX_MAP_LEAFFACES" );
	leaf->firstTerraPatch = numTerraIndexes; leaf->numTerraPatches = node->numTerra; for ( i = 0 ; i < node->numTerra ; i++ ) dterraindexes[numTerraIndexes++] = node->terra[i];
	leaf->firstStaticModel = numStaticIndexes; leaf->numStaticModels = node->numStatics; for ( i = 0 ; i < node->numStatics ; i++ ) dstaticindexes[numStaticIndexes++] = node->statics[i];
}
