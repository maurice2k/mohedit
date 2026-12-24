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
/* bsp.c -- the first stage: from a .map to a .bsp without light. After id's bsp.c. */
#include "qbsp.h"
#include "surfstage.h"

char		source[1024], name[1024], outbase[32];
vec_t		microvolume = 1.0;
qboolean	leaktest, onlyents;
int			entity_num; extern int num_visclusters;
#define numClusters num_visclusters
static const char *mapTime;

static void Clusters_r( bspbrush_t *b, node_t *node, byte *in ) {
	bspbrush_t *front, *back;
	if ( !b ) return;
	if ( node->planenum == PLANENUM_LEAF ) { if ( node->cluster >= 0 ) in[node->cluster] = 1; FreeBrush( b ); return; }
	SplitBrush( b, node->planenum, &front, &back ); FreeBrush( b ); Clusters_r( front, node->children[0], in ); Clusters_r( back, node->children[1], in );
}
/* A vis_leafgroup does not see the groups it targets (a list of names). Vis takes that out of what it finds. */
static void ManualVis( tree_t *tree, int row ) {
	byte **in = malloc( sizeof(*in) * ( numVisGroups + 1 ) ); int g, t, a, b; bspbrush_t *q;
	for ( g = 0 ; g < numVisGroups ; g++ ) { in[g] = calloc( 1, numClusters + 1 ); for ( q = visGroups[g].brushes ; q ; q = q->next ) Clusters_r( CopyBrush( q ), tree->headnode, in[g] ); }
	for ( g = 0 ; g < numVisGroups ; g++ ) { char list[1024], *n; strcpy( list, ValueForKey( &visGroups[g], "target" ) );
		for ( n = strtok( list, " \t" ) ; n ; n = strtok( NULL, " \t" ) ) for ( t = 0 ; t < numVisGroups ; t++ ) if ( !strcmp( n, ValueForKey( &visGroups[t], "targetname" ) ) )
			for ( a = 0 ; a < numClusters ; a++ ) if ( in[g][a] ) for ( b = 0 ; b < numClusters ; b++ ) if ( in[t][b] ) visBytes[8 + a * row + ( b >> 3 )] &= ~( 1 << ( b & 7 ) ); }
	for ( g = 0 ; g < numVisGroups ; g++ ) free( in[g] ); free( in );
}
/* Before vis everything sees everything. */
static void FullVis( tree_t *tree ) {
	int row = ( ( numClusters + 63 ) & ~63 ) >> 3; numVisBytes = 8 + numClusters * row; if ( numVisBytes > MAX_MAP_VISIBILITY ) Error( "MAX_MAP_VISIBILITY" );
	( (int *)visBytes )[0] = numClusters; ( (int *)visBytes )[1] = row; memset( visBytes + 8, 0xff, numClusters * row );
	ManualVis( tree, row );
}
/* EA's file ends with the sizes of all sections as they were after the world. Nothing reads them. */
static void WorldTail( void ) {
	int t[21] = { 1, numShaders, 0, numDrawSurfaces, numDrawVerts, numDrawIndexes, numleafbrushes, numleafsurfaces, numleafs, numnodes, numSideEquations, numbrushsides, numbrushes, nummodels, 0, numVisBytes, 0, 0, 0, 0, numLightDefs };
	(void)t; numTailBytes = 80; memcpy( bspTail, t + 1, 80 );
}
/*
============
ProcessWorldModel
============
*/
static void ProcessWorldModel( void ) {
	entity_t	*e = &entities[0];
	tree_t		*tree;
	bspface_t	*faces;
	qboolean	leaked;
	int			i;

	SurfBeforeWorld();
	BeginModel();
	e->firstDrawSurf = 0;

	// build an initial bsp tree using all of the sides of all of the structural brushes
	faces = MakeStructuralBspFaceList ( e->brushes );
	tree = FaceBSP( faces );
	MakeTreePortals (tree);
	FilterStructuralBrushesIntoTree( e, tree );

	// see if the bsp is completely enclosed
	if ( FloodEntities (tree) ) {
		// rebuild a better bsp tree using only the sides that are visible from the inside
		FillOutside (tree->headnode);
		ClipSidesIntoTree( e, tree );
		for ( i = 0 ; i < numVisGroups ; i++ ) ClipSidesIntoTree( &visGroups[i], tree );
		faces = MakeVisibleBspFaceList( e->brushes );
		FreeTree (tree);
		tree = FaceBSP( faces );
		MakeTreePortals( tree );
		FilterStructuralBrushesIntoTree( e, tree );
		leaked = qfalse;
	} else {
		_printf ("**********************\n******* leaked *******\n**********************\n");
		LeakFile (tree);
		if ( leaktest ) {
			_printf ("--- MAP LEAKED, ABORTING LEAKTEST ---\n");
			exit (0);
		}
		leaked = qtrue;
		ClipSidesIntoTree( e, tree );
		for ( i = 0 ; i < numVisGroups ; i++ ) ClipSidesIntoTree( &visGroups[i], tree );
	}

	// save out information for visibility processing
	NumberClusters( tree );
	if ( !leaked ) {
		WritePortalFile( tree );
	}
	if ( !leaked ) FullVis( tree );		// EA: a leaking map gets no visibility at all
	FloodAreas (tree);

	// add references to the detail brushes
	FilterDetailBrushesIntoTree( e, tree );

	SurfModel( e, tree );
	EndModel( tree->headnode );
	WorldTail();
	FreeTree (tree);
}

/*
============
ProcessSubModel
============
*/
static void ProcessSubModel( void ) {
	entity_t	*e;
	tree_t		*tree;
	bspbrush_t	*b, *bc;
	node_t		*node;

	BeginModel ();
	e = &entities[entity_num];

	// just put all the brushes in an empty leaf
	node = AllocNode();
	node->planenum = PLANENUM_LEAF;
	for ( b = e->brushes ; b ; b = b->next ) {
		bc = CopyBrush( b );
		bc->next = node->brushlist;
		node->brushlist = bc;
	}
	tree = AllocTree();
	tree->headnode = node;
	ClipSidesIntoTree( e, tree );
	SurfModel( e, tree );
	EndModel ( node );
	FreeTree( tree );
}

static void ProcessModels (void)
{
	BeginBSPFile ();
	for ( entity_num=0 ; entity_num< num_entities ; entity_num++ ) {
		entity_t *entity = &entities[entity_num];
		if ( !entity->brushes && !entity->patches && entity_num ) continue;
		if (entity_num == 0) ProcessWorldModel (); else ProcessSubModel ();
	}
}

int BspMain( int argc, char **argv ) {
	int i; char path[1100], stamp[64]; double start = I_FloatTime(); time_t now = time( NULL );
	for ( i = 1 ; i < argc - 1 ; i++ ) {
		if ( !strcmp( argv[i], "-leaktest" ) ) leaktest = qtrue;
		else if ( !strcmp( argv[i], "-onlyents" ) ) onlyents = qtrue;
		else if ( !strcmp( argv[i], "-maptime" ) && i + 1 < argc - 1 ) mapTime = argv[++i];	/* for repeatable files */
		else if ( !SurfOption( argc - 1, argv, &i ) ) Error( "Unknown option \"%s\"", argv[i] );
	}
	if ( i != argc - 1 ) Error( "usage: mohmap [options] mapfile" );
	strcpy( source, ExpandArg( argv[i] ) ); StripExtension( source ); strcpy( name, source ); strcat( name, ".map" );
	sprintf( path, "%s.prt", source ); if ( !onlyents ) remove( path ); sprintf( path, "%s.lin", source ); if ( !onlyents ) remove( path );
	LoadShaderInfo();
	LoadMapFile( name );
	SetModelNumbers();
	if ( !mapTime ) { strcpy( stamp, asctime( localtime( &now ) ) ); stamp[strcspn( stamp, "\n" )] = 0; mapTime = stamp; }
	SetKeyValue( &entities[0], "map_time", mapTime );
	if ( onlyents ) { sprintf( path, "%s.bsp", source ); LoadBSPFile( path ); UnparseEntities(); WriteBSPFile( path ); return 0; }
	ProcessModels();
	SurfAfterModels();
	// empty until the light is made
	numGridPalette = 768; memset( gridPalette, 0, 768 );
	numSphereLightVis = numleafs; memset( dspherelightvis, 0xff, numleafs * sizeof( dspherelightvis[0] ) );
	EndBSPFile();
	_printf( "%5.0f seconds elapsed\n", I_FloatTime() - start );
	return 0;
}
