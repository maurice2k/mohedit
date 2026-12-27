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
/* world.c -- what light meets. From id's light_trace.c, with MOHlight's rules: the visibility decides which leafs a ray looks at, and terrain is an obstacle of its own kind. */
#include "light.h"

#define ON_EPSILON_RAY	0.1
#define SKY_FAR			16384

typedef struct { float plane[4], edge[4][4], st[2][3], p[4][3]; int n; } facet_t;
typedef struct { facet_t *f; int n; float mins[3], maxs[3]; qboolean sky, holes; const byte *alpha; int width, height; } test_t;
typedef struct { float plane[8][8][2][4]; byte there[8][8][2]; float z[9][9], lo[3], hi[3]; qboolean inverted; } ground_t;
static test_t *tests; static ground_t *grounds; static byte *detail;	/* per brush: a point can be in it */
static byte *vis; static int visRow, visRows; static byte *skyLeaf;
qboolean noSurfShadows, noCurveShadows, noPatchShadows, fullSky;	/* fullSky: rays to the sky meet everything on their way */

/* ---- the tree ---- */
static inline float Side( const vec3_t p, const dplane_t *pl ) { return p[0] * (double)pl->normal[0] + p[1] * (double)pl->normal[1] + p[2] * (double)pl->normal[2] - pl->dist; }
int LeafAt( const vec3_t p ) { int n = 0; while ( n >= 0 ) { const dnode_t *d = &dnodes[n]; n = d->children[Side( p, &dplanes[d->planeNum] ) < 0]; } return -( n + 1 ); }
static inline qboolean Sees( int cluster, int to ) { return !vis || ( cluster >= 0 && cluster < visRows && to >= 0 && vis[cluster * visRow + ( to >> 3 )] >> ( to & 7 ) & 1 ); }
qboolean ClusterSees( int cluster, int to ) { return Sees( cluster, to ); }
qboolean HaveVis( void ) { return vis != NULL; }
qboolean SkyLeaf( int leaf ) { return skyLeaf[leaf]; }
static qboolean InBrush( const dbrush_t *q, const vec3_t p ) { int i; for ( i = 0 ; i < q->numSides ; i++ ) if ( Side( p, &dplanes[dbrushsides[q->firstSide + i].planeNum] ) > -0.1 ) return qfalse; return qtrue; }
static qboolean Solid_r( const vec3_t p, int n, qboolean brushes ) {
	const dleaf_t *l; int i;
	while ( n >= 0 ) { const dnode_t *d = &dnodes[n]; float s = Side( p, &dplanes[d->planeNum] ); if ( s == 0 && Solid_r( p, d->children[0], brushes ) ) return qtrue; n = d->children[s <= 0]; }
	l = &dleafs[-( n + 1 )]; if ( l->cluster == -1 ) return qtrue;
	if ( brushes ) for ( i = 0 ; i < l->numLeafBrushes ; i++ ) { int b = dleafbrushes[l->firstLeafBrush + i]; if ( detail[b] && InBrush( &dbrushes[b], p ) ) return qtrue; }
	return qfalse;
}
qboolean PointInSolid( const vec3_t p ) { return Solid_r( p, 0, qtrue ); }

/* ---- facets ---- */
static void Boundary( float out[4], const float plane[4], const float *a, const float *b ) { vec3_t d; VectorSubtract( b, a, d ); CrossProduct( plane, d, out ); VectorNormalize( out, out ); out[3] = DotProduct( a, out ); }
/* s and t as functions of the place, from three corners (id's TextureMatrixFromPoints) */
static void Matrix( facet_t *f, const drawVert_t *a, const drawVert_t *b, const drawVert_t *c ) {
	int i, j; float m[3][4], s, t;
#define SWAP( x, y ) for ( j = 0 ; j < 4 ; j++ ) { t = m[x][j]; m[x][j] = m[y][j]; m[y][j] = t; }
	for ( i = 0 ; i < 2 ; i++ ) {
		for ( j = 0 ; j < 3 ; j++ ) { m[0][j] = a->xyz[j]; m[1][j] = b->xyz[j]; m[2][j] = c->xyz[j]; } m[0][3] = a->st[i]; m[1][3] = b->st[i]; m[2][3] = c->st[i];
		if ( fabs( m[1][0] ) > fabs( m[0][0] ) && fabs( m[1][0] ) > fabs( m[2][0] ) ) { SWAP( 0, 1 ) } else if ( fabs( m[2][0] ) > fabs( m[0][0] ) && fabs( m[2][0] ) > fabs( m[1][0] ) ) { SWAP( 0, 2 ) }
		s = 1.0 / m[0][0]; for ( j = 0 ; j < 4 ; j++ ) m[0][j] *= s;
		s = m[1][0]; for ( j = 0 ; j < 4 ; j++ ) m[1][j] -= m[0][j] * s; s = m[2][0]; for ( j = 0 ; j < 4 ; j++ ) m[2][j] -= m[0][j] * s;
		if ( fabs( m[2][1] ) > fabs( m[1][1] ) ) { SWAP( 1, 2 ) }
		s = 1.0 / m[1][1]; for ( j = 0 ; j < 4 ; j++ ) m[1][j] *= s; s = m[2][1]; for ( j = 0 ; j < 4 ; j++ ) m[2][j] -= m[1][j] * s;
		s = 1.0 / m[2][2]; for ( j = 0 ; j < 4 ; j++ ) m[2][j] *= s;
		f->st[i][2] = m[2][3]; f->st[i][1] = m[1][3] - f->st[i][2] * m[1][2]; f->st[i][0] = m[0][3] - f->st[i][2] * m[0][2] - f->st[i][1] * m[0][1];
	}
}
/* d NULL: a triangle */
static qboolean Facet( facet_t *f, const drawVert_t *a, const drawVert_t *b, const drawVert_t *c, const drawVert_t *d ) {
	const drawVert_t *v[4] = { a, b, c, d }; int i, n = d ? 4 : 3;
	if ( !PlaneFromPoints( f->plane, a->xyz, b->xyz, c->xyz ) ) return qfalse;
	if ( d ) { float dist = DotProduct( d->xyz, f->plane ) - f->plane[3]; if ( fabs( dist ) > 0.1 ) return qfalse;
		for ( i = 1 ; i < 4 ; i++ ) { vec4_t q; if ( !PlaneFromPoints( q, v[i]->xyz, v[( i + 1 ) % 4]->xyz, v[( i + 2 ) % 4]->xyz ) || DotProduct( f->plane, q ) < 0.9 ) return qfalse; } }
	f->n = n; for ( i = 0 ; i < n ; i++ ) { VectorCopy( v[i]->xyz, f->p[i] ); Boundary( f->edge[i], f->plane, v[i]->xyz, v[( i + 1 ) % n]->xyz ); }
	Matrix( f, a, b, c ); return qtrue;
}
static void SurfaceFacets( const dsurface_t *s, test_t *t ) {
	const drawVert_t *v = drawVerts + s->firstVert; int i, j;
	if ( s->surfaceType == MST_PATCH ) {
		mesh_t m, *a, *q; m.width = s->patchWidth; m.height = s->patchHeight; m.verts = (drawVert_t *)v; a = SubdivideMesh( m, 8, 999 ); PutMeshOnCurve( *a ); MakeMeshNormals( *a ); q = RemoveLinearMeshColumnsRows( a ); FreeMesh( a );
		t->f = malloc( ( q->width - 1 ) * ( q->height - 1 ) * 2 * sizeof( facet_t ) );
		for ( i = 0 ; i < q->width - 1 ; i++ ) for ( j = 0 ; j < q->height - 1 ; j++ ) { const drawVert_t *a = q->verts + j * q->width + i, *b = a + 1, *c = b + q->width, *d = a + q->width; if ( Facet( t->f + t->n, a, d, c, b ) ) { t->n++; continue; } if ( Facet( t->f + t->n, a, d, c, NULL ) ) t->n++; if ( Facet( t->f + t->n, a, c, b, NULL ) ) t->n++; }
		FreeMesh( q ); return;
	}
	t->f = malloc( ( s->numIndexes / 3 + 1 ) * sizeof( facet_t ) );
	for ( i = 0 ; i + 2 < s->numIndexes ; i += 3 ) { const int *x = drawIndexes + s->firstIndex + i;
		if ( i + 5 < s->numIndexes && x[3] == x[2] && x[4] == x[1] && Facet( t->f + t->n, v + x[0], v + x[1], v + x[5], v + x[2] ) ) { t->n++; i += 3; continue; }
		if ( Facet( t->f + t->n, v + x[0], v + x[1], v + x[2], NULL ) ) t->n++; }
}
/* A point may be 0.1 outside of every edge, which is far away from a sharp corner. */
static void FacetSpan( const facet_t *f, float out[6] ) {
	int j, k; for ( k = 0 ; k < 3 ; k++ ) { out[k] = 1e30; out[k+3] = -1e30; }
	for ( j = 0 ; j < f->n ; j++ ) { const float *a = f->edge[( j + f->n - 1 ) % f->n], *b = f->edge[j]; double c = DotProduct( a, b ), h = ( 1 + c ) / 2, far = 0.15 + 0.11 / sqrt( h > 1e-8 ? h : 1e-8 );
		for ( k = 0 ; k < 3 ; k++ ) { if ( f->p[j][k] - far < out[k] ) out[k] = f->p[j][k] - far; if ( f->p[j][k] + far > out[k+3] ) out[k+3] = f->p[j][k] + far; } }
}
static void Box( test_t *t ) {
	int i, k; for ( k = 0 ; k < 3 ; k++ ) { t->mins[k] = 1e30; t->maxs[k] = -1e30; }
	for ( i = 0 ; i < t->n ; i++ ) { float q[6]; FacetSpan( &t->f[i], q ); for ( k = 0 ; k < 3 ; k++ ) { if ( q[k] < t->mins[k] ) t->mins[k] = q[k]; if ( q[k+3] > t->maxs[k] ) t->maxs[k] = q[k+3]; } }
}
int FacetWindings( int surface, winding_t ***out ) {
	const test_t *t = &tests[surface]; int i; *out = malloc( ( t->n + 1 ) * sizeof( **out ) ); for ( i = 0 ; i < t->n ; i++ ) { winding_t *w = AllocWinding( t->f[i].n ); w->numpoints = t->f[i].n; memcpy( w->p, t->f[i].p, w->numpoints * sizeof( vec3_t ) ); (*out)[i] = w; } return t->n;
}

/* ---- terrain ---- */
#define HEIGHT( p, x, y )	( (p)->iBaseHeight + 2 * (p)->heightmap[(y) * 9 + (x)] )
/* which of the 128 triangles are there. A patch is two trees of triangles that are halved six times; the flags of the smallest
 * stored ones say whether one of their halves was cut away. Triangle 0 of a cell has the corner (x, y+1) if x + y is even, else
 * (x+1, y+1). */
static void Missing_r( const unsigned short *flags, byte there[8][8][2], int node, int ax, int ay, int bx, int by, int cx, int cy ) {
	int mx = ( ax + bx ) / 2, my = ( ay + by ) / 2, f, x1, y1, t1, x2, y2, t2;
	if ( node < 32 ) { Missing_r( flags, there, node * 2, bx, by, cx, cy, mx, my ); Missing_r( flags, there, node * 2 + 1, cx, cy, ax, ay, mx, my ); return; }
	if ( ax == bx && by < ay ) { x1 = mx - 1; y1 = my; t1 = 1; x2 = mx - 1; y2 = my - 1; t2 = 0; } else if ( ax == bx ) { x1 = mx; y1 = my - 1; t1 = 0; x2 = mx; y2 = my; t2 = 1; }
	else if ( bx < ax ) { x1 = mx; y1 = my; t1 = 1; x2 = mx - 1; y2 = my; t2 = 1; } else { x1 = mx - 1; y1 = my - 1; t1 = 0; x2 = mx; y2 = my - 1; t2 = 0; }
	f = flags[node - 1]; if ( f & 0x1000 ) there[y1 & 7][x1 & 7][t1] = 0; if ( f & 0x2000 ) there[y2 & 7][x2 & 7][t2] = 0;
}
void TerrainThere( const dterraPatch_t *p, byte there[8][8][2] ) {
	memset( there, 1, 128 );
	if ( p->flags & 0x80 ) { Missing_r( p->vertFlags[0], there, 1, 8, 0, 0, 8, 8, 8 ); Missing_r( p->vertFlags[1], there, 1, 0, 8, 8, 0, 0, 0 ); }
	else { Missing_r( p->vertFlags[0], there, 1, 8, 8, 0, 0, 0, 8 ); Missing_r( p->vertFlags[1], there, 1, 0, 0, 8, 8, 8, 0 ); }
}
/* the corners of a cell's triangle, x and y: on the diagonal, on the diagonal, opposite; seen from above against the clock */
void CellTriangle( int x, int y, int tri, int out[3][2] ) {
	static const int c[2][2][3][2] = { { { {0,0},{1,1},{0,1} }, { {1,1},{0,0},{1,0} } }, { { {0,1},{1,0},{1,1} }, { {1,0},{0,1},{0,0} } } }; int i;
	for ( i = 0 ; i < 3 ; i++ ) { out[i][0] = x + c[( x + y ) & 1][tri][i][0]; out[i][1] = y + c[( x + y ) & 1][tri][i][1]; }
}
static void MakeGround( const dterraPatch_t *p, ground_t *g ) {
	int x, y, t, k; TerrainThere( p, g->there ); g->inverted = !!( p->flags & 0x40 );
	for ( y = 0 ; y < 9 ; y++ ) for ( x = 0 ; x < 9 ; x++ ) { float h = 2.0 * HEIGHT( p, x, y );
		if ( x & 1 && y & 1 ) h = ( h + HEIGHT( p, x + 1, y + 1 ) + HEIGHT( p, x - 1, y - 1 ) ) / 4.0; else if ( x & 1 ) h = ( h + HEIGHT( p, x - 1, y ) + HEIGHT( p, x + 1, y ) ) / 4.0; else if ( y & 1 ) h = ( h + HEIGHT( p, x, y - 1 ) + HEIGHT( p, x, y + 1 ) ) / 4.0; else h = HEIGHT( p, x, y );
		g->z[y][x] = h; }
	g->lo[0] = p->x * 64; g->lo[1] = p->y * 64; g->hi[0] = g->lo[0] + 512; g->hi[1] = g->lo[1] + 512; g->lo[2] = p->iBaseHeight; g->hi[2] = -1e30; for ( y = 0 ; y < 9 ; y++ ) for ( x = 0 ; x < 9 ; x++ ) if ( g->z[y][x] > g->hi[2] ) g->hi[2] = g->z[y][x];
	for ( y = 0 ; y < 8 ; y++ ) for ( x = 0 ; x < 8 ; x++ ) for ( t = 0 ; t < 2 ; t++ ) { int c[3][2]; vec3_t v[3], a, b; float *q = g->plane[y][x][t]; CellTriangle( x, y, t, c );
		for ( k = 0 ; k < 3 ; k++ ) VectorSet( v[k], g->lo[0] + c[k][0] * 64, g->lo[1] + c[k][1] * 64, g->z[c[k][1]][c[k][0]] );
		VectorSubtract( v[1], v[0], a ); VectorSubtract( v[2], v[0], b ); CrossProduct( a, b, q ); VectorNormalize( q, q ); if ( ( q[2] < 0 ) != g->inverted ) VectorSubtract( vec3_origin, q, q ); q[3] = DotProduct( v[0], q ); }
}
static inline float GroundFraction( const float *q, const float *a, const float *b ) {
	float d0 = DotProduct( a, q ) - q[3], d1 = DotProduct( b, q ) - q[3], f;
	if ( d0 <= 0 ) return d1 <= 0 && ( d0 >= -32 || d1 >= -32 ) ? 0 : 1; if ( d1 >= 0.125 || d1 >= d0 ) return 1; f = ( d0 - 0.125 ) / ( d0 - d1 ); return f < 0 ? 0 : f;
}
static float HitGround( const ground_t *g, const float *a, const float *b, float best ) {
	double t0 = 0, t1 = 1, d[3], p[2]; int k, x, y, n;
	for ( k = 0 ; k < 3 ; k++ ) { double lo = a[k] < b[k] ? a[k] : b[k], hi = a[k] < b[k] ? b[k] : a[k]; if ( lo >= g->hi[k] || hi <= g->lo[k] ) return best; d[k] = (double)b[k] - a[k]; }
	for ( k = 0 ; k < 2 ; k++ ) { double u, v; if ( d[k] == 0 ) continue; u = ( g->lo[k] - a[k] ) / d[k]; v = ( g->hi[k] - a[k] ) / d[k]; if ( u > v ) { double s = u; u = v; v = s; } if ( u > t0 ) t0 = u; if ( v < t1 ) t1 = v; }
	if ( t0 > t1 ) return best;
	for ( k = 0 ; k < 2 ; k++ ) p[k] = ( a[k] + d[k] * t0 - g->lo[k] ) / 64; x = floor( p[0] ); y = floor( p[1] ); if ( x < 0 ) x = 0; if ( y < 0 ) y = 0; if ( d[0] < 0 && p[0] == x ) x--; if ( d[1] < 0 && p[1] == y ) y--; if ( x > 7 ) x = 7; if ( y > 7 ) y = 7; if ( x < 0 ) x = 0; if ( y < 0 ) y = 0;
	for ( n = 0 ; n < 20 ; n++ ) { const byte *there = g->there[y][x]; double nx, ny;
		if ( there[0] || there[1] ) { float f, lx, ly; const float *q = g->plane[y][x][0];
			if ( there[0] && there[1] ) { int c[3][2]; vec3_t v; float e = GroundFraction( g->plane[y][x][1], a, b ); f = GroundFraction( q, a, b ); CellTriangle( x, y, 1, c ); VectorSet( v, g->lo[0] + c[2][0] * 64, g->lo[1] + c[2][1] * 64, g->z[c[2][1]][c[2][0]] ); if ( ( DotProduct( v, q ) - q[3] < 0 ) == ( e > f ) ) f = e; }
			else f = GroundFraction( g->plane[y][x][!there[0]], a, b );
			if ( f < best ) { lx = a[0] + f * d[0] - g->lo[0] - x * 64; ly = a[1] + f * d[1] - g->lo[1] - y * 64;
				if ( lx >= 0 && lx <= 64 && ly >= 0 && ly <= 64 ) { qboolean in = qtrue; if ( !there[0] || !there[1] ) { double s = ( x + y ) & 1 ? lx + ly - 64 : ly - lx; in = there[0] ? s >= 0 : s <= 0; } if ( in ) return f; } } }
		nx = d[0] > 0 ? ( g->lo[0] + ( x + 1 ) * 64 - a[0] ) / d[0] : d[0] < 0 ? ( g->lo[0] + x * 64 - a[0] ) / d[0] : 1e30; ny = d[1] > 0 ? ( g->lo[1] + ( y + 1 ) * 64 - a[1] ) / d[1] : d[1] < 0 ? ( g->lo[1] + y * 64 - a[1] ) / d[1] : 1e30;
		if ( nx > t1 && ny > t1 ) break; if ( nx < ny ) x += d[0] > 0 ? 1 : -1; else y += d[1] > 0 ? 1 : -1; if ( x < 0 || y < 0 || x > 7 || y > 7 ) break; }
	return best;
}

/* ---- rays ---- */
typedef struct { float a[3], b[3], inv[3]; float best, light; qboolean sky; int viewer, n, max; int *leafs, *hits; unsigned stamp, *done, *doneGround; } ray_t;
static __thread ray_t *mine;
static ray_t *Ray( const vec3_t a, const vec3_t b ) {
	ray_t *r = mine; int k; if ( !r ) { r = mine = calloc( 1, sizeof( *r ) ); r->max = numleafs * 4 + 64; r->leafs = malloc( r->max * sizeof( int ) ); r->hits = malloc( ( numDrawSurfaces + 1 ) * sizeof( int ) ); r->done = calloc( numDrawSurfaces + 1, sizeof( unsigned ) ); r->doneGround = calloc( numTerraPatches + 1, sizeof( unsigned ) ); }
	if ( !++r->stamp ) { memset( r->done, 0, numDrawSurfaces * sizeof( unsigned ) ); memset( r->doneGround, 0, numTerraPatches * sizeof( unsigned ) ); r->stamp = 1; }
	VectorCopy( a, r->a ); VectorCopy( b, r->b ); for ( k = 0 ; k < 3 ; k++ ) { float d = b[k] - a[k]; r->inv[k] = 1.0f / ( fabsf( d ) < 1e-20f ? 1e-20f : d ); } r->best = r->light = 1; r->sky = qfalse; r->n = 0; return r;
}
static inline void HitFacet( ray_t *r, const test_t *t, const facet_t *f ) {
	float d0, d1, x, p[3]; int i;
	d0 = DotProduct( r->a, f->plane ) - f->plane[3]; if ( d0 > -1 && d0 < 1 ) return; d1 = DotProduct( r->b, f->plane ) - f->plane[3]; if ( d1 > -1 && d1 < 1 ) return; if ( ( d0 > 0 ) == ( d1 > 0 ) ) return;
	x = ( d0 - ON_EPSILON_RAY ) / ( d0 - d1 ); if ( x <= 0 || x >= r->best ) return; for ( i = 0 ; i < 3 ; i++ ) p[i] = r->a[i] + x * ( r->b[i] - r->a[i] );
	for ( i = 0 ; i < f->n ; i++ ) { float d = DotProduct( p, f->edge[i] ); if ( d > f->edge[i][3] + ON_EPSILON_RAY ) return; }
	if ( t->holes ) { float s, u; int w, h; if ( !t->alpha ) return; s = DotProduct( p, f->st[0] ); u = DotProduct( p, f->st[1] ); s = s - floor( s ); u = u - floor( u ); w = s * t->width; h = u * t->height; if ( w >= t->width ) w = t->width - 1; if ( h >= t->height ) h = t->height - 1; r->light = r->light * ( 255 - t->alpha[h * t->width + w] ) / 255; return; }
	r->best = x; r->sky = t->sky;
}
/* A leaf can hold thousands of surfaces. A tree of boxes finds those whose own box the ray meets; they are then tried in the order
 * of the leaf's list, so the result is the same to the last bit as without the tree. */
typedef struct { float mins[3], maxs[3]; int from, count, right; } box_t;	/* count 0: two parts, the next one and `right` */
typedef struct { box_t *box; int *list, numBoxes; } boxes_t; static boxes_t *leafBoxes;
static __thread int sortAxis;
static float Middle( int i ) { const test_t *t = &tests[dleafsurfaces[i]]; return t->mins[sortAxis] + t->maxs[sortAxis]; }
static int ByMiddle( const void *a, const void *b ) { int i = *(const int *)a, j = *(const int *)b; float x = Middle( i ), y = Middle( j ); return x < y ? -1 : x > y ? 1 : i - j; }
static int MakeBoxes( boxes_t *o, int from, int count ) {
	int at = o->numBoxes++, i, k; box_t *q = &o->box[at]; float lo[3] = { 1e30, 1e30, 1e30 }, hi[3] = { -1e30, -1e30, -1e30 }; for ( k = 0 ; k < 3 ; k++ ) { q->mins[k] = 1e30; q->maxs[k] = -1e30; }
	for ( i = from ; i < from + count ; i++ ) { const test_t *t = &tests[dleafsurfaces[o->list[i]]]; for ( k = 0 ; k < 3 ; k++ ) { float m = t->mins[k] + t->maxs[k]; if ( t->mins[k] < q->mins[k] ) q->mins[k] = t->mins[k]; if ( t->maxs[k] > q->maxs[k] ) q->maxs[k] = t->maxs[k]; if ( m < lo[k] ) lo[k] = m; if ( m > hi[k] ) hi[k] = m; } }
	q->from = from; q->count = count; if ( count <= 4 ) return at; for ( sortAxis = 0, k = 1 ; k < 3 ; k++ ) if ( hi[k] - lo[k] > hi[sortAxis] - lo[sortAxis] ) sortAxis = k;
	qsort( o->list + from, count, sizeof( int ), ByMiddle ); q->count = 0; MakeBoxes( o, from, count / 2 ); k = MakeBoxes( o, from + count / 2, count - count / 2 ); o->box[at].right = k; return at;
}
static void MakeLeafBoxes( int leaf ) {
	const dleaf_t *l = &dleafs[leaf]; boxes_t *o = &leafBoxes[leaf]; int i, n = 0; if ( l->cluster == -1 || l->numLeafSurfaces < 8 ) return; o->list = malloc( l->numLeafSurfaces * sizeof( int ) );
	for ( i = 0 ; i < l->numLeafSurfaces ; i++ ) if ( tests[dleafsurfaces[l->firstLeafSurface + i]].n ) o->list[n++] = l->firstLeafSurface + i; o->box = malloc( ( 2 * n + 1 ) * sizeof( box_t ) ); if ( n ) MakeBoxes( o, 0, n );
}
static inline qboolean MeetsBox( const ray_t *r, const float *mins, const float *maxs ) {
	float t0 = 0, t1 = 1; int k; for ( k = 0 ; k < 3 ; k++ ) { float u = ( mins[k] - r->a[k] ) * r->inv[k], v = ( maxs[k] - r->a[k] ) * r->inv[k]; if ( u > v ) { float x = u; u = v; v = x; } if ( u > t0 ) t0 = u; if ( v < t1 ) t1 = v; } return !( t0 > t1 * 1.00001f + 1e-5f );
}
static int ByNumber( const void *a, const void *b ) { return *(const int *)a - *(const int *)b; }
static void HitBoxes( ray_t *r, const boxes_t *o ) {
	int stack[64], sp = 0, at = 0, n = 0, i, k; if ( !o->numBoxes ) return;
	while ( 1 ) { const box_t *q = &o->box[at];
		if ( MeetsBox( r, q->mins, q->maxs ) ) { if ( !q->count ) { stack[sp++] = q->right; at++; continue; }
			for ( i = q->from ; i < q->from + q->count ; i++ ) { int num = o->list[i], s = dleafsurfaces[num]; if ( r->done[s] == r->stamp ) continue; if ( MeetsBox( r, tests[s].mins, tests[s].maxs ) ) r->hits[n++] = num; } }
		if ( !sp ) break; at = stack[--sp]; }
	if ( n > 16 ) qsort( r->hits, n, sizeof( int ), ByNumber ); else for ( i = 1 ; i < n ; i++ ) { int x = r->hits[i]; for ( k = i ; k > 0 && r->hits[k-1] > x ; k-- ) r->hits[k] = r->hits[k-1]; r->hits[k] = x; }
	for ( i = 0 ; i < n ; i++ ) { int s = dleafsurfaces[r->hits[i]]; const test_t *t = &tests[s]; if ( r->done[s] == r->stamp ) continue; r->done[s] = r->stamp; for ( k = 0 ; k < t->n ; k++ ) HitFacet( r, t, &t->f[k] ); }
}
/* Not with the legacy rules: the nearer parts first, nothing behind what was hit already, and curves have a tree of their facets.
 * any: the first hit is enough. What is hit is the same; only the holes behind the sky no longer count. */
typedef struct { box_t *box; int *list; } facets_t; static facets_t *facetBoxes;
static __thread float (*spans)[6];
static int ByFacet( const void *a, const void *b ) { const float *x = spans[*(const int *)a], *y = spans[*(const int *)b]; float u = x[sortAxis] + x[sortAxis+3], v = y[sortAxis] + y[sortAxis+3]; return u < v ? -1 : u > v ? 1 : *(const int *)a - *(const int *)b; }
static int FacetTree( facets_t *o, int *num, int from, int count ) {
	int at = (*num)++, i, k; box_t *q = &o->box[at]; float lo[3] = { 1e30, 1e30, 1e30 }, hi[3] = { -1e30, -1e30, -1e30 }; for ( k = 0 ; k < 3 ; k++ ) { q->mins[k] = 1e30; q->maxs[k] = -1e30; }
	for ( i = from ; i < from + count ; i++ ) { const float *t = spans[o->list[i]]; for ( k = 0 ; k < 3 ; k++ ) { float m = t[k] + t[k+3]; if ( t[k] < q->mins[k] ) q->mins[k] = t[k]; if ( t[k+3] > q->maxs[k] ) q->maxs[k] = t[k+3]; if ( m < lo[k] ) lo[k] = m; if ( m > hi[k] ) hi[k] = m; } }
	q->from = from; q->count = count; if ( count <= 4 ) return at; for ( sortAxis = 0, k = 1 ; k < 3 ; k++ ) if ( hi[k] - lo[k] > hi[sortAxis] - lo[sortAxis] ) sortAxis = k;
	qsort( o->list + from, count, sizeof( int ), ByFacet ); q->count = 0; FacetTree( o, num, from, count / 2 ); k = FacetTree( o, num, from + count / 2, count - count / 2 ); o->box[at].right = k; return at;
}
static void MakeFacetBoxes( int num ) {
	const test_t *t = &tests[num]; facets_t *o = &facetBoxes[num]; int i, n = 0; if ( t->n <= 8 ) return; spans = malloc( t->n * sizeof( *spans ) ); o->list = malloc( t->n * sizeof( int ) ); o->box = malloc( 2 * t->n * sizeof( box_t ) );
	for ( i = 0 ; i < t->n ; i++ ) { o->list[i] = i; FacetSpan( &t->f[i], spans[i] ); } FacetTree( o, &n, 0, t->n ); free( spans );
}
static inline float Enters( const ray_t *r, const box_t *q ) {	/* where the ray comes into the box, or 2 */
	float t0 = 0, t1 = r->best; int k; for ( k = 0 ; k < 3 ; k++ ) { float u = ( q->mins[k] - r->a[k] ) * r->inv[k], v = ( q->maxs[k] - r->a[k] ) * r->inv[k]; if ( u > v ) { float x = u; u = v; v = x; } if ( u > t0 ) t0 = u; if ( v < t1 ) t1 = v; } return t0 > t1 * 1.00001f + 1e-5f ? 2 : t0;
}
#define WALK( boxes, EACH ) { int st[64], sn = 0, node = 0; if ( Enters( r, &(boxes)[0] ) <= 1 ) while ( 1 ) { const box_t *q = &(boxes)[node]; \
	if ( q->count ) { int j; for ( j = q->from ; j < q->from + q->count ; j++ ) { EACH } } \
	else { float x = Enters( r, q + 1 ), y = Enters( r, &(boxes)[q->right] ); if ( x <= 1 && y <= 1 ) { if ( x <= y ) { st[sn++] = q->right; node++; } else { st[sn++] = node + 1; node = q->right; } continue; } if ( x <= 1 ) { node++; continue; } if ( y <= 1 ) { node = q->right; continue; } } \
	do { if ( !sn ) { node = -1; break; } node = st[--sn]; } while ( Enters( r, &(boxes)[node] ) > 1 ); if ( node < 0 ) break; } }
static void HitSurface( ray_t *r, int s, qboolean any ) {
	const test_t *t = &tests[s]; int k; if ( r->done[s] == r->stamp ) return; r->done[s] = r->stamp;
	if ( facetBoxes[s].box ) { const facets_t *o = &facetBoxes[s]; WALK( o->box, HitFacet( r, t, &t->f[o->list[j]] ); if ( any && r->best < 1 ) return; ) return; }
	if ( MeetsBox( r, t->mins, t->maxs ) ) for ( k = 0 ; k < t->n ; k++ ) HitFacet( r, t, &t->f[k] );
}
static void HitNear( ray_t *r, const boxes_t *o, qboolean any ) { if ( o->numBoxes ) WALK( o->box, HitSurface( r, dleafsurfaces[o->list[j]], any ); if ( any && r->best < 1 ) return; ) }
static inline void HitLeaf( ray_t *r, int leaf, qboolean any ) {
	const dleaf_t *l = &dleafs[leaf]; int i, k;
	if ( !noPatchShadows ) for ( i = 0 ; i < l->numTerraPatches ; i++ ) { int p = dterraindexes[l->firstTerraPatch + i]; if ( r->doneGround[p] == r->stamp ) continue; r->doneGround[p] = r->stamp; { float was = r->best; r->best = HitGround( &grounds[p], r->a, r->b, was ); if ( fullSky && r->best < was ) r->sky = qfalse; } }
	if ( leafBoxes[leaf].list ) { if ( legacy ) HitBoxes( r, &leafBoxes[leaf] ); else HitNear( r, &leafBoxes[leaf], any ); return; }
	for ( i = 0 ; i < l->numLeafSurfaces ; i++ ) { int s = dleafsurfaces[l->firstLeafSurface + i]; const test_t *t; float t0 = 0, t1 = 1; if ( r->done[s] == r->stamp ) continue; r->done[s] = r->stamp; t = &tests[s]; if ( !t->n ) continue;
		for ( k = 0 ; k < 3 ; k++ ) { float u = ( t->mins[k] - r->a[k] ) * r->inv[k], v = ( t->maxs[k] - r->a[k] ) * r->inv[k]; if ( u > v ) { float x = u; u = v; v = x; } if ( u > t0 ) t0 = u; if ( v < t1 ) t1 = v; } if ( t0 > t1 * 1.00001f + 1e-5f ) continue;
		for ( k = 0 ; k < t->n ; k++ ) HitFacet( r, t, &t->f[k] ); }
}
/* the leafs on the way. qtrue: it ends in a solid one */
static qboolean Walk_r( ray_t *r, int n, const float *a, const float *b ) {
	float d0, d1, mid[3], x; int side; const dnode_t *d;
	while ( n >= 0 ) { d = &dnodes[n]; d0 = Side( a, &dplanes[d->planeNum] ); d1 = Side( b, &dplanes[d->planeNum] );
		if ( d0 >= -ON_EPSILON_RAY && d1 >= -ON_EPSILON_RAY ) { n = d->children[0]; continue; } if ( d0 < ON_EPSILON_RAY && d1 < ON_EPSILON_RAY ) { n = d->children[1]; continue; }
		side = d0 < 0; x = d0 / ( d0 - d1 ); mid[0] = a[0] + ( b[0] - a[0] ) * x; mid[1] = a[1] + ( b[1] - a[1] ) * x; mid[2] = a[2] + ( b[2] - a[2] ) * x;
		if ( Walk_r( r, d->children[side], a, mid ) ) return qtrue; return Walk_r( r, d->children[!side], mid, b ); }
	n = -( n + 1 ); if ( dleafs[n].cluster == -1 ) return qtrue; if ( r->n < r->max ) r->leafs[r->n++] = n; return qfalse;
}
/* leaf: where the viewer is, or 0. leafTo: of the other end, or -1. light: what holes on the way let through, or NULL; they never
 * block */
qboolean Clear( const vec3_t from, const vec3_t to, int leaf, int leafTo, float *light ) {
	ray_t *r; int i, c;
	if ( light ) *light = 1; if ( notrace ) return qtrue; if ( vis && dleafs[leaf].cluster >= 0 ) { if ( leafTo < 0 ) leafTo = LeafAt( to ); if ( !leafTo || !Sees( dleafs[leaf].cluster, dleafs[leafTo].cluster ) ) return qfalse; }
	r = Ray( from, to ); if ( Walk_r( r, 0, from, to ) ) return qfalse; if ( !leaf ) leaf = LeafAt( from ); c = dleafs[leaf].cluster;
	for ( i = 0 ; i < r->n ; i++ ) { if ( !Sees( c, dleafs[r->leafs[i]].cluster ) ) continue; HitLeaf( r, r->leafs[i], qtrue ); if ( r->best < 1 ) return qfalse; }
	if ( light ) *light = r->light; return qtrue;
}
/* how far a ray gets through the facets, 0 to 1; solid leafs only end it */
float HitFraction( const vec3_t from, const vec3_t to ) {
	ray_t *r = Ray( from, to ); int i, c = dleafs[LeafAt( from )].cluster; Walk_r( r, 0, from, to ); for ( i = 0 ; i < r->n ; i++ ) { if ( !Sees( c, dleafs[r->leafs[i]].cluster ) ) continue; HitLeaf( r, r->leafs[i], qfalse ); if ( r->best < 1 ) break; } return r->best;
}
/* Solid leafs do not block, they only end the way. The last surface that made the ray shorter must be a sky; ground does not
 * change that. light: what holes on the way let through, or NULL */
qboolean SeesSky( const vec3_t from, const vec3_t dir, int leaf, float *light ) {
	vec3_t to; ray_t *r; int i, c = dleafs[leaf].cluster; for ( i = 0 ; i < 3 ; i++ ) to[i] = from[i] + dir[i] * SKY_FAR; if ( light ) *light = 1; if ( notrace ) return qtrue;
	r = Ray( from, to ); Walk_r( r, 0, from, to );
	if ( fullSky ) {	/* everything on the way counts, in the order of the way; ground before the sky blocks */
		for ( i = 0 ; i < r->n ; i++ ) { HitLeaf( r, r->leafs[i], qfalse ); if ( r->best < 1 && !r->sky ) return qfalse; }
		if ( light ) *light = r->light; return r->sky; }
	for ( i = 0 ; i < r->n ; i++ ) { if ( !Sees( c, dleafs[r->leafs[i]].cluster ) ) continue; HitLeaf( r, r->leafs[i], qfalse ); if ( r->best < 1 && !r->sky ) return qfalse; }
	if ( light ) *light = r->light; return r->sky;
}

/* ---- */
/* -vis writes a .vis file next to the .bsp: the same as the section in the .bsp, but before the places that `vis_leafgroup`
 * hides are taken out. EA's tool lights with that one. */
static void LoadVis( const char *bsp ) {
	char name[1100]; FILE *f; dheader_t h; byte *b;
	if ( numVisBytes >= 8 ) { visRows = ( (int *)visBytes )[0]; visRow = ( (int *)visBytes )[1]; vis = visBytes + 8; }
	strcpy( name, bsp ); StripExtension( name ); strcat( name, ".vis" ); f = fopen( name, "rb" ); if ( !f ) return;
	if ( fread( &h, sizeof( h ), 1, f ) == 1 && h.ident == BSP_IDENT && h.lumps[LUMP_VISIBILITY].filelen == numVisBytes && numVisBytes >= 8 ) {
		b = malloc( numVisBytes ); fseek( f, h.lumps[LUMP_VISIBILITY].fileofs, SEEK_SET );
		if ( (int)fread( b, 1, numVisBytes, f ) == numVisBytes && !memcmp( b, visBytes, 8 ) ) { int i; for ( i = 8 ; i < numVisBytes && !( visBytes[i] & ~b[i] ) ; i++ ) ; if ( i == numVisBytes ) { vis = b + 8; fclose( f ); return; } }
		free( b ); }
	fclose( f ); _printf( "WARNING: %s does not belong to this map and is not used\n", name );
}
void LoadWorld( const char *bsp ) {
	int i, j, k, n = 0; const dmodel_t *m = &dmodels[0]; LoadVis( bsp );
	tests = calloc( numDrawSurfaces + 1, sizeof( *tests ) );
	for ( i = 0 ; i < numDrawSurfaces ; i++ ) {
		const dsurface_t *s = &drawSurfaces[i]; shaderInfo_t *si = ShaderInfoForShader( dshaders[s->shaderNum].shader ); test_t *t = &tests[i];
		if ( s->surfaceType != MST_PLANAR && s->surfaceType != MST_PATCH && s->surfaceType != MST_TRIANGLE_SOUP ) continue;
		if ( ( si->contents & ( CONTENTS_FENCE | CONTENTS_TRANSLUCENT | 0x40000000 ) && !( si->surfaceFlags & SURF_ALPHASHADOW ) ) || si->contents & CONTENTS_AREAPORTAL || si->surfaceFlags & SURF_HINT ) continue;
		if ( ( s->surfaceType == MST_PATCH ? noCurveShadows : noSurfShadows ) && !( si->surfaceFlags & SURF_SKY ) ) continue;
		SurfaceFacets( s, t ); Box( t ); t->sky = !!( si->surfaceFlags & SURF_SKY ); t->holes = !!( si->surfaceFlags & SURF_ALPHASHADOW ); if ( t->holes ) t->alpha = AlphaOf( si, &t->width, &t->height );
	}
	leafBoxes = calloc( numleafs + 1, sizeof( *leafBoxes ) ); RunThreadsOnIndividual( numleafs, qfalse, MakeLeafBoxes ); facetBoxes = calloc( numDrawSurfaces + 1, sizeof( *facetBoxes ) ); if ( !legacy ) RunThreadsOnIndividual( numDrawSurfaces, qfalse, MakeFacetBoxes );
	grounds = calloc( numTerraPatches + 1, sizeof( *grounds ) ); for ( i = 0 ; i < numTerraPatches ; i++ ) MakeGround( &dterrain[i], &grounds[i] );
	detail = malloc( numbrushes + 1 ); for ( i = 0 ; i < numbrushes ; i++ ) { const dshader_t *s = &dshaders[dbrushes[i].shaderNum]; detail[i] = ( s->contentFlags & CONTENTS_DETAIL ) && !( s->contentFlags & ( CONTENTS_FENCE | CONTENTS_AREAPORTAL | CONTENTS_PLAYERCLIP | CONTENTS_MONSTERCLIP | CONTENTS_WEAPONCLIP | CONTENTS_VEHICLECLIP | CONTENTS_SHOOTONLY | CONTENTS_TRANSLUCENT | 0x40000000 ) ) && !( s->surfaceFlags & SURF_HINT ); }
	/* a leaf with a sky face, or that sees one */
	{ byte *has = calloc( numleafs + 1, 1 ), *cl = calloc( numleafs + 1, 1 ); skyLeaf = calloc( numleafs + 1, 1 );
	for ( i = 0 ; i < numleafs ; i++ ) for ( j = 0 ; j < dleafs[i].numLeafSurfaces ; j++ ) if ( dshaders[drawSurfaces[dleafsurfaces[dleafs[i].firstLeafSurface + j]].shaderNum].surfaceFlags & SURF_SKY ) { has[i] = 1; if ( dleafs[i].cluster >= 0 ) cl[dleafs[i].cluster] = 1; n++; break; }
	for ( i = 0 ; i < numleafs ; i++ ) { skyLeaf[i] = has[i]; for ( k = 0 ; k < numleafs && !skyLeaf[i] ; k++ ) if ( cl[k] && Sees( dleafs[i].cluster, k ) ) skyLeaf[i] = 1; }
	free( has ); free( cl ); } (void)m; (void)n;
}
