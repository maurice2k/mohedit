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
/* samples.c -- where the light of a surface is taken: from id's TraceLtm, with MOHlight's rules. */
#include "light.h"

sheet_t *sheets; int numSheets; vec3_t (*terrainNormal)[9][9];
#define MAX_CORNERS	MAX_POINTS_ON_WINDING

int FaceCorners( int num, vec3_t *out ) {
	const dsurface_t *s = &drawSurfaces[num]; int i, k, n = s->numVerts, m = 0; vec3_t q[MAX_CORNERS]; if ( n > 3 && s->numIndexes == 3 * n - 3 ) n--; if ( n > MAX_CORNERS ) n = MAX_CORNERS;
	for ( i = 0 ; i < n ; i++ ) { const float *a = drawVerts[s->firstVert + i].xyz, *b = drawVerts[s->firstVert + ( i + 1 ) % n].xyz; for ( k = 0 ; k < 3 && fabs( a[k] - b[k] ) <= 0.001 ; k++ ) ; if ( k < 3 ) { VectorAdd( a, surfaceOrigin[num], q[m] ); m++; } }
	for ( i = n = 0 ; i < m ; i++ ) { vec3_t a, b; VectorSubtract( q[( i + 1 ) % m], q[i], a ); VectorSubtract( q[i], q[( i + m - 1 ) % m], b ); VectorNormalize( a, a ); VectorNormalize( b, b ); if ( DotProduct( a, b ) < 0.999 ) { VectorCopy( q[i], out[n] ); n++; } }
	return n;
}
static void Axes( const vec3_t n, int *u, int *v ) { int a = 0; if ( fabs( n[1] ) > fabs( n[a] ) ) a = 1; if ( fabs( n[2] ) > fabs( n[a] ) ) a = 2; *u = a == 0; *v = a == 2 ? 1 : 2; }

/* Corners are kept in quarters of a unit, so a straight edge can have tiny kinks. Longer than it is, the line of such a kink is far
 * off, and points were moved through the wall behind it. So this takes the outline without them. Not with the legacy rules. */
static int Outline( const vec3_t *c, int n, int u, int v, vec3_t *out ) {
	int i, k, m = 0, low, at[MAX_CORNERS]; if ( n < 3 ) return 0; for ( i = 0 ; i < n ; i++ ) at[i] = i;
	for ( i = 1 ; i < n ; i++ ) { int x = at[i]; for ( k = i ; k > 0 && ( c[at[k-1]][u] > c[x][u] || ( c[at[k-1]][u] == c[x][u] && c[at[k-1]][v] > c[x][v] ) ) ; k-- ) at[k] = at[k-1]; at[k] = x; }
#define LEFT( a, b, p ) ( ( (double)b[u] - a[u] ) * ( p[v] - a[v] ) - ( (double)b[v] - a[v] ) * ( p[u] - a[u] ) )
	for ( i = 0 ; i < n ; i++ ) { const float *p = c[at[i]]; while ( m > 1 && LEFT( out[m-2], out[m-1], p ) <= 0 ) m--; VectorCopy( p, out[m] ); m++; }
	low = m + 1; for ( i = n - 2 ; i >= 0 ; i-- ) { const float *p = c[at[i]]; while ( m >= low && LEFT( out[m-2], out[m-1], p ) <= 0 ) m--; VectorCopy( p, out[m] ); m++; }
#undef LEFT
	return m - 1;
}
/* A point past the edge of its face: a place half a unit inside. It is only used if it cannot be seen from the point. */
static void KeepOnFace( const vec3_t *c, int n, const vec3_t normal, vec3_t p ) {
	int i, k, times, u, v, moved = 0; vec3_t q, start, hull[2 * MAX_CORNERS]; double area = 0; if ( n < 3 ) return; Axes( normal, &u, &v );
	if ( !legacy ) { n = Outline( c, n, u, v, hull ); c = (const vec3_t *)hull; if ( n < 3 ) return; }
	for ( i = 1 ; i + 1 < n ; i++ ) area += ( c[i][u] - c[0][u] ) * ( c[i+1][v] - c[0][v] ) - ( c[i][v] - c[0][v] ) * ( c[i+1][u] - c[0][u] );
	VectorSubtract( p, normal, q ); VectorCopy( q, start );
	for ( times = 0 ; times < n ; times++ ) {
		for ( i = 0 ; i < n ; i++ ) { const float *a = c[( i + n - 1 ) % n], *b = c[i]; float x = ( b[u] - a[u] ) * ( q[v] - a[v] ) - ( b[v] - a[v] ) * ( q[u] - a[u] ); vec3_t e, d, foot; float t; if ( area < 0 ) x = -x; if ( x >= -0.001 ) continue;
			VectorSubtract( b, a, e ); if ( !VectorNormalize( e, e ) ) return; VectorSubtract( q, a, d ); t = DotProduct( d, e ); VectorMA( a, t, e, foot ); VectorSubtract( foot, q, d ); VectorNormalize( d, d ); for ( k = 0 ; k < 3 ; k++ ) q[k] = foot[k] + 0.5 * d[k]; moved = 1; break; }
		if ( i == n ) break; }
	if ( !moved ) return; if ( !legacy ) { float off; VectorSubtract( q, start, start ); off = DotProduct( start, normal ); VectorMA( q, -off, normal, q ); }
	VectorAdd( q, normal, q ); if ( !Clear( p, q, 0, -1, NULL ) ) VectorCopy( q, p );
}
/* as in the old radiosity tools: the face's own normal in the middle, those of the corners at the edge */
static void SmoothNormal( int num, const vec3_t p, vec3_t out ) {
	const dsurface_t *s = &drawSurfaces[num]; const drawVert_t *w = drawVerts + s->firstVert; const float *flat = s->lightmapVecs[2]; int i, k, n = s->numVerts; vec3_t c = { 0, 0, 0 }, x; VectorCopy( flat, out );
	if ( n > 3 && s->numIndexes == 3 * n - 3 ) n--; for ( i = 0 ; i < n && w[i].normal[0] == flat[0] && w[i].normal[1] == flat[1] && w[i].normal[2] == flat[2] ; i++ ) ; if ( i == n ) return;
	for ( i = 0 ; i < n ; i++ ) VectorAdd( c, w[i].xyz, c ); for ( k = 0 ; k < 3 ; k++ ) c[k] = c[k] / n + surfaceOrigin[num][k]; VectorSubtract( p, c, x );
	for ( i = 0 ; i < n ; i++ ) { int j = ( i + 1 ) % n; vec3_t a, b, q; double area, u, v; VectorAdd( w[i].xyz, surfaceOrigin[num], a ); VectorSubtract( a, c, a ); VectorAdd( w[j].xyz, surfaceOrigin[num], b ); VectorSubtract( b, c, b ); CrossProduct( a, b, q ); area = DotProduct( q, flat ); if ( fabs( area ) < 1e-6 ) continue;
		CrossProduct( x, b, q ); u = DotProduct( q, flat ) / area; CrossProduct( a, x, q ); v = DotProduct( q, flat ) / area; if ( u < 0 || v < 0 ) continue;
		for ( k = 0 ; k < 3 ; k++ ) out[k] = ( 1 - u - v ) * flat[k] + u * w[i].normal[k] + v * w[j].normal[k]; VectorNormalize( out, out ); return; }
}
static void Vectors( const sheet_t *h, int i, int k, vec3_t a, vec3_t b ) {
	int x = k % h->width, y = k / h->width, j; if ( !h->mesh ) { VectorCopy( drawSurfaces[i].lightmapVecs[0], a ); VectorCopy( drawSurfaces[i].lightmapVecs[1], b ); return; }
#define WAY( out, at, size, step ) { const float *p = h->mesh[k - ( at > 0 ? step : 0 )], *q = h->mesh[k + ( at < size - 1 ? step : 0 )]; float f = at > 0 && at < size - 1 ? 0.5 : 1; for ( j = 0 ; j < 3 ; j++ ) out[j] = ( q[j] - p[j] ) * f; }
	WAY( a, x, h->width, 1 ) WAY( b, y, h->height, h->width )
}
void PrepareSamples( int i ) {
	sheet_t *h = &sheets[i]; int k, j;
	if ( i < numDrawSurfaces ) {
		const dsurface_t *s = &drawSurfaces[i]; if ( ( s->surfaceType != MST_PLANAR && s->surfaceType != MST_PATCH ) || s->lightmapNum < 0 || s->lightmapWidth <= 0 || s->lightmapHeight <= 0 ) return; h->width = s->lightmapWidth; h->height = s->lightmapHeight;
		if ( s->surfaceType == MST_PATCH ) { mesh_t m, *a, *b, *q; int wt[LIGHTMAP_WIDTH], ht[LIGHTMAP_HEIGHT]; float size = i < numLightDefs ? dlightdefs[i].lightmapResolution : 32; m.width = s->patchWidth; m.height = s->patchHeight; m.verts = drawVerts + s->firstVert;
			a = SubdivideMesh( m, 8, 999 ); PutMeshOnCurve( *a ); MakeMeshNormals( *a ); b = RemoveLinearMeshColumnsRows( a ); FreeMesh( a ); q = SubdivideMeshQuads( b, size, LIGHTMAP_WIDTH, wt, ht );
			if ( q->width != h->width || q->height != h->height ) { _printf( "WARNING: surface %d: mesh lightmap miscount\n", i ); h->width = h->height = 0; return; }
			k = h->width * h->height; h->mesh = malloc( k * sizeof( vec3_t ) ); h->meshNormal = malloc( k * sizeof( vec3_t ) ); for ( j = 0 ; j < k ; j++ ) { VectorAdd( q->verts[j].xyz, surfaceOrigin[i], h->mesh[j] ); VectorCopy( q->verts[j].normal, h->meshNormal[j] ); } FreeMesh( q ); }
	} else {
		const dterraPatch_t *p = &dterrain[i - numDrawSurfaces]; int size = 8 * p->lmapScale + 1, x, y; if ( !p->lmapScale || p->iLightMap == 0xffff ) return; h->width = h->height = size; h->mesh = malloc( size * size * sizeof( vec3_t ) ); h->meshNormal = malloc( size * size * sizeof( vec3_t ) );
		for ( y = 0 ; y < size ; y++ ) for ( x = 0 ; x < size ; x++ ) { int cx = x / p->lmapScale, cy = y / p->lmapScale, a, b; float fx, fy, z = 0; vec3_t n = { 0, 0, 0 }; if ( cx > 7 ) cx = 7; if ( cy > 7 ) cy = 7; fx = (float)x / p->lmapScale - cx; fy = (float)y / p->lmapScale - cy;
			for ( b = 0 ; b < 2 ; b++ ) for ( a = 0 ; a < 2 ; a++ ) { float w = ( a ? fx : 1 - fx ) * ( b ? fy : 1 - fy ); z += w * ( p->iBaseHeight + 2 * p->heightmap[( cy + b ) * 9 + cx + a] ); VectorMA( n, w, terrainNormal[i - numDrawSurfaces][cy + b][cx + a], n ); }
			k = y * size + x; VectorSet( h->mesh[k], p->x * 64 + x * 64.0 / p->lmapScale, p->y * 64 + y * 64.0 / p->lmapScale, z ); VectorNormalize( n, h->meshNormal[k] ); } }
	h->s = calloc( h->width * h->height, sizeof( sample_t ) ); h->color = calloc( h->width * h->height, sizeof( vec3_t ) );
}
void PlaceSamples( int i ) {
	/* in 32nds of the ways to the next light points */
	static const signed char tries[17][2] = { {0,0}, {0,-1}, {0,1}, {-1,0}, {1,0}, {-1,-1}, {-1,1}, {1,-1}, {1,1}, {0,-2}, {0,2}, {-2,0}, {2,0}, {-2,-2}, {-2,2}, {2,-2}, {2,2} };
	sheet_t *h = &sheets[i]; vec3_t c[MAX_CORNERS]; int k, j, t, n = 0; if ( !h->s ) return; if ( !h->mesh ) n = FaceCorners( i, c );
	for ( k = 0 ; k < h->width * h->height ; k++ ) { sample_t *o = &h->s[k]; vec3_t p, q, a, b; Vectors( h, i, k, a, b );
		if ( h->mesh ) { VectorAdd( h->mesh[k], h->meshNormal[k], p ); VectorCopy( h->meshNormal[k], o->n ); }
		else { const dsurface_t *s = &drawSurfaces[i]; int x = k % h->width, y = k / h->width; for ( j = 0 ; j < 3 ; j++ ) p[j] = s->lightmapOrigin[j] + x * s->lightmapVecs[0][j] + y * s->lightmapVecs[1][j] + surfaceOrigin[i][j]; if ( !extra ) KeepOnFace( c, n, s->lightmapVecs[2], p ); VectorAdd( p, s->lightmapVecs[2], p ); SmoothNormal( i, p, o->n ); }
		for ( t = 0 ; t < 17 ; t++ ) { for ( j = 0 ; j < 3 ; j++ ) q[j] = p[j] + tries[t][0] / 32.0 * a[j] + tries[t][1] / 32.0 * b[j]; if ( !notrace && PointInSolid( q ) ) continue; VectorCopy( q, o->p ); o->state = t + 1; o->leaf = LeafAt( q ); break; } }
}
int ExtraPlaces( int i, int k, vec3_t p[4], vec3_t n[4] ) {
	static const signed char at[4][2] = { {1,-1}, {1,1}, {-1,-1}, {-1,1} }; const sheet_t *h = &sheets[i]; const sample_t *o = &h->s[k]; vec3_t a, b, q, c[MAX_CORNERS]; int t, j, m = 0, nc = h->mesh ? 0 : FaceCorners( i, c ); Vectors( h, i, k, a, b );
	for ( t = 0 ; t < 4 ; t++ ) { for ( j = 0 ; j < 3 ; j++ ) q[j] = o->p[j] + at[t][0] / 3.0 * a[j] + at[t][1] / 3.0 * b[j]; if ( PointInSolid( q ) ) continue;
		VectorCopy( o->n, n[m] ); if ( !h->mesh ) { const float *f = drawSurfaces[i].lightmapVecs[2]; VectorSubtract( q, f, q ); KeepOnFace( c, nc, f, q ); VectorAdd( q, f, q ); SmoothNormal( i, q, n[m] ); } VectorCopy( q, p[m] ); m++; }
	return m;
}

/* ---- terrain: a corner has the mean of the normals of the triangles around it, cut away or not, also those of the next patches ---- */
static void Around( int num, int vx, int vy, vec3_t sum ) {
	int cx, cy, t, k; for ( cy = vy - 1 ; cy <= vy ; cy++ ) for ( cx = vx - 1 ; cx <= vx ; cx++ ) { int at = num, x = cx, y = cy, x0 = 0, y0 = 0; const dterraPatch_t *p = &dterrain[num];
#define GO( link, var, by, off ) { at = p->link; if ( at >= 0 ) { p = &dterrain[at]; var += by; off -= by; } }
		if ( x < 0 || x > 7 ) { int o = at; if ( ( y < 0 || y > 7 ) && ( x < 0 ? p->iWest : p->iEast ) < 0 ) { if ( y < 0 ) GO( iSouth, y, 8, y0 ) else GO( iNorth, y, -8, y0 ) if ( at < 0 ) continue; } (void)o; if ( x < 0 ) GO( iWest, x, 8, x0 ) else GO( iEast, x, -8, x0 ) if ( at < 0 ) continue; }
		if ( y < 0 ) GO( iSouth, y, 8, y0 ) else if ( y > 7 ) GO( iNorth, y, -8, y0 ) if ( at < 0 ) continue;
		for ( t = 0 ; t < 2 ; t++ ) { int c[3][2]; vec3_t v[3], a, b, n; qboolean touch = qfalse; CellTriangle( x, y, t, c );
			for ( k = 0 ; k < 3 ; k++ ) { if ( c[k][0] + x0 == vx && c[k][1] + y0 == vy ) touch = qtrue; VectorSet( v[k], c[k][0] * 64, c[k][1] * 64, p->iBaseHeight + 2 * p->heightmap[c[k][1] * 9 + c[k][0]] ); } if ( !touch ) continue;
			VectorSubtract( v[1], v[0], a ); VectorSubtract( v[2], v[0], b ); CrossProduct( a, b, n ); VectorNormalize( n, n ); if ( ( n[2] < 0 ) != !!( p->flags & 0x40 ) ) VectorSubtract( vec3_origin, n, n ); VectorAdd( sum, n, sum ); } }
}
void TerrainNormals( void ) { int i, x, y; terrainNormal = calloc( numTerraPatches + 1, sizeof( *terrainNormal ) ); for ( i = 0 ; i < numTerraPatches ; i++ ) for ( y = 0 ; y < 9 ; y++ ) for ( x = 0 ; x < 9 ; x++ ) { vec3_t s = { 0, 0, 0 }; Around( i, x, y, s ); VectorNormalize( s, terrainNormal[i][y][x] ); } }
