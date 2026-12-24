/* SPDX-License-Identifier: GPL-2.0-or-later */
/*
 * surfmain.c -- the surface stage: what is drawn, its light points, terrain and models. GPL-2.0-or-later.
 * Built on id Software's q3map; the order of the steps is id's.
 */
#include "surf.h"
#include "terrain.h"

surfExtra_t		surfExtra[MAX_MAP_DRAW_SURFS];
float			mapDensity = 32;
static const char *treeFile;			/* -usetree file.bsp: for tests, takes the tree of another file */
static qboolean	nomerge, notjunc;

/* id's VectorNormalize as it was. EA's sums of normals are made with this one, all else with the
 * more exact one in common. */
vec_t IdNormalize( const vec3_t in, vec3_t out ) {
	vec_t length = sqrt( in[0]*in[0] + in[1]*in[1] + in[2]*in[2] ), ilength;
	if ( length == 0 ) { VectorClear( out ); return 0; }
	ilength = 1.0 / length; out[0] = in[0] * ilength; out[1] = in[1] * ilength; out[2] = in[2] * ilength;
	return length;
}

/* where the vertices of a written surface came from: normals are smoothed at the very end */
static mapDrawSurface_t *surfOf[MAX_MAP_DRAW_SURFS];

int SurfShader( mapDrawSurface_t *ds ) {
	surfExtra_t *x = EXTRA( ds );
	return EmitShaderFull( ds->shaderInfo, x->surfaceFlags, x->contents, ds->patch ? (int)x->subdivisions : 0 );
}

winding_t *WindingFromDrawSurf( mapDrawSurface_t *ds ) {
	winding_t	*w = AllocWinding( ds->numVerts ); int i;
	w->numpoints = ds->numVerts;
	for ( i = 0 ; i < ds->numVerts ; i++ ) VectorCopy( ds->verts[i].xyz, w->p[i] );
	return w;
}

void SurfEmitted( mapDrawSurface_t *ds, int number ) {
	dsurface_t *out = &drawSurfaces[number]; dlightdef_t *l = &dlightdefs[number];
	if ( ds->patch ) out->subdivisions = EXTRA( ds )->subdivisions;
	surfOf[number] = ds;
	memset( l, 0, sizeof( *l ) ); numLightDefs = numDrawSurfaces;
	l->lightmapResolution = ds->lightmapNum < 0 ? 0 : SurfDensity( ds ); l->lightIntensity = ds->shaderInfo->surfaceLight;
	ShaderColor( ds->shaderInfo, l->lightColor ); l->backsplashFraction = 0.05; l->backsplashDistance = 24;
}

/* ---- the test aid ---- */
static node_t *ReadTree( const char *name ) {
	byte *b; int n, i, k; dheader_t *h; dplane_t *p; dnode_t *d; dleaf_t *l; node_t **N, **L; int nn, nl;
	n = LoadFile( name, (void **)&b ); h = (dheader_t *)b; p = (dplane_t *)( b + h->lumps[LUMP_PLANES].fileofs ); d = (dnode_t *)( b + h->lumps[LUMP_NODES].fileofs ); l = (dleaf_t *)( b + h->lumps[LUMP_LEAFS].fileofs );
	nn = h->lumps[LUMP_NODES].filelen / sizeof( *d ); nl = h->lumps[LUMP_LEAFS].filelen / sizeof( *l ); N = malloc( nn * sizeof( *N ) ); L = malloc( nl * sizeof( *L ) ); for ( i = 0 ; i < nn ; i++ ) N[i] = AllocNode(); for ( i = 0 ; i < nl ; i++ ) L[i] = AllocNode();
	for ( i = 0 ; i < nl ; i++ ) { L[i]->planenum = PLANENUM_LEAF; L[i]->cluster = l[i].cluster; L[i]->area = l[i].area; L[i]->opaque = l[i].cluster == -1; for ( k = 0 ; k < 3 ; k++ ) { L[i]->mins[k] = l[i].mins[k]; L[i]->maxs[k] = l[i].maxs[k]; } }
	for ( i = 0 ; i < nn ; i++ ) { int q = FindFloatPlane( p[d[i].planeNum].normal, p[d[i].planeNum].dist ); N[i]->planenum = q; if ( q & 1 ) Error( "ReadTree: turned plane" ); for ( k = 0 ; k < 2 ; k++ ) N[i]->children[k] = d[i].children[k] < 0 ? L[-1 - d[i].children[k]] : N[d[i].children[k]]; for ( k = 0 ; k < 3 ; k++ ) { N[i]->mins[k] = d[i].mins[k]; N[i]->maxs[k] = d[i].maxs[k]; } }
	return N[0];
}

/* ---- the stage ---- */
extern float *stOrigin;
static void MakeSideSurfaces( entity_t *e ) {
	bspbrush_t *b; int i;
	for ( b = e->brushes ; b ; b = b->next ) for ( i = 0 ; i < b->numsides ; i++ ) {
		side_t *s = &b->sides[i], *back; mapDrawSurface_t *ds; int turn;
		if ( !s->winding || !s->visibleHull || !s->shaderInfo ) continue;
		if ( ( s->surfaceFlags & ( SURF_NODRAW | SURF_CASTSHADOW ) ) == SURF_NODRAW ) continue;
		/* the brushes of a model with an origin have been moved, the texture is still where they were */
		if ( e != &entities[0] ) stOrigin = e->origin; else stOrigin = NULL;
		for ( turn = 0 ; turn < 2 ; turn++ ) {
			if ( !turn ) ds = DrawSurfaceForSide( b, s, s->visibleHull );
			else {
				/* only what the shader file says counts, not the words in the map */
				if ( !( ( s->shaderInfo->contents & CONTENTS_FENCE ) && s->shaderInfo->twoSided ) && !( s->shaderInfo->contents & CONTENTS_FOG ) ) break;
				back = malloc( sizeof( *back ) ); *back = *s; back->visibleHull = ReverseWinding( s->visibleHull ); back->planenum ^= 1; ds = DrawSurfaceForSide( b, back, back->visibleHull );
			}
			EXTRA( ds )->surfaceFlags = s->surfaceFlags; EXTRA( ds )->contents = s->contents; EXTRA( ds )->density = s->density;
		}
	}
}

static dterraPatch_t	*terraOut;
static terrainCell_t	*terraCells[MAX_MAP_TERRAIN];
static vec3_t			terraMins[MAX_MAP_TERRAIN], terraMaxs[MAX_MAP_TERRAIN];
void SurfBeforeWorld( void ) {
	const char *v = ValueForKey( &entities[0], "lightmapdensity" ); int i;
	if ( v[0] ) mapDensity = atof( v ); if ( mapDensity < 1 ) mapDensity = 1;
	numTerraPatches = MakeTerrainPatches( dterrain, terraCells, terraMins, terraMaxs );
	for ( i = 0 ; i < numTerraPatches ; i++ ) dterrain[i].iShader = EmitTerrainShader( terraCells[i]->si, terraCells[i]->words.surfaceFlags, terraCells[i]->words.contents );
}

static void EmitTerrain( void ) {
	int i, x, y;
	for ( i = 0 ; i < numTerraPatches ; i++ ) { AllocLightmap( 15, 15, &x, &y ); dterrain[i].s = x - 1; dterrain[i].t = y - 1; dterrain[i].iLightMap = numLightmaps - 1; }
}

void SurfModel( entity_t *e, tree_t *tree ) {
	int i;
	e->firstDrawSurf = numMapDrawSurfs;
	if ( treeFile && e == &entities[0] ) tree->headnode = ReadTree( treeFile );
	if ( e == &entities[0] ) { EmitStatics( tree ); for ( i = 0 ; i < numTerraPatches ; i++ ) TerrainIntoLeafs( tree, i ); }
	PatchMapDrawSurfs( e );
	MakeSideSurfaces( e );
	if ( !nomerge ) MergeDrawSurfs( e );
	if ( !notjunc ) FixTJunctions( e );
	AllocateLightmaps( e );
	FilterDrawsurfsIntoTree( e, tree );
	if ( e == &entities[0] ) EmitTerrain();
}

/* A vertex gets the sum of the normals of all vertices at its place that are not more than 60 degrees from its own. */
typedef struct { drawVert_t *v; vec3_t own; int patch; } at_t;
static void SmoothNormals( void ) {
	int i, j, k, n = 0, *next, h; static int head[0x10000], out[MAX_MAP_DRAW_SURFS]; at_t *a;
	for ( i = 0 ; i < numMapDrawSurfs ; i++ ) { n += mapDrawSurfs[i].numVerts + 1; out[i] = -1; }
	for ( i = 0 ; i < numDrawSurfaces ; i++ ) if ( surfOf[i] ) out[surfOf[i] - mapDrawSurfs] = i;
	a = malloc( ( n + 1 ) * sizeof( *a ) ); next = malloc( ( n + 1 ) * sizeof( int ) ); memset( head, -1, sizeof( head ) );
	for ( n = 0, i = 0 ; i < numMapDrawSurfs ; i++ ) {
		mapDrawSurface_t *ds = &mapDrawSurfs[i];
		for ( j = 0 ; j < ds->numVerts ; j++, n++ ) { a[n].v = &ds->verts[j]; a[n].patch = ds->patch; VectorCopy( a[n].v->normal, a[n].own ); }
		if ( out[i] >= 0 && !ds->patch ) for ( ; j < drawSurfaces[out[i]].numVerts ; j++, n++ ) {	/* the middle of a fan counts like any other */
			a[n].v = &drawVerts[drawSurfaces[out[i]].firstVert + j]; a[n].patch = 0; for ( k = 0 ; k < 3 ; k++ ) a[n].own[k] = 0.0f + mapplanes[ds->side->planenum].normal[k];
		}
	}
/* EA looks only among those whose places have the same whole numbers, cut off towards 0: 112 and 111.99999 are apart. */
#define NEAR	0.1
#define WHOLE( p, q )	( (int)(p)[0] == (int)(q)[0] && (int)(p)[1] == (int)(q)[1] && (int)(p)[2] == (int)(q)[2] )
#define HASH( p )	( ( (int)(p)[0] * 73856093 ^ (int)(p)[1] * 19349663 ^ (int)(p)[2] * 83492791 ) & 0xffff )
	/* added from the last one to the first: the rounding shows it */
	for ( i = 0 ; i < n ; i++ ) { h = HASH( a[i].v->xyz ); next[i] = head[h]; head[h] = i; }
	for ( i = 0 ; i < n ; i++ ) { vec3_t s = { 0, 0, 0 }; float *p = a[i].v->xyz, *q; 
		for ( j = head[HASH( p )] ; j >= 0 ; j = next[j] ) {
			q = a[j].v->xyz; if ( !WHOLE( p, q ) || fabs( p[0] - q[0] ) > NEAR || fabs( p[1] - q[1] ) > NEAR || fabs( p[2] - q[2] ) > NEAR ) continue;
			if ( DotProduct( a[i].own, a[j].own ) < 0.4999999 ) continue; VectorAdd( s, a[j].own, s );
		}
		IdNormalize( s, a[i].v->normal ); }
	for ( i = 0 ; i < numDrawSurfaces ; i++ ) { mapDrawSurface_t *ds = surfOf[i]; if ( ds ) for ( k = 0 ; k < ds->numVerts ; k++ ) VectorCopy( ds->verts[k].normal, drawVerts[drawSurfaces[i].firstVert + k].normal ); }
	free( a ); free( next );
}
void SurfAfterModels( void ) { SmoothNormals(); }

qboolean SurfOption( int argc, char **argv, int *i ) {
	if ( !strcmp( argv[*i], "-usetree" ) && *i + 1 < argc ) treeFile = argv[++*i];
	else if ( !strcmp( argv[*i], "-nomerge" ) ) nomerge = qtrue;
	else if ( !strcmp( argv[*i], "-notjunc" ) ) notjunc = qtrue;
	else if ( !strcmp( argv[*i], "-cleanfirst" ) && *i + 1 < argc ) mergeCleanFirst = atoi( argv[++*i] );	/* for tests, see merge.c */
	else if ( !strcmp( argv[*i], "-lightmapdensity" ) && *i + 1 < argc ) mapDensity = atof( argv[++*i] );
	else return qfalse;
	return qtrue;
}
