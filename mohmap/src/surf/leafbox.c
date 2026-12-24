/* SPDX-License-Identifier: GPL-2.0-or-later */
/*
 * leafbox.c -- which leafs terrain patches and static models are in, by their boxes. GPL-2.0-or-later.
 * The box of a model follows OpenMapCompiler's statics.rs (GPL-2.0-or-later, https://github.com/JotaJazz/OpenMapCompiler).
 */
#include "surf.h"
#include "terrain.h"
#include "gamefs.h"

static void Add( int **list, int *num, int what ) { *list = realloc( *list, ( *num + 1 ) * sizeof( int ) ); ( *list )[( *num )++] = what; }

/*
 * Only the boxes are compared, a leaf's as it is written: what touches is in the list, solid leafs too. (Going down the
 * tree gives other leafs beside slanted planes, and is wrong.) A terrain patch counts triangle by triangle.
 */
static void Boxes_r( node_t *node, const double mins[3], const double maxs[3], int what, qboolean isStatic ) {
	int k;
	if ( node->planenum != PLANENUM_LEAF ) { Boxes_r( node->children[0], mins, maxs, what, isStatic ); Boxes_r( node->children[1], mins, maxs, what, isStatic ); return; }
	for ( k = 0 ; k < 3 ; k++ ) if ( mins[k] > (int)node->maxs[k] || maxs[k] < (int)node->mins[k] ) return;
	if ( isStatic ) Add( &node->statics, &node->numStatics, what );
	else if ( !node->numTerra || node->terra[node->numTerra-1] != what ) Add( &node->terra, &node->numTerra, what );
}
static void Tri( tree_t *tree, vec3_t p[3], int what ) {
	double lo[3], hi[3]; int i, k;
	for ( k = 0 ; k < 3 ; k++ ) { lo[k] = hi[k] = p[0][k]; for ( i = 1 ; i < 3 ; i++ ) { if ( p[i][k] < lo[k] ) lo[k] = p[i][k]; if ( p[i][k] > hi[k] ) hi[k] = p[i][k]; } }
	Boxes_r( tree->headnode, lo, hi, what, qfalse );
}
void TerrainIntoLeafs( tree_t *tree, int what ) {
	const terrainPlace_t *at = &terrainPlace[what]; const mapTerrain_t *t = at->t; int i, j, k, up; vec3_t v[4], a[3];
	for ( j = 0 ; j < 8 ; j++ ) for ( i = 0 ; i < 8 ; i++ ) {
		int odd = ( i + j ) & 1;
		for ( k = 0 ; k < 4 ; k++ ) { int x = at->col * 8 + i + ( k == 1 || k == 2 ), y = at->row * 8 + j + ( k >> 1 ); v[k][0] = t->origin[0] + x * 64; v[k][1] = t->origin[1] + y * 64; v[k][2] = dterrain[what].iBaseHeight + 2 * dterrain[what].heightmap[( j + ( k >> 1 ) ) * 9 + i + ( k == 1 || k == 2 )]; }
		k = odd == ( ( at->col + at->row ) & 1 ) ? 0 : 1;	/* the squares are cut one way and the other by turns */
		for ( up = 0 ; up < 2 ; up++ ) {
			if ( up ^ k ) { VectorCopy( v[k], a[0] ); VectorCopy( v[k ? 1 : 2], a[1] ); VectorCopy( v[k ? 2 : 3], a[2] ); if ( k ) VectorCopy( v[3], a[0] ); if ( k && !up ) { VectorCopy( v[0], a[0] ); VectorCopy( v[1], a[1] ); VectorCopy( v[3], a[2] ); } }
			else { VectorCopy( v[k], a[0] ); VectorCopy( v[k ? 2 : 1], a[1] ); VectorCopy( v[k ? 3 : 2], a[2] ); }
			Tri( tree, a, what );
		}
	}
}

/* The box of the first frame of the idle animation, else the one in the QUAKED comment, else 64 to every side. */
static void ModelBox( const char *model, vec3_t mins, vec3_t maxs ) {
	char path[1024], dir[1024] = "", skc[1024] = "", *tik, *q; float scale = 1; int len, k; byte *d;
	for ( k = 0 ; k < 3 ; k++ ) mins[k] = -64, maxs[k] = 64;
	snprintf( path, sizeof( path ), "models/%s", model ); len = FS_ReadFile( path, (void **)&tik ); if ( len <= 0 ) return;
	ParseFromMemory( tik, len );
	while ( GetToken( qtrue ) ) {
		if ( !Q_stricmp( token, "path" ) && TokenAvailable() ) { GetToken( qfalse ); strcpy( dir, token ); }
		else if ( !Q_stricmp( token, "scale" ) && TokenAvailable() ) { GetToken( qfalse ); scale = atof( token ); }
		else if ( !Q_stricmp( token, "idle" ) && !skc[0] && TokenAvailable() ) { GetToken( qfalse ); strcpy( skc, token ); }
	}
	if ( skc[0] ) {
		snprintf( path, sizeof( path ), "%s/%s", dir, skc ); len = FS_ReadFile( path, (void **)&d );
		if ( len >= 72 && !memcmp( d, "SKAN\x0d\0\0\0", 8 ) ) { float b[6]; memcpy( b, d + 48, 24 ); if ( b[0] <= b[3] && b[1] <= b[4] && b[2] <= b[5] ) { for ( k = 0 ; k < 3 ; k++ ) mins[k] = b[k] * scale, maxs[k] = b[3+k] * scale; return; } }
	}
	len = FS_ReadFile( ( snprintf( path, sizeof( path ), "models/%s", model ), path ), (void **)&tik );
	q = strstr( tik, "QUAKED" ); if ( q ) { float c[3], a[3], b[3]; q = strchr( q, '(' ); if ( q && sscanf( q, "(%f %f %f) (%f %f %f) (%f %f %f)", c, c+1, c+2, a, a+1, a+2, b, b+1, b+2 ) == 9 ) for ( k = 0 ; k < 3 ; k++ ) mins[k] = a[k], maxs[k] = b[k]; }
}

void EmitStatics( tree_t *tree ) {
	int i, k, c;
	for ( i = 0 ; i < numMapStatics ; i++ ) {
		mapStatic_t *m = &mapStatics[i]; dstaticModel_t *o = &dstatics[i]; vec3_t lo, hi; double mins[3] = { 1e30, 1e30, 1e30 }, maxs[3] = { -1e30, -1e30, -1e30 };
		memset( o, 0, sizeof( *o ) ); strcpy( o->model, m->model ); VectorCopy( m->origin, o->origin ); VectorCopy( m->angles, o->angles ); o->scale = m->scale;
		ModelBox( m->model, lo, hi );
		for ( c = 0 ; c < 8 ; c++ ) for ( k = 0 ; k < 3 ; k++ ) {
			double p = ( (double)( c & 1 ? hi : lo )[0] * m->axis[0][k] + (double)( c & 2 ? hi : lo )[1] * m->axis[1][k] + (double)( c & 4 ? hi : lo )[2] * m->axis[2][k] ) * m->scale + m->origin[k];
			if ( p < mins[k] ) mins[k] = p; if ( p > maxs[k] ) maxs[k] = p;
		}
		Boxes_r( tree->headnode, mins, maxs, i, qtrue );
	}
	numStaticModels = numMapStatics;
}
